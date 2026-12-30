'use strict';
/* 6.21.0: 存储明细 as cards and a list (no wide table to scroll sideways); 界面语言 with a globe button on 主页
   (中文 / English, lang/en.js loaded when chosen); 精神病模式 words in their own map files (lang/silly-*.js),
   applied through the same engine, which never touches what players wrote. */
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  distFile = require('./dist-file.cjs'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom');
const dist = path.join(__dirname, '../dist'),
  read = (f) => fs.readFileSync(path.join(dist, f), 'utf8');

// 存储明细: no table, cards and per-song rows instead
const report = read('app/storage-report.js');
assert(!/<table/.test(report), 'storage report has no table');
for (const cls of ['storage-hero', 'storage-cards', 'storage-group', 'storage-song', 'storage-settings'])
  assert(report.includes(cls), cls);
const shell = read('css/shell.css');
assert.match(shell, /\.storage-song\s*\{[^}]*flex-wrap:\s*wrap/);

// 主页 globe button and the scripts
const index = read('index.html');
assert.match(index, /<symbol id="i-globe"/);
assert.match(index, /id="langButton"[\s\S]*?#i-globe/);
assert.match(index, /js\/core\/lang\.js\?v=/);
assert.match(index, /lang\/silly-zh\.js\?v=/);
assert(!/lang\/en\.js/.test(index), 'English is loaded only when chosen');

// The maps: English phrases have no Chinese left; silly words are not in silly-mode.js any more
const w0 = { DCLangMaps: {} };
new Function('window', read('lang/en.js'))(w0);
new Function('window', read('lang/silly-zh.js'))(w0);
new Function('window', read('lang/silly-en.js'))(w0);
const en = w0.DCLangMaps.en.phrases;
assert(Object.keys(en).length > 4000, 'English map size ' + Object.keys(en).length);
for (const [k, v] of Object.entries(en)) assert(!/[\u3400-\u9fff]/.test(v) && v.trim(), k + ' → ' + v);
assert(w0.DCLangMaps['silly-zh'].words.length >= 100);
assert(w0.DCLangMaps['silly-en'].words.length >= 60);
const silly = fs.readFileSync(distFile('silly-mode'), 'utf8');
assert(!/\['写谱',/.test(silly), 'silly words moved to lang/silly-zh.js');

// The engine, in a page
const dom = new JSDOM(
    `<div class="home-lang"><button id="langButton"><span data-lang-skip>中文 / EN</span></button></div>
     <h2 title="打开设置">本地歌曲库</h2><p id="n">共 3 首</p><input id="typed" value="保存">
     <p class="msg-text" id="pm">保存了</p><div class="topic-text" id="tp">歌曲库设置</div>
     <div class="comment-body" id="cm">删除</div><b class="player-name" id="pn">设置</b><p id="free">我是熊猫</p>`,
    { url: 'https://fixture.invalid/', runScripts: 'outside-only' },
  ),
  w = dom.window,
  doc = w.document,
  tick = () => new Promise((r) => setTimeout(r, 20));
w.matchMedia = () => ({ matches: true, addEventListener() {} });
w.eval(read('lang/en.js'));
w.eval(read('lang/silly-en.js'));
w.eval(read('lang/silly-zh.js'));
w.eval(fs.readFileSync(distFile('lang'), 'utf8'));
const L = w.DCLang;
(async () => {
  assert.equal(L.lang, 'zh');
  await L.setLang('en');
  assert.equal(doc.documentElement.lang, 'en');
  assert.equal(doc.querySelector('h2').textContent, 'Local library');
  assert(!/[\u3400-\u9fff]/.test(doc.querySelector('h2').title), 'attributes too');
  assert.equal(doc.getElementById('n').textContent, 'Total 3 songs');
  assert.equal(doc.getElementById('typed').value, '保存', 'typed text');
  for (const id of ['pm', 'tp', 'cm', 'pn'])
    assert(/[\u3400-\u9fff]/.test(doc.getElementById(id).textContent), id);
  assert.equal(doc.getElementById('free').textContent, '我是熊猫', 'unknown text stays (coverage rule)');
  assert.equal(w.localStorage.getItem('dc-studio-lang'), 'en');
  // sentences joined by Chinese punctuation are translated one by one
  assert.equal(
    L.translate(
      '清除缓存不影响歌曲和设置。分析缓存满了以后，新的分析会替换最久没用过的分析；被替换的歌曲下次打开时重新分析。',
    ),
    'Clearing the cache does not affect songs or settings. When the analysis cache is full, new analyses replace the least recently used ones; replaced songs are re-analysed when opened.',
  );
  // text the page adds later
  doc.body.insertAdjacentHTML('beforeend', '<button id="later">检查更新</button>');
  await tick();
  assert.equal(doc.getElementById('later').textContent, 'Check for updates');
  // silly on top of English, players' text still alone
  await L.setSilly(true);
  assert(doc.documentElement.classList.contains('silly'));
  assert.equal(doc.querySelector('h2').textContent, 'Local Junk Pile');
  assert.equal(doc.getElementById('pm').textContent, '保存了');
  await L.setSilly(false);
  // the globe menu
  doc.getElementById('langButton').click();
  const pick = doc.querySelector('[data-lang-pick="zh"]');
  assert(pick, 'globe menu');
  pick.click();
  await tick();
  assert.equal(L.lang, 'zh');
  assert.equal(doc.querySelector('h2').textContent, '本地歌曲库');
  assert.equal(doc.getElementById('n').textContent, '共 3 首');
  assert.equal(doc.getElementById('later').textContent, '检查更新');
  // effects are styles of the silly class, off under reduced motion
  const motion = read('css/motion.css');
  assert.match(motion, /prefers-reduced-motion:\s*no-preference[\s\S]*silly-quake/);
  assert.match(motion, /\.silly-pop/);
  console.log("6.21.0 batch: storage cards, globe 中文/English, silly maps, players' text untouched");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
