'use strict';
/* Draws desktop/icon.ico from the site's own mark (dist/js/core/app-icon.js, the neon colours).
     node tools/desktop-icon.cjs      needs @napi-rs/canvas; run again only when the mark changes */
const fs = require('node:fs'),
  path = require('node:path'),
  { createCanvas, loadImage } = require('@napi-rs/canvas');
require('../dist/js/core/app-icon.js');
const svg = globalThis.DCAppIcon.svg(globalThis.DCAppIcon.palette('neon')),
  SIZES = [16, 24, 32, 48, 64, 128, 256];
(async () => {
  const images = [];
  for (const size of SIZES) {
    const image = await loadImage(
        Buffer.from(svg.replace('<svg ', `<svg width="${size}" height="${size}" `)),
      ),
      canvas = createCanvas(size, size);
    canvas.getContext('2d').drawImage(image, 0, 0, size, size);
    images.push(canvas.toBuffer('image/png'));
  }
  const head = Buffer.alloc(6 + 16 * SIZES.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(SIZES.length, 4);
  let at = head.length;
  SIZES.forEach((size, i) => {
    const o = 6 + 16 * i;
    head.writeUInt8(size % 256, o);
    head.writeUInt8(size % 256, o + 1);
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(images[i].length, o + 8);
    head.writeUInt32LE(at, o + 12);
    at += images[i].length;
  });
  fs.writeFileSync(path.join(__dirname, '../desktop/icon.ico'), Buffer.concat([head, ...images]));
})();
