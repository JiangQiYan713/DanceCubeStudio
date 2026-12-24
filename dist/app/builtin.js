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
    note: '维护者制作的经典谱：多押、变速（SV）与 BPM 变化（172 → 180 → 200 → 172 …），适合研究谱面文件结构和评审算法（手序分析、自动写谱）。',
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
  if (!fresh.length) return;
  const missing = fresh.filter((b) => !builtinPresent(b));
  if (missing.length) {
    if (!mutationAllowed()) return;
    if (!(await addBuiltinSongs(missing))) return;
    toast('已加入内置歌曲：' + missing.map((b) => '《' + b.title + '》').join(''));
  }
  markBuiltinSeen(fresh.map((b) => b.id));
}
window.DCBuiltin = {
  list: BUILTIN_SONGS,
  present: builtinPresent,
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
