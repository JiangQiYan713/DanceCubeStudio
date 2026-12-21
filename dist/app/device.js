/* Which of the three layouts (desktop, tablet, phone) is active, and moving shared blocks into it.
   The looks live in css/desktop.css, css/tablet.css and css/phone.css. */
'use strict';
const touchDevice = () => matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0;
function deviceKind() {
  if (session?.settings.deviceMode && session.settings.deviceMode !== 'auto')
    return session.settings.deviceMode;
  if (innerWidth < 720) return 'phone';
  if (!touchDevice()) return 'pc';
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
  menuList: { pc: 'menu-top', tablet: 'menu-rail', phone: 'menu-page' },
  accountBtn: { pc: 'account-top', tablet: 'account-rail', phone: 'account-page' },
  transport: { pc: 'transport-preview', tablet: 'transport-dock', phone: 'transport-dock' },
};
/* "library" and "tools" are phone pages laid over the workspace; they are never saved. */
let phonePage = null;
function applyDeviceLayout() {
  const device = deviceKind(),
    html = document.documentElement;
  if (html.dataset.device !== device) html.classList.remove('show-library');
  html.dataset.device = device;
  html.dataset.mobilePanel = settings().mobilePanel || 'editor';
  html.dataset.orientation = innerWidth < innerHeight ? 'portrait' : 'landscape';
  if (device === 'phone' && phonePage) html.dataset.page = phonePage;
  else delete html.dataset.page;
  for (const [id, places] of Object.entries(SLOTS)) {
    const slot = document.querySelector(`[data-slot="${places[device]}"]`);
    if ($(id).parentElement !== slot) slot.append($(id));
  }
  const keyboard = !touchDevice() || device === 'pc' || settings().mobileShortcuts;
  $('shortcutHint').hidden = !keyboard;
  $$('[data-mobile-tab]').forEach((b) =>
    b.classList.toggle('active', !phonePage && b.dataset.mobileTab === html.dataset.mobilePanel),
  );
  $$('[data-page-tab]').forEach((b) => b.classList.toggle('active', b.dataset.pageTab === phonePage));
  $('railLibraryBtn').classList.toggle('active', html.classList.contains('show-library'));
  document.removeEventListener('keydown', keyboardHandler);
  if (keyboard) document.addEventListener('keydown', keyboardHandler);
  fitLiveStage();
  drawDirty = true;
}
$$('[data-mobile-tab]').forEach(
  (b) =>
    (b.onclick = () => {
      phonePage = null;
      settings().mobilePanel = b.dataset.mobileTab;
      applyDeviceLayout();
      drawTimeline();
      save();
    }),
);
$$('[data-page-tab]').forEach(
  (b) =>
    (b.onclick = () => {
      phonePage = phonePage === b.dataset.pageTab ? null : b.dataset.pageTab;
      applyDeviceLayout();
    }),
);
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
  if (html.classList.contains('show-library') && e.target.closest('.main,.topbar')) {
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
