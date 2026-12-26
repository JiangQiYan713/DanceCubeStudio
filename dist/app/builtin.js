/*
 * 6.17.0 内置歌曲. The songs that come with the site: added once when a version brings a new one, and put
 * back from 设置 → 备份与恢复 → 内置歌曲 after they were deleted. A song counts as present when one of
 * its charts has the built-in chart file name (also when renamed or moved to another group).
 */
'use strict';
const BUILTIN_SONGS = [
  {
    id: 'crush',
    title: 'Crush BETA(VIP)',
    artist: 'shadow_bling',
    file: 'assets/default.mcz',
    name: 'Crush BETA(VIP).mcz',
    marker: '1738076956.mc',
    note: '默认示例曲，两个经典难度。',
  },
  {
    id: 'tape-error-41',
    title: 'TAPE ERROR - 41',
    artist: 'Unknown',
    file: 'assets/builtin/tape-error-41.zip',
    name: 'TAPE ERROR - 41.zip',
    marker: '1743234864.mc',
    since: '6.17.0',
    // 6.18.6 第 2 版: 难度 专家 12 → 大师 0，加入曲绘（可显示区域.jpg）.
    revision: 2,
    fingerprint: '2gn7mayw4k0',
    previous: ['14oh82uvv08'],
    change: '难度改为大师 0 级，加入曲绘',
    note: '维护者制作的经典谱（大师 0 级，带曲绘）：多押、变速（SV）与 BPM 变化（172 → 180 → 200 → 172 …），适合研究谱面文件结构和评审算法（手序分析、自动写谱）。',
  },
];
const BUILTIN_KEY = 'dc-studio-builtin';
function builtinPresent(b) {
  return session.songs.some((s) =>
    s.charts.some(
      (c) =>
        String(c.filename || '')
          .split('/')
          .pop() === b.marker,
    ),
  );
}
function builtinSeen() {
  try {
    const v = localStorage.getItem(BUILTIN_KEY);
    return v === '*' ? BUILTIN_SONGS.map((b) => b.id) : JSON.parse(v || '[]');
  } catch {
    return [];
  }
}
function markBuiltinSeen(ids) {
  try {
    if (localStorage.getItem(BUILTIN_KEY) === '*') return;
    localStorage.setItem(BUILTIN_KEY, JSON.stringify([...new Set([...builtinSeen(), ...ids])]));
  } catch {}
}
async function addBuiltinSongs(list) {
  const files = await Promise.all(
    list.map(async (b) => {
      const r = await fetch(b.file);
      if (!r.ok) throw Error('内置歌曲读取失败：' + b.title);
      return new File([await r.blob()], b.name, { type: 'application/zip' });
    }),
  );
  const before = session.songs.length;
  await handleImports(files);
  return list.filter(builtinPresent).length && session.songs.length > before;
}
/* At start: a song that this version brings is added once. Deleted later, it stays deleted until restored. */
async function builtinStartup() {
  const seen = builtinSeen(),
    fresh = BUILTIN_SONGS.filter((b) => b.since && !seen.includes(b.id));
  if (fresh.length) {
    const missing = fresh.filter((b) => !builtinPresent(b));
    if (missing.length) {
      if (!mutationAllowed()) return;
      if (!(await addBuiltinSongs(missing))) return;
      toast('已加入内置歌曲：' + missing.map((b) => '《' + b.title + '》').join(''));
    }
    markBuiltinSeen(fresh.map((b) => b.id));
  }
  await builtinUpgrade();
}
/*
 * 6.18.6 新版内置歌曲. A song with a newer revision is pushed once: a copy that is still exactly the old version
 * (same difficulties, notes, timing, levels, names, music and picture) is replaced by the new one, in the same
 * group; a copy the user has changed stays, and the new version is added beside it. A song the user deleted
 * stays deleted (恢复 brings the new version).
 */
const BUILTIN_REV_KEY = 'dc-studio-builtin-rev';
function builtinRevisions() {
  try {
    return JSON.parse(localStorage.getItem(BUILTIN_REV_KEY) || '{}') || {};
  } catch {
    return {};
  }
}
function markBuiltinRevision(b) {
  try {
    localStorage.setItem(BUILTIN_REV_KEY, JSON.stringify({ ...builtinRevisions(), [b.id]: b.revision }));
  } catch {}
}
/* What the package holds, without ids: equal for the same files, whatever the library did with them. */
function builtinFingerprint(item) {
  const round = (x) => (x == null ? null : Math.round(x * 1e6) / 1e6),
    noIds = (k, v) => (k === 'id' || k === 'raw' ? undefined : typeof v === 'number' ? round(v) : v),
    text = JSON.stringify(
      [
        item.song.title || '',
        item.song.artist || '',
        item.charts
          .map((c) => [
            String(c.filename || '')
              .split('/')
              .pop(),
            c.name,
            c.creator || '',
            c.level,
            c.tier,
            round(c.bpm),
            round(c.offset),
            round(c.audioBeat),
            c.audioName || '',
            c.backgroundName || '',
            c.timings,
            c.effects,
            c.notes
              .map((n) => [round(n.beat), n.lane, round(n.end)])
              .sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] ?? -1) - (b[2] ?? -1)),
          ])
          .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
      ],
      noIds,
    );
  // (cyrb53: a short, stable hash)
  let h1 = 0xdeadbeef,
    h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
async function builtinUpgrade() {
  const revs = builtinRevisions();
  for (const b of BUILTIN_SONGS) {
    if (!b.revision || (revs[b.id] || 1) >= b.revision) continue;
    const mine = session.songs.filter((s) =>
      s.charts.some(
        (c) =>
          String(c.filename || '')
            .split('/')
            .pop() === b.marker,
      ),
    );
    if (!mine.length) {
      markBuiltinRevision(b);
      continue;
    }
    if (!mutationAllowed()) return;
    const prints = [];
    for (const s of mine) prints.push(builtinFingerprint(await ensureCharts(s.id)));
    if (prints.includes(b.fingerprint)) {
      markBuiltinRevision(b);
      continue;
    }
    const old = mine.filter((s, i) => b.previous.includes(prints[i])),
      before = new Set(session.songs.map((s) => s.id));
    try {
      const r = await fetch(b.file);
      if (!r.ok) throw Error('内置歌曲读取失败：' + b.title);
      await handleImports(
        [new File([await r.blob()], b.name, { type: 'application/zip' })],
        old[0]?.groupId || '',
      );
    } catch (err) {
      toast(err.message);
      return;
    }
    if (!session.songs.some((s) => !before.has(s.id))) return; // not added: try again next time
    if (old.length) {
      const done = await deleteSongsNow(
        old.map((s) => s.id),
        '更新内置歌曲《' + b.title + '》',
      );
      if (!done.ok) return;
      toast('内置歌曲《' + b.title + '》已更新：' + b.change);
    } else toast('已加入新版内置歌曲《' + b.title + '》（' + b.change + '）；你改过的旧版保留');
    markBuiltinRevision(b);
    window.DCPages?.refresh();
  }
}
window.DCBuiltin = {
  list: BUILTIN_SONGS,
  present: builtinPresent,
  fingerprint: builtinFingerprint,
  fingerprintOf: async (id) => builtinFingerprint(await ensureCharts(id)),
  upgrade: builtinUpgrade,
  /* 设置 → 备份与恢复 → 内置歌曲 */
  render(el, { esc: e }) {
    if (!el) return;
    const draw = () => {
      const missing = BUILTIN_SONGS.filter((b) => !builtinPresent(b));
      el.innerHTML = `<ul class="builtin-list">${BUILTIN_SONGS.map(
        (b) =>
          `<li><b>${e(b.title)}</b> <small>${e(b.artist)}</small> <span class="builtin-state">${builtinPresent(b) ? '✓ 在歌曲库中' : '已删除'}</span><p class="field-hint">${e(b.note)}</p></li>`,
      ).join(
        '',
      )}</ul><button id="restoreBuiltin" type="button" ${missing.length ? '' : 'disabled'}>${missing.length ? '恢复 ' + missing.length + ' 首已删除的内置歌曲' : '内置歌曲都在歌曲库中'}</button><p class="field-hint">恢复时按导入谱包处理，加到“未分组”；已在歌曲库中的歌曲不会重复添加，其它歌曲不受影响。</p>`;
      el.querySelector('#restoreBuiltin').onclick = async () => {
        if (!mutationAllowed()) return toast('请先完成当前任务');
        const list = BUILTIN_SONGS.filter((b) => !builtinPresent(b));
        if (!list.length) return draw();
        $('modal').close();
        try {
          if (await addBuiltinSongs(list)) {
            markBuiltinSeen(list.map((b) => b.id));
            toast('已恢复内置歌曲：' + list.map((b) => '《' + b.title + '》').join(''));
          }
        } catch (err) {
          toast(err.message);
        }
      };
    };
    draw();
  },
};
