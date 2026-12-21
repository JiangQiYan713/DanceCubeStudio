'use strict';
/* Local web server for development:  node tools/serve.cjs [port]   → http://localhost:8964/ */
const fs = require('node:fs'),
  http = require('node:http'),
  path = require('node:path');
const root = path.resolve(__dirname, '../dist'),
  port = Number(process.argv[2]) || 8964,
  types = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.md': 'text/markdown; charset=utf-8',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.ogg': 'audio/ogg',
  };
http
  .createServer((request, response) => {
    let file;
    try {
      const name = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      file = path.join(root, name.endsWith('/') ? name + 'index.html' : name);
    } catch {
      return response.writeHead(400).end();
    }
    const stat = file.startsWith(root + path.sep) && fs.statSync(file, { throwIfNoEntry: false });
    if (!stat || !stat.isFile()) return response.writeHead(404).end('Not found');
    const headers = {
        'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
        'Accept-Ranges': 'bytes',
      },
      range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range || '');
    let start = 0,
      end = stat.size - 1;
    if (range) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(end, Number(range[2]));
      if (start > end) return response.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }).end();
      headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
    }
    headers['Content-Length'] = end - start + 1;
    response.writeHead(range ? 206 : 200, headers);
    if (request.method === 'HEAD' || !stat.size) response.end();
    else fs.createReadStream(file, { start, end }).pipe(response);
  })
  .listen(port, '127.0.0.1', () => console.log(`DanceCube Studio: http://localhost:${port}/`));
