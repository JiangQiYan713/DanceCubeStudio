'use strict';
const distFile = require('./dist-file.cjs');
/* 精神病模式: off until confirmed, the list built only when unfolded, longest words first, typed text left
   alone, later content swapped too, everything put back when turned off, and nothing saved.
   6.21.0: the words live in lang/silly-zh.js and are applied by DCLang (js/core/lang.js); what players
   wrote (private messages, topics, comments) is never swapped. */
const fs = require('node:fs'),
  assert = require('node:assert/strict'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom');
const dom = new JSDOM(
    '<h2 title="打开设置">写谱工具</h2><p>自动写谱 · 采音分析 · 谱面试玩</p><input id="typed" value="写谱"><textarea>评论</textarea><div id="box"></div><div id="later"></div><p class="msg-text" id="pm">今天写谱，评论区见</p><div class="topic-text" id="topic">谱面试玩</div><div class="comment-body" id="cm">收藏了</div>',
    { url: 'https://fixture.invalid/', runScripts: 'outside-only' },
  ),
  w = dom.window,
  doc = w.document;
w.HTMLDialogElement.prototype.showModal ||= function () {
  this.setAttribute('open', '');
};
w.HTMLDialogElement.prototype.close ||= function () {
  this.removeAttribute('open');
};
w.matchMedia = () => ({ matches: true, addEventListener() {} }); // reduced motion: no effects in this test
w.eval(fs.readFileSync(distFile('lang'), 'utf8'));
w.eval(fs.readFileSync(distFile('lang/silly-zh'), 'utf8'));
w.eval(fs.readFileSync(distFile('silly-mode'), 'utf8'));
const M = w.DCSillyMode,
  e = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';'),
  tick = () => new Promise((r) => setTimeout(r, 20));

(async () => {
  assert.equal(M.swap('自动写谱和写谱'), '疯狂拉屎和拉屎', 'longest first');
  assert.equal(M.swap('谱面试玩里的评论'), '品鉴厨艺（悲）里的指点江山');
  const box = doc.getElementById('box');
  M.renderSetting(box, { esc: e });
  const button = box.querySelector('#sillySwitch');
  assert.equal(button.getAttribute('aria-checked'), 'false');

  // Turning it on asks first; cancelling changes nothing.
  button.click();
  let dialog = doc.querySelector('.silly-dialog');
  assert(dialog && /重新加载网页/.test(dialog.textContent));
  assert.equal(dialog.querySelector('.silly-rows').childElementCount, 0, 'the list waits until unfolded');
  const details = dialog.querySelector('details');
  details.open = true;
  details.dispatchEvent(new w.Event('toggle'));
  assert.equal(dialog.querySelectorAll('.silly-rows tbody tr').length, M.LIST.length);
  assert(/写谱/.test(dialog.querySelector('.silly-rows').textContent), 'the list itself is not swapped');
  dialog.querySelector('[data-silly="no"]').click();
  await tick();
  assert(!M.isOn() && !doc.querySelector('.silly-dialog') && /写谱工具/.test(doc.body.textContent));

  button.click();
  doc.querySelector('[data-silly="yes"]').click();
  await tick();
  assert(M.isOn() && button.getAttribute('aria-checked') === 'true');
  assert.equal(doc.querySelector('h2').textContent, '拉屎十八般兵器');
  assert.equal(doc.querySelector('h2').title, '打开瞎调');
  assert.equal(doc.querySelector('p').textContent, '疯狂拉屎 · 盲人摸象 · 品鉴厨艺（悲）');
  assert.equal(doc.getElementById('typed').value, '写谱', 'typed text untouched');
  assert.equal(doc.querySelector('textarea').value, '评论');
  // what players wrote stays as written
  assert.equal(doc.getElementById('pm').textContent, '今天写谱，评论区见', 'private messages untouched');
  assert.equal(doc.getElementById('topic').textContent, '谱面试玩', 'topics untouched');
  assert.equal(doc.getElementById('cm').textContent, '收藏了', 'comments untouched');

  // Content that appears later, and text the page changes later.
  doc.getElementById('later').innerHTML = '<button>检查更新</button>';
  doc.querySelector('p').firstChild.data = '收藏';
  await tick();
  assert.equal(doc.querySelector('#later button').textContent, '看看又改了啥');
  assert.equal(doc.querySelector('p').textContent, '吃灰');

  // Off: everything back, including what the page changed meanwhile.
  button.click();
  await tick();
  assert(!M.isOn() && button.getAttribute('aria-checked') === 'false');
  assert.equal(doc.querySelector('h2').textContent, '写谱工具');
  assert.equal(doc.querySelector('h2').title, '打开设置');
  assert.equal(doc.querySelector('#later button').textContent, '检查更新');
  assert.equal(doc.querySelector('p').textContent, '收藏');
  assert.equal(w.localStorage.length, 0, 'nothing saved');

  const settings = fs.readFileSync(distFile('web-settings'), 'utf8');
  assert(
    settings.includes("['appearance', '外观', ['look', 'font', 'wallpaper', 'cursor', 'device', 'other']]"),
  );
  assert(!/silly/i.test(fs.readFileSync(distFile('settings-core'), 'utf8')), 'not a saved setting');
  console.log(
    "PASS 精神病模式: asks first, folded list, swaps and restores, skips players' text, never saved.",
  );
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
