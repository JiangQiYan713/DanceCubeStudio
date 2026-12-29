'use strict';
/* 6.18.17: the account bar — ‹ 概览 goes home from a section and leaves from the overview, 切换账号 on the right;
   a player's avatar opens in the picture viewer, which is a window (title bar, picture, details); frames are
   drawn at the profile's proportions over a square face (CSS). The chat list reads nothing per conversation
   (tested in batch6189 / batch61814). */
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
  blob: async () => new w.Blob([new Uint8Array(8)], { type: 'image/jpeg' }),
});
for (const name of ['core', 'account-core', 'account-page', 'account-people', 'account-image'])
  w.eval(fs.readFileSync(distFile(name), 'utf8'));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const FACE = 'https://dance-user-file.oss-cn-shanghai.aliyuncs.com/head/1.jpg';

(async () => {
  // the bar
  const sections = [];
  let closed = 0;
  const accounts = [
    { key: 'a', active: true, expired: false, expiresAt: Date.now() + 1e8, user: { id: 1, name: '我' } },
  ];
  const page = w.DCAccountPage.create({
    esc,
    accounts: () => accounts,
    portrait: () => '',
    guest: () => false,
    onSection: (k) => {
      sections.push(k);
      page.show(k);
    },
    onClose: () => closed++,
    onScan() {},
    onLogin() {},
    onSwitch() {},
    onRemove() {},
    onGuest() {},
    onToken() {},
    legal() {},
  });
  page.show('bag');
  // 6.18.19: 返回 · 概览 · 切换账号 always in the bar; the section title inside the frame
  assert.equal(d.getElementById('accountBackText').textContent, '返回主页');
  assert.match(d.getElementById('accountSwitch').textContent, /切换账号/);
  assert.ok(!/官方账号管理/.test(d.getElementById('accountSwitch').textContent));
  assert.ok(d.querySelector('.account-frame #accountSectionHead #accountTitle'), 'title inside the frame');
  assert.equal(d.getElementById('accountTitle').textContent, '自制谱背包');
  assert.ok(!d.getElementById('accountSectionHead').hidden);
  assert.ok(!d.getElementById('accountOverview').hidden);
  d.getElementById('accountOverview').click();
  assert.equal([...sections].join(), 'overview', '概览 goes home');
  page.show('overview');
  assert.ok(d.getElementById('accountSectionHead').hidden, 'no section title on the overview');
  // (6.18.24: 账号信息概览 is the breadcrumb's first step inside the frame; the overview has no head at all)
  assert.ok(d.querySelector('.account-frame #accountSectionHead #accountOverview'), '概览 in the breadcrumb');
  assert.ok(!d.querySelector('.account-bar #accountOverview'), 'not in the bar');
  page.show('scan');
  assert.ok(!d.getElementById('accountOverview').hidden, '扫码登录机台 keeps the way back');
  page.show('overview');
  d.getElementById('accountBack').click();
  assert.equal(closed, 1, '返回 leaves the page');
  // the frame CSS: the profile's proportions, a square face under a frame
  const css = fs.readFileSync(require('node:path').join(__dirname, '../dist/css/account.css'), 'utf8');
  assert.match(css, /\.account-face-box \.account-face-frame \{[^}]*width: 163%/);
  assert.match(css, /:has\(\.account-face-frame\) \.account-face\.large \{[^}]*border-radius: 10%/);

  // a player's avatar opens in the viewer, a window
  const body = d.getElementById('body');
  body.innerHTML = w.DCAccountPeople.portrait({ UserName: '某人', HeadimgURL: FACE }, esc);
  const face = body.querySelector('.portrait-face');
  assert.equal(face.dataset.zoomImage, FACE);
  face.click();
  const view = d.querySelector('.image-view');
  assert.ok(view && view.classList.contains('image-view-fit'));
  assert.ok(view.querySelector('.image-view-window .image-view-head .image-view-close'));
  assert.equal(view.querySelector('.image-view-head b').textContent, '某人 的头像');
  view.click(); // outside the window
  assert.ok(!d.querySelector('.image-view'), 'a click beside the window closes it');
  // no avatar: nothing to open
  body.innerHTML = w.DCAccountPeople.portrait({ UserName: '无' }, esc);
  assert.ok(!body.querySelector('[data-zoom-image]'));
  console.log('6.18.17 batch: account bar, avatar in the viewer window, frame proportions');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
