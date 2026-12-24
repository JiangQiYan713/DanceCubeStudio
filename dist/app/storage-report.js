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
  function row(s) {
    return `<tr><th scope="row">${esc(s.title)}</th><td>${s.charts}</td><td>${mb(s.media)}</td><td>${mb(s.chartBytes)}</td><td>${s.analysis ? mb(s.analysis) : '—'}</td><td><b>${mb(s.total)}</b></td><td>${s.analysis ? `<button type="button" data-drop-analysis="${esc(s.id)}">清除分析</button>` : ''}</td></tr>`;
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
    box.innerHTML = `<div class="storage-cards">
${
  r.device
    ? `<div><span>应用数据合计</span><b>${mb(r.device.total)}</b><small>与系统“设置 → 应用 → 存储”的用户数据对应</small></div>
<div><span>应用本体（网站代码与资源）</span><b>${mb(r.device.site)}</b><small>更新时会临时多一份，完成后删除</small></div>
<div><span>缓存</span><b>${mb(r.device.cache)}</b><small>WebView 自己的网页缓存，可随时清除</small></div>
<div><span>网页数据（曲库）</span><b>${mb(r.device.webview)}</b><small>其中数据库 ${mb(r.device.indexedDB)}</small></div>`
    : `<div><span>本机已用</span><b>${r.usage === null ? '浏览器未提供' : mb(r.usage)}</b><small>${r.quota ? '可用上限约 ' + mb(r.quota) : ''}${r.details?.caches ? ' · 网站缓存 ' + mb(r.details.caches) : ''}</small></div>`
}
<div><span>媒体（音乐、图片）</span><b>${mb(t.media)}</b><small>每个文件只存一份；内存中只有正在使用的歌曲 ${mb(t.loaded)}</small></div>
<div><span>谱面</span><b>${mb(t.charts)}</b><small>${session.songs.length} 首歌曲 · ${session.songs.reduce((s, x) => s + x.charts.length, 0)} 个难度</small></div>
<div><span>分析缓存</span><b>${mb(t.analysis)}</b><small>${t.analysisCount} 份 · 上限 ${mb(r.limit)}</small></div>
<div><span>副本</span><b>${t.backupCount ? mb(t.backups) : '无'}</b><small>使用中的歌曲各一份，保存完成且 5 分钟无操作后删除</small></div>
<div><span>曲绘缩略图</span><b>${t.thumbCount ? mb(t.thumbs) + ' · ' + t.thumbCount + ' 张' : '无'}</b><small>歌曲列表用的小图，删除歌曲或更换图片时一起移除</small></div>
<div><span>旧版残留</span><b>${t.leftoverKeys.length ? mb(t.leftovers) + ' · ' + t.leftoverKeys.length + ' 项' : '无'}</b><small>旧版 ZIP 副本、整库存档和无人使用的文件</small></div>
</div>
<div class="storage-actions">${r.device ? '<button type="button" id="clearAppCache">清除缓存</button>' : ''}<label class="field">分析缓存上限<select id="analysisLimit">${limits.map((v) => `<option value="${v}" ${v === current ? 'selected' : ''}>${v >= 1000 ? v / 1000 + ' GB' : v + ' MB'}</option>`).join('')}</select></label><button type="button" id="clearAnalysis">清空全部分析缓存</button><button type="button" id="cleanLeftovers" ${t.leftoverKeys.length ? '' : 'disabled'}>清理旧版残留</button></div>
<p class="field-hint">${r.device ? '应用数据合计包括应用本体、缓存、网页数据和其他少量文件；清除缓存不影响歌曲和设置。' : '网页版的代码由浏览器缓存管理，不计入本机已用。'}分析缓存满了以后，新的分析会替换最久没用过的分析；被替换的歌曲下次打开时重新分析。${t.analysisLoose ? '另有 ' + mb(t.analysisLoose) + ' 分析不属于当前曲库，会先被替换。' : ''}${t.quarantine ? ' 有 ' + t.quarantine + ' 个无法读取的难度已另存（quarantine），未删除。' : ''}</p>
<div class="storage-table-wrap"><table class="storage-table"><thead><tr><th scope="col">分组 / 歌曲</th><th scope="col">难度</th><th scope="col">媒体</th><th scope="col">谱面</th><th scope="col">分析</th><th scope="col">合计</th><th scope="col"><span class="sr-only">操作</span></th></tr></thead>${groups
      .map(
        (g) =>
          `<tbody><tr class="storage-group"><th scope="rowgroup" colspan="5">${esc(g.name)} · ${g.rows.length} 首</th><td><b>${mb(g.total)}</b></td><td></td></tr>${(many && !all ? g.rows.slice(0, 20) : g.rows).map(row).join('')}${many && !all && g.rows.length > 20 ? `<tr><td colspan="7" class="field-hint">另有 ${g.rows.length - 20} 首未显示</td></tr>` : ''}</tbody>`,
      )
      .join('')}</table></div>
${many && !all ? `<button type="button" id="storageAll">显示全部 ${r.songs.length} 首</button>` : ''}`;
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
