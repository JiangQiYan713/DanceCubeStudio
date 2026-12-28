/* Which of the three layouts (desktop, tablet, phone) is active, and moving shared blocks into it.
   The looks live in css/desktop.css, css/tablet.css and css/phone.css. */
'use strict';
const touchDevice = () => matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0;
/* 6.14.0: phone first, tablet second; a computer uses the tablet layout (the 'pc' styles are kept only
   for old settings and are never chosen). Keyboard shortcuts follow the input, not the layout. */
function deviceKind() {
  const mode = session?.settings.deviceMode;
  if (mode === 'phone' || mode === 'tablet') return mode;
  if (mode === 'pc') return 'tablet';
  if (innerWidth < 720) return 'phone';
  if (!touchDevice()) return 'tablet';
  const tablet = /iPad|Tablet/i.test(navigator.userAgent) || Math.min(screen.width, screen.height) >= 600;
  return tablet ? 'tablet' : 'phone';
}
/* Android apps up to 1.1.0 stored "tablet" on every device, phones included. Undo that once. */
function releaseAndroidLayout() {
  const KEY = 'dc-studio-android-layout';
  if (!window.DC_ANDROID) return;
  try {
    if (localStorage.getItem(KEY)) return;
    localStorage.setItem(KEY, '1');
  } catch (e) {
    return;
  }
  if (session.settings.deviceMode === 'tablet') session.settings.deviceMode = 'auto';
}
/* Blocks that sit in a different place in each layout: element id → slot name per device. */
const SLOTS = {
  labTools: { pc: 'labs-heading', tablet: 'labs-rail', phone: 'labs-page' },
  // 6.15.0: the account, the skin tool, themes and documents are reached from 主页, not the editor.
  crumbBtn: { pc: 'crumb-heading', tablet: 'crumb-top', phone: 'crumb-top' },
  transport: { pc: 'transport-preview', tablet: 'transport-dock', phone: 'transport-dock' },
};
/* The phone shows one page at a time: songs → editor (with the preview above it), or tools. It starts
   at the songs, because a chart is reached by choosing a song and then a difficulty. */
let phonePage = 'library';
/* The editor page either splits between preview and editor, or shows the preview alone. */
const phonePanel = () => (settings().mobilePanel === 'preview' ? 'preview' : 'both');
/* The screen direction is set by the app itself, so neither the system's rotation lock nor the gravity
   sensor has a say. In a browser only a full-screen page may do this, right after a tap. */
let screenDirection = '';
function wantedDirection() {
  const p = settings(),
    mode = p.screenMode || (p.landscape ? 'landscape' : p.portraitLock ? 'portrait' : 'free');
  if (mode === 'landscape') return p.landscapeFlip ? 'landscape-reverse' : 'landscape';
  return mode === 'portrait' ? 'portrait' : 'system';
}
async function applyScreenDirection() {
  const wanted = wantedDirection();
  if (wanted === screenDirection) return;
  const first = !screenDirection;
  screenDirection = wanted;
  if (window.DCScreen?.direction) {
    window.DCScreen.direction(wanted);
    return;
  }
  // A page that has just loaded may not go full screen; the direction is taken up at the next change.
  if (window.DC_ANDROID || first || !touchDevice()) {
    if (window.DC_ANDROID && !first) toast('屏幕方向需要安卓应用 6.5.0 或更新版本');
    return;
  }
  try {
    if (wanted === 'system') {
      screen.orientation.unlock();
      if (document.fullscreenElement) await document.exitFullscreen();
    } else {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      await screen.orientation.lock(
        { landscape: 'landscape-primary', portrait: 'portrait-primary' }[wanted] || 'landscape-secondary',
      );
    }
  } catch (e) {
    toast('此浏览器不允许网页切换屏幕方向，请使用安卓应用，或关闭系统的旋转锁定');
  }
}
function applyDeviceLayout() {
  applyScreenDirection();
  const device = deviceKind(),
    html = document.documentElement;
  if (html.dataset.device !== device) html.classList.remove('show-library');
  html.dataset.device = device;
  html.dataset.mobilePanel = phonePanel();
  html.dataset.orientation = innerWidth < innerHeight ? 'portrait' : 'landscape';
  if (device === 'phone') html.dataset.page = phonePage;
  else delete html.dataset.page;
  for (const [id, places] of Object.entries(SLOTS)) {
    const slot = document.querySelector(`[data-slot="${places[device]}"]`);
    if ($(id).parentElement !== slot) slot.append($(id));
  }
  const keyboard = !touchDevice() || settings().mobileShortcuts;
  $('shortcutHint').hidden = !keyboard;
  $$('[data-page-tab]').forEach((b) => b.classList.toggle('active', b.dataset.pageTab === phonePage));
  $('railLibraryBtn').classList.toggle('active', html.classList.contains('show-library'));
  document.removeEventListener('keydown', keyboardHandler);
  if (keyboard) document.addEventListener('keydown', keyboardHandler);
  fitLiveStage();
  drawDirty = true;
}
function showPhonePage(name) {
  phonePage = name;
  applyDeviceLayout();
  drawTimeline();
}
$$('[data-page-tab]').forEach((b) => (b.onclick = () => showPhonePage(b.dataset.pageTab)));
/* From the song library to the editor, and back. */
function openWorkspace() {
  document.documentElement.classList.remove('show-library');
  if (settings().mobilePanel === 'preview') settings().mobilePanel = 'both';
  showPhonePage('editor');
}
function openLibrary() {
  const html = document.documentElement;
  if (html.dataset.device === 'pc') $('mobileLibraryBtn').click();
  else {
    if (html.dataset.device === 'tablet') html.classList.toggle('show-library');
    showPhonePage('library');
  }
}
function setPhonePanel(panel) {
  settings().mobilePanel = panel;
  applyDeviceLayout();
  drawTimeline();
  save();
}
$('bigPreviewBtn').onclick = () => setPhonePanel('preview');
$('backToEditBtn').onclick = () => setPhonePanel('both');
$('editMoreBtn').onclick = () => {
  const open = document.documentElement.classList.toggle('edit-more');
  $('editMoreBtn').setAttribute('aria-expanded', String(open));
};
/* Dragging the bar between preview and editor sets how much height the preview gets. */
const PREVIEW_SHARE = 'dc-studio-preview-share';
function setPreviewShare(value) {
  const share = Math.max(0.18, Math.min(0.66, Number(value) || 0.42));
  document.documentElement.style.setProperty('--preview-share', (share * 100).toFixed(1) + '%');
  return share;
}
try {
  setPreviewShare(localStorage.getItem(PREVIEW_SHARE));
} catch (e) {
  setPreviewShare(0);
}
$('splitHandle').addEventListener('pointerdown', (e) => {
  const handle = $('splitHandle'),
    area = document.querySelector('.workspace').getBoundingClientRect(),
    offset = e.clientY - $('editStrip').getBoundingClientRect().top;
  let share = 0;
  e.preventDefault();
  handle.setPointerCapture(e.pointerId);
  const move = (event) => {
      share = setPreviewShare((event.clientY - offset - area.top) / area.height);
    },
    end = () => {
      handle.removeEventListener('pointermove', move);
      for (const type of ['pointerup', 'pointercancel']) handle.removeEventListener(type, end);
      try {
        if (share) localStorage.setItem(PREVIEW_SHARE, String(share));
      } catch (error) {}
    };
  handle.addEventListener('pointermove', move);
  for (const type of ['pointerup', 'pointercancel']) handle.addEventListener(type, end);
});
const LIBRARY_HIDDEN = 'dc-studio-library-hidden';
try {
  document.documentElement.classList.toggle('hide-library', localStorage.getItem(LIBRARY_HIDDEN) === '1');
} catch (e) {}
$('mobileLibraryBtn').onclick = () => {
  const hidden = document.documentElement.classList.toggle('hide-library');
  try {
    localStorage.setItem(LIBRARY_HIDDEN, hidden ? '1' : '0');
  } catch (e) {}
};
$('railLibraryBtn').onclick = () => {
  document.documentElement.classList.toggle('show-library');
  applyDeviceLayout();
};
/* A tap beside the open tablet drawer, or outside the desktop menu, closes it. */
document.addEventListener('pointerdown', (e) => {
  const html = document.documentElement;
  if (
    html.classList.contains('show-library') &&
    e.target.closest('.main,.topbar') &&
    !e.target.closest('#crumbBtn')
  ) {
    html.classList.remove('show-library');
    applyDeviceLayout();
  }
  if ($('moreMenu').open && !e.target.closest('#moreMenu')) $('moreMenu').open = false;
});
$('menuList').addEventListener('click', (e) => {
  if (e.target.closest('button')) $('moreMenu').open = false;
});
/* The lane header mirrors the canvas columns, so both follow every size change of the editor. */
if (typeof ResizeObserver !== 'undefined') {
  let width = 0;
  new ResizeObserver(([entry]) => {
    drawDirty = true;
    if (ready && Math.abs(entry.contentRect.width - width) > 0.5) {
      width = entry.contentRect.width;
      if (width) syncUI();
    }
  }).observe($('gridWrap'));
}
/* The Android back key: closes the topmost layer. True when there was something to close. */
window.DCBack = () => {
  const html = document.documentElement;
  if ($('modal').open) {
    if (!deletionBusy) $('modal').close();
    return true;
  }
  if (DCAccount.back()) return true;
  if (window.DCPlayLab?.active()) return false;
  // 6.12.0: outside the editor the back key goes one page up, to 主页 and then out of the app.
  if (window.DCPages && DCPages.current !== 'editor') return DCPages.back();
  if (html.classList.contains('show-library')) {
    html.classList.remove('show-library');
    applyDeviceLayout();
    return true;
  }
  if (html.dataset.device !== 'phone' || phonePage === 'library')
    return window.DCPages ? DCPages.back() : false;
  if (phonePage === 'editor' && phonePanel() === 'preview') setPhonePanel('both');
  // 6.13.0: the editor's own song list is not a step back any more: the library page is.
  else if (phonePage === 'editor' && window.DCPages) return DCPages.back();
  else showPhonePage('editor');
  return true;
};

/* 6.18.7: Safari ignores user-scalable=no; stop its page pinch here (canvases still get their own touches). */
for (const type of ['gesturestart', 'gesturechange'])
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
