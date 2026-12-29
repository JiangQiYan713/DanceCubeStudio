'use strict';
/* 6.18.14: 私信 rows keep “名字 | ID” on the first line (the preview no longer replaces the ID); (6.18.17: the
   year tabs are gone: nothing is read per conversation for the list); 最近游玩 / 最佳成绩 rows show “曲名 | 歌曲 ID”. */
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  assert = require('node:assert/strict'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom');

const dom = new JSDOM('<!doctype html><div id="body"></div>', {
    runScripts: 'outside-only',
    url: 'https://fixture.invalid/',
  }),
  w = dom.window,
  d = w.document;
for (const name of ['core', 'account-core', 'account-feedback', 'account-records', 'account-messages'])
  w.eval(fs.readFileSync(distFile(name), 'utf8'));
const M = w.DCAccountMessages,
  R = w.DCAccountRecords,
  body = d.getElementById('body');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const until = async (test, what) => {
  for (let i = 0; i < 400 && !test(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(test(), what);
};
const now = new Date().getFullYear();
// newest first, as the official list; 503 has unread messages, 506 has no time
const chats = [
  { UserID: 501, UserName: '甲', HeadimgURL: '', UnReadCount: 0 },
  { UserID: 502, UserName: '乙', HeadimgURL: '', UnReadCount: 0 },
  { UserID: 503, UserName: '丙', HeadimgURL: '', UnReadCount: 2 },
  { UserID: 504, UserName: '丁', HeadimgURL: '', UnReadCount: 0 },
  { UserID: 505, UserName: '戊', HeadimgURL: '', UnReadCount: 0 },
  { UserID: 506, UserName: '己', HeadimgURL: '', UnReadCount: 0 },
];
const last = {
  501: `${now}-03-01 10:00:00`,
  502: `${now - 1}-12-01 10:00:00`,
  504: `${now - 1}-02-01 10:00:00`,
  505: `${now - 3}-05-01 10:00:00`, // nothing two years ago: no tab for it
  506: '',
};
const calls = [];
const request = async (path, { params = {} } = {}) => {
  calls.push([path, params]);
  if (path === '/api/Message/GetChatList') return JSON.parse(JSON.stringify(chats));
  if (path === '/api/Message/GetMessageListByOtherID')
    return {
      MessageList: [{ Content: '<p>你好 ' + params.otherId + '</p>', SendTime: last[params.otherId] }],
    };
  throw Error('unexpected ' + path);
};

(async () => {
  await M.render({
    part: 'chats',
    request,
    esc,
    me: () => 1,
    body: () => body,
    status: () => {},
    isCurrent: () => true,
    openPlayer: () => {},
  });
  // the ID on the first line; 6.18.17: no year tabs and nothing read per conversation for the list
  const first = (id) =>
    body.querySelector(`[data-chat="${chats.findIndex((c) => c.UserID === id)}"] .chat-name`);
  assert.match(first(501).textContent, /^甲 \| 501$/);
  assert.equal(first(501).querySelector('.row-id').textContent, ' | 501');
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(!body.querySelector('.chat-years'), 'no year tabs');
  assert.ok(!calls.some((c) => c[0] === '/api/Message/GetMessageListByOtherID'), 'nothing read for the list');
  assert.equal(body.querySelectorAll('.chat-list > li:not([hidden])').length, chats.length);
  // opening one reads it; its row then shows the last message and keeps the ID
  body.querySelector('[data-chat="0"]').click();
  await until(() => /你好 501/.test(body.querySelector('[data-chat="0"] small').textContent), 'last message');
  assert.match(first(501).textContent, /^甲 \| 501$/, 'the preview does not replace the ID');
  assert.equal(calls.filter((c) => c[0] === '/api/Message/GetMessageListByOtherID').length, 1);

  // records: “曲名 | 歌曲 ID”
  const play = {
    MusicID: 3001,
    MusicName: '歌',
    MusicLevel: 12,
    MusicLev: 3,
    RecordTime: '2026-01-01 10:00:00',
    PlayerScore: 1000,
    PlayerPercent: 9000,
  };
  const row = d.createElement('div');
  row.innerHTML = R.playRow(play, 0, { esc });
  assert.equal(row.querySelector('h5').textContent, '歌 | 3001');
  assert.equal(row.querySelector('h5 .row-id').textContent, ' | 3001');
  row.innerHTML = R.bestRow(play, 0, { esc });
  assert.equal(row.querySelector('h5').textContent, '歌 | 3001');
  row.innerHTML = R.playRow({ ...play, MusicID: 0 }, 0, { esc });
  assert.equal(row.querySelector('h5').textContent, '歌');
  console.log('6.18.14 batch: chat name | ID, chats by year, song IDs in records');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
