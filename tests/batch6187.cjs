'use strict';
/* 6.18.7: folded comparison in HANDS.md, no page zoom on phones, consent withdraw first, editor tools and
   编辑区设置 only in the editor, 设置 → 声音, no sideways scrolling, 可选组件 page (玩法分析 optional), 消息与社区
   in 官方账号, the redesigned 皮肤工坊. */
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom');
const dist = path.join(__dirname, '../dist'),
  read = (rel) => fs.readFileSync(path.join(dist, rel), 'utf8'),
  index = read('index.html');

// 1 HANDS.md: the comparison with V26 is folded
const docs = read('app/documents.js');
assert.ok(/docs-fold/.test(docs) && /点击展开/.test(docs));
// 2 phones and tablets: no pinch zoom of the page
assert.ok(/user-scalable=no/.test(index) && /maximum-scale=1/.test(index));
assert.ok(/gesturestart/.test(read('app/device.js')));
// 3 撤回同意 on the first row of 制谱须知
const consent = fs.readFileSync(distFile('chart-consent'), 'utf8');
assert.ok(/consent-state/.test(consent));
// 4 editor 工具: 玩法分析 and 谱面试玩 hidden (opened from the difficulty window)
assert.ok(/id="handsBtn"\s+class="lab-action"\s+hidden/.test(index));
assert.ok(/id="playLabBtn"\s+class="lab-action"\s+hidden/.test(index));
// 6 no sideways scrolling on phones
const phone = read('css/phone.css');
for (const sel of ['.settings-tabs', '.lib-tabs', '.play-nav', '.markdown-body table', '.play-pad-table tr'])
  assert.ok(phone.includes(sel), sel);
assert.ok(/data-label="点击距离"/.test(fs.readFileSync(distFile('play-lab'), 'utf8')));
// 7 玩法分析 is an optional component; files.json marks its files; index.html does not load them
const optional = read('app/optional.js'),
  files = JSON.parse(read('files.json')).files;
assert.ok(/hands: \{/.test(optional) && /async function panel/.test(optional) && /fetchOnly/.test(optional));
for (const f of [
  'hands-stage',
  'hands-view',
  'hands',
  'hands-config',
  'hands-patterns',
  'hands-worker',
  'fenglv-hands',
])
  assert.ok(files.find((x) => x.path === `js/chart/${f}.js`)?.optional, f);
assert.ok(!/js\/chart\/hands-(stage|view)\.js/.test(index));
assert.ok(/DCOptional\.worker\('hands'\)/.test(read('app/generator.js')));
assert.ok(/DCOptional\.ensure\('hands'\)/.test(read('app/labs.js')));
// the worker still runs alone (tools, tests) and inside the component's blob
assert.ok(/typeof DCHands === 'undefined'/.test(read('js/chart/hands-worker.js')));
// trade-off: 键位测试 alone from 设置; 谱面试玩 keeps a link to it
assert.ok(/KEY_PAGES = \['pads', 'status', 'keytest'\]/.test(fs.readFileSync(distFile('play-lab'), 'utf8')));
assert.ok(/playKeyLink/.test(fs.readFileSync(distFile('play-lab'), 'utf8')));
assert.ok(/window\.DCKeyTest = \(\) => openPlayLab\('keytest'\)/.test(read('app/labs.js')));
assert.ok(/root\.DCKeyTest/.test(fs.readFileSync(distFile('web-settings'), 'utf8')));
// 9 皮肤工坊: three parts, tabs on narrow screens, state of the draft
const skin = fs.readFileSync(distFile('skin'), 'utf8'),
  skinCss = read('css/skin.css');
assert.ok(/data-skin-view/.test(skin) && /skinState/.test(skin) && /markEdited/.test(skin));
assert.ok(/data-view='art'/.test(skinCss) && !/overflow-x: auto/.test(skinCss));

(async () => {
  // 5 + 4 设置: 声音 is a group; 谱面编辑区 / 预览画面 only in the editor's 编辑区设置
  {
    const dom = new JSDOM('<!doctype html><dialog id="modal"><div id="modalBody"></div></dialog>', {
        runScripts: 'outside-only',
        url: 'https://fixture.invalid/',
      }),
      w = dom.window,
      d = w.document;
    w.HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    // a 2D context that draws nothing (the cursor page paints samples)
    w.HTMLCanvasElement.prototype.getContext = () =>
      new Proxy(
        {},
        {
          get: (t, k) => (k in t ? t[k] : () => ({ addColorStop() {} })),
          set: (t, k, v) => ((t[k] = v), true),
        },
      );
    for (const file of ['core', 'units', 'settings-core', 'project', 'beat-sound', 'cursors', 'web-settings'])
      w.eval(fs.readFileSync(distFile(file), 'utf8'));
    let settings = w.DCSettings.normalize({ ...w.DCProject.DEFAULT_SETTINGS });
    const esc = (t) => String(t).replace(/[&<>"]/g, (x) => `&#${x.charCodeAt(0)};`);
    const hooks = {
      settings: () => settings,
      esc,
      header: (t) => '<h3>' + esc(t) + '</h3>',
      open: (html) => {
        d.getElementById('modalBody').innerHTML = html;
        d.getElementById('modal').open = true;
      },
      get: async () => undefined,
      put: async () => {},
      download: () => {},
      toast: () => {},
      refresh: () => 120,
      changed: () => {},
      commit: async (v) => (settings = w.DCSettings.normalize(v)),
    };
    await w.DCWebSettings.init(hooks);
    w.DCWebSettings.open();
    const groups = [...d.querySelectorAll('[data-settings-group]')].map((b) => b.textContent);
    assert.ok(groups.includes('声音'), groups.join());
    assert.ok(!groups.includes('编辑区'), 'the editor-only group is not in 网页设置');
    const visible = (key) => !d.querySelector(`[data-settings-tab="${key}"]`).hidden;
    d.querySelector('[data-settings-group="chart"]').click();
    assert.ok(visible('editorlink') && !visible('editor') && !visible('preview'));
    d.querySelector('[data-settings-group="sound"]').click();
    assert.ok(visible('sound'));
    const sound = d.getElementById('settingsPage-sound').textContent;
    // 6.21.1: the 使用场景 matrix (sounds × scenes) replaced the list of where each is heard / set
    for (const word of ['主音乐', '节拍音', '正解音', '打击音', '使用场景一览', '界面音效'])
      assert.ok(sound.includes(word), word);
    assert.ok(d.querySelector('#settingsPage-sound [data-pref="volume"]'), 'the main volume is set here too');
    d.querySelector('[data-settings-group="system"]').click();
    assert.ok(visible('parts'));
    w.DCWebSettings.open({ scope: 'editor' });
    assert.ok(visible('editor') && visible('preview') && visible('sound') && !visible('look'));
  }

  // 8 消息与社区: tested with the real answers' shapes in batch6188.cjs (6.18.8)
  {
    const page = read('js/account/account-page.js');
    assert.ok(/'消息与社区'/.test(page) && /\['chats', '私信', 'mail'\]/.test(page));
    for (const icon of ['i-bell', 'i-mail', 'i-chat']) assert.ok(index.includes(`id="${icon}"`), icon);
  }
  console.log(
    '6.18.7 batch: docs fold, no zoom, consent row, editor-only settings, 声音, no sideways scroll, optional 玩法分析, 消息与社区, skin workshop',
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
