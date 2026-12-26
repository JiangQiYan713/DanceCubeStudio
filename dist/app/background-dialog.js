/*
 * 6.18.6 替换歌曲背景. A window instead of a bare file picker: choose a picture, see it in the live preview as it
 * is now (frame, notes at the current position, the preview brightness), zoom and move it — it always covers
 * the 700 × 808 frame, no gap — and keep it. 转换为官方曲绘格式 makes the cover the official site accepts
 * (js/core/cover-format.js: blurred filling layer under the whole picture, JPEG ≤ 250 KB, 可显示区域.jpg).
 * What is kept is the frame as shown: a 700 × 808 JPEG of at most 250 KB.
 */
'use strict';
function backgroundDialog() {
  if (!mutationAllowed() || !editableChart()) return;
  const F = window.DCCoverFormat;
  // The picture being placed: the song's own to start with.
  let pic = backgroundImage
      ? { image: backgroundImage, name: chart().backgroundName || '', own: true }
      : null,
    place = { zoom: 1, dx: 0, dy: 0 },
    converted = null; // the official cover made from pic, while it is unchanged
  const s = settings(),
    off = !(showEngine ? s.showUseBackground : s.useBackground);
  openModal(
    header('替换歌曲背景') +
      `<div class="modal-content bg-dialog"><div class="bg-stage"><canvas id="bgPreview" aria-label="实时预览：背景放置效果"></canvas><p id="bgEmpty" class="bg-empty">还没有图片</p></div><div class="bg-side"><button type="button" id="bgChoose" class="primary">上传图片…</button><input id="bgFileInput" type="file" accept="image/*" hidden><p id="bgName" class="field-hint"></p><label class="field">缩放 <output id="bgZoomText">100%</output><input id="bgZoom" type="range" min="100" max="400" step="1" value="100"></label><div class="bg-nudge"><button type="button" id="bgCenter">居中</button><button type="button" id="bgReset">复原</button></div><label class="check-line"><input id="bgDim" type="checkbox" checked> 按实时预览的亮度显示（${s.brightness}%）</label><p class="field-hint">在预览上拖动移动图片，滚轮或双指缩放；图片总是铺满画面，不会留空白。画面与实时预览一致${off ? '（实时预览里背景目前已关闭，可在设置中打开）' : ''}。</p><button type="button" id="bgOfficial">将原图转换为官方认可的曲绘格式</button><p class="field-hint">700 × 808：底层是铺满画面并高斯模糊（12.5 px）的原图，顶层是完整显示的原图，导出为 250 KB 以内的 JPG，命名为“可显示区域”。</p><button type="button" id="bgDownload" class="link-button" hidden>下载 可显示区域.jpg</button></div><div class="modal-actions"><button data-close>取消</button><button id="bgSave" class="primary" disabled>使用此背景</button></div></div>`,
  );
  const canvas = $('bgPreview');
  const draw = () => {
    if (!canvas.isConnected) return;
    $('bgEmpty').hidden = !!pic;
    paintPreview(canvas, pic ? { image: pic.image, ...place, bright: !$('bgDim').checked } : null);
    $('bgZoom').value = String(Math.round(place.zoom * 100));
    $('bgZoomText').textContent = Math.round(place.zoom * 100) + '%';
    $('bgName').textContent = pic
      ? (pic.own ? '当前背景：' : '新图片：') +
        (pic.name || '未命名') +
        ' · ' +
        pic.image.width +
        ' × ' +
        pic.image.height
      : '';
    $('bgSave').disabled = !pic || (pic.own && !moved());
    $('bgOfficial').disabled = !pic;
    $('bgDownload').hidden = !converted;
  };
  const moved = () => place.zoom !== 1 || place.dx || place.dy;
  // Keep the picture over the frame: the furthest it may move at this zoom.
  const clamp = () => {
    const r = canvas.getBoundingClientRect(),
      p = DCPreview.scene(r.width || 1, r.height || 1);
    if (!pic) return;
    const scale = Math.max(p.w / pic.image.width, p.h / pic.image.height) * place.zoom,
      mx = Math.max(0, (pic.image.width * scale) / p.w - 1) / 2,
      my = Math.max(0, (pic.image.height * scale) / p.h - 1) / 2;
    place.dx = Math.max(-mx, Math.min(mx, place.dx));
    place.dy = Math.max(-my, Math.min(my, place.dy));
  };
  const zoomTo = (z) => {
    place.zoom = Math.max(1, Math.min(4, z));
    clamp();
    draw();
  };
  const use = async (file) => {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) return toast('背景图片不能超过 20 MB');
    try {
      const image = await createImageBitmap(file);
      if (pic && !pic.own) pic.image.close?.();
      pic = { image, name: file.name, own: false, file };
      place = { zoom: 1, dx: 0, dy: 0 };
      converted = null;
      draw();
    } catch {
      toast('无法读取这张图片');
    }
  };
  $('bgChoose').onclick = () => $('bgFileInput').click();
  $('bgFileInput').onchange = (e) => {
    use(e.target.files[0]);
    e.target.value = '';
  };
  $('bgZoom').oninput = (e) => zoomTo(+e.target.value / 100);
  $('bgDim').onchange = draw;
  $('bgCenter').onclick = () => {
    place.dx = place.dy = 0;
    draw();
  };
  $('bgReset').onclick = () => {
    place = { zoom: 1, dx: 0, dy: 0 };
    draw();
  };
  // Dragging, pinching and the wheel on the preview.
  const pointers = new Map();
  let pinch = null;
  canvas.onpointerdown = (e) => {
    if (!pic) return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), zoom: place.zoom };
    }
  };
  canvas.onpointermove = (e) => {
    const last = pointers.get(e.pointerId);
    if (!last || !pic) return;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      return zoomTo((pinch.zoom * Math.hypot(a[0] - b[0], a[1] - b[1])) / Math.max(1, pinch.d));
    }
    const r = canvas.getBoundingClientRect(),
      p = DCPreview.scene(r.width, r.height);
    place.dx += (e.clientX - last[0]) / p.w;
    place.dy += (e.clientY - last[1]) / p.h;
    clamp();
    draw();
  };
  canvas.onpointerup = canvas.onpointercancel = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
  };
  canvas.onwheel = (e) => {
    if (!pic) return;
    e.preventDefault();
    zoomTo(place.zoom * Math.exp(-e.deltaY / 600));
  };
  canvas.ondblclick = () => $('bgReset').click();
  // 转换为官方曲绘格式
  $('bgOfficial').onclick = async () => {
    if (!pic) return;
    $('bgOfficial').disabled = true;
    $('bgOfficial').textContent = '正在转换…';
    try {
      await new Promise((r) => setTimeout(r, 30)); // (let the button show it)
      const blob = await F.toJpeg(F.officialCover(pic.source || pic.image)),
        image = await createImageBitmap(blob),
        source = pic.source || pic.image;
      if (pic && !pic.own && pic.image !== source) pic.image.close?.();
      pic = { image, name: F.NAME, own: false, blob, source };
      converted = blob;
      place = { zoom: 1, dx: 0, dy: 0 };
      toast('已转换为官方曲绘格式：700 × 808，' + Math.round(blob.size / 1024) + ' KB');
    } catch (err) {
      toast('转换失败：' + err.message);
    }
    $('bgOfficial').textContent = '将原图转换为官方认可的曲绘格式';
    draw();
  };
  $('bgDownload').onclick = () => {
    if (!converted) return;
    const url = URL.createObjectURL(converted),
      a = Object.assign(document.createElement('a'), { href: url, download: F.NAME });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };
  // 使用此背景: the frame as shown, 700 × 808 JPEG ≤ 250 KB (the converted cover as it is when not moved).
  $('bgSave').onclick = async () => {
    if (!pic || !mutationAllowed()) return;
    $('bgSave').disabled = true;
    try {
      let blob = converted && pic.blob === converted && !moved() ? converted : null;
      if (!blob) {
        const out = document.createElement('canvas');
        out.width = F.WIDTH;
        out.height = F.HEIGHT;
        const r = backgroundRect({ x: 0, y: 0, w: F.WIDTH, h: F.HEIGHT }, pic.image, place);
        F.drawFine(out.getContext('2d'), pic.image, r.x, r.y, r.w, r.h);
        blob = await F.toJpeg(out);
      }
      const base =
        pic.name === F.NAME ? F.NAME : String(pic.name || 'background').replace(/\.[^.]+$/, '') + '.jpg';
      await setSongBackground(new Uint8Array(await blob.arrayBuffer()), base, 'image/jpeg');
      $('modal').close();
      toast('背景已替换并缓存（700 × 808，' + Math.round(blob.size / 1024) + ' KB）');
    } catch (err) {
      toast('背景导入失败：' + err.message);
      $('bgSave').disabled = false;
    }
  };
  // The preview follows the window's size.
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => draw()).observe(canvas);
  requestAnimationFrame(draw);
}
/* Puts a picture in as the background of every chart of the song in use (as 导入 always did). */
async function setSongBackground(data, fileName, type) {
  const next = new Map(assets),
    name = replacementName(fileName, next);
  next.set(activeSong().assetPrefix + name, { data, mime: type });
  await persistAssets(next);
  beforeChange();
  assets = next;
  for (const ch of session.charts) ch.backgroundName = name;
  markSongCharts();
  activeSong().song.backgroundName = name;
  await loadChartAssets();
  changed();
}
