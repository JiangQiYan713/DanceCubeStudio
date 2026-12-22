/*
 * Audio analysis cache, 6.11.0.
 *
 * 'analysis:<audio>:<crc>:<bpm>' holds one analysis; the per-frame values are packed into Float32Arrays
 * (about half the size of the plain objects). 'analysis-index' keeps key → { bytes, used }. The cache has
 * a size limit (localStorage 'dc-studio-analysis-cache-mb', default 300 MB): a new analysis pushes out the ones used
 * longest ago. Analyses saved before 6.11.0 are packed and counted at the first start (adopt).
 */
'use strict';
const DCAnalysisCache = (() => {
  const PREFIX = 'analysis:',
    INDEX = 'analysis-index';
  let index = null,
    indexTimer = 0;
  const LIMIT_KEY = 'dc-studio-analysis-cache-mb';
  function limitMB() {
    try {
      return Math.max(50, Number(localStorage.getItem(LIMIT_KEY)) || 300);
    } catch {
      return 300;
    }
  }
  function setLimitMB(value) {
    try {
      localStorage.setItem(LIMIT_KEY, String(Math.max(50, Number(value) || 300)));
    } catch {}
  }
  const limit = () => limitMB() * 1048576;
  async function load() {
    if (!index) index = (await DCStore.get(INDEX).catch(() => null)) || {};
    return index;
  }
  function saveIndexSoon() {
    clearTimeout(indexTimer);
    indexTimer = setTimeout(() => DCStore.write({ put: [[INDEX, index]] }).catch(() => {}), 2000);
  }
  function pack(a) {
    if (a.packed || !Array.isArray(a.frames)) return a;
    const n = a.frames.length,
      B = a.frames[0]?.bands?.length || 24,
      bands = new Float32Array(n * B),
      bandFlux = new Float32Array(n * B),
      scalars = new Float32Array(n * 5);
    a.frames.forEach((f, i) => {
      bands.set(f.bands, i * B);
      bandFlux.set(f.bandFlux, i * B);
      scalars.set([f.rms, f.peak, f.db, f.flux, f.onset || 0], i * 5);
    });
    const { frames: _frames, ...rest } = a;
    return { ...rest, packed: 1, frameCount: n, bandCount: B, bands, bandFlux, scalars };
  }
  function unpack(p) {
    if (!p?.packed) return p;
    const { packed: _p, frameCount: n, bandCount: B, bands, bandFlux, scalars, ...rest } = p,
      frames = new Array(n);
    for (let i = 0; i < n; i++)
      frames[i] = {
        bandFlux: Array.from(bandFlux.subarray(i * B, i * B + B)),
        rms: scalars[i * 5],
        peak: scalars[i * 5 + 1],
        db: scalars[i * 5 + 2],
        bands: Array.from(bands.subarray(i * B, i * B + B)),
        flux: scalars[i * 5 + 3],
        onset: scalars[i * 5 + 4],
      };
    return { ...rest, frames };
  }
  /** Bytes a packed analysis takes, near enough. */
  function bytes(p) {
    let n = 2048;
    for (const v of [p.bands, p.bandFlux, p.scalars]) n += v?.byteLength || 0;
    for (const b of p.novelty?.bands || []) n += b?.byteLength || (b?.length || 0) * 8;
    n += (p.onsetTimes?.length || 0) * 24 + JSON.stringify(p.sections || []).length;
    return n;
  }
  async function get(key) {
    const v = await DCStore.get(PREFIX + key).catch(() => null);
    if (!v) return null;
    await load();
    index[key] = { bytes: index[key]?.bytes ?? bytes(pack(v)), used: Date.now() };
    saveIndexSoon();
    return unpack(v);
  }
  /** Stores an analysis, first pushing out the least recently used ones beyond the limit. */
  async function put(key, analysis) {
    await load();
    const p = pack(analysis),
      size = bytes(p),
      del = [];
    let total = Object.entries(index).reduce((s, [k, e]) => (k === key ? s : s + (e.bytes || 0)), 0);
    const oldest = Object.entries(index)
      .filter(([k]) => k !== key)
      .sort((a, b) => (a[1].used || 0) - (b[1].used || 0));
    while (total + size > limit() && oldest.length) {
      const [k, e] = oldest.shift();
      del.push(PREFIX + k);
      delete index[k];
      total -= e.bytes || 0;
    }
    index[key] = { bytes: size, used: Date.now() };
    clearTimeout(indexTimer);
    await DCStore.write({
      put: [
        [PREFIX + key, p],
        [INDEX, index],
      ],
      del,
    });
    return del.length;
  }
  /** Drops analyses whose key starts with one of the prefixes ('analysis:' included or not). */
  async function forget(prefixes, alsoRecords = false) {
    await load();
    const bare = prefixes.map((p) => (p.startsWith(PREFIX) ? p.slice(PREFIX.length) : p));
    for (const k of Object.keys(index)) if (bare.some((p) => k.startsWith(p))) delete index[k];
    await DCStore.write({
      put: [[INDEX, index]],
      prefixes: alsoRecords ? bare.map((p) => PREFIX + p) : [],
    });
  }
  async function clear() {
    index = {};
    await DCStore.write({ put: [[INDEX, index]], prefixes: [PREFIX] });
  }
  /** Brings the cache back under its limit (after the limit was lowered). */
  async function enforce() {
    await load();
    const oldest = Object.entries(index).sort((a, b) => (a[1].used || 0) - (b[1].used || 0)),
      del = [];
    let total = oldest.reduce((s, [, e]) => s + (e.bytes || 0), 0);
    while (total > limit() && oldest.length) {
      const [k, e] = oldest.shift();
      del.push(PREFIX + k);
      delete index[k];
      total -= e.bytes || 0;
    }
    await DCStore.write({ put: [[INDEX, index]], del });
    return del.length;
  }
  /** Analyses saved before 6.11.0: packed and counted one at a time, as if used long ago. */
  async function adopt() {
    await load();
    const keys = (await DCStore.keys(PREFIX)).map((k) => k.slice(PREFIX.length)).filter((k) => !index[k]);
    for (const k of keys) {
      const v = await DCStore.get(PREFIX + k).catch(() => null);
      if (!v) continue;
      const p = pack(v);
      index[k] = { bytes: bytes(p), used: 0 };
      await DCStore.write({
        put: [
          [PREFIX + k, p],
          [INDEX, index],
        ],
      }).catch(() => {});
    }
    if (keys.length) await enforce();
    return keys.length;
  }
  async function entries() {
    await load();
    return Object.entries(index).map(([key, e]) => ({ key, bytes: e.bytes || 0, used: e.used || 0 }));
  }
  return { get, put, forget, clear, enforce, adopt, entries, pack, unpack, limit, limitMB, setLimitMB };
})();
window.DCAnalysisCache = DCAnalysisCache;
