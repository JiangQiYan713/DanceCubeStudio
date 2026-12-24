/* 6.12.0 启动第 1 步：代码完整性。After each update (the first start of a new version) every file of the
   site is read back and compared with files.json (tools/manifest.cjs): size and SHA-256. A version that
   passed once is not read again. A file that does not match is listed; the page still opens. */
'use strict';
const DCIntegrity = (() => {
  const KEY = 'dc-studio-verified',
    ANDROID_TAG = '<script src="/__android.js"></script>';
  const pageVersion = () => document.querySelector('.version')?.textContent?.trim() || '';
  const mark = () => pageVersion() + (window.DCUpdate ? ':android' : ':web');
  const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
  function verified() {
    try {
      return localStorage.getItem(KEY) === mark();
    } catch {
      return false;
    }
  }
  /** The bytes as published: the Android app's local server adds one script to index.html. */
  function published(name, data) {
    if (name !== 'index.html' || !window.DCUpdate) return data;
    const text = new TextDecoder().decode(data);
    return text.includes(ANDROID_TAG) ? new TextEncoder().encode(text.replace(ANDROID_TAG, '')) : data;
  }
  /**
   * progress(done, total, name) is called as files are read.
   * Returns { state: 'same' | 'ok' | 'bad' | 'skip', version, total, bad: [{ path, reason }], note }.
   */
  async function check(progress = () => {}, { force = false } = {}) {
    const version = pageVersion();
    if (!force && verified()) return { state: 'same', version, total: 0, bad: [] };
    let manifest;
    try {
      const answer = await fetch('files.json', { cache: 'no-store' });
      if (!answer.ok) throw Error(answer.status);
      manifest = await answer.json();
      if (manifest?.format !== 'dc-files-1' || !Array.isArray(manifest.files)) throw Error('format');
    } catch (e) {
      return { state: 'skip', version, total: 0, bad: [], note: '没有找到文件清单，跳过校验' };
    }
    // 6.15.0: optional components (dist/optional/) are fetched when first used, not with the site.
    const files = manifest.files.filter(
        (f) => typeof f?.path === 'string' && !f.path.includes('..') && !f.optional,
      ),
      bad = [],
      subtle = globalThis.crypto?.subtle;
    if (manifest.version && version && manifest.version !== version)
      bad.push({
        path: 'files.json',
        reason: '清单版本 ' + manifest.version + ' 与页面 ' + version + ' 不一致',
      });
    let done = 0,
      next = 0;
    progress(0, files.length, '');
    async function worker() {
      while (next < files.length) {
        const file = files[next++];
        try {
          const answer = await fetch(file.path.split('/').map(encodeURIComponent).join('/'), {
            cache: 'no-store',
          });
          if (!answer.ok) bad.push({ path: file.path, reason: '缺失' });
          else {
            const data = published(file.path, new Uint8Array(await answer.arrayBuffer()));
            if (data.length !== file.size) bad.push({ path: file.path, reason: '大小不符' });
            else if (subtle && file.sha256 && hex(await subtle.digest('SHA-256', data)) !== file.sha256)
              bad.push({ path: file.path, reason: '内容不符' });
          }
        } catch (e) {
          bad.push({ path: file.path, reason: '无法读取' });
        }
        progress(++done, files.length, file.path);
      }
    }
    await Promise.all(Array.from({ length: 10 }, worker));
    if (!bad.length)
      try {
        localStorage.setItem(KEY, mark());
      } catch {}
    return {
      state: bad.length ? 'bad' : 'ok',
      version,
      total: files.length,
      bad,
      note: subtle ? '' : '此环境不支持 SHA-256，只核对了大小',
    };
  }
  return { check, verified, KEY, mark };
})();
window.DCIntegrity = DCIntegrity;
