/* Dialogs, toasts, downloads and value formatting. */
'use strict';
function toast(s) {
  $('toast').textContent = s;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 4200);
}
// 6.18.24 低功耗: looping animations pause while the page cannot be seen (css/motion.css, html.app-hidden).
document.addEventListener('visibilitychange', () =>
  document.documentElement.classList.toggle('app-hidden', document.hidden),
);
function esc(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}
function header(title) {
  return `<div class="modal-heading"><h3>${title}</h3><button data-close aria-label="关闭">×</button></div>`;
}
function openModal(html, large = false) {
  $('modal').classList.remove('settings-modal');
  $('modal').classList.toggle('skin-modal', large);
  $('modalBody').innerHTML = html;
  $$('[data-close]').forEach((b) => (b.onclick = () => $('modal').close()));
  if (!$('modal').open) $('modal').showModal();
}
$('modal').addEventListener('click', (e) => {
  if (!deletionBusy && e.target === $('modal')) {
    const r = $('modal').getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      $('modal').close();
  }
});
/* gallery: the Android app puts the file in the photo gallery instead of asking where to save it. */
function download(data, name, type, { gallery = false } = {}) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' }),
    url = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = url;
  a.download = name;
  if (gallery) a.dataset.gallery = '1';
  a.className = 'download-ready';
  a.textContent = '↧ ' + name + ' · 点击下载';
  const previous = $('downloadReady');
  if (previous) previous.remove();
  const box = document.createElement('div');
  box.id = 'downloadReady';
  box.className = 'download-ready-box';
  box.append(a);
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '×';
  close.title = '收起下载入口';
  close.onclick = () => box.remove();
  box.append(close);
  ($('modal').open ? $('modalBody') : document.body).append(box);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    box.remove();
  }, 300000);
  return a;
}
function fmt(t, ms = false) {
  t = Math.max(0, t);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}${ms ? '.' + String(Math.floor((t % 1) * 1000)).padStart(3, '0') : ''}`;
}
function beatLabel(value, continuous = false) {
  if (!Number.isFinite(value)) return '—';
  const n = continuous ? Math.round(value * 64) / 64 : value,
    tuple = '[' + C.beatParts(n).join(',') + ']';
  return settings().beatFormat === 'tuple'
    ? tuple
    : settings().beatFormat === 'decimal'
      ? value.toFixed(continuous ? 3 : 4)
      : tuple + ' · ' + value.toFixed(continuous ? 2 : 4);
}
function inputBeat(id) {
  return C.parseBeat($(id).value);
}
function beatInput(value, id, label = '拍数') {
  return `<label class="field">${label}<input id="${id}" type="text" inputmode="text" value="[${C.beatParts(value).join(',')}]" required placeholder="[110,0,4]"></label>`;
}
