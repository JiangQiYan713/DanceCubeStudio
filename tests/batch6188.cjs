'use strict';
/* 6.18.8 消息与社区 with the real answers' shapes (checked against the official service, read only):
   私信 rows { UserID, UserName, HeadimgURL, UnReadCount }, a conversation { OtherUserInfo, MessageList },
   unread counts [私信, 系统通知, …]; 系统通知 keywords and reading one on open; 话题圈 opening on 日常 · 最新发布,
   author face / ID / pictures / official emoji, like, reply, delete one's own; avatars kept per user ID. */
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  assert = require('node:assert/strict'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom'),
  { indexedDB } = require(process.env.DC_FAKE_IDB || 'fake-indexeddb');

const dom = new JSDOM(
    '<!doctype html><button data-account-tab="notices"></button><button data-account-tab="chats"></button><div id="body"></div>',
    { runScripts: 'outside-only', url: 'https://fixture.invalid/' },
  ),
  w = dom.window,
  d = w.document;
w.indexedDB = indexedDB;
w.confirm = () => true;
let serial = 0;
w.URL.createObjectURL = () => 'blob:https://fixture.invalid/' + ++serial;
w.URL.revokeObjectURL = () => {};
const fetched = [];
w.fetch = async (url) => {
  fetched.push(url);
  return { ok: true, blob: async () => new w.Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }) };
};
for (const name of ['core', 'account-core', 'account-feedback', 'account-messages', 'account-faces'])
  w.eval(fs.readFileSync(distFile(name), 'utf8'));

const FACE = 'https://dance-user-file.oss-cn-shanghai.aliyuncs.com/images/headimg/502/132/1_2.jpg';
const notices = [
  {
    MessageID: 11,
    Content: '感谢您参与活动，您获得了奖励 金币 ×10',
    SendTime: '2026-12-27 14:22:34',
    IsRead: false,
  },
  {
    MessageID: 12,
    Content: '<img src=x onerror="window.hacked=1">有人赞了你的评论',
    SendTime: '2026-12-26 10:00:00',
    IsRead: true,
  },
];
const topicRow = (id, extra = {}) => ({
  TopicID: id,
  UserID: 300003,
  UserName: '测试者',
  HeadimgURL: FACE,
  AddTimeText: '2020-11-19 20:08',
  Content: '<p>今天也来跳舞<img src="static/emoji/emotion_002.png"></p>',
  VisitCount: 9,
  LikeCount: 3,
  ReplyCount: 1,
  IsLiked: false,
  ParentID: 0,
  PhotoList: [
    {
      Url: 'https://userfiles.shenghuayule.com/topic/a.jpg',
      Thumbnail: 'https://userfiles.shenghuayule.com/topic/a.jpg',
    },
  ],
  ...extra,
});
const calls = [];
let unread = [1, 1, 0];
const answers = {
  'GET /api/Message/GetUnreadCount': () => unread,
  'GET /api/Message/GetMessageList': () => ({ List: notices, RecordCount: 2 }),
  'GET /api/Message/GetMessageInfo': (p) => {
    const n = notices.find((x) => x.MessageID === p.messageId);
    n.IsRead = true; // the official service reads it now
    unread = [unread[0], 0, 0];
    return { ...n };
  },
  'GET /api/Message/GetChatList': () => [
    { UserID: 200002, HeadimgURL: FACE, UserName: '小测', UnReadCount: 1 },
  ],
  'GET /api/Message/GetMessageListByOtherID': () => {
    unread = [0, unread[1], 0];
    return {
      OtherUserInfo: { UserID: 200002, HeadimgURL: FACE, UserName: '小测' },
      MessageList: [
        {
          MessageID: 2,
          SendTime: '2026-12-22 18:41:40',
          ReceiverID: 100001,
          SenderID: 200002,
          Content: 'hihi',
          IsRead: false,
        },
        {
          MessageID: 3,
          SendTime: '2026-12-22 18:42:00',
          ReceiverID: 200002,
          SenderID: 100001,
          Content: '你好',
          IsRead: true,
        },
      ],
    };
  },
  'GET /api/Topic/GetBulletinUnread': () => 0,
  'GET /api/Topic/GetTopicList': (p) => ({
    List: [topicRow(100 + p.topictype * 10 + p.ordertype)],
    RecordCount: 1,
  }),
  'GET /api/Topic/GetTopic': (p) => topicRow(p.topicId, { IsAuthor: true }),
  'GET /api/Topic/GetReplies': () => [
    topicRow(900, {
      UserID: 100001,
      UserName: '我',
      ParentID: 112,
      Content: '<p>我的回复</p>',
      PhotoList: [],
    }),
    topicRow(901, {
      UserID: 5,
      UserName: '别人',
      ParentID: 112,
      Content: '<p>别人的回复</p>',
      PhotoList: [],
    }),
  ],
  'POST /api/Topic/LikeTopic': () => null,
  'POST /api/Topic/AddTopic': () => ({ TopicID: 902 }),
  'POST /api/Topic/DeleteTopic': () => null,
};
const request = async (path, { params = {}, method = 'GET', body } = {}) => {
  calls.push([method, path, params, body]);
  const f = answers[method + ' ' + path];
  if (!f) throw Error('unexpected ' + method + ' ' + path);
  return JSON.parse(JSON.stringify(f(params) ?? null));
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const statuses = [];
const h = (part) => ({
  part,
  request,
  esc,
  me: () => 100001,
  body: () => d.getElementById('body'),
  status: (t) => statuses.push(t),
  isCurrent: () => true,
  openPlayer: (id) => calls.push(['player', id]),
});
const until = async (test, what) => {
  for (let i = 0; i < 200 && !test(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(test(), what);
};
const M = w.DCAccountMessages,
  body = d.getElementById('body');

(async () => {
  // unread counts: [私信, 系统通知, …]
  assert.deepEqual({ ...M.unreadOf([3, 2, 0]) }, { chats: 3, notices: 2 });

  // 系统通知: keywords marked, HTML only as text, an unread one read by opening it
  await M.render(h('notices'));
  const marks = [...body.querySelectorAll('#msgNotices mark.msg-key')].map((m) => m.textContent);
  for (const k of ['活动', '奖励', '金币', '赞', '评论']) assert.ok(marks.includes(k), k);
  assert.equal(w.hacked, undefined, 'no markup of a notice runs');
  assert.ok(!body.querySelector('#msgNotices img'));
  assert.equal(body.querySelectorAll('#msgNotices > li.unread').length, 1);
  await until(() => /1 条未读/.test(body.textContent), 'unread notices shown');
  body.querySelector('[data-notice="0"]').click();
  await until(() => statuses.includes('已标为已读'), 'read on open');
  assert.equal(body.querySelectorAll('#msgNotices > li.unread').length, 0);
  assert.ok(calls.some((c) => c[1] === '/api/Message/GetMessageInfo' && c[2].messageId === 11));
  body.querySelector('[data-notice="1"]').click(); // already read: nothing asked
  assert.equal(calls.filter((c) => c[1] === '/api/Message/GetMessageInfo').length, 1);

  // 私信: name, face and the conversation from MessageList; the other one's ID opens the profile
  await M.render(h('chats'));
  assert.ok(/小测/.test(body.textContent));
  assert.equal(body.querySelector('.chat-row img.msg-face').getAttribute('src'), FACE);
  body.querySelector('[data-chat="0"]').click();
  await until(() => body.querySelectorAll('.chat-talk li').length === 2, 'conversation shown');
  const talk = [...body.querySelectorAll('.chat-talk li')];
  assert.ok(talk[0].textContent.includes('hihi') && !talk[0].classList.contains('mine'));
  assert.ok(talk[1].textContent.includes('你好') && talk[1].classList.contains('mine'));
  assert.ok(calls.some((c) => c[1] === '/api/Message/GetMessageListByOtherID' && c[2].otherId === 200002));
  body.querySelector('.chat-profile').click();
  assert.deepEqual(calls.at(-1), ['player', 200002]);
  await until(() => !d.querySelector('[data-account-tab="chats"] .tab-badge'), 'chat badge cleared');

  // 话题圈: opens on 日常 · 最新发布 with face, ID, picture and official emoji
  await M.render(h('topics'));
  const list = calls.filter((c) => c[1] === '/api/Topic/GetTopicList').at(-1)[2];
  assert.equal(list.topictype, 2);
  assert.equal(list.ordertype, 2);
  assert.equal(body.querySelector('#topicOrder').selectedOptions[0].textContent, '最新发布');
  const card = body.querySelector('.topic-card');
  assert.equal(card.querySelector('.msg-face').getAttribute('src'), FACE);
  assert.ok(card.querySelector('.comment-emoji').getAttribute('src').endsWith('emoji/emotion_002.png'));
  assert.ok(card.querySelector('.topic-photos img'));
  card.querySelector('[data-player="300003"]').click();
  assert.deepEqual(calls.at(-1), ['player', 300003]);
  card.querySelector('.topic-preview').click();
  await until(() => body.querySelectorAll('[data-reply]').length === 2, 'topic and replies');
  // like the topic
  body.querySelector('#topicLike').click();
  await until(() => /已赞 4/.test(body.querySelector('#topicLike').textContent), 'liked');
  assert.ok(calls.some((c) => c[0] === 'POST' && c[1] === '/api/Topic/LikeTopic' && c[2].topicId === 122));
  // only one's own reply can be deleted
  assert.ok(body.querySelector('[data-delete-reply="0"]') && !body.querySelector('[data-delete-reply="1"]'));
  assert.ok(body.querySelector('#topicDelete'), 'own topic (IsAuthor)');
  // reply to another reply
  body.querySelector('[data-reply-to="1"]').click();
  body.querySelector('.comment-input').innerHTML =
    '同意<img class="comment-emoji" src="assets/emoji/emotion_003.png">';
  body.querySelector('[data-comment-form]').dispatchEvent(new w.Event('submit', { cancelable: true }));
  await until(() => calls.some((c) => c[1] === '/api/Topic/AddTopic'), 'reply sent');
  const sent = calls.find((c) => c[1] === '/api/Topic/AddTopic');
  assert.equal(sent[0], 'POST');
  assert.equal(sent[3].ParentID, 901);
  assert.equal(sent[3].RefID, 112);
  assert.equal(JSON.stringify(sent[3].UserFileIDs), '[]');
  assert.equal(sent[3].Content, '<p>同意<img src="/static/emoji/emotion_003.png"></p>');
  await until(
    () =>
      body.querySelectorAll('[data-reply]').length === 2 &&
      body.querySelector('#topicReplyTo')?.textContent === '回复楼主',
    'reloaded',
  );
  // delete one's own reply
  body.querySelector('[data-delete-reply="0"]').click();
  await until(() => calls.some((c) => c[1] === '/api/Topic/DeleteTopic'), 'deleted');
  assert.deepEqual(
    calls.filter((c) => c[1] === '/api/Topic/DeleteTopic').map((c) => [c[0], c[2].topicId]),
    [['POST', 900]],
  );

  // avatars kept per user ID: fetched once, shown without a network
  const Fc = w.DCAccountFaces;
  assert.equal(await Fc.remember(100001, FACE, 'https://ts-asset.oss-cn-shanghai.aliyuncs.com/f.webp'), true);
  assert.ok(Fc.get(100001).face.startsWith('blob:') && Fc.get(100001).frame.startsWith('blob:'));
  assert.equal(fetched.length, 2);
  assert.equal(
    await Fc.remember(100001, FACE, 'https://ts-asset.oss-cn-shanghai.aliyuncs.com/f.webp'),
    false,
  );
  assert.equal(fetched.length, 2, 'unchanged addresses are not fetched again');
  w.fetch = async () => {
    throw Error('offline');
  };
  assert.equal(await Fc.remember(100001, FACE + '?new', ''), false, 'offline: the kept pictures stay');
  assert.ok(Fc.get(100001).face);
  const page = fs.readFileSync(distFile('account-page'), 'utf8');
  assert.ok(/DCAccountFaces\?\.get\(user\.id\)/.test(page) && /account-face-frame/.test(page));
  console.log(
    '6.18.8 batch: real chat shapes, notice keywords and read on open, topics with faces / pictures / emoji, like, reply, delete, kept avatars',
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
