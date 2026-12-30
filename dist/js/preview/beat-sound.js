/* Beat-head clicks on the Web Audio clock. No audio or chart data leaves this browser. */
'use strict';
(function (root) {
  const C = root.DCCore,
    TYPES = [
      ['clear', '清脆'],
      ['electric', '电波'],
      ['dull', '沉闷'],
      ['moderate', '适中'],
      ['wood', '木鱼'],
      ['rim', '边击'],
      ['clap', '拍手'],
      ['snap', '响指'],
      ['hat', '踩镲'],
      ['kick', '底鼓'],
      ['cowbell', '牛铃'],
      ['bell', '三角铁'],
      ['drop', '水滴'],
      ['pixel', '像素'],
    ],
    // 6.21.1 节拍音: the count-in is the last bar before beat 0, one click per beat (it was beats −8…−5,
    // shown as [-2,0,4]…[-2,3,4]). The same four beats in the editor, the 3D show and the playtest.
    COUNT_IN = [-4, -3, -2, -1];
  const dedupe = (beats, chart) => {
    const out = [];
    for (const beat of beats.sort((a, b) => a - b))
      if (!out.length || Math.abs(beat - out.at(-1).beat) > 1e-8)
        out.push({ beat, time: C.beatToTime(chart, beat) });
    return out;
  };
  /** 节拍音: the count-in, then (everyBeat) every whole beat up to the last note. */
  function metronome(chart, { everyBeat = false, from = null } = {}) {
    const records = root.DCUnits.records(chart),
      last = records.reduce((m, n) => Math.max(m, n.end ?? n.beat), 0),
      // the playtest of a range counts in before its own start (from: a beat)
      start = from === null ? 0 : Math.floor(from + 1e-6),
      beats = COUNT_IN.map((b) => start + b);
    if (everyBeat) for (let b = start; b <= Math.ceil(last); b++) beats.push(b);
    return dedupe(beats, chart);
  }
  /** 正解音: every tap or hold head once per moment (fake notes silent); holdTails adds the hold ends. */
  function answers(chart, { holdTails = false } = {}) {
    const beats = [];
    for (const n of root.DCUnits.records(chart)) {
      beats.push(n.beat);
      if (holdTails && n.end !== null && n.end > n.beat) beats.push(n.end);
    }
    return dedupe(beats, chart);
  }
  /** Before 6.21.1 the editor clicked the count-in and every note head with the one beat sound. */
  function events(chart) {
    return dedupe([...COUNT_IN, ...root.DCUnits.records(chart).map((n) => n.beat)], chart);
  }
  function onset(buffer) {
    let peak = 0;
    const width = Math.max(1, Math.round(buffer.sampleRate * 0.001)),
      energy = [];
    for (let i = 0; i < buffer.length; i += width) {
      let sum = 0,
        count = 0;
      for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
        const a = buffer.getChannelData(ch);
        for (let j = i; j < Math.min(i + width, a.length); j++) {
          sum += a[j] * a[j];
          count++;
        }
      }
      const rms = Math.sqrt(sum / Math.max(1, count));
      energy.push(rms);
      peak = Math.max(peak, rms);
    }
    if (peak < 1e-5) throw Error('音效接近静音，请换一个文件');
    const index = energy.findIndex((v, i) => v >= peak * 0.08 && (energy[i + 1] ?? v) >= peak * 0.04);
    return Math.round(((Math.max(0, index) * width) / buffer.sampleRate) * 1000);
  }
  function delay(p) {
    return (p.type === 'custom' ? Number(p.delay1Ms) || 0 : 0) + (Number(p.delay2Ms) || 0);
  }
  /* The percussive sounds: value at t seconds; r(t) is noise that is the same on every device. */
  const TAU = Math.PI * 2,
    sine = (hz, t) => Math.sin(TAU * hz * t),
    fade = (t, seconds) => Math.exp(-t / seconds),
    VOICES = {
      wood: [0.12, (t) => (0.8 * sine(820, t) + 0.35 * sine(1390, t) * fade(t, 0.008)) * fade(t, 0.022)],
      rim: [0.08, (t, r) => 0.75 * sine(1720, t) * fade(t, 0.009) + 0.45 * r * fade(t, 0.004)],
      // Three hands, a few milliseconds apart; the first one is on the beat.
      clap: [
        0.16,
        (t, r) => r * [0, 0.009, 0.019].reduce((v, d) => v + (t >= d ? fade(t - d, 0.011) : 0), 0) * 0.55,
      ],
      snap: [0.11, (t, r) => (0.6 * r + 0.55 * sine(2650, t)) * fade(t, 0.012)],
      hat: [0.07, (t, r) => 0.8 * r * fade(t, 0.013), true],
      kick: [0.2, (t) => Math.sin(TAU * (52 * t + 3.1 * (1 - fade(t, 0.028)))) * fade(t, 0.06)],
      cowbell: [
        0.2,
        (t) => (Math.sign(sine(562, t)) * 0.32 + Math.sign(sine(845, t)) * 0.32) * fade(t, 0.045),
      ],
      bell: [0.5, (t) => (0.5 * sine(3150, t) + 0.3 * sine(5230, t) + 0.2 * sine(7410, t)) * fade(t, 0.12)],
      drop: [0.12, (t) => Math.sin(TAU * (620 * t + 5200 * t * t)) * fade(t, 0.03)],
      pixel: [0.09, (t) => Math.sign(sine(t < 0.03 ? 988 : 1319, t)) * 0.42 * fade(t, 0.035)],
    };
  function percussion(ctx, [duration, voice, bright]) {
    const rate = ctx.sampleRate,
      buffer = ctx.createBuffer(1, Math.ceil(rate * duration), rate),
      data = buffer.getChannelData(0);
    let seed = 7919,
      last = 0;
    for (let i = 0; i < data.length; i++) {
      seed = (seed * 48271) % 2147483647;
      const white = (seed / 2147483647) * 2 - 1,
        noise = bright ? (white - last) * 0.7 : white,
        t = i / rate,
        // Ends in silence, so that the cut cannot click.
        tail = Math.min(1, (duration - t) / 0.006);
      last = white;
      data[i] = Math.max(-1, Math.min(1, voice(t, noise))) * Math.min(1, t / 0.0006) * tail * 0.75;
    }
    return buffer;
  }
  function builtin(ctx, type) {
    if (Object.hasOwn(VOICES, type)) return percussion(ctx, VOICES[type]);
    const duration = 0.09,
      buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * duration), ctx.sampleRate),
      data = buffer.getChannelData(0),
      hz = { clear: 2300, electric: 1250, dull: 220, moderate: 900 }[type] || 900;
    for (let i = 0; i < data.length; i++) {
      const t = i / ctx.sampleRate,
        phase = 2 * Math.PI * hz * t,
        attack = Math.min(1, t / 0.001),
        wave =
          type === 'electric'
            ? Math.tanh(3 * Math.sin(phase))
            : type === 'moderate'
              ? 0.75 * Math.sin(phase) + 0.25 * Math.sin(phase * 2.4)
              : Math.sin(phase);
      data[i] = wave * attack * Math.exp(-t / (type === 'dull' ? 0.021 : 0.012)) * 0.65;
    }
    return buffer;
  }
  class Player {
    constructor({ audio, output, timers = root }) {
      this.audio = audio;
      this.output = output;
      this.timers = timers;
      this.record = null;
      this.decoded = new WeakMap();
      this.builtins = new Map();
      this.voices = new Set();
      this.timer = null;
      this.queue = [];
      this.next = 0;
    }
    async decode(record) {
      if (!record?.data?.length) throw Error('请先上传节拍音效');
      if (record.data.length > 10 * 1024 * 1024) throw Error('节拍音文件不能超过 10 MB');
      let promise = this.decoded.get(record);
      if (!promise) {
        promise = this.audio()
          .decodeAudioData(record.data.slice().buffer)
          .then((buffer) => {
            if (!Number.isFinite(buffer.duration) || buffer.duration <= 0 || buffer.duration > 10)
              throw Error('节拍音长度须大于 0 且不超过 10 秒');
            return buffer;
          });
        this.decoded.set(record, promise);
        promise.catch(() => this.decoded.delete(record));
      }
      return promise;
    }
    async analyze(record) {
      return onset(await this.decode(record));
    }
    setRecord(record) {
      this.record = record || null;
    }
    async prepare(p) {
      if (p.type === 'custom') return this.decode(this.record);
      if (!this.builtins.has(p.type)) this.builtins.set(p.type, builtin(this.audio(), p.type));
      return this.builtins.get(p.type);
    }
    /** leadMs: silence at the start of an uploaded file that is skipped. */
    voice(buffer, when, volume, leadMs = 0) {
      const ctx = this.audio(),
        node = ctx.createBufferSource(),
        gain = ctx.createGain();
      node.buffer = buffer;
      gain.gain.value = volume / 100;
      node.connect(gain);
      gain.connect(this.output());
      const item = { node, gain };
      this.voices.add(item);
      node.onended = () => {
        this.voices.delete(item);
        node.disconnect();
        gain.disconnect();
      };
      node.start(Math.max(ctx.currentTime, when), Math.min(leadMs / 1000, buffer.duration / 2));
      return item;
    }
    async audition(p, record) {
      const ctx = this.audio();
      await ctx.resume();
      const buffer = p.type === 'custom' ? await this.decode(record || this.record) : await this.prepare(p);
      this.voice(buffer, ctx.currentTime + 0.04, p.volume);
    }
    /** times: [{ time }] to click at; without them every beat with a note, after the count-in. */
    start(chart, p, { epoch, position, rate, buffer, times }) {
      this.stop();
      if (!p.enabled || !(p.volume > 0)) return;
      this.queue = (times || events(chart))
        .filter((e) => e.time >= position - 1e-8)
        .map((e) => ({ ...e, when: epoch + (e.time - position) / rate - delay(p) / 1000 }));
      this.buffer = buffer;
      this.volume = p.volume;
      this.next = 0;
      this.pump();
      this.timer = this.timers.setInterval(() => this.pump(), 25);
    }
    pump() {
      const now = this.audio().currentTime;
      // 6.21.1: 0.4 s ahead (was 0.15): a busy moment right after ▶ no longer drops a count-in click; stop()
      // still silences everything already scheduled
      while (this.next < this.queue.length && this.queue[this.next].when <= now + 0.4) {
        const e = this.queue[this.next++];
        if (e.when >= now - 0.025) this.voice(this.buffer, e.when, this.volume);
      }
      if (this.next === this.queue.length && this.timer !== null) {
        this.timers.clearInterval(this.timer);
        this.timer = null;
      }
    }
    stop() {
      if (this.timer !== null) this.timers.clearInterval(this.timer);
      this.timer = null;
      this.queue = [];
      this.next = 0;
      for (const item of this.voices) {
        try {
          item.node.stop();
        } catch (e) {}
        item.node.disconnect();
        item.gain.disconnect();
      }
      this.voices.clear();
    }
  }
  root.DCBeatSound = { Player, TYPES, COUNT_IN, events, metronome, answers, onset, delay };
})(typeof window === 'undefined' ? globalThis : window);
