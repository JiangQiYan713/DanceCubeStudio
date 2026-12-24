/*
 * Song covers as thumbnails (6.13.0). Lists (本地歌曲库, the editor's song list, 试玩, 整理歌曲) used to read
 * every song's full picture into memory, often a megabyte or more each: with hundreds of songs, opening the
 * library could take seconds and on a phone end the app. Now each cover is made once into a 256 px square
 * JPEG of a few dozen kilobytes, kept in IndexedDB as 'thumb:<file>' with the checksum of its picture, and
 * only thumbnails are held in memory (the most recent 400).
 *
 * Lists draw slot(item) and call watch(list): a slot is filled when it comes near the screen, so a list
 * of a thousand songs reads only the covers in view. url(item) answers at once with the thumbnail's
 * address, or '' while it is read or made in the background (two at a time); when it is ready, every
 * element marked data-cover-of="<song id>" gets the picture.
 */
'use strict';
const DCCovers = (() => {
  const PREFIX = 'thumb:',
    SIZE = 256,
    KEEP = 400,
    urls = new Map(), // file key → { crc, url }
    waiting = new Map(), // file key → promise
    queue = [],
    listeners = new Set();
  let running = 0;

  /** The picture file of a song: { key, value } of its first difficulty's background, or null. */
  function fileOf(item) {
    const ch = item.charts.find((c) => c.id === item.activeChartId) || item.charts[0];
    if (!ch?.backgroundName) return null;
    return DCLocalLibrary.resolve(item, ch, ch.backgroundName, session.songs, assets)[0] || null;
  }
  function remember(key, crc, url) {
    const old = urls.get(key);
    if (old?.url && old.url !== url) URL.revokeObjectURL(old.url);
    urls.delete(key);
    urls.set(key, { crc, url });
    while (urls.size > KEEP) {
      const [first, value] = urls.entries().next().value;
      if (value.url) URL.revokeObjectURL(value.url);
      urls.delete(first);
    }
  }
  async function shrink(data, mime) {
    // The test DOM (jsdom) has no working canvas: the picture itself is used there.
    if (typeof createImageBitmap !== 'function' || /jsdom/.test(navigator.userAgent)) return null;
    const picture = await createImageBitmap(new Blob([data], { type: mime || 'image/jpeg' }));
    try {
      const side = Math.min(picture.width, picture.height),
        canvas = document.createElement('canvas');
      canvas.width = canvas.height = SIZE;
      const g = canvas.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(
        picture,
        (picture.width - side) / 2,
        (picture.height - side) / 2,
        side,
        side,
        0,
        0,
        SIZE,
        SIZE,
      );
      // A canvas that never answers (some test DOMs) falls back to the picture itself after 3 s.
      const blob = await new Promise((resolve) => {
        setTimeout(() => resolve(null), 3000);
        canvas.toBlob(resolve, 'image/jpeg', 0.82);
      });
      return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
    } finally {
      picture.close?.();
    }
  }
  async function make(key, crc) {
    const stored = await DCStore.get(PREFIX + key).catch(() => null);
    if (stored?.crc === crc && stored.data) return new Blob([stored.data], { type: 'image/jpeg' });
    const current = assets.get(key),
      record = current && !DCMedia.isStub(current) ? current : await DCMedia.read(key);
    if (!record?.data) return null;
    let small = null;
    try {
      small = await shrink(record.data, record.mime);
    } catch {}
    // Without a canvas (or for a picture the browser cannot shrink) the picture itself is shown, unsaved.
    if (!small) return new Blob([record.data], { type: record.mime || 'image/jpeg' });
    await DCStore.write({ put: [[PREFIX + key, { crc, data: small }]] }).catch(() => {});
    return new Blob([small], { type: 'image/jpeg' });
  }
  function pump() {
    while (running < 2 && queue.length) {
      const job = queue.shift();
      running++;
      make(job.key, job.crc)
        .then(
          (blob) => {
            const url = blob ? URL.createObjectURL(blob) : '';
            remember(job.key, job.crc, url);
            job.resolve(url);
          },
          () => job.resolve(''),
        )
        .finally(() => {
          running--;
          waiting.delete(job.key);
          pump();
        });
    }
  }
  function load(key, crc) {
    if (waiting.has(key)) return waiting.get(key);
    const promise = new Promise((resolve) => queue.push({ key, crc, resolve }));
    waiting.set(key, promise);
    pump();
    return promise;
  }
  function fill(songId, url) {
    for (const slot of document.querySelectorAll(
      `[data-cover-of="${String(songId).replace(/["\\]/g, '\\$&')}"]`,
    )) {
      if (!url || slot.querySelector('img')?.getAttribute('src') === url) continue;
      slot.textContent = '';
      const img = document.createElement('img');
      img.alt = '';
      img.decoding = 'async';
      img.src = url;
      slot.append(img);
      slot.classList.add('has-cover');
    }
  }
  let notify = 0;
  /** The thumbnail address of a song now, or '' (then it is read or made, and shown when ready). */
  function url(item) {
    const file = fileOf(item);
    if (!file) return '';
    const crc = DCMedia.meta(file.value)?.crc,
      known = urls.get(file.key);
    if (known && known.crc === crc) return known.url;
    load(file.key, crc).then((address) => {
      if (!address) return;
      fill(item.id, address);
      clearTimeout(notify);
      notify = setTimeout(() => listeners.forEach((f) => f()), 80);
    });
    return '';
  }
  /** The thumbnail address if it is in memory, without reading anything. */
  function peek(item) {
    const file = fileOf(item),
      known = file && urls.get(file.key);
    return known && known.crc === DCMedia.meta(file.value)?.crc ? known.url : '';
  }
  /** A cover slot: the picture when it is in memory, the letters DC until watch() sees it on screen. */
  function slot(item, className = 'lib-cover') {
    const address = peek(item);
    return `<span class="${className}${address ? ' has-cover' : ''}" data-cover-of="${esc(item.id)}">${address ? `<img src="${address}" alt="" decoding="async">` : 'DC'}</span>`;
  }
  /* Slots are filled when they come near the screen; a hidden list (a closed group) reads nothing. */
  let observer = null;
  function watch(root = document) {
    const slots = root.querySelectorAll('[data-cover-of]:not(.has-cover)');
    if (typeof IntersectionObserver !== 'function') {
      slots.forEach(request);
      return;
    }
    observer ||= new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) {
            observer.unobserve(e.target);
            request(e.target);
          }
      },
      { rootMargin: '300px' },
    );
    slots.forEach((el) => observer.observe(el));
  }
  function request(el) {
    const item = session.songs.find((s) => s.id === el.dataset.coverOf);
    if (item) url(item);
  }
  /** At start: thumbnails of pictures that no song uses any more. */
  async function tidy() {
    const keys = await DCStore.keys(PREFIX),
      unused = keys.filter((k) => !assets.has(k.slice(PREFIX.length)));
    if (unused.length) await DCStore.write({ del: unused });
    return unused.length;
  }
  return {
    url,
    peek,
    slot,
    watch,
    tidy,
    PREFIX,
    onReady: (f) => listeners.add(f),
  };
})();
window.DCCovers = DCCovers;
