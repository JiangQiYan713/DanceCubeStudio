/* Live preview canvas, spectrum and preview preloading. */
'use strict';
function fitLiveStage() {
  const surface = $('liveSurface');
  if (!surface || document.fullscreenElement === $('stage')) return;
  // The phone's split view, and its landscape view, leave out the title and status lines (32 + 24 px).
  const html = document.documentElement.dataset,
    lines =
      html.device === 'phone' && (html.mobilePanel === 'both' || html.orientation === 'landscape') ? 0 : 56,
    r = surface.getBoundingClientRect(),
    width = Math.max(1, Math.min(r.width, (Math.max(1, (r.height || r.width) - lines) * 828) / 808)),
    height = (width * 808) / 828 + lines;
  if (r.width > 0) {
    $('stage').style.setProperty('--live-width', width + 'px');
    $('stage').style.setProperty('--live-height', height + 'px');
  }
}
if (typeof ResizeObserver !== 'undefined')
  new ResizeObserver(() => {
    fitLiveStage();
    drawDirty = true;
  }).observe($('liveSurface'));
function setupCanvas(el) {
  const r = el.getBoundingClientRect(),
    dpr = Math.min(2, devicePixelRatio || 1),
    w = Math.max(1, r.width),
    h = Math.max(1, r.height);
  if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
    el.width = Math.round(w * dpr);
    el.height = Math.round(h * dpr);
  }
  const c = el.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { c, w, h };
}
function drawPreview() {
  if (!ready) return;
  paintPreview($('previewCanvas'));
  drawSpectrum();
}
/*
 * One frame of the live preview on a canvas. 6.18.6: also for the 替换歌曲背景 window, with the picture being
 * placed there: picture.image and its place (zoom ≥ 1 over covering the frame, dx / dy in frame widths and
 * heights), shown even where the preview has the background switched off.
 */
function paintPreview(el, picture = null) {
  const { c, w, h } = setupCanvas(el),
    s = settings(),
    p = DCPreview.scene(w, h),
    image = picture ? picture.image : backgroundImage;
  c.clearRect(0, 0, w, h);
  c.save();
  c.beginPath();
  c.rect(p.x, p.y, p.w, p.h);
  c.clip();
  c.fillStyle = '#050308';
  c.fillRect(p.x, p.y, p.w, p.h);
  if (image && (picture || (showEngine ? s.showUseBackground : s.useBackground))) {
    const r = backgroundRect(p, image, picture);
    c.imageSmoothingQuality = 'high';
    c.drawImage(image, r.x, r.y, r.w, r.h);
    c.fillStyle = `rgba(0,0,0,${picture?.bright ? 0 : 1 - s.brightness / 100})`;
    c.fillRect(p.x, p.y, p.w, p.h);
  }
  if (showEngine)
    DCShowPreview.draw(c, w, h, showEngine, position, {
      skin,
      playing,
      hitFx: s.hitFx,
      auto: s.auto,
      prefs: s,
      labels: false,
    });
  else drawClassicPreview(c, w, h, s);
  c.restore();
}
/* Where the background picture goes in the frame p: covering it, zoomed and moved, never leaving a gap. */
function backgroundRect(p, image, place) {
  const zoom = Math.max(1, place?.zoom || 1),
    scale = Math.max(p.w / image.width, p.h / image.height) * zoom,
    w = image.width * scale,
    h = image.height * scale,
    dx = Math.max(-1, Math.min(1, (place?.dx || 0) / Math.max(1e-9, (w / p.w - 1) / 2))) * ((w - p.w) / 2),
    dy = Math.max(-1, Math.min(1, (place?.dy || 0) / Math.max(1e-9, (h / p.h - 1) / 2))) * ((h - p.h) / 2);
  return {
    x: p.x + (p.w - w) / 2 + (w > p.w + 1e-6 ? dx : 0),
    y: p.y + (p.h - h) / 2 + (h > p.h + 1e-6 ? dy : 0),
    w,
    h,
  };
}
function drawClassicPreview(c, w, h, s) {
  classicFrame(c, w, h, s, {
    position,
    index: previewIndex,
    nodes: scrollCache,
    units: unitIndex,
    chords: chordIds,
    playing,
  });
}
/*
 * One frame of the classic preview: frame, notes, hit effects and combo, with the current skin. The editor
 * passes its own caches; 玩法分析's 3D panel (handsPanel in app/labs.js) passes those of the analysed chart.
 * Returns the layout, so a caller can draw more on top (the 键位状态提示区).
 */
function classicFrame(c, w, h, s, v) {
  const visual = DCPreview.layout(w, h, skin, s);
  DCPreview.drawFrame(c, skin, visual);
  const scrollNow = C.scrollIntegral(v.nodes, 0, v.position),
    recent = v.index.summary(v.position).recent;
  for (const item of v.index.query(v.position)) {
    const hold = item.end !== null && !C.isFake(item.n);
    if (v.position >= (hold ? item.end : item.time) - 1e-9) continue;
    const motion = DCPreview.drawClassicNote(c, skin, visual, item, {
      time: v.position,
      scrollNow,
      speed: s.noteSpeed,
      multi: v.chords.has(item.n.id),
      prefs: s,
    });
    // 6.17.12 3D 演出: the cursor outlined in the colour of the limb that will play it.
    const mark = v.marks?.get(item.n.id),
      head = motion?.head;
    if (mark && head?.visible && head.size > 0) {
      c.save();
      c.beginPath();
      c.arc(
        visual.cx + head.x * visual.scale,
        visual.cy + head.y * visual.scale,
        Math.max(3, 29 * visual.scale * head.size),
        0,
        Math.PI * 2,
      );
      c.strokeStyle = mark;
      c.lineWidth = Math.max(2, 5 * visual.scale * head.size);
      c.stroke();
      c.restore();
    }
  }
  for (let lane = 0; lane < 6; lane++)
    DCPreview.drawEffects(
      c,
      skin,
      visual,
      DCPreview.effectDescriptor(skin, visual, String(lane + 1)),
      recent[lane],
      v.position,
      { auto: s.auto, hitFx: s.hitFx, playing: v.playing },
    );
  DCPreview.drawCombo(c, skin, visual, v.units.at(v.position), {
    auto: s.auto,
    comboPosition: s.comboPosition,
  });
  return visual;
}
let spectrumBins = null;
function drawSpectrum() {
  const { c, w, h } = setupCanvas($('spectrumCanvas'));
  c.clearRect(0, 0, w, h);
  if (!settings().spectrum || !analyser || !audioBuffer) return;
  // One array for every frame, not a new one each time.
  if (spectrumBins?.length !== analyser.frequencyBinCount)
    spectrumBins = new Uint8Array(analyser.frequencyBinCount);
  const bins = spectrumBins;
  bins.fill(0);
  if (playing) analyser.getByteFrequencyData(bins);
  else if (analysis && position >= 0) {
    const f =
      analysis.frames[Math.max(0, Math.min(analysis.frames.length - 1, Math.floor(position / analysis.hop)))];
    if (f)
      for (let i = 0; i < bins.length; i++)
        bins[i] =
          C.clamp(
            ((20 * Math.log10(f.bands[Math.floor((i / bins.length) * f.bands.length)] + 1e-6) + 75) / 75) *
              255,
            0,
            255,
          ) * 0.32;
  }
  c.save();
  c.globalAlpha = 0.65;
  for (const [i, b] of DCPreview.spectrumBars(w, h, bins).entries()) {
    c.fillStyle = i % 2 ? '#aa86e8' : '#8dd6e5';
    c.fillRect(b.left, b.y, b.width, b.height);
    c.fillRect(b.right, b.y, b.width, b.height);
  }
  c.restore();
}
function updatePreloadStatus(index = 0, notes = 0, textures = 0, text) {
  if (!session) return;
  const values = { index, notes, skin: textures };
  $$('[data-preload-part]').forEach((el) => {
    el.style.setProperty('--loaded', (values[el.dataset.preloadPart] || 0) * 100 + '%');
  });
  $('preloadText').textContent =
    text || (settings().preload === 'off' ? '预加载关闭 · 按需读取' : '谱面已修改 · 等待重新加载');
}
async function preparePreview() {
  if (settings().preload === 'off' || (detectedRefresh && detectedRefresh < 100)) {
    updatePreloadStatus();
    return;
  }
  if (preloadPromise) return preloadPromise;
  const index = previewIndex,
    generation = preloadGeneration,
    start = settings().preload === 'all' ? minTime() : Math.max(minTime(), position - 10),
    end = settings().preload === 'all' ? totalSeconds() : Math.min(totalSeconds(), position + 10),
    job = async () => {
      if (settings().preload === 'near')
        for (const key of index.buckets.keys())
          if (key < Math.floor(start * 4) || key > Math.ceil(end * 4)) index.buckets.delete(key);
      updatePreloadStatus(1, 0, 0, '加载谱面索引…');
      await index.preload(
        start,
        end,
        async () => {
          await new Promise((r) => setTimeout(r, 0));
          if (generation !== preloadGeneration) throw Error('谱面已变更，重新加载预览缓存');
        },
        (p) => updatePreloadStatus(1, p, 0, `谱面 ${Math.round(p * 100)}% · ${fmt(start)}—${fmt(end)}`),
      );
      if (showEngine) {
        const result = await DCShowPreview.loadSprites();
        if (generation !== preloadGeneration) throw Error('秀谱已切换，预览缓存已失效');
        updatePreloadStatus(
          1,
          1,
          0,
          '官方默认素材 ' + result.loaded + '/' + result.total + ' · 正在加载当前皮肤特效…',
        );
      }
      const names = DCPreview.skinFrames(skin);
      let i = 0;
      for (const name of names) {
        if (generation !== preloadGeneration) throw Error('谱面变更，缓存需要重新加载');
        await skin.frame(name);
        i++;
        if (i % 8 === 0) {
          updatePreloadStatus(1, 1, i / names.length, `图集 / 打击帧 ${i}/${names.length}`);
          await new Promise((r) => setTimeout(r, 0));
        }
      }
      preloadedWindow = { start, end, generation };
      updatePreloadStatus(1, 1, 1, `已加载：索引、音符与皮肤 · ${fmt(start)}—${fmt(end)}`);
    };
  preloadPromise = job().finally(() => (preloadPromise = null));
  return preloadPromise;
}
function probeRefreshRate() {
  const values = [],
    started = performance.now();
  let last = 0;
  function sample(t) {
    if (document.hidden) {
      requestAnimationFrame(sample);
      return;
    }
    if (last && t - last < 100) values.push(t - last);
    last = t;
    if (values.length < 75 && performance.now() - started < 6500) {
      requestAnimationFrame(sample);
      return;
    }
    if (!values.length) values.push(1000 / 60);
    values.sort((a, b) => a - b);
    detectedRefresh = Math.round(1000 / values[Math.floor(values.length * 0.2)]);
    if (detectedRefresh < 100 && settings().preload !== 'off') {
      settings().preload = 'off';
      updatePreloadStatus();
      save();
    }
  }
  requestAnimationFrame(sample);
}
