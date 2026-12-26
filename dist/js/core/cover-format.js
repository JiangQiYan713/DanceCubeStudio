/*
 * 6.18.6 官方曲绘格式. Turns any picture into the 700 × 808 cover the official site accepts:
 *  1. a 700 × 808 canvas, the picture twice;
 *  2. bottom: the picture filling the canvas (700 wide or 808 high, whichever covers it), blurred
 *     (Gaussian, 12.5 px), centred — what spills over is cut off;
 *  3. top: the whole picture fitting inside (700 wide or 808 high, whichever keeps all of it), scaled
 *     carefully (halving steps down, a light sharpening up), centred;
 *  4. one JPEG of at most 250 KB, named 可显示区域.jpg.
 * Also the helpers the 替换歌曲背景 window uses: fine scaling and the JPEG size limit.
 */
(function (root) {
  const WIDTH = 700,
    HEIGHT = 808,
    BLUR = 12.5,
    MAX_BYTES = 250 * 1024,
    NAME = '可显示区域.jpg';
  const sizeOf = (img) => [
    img.naturalWidth || img.videoWidth || img.width,
    img.naturalHeight || img.videoHeight || img.height,
  ];
  function canvas(w, h, make) {
    const c = make
      ? make(w, h)
      : root.OffscreenCanvas
        ? new OffscreenCanvas(w, h)
        : document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  /*
   * Draws img into ctx at (x, y, w, h) without the jagged, washed-out look of one big step: going down it halves
   * the picture until the last step is under 2×; going up it lets the browser's best smoothing do it and then
   * sharpens a little (unsharp mask), so the enlarged picture is not soft.
   */
  function drawFine(ctx, img, x, y, w, h, make) {
    let [iw, ih] = sizeOf(img),
      src = img;
    const sx = w / iw;
    while (sx < 0.5 && iw * 0.5 >= w) {
      const nw = Math.max(1, Math.round(iw / 2)),
        nh = Math.max(1, Math.round(ih / 2)),
        step = canvas(nw, nh, make),
        g = step.getContext('2d');
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      g.drawImage(src, 0, 0, nw, nh);
      [src, iw, ih] = [step, nw, nh];
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (sx <= 1.15) return ctx.drawImage(src, x, y, w, h);
    // Enlarged: drawn on its own, sharpened, then placed.
    const rw = Math.max(1, Math.round(w)),
      rh = Math.max(1, Math.round(h)),
      up = canvas(rw, rh, make),
      g = up.getContext('2d');
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, rw, rh);
    const data = g.getImageData(0, 0, rw, rh),
      soft = new Uint8ClampedArray(data.data);
    gaussian(soft, rw, rh, Math.min(2, 0.6 * sx));
    const a = data.data,
      amount = 0.45;
    for (let i = 0; i < a.length; i += 4)
      for (let k = 0; k < 3; k++) a[i + k] = a[i + k] + amount * (a[i + k] - soft[i + k]);
    g.putImageData(data, 0, 0);
    ctx.drawImage(up, x, y, w, h);
  }
  /* Gaussian blur of RGBA pixels in place: three box blurs (edges held), the usual close approximation. */
  function gaussian(px, w, h, sigma) {
    if (sigma <= 0) return;
    const n = 3,
      ideal = Math.sqrt((12 * sigma * sigma) / n + 1);
    let lo = Math.floor(ideal);
    if (lo % 2 === 0) lo--;
    const hi = lo + 2,
      m = Math.round((12 * sigma * sigma - n * lo * lo - 4 * n * lo - 3 * n) / (-4 * lo - 4)),
      sizes = [0, 1, 2].map((i) => (i < m ? lo : hi));
    const tmp = new Float32Array(px.length),
      cur = Float32Array.from(px);
    for (const size of sizes) {
      const r = (size - 1) / 2;
      boxPass(cur, tmp, w, h, r, true);
      boxPass(tmp, cur, w, h, r, false);
    }
    for (let i = 0; i < px.length; i++) px[i] = cur[i];
  }
  function boxPass(src, dst, w, h, r, horizontal) {
    const len = horizontal ? w : h,
      lines = horizontal ? h : w,
      step = horizontal ? 4 : 4 * w,
      span = 2 * r + 1;
    for (let line = 0; line < lines; line++) {
      const base = horizontal ? line * w * 4 : line * 4;
      for (let c = 0; c < 4; c++) {
        const at = (i) => src[base + Math.max(0, Math.min(len - 1, i)) * step + c];
        let sum = 0;
        for (let i = -r; i <= r; i++) sum += at(i);
        for (let i = 0; i < len; i++) {
          dst[base + i * step + c] = sum / span;
          sum += at(i + r + 1) - at(i - r);
        }
      }
    }
  }
  /* Steps 1–3: the 700 × 808 picture. */
  function officialCover(img, make) {
    const [iw, ih] = sizeOf(img);
    if (!iw || !ih) throw Error('图片没有内容');
    const out = canvas(WIDTH, HEIGHT, make),
      ctx = out.getContext('2d');
    // bottom: covering, blurred (blurred whole, then centred: the cut edges stay as blurred as the middle)
    const cover = Math.max(WIDTH / iw, HEIGHT / ih),
      cw = Math.max(WIDTH, Math.round(iw * cover)),
      ch = Math.max(HEIGHT, Math.round(ih * cover)),
      back = canvas(cw, ch, make),
      bg = back.getContext('2d');
    drawFine(bg, img, 0, 0, cw, ch, make);
    const data = bg.getImageData(0, 0, cw, ch);
    gaussian(data.data, cw, ch, BLUR);
    bg.putImageData(data, 0, 0);
    ctx.drawImage(back, (WIDTH - cw) / 2, (HEIGHT - ch) / 2);
    // top: the whole picture
    const fit = Math.min(WIDTH / iw, HEIGHT / ih),
      fw = iw * fit,
      fh = ih * fit;
    drawFine(ctx, img, (WIDTH - fw) / 2, (HEIGHT - fh) / 2, fw, fh, make);
    return out;
  }
  /* Step 4: JPEG of at most maxBytes, the best quality that fits (and smaller sizes only if even 0.4 is too big). */
  async function toJpeg(c, maxBytes = MAX_BYTES) {
    const encode = (q) =>
      c.convertToBlob
        ? c.convertToBlob({ type: 'image/jpeg', quality: q })
        : new Promise((ok, fail) =>
            c.toBlob((b) => (b ? ok(b) : fail(Error('无法生成 JPG'))), 'image/jpeg', q),
          );
    let best = null,
      lo = 0.4,
      hi = 0.95;
    const top = await encode(hi);
    if (top.size <= maxBytes) return top;
    for (let i = 0; i < 7; i++) {
      const q = (lo + hi) / 2,
        b = await encode(q);
      if (b.size <= maxBytes) ((best = b), (lo = q));
      else hi = q;
    }
    if (best) return best;
    const low = await encode(0.4);
    if (low.size <= maxBytes) return low;
    // (a picture too busy even at 0.4: a smaller copy)
    const small = canvas(Math.round(c.width * 0.85), Math.round(c.height * 0.85));
    small.getContext('2d').drawImage(c, 0, 0, small.width, small.height);
    return toJpeg(small, maxBytes);
  }
  root.DCCoverFormat = { WIDTH, HEIGHT, BLUR, MAX_BYTES, NAME, officialCover, drawFine, gaussian, toJpeg };
})(typeof window === 'undefined' ? globalThis : window);
