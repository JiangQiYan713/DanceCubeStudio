/*
 * 6.17.0 手序分析 window (实验室). The analysis itself runs in js/chart/hands-worker.js: DCHands
 * (our forearm, body and head model, fakes and chart errors) with 大枫树·枫律 V26 by 梅普露 for
 * the two hands. Nothing is written into the chart.
 */
(function (root) {
  'use strict';
  const LIMB = { L: '左手', R: '右手', LE: '左肘', RE: '右肘', B: '身体', H: '头', K: '膝盖' };
  let worker = null,
    asked = 0;
  async function run(chart) {
    if (typeof Worker === 'undefined') throw Error('当前浏览器不支持后台计算');
    // 6.18.7: an optional component: its worker is made from the kept files (DCOptional.worker)
    worker ||= root.DCOptional
      ? await root.DCOptional.worker('hands')
      : new Worker('js/chart/hands-worker.js?v=6.21.4');
    const id = ++asked,
      { bpm, timings, audioBeat, offset, mode } = chart,
      notes = chart.notes.map(({ id, lane, beat, end }) => ({ id, lane, beat, end: end ?? null }));
    return new Promise((resolve, reject) => {
      const done = (e) => {
        if (e.data?.id !== id) return;
        worker.removeEventListener('message', done);
        if (e.data.error) reject(Error(e.data.error));
        else resolve(e.data);
      };
      worker.addEventListener('message', done);
      worker.onerror = (e) => {
        worker?.terminate();
        worker = null;
        reject(Error(e.message || '手序分析未能运行'));
      };
      worker.postMessage({ id, chart: { bpm, timings, audioBeat, offset, mode, notes } });
    });
  }
  const scheme = (h) =>
    (root.DCHandsStage?.SCHEMES[h.colors] || root.DCHandsStage?.SCHEMES['blue-gold'])?.names || [
      '蓝色',
      '金色',
    ];
  const beatText = (b) => (Math.round(b * 1000) / 1000).toString();
  function view(h, data) {
    const { report, v26, took } = data,
      s = report.stats,
      e = h.esc,
      pct = (a, b) => (b ? ((100 * a) / b).toFixed(1) + '%' : '—'),
      list = report.notes.filter(
        (n) => n.conflict || n.hard || n.limb.length > 1 || n.limb === 'B' || n.limb === 'H',
      ),
      rows = list
        .slice(0, 300)
        .map(
          (n) =>
            `<tr class="${n.conflict ? 'hands-bad' : n.hard ? 'hands-hard' : ''}"><td><button type="button" class="link-button" data-hand-jump="${e(n.id ?? '')}">${beatText(n.beat)}</button></td><td>${n.lane + 1}</td><td>${LIMB[n.limb] || n.limb}</td><td>${e(n.reason)}</td></tr>`,
        )
        .join(''),
      cells = [
        ['参与分析', s.total + ' 个音符'],
        ['跳过', `${s.skipped} 个（假键 ${s.fake}）`],
        ['左手 / 右手', `${s.L} / ${s.R}`],
        ['左肘 / 右肘', `${s.LE} / ${s.RE}`],
        ['头 / 膝盖 / 肚子', `${s.H} / ${s.K ?? 0} / ${s.B}`],
        ['最多同时按下', s.maxTogether + ' 键'],
        ['难点组', `${s.hardGroups}（每百音符 ${s.hardPer100.toFixed(1)} 个难点）`],
        ['无法按到', s.conflictGroups + ' 组'],
        ['模拟体力', '计算中…', 'handsEffort'],
      ]
        .map(([a, b, id]) => `<div${id ? ` id="${id}"` : ''}><small>${a}</small><b>${e(b)}</b></div>`)
        .join(''),
      compare = v26?.error
        ? `<p class="field-hint">枫律 V26 单独分析未能运行：${e(v26.error)}</p>`
        : v26
          ? `<p class="field-hint">对照：大枫树·枫律 V26 原版只用双手，难点组 ${v26.hardGroups}、无法按到 ${v26.conflictGroups} 组；本窗口把超出双手的部分交给肘、身体和头之后，无法按到 ${s.conflictGroups} 组。</p>`
          : '';
    return `<div class="modal-content hands-modal"><div class="hands-layout"><div class="hands-stage"><canvas id="handsCanvas" aria-label="3D 演出：机械臂按手序演示"></canvas><div class="hands-controls"><button type="button" id="handsPlay" class="primary">▶ 播放</button><input id="handsSeek" type="range" min="0" max="1000" value="0" aria-label="进度"><output id="handsClock">0:00</output><select id="handsSpeed" aria-label="速度"><option value="1">1×</option><option value="0.75">0.75×</option><option value="0.5">0.5×</option><option value="0.25">0.25×</option></select><button type="button" id="handsFull" aria-pressed="false" disabled>⛶ 全屏</button><button type="button" id="handsExport" disabled>🎬 导出视频</button></div><p class="field-hint">左手${scheme(h)[0]}、右手${scheme(h)[1]}（可在设置 → 3D 演出里换配色或关闭光标描边）；虚线圈是肘、头、膝盖或肚子要按的音符。左右拖动画面转视角，双指捏合或滚轮缩放，双击复原。左上是累计体力，右上是模拟功率曲线（前 8 秒到后 2 秒）。${h.hasAudio ? '播放时按设置 → 声音 → 节拍音发出正解音（关闭节拍音则不发声）。' : '没有找到这首歌的音乐，只演示动作。'}</p></div><div class="hands-side"><p class="notice">实验室功能，结果只作参考，不写入谱面。双手的手序来自<b>大枫树·枫律 V26</b>（原算法设计 · 梅普露），肘、头、膝盖、肚子、保护套、假键和谱面错误由 DanceCube Studio 补充。<button type="button" class="link-button" id="handsThanks">致谢与改动说明</button></p><div class="hands-stats">${cells}</div>${compare}${
      report.problems.length
        ? `<p class="notice">谱面本身的问题 ${report.problems.length} 处：${report.problems
            .slice(0, 8)
            .map((p) => `第 ${beatText(p.beat)} 拍 ${p.lane + 1} 键 ${e(p.why)}`)
            .join('；')}</p>`
        : ''
    }<h4>需要注意的音符 <small>${list.length} 个${list.length > 300 ? '，只列出前 300 个' : ''}，占 ${pct(list.length, s.total)}</small></h4>${
      rows
        ? `<div class="table-scroll"><table class="hands-table"><thead><tr><th>拍</th><th>键</th><th>由</th><th>说明</th></tr></thead><tbody>${rows}</tbody></table></div>`
        : '<p class="field-hint">没有难点，双手都能从容按到。</p>'
    }<p class="field-hint">键号与机台相同：1 左上、2 左、3 左下、4 右上、5 右、6 右下。肘可以按自己一侧的一个键或相邻两个键（例如手按 1、肘压 2），反应慢，只在双手不够时使用；五押、六押时身体按 3 或 6、头部按 1 或 4。分析用时 ${took} ms · ${e(report.engine)}</p></div></div><div class="modal-actions"><button data-close>关闭</button></div></div>`;
  }
  /* The 3D 演出 above the figures (js/chart/hands-stage.js); stopped when the window closes. */
  /* The song decoded once into a buffer (played like the editor does, see hands-stage.js). */
  async function decode(url) {
    try {
      const Ctx = root.AudioContext || root.webkitAudioContext;
      if (!Ctx) return null;
      root.__handsAudio ||= new Ctx();
      const data = await (await fetch(url)).arrayBuffer();
      return { ctx: root.__handsAudio, buffer: await root.__handsAudio.decodeAudioData(data) };
    } catch {
      return null;
    }
  }
  /*
   * 6.21.4 全屏: the stage with its controls fills the screen; the controls hide while it plays and nobody
   * touches it. Where a page may not go full screen (iPhone), the stage fills the page instead.
   */
  function fullscreen(box, view) {
    const button = document.getElementById('handsFull'),
      dialog = box.closest('dialog');
    let idle = 0;
    const native = () => document.fullscreenElement === box,
      on = () => native() || box.classList.contains('is-full');
    function wake() {
      box.classList.remove('is-idle');
      clearTimeout(idle);
      if (on())
        idle = setTimeout(() => {
          if (on() && view.playing) box.classList.add('is-idle');
          else if (on()) wake();
        }, 2500);
    }
    function show() {
      if (!native()) box.classList.remove('is-full');
      else box.classList.add('is-full');
      paint();
    }
    function paint() {
      button.setAttribute('aria-pressed', String(on()));
      button.textContent = on() ? '✕ 退出全屏' : '⛶ 全屏';
      wake();
      if (!view.playing) view.draw();
    }
    async function enter() {
      try {
        if (!box.requestFullscreen) throw Error('unsupported');
        await box.requestFullscreen();
      } catch {
        box.classList.add('is-full');
        paint();
      }
    }
    async function leave() {
      if (native()) await document.exitFullscreen().catch(() => {});
      box.classList.remove('is-full');
      paint();
    }
    // Esc first leaves the full page, then closes the window
    const cancel = (e) => {
      if (!on()) return;
      e.preventDefault();
      leave();
    };
    const resized = root.ResizeObserver && new root.ResizeObserver(() => !view.playing && view.draw());
    resized?.observe(document.getElementById('handsCanvas'));
    document.addEventListener('fullscreenchange', show);
    dialog?.addEventListener('cancel', cancel);
    for (const type of ['pointermove', 'pointerdown', 'keydown']) box.addEventListener(type, wake);
    return {
      toggle: () => (on() ? leave() : enter()),
      leave: async () => {
        if (on()) await leave();
      },
      dispose() {
        clearTimeout(idle);
        resized?.disconnect();
        document.removeEventListener('fullscreenchange', show);
        dialog?.removeEventListener('cancel', cancel);
        if (native()) document.exitFullscreen().catch(() => {});
      },
    };
  }
  function stage(h, report, sound, chart = null) {
    const canvas = document.getElementById('handsCanvas');
    if (!canvas || !root.DCHandsStage) return;
    // 6.18.21: signed, as on the editor's timeline (−00:01 before the music starts)
    const clock = (t) => {
      const s = Math.abs(t);
      return (
        (t < 0 ? '−' : '') +
        String(Math.floor(s / 60)).padStart(2, '0') +
        ':' +
        String(Math.floor(s % 60)).padStart(2, '0')
      );
    };
    const seekBar = document.getElementById('handsSeek'),
      playBtn = document.getElementById('handsPlay');
    let view = null,
      dragging = false; // the progress bar is not moved under the finger
    // 6.18.19: two beats before the first note (the first tempo), as the editor keeps two beats unwritable
    const bpm = Number(chart?.bpm) || 0;
    view = root.DCHandsStage.create(canvas, {
      report,
      sound,
      lead: bpm > 0 ? 120 / bpm : 1.5,
      volume: h.volume?.() ?? 100,
      colors: h.colors,
      outline: h.outline !== false,
      answer: h.answer?.() || null,
      metronome: h.metronome?.() || null,
      panel: (() => {
        try {
          return h.panel?.() || null;
        } catch {
          return null; // no skin yet: the stage draws plain lanes
        }
      })(),
      onTime: (t) => {
        // (The window may already show something else: its controls are gone then.)
        const shown = document.getElementById('handsClock');
        if (!view || !shown) return;
        // (the bar runs from where playing begins — below 0 when the notes start before the music — to the end)
        if (!dragging)
          seekBar.value = String(Math.round(((t - view.begin) / (view.duration - view.begin)) * 1000));
        shown.textContent = clock(t);
        if (!playBtn.disabled) playBtn.textContent = view.playing ? '❚❚ 暂停' : '▶ 播放';
      },
    });
    view.draw();
    root.__handsDuration = view.duration; // for checks
    root.__handsSeek = (t) => view.seek(t);
    root.__handsPose = (t) => view.pose(t);
    // 6.18.19 准备: playing waits until the stage has worked everything out, with a progress bar over the
    // picture (simulated effort, power curve, 正解音); before, this ran during the first seconds of playing.
    const prep = document.createElement('div');
    prep.className = 'hands-prep';
    prep.setAttribute('role', 'status');
    prep.innerHTML =
      '<b>正在准备 3D 演出</b><progress id="handsPrepBar" max="1" value="0"></progress><small id="handsPrepText">规划动作…</small>';
    canvas.parentElement.insertBefore(prep, canvas.nextSibling);
    prep.style.top = canvas.offsetTop + 'px';
    prep.style.height = (canvas.offsetHeight || 200) + 'px';
    playBtn.disabled = true;
    playBtn.textContent = '准备中…';
    const ready = view.prepare
      ? view.prepare((k, what) => {
          const bar = document.getElementById('handsPrepBar');
          if (!bar) return;
          bar.value = k;
          document.getElementById('handsPrepText').textContent = `${what}… ${Math.round(k * 100)}%`;
        })
      : Promise.resolve(null);
    ready
      .catch(() => null)
      .then(() => {
        prep.remove();
        if (!document.getElementById('handsPlay')) return;
        for (const id of ['handsPlay', 'handsFull', 'handsExport'])
          document.getElementById(id).disabled = false;
        playBtn.textContent = view.playing ? '❚❚ 暂停' : '▶ 播放';
      });
    // Simulated effort, worked out from the 3D poses (see DCHandsStage `effort`).
    view.effort?.().then((x) => {
      const cell = document.getElementById('handsEffort');
      if (!x || !cell) return;
      const part = (k) => Math.round((100 * x.by[k]) / (x.total || 1)) + '%';
      cell.title = `模型按人体比例分配模拟质量（共 60 mokg），按演出动作逐帧计算动能与势能的增加量，即肌肉要做的功（moJ，模拟焦耳）。站着不动、弯腰保持不计。最累的 5 秒从 ${clock(x.peakAt)} 开始。`;
      cell.querySelector('b').textContent =
        `平均 ${Math.round(x.power)} moW · 最累 5 秒 ${Math.round(x.peak5)} moW（${clock(x.peakAt)}）· 手臂 ${part('arms')} / 躯干 ${part('torso')} / 腿 ${part('legs')}`;
      root.__handsEffort = x;
    });
    playBtn.onclick = () => (view.playing ? view.pause() : !playBtn.disabled && view.play());
    seekBar.oninput = () => view.seek(view.begin + (+seekBar.value / 1000) * (view.duration - view.begin));
    seekBar.onpointerdown = () => (dragging = true);
    seekBar.onpointerup = seekBar.onpointercancel = seekBar.onchange = () => (dragging = false);
    document.getElementById('handsSpeed').onchange = (e) => view.setSpeed(+e.target.value);
    const dialog = canvas.closest('dialog'),
      full = fullscreen(canvas.parentElement, view);
    // 6.21.4 演出视频 (js/chart/hands-video.js)
    let exporting = null;
    document.getElementById('handsFull').onclick = full.toggle;
    document.getElementById('handsExport').onclick = async () => {
      if (exporting) return exporting.close();
      await full.leave();
      if (!canvas.isConnected) return;
      exporting = root.DCHandsVideo.panel(canvas.parentElement, view, h, () => (exporting = null));
      document.querySelector('.hands-export')?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    };
    const stop = () => {
      exporting?.close();
      full.dispose();
      view.destroy();
      dialog?.removeEventListener('close', stop);
    };
    dialog?.addEventListener('close', stop);
    // A jump to the editor also closes the window.
    root.DCHandsView.stop = stop;
  }
  async function open(h) {
    const chart = h.chart();
    h.open(
      h.header('玩法分析 · 实验室') +
        '<div class="modal-content"><progress></progress><p class="field-hint">正在分析手序…</p></div>',
    );
    try {
      const data = await run(chart);
      if (h.chart() !== chart) return;
      const audio = (await h.audio?.().catch(() => null)) || null,
        sound = audio ? await decode(audio) : null;
      if (audio) URL.revokeObjectURL(audio);
      if (h.chart() !== chart) return;
      h.hasAudio = !!sound;
      h.open(h.header('玩法分析 · 实验室') + view(h, data), true);
      stage(h, data.report, sound, chart);
      document.getElementById('handsThanks').onclick = h.thanks;
      for (const b of document.querySelectorAll('[data-hand-jump]'))
        b.onclick = () => b.dataset.handJump && h.jump(b.dataset.handJump);
    } catch (err) {
      h.open(
        h.header('玩法分析 · 实验室') +
          `<div class="modal-content"><p class="notice">${h.esc(err.message)}</p><div class="modal-actions"><button data-close>关闭</button></div></div>`,
      );
    }
  }
  root.DCHandsView = { open, run };
})(typeof window === 'undefined' ? globalThis : window);
