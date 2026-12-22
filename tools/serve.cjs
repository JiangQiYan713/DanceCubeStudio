'use strict';
/* Local web server for development:
     node tools/serve.cjs [port]              http://localhost:8964/
     node tools/serve.cjs --fakeuser [port]   http://localhost:8965/ with made-up accounts, see dev/fakeuser
   The two use different ports, so made-up accounts never mix with real ones in the browser's storage. */
const fs = require('node:fs'),
  http = require('node:http'),
  path = require('node:path');
const root = path.resolve(__dirname, '../dist'),
  args = process.argv.slice(2),
  fakeUser = args.includes('--fakeuser'),
  port = Number(args.find((a) => /^\d+$/.test(a))) || (fakeUser ? 8965 : 8964),
  fakeScript = path.resolve(__dirname, '../dev/fakeuser/fakeuser.js'),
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
    if (fakeUser && file === path.join(root, 'index.html')) {
      const page = fs
        .readFileSync(file, 'utf8')
        .replace(
          /(<script src="js\/account\/account-core\.js[^>]*><\/script>)/,
          '$1<script src="__fakeuser.js"></script>',
        );
      return response
        .writeHead(200, { 'Content-Type': types['.html'], 'Cache-Control': 'no-cache' })
        .end(page);
    }
    if (fakeUser && file === path.join(root, '__fakeuser.js')) file = fakeScript;
    const stat =
      (file.startsWith(root + path.sep) || (fakeUser && file === fakeScript)) &&
      fs.statSync(file, { throwIfNoEntry: false });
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
  .listen(port, '127.0.0.1', () =>
    console.log(`DanceCube Studio${fakeUser ? '（假用户模式）' : ''}: http://localhost:${port}/`),
  );
