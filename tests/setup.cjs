'use strict';
/* Loaded before every test: fills gaps between supported Node versions. */
const { File } = require('node:buffer');

if (!globalThis.File && File) globalThis.File = File;
/* Node before 20.12 has DecompressionStream without the "deflate-raw" format that ZIP files need. */
try {
  new DecompressionStream('deflate-raw');
} catch {
  const { createInflateRaw } = require('node:zlib'),
    { Duplex } = require('node:stream'),
    Native = globalThis.DecompressionStream;
  globalThis.DecompressionStream = function DecompressionStream(format) {
    return format === 'deflate-raw' ? Duplex.toWeb(createInflateRaw()) : new Native(format);
  };
}
