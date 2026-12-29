/*
 * 6.18.10 图片查看: a picture of the official file storage in a popup instead of a download (the storage sends
 * Content-Disposition: attachment). Two fingers zoom and move it on a phone; the wheel, double click and
 * dragging do on a computer. Below: file name, format, size and width × height. The picture is read once
 * (the official image hosts allow cross-origin reads) so that its size and format are the real ones.
 */
'use strict';
(function (root) {
  const MIN = 1,
    MAX = 8;
  let layer = null;
  const kb = (n) =>
    n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : n >= 1024 ? (n / 1024).toFixed(1) + ' KB' : n + ' B';
  const nameOf = (url) => {
    try {
      return decodeURIComponent(new URL(url).pathname.split('/').pop() || '') || '图片';
    } catch {
      return '图片';
    }
  };
  const formatOf = (type, name) =>
    (String(type || '').replace(/^image\//, '') || /\.(\w+)$/.exec(name)?.[1] || '未知').toUpperCase();

  function close() {
    if (!layer) return;
    if (layer._blob) URL.revokeObjectURL(layer._blob);
    layer.remove();
    layer = null;
    document.removeEventListener('keydown', onKey, true);
  }
  function onKey(event) {
    if (event.key !== 'Escape' || !layer) return;
    event.stopPropagation();
    close();
  }

  /** Shows one picture. url: an official address (already passed through mediaURL); esc: HTML escaping. */
  async function open(url, esc, { title = '', fit = false } = {}) {
    close();
    const name = nameOf(url);
    layer = document.createElement('div');
    layer.className = 'image-view' + (fit ? ' image-view-fit' : '');
    // 6.18.17: a window over the page (title bar, the picture, its details), not the whole screen
    layer.innerHTML = `<div class="image-view-window"><header class="image-view-head"><b>${esc(title || name)}</b><button type="button" class="image-view-close" aria-label="关闭"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" fill="none"/></svg></button></header><div class="image-view-stage"><img alt="${esc(title || name)}" draggable="false" referrerpolicy="no-referrer"></div><div class="image-view-info"><span>${esc(name)}</span><span data-image-facts>正在读取…</span><small>双指或滚轮缩放 · 双击放大 / 还原</small></div></div>`;
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    layer.setAttribute('aria-label', '查看图片');
    document.body.append(layer);
    document.addEventListener('keydown', onKey, true);
    const mine = layer,
      stage = layer.querySelector('.image-view-stage'),
      img = layer.querySelector('img'),
      facts = layer.querySelector('[data-image-facts]');
    layer.querySelector('.image-view-close').onclick = close;
    layer.querySelector('.image-view-close').focus();
    stage.onclick = (event) => {
      if (event.target === stage && view.scale === 1) close();
    };
    layer.onclick = (event) => {
      if (event.target === layer) close();
    };

    // zoom and move
    const view = { scale: 1, x: 0, y: 0 };
    const apply = () => {
      img.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
    };
    const clamp = () => {
      view.scale = Math.min(MAX, Math.max(MIN, view.scale));
      if (view.scale === 1) view.x = view.y = 0;
    };
    const zoomAt = (scale, cx, cy) => {
      const r = stage.getBoundingClientRect(),
        px = cx - r.left - r.width / 2,
        py = cy - r.top - r.height / 2,
        k = Math.min(MAX, Math.max(MIN, scale)) / view.scale;
      view.x = px - (px - view.x) * k;
      view.y = py - (py - view.y) * k;
      view.scale *= k;
      clamp();
      apply();
    };
    const points = new Map();
    let pinch = null,
      drag = null;
    stage.addEventListener('pointerdown', (event) => {
      if (event.target !== img) return;
      try {
        stage.setPointerCapture?.(event.pointerId);
      } catch {
        /* not a pointer the browser tracks: the moves still reach the stage */
      }
      points.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (points.size === 2) {
        const [a, b] = [...points.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, scale: view.scale };
        drag = null;
      } else drag = { x: event.clientX - view.x, y: event.clientY - view.y };
    });
    stage.addEventListener('pointermove', (event) => {
      if (!points.has(event.pointerId)) return;
      points.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinch && points.size >= 2) {
        const [a, b] = [...points.values()];
        zoomAt((pinch.scale * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2);
      } else if (drag && view.scale > 1) {
        view.x = event.clientX - drag.x;
        view.y = event.clientY - drag.y;
        apply();
      }
    });
    const up = (event) => {
      points.delete(event.pointerId);
      if (points.size < 2) pinch = null;
      if (points.size === 1) {
        const [p] = [...points.values()];
        drag = { x: p.x - view.x, y: p.y - view.y };
      } else if (!points.size) drag = null;
    };
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', up);
    stage.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        zoomAt(view.scale * (event.deltaY < 0 ? 1.2 : 1 / 1.2), event.clientX, event.clientY);
      },
      { passive: false },
    );
    img.addEventListener('dblclick', (event) =>
      zoomAt(view.scale > 1 ? 1 : 2.5, event.clientX, event.clientY),
    );

    // the picture itself, with its real size and format
    let size = null,
      type = '';
    try {
      const answer = await fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!answer.ok) throw Error('HTTP ' + answer.status);
      const blob = await answer.blob();
      if (layer !== mine) return;
      size = blob.size;
      type = blob.type;
      mine._blob = URL.createObjectURL(blob);
      img.src = mine._blob;
    } catch {
      if (layer !== mine) return;
      img.src = url; // shown all the same; size unknown
    }
    const done = () => {
      if (layer !== mine) return;
      facts.textContent = [
        formatOf(type, name),
        size === null ? '大小未知' : kb(size),
        img.naturalWidth ? img.naturalWidth + ' × ' + img.naturalHeight + ' 像素' : '',
      ]
        .filter(Boolean)
        .join(' · ');
    };
    if (img.complete && img.naturalWidth) done();
    else {
      img.onload = done;
      img.onerror = () => layer === mine && (facts.textContent = '图片读取失败');
    }
  }
  // 6.18.17: anything marked data-zoom-image (a player's avatar) opens in the viewer
  const escape = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  root.document?.addEventListener('click', (event) => {
    const el = event.target.closest?.('[data-zoom-image]');
    if (!el?.dataset.zoomImage) return;
    event.preventDefault();
    event.stopPropagation();
    open(el.dataset.zoomImage, escape, { title: el.dataset.zoomTitle || '', fit: true });
  });
  root.DCImageView = { open, close, nameOf, formatOf, kb };
})(window);
