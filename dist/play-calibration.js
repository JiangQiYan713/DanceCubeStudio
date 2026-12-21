/* Four audio-clock beats. Tap residual includes perception/device latency; not a hardware latency probe. */
(function (root) {
  'use strict';
  const C = root.DCCore,
    $ = (id) => document.getElementById(id),
    median = (values) => {
      const a = values.slice().sort((x, y) => x - y),
        i = a.length >> 1;
      return a.length % 2 ? a[i] : (a[i - 1] + a[i]) / 2;
    };
  function deliveryLag(stamp, now, origin = 0) {
    let time = Number(stamp);
    if (time > 1e12) time -= origin;
    const lag = now - time;
    return Number.isFinite(lag) && lag >= 0 && lag <= 2000 ? lag : null;
  }
  function estimate(samples, offset = 0) {
    if (samples.length !== 4) throw Error('需要四拍有效输入，请重测');
    const residual = median(samples.map((s) => s.residual)),
      spread = Math.max(...samples.map((s) => s.residual)) - Math.min(...samples.map((s) => s.residual)),
      lags = samples.map((s) => s.delivery).filter(Number.isFinite);
    return {
      offset: Math.round(C.clamp(offset - residual, -500, 500)),
      residual,
      spread,
      delivery: lags.length ? median(lags) : null,
      stable: spread <= 80,
    };
  }
  class Trial {
    constructor(first, offset = 0) {
      this.first = first;
      this.offset = offset;
      this.targets = Array.from({ length: 4 }, (_, i) => first + i * 0.5);
      this.samples = Array(4).fill(null);
    }
    tap(time, delivery = null) {
      const corrected = time + this.offset / 1000,
        index = Math.round((corrected - this.first) / 0.5);
      if (index < 0 || index > 3 || this.samples[index] || Math.abs(corrected - this.targets[index]) > 0.24)
        return null;
      const sample = {
        index,
        time,
        rawResidual: (time - this.targets[index]) * 1000,
        residual: (corrected - this.targets[index]) * 1000,
        delivery,
      };
      this.samples[index] = sample;
      return sample;
    }
    result() {
      return estimate(this.samples.filter(Boolean), this.offset);
    }
  }
  function ringState(ring, now) {
    const age = now - ring.at;
    return { visible: age >= 0 && age < 0.5, alpha: age >= 0 && age < 0.5 ? 1 - age / 0.5 : 0 };
  }
  function drawGhosts(c, rings, now, width, height) {
    let count = 0;
    for (const ring of rings) {
      const state = ringState(ring, now);
      if (!state.visible) continue;
      c.save();
      c.globalAlpha = state.alpha;
      c.strokeStyle = ring.color;
      c.lineWidth = 3;
      c.beginPath();
      c.arc(ring.x * width, ring.y * height, ring.radius, 0, Math.PI * 2);
      c.stroke();
      c.restore();
      count++;
    }
    return count;
  }
  function open(h, { config, skin, host, onApply, onClose }) {
    const view = document.createElement('section');
    view.id = 'playCalibration';
    view.className = 'play-calibration';
    view.setAttribute('role', 'dialog');
    view.setAttribute('aria-modal', 'true');
    view.setAttribute('aria-label', '试玩音画与输入校准');
    view.innerHTML = `<div class="play-cal-card"><div class="modal-heading"><h3>音画与输入校准 <span class="tiny-tag">120 BPM · 四拍</span></h3><button id="playCalClose" type="button" aria-label="关闭校准">×</button></div><p>先试听四拍并调整音画，再跟随画面或节拍音点击按钮 / 按空格，采集四次输入。有效点击会即时消除音符，显示相对完美中心的早晚时差，并保留 0.5 秒、3px 的淡出轮廓。</p><div class="play-cal-stage"><canvas id="playCalCanvas" aria-label="120 BPM 四音符校准预览"></canvas><button id="playCalPad" type="button" aria-label="校准交互键">点击<br><small>空格 / 轨道1热键</small></button></div><div class="two-fields"><label class="field">音画偏移 · ms<input id="playCalVisual" type="number" min="-500" max="500" step="1" value="${config.visualOffset || 0}"></label><label class="field">输入补偿 · ms<input id="playCalInput" type="number" min="-500" max="500" step="1" value="${config.offset || 0}"></label></div><p class="field-hint">音画：正值让画面晚到，负值让画面提前。输入：正值将判定时间后移，负值前移；如总是晚按，可使用负补偿。两项均支持 −500～500ms。</p><div class="button-row"><button id="playCalAV" type="button">① 四拍音画试听</button><button id="playCalMeasure" type="button">② 四拍自动输入测量</button><button id="playCalStop" type="button" disabled>停止</button></div><p id="playCalStatus" role="status">使用网页当前节拍音与音效校准设置；每拍间隔 500ms。</p><p id="playCalFeedback" class="play-cal-feedback" role="status">等待点击 · 负值为早，正值为晚（含当前输入补偿）</p><ol id="playCalSamples" class="play-cal-samples">${[1, 2, 3, 4].map((i) => `<li data-cal-sample="${i - 1}">${i} · 待采集</li>`).join('')}</ol><p id="playCalResult"></p><button id="playCalUse" type="button" disabled>采用自动建议</button><p class="field-hint">自动建议包含个人跟拍、音画与设备的综合误差。事件送达时间仅指浏览器事件时间戳至处理函数的间隔，无法单独测出手指接触到硬件上报的完整延迟。波动较大时建议重复测量；超过 ±240ms 可先手动补偿再测。</p><div class="modal-actions"><button id="playCalApply" type="button" class="primary">应用校准并返回</button></div></div>`;
    host.append(view);
    const context = h.audio(),
      gain = context.createGain();
    gain.connect(context.destination);
    gain.gain.value = (config.volume ?? 65) / 100;
    const ab = new AbortController(),
      voices = new Map(),
      p = root.DCPreview,
      canvas = $('playCalCanvas');
    let closed = false,
      running = false,
      measure = false,
      trial = null,
      suggestion = null,
      raf = 0,
      timer = null,
      visual = Number(config.visualOffset) || 0,
      lastTime = 0,
      previewWidth = 500,
      previewHeight = 210,
      ghosts = [];
    const controls = () => [$('playCalAV'), $('playCalMeasure')],
      status = (text) => {
        if (!closed) $('playCalStatus').textContent = text;
      };
    function stop(message) {
      lastTime = context.currentTime;
      running = false;
      cancelAnimationFrame(raf);
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
      for (const [node, voiceGain] of voices) {
        try {
          node.stop();
        } catch {}
        node.disconnect();
        voiceGain.disconnect();
      }
      voices.clear();
      controls().forEach((e) => (e.disabled = false));
      $('playCalInput').disabled = false;
      $('playCalStop').disabled = true;
      if (message) status(message);
      draw();
    }
    function close(apply = false) {
      if (closed) return;
      if (apply) {
        const offset = Number($('playCalInput').value),
          av = Number($('playCalVisual').value);
        if (
          !$('playCalInput').value ||
          !$('playCalVisual').value ||
          ![offset, av].every((v) => Number.isFinite(v) && Number.isInteger(v) && Math.abs(v) <= 500)
        ) {
          status('请输入 −500～500ms 的整数');
          return;
        }
        onApply({ offset, visualOffset: av });
      }
      stop();
      closed = true;
      cancelAnimationFrame(raf);
      ghosts = [];
      ab.abort();
      gain.disconnect();
      view.remove();
      onClose?.();
    }
    function resize() {
      if (closed) return;
      previewWidth = canvas.getBoundingClientRect().width || 500;
      canvas.width = Math.round(previewWidth * Math.min(root.devicePixelRatio || 1, 2));
      canvas.height = 210 * Math.min(root.devicePixelRatio || 1, 2);
      previewHeight = 210;
      draw();
    }
    function draw() {
      if (closed) return;
      cancelAnimationFrame(raf);
      const c = canvas.getContext('2d'),
        dpr = Math.min(root.devicePixelRatio || 1, 2);
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, previewWidth, previewHeight);
      const css = getComputedStyle(view),
        accent = css.getPropertyValue('--accent').trim() || '#c0a0ff',
        cy = previewHeight / 2,
        end = previewWidth * 0.8,
        start = previewWidth * 0.12;
      c.strokeStyle = accent;
      c.lineWidth = 2;
      c.globalAlpha = 0.35;
      c.beginPath();
      c.moveTo(start, cy);
      c.lineTo(end, cy);
      c.stroke();
      c.globalAlpha = 1;
      c.beginPath();
      c.moveTo(end, cy - 46);
      c.lineTo(end, cy + 46);
      c.stroke();
      if (trial) {
        const now = running ? context.currentTime : lastTime,
          vt = now - visual / 1000,
          growth = p.layout(500, 500, skin, {}).growth,
          flight = p.flight(config.speed || 5);
        for (let i = 0; i < 4; i++) {
          const target = trial.targets[i];
          if (trial.samples[i] || vt > target + 0.24) continue;
          const motion = p.appearance(1 - (target - vt) / flight, [start, cy], [end, cy], growth);
          if (!motion.visible || motion.size <= 0) continue;
          const cfg = skin.config('note-5');
          if (
            !skin.draw(c, cfg.tex || 'guangbiaoa.png', motion.x, motion.y, 42 * motion.size, 42 * motion.size)
          ) {
            c.fillStyle = accent;
            c.beginPath();
            c.arc(motion.x, motion.y, 16 * motion.size, 0, Math.PI * 2);
            c.fill();
          }
        }
        const toFirst = trial.first - now;
        if (toFirst > 0) {
          c.fillStyle = accent;
          c.font = '600 18px system-ui';
          c.textAlign = 'left';
          c.fillText(Math.ceil(toFirst) + '', 16, 28);
        }
      }
      const wall = performance.now() / 1000;
      ghosts = ghosts.filter((r) => ringState(r, wall).visible);
      view.dataset.afterimages = String(drawGhosts(c, ghosts, wall, previewWidth, previewHeight));
      if (running || ghosts.length) raf = requestAnimationFrame(draw);
    }

    function finish() {
      if (!running) return;
      lastTime = context.currentTime;
      stop();
      if (!measure) {
        status('四拍试听结束；可调整音画偏移后重听，再测输入。');
        return;
      }
      try {
        suggestion = trial.result();
        $('playCalUse').disabled = false;
        const lag = suggestion.delivery === null ? '无法读取' : suggestion.delivery.toFixed(1) + 'ms';
        $('playCalResult').textContent =
          `建议输入补偿 ${suggestion.offset >= 0 ? '+' : ''}${suggestion.offset}ms；当前补偿后的中位误差 ${suggestion.residual.toFixed(1)}ms，四拍波动 ${suggestion.spread.toFixed(1)}ms；事件送达中位间隔 ${lag}。`;
        status(
          suggestion.stable
            ? '四拍采集完成，请试听建议后应用。'
            : '四拍波动超过 80ms，建议再测；结果尚未自动应用。',
        );
      } catch (e) {
        status(e.message);
      }
    }
    async function start(capture) {
      stop();
      suggestion = null;
      $('playCalUse').disabled = true;
      $('playCalResult').textContent = '';
      trial = null;
      ghosts = [];
      view.dataset.afterimages = '0';
      $('playCalFeedback').textContent = '等待点击 · 负值为早，正值为晚（含当前输入补偿）';
      delete $('playCalFeedback').dataset.errorMs;
      delete $('playCalFeedback').dataset.grade;
      measure = capture;
      controls().forEach((e) => (e.disabled = true));
      status('正在准备当前节拍音…');
      try {
        const resumed = context.resume();
        const soundPromise = h.calibrationSound ? h.calibrationSound() : Promise.resolve(null);
        await resumed;
        const sound = await soundPromise;
        if (closed) return;
        if (!sound?.buffer) throw Error('节拍音尚未准备好');
        if (!(config.volume > 0)) throw Error('试玩音量为 0，请先调高试玩音量');
        if (!(sound.prefs.volume > 0)) throw Error('当前节拍音量为 0，请先在网页设置中调高');
        const offset = Number($('playCalInput').value);
        visual = Number($('playCalVisual').value);
        if (![offset, visual].every((n) => Number.isInteger(n) && Math.abs(n) <= 500))
          throw Error('校准值须为 −500～500ms 的整数');
        const delay = root.DCBeatSound.delay(sound.prefs) / 1000,
          lead = Math.max(1, delay + 0.2);
        trial = new Trial(context.currentTime + lead, offset);
        view.querySelectorAll('[data-cal-sample]').forEach((e, i) => {
          e.textContent = i + 1 + ' · 待采集';
          delete e.dataset.filled;
        });
        for (const target of trial.targets) {
          const node = context.createBufferSource();
          node.buffer = sound.buffer;
          const voiceGain = context.createGain();
          voiceGain.gain.value = sound.prefs.volume / 100;
          node.connect(voiceGain);
          voiceGain.connect(gain);
          node.onended = () => {
            voices.delete(node);
            node.disconnect();
            voiceGain.disconnect();
          };
          voices.set(node, voiceGain);
          node.start(Math.max(context.currentTime, target - delay));
        }
        running = true;
        $('playCalInput').disabled = capture;
        lastTime = context.currentTime;
        $('playCalStop').disabled = false;
        status(
          capture
            ? '跟随四拍按空格 / 轨道1热键或点按钮；长按不会重复采样。'
            : '正在四拍音画试听；调整音画数值后可重听。',
        );
        timer = setInterval(() => {
          if (
            context.currentTime >=
            trial.targets[3] + 0.3 + Math.max(0, -trial.offset / 1000, visual / 1000)
          )
            finish();
        }, 25);
        draw();
      } catch (e) {
        if (!closed) stop('无法开始：' + e.message);
      }
    }
    function tap(event) {
      if (!running || !trial) return;
      const accepted = context.currentTime,
        lag = deliveryLag(event.timeStamp, performance.now(), performance.timeOrigin),
        sample = trial.tap(accepted, lag);
      if (!sample) {
        status('本拍已采集或输入超出 ±240ms 采集窗，请跟随下一拍或重测。');
        return;
      }
      const width = previewWidth,
        height = previewHeight,
        cy = height / 2,
        end = width * 0.8,
        start = width * 0.12,
        growth = p.layout(500, 500, skin, {}).growth,
        vt = accepted - visual / 1000,
        motion = p.appearance(
          1 - (trial.targets[sample.index] - vt) / p.flight(config.speed || 5),
          [start, cy],
          [end, cy],
          growth,
        ),
        accent = getComputedStyle(view).getPropertyValue('--accent').trim() || '#c0a0ff';
      ghosts.push({
        x: (motion.visible ? motion.x : end) / width,
        y: cy / height,
        radius: 21 * (motion.visible ? Math.max(0.05, motion.size) : 1),
        color: accent,
        at: performance.now() / 1000,
      });
      const error = sample.residual,
        grade = root.DCPlayCore.tapGrade(
          error / 1000,
          root.DCPlayCore.windows(config.mode, config.custom),
        ).grade,
        feedback = $('playCalFeedback'),
        direction =
          Math.abs(error) < 0.05 ? '正中' : (error < 0 ? '早 ' : '晚 ') + Math.abs(error).toFixed(1) + 'ms';
      feedback.textContent = `${{ perfect: 'Perfect', great: 'Great', good: 'Good', miss: 'Miss' }[grade]} · 相对完美中心${direction}（${error >= 0 ? '+' : ''}${error.toFixed(1)}ms，含输入补偿；原始 ${sample.rawResidual >= 0 ? '+' : ''}${sample.rawResidual.toFixed(1)}ms）`;
      feedback.dataset.errorMs = error.toFixed(3);
      feedback.dataset.grade = grade;
      const e = view.querySelector(`[data-cal-sample="${sample.index}"]`);
      e.textContent = `${sample.index + 1} · ${error >= 0 ? '+' : ''}${error.toFixed(1)}ms`;
      e.dataset.filled = 'true';
      status(`已采集 ${trial.samples.filter(Boolean).length} / 4 拍`);
      draw();
      if (trial.samples.every(Boolean)) status('已采集 4 / 4 拍，等待四拍播放结束…');
    }

    $('playCalAV').onclick = () => start(false);
    $('playCalMeasure').onclick = () => start(true);
    $('playCalStop').onclick = () => stop('已停止，可重新开始四拍测量。');
    $('playCalClose').onclick = () => close();
    $('playCalApply').onclick = () => close(true);
    $('playCalUse').onclick = () => {
      if (suggestion) $('playCalInput').value = suggestion.offset;
    };
    $('playCalVisual').oninput = () => {
      const n = Number($('playCalVisual').value);
      if (Number.isFinite(n) && Math.abs(n) <= 500) visual = n;
      if (!running) draw();
    };
    $('playCalPad').onpointerdown = (e) => {
      if (e.button > 0) return;
      e.preventDefault();
      tap(e);
    };
    $('playCalPad').onclick = (e) => {
      if (e.detail === 0) tap(e);
    };
    root.addEventListener(
      'keydown',
      (e) => {
        if (e.code === 'Escape') {
          e.preventDefault();
          e.stopImmediatePropagation();
          close();
          return;
        }
        if (e.target.matches?.('input')) return;
        if (
          e.code === 'Space' ||
          root.DCPlayLab?.keyToken(e.code) === root.DCPlayLab?.keyToken(config.pads[0].key)
        ) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (!e.repeat) tap(e);
        }
      },
      { capture: true, signal: ab.signal },
    );
    root.addEventListener('resize', resize, { signal: ab.signal });
    root.addEventListener(
      'blur',
      () => {
        if (running) stop('窗口失焦，校准已停止，请重新测量。');
      },
      { signal: ab.signal },
    );
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden && running) stop('页面已隐藏，校准已停止。');
      },
      { signal: ab.signal },
    );
    $('playCalClose').focus();
    resize();
    return () => close();
  }
  root.DCPlayCalibration = { Trial, estimate, deliveryLag, ringState, drawGhosts, open };
})(typeof window === 'undefined' ? globalThis : window);
