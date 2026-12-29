'use strict';
/* 6.18.10: 话题赞 / 自制谱评论赞 / 恭喜您获得; a notice's reply link (repliesDetail) opens the reply in its
   topic with its own replies, or keeps the number when the post is gone; topic numbers; replies under a
   reply; pictures in a viewer (name, format, size) instead of a download. Shapes as the service answers. */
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
w.URL.createObjectURL = () => 'blob:https://fixture.invalid/1';
w.URL.revokeObjectURL = () => {};
w.fetch = async () => ({
  ok: true,
  blob: async () => new w.Blob([new Uint8Array(2048)], { type: 'image/jpeg' }),
});
for (const name of ['core', 'account-core', 'account-feedback', 'account-messages', 'account-image'])
  w.eval(fs.readFileSync(distFile(name), 'utf8'));
const M = w.DCAccountMessages,
  V = w.DCImageView,
  body = d.getElementById('body');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const until = async (test, what) => {
  for (let i = 0; i < 200 && !test(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(test(), what);
};
const PIC = 'https://dance-user-file.oss-cn-shanghai.aliyuncs.com/topic/1_2.jpg';

// the rules, in order
const kind = (Content, Url = '') => M.kindOf({ Content, Url });
assert.equal(kind('恭喜您获得 头像框'), 'systemGift'); // 6.18.15
assert.equal(kind('恭喜你获得 头像框'), 'award');
assert.equal(kind('恭喜您获得福运新春宝箱+1'), 'chest');
assert.equal(kind('【RYC联动】游玩有礼-活动一：恭喜您完成联动曲，获得S3高级宝箱×1'), 'chest');
assert.equal(kind('有人赞了你啦，去看看吧~', 'pages/home/topicDetail?id=1'), 'topicLike');
assert.equal(kind('有人赞了你啦，去看看吧~', 'pages/home/repliesDetail?id=2'), 'topicLike');
assert.equal(kind('有人赞了你啦，去看看吧~', 'pages/mall/detail?id=3&type=2'), 'chartLike');
assert.equal(kind('有人赞了你啦，去看看吧~'), 'other');
assert.equal(kind('有人评论你啦，去看看吧~', 'pages/home/repliesDetail?id=400002'), 'topicComment');
// 6.18.12, the user's rules
assert.equal(kind('沐沐给您赠送了“歌”'), 'gift');
assert.equal(kind('您上个月的自制谱收入已到账，共10金币，请注意查收。'), 'customIncome');
assert.equal(kind('您的曲目申请已于2025-07-13完成审核，结果为已通过'), 'customReview');
assert.equal(kind('您的自制谱未通过审核'), 'customReview');
assert.equal(kind('经举报核实，您因为发表引战内容，现已禁止发送、回复话题圈内容'), 'topicReport');
assert.equal(kind('有人评论你的谱面《A》啦，去看看吧~'), 'chartComment');
assert.equal(kind('自制谱活动说明'), 'other'); // 6.18.15: no 其他自制谱
assert.equal(kind('作者已回复你对谱面《A》的评论啦，去看看吧~'), 'chartReply');
assert.equal(kind('系统已给您赠送了“歌”'), 'systemGift');
assert.equal(kind('系统已给您赠送了“宝箱”'), 'chest');
assert.equal(kind('舞立方基地给您赠送了“歌”'), 'systemGift');
assert.equal(kind('恭喜您获得高级宝箱+1'), 'chest');
assert.equal(kind('第1期段位活动已结束，您通过了第4段位，奖励已发放。'), 'rankReward');
// 6.18.13
assert.equal(kind('尊敬的“某人”，距您上次使用APP至今，您已累计获得了86金币！'), 'coinGain');
assert.equal(kind('您在[2025春节金币翻倍]中获得了“100金币”。'), 'coinDouble');
assert.equal(kind('您已满足[2025年春节打歌有礼]的奖励条件，奖励“头像框”已发放。'), 'award');
assert.equal(kind('本赛季全民星赛已结束，您获得了“星耀”排位称号，奖励已发放。'), 'star');
assert.equal(kind('本赛季天梯赛已结束，您获得了“钻石”段位，奖励已发放。'), 'ladder');
assert.equal(kind('您在某地召唤了“歌”，已发放10金币奖励。'), 'other');
assert.deepEqual(
  { ...M.targetOf({ Url: 'pages/home/repliesDetail?id=400002' }) },
  { kind: 'reply', id: 400002 },
);
assert.deepEqual(
  [...M.KINDS.map((k) => k[0])],
  [
    'chest',
    'systemGift',
    'ladder',
    'rankReward',
    'award',
    'coinDouble',
    'coinGain',
    'gift',
    'customIncome',
    'customReview',
    'topicReport',
    'topicComment',
    'chartReply',
    'chartComment',
    'star',
    'team',
    'topicLike',
    'chartLike',
  ],
);
// every kind in exactly one group
for (const [k] of [...M.KINDS, ['other']])
  assert.ok(M.GROUPS.filter((g) => g[2].includes(k)).length === 1, k);
assert.equal(M.groupOf('chartLike'), 'custom');
assert.equal(M.groupOf('topicLike'), 'topic');

const calls = [];
const posts = {
  400001: {
    TopicID: 400001,
    Lev: 1,
    ParentID: 0,
    RootID: 0,
    UserID: 7,
    UserName: '楼主',
    Content: '<p>原帖</p>',
    ReplyCount: 1,
    PhotoList: [{ Url: PIC, Thumbnail: PIC }],
  },
  400002: {
    TopicID: 400002,
    Lev: 2,
    ParentID: 400001,
    RootID: 400001,
    UserID: 100001,
    UserName: '我',
    Content: '<p>我的回复</p>',
    ReplyCount: 1,
    PhotoList: [],
  },
};
const replies = {
  400001: [posts[400002]],
  400002: [
    {
      TopicID: 400003,
      Lev: 3,
      ParentID: 400002,
      RootID: 400001,
      UserID: 8,
      UserName: '别人',
      Content: '<p>楼中楼</p>',
      PhotoList: [],
    },
  ],
};
const request = async (path, { params = {}, method = 'GET' } = {}) => {
  calls.push([method, path, params]);
  if (method !== 'GET') throw Error('no writes here');
  if (path === '/api/Topic/GetTopic') {
    if (!posts[params.topicId]) throw Error('该话题不存在');
    return JSON.parse(JSON.stringify(posts[params.topicId]));
  }
  if (path === '/api/Topic/GetReplies') return JSON.parse(JSON.stringify(replies[params.topicId] || []));
  if (path === '/api/Topic/GetTopicList') return { List: [posts[400001]], RecordCount: 1 };
  if (path === '/api/Topic/GetBulletinUnread') return 0;
  if (path === '/api/Message/GetUnreadCount') return [0, 0, 0];
  if (path === '/api/Message/GetMessageList')
    return {
      List: [
        {
          MessageID: 1,
          Content: '有人评论你啦，去看看吧~',
          IsRead: true,
          Url: 'pages/home/repliesDetail?id=400002',
        },
      ],
      RecordCount: 1,
    };
  throw Error('unexpected ' + path);
};
let start = null;
const h = (part) => ({
  part,
  request,
  esc,
  me: () => 100001,
  body: () => body,
  status: () => {},
  isCurrent: () => true,
  openPlayer: () => {},
  openTopic: (id) => calls.push(['topic', id]),
  topicStart: () => {
    const id = start;
    start = null;
    return id;
  },
});

(async () => {
  // the notice shows where it leads, with the number
  await M.render(h('notices'));
  assert.ok(/打开回复 #400002/.test(body.querySelector('.notice-go').textContent));
  body.querySelector('[data-notice]').click();
  await until(() => calls.some((c) => c[0] === 'topic'), 'jump');
  assert.deepEqual(
    calls.find((c) => c[0] === 'topic'),
    ['topic', 400002],
  );

  // the reply opens in its topic, with its own replies; numbers under the times
  start = 400002;
  await M.render(h('topics'));
  await until(() => body.querySelector('.topic-focus .topic-subs li'), 'focus with 楼中楼');
  assert.ok(/我的回复/.test(body.querySelector('.topic-focus').textContent));
  assert.ok(/楼中楼/.test(body.querySelector('.topic-focus .topic-subs').textContent));
  assert.ok(/原帖/.test(body.querySelector('.topic-body').textContent), 'the topic it is in');
  assert.equal(body.querySelector('.topic-body .topic-code').textContent, '#400001');
  assert.ok(body.querySelector('.topic-card .topic-code'), 'numbers in the list too');
  // replies under a reply open on demand
  const more = body.querySelector('[data-subs]');
  assert.ok(/1 条回复/.test(more.textContent));
  more.click();
  await until(() => /楼中楼/.test(more.closest('li').querySelector('.topic-subs').textContent), 'subs');

  // a post that is gone keeps its number
  start = 999999;
  await M.render(h('topics'));
  await until(() => /#999999/.test(body.querySelector('#topicView').textContent), 'gone post');
  assert.ok(/可能已被删除/.test(body.querySelector('#topicView').textContent));

  // pictures: a viewer, not a link that downloads
  await M.render(h('topics'));
  assert.ok(!body.querySelector('.topic-photos a'));
  body.querySelector('.topic-card [data-image]').click();
  assert.ok(d.querySelector('.image-view'), 'viewer open');
  assert.equal(d.querySelector('.image-view-head b').textContent, '1_2.jpg'); // 6.18.17: the name in the title bar
  const img = d.querySelector('.image-view img');
  await until(() => img.getAttribute('src') === 'blob:https://fixture.invalid/1', 'read as a blob');
  Object.defineProperty(img, 'naturalWidth', { value: 640 });
  Object.defineProperty(img, 'naturalHeight', { value: 480 });
  img.onload();
  assert.equal(d.querySelector('[data-image-facts]').textContent, 'JPEG · 2.0 KB · 640 × 480 像素');
  d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' }));
  assert.ok(!d.querySelector('.image-view'), 'Esc closes');
  assert.equal(V.formatOf('', 'a.webp'), 'WEBP');
  assert.equal(V.kb(3 * 1048576), '3.00 MB');
  console.log('6.18.10 batch: 话题赞 / 自制谱评论赞, reply links with 楼中楼, topic numbers, picture viewer');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
