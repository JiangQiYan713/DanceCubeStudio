/*
 * 格式转换 (6.13.0): ffmpeg.wasm converts music, video and pictures on this device.
 *
 * The converter (@ffmpeg/core 0.12.10, about 31 MB, GPL-2.0-or-later) is not part of the site and is
 * never fetched by the update check. It is downloaded only when the user agrees: when a music or video
 * file that is not MP3 is added (asked first), or from 工具 → 格式转换. Both files are checked against the
 * SHA-256 written below before they are used. They are kept in IndexedDB ('dancecube-tools'):
 *  - 保存到本机 ticked: kept until removed in 格式转换;
 *  - not ticked: removed once it has not been used for 24 hours (checked at start and when used).
 *
 * Converted files of 格式转换 are kept with a record for 7 days (adjustable: 1–30 days, or not kept), to
 * save again or download; then they are removed. Songs made from a converted file keep only the MP3.
 */
'use strict';
const DCConvert = (() => {
  const CORE = {
      version: '0.12.10',
      sources: [
        'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd/',
        'https://unpkg.com/@ffmpeg/core@0.12.10/dist/umd/',
      ],
      files: {
        js: { name: 'ffmpeg-core.js', size: 112059, sha256: 'smarW5UlVYgd1jEGY5hplKGCrLK3/yXPEKJfejesKyE=' },
        wasm: {
          name: 'ffmpeg-core.wasm',
          size: 32232419,
          sha256: 'n1eUelvVMNjwDFs/LLKjSS+qfl2CMxU0LWqGVtCmt7c=',
        },
      },
    },
    UNUSED_MS = 24 * 3600000,
    KEEP_KEY = 'dc-studio-convert-keep-days',
    KEEP_CHOICES = [0, 1, 3, 7, 14, 30],
    MAX_BYTES = 300 * 1048576,
    MB = (n) => (n / 1048576).toFixed(n >= 10485760 ? 0 : 1) + ' MB';
  const TARGETS = [
    ['mp3', '音频 · MP3（舞立方与本站通用）', ['-vn', '-c:a', 'libmp3lame', '-q:a', '2']],
    ['ogg', '音频 · OGG Vorbis', ['-vn', '-c:a', 'libvorbis', '-q:a', '5']],
    ['wav', '音频 · WAV', ['-vn', '-c:a', 'pcm_s16le']],
    ['flac', '音频 · FLAC', ['-vn', '-c:a', 'flac']],
    ['m4a', '音频 · M4A (AAC)', ['-vn', '-c:a', 'aac', '-b:a', '192k']],
    ['opus', '音频 · Opus', ['-vn', '-c:a', 'libopus', '-b:a', '160k']],
    ['mp4', '视频 · MP4 (H.264)', ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-c:a', 'aac']],
    ['webm', '视频 · WebM (VP8)', ['-c:v', 'libvpx', '-b:v', '2M', '-c:a', 'libvorbis']],
    ['jpg', '图片 · JPG', ['-frames:v', '1', '-q:v', '3']],
    ['png', '图片 · PNG', ['-frames:v', '1']],
    ['webp', '图片 · WebP', ['-frames:v', '1', '-c:v', 'libwebp', '-quality', '85']],
  ];
  const MUSIC = /\.(mp3|ogg|oga|wav|flac|m4a|aac|opus|wma|ape|aiff?|amr)$/i,
    VIDEO = /\.(mp4|m4v|mov|mkv|webm|avi|flv|wmv|3gp|ts)$/i;
  const isMP3 = (f) => /\.mp3$/i.test(f.name) || f.type === 'audio/mpeg';
  const isMedia = (f) =>
    f.type.startsWith('audio/') || f.type.startsWith('video/') || MUSIC.test(f.name) || VIDEO.test(f.name);
  const isVideo = (f) => f.type.startsWith('video/') || VIDEO.test(f.name);

  /* ---- storage: a database of its own, so the library's store never holds the converter ---- */
  let database = null;
  function store() {
    database ||= new Promise((resolve, reject) => {
      const r = indexedDB.open('dancecube-tools', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('files');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    return database;
  }
  async function op(mode, run) {
    const d = await store();
    return new Promise((resolve, reject) => {
      const tx = d.transaction('files', mode),
        r = run(tx.objectStore('files'));
      tx.oncomplete = () => resolve(r?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || Error('写入被中断'));
    });
  }
  const get = (key) => op('readonly', (st) => st.get(key));
  const put = (key, value) => op('readwrite', (st) => st.put(value, key));
  const del = (keys) => op('readwrite', (st) => keys.forEach((k) => st.delete(k)));
  const keys = (prefix) =>
    op('readonly', (st) => st.getAllKeys(IDBKeyRange.bound(prefix, prefix + '\uffff'))).then((r) =>
      (r || []).map(String),
    );

  /** { version, keep, lastUsed, savedAt } of the stored converter, or null. */
  const meta = () => get('core:meta').catch(() => null);
  async function used() {
    const m = await meta();
    if (m) await put('core:meta', { ...m, lastUsed: Date.now() });
  }
  async function setKeep(keep) {
    const m = await meta();
    if (m) await put('core:meta', { ...m, keep: !!keep, lastUsed: Date.now() });
  }
  const removeCore = () => del(['core:meta', 'core:js', 'core:wasm']);
  function keepDays() {
    try {
      const raw = localStorage.getItem(KEEP_KEY),
        n = Number(raw);
      return raw !== null && KEEP_CHOICES.includes(n) ? n : 7;
    } catch {
      return 7;
    }
  }
  /** Removes a converter unused for 24 hours (unless kept) and converted files past their days. */
  async function tidy(now = Date.now()) {
    const m = await meta();
    let removed = 0;
    if (m && ((!m.keep && now - (m.lastUsed || 0) > UNUSED_MS) || m.version !== CORE.version)) {
      await removeCore();
      removed++;
    }
    const days = keepDays(),
      old = [];
    for (const k of await keys('out:')) {
      const r = await get(k);
      if (!r || now - r.createdAt > days * 86400000) old.push(k);
    }
    if (old.length) await del(old);
    return removed + old.length;
  }

  /* ---- download and check ---- */
  async function sha256(buffer) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
    let text = '';
    for (const b of digest) text += String.fromCharCode(b);
    return btoa(text);
  }
  async function fetchFile(info, t, share, done) {
    let last = null;
    for (const base of CORE.sources) {
      try {
        t.log('下载 ' + base + info.name);
        const response = await fetch(base + info.name, { cache: 'no-store', signal: t.signal });
        if (!response.ok) throw Error('HTTP ' + response.status);
        const reader = response.body.getReader(),
          parts = [];
        let got = 0;
        for (;;) {
          const { done: end, value } = await reader.read();
          if (end) break;
          parts.push(value);
          got += value.length;
          t.progress((done + (got / info.size) * share) * 0.9);
        }
        const buffer = await new Blob(parts).arrayBuffer();
        if (buffer.byteLength !== info.size || (await sha256(buffer)) !== info.sha256)
          throw Error('文件校验不一致');
        t.log('校验通过 ' + info.name + ' · ' + MB(buffer.byteLength), 'ok');
        return buffer;
      } catch (e) {
        if (t.signal.aborted) throw e;
        last = e;
        t.log('此来源不可用：' + e.message, 'warn');
      }
    }
    throw Error('转换组件下载失败：' + (last?.message || '没有可用来源'));
  }
  /** The two files of the converter: stored ones, or downloaded now. keep: 保存到本机. */
  async function obtain(t, keep) {
    const m = await meta();
    if (m?.version === CORE.version) {
      const [js, wasm] = await Promise.all([get('core:js'), get('core:wasm')]);
      if (js && wasm) {
        t.log('使用本机已保存的转换组件 ' + CORE.version);
        if (keep && !m.keep) await setKeep(true);
        return { js, wasm };
      }
    }
    if (navigator.onLine === false) throw Error('转换组件尚未下载，需要联网下载一次（约 31 MB）');
    t.step(
      '下载转换组件 ffmpeg.wasm ' + CORE.version + ' · 约 ' + MB(CORE.files.wasm.size + CORE.files.js.size),
    );
    const js = await fetchFile(CORE.files.js, t, 0.01, 0),
      wasm = await fetchFile(CORE.files.wasm, t, 0.99, 0.01);
    t.check();
    const record = { js: new Blob([js], { type: 'text/javascript' }), wasm: new Blob([wasm]) };
    await put('core:js', record.js);
    await put('core:wasm', record.wasm);
    await put('core:meta', {
      version: CORE.version,
      keep: !!keep,
      lastUsed: Date.now(),
      savedAt: Date.now(),
    });
    t.log(keep ? '已保存到本机，下次无需下载' : '已暂存；24 小时内不再使用会自动删除', 'ok');
    return record;
  }

  /* ---- running ffmpeg ---- */
  function workerRun(core, input, args, out, t) {
    return new Promise((resolve, reject) => {
      const worker = new Worker('js/convert/convert-worker.js?v=6.17.15');
      let lines = 0;
      const stop = () => {
        worker.terminate();
        reject(new DOMException('已停止', 'AbortError'));
      };
      t.signal.addEventListener('abort', stop, { once: true });
      worker.onerror = (e) => {
        worker.terminate();
        reject(Error(e.message || '转换组件无法运行'));
      };
      worker.onmessage = async ({ data: m }) => {
        if (m.type === 'ready') {
          t.step('转换中');
          worker.postMessage({ type: 'run', name: input.name, data: input.data, args, out }, [
            input.data.buffer,
          ]);
        } else if (m.type === 'log') {
          // ffmpeg writes a great deal; the terminal shows its first lines and the errors.
          if (lines++ < 12 || /error|invalid|failed/i.test(m.message)) t.log(m.message.slice(0, 200));
        } else if (m.type === 'progress') {
          if (m.progress >= 0 && m.progress <= 1) t.progress(0.1 + m.progress * 0.9);
        } else if (m.type === 'done') {
          worker.terminate();
          t.signal.removeEventListener('abort', stop);
          resolve(m.data);
        } else if (m.type === 'error') {
          worker.terminate();
          t.signal.removeEventListener('abort', stop);
          reject(Error(m.message));
        }
      };
      t.step('载入转换组件');
      core.wasm
        .arrayBuffer()
        .then((wasm) => worker.postMessage({ type: 'load', js: core.js, wasm }, [wasm]), reject);
    });
  }
  const stem = (name) => name.replace(/\.[^./]*$/, '') || 'converted';
  /**
   * Converts file (a File or { name, data }) to the format target (an extension), inside the task t.
   * Returns { name, data: Uint8Array, mime }.
   */
  async function convert(file, target, t, { keep = false } = {}) {
    const size = file.size ?? file.data.length;
    if (size > MAX_BYTES) throw Error('文件超过 ' + MB(MAX_BYTES) + '，手机内存可能不足，请先在电脑上转换');
    const preset = TARGETS.find(([ext]) => ext === target),
      ext = String(target).toLowerCase().replace(/^\./, '');
    if (!/^[a-z0-9]{2,5}$/.test(ext)) throw Error('目标格式无效');
    const core = await obtain(t, keep);
    t.check();
    await used();
    t.step('读取 ' + file.name + ' · ' + MB(size));
    const data = file.data ? new Uint8Array(file.data) : new Uint8Array(await file.arrayBuffer()),
      inName =
        'in.' +
        (file.name
          .split('.')
          .pop()
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '') || 'bin'),
      outName = 'out.' + ext,
      args = ['-i', inName, ...(preset ? preset[2] : []), outName];
    t.log('ffmpeg ' + args.join(' '));
    const output = await workerRun(core, { name: inName, data }, args, outName, t);
    t.log('输出 ' + MB(output.length), 'ok');
    await used();
    return {
      name: stem(file.name) + '.' + ext,
      data: output,
      mime: mime('x.' + ext) || 'application/octet-stream',
    };
  }

  /* ---- adding music: a file that is not MP3 ---- */
  /**
   * For a music or video file being added to the library (import, 更换音乐): MP3 passes; for others the
   * user chooses to convert to MP3, keep the file as it is (music the browser can play), or leave it out.
   * Returns { name, data, mime } or null (left out). t: the task already running, if any.
   */
  async function prepareMusic(file, t = null) {
    if (isMP3(file) || !isMedia(file))
      return { name: file.name, data: new Uint8Array(await file.arrayBuffer()), mime: file.type };
    const m = await meta(),
      stored = m?.version === CORE.version,
      video = isVideo(file);
    const answer = await DCTask.aside(
      new Promise((resolve) => {
        let done = false;
        openModal(
          header(video ? '视频文件：提取音乐' : '不是 MP3 的音乐文件') +
            `<div class="modal-content"><p class="modal-copy"><b>${esc(file.name)}</b>（${MB(file.size)}）${video ? '是视频文件，需要先提取其中的音乐。' : '不是 MP3。舞立方机台与 Malody 都使用 MP3，建议转换后再使用。'}</p><p class="field-hint">${stored ? '转换组件已在本机' + (m.keep ? '（已保存）' : '（24 小时内不使用会自动删除）') + '，无需下载。' : '转换在本机完成，首次需下载约 31 MB 的转换组件 ffmpeg.wasm（来自 jsDelivr，校验后使用），不会上传你的文件。'}</p>${stored && m.keep ? '' : '<label class="check-line"><input id="convertKeep" type="checkbox"> 将转换组件保存到本机，下次不再下载</label>'}<div class="modal-actions"><button type="button" id="convertSkip">不添加此文件</button>${video ? '' : '<button type="button" id="convertAsIs">直接使用原文件</button>'}<button type="button" id="convertYes" class="primary">转换为 MP3</button></div></div>`,
        );
        const finish = (value) => {
          if (done) return;
          done = true;
          resolve({ value, keep: !!$('convertKeep')?.checked });
          $('modal').close();
        };
        $('convertYes').onclick = () => finish('convert');
        if ($('convertAsIs')) $('convertAsIs').onclick = () => finish('as-is');
        $('convertSkip').onclick = () => finish('skip');
        $('modal').addEventListener('close', () => finish('skip'), { once: true });
      }),
    );
    if (answer.value === 'skip') return null;
    if (answer.value === 'as-is')
      return { name: file.name, data: new Uint8Array(await file.arrayBuffer()), mime: file.type };
    if (t) return convert(file, 'mp3', t, { keep: answer.keep });
    const result = await DCTask.run('转换为 MP3：' + file.name, (task) =>
      convert(file, 'mp3', task, { keep: answer.keep }),
    );
    if (result.ok) return result.value;
    if (result.error) throw result.error;
    return null;
  }

  /* ---- 工具 → 格式转换 ---- */
  async function records() {
    const out = [];
    for (const k of await keys('out:')) {
      const r = await get(k);
      if (r) out.push({ key: k, ...r });
    }
    return out.sort((a, b) => b.createdAt - a.createdAt);
  }
  async function open() {
    await tidy().catch(() => {});
    const m = await meta(),
      stored = m?.version === CORE.version,
      list = await records(),
      days = keepDays();
    openModal(
      header('格式转换') +
        `<div class="modal-content convert-tool"><section class="convert-core"><h4>转换组件</h4><p>${
          stored
            ? `ffmpeg.wasm ${esc(m.version)} · ${m.keep ? '已保存到本机' : '24 小时内不使用会自动删除'} · 最近使用 ${new Date(m.lastUsed).toLocaleString()}`
            : '尚未下载。第一次转换时下载约 31 MB（来自 jsDelivr，校验 SHA-256 后使用）。'
        }</p><label class="check-line"><input id="convertKeepCore" type="checkbox" ${m?.keep ? 'checked' : ''} ${stored ? '' : 'disabled'}> 保存到本机（不勾选则 24 小时未使用后删除）</label>${stored ? '<button type="button" id="convertRemoveCore">删除转换组件</button>' : ''}</section><form id="convertForm" class="settings-grid"><label class="field wide-field">要转换的文件<input id="convertFile" type="file" required></label><label class="field">转换为<select id="convertTarget">${TARGETS.map(([ext, label]) => `<option value="${ext}">${esc(label)}</option>`).join('')}<option value="other">其他（填写扩展名）</option></select></label><label class="field" id="convertOtherBox" hidden>扩展名<input id="convertOther" maxlength="5" placeholder="例如 aac"></label><label class="check-line"><input id="convertKeepNew" type="checkbox" ${m?.keep ? 'checked' : ''}> 下载后保存转换组件</label><div class="modal-actions"><button type="submit" class="primary">开始转换</button></div></form><section><h4>转换记录 <small>保留 <select id="convertDays">${KEEP_CHOICES.map((d) => `<option value="${d}" ${d === days ? 'selected' : ''}>${d ? d + ' 天' : '不保留'}</option>`).join('')}</select></small></h4>${
          list.length
            ? `<ul class="convert-list">${list
                .map(
                  (r) =>
                    `<li><b>${esc(r.name)}</b><small>${esc(r.from)} → ${esc(r.name.split('.').pop().toUpperCase())} · ${MB(r.size)} · ${new Date(r.createdAt).toLocaleString()} · ${r.keepUntil ? '' : '将于 ' + new Date(r.createdAt + days * 86400000).toLocaleDateString() + ' 删除'}</small><span><button type="button" data-convert-save="${esc(r.key)}">保存…</button><button type="button" data-convert-drop="${esc(r.key)}" class="danger-text">删除</button></span></li>`,
                )
                .join('')}</ul>`
            : '<p class="field-hint">还没有转换过的文件。</p>'
        }</section><p class="field-hint">转换在本机进行，文件不会上传。“保存…”在安卓上由系统选择保存位置，在浏览器中下载到默认目录。视频越长越慢，手机上建议只转换几分钟以内的文件。</p></div>`,
    );
    $('convertTarget').onchange = () => ($('convertOtherBox').hidden = $('convertTarget').value !== 'other');
    $('convertKeepCore').onchange = async () => {
      await setKeep($('convertKeepCore').checked);
      toast($('convertKeepCore').checked ? '转换组件已保存到本机' : '转换组件将在 24 小时未使用后删除');
    };
    if ($('convertRemoveCore'))
      $('convertRemoveCore').onclick = async () => {
        await removeCore();
        toast('转换组件已删除');
        open();
      };
    $('convertDays').onchange = async () => {
      try {
        localStorage.setItem(KEEP_KEY, $('convertDays').value);
      } catch {}
      await tidy();
      open();
    };
    $$('[data-convert-save]').forEach(
      (b) =>
        (b.onclick = async () => {
          const r = await get(b.dataset.convertSave);
          if (r) download(r.blob, r.name);
        }),
    );
    $$('[data-convert-drop]').forEach(
      (b) =>
        (b.onclick = async () => {
          await del([b.dataset.convertDrop]);
          open();
        }),
    );
    $('convertForm').onsubmit = async (e) => {
      e.preventDefault();
      const file = $('convertFile').files[0],
        target =
          $('convertTarget').value === 'other' ? $('convertOther').value.trim() : $('convertTarget').value,
        keep = $('convertKeepNew').checked;
      if (!file) return;
      $('modal').close();
      const result = await DCTask.run('格式转换：' + file.name + ' → ' + String(target).toUpperCase(), (t) =>
        convert(file, target, t, { keep }),
      );
      if (!result.ok) {
        if (!result.stopped && !result.error) return;
        return open();
      }
      const out = result.value,
        blob = new Blob([out.data], { type: out.mime });
      if (keepDays())
        await put('out:' + Date.now() + '-' + Math.random().toString(36).slice(2, 8), {
          name: out.name,
          from: file.name,
          size: out.data.length,
          createdAt: Date.now(),
          blob,
        }).catch(() => toast('转换记录未能保存（存储空间不足？）'));
      await open();
      download(blob, out.name);
    };
  }
  return {
    CORE,
    TARGETS,
    isMP3,
    isMedia,
    isVideo,
    tidy,
    meta,
    convert,
    prepareMusic,
    open,
    keepDays,
  };
})();
window.DCConvert = DCConvert;
