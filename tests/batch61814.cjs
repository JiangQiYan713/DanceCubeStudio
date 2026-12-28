'use strict';
/* 6.18.14: 私信 rows keep “名字 | ID” on the first line (the preview no longer replaces the ID); tabs by year of
   the last message, newest first, only years with conversations; conversations with unread messages are not
   read and take the year of the one above; 最近游玩 / 最佳成绩 rows show “曲名 | 歌曲 ID”. */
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
  // the ID on the first line, before and after the preview
  const first = (id) =>
    body.querySelector(`[data-chat="${chats.findIndex((c) => c.UserID === id)}"] .chat-name`);
  assert.match(first(501).textContent, /^甲 \| 501$/);
  assert.equal(first(501).querySelector('.row-id').textContent, ' | 501');
  await until(() => !/还剩/.test(body.querySelector('#chatYearsLoad').textContent), 'every time read');
  assert.match(first(501).textContent, /^甲 \| 501$/, 'the preview does not replace the ID');
  assert.match(body.querySelector('[data-chat="0"] small').textContent, /你好 501/);
  // unread is not read
  assert.ok(!calls.some((c) => c[1].otherId === 503));
  // tabs: this year, last year, three years ago; none for two years ago
  const tabs = [...body.querySelectorAll('.chat-years [data-year]')].map((b) => +b.textContent);
  assert.deepEqual(tabs, [now, now - 1, now - 3]);
  const shown = () =>
    [...body.querySelectorAll('.chat-list > li')]
      .filter((li) => !li.hidden)
      .map((li) => li.querySelector('b').textContent)
      .join('');
  assert.equal(body.querySelector('.chat-years [aria-selected="true"]').textContent, String(now));
  assert.equal(shown(), '甲');
  body.querySelector(`[data-year="${now - 1}"]`).click();
  assert.equal(shown(), '乙丙丁', 'unread 丙 takes the year of 乙 above it');
  body.querySelector(`[data-year="${now - 3}"]`).click();
  assert.equal(shown(), '戊己', 'no time: the year above');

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
