'use strict';
/* 6.18.18 上次游玩: the last visit from GetLastPlay (newest plays in a row on one machine, at most 30 minutes
   apart) and the official 玩家游戏参数详情 (ReplyTextItem/GetAllList for that machine, as a machine's QR page
   shows it): figures and 点灯状态; 新增金币 and the advertisement left out. */
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  assert = require('node:assert/strict'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom');

const w = new JSDOM('<!doctype html><div id="body"></div>', { runScripts: 'outside-only' }).window,
  d = w.document;
for (const name of ['core', 'account-core', 'account-records'])
  w.eval(fs.readFileSync(distFile(name), 'utf8'));
const R = w.DCAccountRecords;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const at = (h, m) => `2026-12-20 ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`;
const M = 1111111111111111111n.toString();
const rows = [
  {
    MachineID: M,
    RecordTime: at(20, 50),
    MusicName: 'a',
    PlayerPercent: 9800,
    ComboCount: 100,
    PlayerMiss: 0,
  },
  {
    MachineID: M,
    RecordTime: at(20, 40),
    MusicName: 'b',
    PlayerPercent: 9600,
    ComboCount: 100,
    PlayerMiss: 2,
  },
  {
    MachineID: M,
    RecordTime: at(20, 15),
    MusicName: 'c',
    PlayerPercent: 9400,
    ComboCount: 100,
    PlayerMiss: 0,
  },
  // more than 30 minutes before: another visit
  { MachineID: M, RecordTime: at(19, 30), MusicName: 'd', PlayerPercent: 9000 },
  { MachineID: '22', RecordTime: at(19, 20), MusicName: 'e', PlayerPercent: 9000 },
];
const s = R.lastSession(rows);
assert.equal(s.machine, M);
assert.equal(s.rows.map((r) => r.MusicName).join(), 'a,b,c');
assert.equal(s.end - s.start, 35 * 60000);
// another machine ends the visit even within 30 minutes
const s2 = R.lastSession([rows[4], { ...rows[3], RecordTime: at(19, 15) }]);
assert.equal(s2.rows.length, 1);
assert.equal(R.lastSession([]), null);

const items = [
  { ItemType: 1, Title: '游戏昵称', Content: '某人', IsEnabled: true },
  { ItemType: 2, Title: '我的战队', Content: '某队', IsEnabled: true },
  { ItemType: 3, Title: '称号', Content: '某称号', IsEnabled: true },
  { ItemType: 13, Title: '对战胜率', Content: '50.00%', IsEnabled: true },
  { ItemType: 10, Title: '新增金币', Content: '943', IsEnabled: true },
  {
    ItemType: 8,
    Title: '点灯状态',
    Content: '已点灯（某地 某店）\r\n[点灯玩家：某人]',
    ContentText: '已点灯（某地 某店）\r\n[点灯玩家：某人]',
    IsEnabled: true,
  },
  { ItemType: 0, Title: '音乐工坊', Content: '广告', IsEnabled: true },
  { ItemType: 5, Title: '游玩次数', Content: '<b>1</b>', IsEnabled: true },
  { ItemType: 6, Title: '隐藏', Content: 'x', IsEnabled: false },
];
const box = d.getElementById('body');
box.innerHTML = R.lastPlayCard(s, items, { esc });
const text = box.textContent;
assert.match(text, /上次游玩/);
assert.match(box.querySelector('.last-play-stats').textContent, /3 首/);
assert.match(box.querySelector('.last-play-stats').textContent, /96\.00%/);
assert.match(box.querySelector('.last-play-stats').textContent, /全连2 首/);
assert.match(box.querySelector('.last-play-light').innerHTML, /某店）<br>\[点灯玩家/);
const titles = [...box.querySelectorAll('.last-play-figures dt')].map((x) => x.textContent);
assert.equal(titles.join(), '对战胜率,游玩次数'); // (6.18.24: 游戏昵称 / 称号 / 战队 are on the page already)
assert.ok(!/943|广告|隐藏/.test(text), '新增金币, the advertisement and disabled rows left out');
assert.ok(!box.querySelector('.last-play-figures b'), 'content is text');
// without the official page: the visit only
box.innerHTML = R.lastPlayCard(s, [], { esc });
assert.ok(box.querySelector('.last-play-stats') && !box.querySelector('.last-play-light'));
assert.equal(R.lastPlayCard(null, items, { esc }), '');
// the request path passes the account check of account.js
const acc = fs.readFileSync(distFile('account'), 'utf8');
assert.match(
  acc,
  /request\('\/api\/ReplyTextItem\/GetAllList', \{\s*params: \{ machineId: session\.machine, gold: '' \}/,
);
// 19-digit machine IDs stay exact (rounded, the service does not find the machine)
const A = w.DCAccountCore;
const parsed = JSON.parse(
  A.exactIds('[{"MachineID":1234567890987654321,"MusicID":123,"UserID":42,"Score":12345678901234567}]'),
);
assert.equal(parsed[0].MachineID, '1234567890987654321');
assert.equal(parsed[0].MusicID, 123);
assert.equal(parsed[0].UserID, 42);
assert.equal(typeof parsed[0].Score, 'number', 'only ID fields');
assert.equal(JSON.parse(A.exactIds('{"OtherId": 1234567890123456789 }')).OtherId, '1234567890123456789');
assert.ok(acc.includes('JSON.parse(A.exactIds(text))'));
console.log('6.18.18 batch: 上次游玩 visit and 玩家游戏参数详情');
