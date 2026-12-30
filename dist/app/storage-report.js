/*
 * 存储明细, 6.11.0: what this browser keeps for the studio, per song and in total, with the analysis
 * cache limit and clean-up buttons. measure() does the counting and is used by the tests.
 */
'use strict';
const DCStorageReport = (() => {
  const mb = (n) =>
    n >= 1048576 ? (n / 1048576).toFixed(n >= 104857600 ? 0 : 1) + ' MB' : Math.ceil(n / 1024) + ' KB';
  const pause = () => new Promise((r) => setTimeout(r));
  /** crc of an analysis key 'audio:crc:bpm' (the audio name may itself hold colons). */
  const crcOf = (key) => {
    const parts = key.split(':');
    return parts.length >= 3 ? Number(parts[parts.length - 2]) : NaN;
  };
  /** Total length of the JSON of the given records, read 25 at a time so they never sit in memory together. */
  async function jsonBytes(keys, t) {
    let total = 0;
    for (let i = 0; i < keys.length; i += 25) {
      t?.check();
      for (const v of await DCStore.getMany(keys.slice(i, i + 25))) total += JSON.stringify(v || '').length;
    }
    return total;
  }
  async function blobBytes(keys) {
    let total = 0;
    for (let i = 0; i < keys.length; i += 25)
      for (const v of await DCStore.getMany(keys.slice(i, i + 25)))
        total += v?.blob?.size || v?.data?.byteLength || v?.data?.length || 0;
    return total;
  }
  /** t: the DCTask showing the progress (6.13.0), or nothing. */
  async function measure(t) {
    DCProject.sync(session);
    t?.step('读取媒体与分析目录');
    const sizes = DCMedia.sizes(),
      analyses = await DCAnalysisCache.entries(),
      songs = [];
    let n = 0;
    t?.step('统计 ' + session.songs.length + ' 首歌曲的谱面');
    for (const [index, item] of session.songs.entries()) {
      if (index % 20 === 0) {
        t?.check();
        t?.progress((index / session.songs.length) * 0.8);
      }
      const keys = DCMedia.keysOf(item),
        crcs = new Set(keys.map((k) => sizes.get(k)?.crc)),
        media = keys.reduce((s, k) => s + (sizes.get(k)?.size || 0), 0);
      let chartBytes = 0;
      for (const ch of item.charts) {
        // 6.14.0: a chart that is not loaded tells its size from its stub.
        chartBytes += ch.stub ? ch.bytes || 0 : JSON.stringify(ch).length;
        if (++n % 40 === 0) await pause();
      }
      const own = analyses.filter((a) => crcs.has(crcOf(a.key))),
        analysis = own.reduce((s, a) => s + a.bytes, 0);
      songs.push({
        id: item.id,
        title: item.song.title,
        charts: item.charts.length,
        media,
        chartBytes,
        analysis,
        analysisKeys: own.map((a) => a.key),
        total: media + chartBytes + analysis,
      });
    }
    t?.step('统计副本、缩略图与残留文件');
    const keys = await DCStore.keys(),
      backupKeys = keys.filter((k) => k.startsWith('backup:')),
      backups = await jsonBytes(backupKeys, t),
      thumbKeys = keys.filter((k) => k.startsWith(DCCovers.PREFIX)),
      thumbs = await blobBytes(thumbKeys),
      packageKeys = keys.filter((k) => k.startsWith('package:')),
      packages = await blobBytes(packageKeys),
      orphanKeys = keys.filter((k) => k.startsWith('asset:') && !assets.has(k.slice(6))),
      quarantineKeys = keys.filter((k) => k.startsWith('quarantine:')),
      legacyKeys = keys.filter((k) => k === 'session' || k === 'assets');
    let estimate = null,
      device = null;
    try {
      estimate = await navigator.storage?.estimate?.();
    } catch {}
    // 6.11.1: the Android app adds what the page cannot see (the installed site, the WebView cache).
    try {
      if (window.DCStorage?.info) device = JSON.parse(window.DCStorage.info());
    } catch {}
    const sum = (f) => songs.reduce((s, x) => s + x[f], 0),
      linked = new Set(songs.flatMap((s) => s.analysisKeys)),
      loose = analyses.filter((a) => !linked.has(a.key));
    return {
      songs: songs.sort((a, b) => b.total - a.total),
      totals: {
        media: sum('media'),
        charts: sum('chartBytes'),
        analysis: analyses.reduce((s, a) => s + a.bytes, 0),
        analysisLoose: loose.reduce((s, a) => s + a.bytes, 0),
        analysisCount: analyses.length,
        backups,
        backupCount: backupKeys.length,
        thumbs,
        thumbCount: thumbKeys.length,
        leftovers: packages,
        leftoverKeys: [...packageKeys, ...legacyKeys, ...orphanKeys],
        quarantine: quarantineKeys.length,
        loaded: [...assets.values()].reduce((s, r) => s + (DCMedia.isStub(r) ? 0 : DCMedia.meta(r).size), 0),
      },
      limit: DCAnalysisCache.limit(),
      usage: estimate?.usage ?? null,
      quota: estimate?.quota ?? null,
      details: estimate?.usageDetails || null,
      device,
    };
  }
  /** The songs in the order and groups of the library list, each group with its total. */
  function grouped(songs) {
    const byId = new Map(songs.map((s) => [s.id, s]));
    return libraryTree()
      .map(({ group, songs: list }) => {
        const rows = list.map((item) => byId.get(item.id)).filter(Boolean);
        return { name: group ? group.name : '未分组', rows, total: rows.reduce((t, x) => t + x.total, 0) };
      })
      .filter((g) => g.rows.length);
  }
  /* 6.21.0: one song as a row of the list (no table, so nothing scrolls sideways): name and the parts on the
     left, the total and a bar for its share on the right. */
  function row(s, biggest) {
    const parts = [
      s.charts + ' 个难度',
      '媒体 ' + mb(s.media),
      '谱面 ' + mb(s.chartBytes),
      s.analysis ? '分析 ' + mb(s.analysis) : '',
    ].filter(Boolean);
    return `<li class="storage-song"><span class="storage-song-text"><b>${esc(s.title)}</b><small>${parts.join(' · ')}</small></span><span class="storage-song-size"><b>${mb(s.total)}</b><i style="transform:scaleX(${biggest ? Math.max(0.02, s.total / biggest).toFixed(3) : 0})"></i></span>${s.analysis ? `<button type="button" class="storage-drop" data-drop-analysis="${esc(s.id)}" title="清除这首歌的分析缓存">清除分析</button>` : ''}</li>`;
  }
  /* 6.13.0: the counting runs in the task terminal (it reads every chart and backup copy). */
  async function open() {
    const result = await DCTask.run('统计存储明细', (t) => measure(t));
    if (!result.ok) return;
    openModal(
      header('存储明细') +
        '<div class="modal-content storage-report" id="storageReport"><p class="field-hint" role="status">正在统计…</p></div>',
      true,
    );
    await render(false, result.value);
  }
  async function render(all = false, measured = null) {
    const box = $('storageReport');
    if (!box) return;
    const r = measured || (await measure()),
      t = r.totals,
      groups = grouped(r.songs),
      many = r.songs.length > 60,
      limits = [100, 300, 500, 1000, 2000],
      current = DCAnalysisCache.limitMB();
    // The panel may have been closed (or opened again) while the sizes were being read.
    if (!box.isConnected || $('storageReport') !== box) return;
    // 6.21.0: one bar for the whole, then the parts as cards with the same colours, the settings, and the songs.
    const parts = [
        [
          'media',
          '媒体（音乐、图片）',
          t.media,
          `每个文件只存一份；内存中只有正在使用的歌曲 ${mb(t.loaded)}`,
        ],
        [
          'charts',
          '谱面',
          t.charts,
          `${session.songs.length} 首歌曲 · ${session.songs.reduce((n, x) => n + x.charts.length, 0)} 个难度`,
        ],
        ['analysis', '分析缓存', t.analysis, `${t.analysisCount} 份 · 上限 ${mb(r.limit)}`],
        [
          'backups',
          '副本',
          t.backupCount ? t.backups : 0,
          '使用中的歌曲各一份，保存完成且 5 分钟无操作后删除',
        ],
        [
          'thumbs',
          '曲绘缩略图',
          t.thumbCount ? t.thumbs : 0,
          t.thumbCount ? t.thumbCount + ' 张 · 歌曲列表用的小图' : '歌曲列表用的小图',
        ],
        [
          'leftovers',
          '旧版残留',
          t.leftoverKeys.length ? t.leftovers : 0,
          t.leftoverKeys.length
            ? t.leftoverKeys.length + ' 项 · 旧版 ZIP 副本、整库存档和无人使用的文件'
            : '旧版 ZIP 副本、整库存档和无人使用的文件',
        ],
      ],
      library = parts.reduce((n, p) => n + p[2], 0),
      share = (n) => (library ? Math.max(n ? 0.6 : 0, (n / library) * 100) : 0),
      biggest = Math.max(0, ...r.songs.map((x) => x.total));
    const windows = r.device?.client === 'windows';
    const device = r.device
      ? [
          [
            '应用数据合计',
            r.device.total,
            windows ? '网站代码和 data 文件夹' : '与系统“设置 → 应用 → 存储”的用户数据对应',
          ],
          ['应用本体', r.device.site, '网站代码与资源；更新时会临时多一份'],
          ['缓存', r.device.cache, windows ? '网页缓存，可随时清除' : 'WebView 的网页缓存，可随时清除'],
          ['网页数据（曲库）', r.device.webview, '其中数据库 ' + mb(r.device.indexedDB)],
        ]
      : [
          [
            '本机已用',
            r.usage,
            (r.quota ? '可用上限约 ' + mb(r.quota) : '') +
              (r.details?.caches ? ' · 网站缓存 ' + mb(r.details.caches) : ''),
          ],
        ];
    box.innerHTML = `<section class="storage-hero"><div class="storage-hero-top"><span><small>曲库数据</small><b>${mb(library)}</b></span>${device
      .map(
        ([name, n, note]) =>
          `<span title="${esc(note)}"><small>${name}</small><b>${n === null || n === undefined ? '浏览器未提供' : mb(n)}</b></span>`,
      )
      .join('')}</div><div class="storage-bar" role="img" aria-label="曲库数据组成">${parts
      .filter((p) => p[2] > 0)
      .map(
        ([id, name, n]) =>
          `<i class="part-${id}" style="width:${share(n).toFixed(2)}%" title="${esc(name)} ${mb(n)}"></i>`,
      )
      .join(
        '',
      )}</div>${r.device ? `<p class="field-hint">${device.map(([name, , note]) => `${name}：${note}`).join('；')}。</p>` : ''}</section>
<div class="storage-cards">${parts
      .map(
        ([id, name, n, note]) =>
          `<div class="part-${id}"><span><i class="storage-dot"></i>${name}</span><b>${n ? mb(n) : '无'}</b><small>${esc(note)}</small></div>`,
      )
      .join('')}</div>
<section class="storage-settings"><h4>清理与上限</h4><div class="storage-actions">${r.device ? '<button type="button" id="clearAppCache">清除缓存</button>' : ''}${window.DCStorage?.openData ? '<button type="button" id="openDataFolder">打开数据文件夹</button>' : ''}<label class="field">分析缓存上限<select id="analysisLimit">${limits.map((v) => `<option value="${v}" ${v === current ? 'selected' : ''}>${v >= 1000 ? v / 1000 + ' GB' : v + ' MB'}</option>`).join('')}</select></label><button type="button" id="clearAnalysis">清空全部分析缓存</button><button type="button" id="cleanLeftovers" ${t.leftoverKeys.length ? '' : 'disabled'}>清理旧版残留</button></div>
<p class="field-hint">${r.device ? '清除缓存不影响歌曲和设置。' : '网页版的代码由浏览器缓存管理，不计入本机已用。'}分析缓存满了以后，新的分析会替换最久没用过的分析；被替换的歌曲下次打开时重新分析。${t.analysisLoose ? '另有 ' + mb(t.analysisLoose) + ' 分析不属于当前曲库，会先被替换。' : ''}${t.quarantine ? ' 有 ' + t.quarantine + ' 个无法读取的难度已另存（quarantine），未删除。' : ''}</p></section>
<section class="storage-songs"><h4>每首歌 <small>${r.songs.length} 首 · 按分组</small></h4>${groups
      .map(
        (g) =>
          `<details class="storage-group" open><summary><span>${esc(g.name)}</span><small>${g.rows.length} 首</small><b>${mb(g.total)}</b></summary><ul class="storage-list">${(many && !all ? g.rows.slice(0, 20) : g.rows).map((x) => row(x, biggest)).join('')}</ul>${many && !all && g.rows.length > 20 ? `<p class="field-hint">另有 ${g.rows.length - 20} 首未显示</p>` : ''}</details>`,
      )
      .join('')}
${many && !all ? `<button type="button" id="storageAll">显示全部 ${r.songs.length} 首</button>` : ''}</section>`;
    $('analysisLimit').onchange = async () => {
      DCAnalysisCache.setLimitMB(+$('analysisLimit').value);
      const removed = await DCAnalysisCache.enforce();
      if (removed) toast('已按新上限移除 ' + removed + ' 份最久未用的分析');
      render(all);
    };
    $('clearAnalysis').onclick = async () => {
      await DCAnalysisCache.clear();
      toast('分析缓存已清空；打开歌曲时会重新分析');
      render(all);
    };
    $('cleanLeftovers').onclick = async () => {
      await writeChain.catch(() => {});
      if (!writtenCharts.size) {
        toast('曲库尚未完成分开保存，暂不清理');
        return;
      }
      await DCStore.write({ del: t.leftoverKeys });
      toast('已清理 ' + t.leftoverKeys.length + ' 项旧版残留');
      render(all);
    };
    box.querySelectorAll('[data-drop-analysis]').forEach((b) => {
      b.onclick = async () => {
        const s = r.songs.find((x) => x.id === b.dataset.dropAnalysis);
        await DCAnalysisCache.forget(s.analysisKeys, true);
        render(all);
      };
    });
    if ($('storageAll')) $('storageAll').onclick = () => render(true);
    if ($('openDataFolder')) $('openDataFolder').onclick = () => window.DCStorage.openData();
    if ($('clearAppCache'))
      $('clearAppCache').onclick = () => {
        window.DCStorage.clearCache();
        toast('缓存已清除');
        setTimeout(() => render(all), 800);
      };
  }
  return { measure, open, render };
})();
window.DCStorageReport = DCStorageReport;
