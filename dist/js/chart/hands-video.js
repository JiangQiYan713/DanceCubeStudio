/*
 * 6.21.4 演出视频: the 3D 演出 as an MP4, made on this device with WebCodecs (nothing is uploaded, no library).
 * Every frame is drawn at its own time, so a slow device takes longer but the video never stutters, and the
 * camera stays as it was when the export began. The song, the difficulty and the progress are drawn on it.
 *
 *   mp4(tracks)            the container: one video and one audio track, index in front of the data
 *   overlay(c, w, h, …)    the title bar with the progress
 *   render(options)        the whole export; resolves to a Blob
 *   panel(host, …)         the form under the stage
 */
(function (root) {
  'use strict';
  const RATE = 48000;

  /* ---- MP4 (ISO/IEC 14496-12, 14496-14, 14496-15; VP9 and Opus in ISOBMFF) ---- */
  const bytes = (...parts) => {
    const list = parts.flat(Infinity).map((p) => (typeof p === 'number' ? [p] : p)),
      out = new Uint8Array(list.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of list) {
      out.set(typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p, at);
      at += p.length;
    }
    return out;
  };
  const u8 = (n) => [n & 255],
    u16 = (n) => [(n >>> 8) & 255, n & 255],
    u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255],
    zero = (n) => new Uint8Array(n),
    // (numbers are single bytes; everything longer is an array, wrapped so that flat() keeps it whole)
    box = (type, ...parts) => {
      const body = bytes(...parts.map((p) => (Array.isArray(p) ? new Uint8Array(p) : p)));
      return bytes(new Uint8Array(u32(body.length + 8)), type, body);
    },
    full = (type, version, flags, ...parts) => box(type, u32(((version << 24) | flags) >>> 0), ...parts);
  const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(u32);

  function sampleEntry(t) {
    const d = t.description ? new Uint8Array(t.description) : null;
    if (t.kind === 'video') {
      const head = [
          ...[0, 0, 0, 0, 0, 0, 0, 1],
          ...new Array(16).fill(0),
          ...u16(t.width),
          ...u16(t.height),
          ...u32(0x480000),
          ...u32(0x480000),
          ...u32(0),
          ...u16(1),
          ...new Array(32).fill(0),
          ...u16(24),
          ...u16(0xffff),
        ],
        // BT.709, as the encoder is told
        colr = box('colr', 'nclx', u16(1), u16(1), u16(1), u8(t.fullRange ? 128 : 0));
      if (t.codec.startsWith('avc1')) return box('avc1', head, box('avcC', d), colr);
      const [, profile, level, depth] = t.codec.split('.').map(Number); // vp09.PP.LL.DD
      return box(
        'vp09',
        head,
        full('vpcC', 1, 0, u8(profile), u8(level), u8((depth << 4) | (1 << 1)), [1, 1, 1], u16(0)),
        colr,
      );
    }
    const head = [
      ...[0, 0, 0, 0, 0, 0, 0, 1],
      ...new Array(8).fill(0),
      ...u16(2),
      ...u16(16),
      ...u32(0),
      ...u32(RATE * 65536),
    ];
    if (t.codec === 'opus') {
      // OpusHead (little endian) → dOps (big endian)
      const skip = d?.length >= 12 ? d[10] | (d[11] << 8) : 312;
      return box('Opus', head, box('dOps', [0, 2], u16(skip), u32(RATE), u16(0), u8(0)));
    }
    const config = d || new Uint8Array([0x11, 0x90]), // AAC-LC, 48 kHz, stereo
      tag = (id, ...parts) => {
        const body = bytes(...parts.map((p) => (Array.isArray(p) ? new Uint8Array(p) : p)));
        return bytes(new Uint8Array([id, 0x80, 0x80, 0x80, body.length]), body);
      };
    return box(
      'mp4a',
      head,
      full(
        'esds',
        0,
        0,
        tag(
          3,
          u16(1),
          u8(0),
          tag(4, u8(0x40), u8(0x15), [0, 0, 0], u32(t.bitrate), u32(t.bitrate), tag(5, config)),
          tag(6, u8(2)),
        ),
      ),
    );
  }
  /** Runs of equal values as [count, value] pairs. */
  function runs(values) {
    const out = [];
    for (const v of values)
      if (out.length && out.at(-1)[1] === v) out.at(-1)[0]++;
      else out.push([1, v]);
    return out;
  }
  /**
   * tracks: { kind, codec, description, width, height, bitrate, scale (ticks per second),
   *           samples: [{ size, duration, offset (pts − dts, ticks), key }], data: Blob parts }.
   * Interleaved in pieces of about a second, so a player can start before the end has arrived.
   */
  function mp4(tracks) {
    const pieces = []; // { track, first, count, size, time }
    tracks.forEach((t, track) => {
      let ticks = 0,
        piece = null;
      t.samples.forEach((s, i) => {
        const time = ticks / t.scale;
        if (!piece || time - piece.time >= 1) {
          piece = { track, first: i, count: 0, size: 0, time };
          pieces.push(piece);
        }
        piece.count++;
        piece.size += s.size;
        ticks += s.duration;
      });
      t.seconds = ticks / t.scale;
    });
    pieces.sort((a, b) => a.time - b.time || a.track - b.track);
    const length = Math.max(...tracks.map((t) => t.seconds)),
      total = pieces.reduce((n, p) => n + p.size, 0);
    if (total > 0xfff00000) throw Error('视频超过 4 GB，请缩短范围或降低清晰度');
    const ftyp = box('ftyp', 'isom', u32(512), 'isom', 'iso2', 'mp41');
    const moov = (base) => {
      let at = base;
      for (const p of pieces) {
        p.at = at;
        at += p.size;
      }
      return box(
        'moov',
        full(
          'mvhd',
          0,
          0,
          u32(0),
          u32(0),
          u32(1000),
          u32(Math.round(length * 1000)),
          u32(0x10000),
          u16(0x100),
          zero(10),
          MATRIX,
          zero(24),
          u32(tracks.length + 1),
        ),
        ...tracks.map((t, i) => {
          const video = t.kind === 'video',
            mine = pieces.filter((p) => p.track === i),
            ticks = t.samples.reduce((n, s) => n + s.duration, 0),
            table = (list) => [...u32(list.length), ...list.flatMap(([a, b]) => [...u32(a), ...u32(b)])],
            chunks = runs(mine.map((p) => p.count));
          let chunk = 1;
          const perChunk = chunks.flatMap(([n, count]) => {
              const row = [...u32(chunk), ...u32(count), ...u32(1)];
              chunk += n;
              return row;
            }),
            keys = t.samples.flatMap((s, k) => (s.key ? u32(k + 1) : []));
          return box(
            'trak',
            full(
              'tkhd',
              0,
              3,
              u32(0),
              u32(0),
              u32(i + 1),
              u32(0),
              u32(Math.round(t.seconds * 1000)),
              zero(8),
              u16(0),
              u16(0),
              u16(video ? 0 : 0x100),
              u16(0),
              MATRIX,
              u32((t.width || 0) * 65536),
              u32((t.height || 0) * 65536),
            ),
            box(
              'mdia',
              full('mdhd', 0, 0, u32(0), u32(0), u32(t.scale), u32(ticks), u16(0x55c4), u16(0)),
              full('hdlr', 0, 0, u32(0), video ? 'vide' : 'soun', zero(12), 'DanceCube Studio', u8(0)),
              box(
                'minf',
                video ? full('vmhd', 0, 1, zero(8)) : full('smhd', 0, 0, zero(4)),
                box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))),
                box(
                  'stbl',
                  full('stsd', 0, 0, u32(1), sampleEntry(t)),
                  full('stts', 0, 0, table(runs(t.samples.map((s) => s.duration)))),
                  ...(t.samples.some((s) => s.offset)
                    ? [full('ctts', 1, 0, table(runs(t.samples.map((s) => s.offset))))]
                    : []),
                  ...(video ? [full('stss', 0, 0, u32(keys.length / 4), keys)] : []),
                  full('stsc', 0, 0, u32(chunks.length), perChunk),
                  full(
                    'stsz',
                    0,
                    0,
                    u32(0),
                    u32(t.samples.length),
                    t.samples.flatMap((s) => u32(s.size)),
                  ),
                  full(
                    'stco',
                    0,
                    0,
                    u32(mine.length),
                    mine.flatMap((p) => u32(p.at)),
                  ),
                ),
              ),
            ),
          );
        }),
      );
    };
    const head = ftyp.length + moov(0).length + 8, // (the size does not depend on the offsets)
      parts = [ftyp, moov(head), new Uint8Array(u32(total + 8)), bytes('mdat')],
      blobs = tracks.map((t) => new Blob(t.data)),
      at = tracks.map(() => 0);
    for (const p of pieces) {
      parts.push(blobs[p.track].slice(at[p.track], at[p.track] + p.size));
      at[p.track] += p.size;
    }
    return new Blob(parts, { type: 'video/mp4' });
  }
  /** Collects the output of an encoder as the samples of a track; data moves into Blobs, out of memory. */
  function collect(track) {
    let waiting = [],
      size = 0;
    Object.assign(track, { samples: [], data: [] });
    return {
      output(chunk, meta) {
        if (meta?.decoderConfig?.description && !track.description) {
          const d = meta.decoderConfig.description;
          track.description = ArrayBuffer.isView(d)
            ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice()
            : new Uint8Array(d).slice();
        }
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        waiting.push(data);
        size += data.length;
        if (size > 8 << 20) this.flush();
        track.samples.push({ size: data.length, time: chunk.timestamp, key: chunk.type === 'key' });
      },
      flush() {
        if (waiting.length) track.data.push(new Blob(waiting));
        waiting = [];
        size = 0;
      },
    };
  }

  /* ---- Encoders ---- */
  const even = (n) => Math.round(n / 2) * 2;
  async function videoConfig({ width, height, fps, bitrate }) {
    if (!root.VideoEncoder) return null;
    const big = width * height * fps > 1920 * 1080 * 31,
      codecs = big
        ? ['avc1.64002a', 'avc1.4d402a', 'avc1.42e02a', 'vp09.00.41.08']
        : ['avc1.640028', 'avc1.4d4028', 'avc1.42e028', 'vp09.00.40.08'];
    for (const codec of codecs) {
      const config = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        latencyMode: 'quality',
        ...(codec.startsWith('avc1') ? { avc: { format: 'avc' } } : {}),
      };
      try {
        if ((await root.VideoEncoder.isConfigSupported(config)).supported) return config;
      } catch {}
    }
    return null;
  }
  async function audioConfig() {
    if (!root.AudioEncoder) return null;
    for (const [codec, bitrate] of [
      ['mp4a.40.2', 192000],
      ['opus', 160000],
    ]) {
      const config = { codec, sampleRate: RATE, numberOfChannels: 2, bitrate };
      try {
        if ((await root.AudioEncoder.isConfigSupported(config)).supported) return config;
      } catch {}
    }
    return null;
  }
  const breathe = (() => {
    // (not setTimeout: a page in the background gets that only once a second)
    const channel = typeof MessageChannel === 'function' ? new MessageChannel() : null,
      waiting = [];
    if (channel) channel.port1.onmessage = () => waiting.shift()?.();
    channel?.port1.unref?.();
    return () =>
      new Promise((done) => {
        if (!channel) return setTimeout(done, 0);
        waiting.push(done);
        channel.port2.postMessage(0);
      });
  })();
  /** buffer: [left, right] Float32Arrays at 48 kHz → an audio track, starting `skip` samples in. */
  async function audioTrack(sound, config, { skip = 0, stopped = () => false } = {}) {
    const track = { kind: 'audio', codec: config.codec, bitrate: config.bitrate, scale: RATE },
      out = collect(track);
    let failed = null;
    const encoder = new root.AudioEncoder({
      output: (c, m) => out.output(c, m),
      error: (e) => (failed = e),
    });
    try {
      encoder.configure(config);
      const [left, right] = sound,
        block = 4800;
      for (let at = skip; at < left.length; at += block) {
        if (failed) throw failed;
        if (stopped()) return null;
        const n = Math.min(block, left.length - at),
          data = new Float32Array(n * 2);
        data.set(left.subarray(at, at + n));
        data.set(right.subarray(at, at + n), n);
        const piece = new root.AudioData({
          format: 'f32-planar',
          sampleRate: RATE,
          numberOfFrames: n,
          numberOfChannels: 2,
          timestamp: Math.round(((at - skip) / RATE) * 1e6),
          data,
        });
        encoder.encode(piece);
        piece.close();
        if (encoder.encodeQueueSize > 40) while (encoder.encodeQueueSize > 10 && !failed) await breathe();
      }
      await encoder.flush();
      if (failed) throw failed;
    } finally {
      if (encoder.state !== 'closed') encoder.close();
    }
    out.flush();
    const size = config.codec === 'opus' ? 960 : 1024;
    for (const s of track.samples) Object.assign(s, { duration: size, offset: 0, key: true });
    return track;
  }
  /*
   * Encoders put some samples of silence in front (AAC mostly 1024–2112, 20–45 ms), which players do not
   * always take off again: too much in a video about timing. So a click is encoded and put in a file once,
   * decoded the way a player does it, and what it is late by is left out of the real sound's beginning.
   */
  let latency = null;
  function encoderDelay(config) {
    latency ||= (async () => {
      const at = 9600,
        left = new Float32Array(RATE / 2);
      for (let i = 0; i < 480; i++) left[at + i] = Math.sin(i / 4) * Math.exp(-i / 120) * 0.9;
      const track = await audioTrack([left, left], config),
        data = await mp4([track]).arrayBuffer(),
        ctx = new root.OfflineAudioContext(2, 64, RATE),
        heard = (await ctx.decodeAudioData(data)).getChannelData(0),
        top = heard.reduce((m, v) => Math.max(m, Math.abs(v)), 0),
        found = heard.findIndex((v) => Math.abs(v) > top * 0.3),
        meant = left.findIndex((v) => Math.abs(v) > 0.27),
        late = found - meant;
      return top > 0.1 && late > 0 && late < 5000 ? late : 0;
    })().catch(() => 0);
    return latency;
  }

  /* ---- What is written on the picture ---- */
  const clock = (t) => {
    const s = Math.floor(Math.abs(t));
    return (t < 0 ? '−' : '') + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  };
  function shorten(c, value, max) {
    const letters = [...String(value)];
    if ((c.measureText(value)?.width || 0) <= max) return String(value);
    while (letters.length > 1 && c.measureText(letters.join('') + '…').width > max) letters.pop();
    return letters.join('') + '…';
  }
  /** info: { title, artist, level, tier, color, name, creator, cover }; song: { from, to } of the whole. */
  function overlay(c, w, h, info, t, song) {
    const M = 28,
      S = 84,
      base = h - M,
      top = base - 34 - S,
      left = info.cover ? M + S + 18 : M;
    c.save();
    c.textBaseline = 'alphabetic';
    c.textAlign = 'left';
    const shade = c.createLinearGradient(0, top - 70, 0, h);
    shade.addColorStop(0, 'rgba(8,9,18,0)');
    shade.addColorStop(0.45, 'rgba(8,9,18,0.72)');
    shade.addColorStop(1, 'rgba(8,9,18,0.92)');
    c.fillStyle = shade;
    c.fillRect(0, top - 70, w, h - top + 70);
    const round = (x, y, bw, bh, r) => {
      c.beginPath();
      if (c.roundRect) c.roundRect(x, y, Math.max(0, bw), bh, r);
      else c.rect(x, y, Math.max(0, bw), bh);
    };
    if (info.cover) {
      const { width, height } = info.cover,
        side = Math.min(width, height);
      c.save();
      round(M, top, S, S, 12);
      c.clip();
      c.drawImage(info.cover, (width - side) / 2, (height - side) / 2, side, side, M, top, S, S);
      c.restore();
    }
    const chip = `${info.tier} ${info.level}`,
      max = w - left - M;
    c.fillStyle = '#fff';
    c.font = '750 30px system-ui, sans-serif';
    c.fillText(shorten(c, info.title, max), left, top + 27);
    c.font = '18px system-ui, sans-serif';
    c.fillStyle = 'rgba(255,255,255,0.75)';
    if (info.artist) c.fillText(shorten(c, info.artist, max), left, top + 52);
    c.font = '750 17px system-ui, sans-serif';
    const cw = c.measureText(chip).width + 22;
    round(left, top + 60, cw, 26, 8);
    c.fillStyle = info.color;
    c.fill();
    c.fillStyle = '#fff';
    c.fillText(chip, left + 11, top + 79);
    c.font = '17px system-ui, sans-serif';
    c.fillStyle = 'rgba(255,255,255,0.8)';
    const more = [info.name, info.creator && '谱师 ' + info.creator].filter(Boolean).join(' · ');
    c.fillText(shorten(c, more, max - cw - 12), left + cw + 12, top + 79);
    // Progress over the whole chart, with the time before and the length behind it.
    c.font = '650 17px system-ui, sans-serif';
    c.fillStyle = '#fff';
    const share = Math.max(0, Math.min(1, (t - song.from) / (song.to - song.from))),
      x0 = M + 58,
      x1 = w - M - 58;
    c.fillText(clock(t), M, base);
    c.textAlign = 'right';
    c.fillText(clock(song.to), w - M, base);
    round(x0, base - 11, x1 - x0, 8, 4);
    c.fillStyle = 'rgba(255,255,255,0.2)';
    c.fill();
    const fill = c.createLinearGradient(x0, 0, x1, 0);
    fill.addColorStop(0, '#b48cff');
    fill.addColorStop(1, '#ff7ac8');
    round(x0, base - 11, (x1 - x0) * share, 8, 4);
    c.fillStyle = fill;
    c.fill();
    c.beginPath();
    c.arc(x0 + (x1 - x0) * share, base - 7, 7, 0, Math.PI * 2);
    c.fillStyle = '#fff';
    c.fill();
    c.textAlign = 'center';
    c.font = '600 13px system-ui, sans-serif';
    c.fillStyle = 'rgba(255,255,255,0.45)';
    c.fillText('DanceCube Studio · 3D 演出', w / 2, 22);
    c.restore();
  }
  /** Size in pixels, and the units the picture is laid out in (720 on the short side). */
  function size(shape, lines) {
    const long = even((lines * 16) / 9),
      ratio = lines / 720;
    return shape === 'portrait'
      ? { width: lines, height: long, w: 720, h: 1280, ratio }
      : { width: long, height: lines, w: 1280, h: 720, ratio };
  }
  const bitrateOf = (lines, fps, seconds) =>
    // The Android app hands over files of up to 512 MB.
    Math.min(
      { 1080: 9e6, 720: 5e6 }[lines] * (fps > 30 ? 1.4 : 1),
      root.DC_ANDROID ? (460 * 8e6) / Math.max(1, seconds) - 2e5 : Infinity,
    );
  function frameOf(stage, c, dim, camera, info, song, t) {
    stage.renderTo(c, t, { ...dim, camera });
    overlay(c, dim.w, dim.h, info, t, song);
  }

  /**
   * stage: DCHandsStage; canvas: where frames are drawn (it shows the export going on); from / to: chart
   * seconds. progress(share, what). signal stops it. Resolves to { blob, silent, codec }.
   */
  async function render({
    stage,
    canvas,
    info,
    shape = 'landscape',
    lines = 1080,
    fps = 60,
    from = stage.begin,
    to = stage.duration,
    sound = true,
    camera = stage.camera,
    progress = () => {},
    signal,
  }) {
    const dim = size(shape, lines),
      stopped = () => !!signal?.aborted,
      halt = () => {
        if (stopped()) throw new DOMException('已停止导出', 'AbortError');
      },
      bitrate = bitrateOf(lines, fps, to - from),
      config = await videoConfig({ width: dim.width, height: dim.height, fps, bitrate });
    if (!config) throw Error('当前浏览器不能编码视频，请使用新版 Chrome、Edge、安卓应用或 Windows 客户端');
    const tracks = [];
    let silent = !sound;
    if (sound) {
      progress(0, '混合声音');
      const audio = await audioConfig(),
        mixed = audio && (await stage.soundtrack(from, to, RATE));
      halt();
      if (mixed) {
        const pcm = [mixed.getChannelData(0), mixed.getChannelData(1)],
          tail = Math.min(RATE * 0.6, mixed.length);
        for (const ch of pcm) for (let i = 0; i < tail; i++) ch[ch.length - 1 - i] *= i / tail; // the music fades out at the end
        progress(0.02, '编码声音');
        const track = await audioTrack(pcm, audio, { skip: await encoderDelay(audio), stopped });
        halt();
        tracks.push(track);
      } else silent = true;
    }
    canvas.width = dim.width;
    canvas.height = dim.height;
    const c = canvas.getContext('2d', { alpha: false }),
      song = { from: stage.begin, to: stage.duration },
      video = {
        kind: 'video',
        codec: config.codec,
        width: dim.width,
        height: dim.height,
        bitrate,
        scale: fps * 1000,
      },
      out = collect(video),
      count = Math.max(1, Math.round((to - from) * fps));
    let failed = null;
    const encoder = new root.VideoEncoder({
      output: (chunk, meta) => {
        if (meta?.decoderConfig?.colorSpace) video.fullRange = !!meta.decoderConfig.colorSpace.fullRange;
        out.output(chunk, meta);
      },
      error: (e) => (failed = e),
    });
    try {
      encoder.configure(config);
      for (let i = 0; i < count; i++) {
        halt();
        if (failed) throw failed;
        frameOf(stage, c, dim, camera, info, song, from + i / fps);
        const frame = new root.VideoFrame(canvas, {
          timestamp: Math.round((i * 1e6) / fps),
          duration: Math.round(1e6 / fps),
        });
        encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
        frame.close();
        while (encoder.encodeQueueSize > 4 && !failed && !stopped()) await breathe();
        if (i % 2 === 0) await breathe();
        progress(0.04 + (0.95 * (i + 1)) / count, '绘制画面');
      }
      await encoder.flush();
      if (failed) throw failed;
      halt();
    } finally {
      if (encoder.state !== 'closed') encoder.close();
    }
    out.flush();
    // Decoding order is the order they came in; a frame shown later than that gets the difference.
    video.samples.forEach((s, i) => {
      s.duration = 1000;
      s.offset = Math.round((s.time * fps) / 1e6) * 1000 - i * 1000;
    });
    progress(0.995, '写入文件');
    return { blob: mp4([video, ...tracks]), silent, codec: config.codec };
  }

  /* ---- The form under the stage ---- */
  const seconds = (s) =>
    s >= 60 ? `${Math.floor(s / 60)} 分 ${Math.round(s % 60)} 秒` : `${Math.max(1, Math.round(s))} 秒`;
  /** host: the element it goes into; h: { info(), download(blob, name), toast(text) }. Returns { close }. */
  function panel(host, stage, h, onClose = () => {}) {
    const box = document.createElement('section');
    box.className = 'hands-export';
    box.setAttribute('aria-label', '导出演出视频');
    const whole = stage.duration - stage.begin;
    box.innerHTML = `<div class="hands-export-head"><h4>导出演出视频</h4><button type="button" id="handsExportClose" aria-label="关闭导出">×</button></div><canvas id="handsExportCanvas" role="img" aria-label="导出画面预览"></canvas><fieldset id="handsExportForm"><label>画面<select id="handsExportShape"><option value="landscape">横屏 16:9</option><option value="portrait">竖屏 9:16</option></select></label><label>清晰度<select id="handsExportLines"><option value="1080">1080p</option><option value="720">720p</option></select></label><label>帧率<select id="handsExportFps"><option value="60">60 帧</option><option value="30">30 帧</option></select></label><label>范围<select id="handsExportRange"><option value="all">整首</option><option value="part">自选片段</option></select></label><label class="hands-export-part" hidden>开始（秒）<input id="handsExportFrom" type="number" step="0.1" min="${stage.begin.toFixed(1)}" max="${stage.duration.toFixed(1)}"></label><label class="hands-export-part" hidden>结束（秒）<input id="handsExportTo" type="number" step="0.1" min="${stage.begin.toFixed(1)}" max="${stage.duration.toFixed(1)}"></label><label class="hands-export-check"><input id="handsExportSound" type="checkbox" checked>包含声音（音乐、正解音、节拍音）</label></fieldset><p class="field-hint" id="handsExportHint" role="status"></p><progress id="handsExportBar" max="1" value="0" hidden></progress><div class="modal-actions"><button type="button" id="handsExportStart" class="primary">开始导出</button><button type="button" id="handsExportStop" hidden>停止</button></div>`;
    host.append(box);
    const $ = (id) => box.querySelector('#' + id),
      canvas = $('handsExportCanvas'),
      song = { from: stage.begin, to: stage.duration };
    let info = null,
      job = null,
      shown = '',
      timer = 0,
      lock = null;
    const options = () => {
      const part = $('handsExportRange').value === 'part',
        clampTo = (v, d) => Math.max(stage.begin, Math.min(stage.duration, Number.isFinite(v) ? v : d));
      return {
        shape: $('handsExportShape').value,
        lines: +$('handsExportLines').value,
        fps: +$('handsExportFps').value,
        from: part ? clampTo($('handsExportFrom').valueAsNumber, stage.begin) : stage.begin,
        to: part ? clampTo($('handsExportTo').valueAsNumber, stage.duration) : stage.duration,
        sound: $('handsExportSound').checked,
      };
    };
    function hint() {
      const o = options(),
        length = o.to - o.from,
        megabytes = ((bitrateOf(o.lines, o.fps, length) + 2e5) * length) / 8e6;
      $('handsExportStart').disabled = !(length >= 0.5);
      $('handsExportHint').textContent =
        length >= 0.5
          ? `视角固定为现在的画面（先转动或缩放上面的演出来调整）。时长 ${seconds(length)}，文件最大约 ${Math.max(1, Math.round(megabytes))} MB。只在本机生成，不上传。`
          : '结束时间要比开始时间晚至少 0.5 秒。';
    }
    /* The preview follows the camera, the position and the form until the export begins. */
    function preview() {
      if (job || !info || !box.isConnected) return;
      const o = options(),
        key = JSON.stringify([o.shape, stage.camera, Math.round(stage.time * 4)]);
      if (key === shown) return;
      shown = key;
      const dim = size(o.shape, 720);
      canvas.width = dim.width;
      canvas.height = dim.height;
      canvas.dataset.shape = o.shape;
      frameOf(
        stage,
        canvas.getContext('2d', { alpha: false }),
        dim,
        stage.camera,
        info,
        song,
        Math.min(stage.time, stage.duration),
      );
    }
    async function start() {
      if (job || !info) return;
      const o = options(),
        abort = (job = new AbortController()),
        began = performance.now();
      stage.pause();
      host.classList.add('exporting'); // the stage's own controls rest meanwhile
      for (const id of ['handsPlay', 'handsSeek', 'handsSpeed']) {
        const el = document.getElementById(id);
        if (el) el.disabled = true;
      }
      $('handsExportForm').disabled = true;
      $('handsExportStart').hidden = true;
      $('handsExportStop').hidden = $('handsExportBar').hidden = false;
      canvas.dataset.shape = o.shape;
      lock = await root.navigator?.wakeLock?.request?.('screen').catch(() => null);
      let note = '',
        said = 0;
      try {
        const done = await render({
          stage,
          canvas,
          info,
          ...o,
          signal: abort.signal,
          progress(k, what) {
            const now = performance.now();
            if (now - said < 200 && k < 0.99) return;
            said = now;
            $('handsExportBar').value = k;
            const left = ((now - began) / 1000) * (1 / Math.max(0.05, k) - 1);
            $('handsExportHint').textContent =
              `${what} ${Math.floor(k * 100)}%${k > 0.06 ? ` · 还需约 ${seconds(left)}` : ''}。请保持这个页面打开。`;
          },
        });
        const name =
          `${info.title} ${info.tier}${info.level} 3D演出.mp4`.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_') ||
          '3D演出.mp4';
        h.download(done.blob, name);
        note = `导出完成：${(done.blob.size / 1e6).toFixed(1)} MB，用时 ${seconds((performance.now() - began) / 1000)}。${done.silent && o.sound ? '当前设备不能编码声音，或这首歌没有声音，视频是静音的。' : ''}`;
      } catch (e) {
        note = e.name === 'AbortError' ? '已停止导出。' : '导出失败：' + e.message;
      }
      lock?.release?.().catch?.(() => {});
      job = null;
      if (!box.isConnected) return;
      host.classList.remove('exporting');
      for (const id of ['handsPlay', 'handsSeek', 'handsSpeed']) {
        const el = document.getElementById(id);
        if (el) el.disabled = false;
      }
      $('handsExportForm').disabled = false;
      $('handsExportStart').hidden = false;
      $('handsExportStop').hidden = $('handsExportBar').hidden = true;
      $('handsExportHint').textContent = note;
      shown = '';
    }
    function close() {
      job?.abort();
      clearInterval(timer);
      host.classList.remove('exporting');
      for (const id of ['handsPlay', 'handsSeek', 'handsSpeed']) {
        const el = document.getElementById(id);
        if (el) el.disabled = false;
      }
      box.remove();
      onClose();
    }
    $('handsExportRange').onchange = () => {
      const part = $('handsExportRange').value === 'part';
      for (const el of box.querySelectorAll('.hands-export-part')) el.hidden = !part;
      if (part && !$('handsExportFrom').value) {
        const at = Math.max(stage.begin, Math.min(stage.time, stage.duration - 1));
        $('handsExportFrom').value = at.toFixed(1);
        $('handsExportTo').value = Math.min(stage.duration, at + 30).toFixed(1);
      }
    };
    $('handsExportForm').addEventListener('input', () => {
      hint();
      preview();
    });
    $('handsExportStart').onclick = start;
    $('handsExportStop').onclick = () => job?.abort();
    $('handsExportClose').onclick = close;
    if (whole > 0 && root.DC_ANDROID) $('handsExportFps').value = '30';
    hint();
    Promise.resolve(h.info())
      .catch(() => null)
      .then((x) => {
        info = x || { title: '未命名歌曲', artist: '', tier: '', level: '', color: '#666', name: '' };
        preview();
      });
    timer = setInterval(preview, 250);
    return { close };
  }
  root.DCHandsVideo = {
    mp4,
    overlay,
    size,
    render,
    panel,
    videoConfig,
    audioConfig,
    audioTrack,
    encoderDelay,
  };
})(typeof window === 'undefined' ? globalThis : window);
