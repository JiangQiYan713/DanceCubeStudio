'use strict';
/* 6.18.9: 系统通知 categories (by priority), new keywords, jumps to a topic / custom chart, unread shown as
   有 / 没有, mark all read; 私信 previews only for conversations without unread messages, sending plain text
   by default and HTML when asked; 发布话题 with the official payload; another player's best scores drawn like
   one's own (difficulty, time, cover). Shapes as the official service answers. */
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  assert = require('node:assert/strict'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom');

const dom = new JSDOM(
    '<!doctype html><button data-account-tab="notices"></button><button data-account-tab="chats"></button><div id="body"></div>',
    { runScripts: 'outside-only', url: 'https://fixture.invalid/' },
  ),
  w = dom.window,
  d = w.document;
w.confirm = () => true;
for (const name of [
  'core',
  'account-core',
  'account-feedback',
  'account-records',
  'account-messages',
  'account-player',
])
  w.eval(fs.readFileSync(distFile(name), 'utf8'));
const M = w.DCAccountMessages,
  body = d.getElementById('body');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const until = async (test, what) => {
  for (let i = 0; i < 200 && !test(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(test(), what);
};

const notices = [
  { MessageID: 1, Content: '感谢您参与双旦活动，您获得了奖励 头像框', IsRead: true, Url: '' },
  { MessageID: 2, Content: '恭喜你获得 天梯赛 第一名', IsRead: true, Url: '' },
  { MessageID: 3, Content: '小明给您赠送了“某首歌”', IsRead: true, Url: '' },
  {
    MessageID: 4,
    Content: '有人评论你的谱面《A》啦，去看看吧~',
    IsRead: false,
    Url: 'pages/mall/detail?type=2&id=11159',
  },
  { MessageID: 5, Content: '您的自制谱收入已到账', IsRead: true, Url: '' },
  { MessageID: 6, Content: '天梯赛 新赛季开始', IsRead: true, Url: '' },
  { MessageID: 7, Content: '你已加入战队', IsRead: true, Url: '' },
  { MessageID: 8, Content: '有人赞了你啦，去看看吧~', IsRead: true, Url: 'pages/home/topicDetail?id=777' },
];
const calls = [];
let unread = [1, 3, 0];
const topic = (id, extra = {}) => ({
  TopicID: id,
  UserID: 9,
  UserName: '某人',
  Content: '<p>话题</p>',
  PhotoList: [],
  ...extra,
});
const answers = {
  'GET /api/Message/GetUnreadCount': () => unread,
  'GET /api/Message/GetMessageList': () => ({ List: notices, RecordCount: notices.length }),
  'GET /api/Message/GetMessageInfo': (p) => {
    notices.find((x) => x.MessageID === p.messageId).IsRead = true;
    return {};
  },
  'POST /api/Message/SetRead': () => {
    unread = [unread[0], 0, 0];
    return null;
  },
  'GET /api/Message/GetChatList': () => [
    { UserID: 0, UserName: '系统' },
    { UserID: 201, UserName: '甲', HeadimgURL: '', UnReadCount: 0 },
    { UserID: 202, UserName: '乙', HeadimgURL: '', UnReadCount: 2 },
  ],
  'GET /api/Message/GetMessageListByOtherID': (p) => ({
    OtherUserInfo: { UserID: p.otherId },
    MessageList: [
      {
        MessageID: p.otherId,
        SenderID: p.otherId,
        Content: '最后一条 ' + p.otherId,
        SendTime: '2026-12-20 10:00:00',
      },
    ],
  }),
  'POST /api/Message/SendMessage': () => null,
  'GET /api/Topic/GetBulletinUnread': () => 0,
  'GET /api/Topic/GetTopicList': (p) => ({ List: [topic(100 + p.topictype)], RecordCount: 1 }),
  'GET /api/Topic/GetTopic': (p) => topic(p.topicId),
  'GET /api/Topic/GetReplies': () => [],
  'POST /api/Topic/AddTopic': () => ({ TopicID: 999 }),
  'GET /api/User/GetInfo': (p) => ({ UserID: p.userId, UserName: '别人' }),
  'GET /api/User/GetMyRankNew': () => [
    {
      MusicID: 24025,
      Name: '某官谱',
      OwnerType: 1,
      ItemRankList: [
        {
          MusicLev: 14,
          RecordTime: '2026-12-26 15:46:18',
          PlayerScore: 131655,
          ComboCount: 592,
          PlayerPercent: 9899,
          PlayerMiss: 2,
          MusicRank: 17,
        },
        {
          MusicLev: 3,
          RecordTime: '2026-11-01 10:00:00',
          PlayerScore: 90000,
          ComboCount: 300,
          PlayerPercent: 9500,
          PlayerMiss: 5,
          MusicRank: 9,
        },
      ],
    },
  ],
};
const request = async (path, { params = {}, method = 'GET', body } = {}) => {
  calls.push([method, path, params, body]);
  const f = answers[method + ' ' + path];
  if (!f) throw Error('unexpected ' + method + ' ' + path);
  return JSON.parse(JSON.stringify(f(params) ?? null));
};
const statuses = [];
let topicStart = null;
const h = (part) => ({
  part,
  request,
  esc,
  me: () => 100001,
  body: () => body,
  status: (t) => statuses.push(t),
  isCurrent: () => true,
  openPlayer: (id) => calls.push(['player', id]),
  openTopic: (id) => calls.push(['topic', id]),
  openMusic: (id) => calls.push(['music', id]),
  topicStart: () => {
    const id = topicStart;
    topicStart = null;
    return id;
  },
});

(async () => {
  // categories by priority
  const kinds = notices.map((n) => M.kindOf(n));
  assert.deepEqual(
    [...kinds],
    ['award', 'ladder', 'gift', 'chartComment', 'other', 'ladder', 'team', 'topicLike'], // 6.18.12 rules
  );
  // new keywords, 自制谱收入 as one mark
  const m = M.marked('自制谱收入 战队 天梯赛', esc);
  assert.equal(
    m,
    '<mark class="msg-key">自制谱收入</mark> <mark class="msg-key">战队</mark> <mark class="msg-key">天梯赛</mark>',
  );
  assert.deepEqual({ ...M.targetOf(notices[3]) }, { kind: 'music', id: 11159 });
  assert.deepEqual({ ...M.targetOf(notices[7]) }, { kind: 'topic', id: 777 });

  // notices: tabs (全部 first), only 有 / 没有 unread, filter, jump, mark all read
  await M.render(h('notices'));
  // 6.18.11: two levels — groups first, kinds under a group of several
  const tabs = [...body.querySelectorAll('[data-group]')].map((b) => b.firstChild.textContent);
  assert.deepEqual(tabs, ['全部', '奖励与赠送', '自制谱', '话题圈', '排位赛', '战队', '旧版提醒', '未分类']);
  assert.equal(body.querySelector('[data-group="all"]').getAttribute('aria-selected'), 'true');
  assert.ok(body.querySelector('.notice-subkinds').hidden);
  assert.equal(body.querySelectorAll('#msgNotices [data-notice]').length, notices.length);
  await until(() => body.querySelector('#msgUnread').textContent === '有未读通知', 'unread as yes / no');
  assert.ok(!/\d+ 条未读/.test(body.querySelector('#msgUnread').textContent));
  await until(() => d.querySelector('[data-account-tab="notices"] .tab-badge.dot'), 'a dot, no number');
  assert.equal(d.querySelector('[data-account-tab="notices"] .tab-badge').textContent, '');
  body.querySelector('[data-group="reward"]').click();
  assert.ok(!body.querySelector('.notice-subkinds').hidden);
  assert.deepEqual(
    [...body.querySelectorAll('.notice-subkinds [data-kind]')].map((b) => b.firstChild.textContent),
    ['宝箱', '活动奖励', '系统赠送', '用户赠送', '段位奖励', '金币翻倍'],
  );
  assert.ok(!body.querySelector('#msgNotices [data-notice]'), 'nothing until a kind is picked');
  body.querySelector('[data-kind="award"]').click();
  assert.equal(body.querySelectorAll('#msgNotices [data-notice]').length, 1);
  body.querySelector('[data-group="team"]').click(); // one kind: its notices at once
  assert.ok(body.querySelector('.notice-subkinds').hidden);
  assert.equal(body.querySelectorAll('#msgNotices [data-notice]').length, 1);
  body.querySelector('[data-group="topic"]').click();
  body.querySelector('[data-kind="topicLike"]').click();
  assert.equal(body.querySelectorAll('#msgNotices [data-notice]').length, 1);
  body.querySelector('#msgNotices [data-notice]').click(); // 赞 → its topic
  await until(() => calls.some((c) => c[0] === 'topic'), 'topic jump');
  assert.deepEqual(
    calls.find((c) => c[0] === 'topic'),
    ['topic', 777],
  );
  body.querySelector('[data-group="custom"]').click();
  body.querySelector('[data-kind="chartComment"]').click();
  body.querySelector('#msgNotices [data-notice]').click(); // unread: read first, then the chart
  await until(() => calls.some((c) => c[0] === 'music'), 'chart jump');
  assert.ok(calls.some((c) => c[1] === '/api/Message/GetMessageInfo' && c[2].messageId === 4));
  assert.deepEqual(
    calls.find((c) => c[0] === 'music'),
    ['music', 11159],
  );
  body.querySelector('#msgAllRead').click();
  await until(() => calls.some((c) => c[0] === 'POST' && c[1] === '/api/Message/SetRead'), 'all read');
  assert.equal(calls.find((c) => c[1] === '/api/Message/SetRead')[2].msgType, 1);
  await until(() => body.querySelector('#msgUnread').textContent === '没有未读', 'none unread now');

  // chats: previews only where nothing is unread (reading would mark it read)
  await M.render(h('chats'));
  assert.equal(body.querySelectorAll('[data-chat]').length, 2, 'the system row (UserID 0) is left out');
  await until(() => /最后一条 201/.test(body.textContent), 'preview of a read conversation');
  assert.ok(body.querySelector('[data-chat="0"] time').textContent.includes('2026'));
  assert.ok(/2 条未读/.test(body.querySelector('[data-chat="1"]').textContent));
  assert.ok(
    !calls.some((c) => c[1] === '/api/Message/GetMessageListByOtherID' && c[2].otherId === 202),
    'an unread conversation is not read for a preview',
  );
  // sending: plain text by default, formats only when asked
  body.querySelector('[data-chat="0"]').click();
  await until(() => body.querySelector('#msgChat .chat-talk'), 'conversation');
  const send = (html) => {
    body.querySelector('#msgChat .comment-input').innerHTML = html;
    body
      .querySelector('#msgChat [data-comment-form]')
      .dispatchEvent(new w.Event('submit', { cancelable: true }));
  };
  send('你好 <strong>加粗</strong>');
  await until(() => calls.filter((c) => c[1] === '/api/Message/SendMessage').length === 1, 'sent');
  let sent = calls.filter((c) => c[1] === '/api/Message/SendMessage').at(-1);
  assert.equal(sent[0], 'POST');
  assert.equal(sent[3].ReceiverID, 201);
  assert.equal(sent[3].Content, '你好 加粗');
  await until(() => statuses.includes('私信已发送'), 'sent status');
  body.querySelector('#chatRich').checked = true;
  send('你好 <strong>加粗</strong><img class="comment-emoji" src="assets/emoji/emotion_002.png">');
  await until(
    () => calls.filter((c) => c[1] === '/api/Message/SendMessage').length === 2,
    'sent with formats',
  );
  sent = calls.filter((c) => c[1] === '/api/Message/SendMessage').at(-1);
  assert.equal(sent[3].Content, '<p>你好 <strong>加粗</strong><img src="/static/emoji/emotion_002.png"></p>');

  // 发布话题: the official payload, emoji as static/emoji, then the board's newest
  await M.render(h('topics'));
  body.querySelector('#topicNew').click();
  assert.deepEqual(
    [...body.querySelectorAll('#topicBoard option')].map((o) => o.textContent),
    ['日常', '攻略', '成绩', '招新'],
  );
  body.querySelector('#topicBoard').value = '3';
  body.querySelector('#topicCompose .comment-input').innerHTML =
    '好久没回来啦~<img class="comment-emoji" src="assets/emoji/emotion_010.png">';
  body
    .querySelector('#topicCompose [data-comment-form]')
    .dispatchEvent(new w.Event('submit', { cancelable: true }));
  await until(() => calls.some((c) => c[1] === '/api/Topic/AddTopic'), 'posted');
  const post = calls.find((c) => c[1] === '/api/Topic/AddTopic');
  assert.equal(
    JSON.stringify(post[3]),
    JSON.stringify({
      Content: '<p>好久没回来啦~<img src="static/emoji/emotion_010.png"></p>',
      UserFileIDs: [],
      ReplyForbidden: false,
      VideoList: [],
      TopicType: 3,
    }),
  );
  await until(() => {
    const last = calls.filter((c) => c[1] === '/api/Topic/GetTopicList').at(-1)[2];
    return last.topictype === 3 && last.ordertype === 2;
  }, 'the board posted to, newest first');
  // a notice's topic opens straight away
  topicStart = 777;
  await M.render(h('topics'));
  await until(() => calls.some((c) => c[1] === '/api/Topic/GetTopic' && c[2].topicId === 777), 'start topic');

  // another player's best scores: one row per chart, newest first, difficulty and time shown
  let covered = null;
  w.DCAccountPeople = { privateProfile: () => false, publicValues: () => [], portrait: () => '' };
  await w.DCAccountPlayer.open(
    { request, esc, me: 100001, covers: (rows, view, box) => (covered = { rows, box }) },
    55,
  );
  await until(() => d.querySelectorAll('.player-best .best-row').length === 2, 'best rows');
  const rows = [...d.querySelectorAll('.player-best .best-row')];
  assert.ok(/达成 2026-12-26 15:46/.test(rows[0].textContent), 'record time');
  assert.ok(/17/.test(rows[0].querySelector('.tier-chip').textContent), 'difficulty');
  assert.ok(/达成 2026-11-01/.test(rows[1].textContent));
  assert.equal(covered.rows.length, 2, 'covers asked for the shown rows');
  assert.ok(covered.box.classList.contains('player-best'));
  console.log(
    '6.18.9 batch: notice categories, keywords, jumps, mark all read, chat previews and sending, posting a topic, player best scores',
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
