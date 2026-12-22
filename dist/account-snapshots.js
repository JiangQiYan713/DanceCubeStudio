/*
 * 成绩截图: the score pictures the machine took when the player asked for one (official app: 我的 → 更多 →
 * 成绩截图). Separate from recent plays and best scores. Listed, looked at full size, saved to the gallery
 * (Android app) or downloaded. By Claude (Anthropic), 6.6.0.
 */
'use strict';
(function (root) {
  const A = root.DCAccountCore,
    $ = (id) => document.getElementById(id);

  /** The official answer as pictures, newest first. Only pictures on the official file storage are kept. */
  function pictures(data) {
    return A.list(data)
      .map((x) => ({
        url: A.mediaURL(x.Url),
        title: String(x.MusicName || '未命名歌曲'),
        time: String(x.AddTime || ''),
        level: Number(x.MusicLev),
        id: Number(x.MusicID) || 0,
      }))
      .filter((x) => x.url)
      .sort((a, b) => b.time.localeCompare(a.time));
  }
  function tierText(level) {
    const known = root.DCCore.LEVELS[level > 100 ? level - 101 : level - 11];
    return known ? known.name + (level > 100 ? '秀' : '') : '';
  }
  function fileName(item) {
    const clean = item.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 60),
      when = item.time.replace(/[^0-9]/g, '').slice(0, 14);
    return `DanceCube-${clean}-${when || Date.now()}.jpg`;
  }
  async function save(h, item) {
    const response = await fetch(item.url, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    });
    if (!response.ok) throw Error('图片读取失败 · HTTP ' + response.status);
    const blob = await response.blob();
    if (!/^image\//.test(blob.type)) throw Error('官方返回的不是图片');
    h.save(blob, fileName(item));
  }

  /* h: { request, esc, body, status, cache, save, isCurrent } */
  async function render(h) {
    const e = h.esc;
    const data = h.cache.snapshots || (await h.request('/api/User/GetScoreSnapshot'));
    if (!h.isCurrent()) return;
    h.cache.snapshots = data;
    const list = pictures(data);
    h.body().innerHTML = `<div class="account-list-heading"><h4>成绩截图 <span>${list.length}</span></h4><button id="snapshotRefresh">刷新</button></div><p class="field-hint">在机台结算时截取的成绩图，与最近游玩、最佳成绩分开记录。点图片查看大图；${root.DC_ANDROID ? '“保存”会放进相册的 Pictures/DanceCube。' : '“保存”会下载到本机。'}</p>${list.length ? `<div class="snapshot-grid">${list.map((x, i) => `<figure class="snapshot-card"><button type="button" data-snapshot-open="${i}" aria-label="查看 ${e(x.title)} 的成绩截图"><img src="${e(x.url)}" alt="" loading="lazy" referrerpolicy="no-referrer"></button><figcaption><b>${e(x.title)}</b><small>${e([tierText(x.level), x.time.slice(0, 16)].filter(Boolean).join(' · '))}</small></figcaption><button type="button" class="snapshot-save" data-snapshot-save="${i}">保存</button></figure>`).join('')}</div>` : '<p class="empty-state">还没有成绩截图。在机台结算画面截图后会出现在这里。</p>'}`;
    $('snapshotRefresh').onclick = () => {
      delete h.cache.snapshots;
      render(h).catch((err) => h.status(err.message));
    };
    const saveOne = async (button, item) => {
      button.disabled = true;
      try {
        await save(h, item);
        h.status('已保存：' + item.title);
      } catch (err) {
        h.status('保存失败：' + err.message);
      } finally {
        button.disabled = false;
      }
    };
    h.body()
      .querySelectorAll('[data-snapshot-save]')
      .forEach((b) => (b.onclick = () => saveOne(b, list[+b.dataset.snapshotSave])));
    h.body()
      .querySelectorAll('[data-snapshot-open]')
      .forEach((b) => (b.onclick = () => viewer(h, list, +b.dataset.snapshotOpen, saveOne)));
  }
  /** Full size, one after the other: buttons, arrow keys, or a swipe. */
  function viewer(h, list, start, saveOne) {
    const e = h.esc;
    let at = start;
    $('snapshotViewer')?.remove();
    const layer = document.createElement('div');
    layer.id = 'snapshotViewer';
    layer.className = 'snapshot-viewer';
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    layer.setAttribute('aria-label', '成绩截图');
    document.body.append(layer);
    const close = () => {
      layer.remove();
      document.removeEventListener('keydown', key, true);
    };
    layer.close = close;
    const draw = () => {
      const x = list[at];
      layer.innerHTML = `<header><div><b>${e(x.title)}</b><small>${e([tierText(x.level), x.time.slice(0, 16)].filter(Boolean).join(' · '))} · ${at + 1} / ${list.length}</small></div><button type="button" id="snapshotSave">保存</button><button type="button" id="snapshotClose" aria-label="关闭">×</button></header><div class="snapshot-stage"><button type="button" id="snapshotPrev" aria-label="上一张" ${at === 0 ? 'disabled' : ''}>‹</button><img src="${e(x.url)}" alt="${e(x.title)} 成绩截图" referrerpolicy="no-referrer"><button type="button" id="snapshotNext" aria-label="下一张" ${at === list.length - 1 ? 'disabled' : ''}>›</button></div>`;
      $('snapshotClose').onclick = close;
      $('snapshotSave').onclick = () => saveOne($('snapshotSave'), x);
      $('snapshotPrev').onclick = () => go(-1);
      $('snapshotNext').onclick = () => go(1);
      $('snapshotClose').focus();
    };
    const go = (step) => {
      const next = at + step;
      if (next < 0 || next >= list.length) return;
      at = next;
      draw();
    };
    const key = (event) => {
      if (event.key === 'Escape') close();
      else if (event.key === 'ArrowLeft') go(-1);
      else if (event.key === 'ArrowRight') go(1);
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    let touch = null;
    layer.addEventListener('touchstart', (event) => (touch = event.touches[0]?.clientX ?? null), {
      passive: true,
    });
    layer.addEventListener('touchend', (event) => {
      const end = event.changedTouches[0]?.clientX;
      if (touch !== null && end !== undefined && Math.abs(end - touch) > 50) go(end < touch ? 1 : -1);
      touch = null;
    });
    document.addEventListener('keydown', key, true);
    draw();
    return { close };
  }
  root.DCAccountSnapshots = { render, pictures, fileName, viewer };
})(typeof window === 'undefined' ? globalThis : window);
