/* All video / audio bytes stay in this browser. Video is transient, never persisted. */
'use strict';
(function (root) {
  const R = root.DCRecCore,
    C = root.DCCore,
    $ = (id) => document.getElementById(id),
    delay = (ms) => new Promise((r) => setTimeout(r, ms));
  class LocalVideo {
    constructor(file) {
      this.url = URL.createObjectURL(file);
      this.el = document.createElement('video');
      Object.assign(this.el, { muted: true, playsInline: true, preload: 'auto' });
      this.el.setAttribute('playsinline', '');
      this.el.setAttribute('aria-hidden', 'true');
      this.el.tabIndex = -1;
      Object.assign(this.el.style, {
        position: 'fixed',
        left: '0',
        bottom: '0',
        width: '2px',
        height: '2px',
        opacity: '.001',
        pointerEvents: 'none',
      });
      document.body.append(this.el);
      this.canvas = document.createElement('canvas');
      this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
      this.closed = false;
    }
    async open() {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => finish(Error('视频元数据读取超时')), 15000),
          finish = (error) => {
            clearTimeout(timer);
            this.el.onloadeddata = this.el.onerror = null;
            error ? reject(error) : resolve();
          };
        this.el.onloadeddata = () => finish();
        this.el.onerror = () => finish(Error('浏览器无法解码该视频，请转换为 H.264 MP4 或 VP8/VP9 WebM'));
        this.el.src = this.url;
        this.el.load();
      });
      if (!Number.isFinite(this.el.duration) || this.el.duration <= 0 || this.el.duration > 1200)
        throw Error('视频需为有效本地文件，时长不超过 20 分钟');
      const scale = Math.min(1, 480 / Math.max(this.el.videoWidth, this.el.videoHeight));
      this.canvas.width = Math.max(1, Math.round(this.el.videoWidth * scale));
      this.canvas.height = Math.max(1, Math.round(this.el.videoHeight * scale));
      if (Math.min(this.canvas.width, this.canvas.height) < 120) throw Error('视频分辨率过低');
      return this;
    }
    async frameRate(file, signal) {
      let meta = null;
      try {
        meta = await root.DCRecVideoMeta.read(file, signal);
      } catch (e) {
        if (e.name === 'AbortError') throw e;
      }
      if (meta) return meta;
      if (!this.el.requestVideoFrameCallback) return null;
      const rows = [];
      return new Promise((resolve) => {
        let cb = null,
          finished = false;
        const finish = () => {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            this.el.pause();
            if (cb !== null) this.el.cancelVideoFrameCallback(cb);
            signal?.removeEventListener('abort', finish);
            resolve(root.DCRecVideoMeta.fromPresentation(rows));
          },
          sample = (now, m) => {
            rows.push({ time: m.mediaTime, frames: m.presentedFrames });
            if (rows.length >= 35) finish();
            else cb = this.el.requestVideoFrameCallback(sample);
          },
          timer = setTimeout(finish, 2200);
        signal?.addEventListener('abort', finish, { once: true });
        cb = this.el.requestVideoFrameCallback(sample);
        this.el.play().catch(finish);
      });
    }
    async frame(time, signal) {
      if (this.closed || signal?.aborted) throw new DOMException('已取消', 'AbortError');
      this.el.pause();
      time = Math.max(0, Math.min(this.el.duration - 0.002, time));
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          await new Promise((resolve, reject) => {
            let poll = null,
              done = false;
            const finish = (error) => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                clearTimeout(poll);
                this.el.removeEventListener('seeked', inspect);
                this.el.removeEventListener('error', failed);
                signal?.removeEventListener('abort', abort);
                error ? reject(error) : resolve();
              },
              abort = () => finish(new DOMException('已取消', 'AbortError')),
              failed = () =>
                finish(
                  Error(
                    '本地视频解码器报错（' +
                      (this.el.error?.code || '未知') +
                      '），位置 ' +
                      time.toFixed(3) +
                      ' 秒',
                  ),
                ),
              inspect = () => {
                if (done) return;
                if (this.closed || signal?.aborted) {
                  abort();
                  return;
                }
                if (this.el.error) {
                  failed();
                  return;
                }
                if (
                  this.el.readyState >= 2 &&
                  !this.el.seeking &&
                  Math.abs(this.el.currentTime - time) < 0.02
                ) {
                  finish();
                  return;
                }
                clearTimeout(poll);
                poll = setTimeout(inspect, 40);
              },
              timer = setTimeout(() => {
                inspect();
                if (done) return;
                const e = Error(
                  '本地取帧超时：' +
                    time.toFixed(3) +
                    ' 秒，readyState=' +
                    this.el.readyState +
                    '，seeking=' +
                    !!this.el.seeking +
                    '；已尝试 ' +
                    (attempt + 1) +
                    ' 次。请保持页面前台或重新加载视频',
                );
                e.seekTimeout = true;
                finish(e);
              }, 12000);
            signal?.addEventListener('abort', abort, { once: true });
            this.el.addEventListener('seeked', inspect);
            this.el.addEventListener('error', failed);
            this.el.currentTime = time;
            poll = setTimeout(inspect, 40);
          });
          break;
        } catch (e) {
          if (e.name === 'AbortError' || !e.seekTimeout || attempt === 1) throw e;
          this.el.pause();
          this.el.currentTime = Math.max(0, time - 0.05);
        }
      }
      if (this.closed || signal?.aborted) throw new DOMException('已取消', 'AbortError');
      this.ctx.drawImage(this.el, 0, 0, this.canvas.width, this.canvas.height);
      return {
        frame: this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height),
        time: this.el.currentTime,
        exact: false,
      };
    }
    async *sequence(fps, signal) {
      try {
        for (let i = 0; i < Math.ceil(this.el.duration * fps); i++)
          yield await this.frame((i + 0.25) / fps, signal);
      } finally {
        this.el.pause();
      }
    }
    close() {
      this.closed = true;
      this.el.pause();
      this.el.removeAttribute('src');
      this.el.load();
      this.el.remove();
      URL.revokeObjectURL(this.url);
    }
  }
  /*
   * 6.17.13: REC is an optional component (dist/app/optional.js). Downloaded, its worker runs from a blob
   * made of the kept text of rec-worker.js, after the site's own core.js and rec-core.js and the downloaded
   * rec-robust.js and rec-continuity.js; served from this site (tests, a plain http address) it is the file.
   */
  function workerOf() {
    const text = (path) => root.DCOptional?.code?.('optional/rec/' + path),
      worker = text('rec-worker.js');
    if (!worker || !root.Blob || !root.URL?.createObjectURL)
      return new Worker('optional/rec/rec-worker.js?v=6.17.15');
    const site = (path) => JSON.stringify(new URL(path, root.location.href).href),
      code = [
        `importScripts(${site('js/core/core.js?v=6.17.15')}, ${site('js/rec/rec-core.js?v=6.17.15')});`,
        text('rec-robust.js'),
        text('rec-continuity.js'),
        'self.DC_REC_BUNDLED = true;',
        worker,
      ].join('\n'),
      url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' })),
      w = new Worker(url);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return w;
  }
  class Vision {
    constructor() {
      this.worker = workerOf();
      this.pending = new Map();
      this.seq = 0;
      this.worker.onmessage = (e) => {
        const p = this.pending.get(e.data.id);
        if (!p) return;
        this.pending.delete(e.data.id);
        e.data.error ? p.reject(Error(e.data.error)) : p.resolve(e.data.result);
      };
      this.worker.onerror = (e) => this.close(Error(e.message || '视频识别 Worker 启动失败'));
    }
    call(type, data = {}, transfer = []) {
      if (this.dead) return Promise.reject(this.dead);
      return new Promise((resolve, reject) => {
        const id = ++this.seq;
        this.pending.set(id, { resolve, reject });
        this.worker.postMessage({ id, type, ...data }, transfer);
      });
    }
    close(error = new DOMException('已取消', 'AbortError')) {
      this.dead = error;
      this.worker.terminate();
      for (const p of this.pending.values()) p.reject(error);
      this.pending.clear();
    }
  }
  async function skinTemplates() {
    const skin = await root.DCSkin.create(await root.DCSkin.defaultFiles()),
      out = [];
    for (const [type, name] of [
      'guangbiaoa.png',
      'guangbiaob.png',
      'guangbiaoc.png',
      'changtiao.png',
    ].entries()) {
      const f = await skin.frame(name);
      if (!f) throw Error('内置皮肤缺少 ' + name);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 48;
      skin.draw(canvas.getContext('2d'), name, 24, 24, 48, 48);
      out.push({ name, canvas, model: R.template(canvas.getContext('2d').getImageData(0, 0, 48, 48), type) });
    }
    return out;
  }
  function annotated(canvas, source, bounds = [0, 0, 1, 1]) {
    canvas.width = canvas.height = 150;
    const c = canvas.getContext('2d');
    c.fillStyle = '#181921';
    c.fillRect(0, 0, 150, 150);
    c.drawImage(source, 0, 0, 150, 150);
    c.strokeStyle = '#77ebc4';
    c.lineWidth = 1.5;
    c.strokeRect(
      bounds[0] * 150,
      bounds[1] * 150,
      (bounds[2] - bounds[0]) * 150,
      (bounds[3] - bounds[1]) * 150,
    );
    c.strokeStyle = '#ffdb7d';
    c.beginPath();
    c.moveTo(69, 75);
    c.lineTo(81, 75);
    c.moveTo(75, 69);
    c.lineTo(75, 81);
    c.stroke();
  }
  function crop(frame, d) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 48;
    const src = document.createElement('canvas');
    src.width = frame.width;
    src.height = frame.height;
    src.getContext('2d').putImageData(frame, 0, 0);
    cv.getContext('2d').drawImage(src, d.x - d.size / 2, d.y - d.size / 2, d.size, d.size, 0, 0, 48, 48);
    return cv;
  }
  async function open(h) {
    let step = 0,
      busy = false,
      closed = false,
      paused = false,
      video = null,
      vision = null,
      geometry = null,
      templates = [],
      samples = [],
      bank = [],
      edge = null,
      lastFrame = null,
      controller = new AbortController(),
      audioURL = '',
      run = 0;
    const songs = h.songs(),
      state = {
        songId: songs.some((s) => s.id === h.currentSong()) ? h.currentSong() : 'new',
        title: '',
        level: 17,
        tier: 3,
        fps: 30,
        speed: 5,
        flight: 0.5,
        threshold: 0.58,
        fpsInfo: null,
        speedInfo: null,
        audio: null,
        videoFile: null,
        tempos: null,
        firstAudio: 0,
      };
    const check = () => {
      if (closed || controller.signal.aborted) throw new DOMException('已取消', 'AbortError');
    };
    const checkpoint = async () => {
      check();
      while (paused) {
        await delay(80);
        check();
      }
    };
    function destroy() {
      if (closed) return;
      closed = true;
      run++;
      controller.abort();
      vision?.close();
      video?.close();
      if (audioURL) URL.revokeObjectURL(audioURL);
      observer.disconnect();
      state.audio = null;
      state.videoFile = null;
      samples = [];
      bank = [];
      lastFrame = null;
      templates = [];
      geometry = null;
      $('recLab')?.remove();
    }
    const observer = new MutationObserver(() => {
      if (!$('recLab')) destroy();
    });
    function error(e) {
      if (!closed && e.name !== 'AbortError' && $('recStatus')) {
        $('recStatus').textContent = e.message;
        if (step === 3 && !$('recBackToCalibration')) {
          const b = document.createElement('button');
          b.id = 'recBackToCalibration';
          b.textContent = '返回模板校准后重试';
          b.onclick = () => {
            if (busy) return;
            step = 1;
            calibration();
          };
          $('recStatus').after(b);
        }
      }
    }
    function progress(value, detail) {
      if (closed || !$('recProgress')) return;
      $('recProgress').value = value;
      $('recStatus').textContent = detail;
      $('recPercent').textContent = Math.round(value) + '%';
    }
    function shell(content) {
      h.open(
        h.header('手谱转换 · REC 实验室') +
          `<div class="modal-content rec-lab" id="recLab" data-step="${step}"><div class="rec-banner"><b>CLASSIC 6 KEY · 本机处理</b><span>视频不上传、不进入谱包；识别结果需要人工校准${state.fpsInfo ? ' · ' + state.fps.toFixed(3) + ' FPS（' + h.esc(state.fpsInfo.method) + '）' : ''}</span></div><ol class="rec-steps">${['歌曲与视频', '判定框 / 模板', '测流速 / BPMList', '抄谱分析'].map((s, i) => `<li class="${i === step ? 'active' : ''}">${i + 1}. ${s}</li>`).join('')}</ol>${content}<div class="rec-progress"><progress id="recProgress" max="100" value="0"></progress><b id="recPercent">0%</b></div><p id="recStatus" role="status" aria-live="polite"></p><div class="button-row"><button id="recPause" hidden>暂停分析</button><button id="recCancel">关闭并释放视频</button></div></div>`,
        true,
      );
      $('recCancel').onclick = () => {
        $('modal').close();
      };
    }
    async function job(fn) {
      if (busy) return;
      busy = true;
      const token = ++run;
      try {
        await fn();
      } catch (e) {
        error(e);
      } finally {
        if (!closed && token === run) {
          busy = false;
          $('recPause')?.setAttribute('hidden', '');
          if (step === 0) $('recContinue')?.removeAttribute('disabled');
          if (step === 1) $('recGeometryOK')?.dispatchEvent(new Event('change'));
          if (step === 2) $('recBpmOK')?.dispatchEvent(new Event('input'));
        }
      }
    }
    function controlsPause() {
      const b = $('recPause');
      b.hidden = false;
      b.onclick = () => {
        paused = !paused;
        b.textContent = paused ? '继续分析' : '暂停分析';
      };
    }
    function setup() {
      shell(
        `<form id="recSetup"><div class="settings-grid"><label class="field">目标歌曲<select id="recSong">${songs.map((s) => `<option value="${h.esc(s.id)}">${h.esc(s.title)}</option>`).join('')}<option value="new">＋ 新建歌曲</option></select></label><label class="field">新歌曲名称<input id="recTitle" maxlength="120" placeholder="新建时必填"></label><label class="field">难度分类<select id="recTier">${C.LEVELS.map((s, i) => `<option value="${i}" ${i === 3 ? 'selected' : ''}>${s.name}</option>`).join('')}</select></label><label class="field">难度值<input id="recLevel" type="number" min="0" max="100" value="17" required step="any"></label><label class="field">歌曲音频<input id="recAudio" type="file" accept="audio/*,.ogg"><small>现有歌曲可沿用音频；新建或原音频缺失时必传</small></label><label class="field">手谱视频<input id="recVideo" type="file" accept="video/*,.mp4,.webm,.mov" required><small>自动读取 MP4 原始帧率；视频可无声</small></label></div><details><summary>高级：手动覆盖帧率（通常留空）</summary><label class="field">帧率覆盖<input id="recFPS" type="number" min="10" max="120" step=".001" placeholder="自动测算"><small>仅自动识别失败或元数据不正确时填写</small></label></details><p class="account-note">流速在模板确认后，从 10 个音符轨迹自动取平均，此处无需填写。仅支持经典六键、无停流 / 倒流 / SV 的视频。正常机台残影会参与容错分析。尽量正对完整屏幕，固定镜头，避免遮挡、画面抖动、模糊与强反光。使用与本站默认皮肤相近的皮肤。低分辨率或严重透视无法保证识别。</p><label class="check-line"><input id="recClassic" type="checkbox" required> 确认视频为经典 6Key 且无变速效果</label><button id="recContinue" type="submit" class="primary">自动测帧率并粗分析 →</button></form>`,
      );
      $('recSong').value = state.songId;
      $('recSetup').onsubmit = (e) => {
        e.preventDefault();
        if (busy) return;
        job(async () => {
          const file = $('recVideo').files[0],
            audio = $('recAudio').files[0],
            override = $('recFPS').value.trim() ? +$('recFPS').value : null;
          state.songId = $('recSong').value;
          state.title = $('recTitle').value.trim();
          state.level = +$('recLevel').value;
          state.tier = +$('recTier').value;
          if (state.songId === 'new' && !state.title) throw Error('请填写新歌曲名称');
          if (!file || file.size > 2 * 1024 ** 3) throw Error('请选择不超过 2 GB 的本地视频');
          if (
            !Number.isFinite(state.level) ||
            state.level < 0 ||
            state.level > 100 ||
            (override !== null && (!Number.isFinite(override) || override < 10 || override > 120))
          )
            throw Error('难度或帧率覆盖无效');
          if (audio) {
            if (audio.size > 200 * 1024 ** 2) throw Error('音频不能超过 200 MB');
            state.audio = {
              name: audio.name,
              mime: audio.type,
              data: new Uint8Array(await audio.arrayBuffer()),
            };
          } else state.audio = await h.audio(state.songId);
          if (!state.audio) throw Error('所选歌曲没有可用音频，请上传音频');
          check();
          $('recContinue').disabled = true;
          state.videoFile = file;
          bank = [];
          state.speedInfo = null;
          video?.close();
          vision?.close();
          video = new LocalVideo(file);
          await video.open();
          check();
          progress(0, '正在读取原视频帧率…');
          const measured = await video.frameRate(file, controller.signal);
          check();
          state.fpsInfo =
            override !== null
              ? {
                  ...measured,
                  fps: override,
                  method: '手动覆盖（原测量 ' + (measured?.fps?.toFixed(3) || '未知') + '）',
                }
              : measured;
          if (!state.fpsInfo) throw Error('无法自动测算该编码的帧率，请展开高级设置手动填写后重试');
          state.fps = state.fpsInfo.fps;
          if (state.fps < 10 || state.fps > 120) throw Error('当前支持 10～120 FPS');
          templates = await skinTemplates();
          check();
          vision = new Vision();
          await coarse();
        });
      };
    }
    async function coarse() {
      controlsPause();
      const times = [],
        count = Math.max(64, Math.min(128, Math.ceil(video.el.duration * 4))),
        w = video.canvas.width,
        h = video.canvas.height,
        background = new Float32Array(w * h * 4);
      edge = new Float32Array(w * h);
      for (let i = 0; i < count; i++) {
        await checkpoint();
        const t = ((i + 0.28 + 0.44 * ((i * 0.61803398875) % 1)) / count) * video.el.duration,
          read = await video.frame(t, controller.signal),
          e = R.edges(read.frame);
        for (let k = 0; k < edge.length; k++) edge[k] += e[k] / count;
        for (let k = 0; k < background.length; k++) background[k] += read.frame.data[k] / count;
        times.push(t);
        progress(
          (i / count) * 40,
          `全片粗扫 ${i + 1}/${count} · ${state.fps.toFixed(3)} FPS · ${t.toFixed(1)} 秒`,
        );
      }
      geometry = await vision.call('geometry', { edge: edge.buffer, width: w, height: h }, [edge.buffer]);
      const data = new Uint8ClampedArray(background);
      await vision.call('background', { frame: { width: w, height: h, data } }, [data.buffer]);
      state.coarseTimes = times;
      await findSamples();
      step = 1;
      calibration();
    }
    function key(s) {
      return s.type + ':' + s.lane + ':' + Math.round(s.time * state.fps);
    }
    function keep(s) {
      if (bank.some((b) => key(b) === key(s))) return;
      if (bank.filter((b) => b.type === s.type).length >= 4)
        throw Error('每类最多保留 4 个模板，可先移除旧模板');
      bank.push({ ...s, confirmed: true });
      state.speedInfo = null;
    }
    async function candidatesAt(times) {
      const candidates = [];
      for (const [i, t] of times.entries()) {
        await checkpoint();
        const read = await video.frame(t, controller.signal),
          frame = read.frame;
        const { detections } = await vision.call(
          'frame',
          {
            frame,
            geometry,
            templates: templates.map((t) => t.model),
            options: { coarse: true, threshold: state.threshold },
          },
          [frame.data.buffer],
        );
        for (const d of detections) {
          if (d.q < 0.36 || d.q > 0.94) continue;
          candidates.push({ ...d, time: read.time });
        }
        for (const type of [0, 1, 2]) {
          const excess = candidates
            .filter((c) => c.type === type)
            .sort((a, b) => b.score - a.score)
            .slice(6);
          for (const item of excess) candidates.splice(candidates.indexOf(item), 1);
        }
        progress(40 + (i / times.length) * 55, `比对蓝色 / 黄色 / 长条模板 ${i + 1}/${times.length}`);
      }
      return candidates;
    }
    async function findSamples(times = state.coarseTimes) {
      samples = [];
      const candidates = (await candidatesAt(times)).sort((a, b) => b.score - a.score),
        chosen = [];
      for (const type of [0, 1, 2]) {
        const next = candidates.find((c) => c.type === type && !bank.some((b) => key(b) === key(c)));
        if (next) chosen.push(next);
      }
      for (const d of candidates) {
        if (chosen.length >= 3) break;
        if ([...chosen, ...bank].some((s) => Math.abs(s.time - d.time) < 0.12 && s.lane === d.lane)) continue;
        chosen.push(d);
      }
      for (const d of chosen.slice(0, 3)) {
        const canvas = document.createElement('canvas');
        canvas.width = d.patch.width;
        canvas.height = d.patch.height;
        const ctx = canvas.getContext('2d'),
          pixels = ctx.createImageData(canvas.width, canvas.height);
        pixels.data.set(d.patch.data);
        ctx.putImageData(pixels, 0, 0);
        const { patch, ...meta } = d;
        samples.push({ ...meta, canvas });
      }
      lastFrame = (await video.frame(samples[0]?.time ?? video.el.duration / 2, controller.signal)).frame;
    }
    function bankHTML() {
      return `<section class="rec-bank"><h4>已确认并保留：${bank.length} 个模板</h4><p>切换时刻或重新匹配不会清空已确认模板。蓝色 ${bank.filter((b) => b.type === 0).length} · 黄色 ${bank.filter((b) => b.type === 1).length} · 长条尾 ${bank.filter((b) => b.type === 2).length}</p><div class="rec-bank-grid">${bank.map((b, i) => `<figure><canvas id="recBank${i}"></canvas><figcaption>${R.NAMES[b.type]} · ${b.time.toFixed(2)}s <button type="button" data-rec-remove-bank="${i}">移除</button></figcaption></figure>`).join('')}</div></section>`;
    }
    function showCanvas() {
      const cv = $('recFrame');
      if (!cv || !lastFrame) return;
      cv.width = lastFrame.width;
      cv.height = lastFrame.height;
      const c = cv.getContext('2d');
      c.putImageData(lastFrame, 0, 0);
      c.strokeStyle = '#77ebc4';
      c.lineWidth = 1.5;
      const points = geometry.points,
        vertices = R.boundary(geometry);
      c.beginPath();
      for (let k = 0; k < 6; k++) {
        const m = vertices[k];
        if (k === 0) c.moveTo(...m);
        else c.lineTo(...m);
      }
      c.closePath();
      c.stroke();
      for (const [i, p] of [geometry.center, ...points].entries()) {
        c.beginPath();
        c.arc(...p, 6, 0, Math.PI * 2);
        c.fillStyle = i ? '#ffdb7d' : '#f49cff';
        c.fill();
        c.fillStyle = '#fff';
        c.font = '12px sans-serif';
        c.fillText(i ? '轨' + i : '中心', p[0] + 9, p[1] - 5);
        if (i) {
          c.setLineDash([3, 4]);
          c.beginPath();
          c.moveTo(...geometry.center);
          c.lineTo(...p);
          c.stroke();
          c.setLineDash([]);
          c.strokeRect(p[0] - geometry.size / 2, p[1] - geometry.size / 2, geometry.size, geometry.size);
        }
      }
    }
    function sampleCards() {
      return Array.from({ length: 3 }, (_, i) => {
        const s = samples[i];
        return `<article class="rec-template"><h4>候选 ${i + 1} · ${s ? R.NAMES[s.type] : '未找到候选'}</h4><div class="rec-template-pair"><figure><canvas id="recSample${i}"></canvas><figcaption>视频实采 ${s ? s.time.toFixed(2) + 's' : ''}</figcaption></figure><figure><canvas id="recReference${i}"></canvas><figcaption>内置皮肤参考</figcaption></figure></div><p>${s ? (s.manual ? '手动取样' : '相似度 ' + Math.round(s.score * 100) + ' / 100') + ' · 轨 ' + (s.lane + 1) : '请切换取样模式，在视频中选取清晰的音符'}</p><label class="check-line"><input type="checkbox" data-rec-confirm="${i}" ${s && bank.some((b) => key(b) === key(s)) ? 'checked' : ''} ${s ? '' : 'disabled'}> 确认正确并保留该模板</label></article>`;
      }).join('');
    }
    function calibration() {
      const ui = {
        top: $('recLab')?.scrollTop || 0,
        mode: $('recEditMode')?.value || 'points',
        slot: $('recSlot')?.value || '0',
        type: $('recSampleType')?.value || '0',
        geometryOK: $('recGeometryOK')?.checked || false,
      };
      shell(
        `<p>粗扫已覆盖完整视频。绿色为判定框候选，黄色为六轨判定点；请拖动中心或判定点校准，必须对准音符真正到线的位置。边框为由相邻判定点重建的参考，强透视请更换视频。</p><div class="rec-calibration"><div><canvas id="recFrame" aria-label="可拖动中心和六个判定点的视频校准图"></canvas><label class="field">取样视频时刻<input id="recFrameTime" type="range" min="0" max="${Math.max(0, video.el.duration - 0.01)}" step=".01" value="${video.el.currentTime}"></label><div class="two-fields"><label class="field">操作<select id="recEditMode"><option value="points">拖动判定点</option><option value="sample">点击画面替换候选</option></select></label><label class="field">替换候选<select id="recSlot"><option value="0">候选 1</option><option value="1">候选 2</option><option value="2">候选 3</option></select></label><label class="field">取样类型<select id="recSampleType">${R.NAMES.map((s, i) => `<option value="${i}">${s}</option>`).join('')}</select></label><label class="field">音符宽度（分析像素）<input id="recNoteSize" type="number" min="6" max="${Math.min(video.canvas.width, video.canvas.height) * 0.35}" step=".5" value="${geometry.size.toFixed(1)}"></label><label class="field">匹配阈值<input id="recThreshold" type="number" min=".35" max=".95" step=".01" value="${state.threshold}"></label></div><div class="button-row"><button id="recRematch">重新匹配全片（保留已确认）</button><button id="recScanFrame">比对当前时刻 / 补充黄色模板</button></div></div><aside><h4>标注说明</h4><p>绿框 = 透明素材有效边缘；黄十字 = 贴图中心。三个候选可为同一音符类型，不能用同一个截图代替三份独立证据。</p><p>本算法不会把几何候选当成已确认结果。若判定点或贴图明显不对，请先校准 / 手动取样；无法确认时请终止转换。</p><p>判定框边缘得分：${Math.round((geometry.edgeScore || 0) * 100)}（几何候选，非识别准确率）</p></aside></div><div class="rec-templates">${sampleCards()}</div>${bankHTML()}<label class="check-line"><input id="recGeometryOK" type="checkbox"> 确认中心、六轨判定点与模板尺寸均正确</label><button id="recContinue" class="primary" disabled>已保留至少三个模板 → 自动测流速 / BPMList</button>`,
      );
      drawSamples();
      showCanvas();
      $('recEditMode').value = ui.mode;
      $('recSlot').value = ui.slot;
      $('recSampleType').value = ui.type;
      $('recGeometryOK').checked = ui.geometryOK;
      requestAnimationFrame(() => {
        if ($('recLab')) $('recLab').scrollTop = ui.top;
      });
      const valid = () => {
        $('recContinue').disabled = busy || !$('recGeometryOK').checked || bank.length < 3;
      };
      const invalidate = () => {
        $('recGeometryOK').checked = false;
        state.speedInfo = null;
        valid();
      };
      $('recGeometryOK').onchange = valid;
      document.querySelectorAll('[data-rec-confirm]').forEach(
        (e) =>
          (e.onchange = () => {
            try {
              const sample = samples[+e.dataset.recConfirm];
              if (e.checked) keep(sample);
              else {
                bank = bank.filter((b) => key(b) !== key(sample));
                state.speedInfo = null;
              }
              calibration();
            } catch (err) {
              e.checked = false;
              error(err);
            }
          }),
      );
      document.querySelectorAll('[data-rec-remove-bank]').forEach(
        (b) =>
          (b.onclick = () => {
            bank.splice(+b.dataset.recRemoveBank, 1);
            state.speedInfo = null;
            calibration();
          }),
      );
      for (let i = 0; i < bank.length; i++)
        annotated($('recBank' + i), bank[i].canvas, templates[bank[i].type].model.bounds);
      $('recNoteSize').onchange = () => {
        geometry.size = +$('recNoteSize').value;
        invalidate();
        showCanvas();
      };
      $('recThreshold').onchange = () => {
        state.threshold = +$('recThreshold').value;
        invalidate();
      };
      let seeking = false;
      $('recFrameTime').onchange = async (e) => {
        if (busy || seeking) return;
        seeking = true;
        try {
          lastFrame = (await video.frame(+e.target.value, controller.signal)).frame;
          showCanvas();
        } catch (e) {
          error(e);
        } finally {
          seeking = false;
        }
      };
      let selected = -1;
      const cv = $('recFrame'),
        pos = (e) => {
          const b = cv.getBoundingClientRect(),
            scale = Math.min(b.width / cv.width, b.height / cv.height),
            ox = (b.width - cv.width * scale) / 2,
            oy = (b.height - cv.height * scale) / 2;
          return [(e.clientX - b.left - ox) / scale, (e.clientY - b.top - oy) / scale];
        };
      cv.onpointerdown = (e) => {
        if (busy || seeking) return;
        const p = pos(e);
        if ($('recEditMode').value === 'sample') {
          const i = +$('recSlot').value,
            type = +$('recSampleType').value,
            s = {
              type,
              time: video.el.currentTime,
              lane: 0,
              x: p[0],
              y: p[1],
              size: geometry.size,
              manual: true,
              score: 0,
            };
          s.lane = geometry.points.reduce(
            (best, v, k) =>
              Math.hypot(v[0] - p[0], v[1] - p[1]) <
              Math.hypot(geometry.points[best][0] - p[0], geometry.points[best][1] - p[1])
                ? k
                : best,
            0,
          );
          if (
            samples.some(
              (other, j) =>
                j !== i &&
                other &&
                Math.abs(other.time - s.time) < 1 / state.fps &&
                Math.hypot(other.x - s.x, other.y - s.y) < geometry.size,
            )
          ) {
            error(Error('请选取不同的真实视频样本，不能重复确认同一截图'));
            return;
          }
          s.canvas = crop(lastFrame, s);
          samples[i] = s;
          calibration();
          return;
        }
        let distance = Infinity;
        [geometry.center, ...geometry.points].forEach((v, i) => {
          const d = Math.hypot(v[0] - p[0], v[1] - p[1]);
          if (d < distance) {
            distance = d;
            selected = i;
          }
        });
        if (distance > 25) {
          selected = -1;
          return;
        }
        cv.setPointerCapture?.(e.pointerId);
        invalidate();
      };
      cv.onpointermove = (e) => {
        if (selected < 0) return;
        const p = pos(e).map((v, i) => C.clamp(v, 0, (i ? cv.height : cv.width) - 1));
        if (selected === 0) geometry.center = p;
        else geometry.points[selected - 1] = p;
        showCanvas();
      };
      cv.onpointerup = cv.onpointercancel = () => (selected = -1);
      $('recScanFrame').onclick = () =>
        job(async () => {
          R.validateGeometry(geometry, video.canvas.width, video.canvas.height);
          await findSamples([video.el.currentTime]);
          calibration();
        });
      $('recRematch').onclick = () =>
        job(async () => {
          R.validateGeometry(geometry, video.canvas.width, video.canvas.height);
          if (!(state.threshold >= 0.35 && state.threshold <= 0.95)) throw Error('匹配阈值范围 .35～.95');
          controlsPause();
          $('recContinue').disabled = true;
          await findSamples();
          calibration();
        });
      $('recContinue').onclick = () =>
        job(async () => {
          R.validateGeometry(geometry, video.canvas.width, video.canvas.height);
          if (bank.length < 3) throw Error('请至少保留三个不同的真实模板');
          if (!(state.threshold >= 0.35 && state.threshold <= 0.95)) throw Error('匹配阈值范围 .35～.95');
          step = 2;
          timingScreen();
          await measureSpeed();
          await measure();
        });
      valid();
      progress(100, '已确认模板会一直保留，可在不同时间补充；至少保留三个后继续');
    }
    function drawSamples() {
      for (let i = 0; i < 3; i++) {
        const s = samples[i];
        if (!s) continue;
        annotated($('recSample' + i), s.canvas, templates[s.type].model.bounds);
        annotated($('recReference' + i), templates[s.type].canvas, templates[s.type].model.bounds);
      }
    }
    function timingScreen() {
      shell(
        `<div class="rec-tempo-grid"><section><h4>歌曲音频 → BPMList 候选</h4><p>先计算，再由你确认。支持 BPM 分段；不支持视频里的 SV、停流或倒流。结果不自动应用到已有难度。</p><audio id="recAudioPreview" controls preload="metadata"></audio><label class="field">BPMList · 每行“音频秒数,BPM”<textarea id="recTempos" rows="7" placeholder="0,120\n60,140" spellcheck="false"></textarea></label><p id="recTempoWarnings"></p><details><summary>BPM 测算范围 / 分段选项</summary><div class="two-fields"><label class="field">最低 BPM<input id="recTempoMin" type="number" min="20" max="599" value="60"></label><label class="field">最高 BPM<input id="recTempoMax" type="number" min="21" max="600" value="260"></label></div><label class="check-line"><input id="recVariableTempo" type="checkbox"> 尝试自动分段（默认恒定 BPM 优先）</label></details><button id="recMeasure">重新测算</button></section><section><h4>10 个音符自动测流速</h4><div id="recSpeedReport">模板确认后自动测算…</div><label class="field">等效流速（可覆盖）<input id="recSpeed" type="number" min=".1" max="100" step=".001" value="${state.speed.toFixed(3)}"></label><button id="recMeasureSpeed">重新找 10 个音符测算</button><label class="check-line"><input id="recSpeedOK" type="checkbox"> 已核对十音符均值 / 流速估计</label><h4>首音符与音频对齐</h4><label class="field">首个识别音符位于音频第几秒<input id="recFirstAudio" type="number" min="0" step=".001" value="0"></label><p>视频中第一个被识别的音符会成为 [0,0,n]。无声视频不能自动证明它对应音频的哪个时刻，请试听并确认此值；测量的首拍只是参考。</p><button id="recUseAudioPosition">使用音频播放器当前时刻</button><label class="check-line"><input id="recBpmOK" type="checkbox"> 已核对 BPMList（包括半速 / 倍速）</label><label class="check-line"><input id="recOffsetOK" type="checkbox"> 已确认首音符对应的音频时刻</label></section></div><div class="button-row"><button id="recBackTemplates">返回模板校准</button><button id="recContinue" class="primary" disabled>确认节拍 → 全片抄谱</button></div>`,
      );
      if (!audioURL) audioURL = URL.createObjectURL(new Blob([state.audio.data], { type: state.audio.mime }));
      $('recAudioPreview').src = audioURL;
      $('recBackTemplates').onclick = () => {
        if (busy) return;
        step = 1;
        calibration();
      };
      $('recMeasureSpeed').onclick = () => job(measureSpeed);
      $('recSpeed').oninput = () => {
        $('recSpeedOK').checked = false;
        validate();
      };
      $('recMeasure').onclick = () => job(measure);
      $('recUseAudioPosition').onclick = () => {
        $('recFirstAudio').value = $('recAudioPreview').currentTime.toFixed(3);
        $('recOffsetOK').checked = false;
        validate();
      };
      const validate = () => {
        $('recContinue').disabled =
          busy ||
          !$('recBpmOK').checked ||
          !$('recOffsetOK').checked ||
          !$('recSpeedOK').checked ||
          !$('recTempos').value.trim();
      };
      for (const id of ['recBpmOK', 'recOffsetOK', 'recSpeedOK', 'recFirstAudio', 'recTempos'])
        $(id).oninput = validate;
      $('recContinue').onclick = () =>
        job(async () => {
          state.tempos = R.parseTempos($('recTempos').value);
          state.firstAudio = +$('recFirstAudio').value;
          if (
            !Number.isFinite(state.audioDuration) ||
            !Number.isFinite(state.firstAudio) ||
            state.firstAudio < 0 ||
            state.firstAudio >= state.audioDuration
          )
            throw Error('首音符时间必须在音频范围内');
          if (state.tempos.some((n) => n.time >= state.audioDuration && n.time !== 0))
            throw Error('BPM 节点超出歌曲音频');
          if (!$('recBpmOK').checked || !$('recOffsetOK').checked || !$('recSpeedOK').checked)
            throw Error('请确认流速、节拍与音频对齐');
          state.speed = +$('recSpeed').value;
          if (!Number.isFinite(state.speed) || state.speed <= 0 || state.speed > 100) throw Error('流速无效');
          state.flight = 3 / state.speed;
          await analyze();
        });
    }
    async function measure() {
      const min = +$('recTempoMin').value,
        max = +$('recTempoMax').value,
        variable = $('recVariableTempo').checked;
      if (!(min >= 20 && max > min && max <= 600)) throw Error('BPM 范围无效');
      progress(0, '正在本地解码音频…');
      const buffer = await h.decode(state.audio.data);
      check();
      if (buffer.duration > 1200) throw Error('音频时长不能超过 20 分钟');
      state.audioDuration = buffer.duration;
      const sr = Math.min(22050, buffer.sampleRate),
        mono = new Float32Array(Math.ceil(buffer.duration * sr));
      for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
        const data = buffer.getChannelData(ch);
        for (let i = 0; i < mono.length; i++)
          mono[i] += (data[Math.floor((i * buffer.sampleRate) / sr)] || 0) / buffer.numberOfChannels;
      }
      const timing = await new Promise((resolve, reject) => {
        const w = new Worker('js/chart/analysis-worker.js?v=6.17.15'),
          abort = () => {
            w.terminate();
            reject(new DOMException('已取消', 'AbortError'));
          },
          finish = (err, result) => {
            w.terminate();
            controller.signal.removeEventListener('abort', abort);
            err ? reject(err) : resolve(result);
          };
        controller.signal.addEventListener('abort', abort, { once: true });
        w.onmessage = (e) => {
          if (e.data.type === 'progress') progress(e.data.value, e.data.detail);
          if (e.data.type === 'error') finish(Error(e.data.message));
          if (e.data.type === 'timingDone') finish(null, e.data.timing);
        };
        w.onerror = (e) => finish(Error(e.message || '音频测算失败，可手动填写 BPMList'));
        w.postMessage(
          {
            type: 'timing',
            samples: mono.buffer,
            sampleRate: sr,
            options: { min, max, hint: 160, variable },
          },
          [mono.buffer],
        );
      });
      check();
      $('recTempos').value = timing.segments.map((s) => s.start.toFixed(3) + ',' + s.bpm).join('\n');
      $('recFirstAudio').value = timing.firstBeat.toFixed(3);
      $('recTempoWarnings').textContent = (timing.warnings || []).join(' ');
      $('recBpmOK').checked = $('recOffsetOK').checked = false;
      progress(100, '测算完成，请试听、编辑并确认 BPMList 与首音符时间');
    }
    function confirmedModels() {
      return [
        ...templates.map((t) => t.model),
        ...bank.map((s) =>
          R.adaptTemplate(s.canvas.getContext('2d').getImageData(0, 0, 48, 48), templates[s.type].model),
        ),
      ];
    }
    async function measureSpeed() {
      controlsPause();
      await vision.call('init', {
        options: { fps: state.fps, flight: 0.5, threshold: state.threshold, adaptive: true },
      });
      let estimate = null;
      const models = confirmedModels(),
        count = Math.ceil(video.el.duration * state.fps);
      let i = 0;
      for await (const read of video.sequence(state.fps, controller.signal)) {
        await checkpoint();
        i++;
        const result = await vision.call(
          'frame',
          {
            frame: read.frame,
            time: read.time,
            geometry,
            templates: models,
            track: true,
            options: { threshold: state.threshold },
          },
          [read.frame.data.buffer],
        );
        if (i % 12 === 0)
          progress(
            Math.min(95, (i / count) * 100),
            `找 10 个音符估计流速 · ${result.events} 个到线事件 · ${read.time.toFixed(1)} 秒`,
          );
        if (result.events >= 10 && i % 15 === 0) {
          estimate = await vision.call('speed');
          if (estimate.count === 10) break;
        }
      }
      if (!estimate || estimate.count < 10) {
        const end = await vision.call('done');
        estimate = R.speedEstimate(end.events);
      }
      check();
      state.speedInfo = estimate;
      if (estimate.count) {
        state.flight = estimate.flight;
        state.speed = estimate.speed;
        $('recSpeed').value = state.speed.toFixed(3);
      }
      $('recSpeedReport').innerHTML = estimate.count
        ? `<p>${estimate.count === 10 ? '已找到 10 个有效音符，取到线时间均值' : '仅找到 ' + estimate.count + ' 个有效音符，样本不足 10 个，请手动核对或重新校准'}</p><p>平均归一化运动时间 ${estimate.flight.toFixed(4)} 秒 · 等效流速 ${estimate.speed.toFixed(3)} · 波动 ${(estimate.spread * 100).toFixed(1)}%</p><details><summary>查看逐个音符</summary><table><thead><tr><th>轨</th><th>视频秒</th><th>运动时间</th></tr></thead><tbody>${estimate.notes.map((n) => `<tr><td>${n.lane + 1}</td><td>${n.videoTime.toFixed(3)}</td><td>${n.flight.toFixed(4)}s</td></tr>`).join('')}</tbody></table></details><p>这是视频运动对应的等效流速，不是读取机台设置；映射可能依机台版本不同。</p>`
        : '未找到可用于测流速的运动轨迹，请返回模板校准或手动设置';
      $('recSpeedOK').checked = false;
      progress(100, '流速测算结束，请核对十个样本与均值');
    }
    async function analyze() {
      step = 3;
      paused = false;
      shell(
        `<h4>全片逐帧 · 运动轨迹 + 到线前后 10 帧</h4><p>以源帧率为时间基准顺序解码整段视频，可能比播放时间更长。每个目标拟合到线时刻，机台流速仅作先验。低置信度不会被隐藏或自动认证。</p><p>反色方框标出当前检测候选；实线 #编号表示已关联轨迹，虚线 ? 表示未关联，带“推算”的虚线框是辅助跟踪补帧，不作为新增音符或长条证据。编号在本次分析内保持稳定，并非最终音符排序。可暂停截图，反馈时请提供视频秒数、帧号和 #编号。</p><canvas id="recProcessFrame" class="rec-process-frame"></canvas><p id="recEventCount">已跟踪 0 个到线事件</p>`,
      );
      controlsPause();
      await vision.call('init', {
        options: { fps: state.fps, flight: state.flight, threshold: state.threshold },
      });
      const count = Math.ceil(video.el.duration * state.fps),
        models = confirmedModels();
      let exact = 0,
        decoded = 0;
      for await (const read of video.sequence(state.fps, controller.signal)) {
        await checkpoint();
        const i = decoded;
        exact += read.exact ? 1 : 0;
        decoded++;
        {
          const cv = $('recProcessFrame');
          cv.width = read.frame.width;
          cv.height = read.frame.height;
          cv.getContext('2d').putImageData(read.frame, 0, 0);
        }
        const result = await vision.call(
          'frame',
          {
            frame: read.frame,
            time: read.time,
            geometry,
            templates: models,
            track: true,
            options: { threshold: state.threshold },
          },
          [read.frame.data.buffer],
        );
        root.DCRecOverlay.draw($('recProcessFrame').getContext('2d'), result.detections, {
          width: video.canvas.width,
          height: video.canvas.height,
          time: read.time,
          frameNumber: i + 1,
          fps: state.fps,
        });
        if (i % 12 === 0 || i === count - 1) {
          progress(
            (read.time / video.el.duration) * 97,
            `逐帧抄谱 ${i + 1}/${count} · ${read.time.toFixed(1)} / ${video.el.duration.toFixed(1)} 秒`,
          );
          $('recEventCount').textContent = '已跟踪 ' + result.events + ' 个到线事件';
        }
      }
      const tracked = await vision.call('done'),
        events = tracked.events;
      let chart = R.transcribe(events, {
        tempos: state.tempos,
        firstAudio: state.firstAudio,
        level: state.level,
        tier: state.tier,
        fps: state.fps,
        videoName: state.videoFile.name,
        strictHolds: true,
      });
      chart = R.applyRhythm(chart);
      chart.rec.sourceFrameRate = Object.fromEntries(
        ['fps', 'average', 'frames', 'duration', 'variable', 'method']
          .filter((k) => state.fpsInfo[k] !== undefined)
          .map((k) => [k, state.fpsInfo[k]]),
      );
      chart.rec.speedMeasurement = state.speedInfo;
      chart.rec.confirmedTemplateTypes = bank.map((b) => b.type);
      chart.rec.inferredHolds = tracked.inferredHolds;
      chart.rec.suppressedTracks = events
        .filter((e) => e.type === 'body')
        .map((e) => ({
          trackId: e.trackId,
          lane: e.lane,
          videoTime: e.time,
          originalType: e.originalType || 'head',
          confidence: e.confidence,
        }));
      chart.rec.rejectedTracks = tracked.rejected;
      chart.rec.geometry = geometry;
      chart.rec.decodedFrames = decoded;
      chart.rec.timestampMode = exact > decoded * 0.8 ? 'presentation' : 'nominal-seek';
      if (exact <= decoded * 0.8)
        for (const n of chart.notes) {
          n.rec.confidence = Math.max(0, Math.min(85, n.rec.confidence - 8));
          n.rec.reasons.push('使用名义 seek 时间（额外扣分），可变帧率需人工核对');
        }
      progress(99, '正在把 REC 难度加入歌曲库…');
      check();
      const committed = await h.commit({
        songId: state.songId,
        title: state.title,
        audio: state.audio,
        chart,
      });
      check();
      const low = R.unresolved(chart).length;
      $('modal').close();
      h.toast(`REC 已加入歌曲库：${chart.notes.length} 个音符，${low} 个待校准。可点击“REC 校准”逐个核对。`);
      return committed;
    }
    setup();
    $('modal').addEventListener('close', destroy, { once: true });
    observer.observe($('modalBody'), { childList: true });
  }
  function review(h) {
    const current = h.chart();
    if (!current.rec) {
      h.toast('当前难度不是 REC 转换结果');
      return;
    }
    const e = h.esc,
      notes = R.unresolved(current);
    h.open(
      h.header('REC 校准 · ' + notes.length + ' 个待确认') +
        `<div class="modal-content rec-review"><p>红框代表低于 60 分且未校准。分数是启发式证据评分，不是准确率。视频关闭后不会保留，请对照你的原视频；可定位后编辑，再回到此处逐个确认。</p><p>首音符视频时刻 ${Number(current.rec.firstVideo).toFixed(3)}s · 音频时刻 ${Number(current.rec.firstAudio).toFixed(3)}s · 未配对尾部 ${current.rec.unmatchedTails || 0} 个 · 丢弃不合理轨迹 ${current.rec.rejectedTracks || 0} 条（可能漏识别，请检查完整视频）</p><div id="recReviewRows">${notes
          .slice(0, 100)
          .map(
            (n) =>
              `<form class="rec-review-row" data-rec-id="${e(n.id)}"><div><b>${n.rec.trackId ? '#' + e(n.rec.trackId) + ' · ' : ''}${Math.round(n.rec.confidence)} / 100 · 视频 ${n.rec.videoTime.toFixed(3)}s</b><p>${e(n.rec.reasons.join('；') || '证据不足')}</p>${Number.isFinite(n.rec.rawBeat) ? '<small>原始拍 ' + e('[' + C.beatParts(n.rec.rawBeat).join(',') + ']') + ' · 节拍吸附 ' + e(n.rec.snapDivision || '未吸附') + ' · 调整 ' + Number(n.rec.snapErrorMs || 0).toFixed(1) + 'ms</small>' : ''}</div><div class="settings-grid"><label class="field">轨道<select data-rec-lane>${Array.from({ length: 6 }, (_, i) => `<option value="${i}" ${i === n.lane ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label><label class="field">起拍<input data-rec-beat value="${e('[' + C.beatParts(n.beat).join(',') + ']')}" required></label><label class="field">尾拍（空=单点）<input data-rec-end value="${n.end === null ? '' : e('[' + C.beatParts(n.end).join(',') + ']')}"></label></div><div class="button-row"><button type="button" data-rec-jump="${e(n.id)}">定位并编辑</button><button type="submit">保存并确认此音符</button>${Number.isFinite(n.rec.rawBeat) ? `<button type="button" data-rec-restore="${e(n.id)}">恢复原始时刻</button>` : ''}<button type="button" data-rec-delete="${e(n.id)}">误识别 · 删除</button></div></form>`,
          )
          .join(
            '',
          )}</div>${notes.length > 100 ? '<p>每次显示前 100 项，处理后会显示下一批。</p>' : ''}<button id="recFinalize" class="primary" ${notes.length ? 'disabled' : ''}>全部红框已校准 · 移除 REC 标签</button></div>`,
      true,
    );
    document.querySelectorAll('[data-rec-id]').forEach(
      (form) =>
        (form.onsubmit = (event) => {
          event.preventDefault();
          try {
            const beat = C.parseBeat(form.querySelector('[data-rec-beat]').value),
              value = form.querySelector('[data-rec-end]').value.trim(),
              end = value ? C.parseBeat(value) : null,
              lane = +form.querySelector('[data-rec-lane]').value;
            h.update((c) => {
              const n = c.notes.find((n) => n.id === form.dataset.recId);
              if (!n) throw Error('音符已不存在');
              Object.assign(n, {
                beat,
                end,
                lane,
                rec: { ...n.rec, reviewed: true, reviewedAt: Date.now() },
              });
              return C.validateChart(c);
            });
            review(h);
          } catch (err) {
            h.toast(err.message);
          }
        }),
    );
    document.querySelectorAll('[data-rec-jump]').forEach(
      (b) =>
        (b.onclick = () => {
          h.jump(b.dataset.recJump);
          $('modal').close();
        }),
    );
    document.querySelectorAll('[data-rec-delete]').forEach(
      (b) =>
        (b.onclick = () => {
          h.update((c) => ({ ...c, notes: c.notes.filter((n) => n.id !== b.dataset.recDelete) }));
          review(h);
        }),
    );
    document.querySelectorAll('[data-rec-restore]').forEach(
      (b) =>
        (b.onclick = () => {
          h.update((c) => {
            const n = c.notes.find((n) => n.id === b.dataset.recRestore);
            if (!n || !Number.isFinite(n.rec?.rawBeat)) throw Error('没有原始时刻');
            n.beat = n.rec.rawBeat;
            if (n.rec.rawEnd !== undefined) n.end = n.rec.rawEnd;
            n.rec.reviewed = false;
            n.rec.snapDivision = null;
            n.rec.snapErrorMs = 0;
            return c;
          });
          review(h);
        }),
    );
    $('recFinalize').onclick = () => {
      try {
        h.update(R.finalize);
        $('modal').close();
        h.toast('全部红框已校准，REC 标签已移除；仍建议全曲试听核对漏音符。');
      } catch (err) {
        h.toast(err.message);
      }
    };
  }
  root.DCRecLab = { open, review, LocalVideo, Vision };
})(typeof window === 'undefined' ? globalThis : window);
