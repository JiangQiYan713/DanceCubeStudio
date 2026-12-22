'use strict';
const distFile = require('./dist-file.cjs');
/* 6.7.0 ratings and comments with an invented official service: what is shown of others' HTML, what is
   sent, the official rules (played, not one's own chart, one comment each, stars required, replies only
   by the author), likes, deleting, and the commenter's number opening their page. */
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom');
const dom = new JSDOM('<div id="box"></div>', {
    url: 'https://fixture.invalid/',
    runScripts: 'outside-only',
  }),
  w = dom.window,
  doc = w.document;
for (const name of ['account-core', 'account-feedback']) w.eval(fs.readFileSync(distFile(name), 'utf8'));
const F = w.DCAccountFeedback,
  e = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    ),
  tick = () => new Promise((r) => setTimeout(r, 0));

// Shown: formats and official emoji kept, everything else reduced to text.
const shown = F.display(
  '<p><strong>粗</strong><span style="color: rgb(228, 87, 46); position: fixed">红</span><img src="/static/emoji/emotion_001.png"><img src="https://evil.invalid/x.png" onerror="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)">链</a><span style="font-size: 99px">大</span></p>',
  e,
);
assert(shown.includes('<strong>粗</strong>'));
assert(shown.includes('<span style="color: rgb(228, 87, 46);">红</span>'), 'only the colour is kept');
assert(shown.includes('src="assets/emoji/emotion_001.png"'), 'official emoji from this site');
assert(!/evil|onerror|script|javascript|alert|position|99px|<a/.test(shown), shown);
assert(shown.includes('链'), 'link text stays as text');
assert.equal(F.plain('<p>一</p><p>二<br>三</p>'), '一\n二\n三');
// Sent: paragraphs like the official editor, the emoji pointing at the official app's copies.
const sent = F.outgoing(
  '<b>粗</b> <font color="#ff0000">红</font><img class="comment-emoji" src="assets/emoji/emotion_140.png"><div>第二行</div><img src="assets/emoji/emotion_141.png">',
);
assert.equal(
  sent,
  '<p><strong>粗</strong> <span style="color: rgb(255, 0, 0);">红</span><img src="/static/emoji/emotion_140.png"></p><p>第二行</p>',
);
assert.equal(F.cleanColor('red'), '', 'only numbers, as the list writes them');

// The rules.
const played = { IsPlayed: true, OwnerID: 9 };
assert.match(F.blocker({ info: played, signedIn: false }), /登录/);
assert.match(F.blocker({ info: { IsPlayed: false }, userId: 1 }), /玩过/);
assert.match(F.blocker({ info: played, userId: 9 }), /自己的谱面/);
assert.equal(F.blocker({ info: played, userId: 1, comments: [{ UserID: '1' }] }), 'already');
assert.equal(F.blocker({ info: played, userId: 1, comments: [{ UserID: '2' }] }), '');

// The page, with a service that answers like the official one.
const calls = [],
  opened = [],
  said = [];
let comments = [
  {
    TopicID: '10',
    UserID: '828487',
    UserName: '玩家<b>',
    Content: '<p>好<script>x</script></p>',
    Score: '5',
    LikeCount: '3',
    IsLiked: 'False',
    PlayCount: '11',
    ReplyList: [{ TopicID: 11, Content: '<p>谢谢</p>', AddTimeText: '12-06' }],
  },
];
const request = async (p, o = {}) => {
  calls.push({ p, ...o });
  if (p.endsWith('/GetScoreStat'))
    return { MyScore: 0, Score: 5, Count: 1, List: [{ Score: 5, Percent: 1 }] };
  if (p.endsWith('/GetReplies')) return o.params.page === 1 ? comments : [];
  if (p.endsWith('/CommentScore')) {
    if (o.body.ParentID && owner !== 9) throw Error('仅限作者可回复评论');
    comments = [
      {
        TopicID: '20',
        UserID: String(owner === 9 ? 9 : 1),
        UserName: '我',
        Content: o.body.Content,
        Score: '5',
      },
      ...comments,
    ];
    return {};
  }
  if (p.endsWith('/DeleteComment')) {
    comments = comments.filter((c) => c.TopicID !== o.params.topicId);
    return {};
  }
  return {};
};
let owner = 1;
w.confirm = () => true;
w.document.execCommand = () => true;
const page = (userId, info = played) =>
  F.render({
    box: doc.getElementById('box'),
    musicId: 23853,
    info,
    userId,
    request,
    esc: e,
    status: (t) => said.push(t),
    openPlayer: (id) => opened.push(id),
    isCurrent: () => true,
  });
(async () => {
  await page(1);
  await tick();
  const box = doc.getElementById('box');
  assert(box.textContent.includes('ID 828487'));
  assert(!box.querySelector('.comment-body script'));
  assert(box.querySelector('.comment b').textContent === '玩家<b>', 'the name is text');
  box.querySelector('[data-comment-user]').click();
  assert.deepEqual(opened, [828487], 'the number opens the player page');
  assert(!box.querySelector('[data-comment-reply]'), 'only the author may reply');
  // Like, then take it back.
  box.querySelector('[data-comment-like]').click();
  await tick();
  assert.deepEqual({ ...calls.at(-1).params }, { topicId: '10', result: 1 });
  assert.equal(box.querySelector('[data-comment-like]').textContent, '赞 4');
  box.querySelector('[data-comment-like]').click();
  await tick();
  assert.equal(calls.at(-1).params.result, 2);
  // Writing: stars are required; then the HTML is sent with them.
  box.querySelector('[data-comment-write]').click();
  const form = box.querySelector('[data-comment-form]');
  form.querySelector('.comment-input').innerHTML = '<b>谱面很好玩</b><script>bad()</script>';
  form.dispatchEvent(new w.Event('submit', { cancelable: true }));
  await tick();
  assert.equal(said.at(-1), '请选择评分');
  form.querySelector('[data-star="5"]').click();
  form.dispatchEvent(new w.Event('submit', { cancelable: true }));
  await tick();
  await tick();
  const post = calls.find((c) => c.p.endsWith('/CommentScore'));
  assert.equal(post.method, 'POST');
  assert.deepEqual({ ...post.params }, { musicId: 23853, score: 5 });
  assert.deepEqual({ ...post.body }, { Content: '<p><strong>谱面很好玩</strong></p>', ParentID: 0 });
  await new Promise((r) => setTimeout(r, 20));
  // Commented once: no second editor, a delete button for one's own comment.
  assert(!box.querySelector('[data-comment-write]'));
  assert(box.textContent.includes('你已经评论过'));
  box.querySelector('[data-comment-delete="20"]').click();
  await new Promise((r) => setTimeout(r, 20));
  const del = calls.find((c) => c.p.endsWith('/DeleteComment'));
  assert.deepEqual({ ...del.params }, { topicId: '20', musicId: 23853 });
  assert(box.querySelector('[data-comment-write]'), 'can write again');
  // Not played, own chart: no editor at all.
  await page(1, { IsPlayed: false, OwnerID: 9 });
  await tick();
  assert(box.querySelector('.comment-blocked').textContent.includes('玩过'));
  await page(9);
  await tick();
  assert(box.querySelector('.comment-blocked').textContent.includes('自己的谱面'));
  // The author may reply; a reply carries no stars of its own (score 4, as the official app sends).
  owner = 9;
  box.querySelector('[data-comment-reply="10"]').click();
  const reply = box.querySelector('article [data-comment-form]');
  assert(!reply.querySelector('[data-star]'));
  reply.querySelector('.comment-input').innerHTML = '谢谢';
  reply.dispatchEvent(new w.Event('submit', { cancelable: true }));
  await new Promise((r) => setTimeout(r, 20));
  const sentReply = calls.filter((c) => c.p.endsWith('/CommentScore')).at(-1);
  assert.deepEqual({ ...sentReply.params }, { musicId: 23853, score: 4 });
  assert.equal(sentReply.body.ParentID, 10);
  console.log(
    'PASS 6.7.0 comments: formats kept and filtered, official rules, post, like, delete, reply, player page.',
  );
})()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
