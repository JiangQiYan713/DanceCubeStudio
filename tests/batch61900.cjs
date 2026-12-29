'use strict';
/* 6.19.0: 设置 → 外观 → 字体 (system, three downloadable fonts, uploads), the ranking's player IDs and the team
   member row (five figures on the right). */
const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm'),
  assert = require('node:assert/strict');
const distFile = require('./dist-file.cjs'),
  read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

// The fonts: three WOFF2 files, optional (not downloaded with the site), each a part of DCOptional
const files = JSON.parse(read('dist/files.json')).files;
for (const name of ['minecraft-cjk-pixel', 'hengshui-gelpen', 'hengshui-fountainpen']) {
  const rel = 'optional/fonts/' + name + '.woff2',
    data = fs.readFileSync(path.join(__dirname, '../dist', rel));
  assert.equal(data.subarray(0, 4).toString('latin1'), 'wOF2', name);
  assert.ok(files.find((f) => f.path === rel)?.optional, rel + ' is optional');
  assert.match(read('dist/app/optional.js'), new RegExp(`path: '${rel}',\\s*binary: true`));
}
assert.ok(fs.statSync(path.join(__dirname, '../dist/optional/fonts/minecraft-cjk-pixel.woff2')).size < 3e6);
// fonts stay over site updates; the page applies them through CSS variables
const optional = read('dist/app/optional.js');
assert.match(optional, /!PARTS\[id\]\.binary\) await remove\(id\)/);
assert.match(read('dist/css/base.css'), /font-family: var\(\s*--app-font,\s*system-ui/);
assert.match(read('dist/css/play.css'), /var\(\s*--app-font/);
assert.ok(!/font-family: Inter/.test(read('dist/css/base.css')));
const settings = read('dist/js/settings/web-settings.js');
assert.match(settings, /\['appearance', '外观', \['look', 'font',/);
assert.match(read('dist/index.html'), /app\/optional\.js[^\n]*\n\s*<script src="app\/fonts\.js/);

// DCFonts: canvases get the chosen font first; monospace stays unless asked
class Ctx {
  set font(v) {
    this._f = v;
  }
  get font() {
    return this._f;
  }
}
const html = {
  style: {
    props: {},
    setProperty(k, v) {
      this.props[k] = v;
    },
    removeProperty(k) {
      delete this.props[k];
    },
  },
  dataset: {},
};
const store = { 'dc-studio-font': JSON.stringify({ id: 'upload:abc', mono: false }) };
const ctx = {
  console,
  CanvasRenderingContext2D: Ctx,
  localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = v) },
  document: { documentElement: html, fonts: { add() {}, delete() {} } },
  FontFace: class {
    constructor(name) {
      this.family = name;
    }
    load() {
      return Promise.resolve(this);
    }
  },
  indexedDB: {
    open() {
      const r = {};
      setTimeout(() => {
        r.result = {
          transaction: () => {
            const t = {};
            t.objectStore = () => ({
              get: () => {
                const q = {};
                setTimeout(() => {
                  q.result = { data: new ArrayBuffer(8) };
                  t.oncomplete();
                });
                return q;
              },
            });
            return t;
          },
        };
        r.onsuccess();
      });
      return r;
    },
  },
  toast() {},
  esc: (s) => String(s),
};
ctx.window = ctx;
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(read('dist/app/fonts.js'), ctx);
(async () => {
  assert.equal(await ctx.DCFonts.apply(), true);
  assert.match(html.style.props['--app-font'], /^"DCFont-upload_abc", system-ui/);
  assert.equal(html.style.props['--app-mono'], undefined);
  const c = new Ctx();
  c.font = '600 12px system-ui, sans-serif';
  assert.equal(c.font, '600 12px "DCFont-upload_abc", system-ui, sans-serif');
  c.font = 'bold 9px monospace';
  assert.equal(c.font, 'bold 9px monospace');

  // The ranking: each player's ID; with an account it opens the player's page
  const pub = read('dist/js/account/public-data.js');
  assert.match(pub, /data-pub-player="\$\{id\}"/);
  assert.match(pub, /on\('\[data-pub-player\]'/);
  assert.match(read('dist/js/account/account.js'), /openPlayer: active\(\) \? openPlayer : null/);

  // The team member row: left avatar / name / role; right 最近活跃 加入时间 本月积分 总积分 战力值
  const t = { console, localStorage: null };
  t.globalThis = t;
  vm.createContext(t);
  for (const f of ['account-core', 'account-team']) vm.runInContext(fs.readFileSync(distFile(f), 'utf8'), t);
  const row = t.DCAccountTeam.row(
    {
      UserID: 7,
      UserName: '队员',
      MemberType: 4,
      MemberTypeText: '精英成员',
      LastAccessText: '1个月内',
      AddTime: '2024-03-05 18:00:00',
      PointCurMonth: 12,
      PointTotal: 3456,
      LvRatio: 900,
    },
    (s) => String(s),
  );
  const labels = [...row.matchAll(/<small>([^<]+)<\/small><b>/g)].map((m) => m[1]);
  assert.deepEqual(labels, ['最近活跃', '加入时间', '本月积分', '总积分', '战力值']);
  assert.match(row, /2024年3月5日/);
  assert.match(row, /team-member-name"><b>队员<\/b><small><span class="team-role role-4">精英成员/);
  assert.equal(t.DCAccountTeam.day(''), '—');
  console.log('6.19.0 batch: fonts, ranking player IDs, team member row');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
