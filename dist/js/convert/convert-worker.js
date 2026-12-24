/*
 * Runs ffmpeg.wasm (@ffmpeg/core, single thread) for DCConvert (convert.js), 6.13.0. The core is not part
 * of the site: DCConvert downloads it when the user agrees, checks its SHA-256 and hands both files here.
 *
 * Messages in:  { type: 'load', js: Blob, wasm: ArrayBuffer }
 *               { type: 'run', name, data: Uint8Array, args: [...], out }
 * Messages out: { type: 'ready' } | { type: 'log', message } | { type: 'progress', progress, time }
 *               { type: 'done', ret, data } | { type: 'error', message }
 * Stopping is terminate() on the worker: ffmpeg cannot be interrupted from inside.
 */
'use strict';
let core = null;
self.onmessage = async ({ data: m }) => {
  try {
    if (m.type === 'load') {
      const url = URL.createObjectURL(m.js);
      importScripts(url);
      // wasmBinary: the checked bytes are used, nothing is fetched (no mainScriptUrlOrBlob, whose '#' part
      // the core would read for addresses).
      core = await self.createFFmpegCore({ wasmBinary: m.wasm });
      core.setLogger(({ message }) => self.postMessage({ type: 'log', message: String(message) }));
      core.setProgress(({ progress, time }) => self.postMessage({ type: 'progress', progress, time }));
      self.postMessage({ type: 'ready' });
    } else if (m.type === 'run') {
      if (!core) throw Error('转换组件未载入');
      core.FS.writeFile(m.name, m.data);
      core.setTimeout(-1);
      core.exec(...m.args);
      const ret = core.ret;
      core.reset();
      let out = null;
      try {
        out = core.FS.readFile(m.out);
      } catch {}
      for (const name of [m.name, m.out])
        try {
          core.FS.unlink(name);
        } catch {}
      if (!out || ret !== 0) throw Error('转换失败（ffmpeg 返回 ' + ret + '），请查看上方日志');
      self.postMessage({ type: 'done', ret, data: out }, [out.buffer]);
    }
  } catch (e) {
    self.postMessage({ type: 'error', message: String(e?.message || e) });
  }
};
