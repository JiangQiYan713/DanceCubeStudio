'use strict';
/* 6.21.4: play records on the difficulties, 直接结算, the video of the 3D 演出 (container and overlay). */
const assert = require('assert/strict'),
  fs = require('fs'),
  path = require('path'),
  vm = require('vm'),
  distFile = require('./dist-file.cjs'),
  file = distFile;
const store = {},
  ctx = {
    console,
    Blob,
    TextEncoder,
    MessageChannel,
    setTimeout,
    localStorage: {
      getItem: (k) => store[k] ?? null,
      setItem: (k, v) => (store[k] = String(v)),
    },
  };
ctx.window = ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of ['core', 'units', 'play-core', 'play-results', 'hands-video'])
  vm.runInContext(fs.readFileSync(file(f), 'utf8'), ctx);
const R = ctx.DCPlayResults,
  V = ctx.DCHandsVideo;

// Records of a difficulty
{
  const note = (beat) => ({ lane: 0, beat, end: null }),
    chart = { id: 'c', bpm: 120, notes: [note(1), note(2)] },
    key = (mode, ch = chart) => R.bestKey({ songId: 's', chartId: 'c', chart: ch, mode }),
    all = {
      [key('standard')]: { score: 950, completion: 0.95, miss: 1, clear: 'FC' },
      [key('advanced')]: { score: 990, completion: 0.99, miss: 1, clear: null },
      [key('custom')]: { score: 1000, completion: 1, miss: 0, clear: 'AP' },
    },
    best = R.summary('s', chart, all);
  assert.equal(best.score, 990);
  assert.equal(best.rank, 'SSS');
  assert.equal(best.clear, 'FC', 'a full combo counts although another play scored more');
  assert.equal(R.summary('s', { ...chart, notes: [note(1), note(3)] }, all), null, 'other notes');
  assert.equal(R.summary('other', chart, all), null);
  assert.equal(R.clearOf({ miss: 0, completion: 1 }), 'AP', 'records from before');
  assert.equal(R.clearOf({ miss: 0, completion: 0.9 }), 'FC');
  assert.equal(R.clearOf({ miss: 2, completion: 0.9 }), null);
}

// MP4: the index points at the data
(async () => {
  const sample = (n, extra) => ({ size: n, offset: 0, key: true, ...extra }),
    video = {
      kind: 'video',
      codec: 'avc1.640028',
      description: new Uint8Array([1, 100, 0, 40]),
      width: 1920,
      height: 1080,
      scale: 60000,
      samples: Array.from({ length: 150 }, (_, i) => sample(10, { duration: 1000, key: i % 120 === 0 })),
      data: [new Uint8Array(1500).map((_, i) => 1 + Math.floor(i / 10))],
    },
    audio = {
      kind: 'audio',
      codec: 'mp4a.40.2',
      bitrate: 192000,
      scale: 48000,
      samples: Array.from({ length: 118 }, () => sample(4, { duration: 1024 })),
      data: [new Uint8Array(472).fill(200)],
    },
    out = Buffer.from(await V.mp4([video, audio]).arrayBuffer()),
    boxes = (from, to) => {
      const list = [];
      for (let at = from; at < to;) {
        const size = out.readUInt32BE(at);
        assert(size >= 8 && at + size <= to, 'box size');
        list.push({ type: out.toString('latin1', at + 4, at + 8), at: at + 8, end: at + size });
        at += size;
      }
      return list;
    },
    inside = (box, ...names) =>
      names.reduce((b, name) => boxes(b.at, b.end).find((x) => x.type === name), box),
    top = boxes(0, out.length);
  assert.deepEqual(
    top.map((b) => b.type),
    ['ftyp', 'moov', 'mdat'],
  );
  const mvhd = inside(top[1], 'mvhd');
  assert.equal(out.readUInt32BE(mvhd.at + 16), 2517, 'length in ms: the longer track');
  const traks = boxes(top[1].at, top[1].end).filter((b) => b.type === 'trak');
  assert.equal(traks.length, 2);
  const table = (trak, name) => inside(trak, 'mdia', 'minf', 'stbl', name);
  for (const [trak, first] of [
    [traks[0], [1, 61, 121]],
    [traks[1], [200, 200, 200]],
  ]) {
    const stco = table(trak, 'stco'),
      n = out.readUInt32BE(stco.at + 4);
    assert.equal(n, 3, 'one piece a second');
    for (let i = 0; i < n; i++) {
      const at = out.readUInt32BE(stco.at + 8 + i * 4);
      assert(at >= top[2].at && at < top[2].end);
      assert.equal(out[at], first[i]);
    }
  }
  const stss = table(traks[0], 'stss');
  assert.deepEqual(
    [4, 8, 12].map((o) => out.readUInt32BE(stss.at + o)),
    [2, 1, 121],
  );
  assert(!table(traks[0], 'ctts') && !table(traks[1], 'stss'));
  assert.equal(out.readUInt32BE(table(traks[1], 'stsz').at + 8), 118);

  // What is written on every frame
  const written = [],
    bars = [],
    c = new Proxy(
      { measureText: (s) => ({ width: String(s).length * 10 }) },
      {
        get: (o, k) =>
          o[k] ||
          (k === 'createLinearGradient'
            ? () => ({ addColorStop() {} })
            : k === 'fillText'
              ? (s) => written.push(s)
              : k === 'roundRect'
                ? (x, y, w, h) => h === 8 && bars.push(w)
                : () => {}),
        set: () => true,
      },
    ),
    info = {
      title: '歌'.repeat(300),
      artist: '艺术家',
      tier: '传奇',
      level: '17',
      name: 'EX',
      creator: '谱师名',
    };
  V.overlay(c, 1280, 720, info, 60, { from: 0, to: 240 });
  assert(written.includes('1:00') && written.includes('4:00') && written.includes('传奇 17'));
  assert(written.includes('艺术家') && written.includes('EX · 谱师 谱师名'));
  assert(written.some((s) => s.startsWith('歌歌') && s.endsWith('…') && s.length < 130));
  assert.equal(bars[1] / bars[0], 0.25, 'progress');
  assert.deepEqual(
    { ...V.size('landscape', 1080) },
    { width: 1920, height: 1080, w: 1280, h: 720, ratio: 1.5 },
  );
  assert.deepEqual({ ...V.size('portrait', 720) }, { width: 720, height: 1280, w: 720, h: 1280, ratio: 1 });

  // 直接结算: once every note is judged
  const P = ctx.DCPlayCore,
    engine = new P.Engine(
      P.prepare(
        ctx.DCCore.validateChart({
          bpm: 60,
          offset: 0,
          notes: [
            { id: 'a', lane: 0, beat: 1 },
            { id: 'b', lane: 1, beat: 2 },
          ],
        }),
        { duration: 20 },
      ),
    );
  engine.setHeld(0, true, 1);
  engine.setHeld(0, false, 1.05);
  assert(!engine.settled, 'one note to go');
  engine.advance(2.05);
  assert(!engine.settled, 'the last note can still be hit');
  engine.advance(3);
  assert(engine.settled, 'missed: nothing is left to judge');
  const lab = fs.readFileSync(file('play-lab'), 'utf8');
  assert(/engine\.settled/.test(lab) && /id="playSkip"/.test(lab));
  const optional = fs.readFileSync(path.join(__dirname, '../dist/app/optional.js'), 'utf8');
  assert(optional.includes("'js/chart/hands-video.js'"));
  console.log('PASS 6.21.4: records on the difficulties, MP4 structure, overlay, direct results.');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
