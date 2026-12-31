/*
 * 6.21.4 试玩结算: the result screen (one screen, landscape or portrait, with its entrance) and the picture
 * that is saved (1920 × 1080 or 1080 × 1920), both from the same figures. The screen is ordinary HTML laid
 * out by play.css; the picture is drawn on a canvas.
 */
(function (root) {
  'use strict';
  const C = root.DCCore,
    R = root.DCPlayResults,
    GRADES = ['perfect', 'great', 'good', 'miss'],
    LABELS = { perfect: 'Perfect', great: 'Great', good: 'Good', miss: 'Miss' },
    COLORS = { perfect: '#ffde79', great: '#65dfff', good: '#9bffa5', miss: '#ff738d' },
    RING = 2 * Math.PI * 54;
  const pct = (v) => (v * 100 === 100 ? '100.00' : (v * 100).toFixed(2)) + '%',
    fmt = (t) =>
      `${t < 0 ? '−' : ''}${Math.floor(Math.abs(t) / 60)}:${(Math.abs(t) % 60).toFixed(2).padStart(5, '0')}`,
    esc = (s) =>
      String(s ?? '').replace(
        /[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
      ),
    signed = (ms) => (ms > 0 ? '+' : ms < 0 ? '−' : '±') + Math.abs(ms).toFixed(1) + ' ms';

  /** Hit times of the taps in 5 ms steps from −100 to +100 ms, with early / late counts and the mean. */
  function timing(rows) {
    const bins = new Array(40).fill(0),
      hits = (rows || []).filter((r) => r.end === null && Number.isFinite(r.deltaMs));
    let sum = 0,
      early = 0,
      late = 0;
    for (const r of hits) {
      bins[C.clamp(Math.floor((r.deltaMs + 100) / 5), 0, 39)]++;
      sum += r.deltaMs;
      if (r.deltaMs < 0) early++;
      else if (r.deltaMs > 0) late++;
    }
    return { bins, count: hits.length, early, late, mean: hits.length ? sum / hits.length : 0 };
  }
  /** What both the screen and the picture say. */
  function facts(data, result) {
    const chart = data.model.chart,
      level = C.LEVELS[chart.tier] || C.LEVELS[0],
      mode = R.MODE_NAMES[data.config.mode] || data.config.mode,
      record = result.record,
      total = data.buffer?.duration || result.end || 1;
    return {
      practice: !!result.practice,
      tone: result.practice ? '#46d6c3' : '#b48cff',
      award: R.assessment(result),
      title: data.song.title || '未命名歌曲',
      artist: data.song.artist || '',
      chart,
      level,
      mode,
      time: timing(result.rows),
      range: {
        text: `${fmt(result.start)} — ${fmt(result.end)}`,
        from: C.clamp(result.start / total, 0, 1),
        to: C.clamp(result.end / total, 0, 1),
      },
      record: result.practice
        ? { head: '局部练习', text: '不计入本地纪录', isNew: false }
        : record?.isNew
          ? record.previous
            ? {
                head: '新纪录',
                text: `上次 ${pct(record.previous.completion)} → +${((result.completion - record.previous.completion) * 100).toFixed(2)}%`,
                isNew: true,
              }
            : { head: '首次纪录', text: mode, isNew: true }
          : record?.best
            ? {
                head: '本地最高 ' + pct(record.best.completion),
                text: `相差 ${((record.best.completion - result.completion) * 100).toFixed(2)}%`,
                isNew: false,
              }
            : null,
      tiles: [
        ['最大 Combo', result.maxCombo.toLocaleString()],
        ['总物量', result.total.toLocaleString()],
        ['Perfect 内 / 外档', result.perfectTiers.join(' / ')],
      ],
      judged: `判定边界 ±${result.bounds.join(' / ')} ms · 输入校准 ${data.config.offset} ms · 音画 ${data.config.visualOffset || 0} ms`,
    };
  }

  /* ---- The screen ---- */
  function html(data, result) {
    const f = facts(data, result),
      units = GRADES.reduce((n, g) => n + result.stats[g].units, 0) || 1,
      most = Math.max(1, ...f.time.bins);
    let index = 0;
    const step = () => `--i:${index++}`;
    return `<div class="play-result" data-kind="${f.practice ? 'practice' : 'full'}" data-clear="${f.award.clear || ''}" style="--tone:${f.tone};--rank-color:${f.award.color}"><canvas class="pr-backdrop" aria-hidden="true"></canvas><header class="pr-song"><canvas class="pr-art" width="256" height="256" aria-hidden="true"></canvas><div><h2>${esc(f.title)}</h2><p>${esc(f.artist)}</p><p class="pr-chart"><b style="background:${f.level.color}">${esc(f.level.name)} ${esc(f.chart.level)}</b><span>${esc(f.chart.name || '')}</span></p></div><span class="pr-badge">${f.practice ? '局部练习' : '全时长游玩'}<small>${esc(f.mode)}</small></span></header>
<section class="pr-hero" aria-label="成绩"><div class="pr-ring ${f.award.glow ? 'glow' : ''}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="54"></circle><circle class="pr-ring-value" cx="60" cy="60" r="54" stroke-dasharray="${RING.toFixed(2)}" style="--rest:${(RING * (1 - f.award.completion)).toFixed(2)}"></circle></svg><b id="playRank" class="play-rank ${f.award.glow ? 'glow' : ''}">${f.award.rank}</b></div><div class="pr-figures">${f.award.clear ? `<div id="playClearBanner" class="pr-clear" role="status">${f.award.clearName}</div>` : ''}<strong class="pr-completion" data-count="${result.completion * 100}" data-kind="percent">${pct(result.completion)}</strong><p><span data-count="${result.score}">${result.score.toLocaleString()}</span> / ${result.maxScore.toLocaleString()} 分</p>${f.record ? `<p class="pr-record ${f.record.isNew ? 'new' : ''}"><b>${esc(f.record.head)}</b> <span>${esc(f.record.text)}</span></p>` : ''}${f.practice ? `<div class="pr-range" title="练习区间"><i style="left:${f.range.from * 100}%;right:${(1 - f.range.to) * 100}%"></i></div><small>${f.range.text}</small>` : ''}</div></section>
<section class="pr-judges" aria-label="四种判定统计">${GRADES.map((g) => `<div style="--grade:${COLORS[g]};${step()}"><span>${LABELS[g]}</span><b data-count="${result.stats[g].notes}">${result.stats[g].notes.toLocaleString()}</b><small>${result.stats[g].units.toLocaleString()} 物量</small><i><em style="width:${((result.stats[g].units / units) * 100).toFixed(2)}%"></em></i></div>`).join('')}</section>
<section class="pr-timing" aria-label="单点时机"><div class="pr-timing-head"><span class="early">提前 ${f.time.early}</span><b>${f.time.count ? '平均 ' + signed(f.time.mean) : '没有单点'}</b><span class="late">延后 ${f.time.late}</span></div><div class="pr-bins" aria-hidden="true">${f.time.bins.map((n, i) => `<i class="${i < 20 ? 'early' : 'late'}" style="height:${((n / most) * 100).toFixed(1)}%;--i:${Math.abs(i - 19.5) | 0}"></i>`).join('')}</div></section>
<section class="pr-tiles">${f.tiles.map(([a, b]) => `<div style="${step()}"><small>${a}</small><b>${esc(b)}</b></div>`).join('')}</section>
<footer class="pr-foot"><div class="pr-actions"><button id="playOpenImage" type="button" data-play-action class="primary">保存成绩图</button><button id="playOpenDetails" type="button" data-play-action>判定明细</button><button id="playRetry" type="button" data-play-action>再玩一次</button><button id="playQuit" type="button" data-play-action>返回</button></div><small class="pr-note">${esc(f.judged)} · 本机实验室成绩，非官方成绩</small></footer></div>`;
  }
  function cover(canvas, image) {
    const c = canvas.getContext('2d');
    if (!c || !image?.width) return false;
    const k = Math.max(canvas.width / image.width, canvas.height / image.height);
    c.drawImage(
      image,
      (canvas.width - image.width * k) / 2,
      (canvas.height - image.height * k) / 2,
      image.width * k,
      image.height * k,
    );
    return true;
  }
  /** Fills in the pictures and runs the numbers up; returns a function that ends it at once. */
  function mount(box, image) {
    const back = box.querySelector('.pr-backdrop'),
      art = box.querySelector('.pr-art');
    back.width = 96;
    back.height = 54;
    cover(back, image);
    if (!cover(art, image)) art.hidden = true;
    const numbers = [...box.querySelectorAll('[data-count]')].map((el) => ({
        el,
        end: el.textContent,
        value: +el.dataset.count,
        percent: el.dataset.kind === 'percent',
      })),
      calm = root.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    let raf = 0;
    const settle = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      for (const n of numbers) n.el.textContent = n.end;
    };
    if (calm || !root.matchMedia || !root.requestAnimationFrame) return settle;
    const started = performance.now(),
      run = (now) => {
        const k = Math.min(1, Math.max(0, now - started - 150) / 1100),
          eased = 1 - Math.pow(1 - k, 4);
        if (k >= 1 || !box.isConnected) return settle();
        for (const n of numbers)
          n.el.textContent = n.percent
            ? (n.value * eased).toFixed(2) + '%'
            : Math.round(n.value * eased).toLocaleString();
        raf = requestAnimationFrame(run);
      };
    raf = requestAnimationFrame(run);
    return settle;
  }

  /* ---- The picture ---- */
  function draw(canvas, data, result, image = null, shape = 'portrait') {
    const wide = shape === 'landscape',
      W = wide ? 1920 : 1080,
      H = wide ? 1080 : 1920;
    canvas.width = W;
    canvas.height = H;
    const c = canvas.getContext('2d'),
      f = facts(data, result),
      dim = (a) => `rgba(255,255,255,${a})`,
      round = (x, y, w, h, r) => {
        c.beginPath();
        if (c.roundRect) c.roundRect(x, y, Math.max(0, w), h, r);
        else c.rect(x, y, Math.max(0, w), h);
      },
      card = (x, y, w, h) => {
        round(x, y, w, h, 28);
        c.fillStyle = dim(0.06);
        c.fill();
        c.strokeStyle = dim(0.13);
        c.lineWidth = 2;
        c.stroke();
      },
      text = (value, x, y, font, color, align = 'left', max) => {
        c.font = font + ' system-ui, sans-serif';
        c.fillStyle = color;
        c.textAlign = align;
        if (max) c.fillText(String(value), x, y, max);
        else c.fillText(String(value), x, y);
        c.textAlign = 'left';
      },
      /* Long titles end in … instead of being squeezed. */
      fit = (value, font, max) => {
        c.font = font + ' system-ui, sans-serif';
        const letters = [...String(value)],
          width = (s) => c.measureText(s)?.width || 0;
        if (width(value) <= max) return String(value);
        while (letters.length > 1 && width(letters.join('') + '…') > max) letters.pop();
        return letters.join('') + '…';
      },
      picture = (x, y, w, h) => {
        const k = Math.max(w / image.width, h / image.height);
        c.drawImage(
          image,
          x + (w - image.width * k) / 2,
          y + (h - image.height * k) / 2,
          image.width * k,
          image.height * k,
        );
      };
    // Background: the cover, blurred and darkened, slanted light in the colour of the mode and of the rank.
    c.fillStyle = '#080a14';
    c.fillRect(0, 0, W, H);
    if (image?.width) {
      c.save();
      c.globalAlpha = 0.5;
      c.filter = 'blur(36px)';
      picture(-60, -60, W + 120, H + 120);
      c.restore();
    }
    const g = c.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, f.practice ? 'rgba(12,54,58,0.8)' : 'rgba(44,24,88,0.8)');
    g.addColorStop(1, 'rgba(6,7,16,0.93)');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    c.save();
    c.globalAlpha = 0.09;
    c.fillStyle = f.award.color;
    for (const [at, width] of wide
      ? [
          [0.16, 260],
          [0.36, 60],
        ]
      : [
          [0.3, 300],
          [0.72, 70],
        ]) {
      c.beginPath();
      c.moveTo(W * at + H * 0.25, 0);
      c.lineTo(W * at + H * 0.25 + width, 0);
      c.lineTo(W * at - H * 0.25 + width, H);
      c.lineTo(W * at - H * 0.25, H);
      c.closePath();
      c.fill();
    }
    c.restore();

    const M = 64;
    function song(x, y, w) {
      const S = 190;
      c.save();
      round(x, y, S, S, 24);
      c.clip();
      if (image?.width) picture(x, y, S, S);
      else {
        c.fillStyle = dim(0.08);
        c.fillRect(x, y, S, S);
        text('DC', x + S / 2, y + S / 2 + 20, '800 56px', dim(0.4), 'center');
      }
      c.restore();
      const left = x + S + 32,
        max = w - S - 32;
      text(fit(f.title, '750 52px', max), left, y + 56, '750 52px', '#fff');
      if (f.artist) text(fit(f.artist, '28px', max), left, y + 102, '28px', dim(0.7));
      const chip = `${f.level.name} ${f.chart.level}`;
      c.font = '750 28px system-ui, sans-serif';
      const cw = (c.measureText(chip)?.width || 0) + 40;
      round(left, y + 136, cw, 50, 14);
      c.fillStyle = f.level.color;
      c.fill();
      text(chip, left + cw / 2, y + 171, '750 28px', '#fff', 'center');
      text(fit(f.chart.name || '', '28px', max - cw - 20), left + cw + 20, y + 171, '28px', dim(0.8));
    }
    function hero(x, y, w, h) {
      card(x, y, w, h);
      const r = 128,
        cx = x + 56 + r,
        cy = y + h / 2;
      c.save();
      c.lineCap = 'round';
      c.lineWidth = 16;
      c.strokeStyle = dim(0.1);
      c.beginPath();
      c.arc(cx, cy, r, 0, Math.PI * 2);
      c.stroke();
      c.strokeStyle = f.award.color;
      c.shadowColor = f.award.color;
      c.shadowBlur = f.award.glow ? 44 : 0;
      c.beginPath();
      c.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f.award.completion);
      c.stroke();
      c.shadowBlur = f.award.glow ? 30 : 0;
      text(
        f.award.rank,
        cx,
        cy + 40,
        `850 ${f.award.rank.length > 2 ? 104 : 118}px`,
        f.award.color,
        'center',
      );
      c.restore();
      const left = cx + r + 56,
        max = x + w - 40 - left;
      let line = cy - (f.award.clear ? 44 : 70);
      if (f.award.clear) {
        round(left, cy - 176, 268, 52, 14);
        c.fillStyle = f.award.color;
        c.fill();
        text(f.award.clearName.toUpperCase(), left + 134, cy - 139, '850 30px', '#171020', 'center', 240);
      }
      line += 50;
      text(pct(result.completion), left - 4, line, '850 112px', '#fff', 'left', max);
      text(
        `${result.score.toLocaleString()} / ${result.maxScore.toLocaleString()} 分`,
        left,
        line + 52,
        '600 32px',
        dim(0.78),
        'left',
        max,
      );
      if (f.practice) {
        round(left, line + 86, max, 16, 8);
        c.fillStyle = dim(0.14);
        c.fill();
        round(left + max * f.range.from, line + 82, Math.max(8, max * (f.range.to - f.range.from)), 24, 8);
        c.fillStyle = f.tone;
        c.fill();
        text(`${f.range.text} · 不计入本地纪录`, left, line + 144, '26px', dim(0.7), 'left', max);
      } else if (f.record) {
        text(f.record.head, left, line + 112, '800 34px', f.record.isNew ? f.tone : '#fff');
        c.font = '800 34px system-ui, sans-serif';
        const hw = (c.measureText(f.record.head)?.width || 0) + 20;
        text(f.record.text, left + hw, line + 111, '26px', dim(0.7), 'left', Math.max(80, max - hw));
      }
    }
    function judges(x, y, w, h) {
      const units = GRADES.reduce((n, k) => n + result.stats[k].units, 0) || 1,
        gap = 20,
        cw = (w - gap * 3) / 4;
      GRADES.forEach((k, i) => {
        const left = x + i * (cw + gap);
        card(left, y, cw, h);
        c.fillStyle = COLORS[k];
        round(left + 26, y + 26, 44, 7, 4);
        c.fill();
        text(LABELS[k], left + 26, y + 72, '750 28px', COLORS[k]);
        text(result.stats[k].notes.toLocaleString(), left + 26, y + 136, '800 58px', '#fff', 'left', cw - 50);
        text(`${result.stats[k].units.toLocaleString()} 物量`, left + 26, y + 172, '22px', dim(0.6));
        round(left + 26, y + h - 34, cw - 52, 10, 5);
        c.fillStyle = dim(0.12);
        c.fill();
        round(left + 26, y + h - 34, ((cw - 52) * result.stats[k].units) / units, 10, 5);
        c.fillStyle = COLORS[k];
        c.fill();
      });
    }
    function hits(x, y, w, h) {
      card(x, y, w, h);
      text(`提前 ${f.time.early}`, x + 32, y + 50, '700 26px', '#6fb1ff');
      text(
        f.time.count ? '平均 ' + signed(f.time.mean) : '没有单点',
        x + w / 2,
        y + 50,
        '750 28px',
        '#fff',
        'center',
      );
      text(`延后 ${f.time.late}`, x + w - 32, y + 50, '700 26px', '#e478ea', 'right');
      const most = Math.max(1, ...f.time.bins),
        step = (w - 64) / 40,
        top = y + 76,
        height = h - 126;
      f.time.bins.forEach((n, i) => {
        const bar = Math.max(3, (n / most) * height);
        round(x + 32 + i * step + step * 0.14, top + height - bar, step * 0.72, bar, 4);
        c.fillStyle = i < 20 ? '#4b9dff' : '#d54bdc';
        c.globalAlpha = n ? 1 : 0.25;
        c.fill();
        c.globalAlpha = 1;
      });
      c.fillStyle = dim(0.5);
      c.fillRect(x + w / 2 - 1, top - 6, 2, height + 6);
      for (const [label, k, align] of [
        ['−100 ms', 0, 'left'],
        ['0', 0.5, 'center'],
        ['+100 ms', 1, 'right'],
      ])
        text(label, x + 32 + (w - 64) * k, y + h - 18, '20px', dim(0.55), align);
    }
    function tiles(x, y, w, h) {
      const gap = 20,
        cw = (w - gap * 2) / 3;
      f.tiles.forEach(([a, b], i) => {
        const left = x + i * (cw + gap);
        card(left, y, cw, h);
        text(a, left + 26, y + 46, '24px', dim(0.62), 'left', cw - 52);
        text(b, left + 26, y + h - 30, '800 44px', '#fff', 'left', cw - 52);
      });
    }
    function badge(right, y) {
      const label = `${f.practice ? '局部练习' : '全时长游玩'} · ${f.mode}`;
      c.font = '750 26px system-ui, sans-serif';
      const w = (c.measureText(label)?.width || 0) + 44;
      round(right - w, y, w, 48, 24);
      c.fillStyle = f.tone;
      c.fill();
      text(label, right - w / 2, y + 33, '750 26px', '#0b0c18', 'center');
    }
    c.fillStyle = f.tone;
    c.fillRect(0, 0, W, 10);
    text('DANCECUBE STUDIO · PLAYTEST', M, 76, '700 26px', dim(0.6));
    badge(W - M, 42);
    const inner = W - M * 2;
    if (wide) {
      const left = 860,
        x2 = M + left + 28,
        right = inner - left - 28;
      song(M, 128, left);
      hero(M, 352, left, 420);
      tiles(M, 800, left, 150);
      judges(x2, 128, right, 270);
      hits(x2, 426, right, 524);
    } else {
      song(M, 134, inner);
      hero(M, 366, inner, 440);
      judges(M, 834, inner, 270);
      hits(M, 1132, inner, 450);
      tiles(M, 1610, inner, 150);
    }
    const foot = H - (wide ? 60 : 72);
    text(
      f.judged + (wide ? ' · 本机实验室成绩，非官方成绩' : ''),
      M,
      foot,
      '22px',
      dim(0.55),
      'left',
      wide ? 1360 : inner,
    );
    if (!wide) text('本机实验室成绩，非官方成绩', M, foot + 36, '22px', dim(0.5));
    text(new Date().toLocaleString('zh-CN'), W - M, wide ? foot : foot + 36, '22px', dim(0.55), 'right');
    return canvas;
  }
  root.DCPlayPoster = { html, mount, draw, timing, facts };
})(typeof window === 'undefined' ? globalThis : window);
