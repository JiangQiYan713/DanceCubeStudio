'use strict';
/* 6.18.16: the account picker shows × only after 管理账号 (and keeps that while it repaints), asks for the saved
   accounts' faces when it opens, and shows the kept face and frame of an account whose login ran out; the
   agreement is the first row of the login; an open chat shows the other person's avatar frame; the picture
   viewer's close button is a drawn cross. */
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  assert = require('node:assert/strict'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom'),
  { indexedDB } = require(process.env.DC_FAKE_IDB || 'fake-indexeddb');

const dom = new JSDOM('<!doctype html><div id="body"></div>', {
    runScripts: 'outside-only',
    url: 'https://fixture.invalid/',
  }),
  w = dom.window,
  d = w.document;
w.indexedDB = indexedDB;
let serial = 0;
w.URL.createObjectURL = () => 'blob:https://fixture.invalid/' + ++serial;
w.URL.revokeObjectURL = () => {};
const fetched = [];
w.fetch = async (url) => {
  fetched.push(url);
  return { ok: true, blob: async () => new w.Blob([new Uint8Array(8)], { type: 'image/png' }) };
};
for (const name of [
  'core',
  'account-core',
  'account-faces',
  'account-page',
  'account-feedback',
  'account-messages',
  'account-image',
])
  w.eval(fs.readFileSync(distFile(name), 'utf8'));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const until = async (test, what) => {
  for (let i = 0; i < 400 && !test(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(test(), what);
};
const FACE = 'https://dance-user-file.oss-cn-shanghai.aliyuncs.com/head/1.jpg',
  FRAME = 'https://dance-user-file.oss-cn-shanghai.aliyuncs.com/box/1.png';

(async () => {
  // an account whose login ran out still shows its kept face and frame
  await w.DCAccountFaces.remember(900002, FACE, FRAME);
  assert.ok(w.DCAccountFaces.checked(900002) > 0);
  const accounts = [
    {
      key: 'a',
      active: true,
      expired: false,
      expiresAt: Date.now() + 1e8,
      user: { id: 900001, name: '一号' },
    },
    { key: 'b', active: false, expired: true, renewable: false, user: { id: 900002, name: '二号' } },
  ];
  let opened = 0;
  const removed = [];
  const page = w.DCAccountPage.create({
    esc,
    accounts: () => accounts,
    onPickerOpen: () => opened++,
    onRemove: (key) => removed.push(key),
    onSwitch() {},
    onLogin() {},
    onGuest() {},
    onClose() {},
    onSection() {},
    legal() {},
  });
  page.openPicker();
  assert.equal(opened, 1, 'the faces are asked for when the picker opens');
  const removes = () => [...d.querySelectorAll('[data-account-remove]')];
  assert.equal(removes().length, 2);
  assert.ok(
    removes().every((b) => b.hidden),
    '× hidden at first',
  );
  const row2 = d.querySelectorAll('.account-picker-row')[1];
  assert.ok(row2.querySelector('.account-face img').src.startsWith('blob:'), 'kept face');
  assert.ok(row2.querySelector('.account-face-frame').src.startsWith('blob:'), 'kept frame');
  assert.match(row2.textContent, /需要重新登录/);
  d.getElementById('accountManage').click();
  assert.ok(removes().every((b) => !b.hidden));
  assert.equal(d.getElementById('accountManage').textContent, '完成');
  assert.equal(opened, 1, 'a repaint does not ask again');
  // a kept face arriving repaints and keeps 管理 open
  w.dispatchEvent(new w.CustomEvent('dc-account-faces', { detail: { id: '900001' } }));
  assert.ok(removes().every((b) => !b.hidden));
  removes()[1].click();
  d.getElementById('accountConfirmYes').click();
  assert.deepEqual([...removed], ['b']);
  assert.ok(
    removes().every((b) => !b.hidden),
    'still managing after removing',
  );
  d.getElementById('accountManage').click();
  assert.ok(removes().every((b) => b.hidden));
  d.getElementById('accountPickerClose').click();
  page.openPicker();
  assert.ok(
    removes().every((b) => b.hidden),
    'a new picker starts without ×',
  );
  d.getElementById('accountPickerClose').click();

  // the agreement comes before the login methods
  const login = fs.readFileSync(distFile('account-login'), 'utf8');
  assert.ok(login.indexOf('id="dcLoginAgree"') < login.indexOf('class="login-methods"'));

  // an open chat: the other person's frame, read once
  const body = d.getElementById('body'),
    calls = [];
  const request = async (path, { params = {} } = {}) => {
    calls.push([path, params]);
    if (path === '/api/Message/GetChatList')
      return [{ UserID: 700001, UserName: '对方', HeadimgURL: FACE, UnReadCount: 0 }];
    if (path === '/api/Message/GetMessageListByOtherID')
      return { MessageList: [{ Content: '你好', SendTime: '2026-01-01 10:00:00', SenderID: 700001 }] };
    if (path === '/api/User/GetInfo') return { UserID: params.userId, HeadimgBoxPath: FRAME };
    if (path === '/api/Message/GetUnreadCount') return [0, 0, 0];
    throw Error('unexpected ' + path);
  };
  await w.DCAccountMessages.render({
    part: 'chats',
    request,
    esc,
    me: () => 1,
    body: () => body,
    status: () => {},
    isCurrent: () => true,
    openPlayer: () => {},
  });
  body.querySelector('[data-chat="0"]').click();
  await until(() => body.querySelector('#msgChat .chat-face-frame'), 'frame in the chat');
  assert.equal(body.querySelector('#msgChat .chat-face-frame').getAttribute('src'), FRAME);
  body.querySelector('[data-chat="0"]').click();
  await until(() => body.querySelector('#msgChat .chat-face-frame'), 'frame again');
  assert.equal(calls.filter((c) => c[0] === '/api/User/GetInfo').length, 1, 'read once per person');

  // the viewer's close button: a drawn cross, no letter
  w.DCImageView.open(FACE, esc);
  const close = d.querySelector('.image-view-close');
  assert.ok(close.querySelector('svg path'));
  assert.equal(close.textContent.trim(), '');
  close.click();
  assert.ok(!d.querySelector('.image-view'));
  console.log('6.18.16 batch: picker 管理账号 and kept faces, agreement first, chat frame, viewer close');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
