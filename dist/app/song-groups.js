/* 歌曲分组: one level of groups in the song list, sorting, and the dialog for tidying up many songs. */
'use strict';
const pinyin = new Intl.Collator('zh-CN-u-co-pinyin', { numeric: true, sensitivity: 'base' });
const libraryGroups = () => session.library.groups;
const groupName = (id) => libraryGroups().find((g) => g.id === id)?.name || '';
/** The song list as it is shown: groups first, then the songs without one. Each: { group, songs }. */
function libraryTree() {
  const byName = session.library.sort === 'name',
    songs = byName
      ? [...session.songs].sort((a, b) => pinyin.compare(a.song.title, b.song.title))
      : session.songs,
    groups = byName ? [...libraryGroups()].sort((a, b) => pinyin.compare(a.name, b.name)) : libraryGroups();
  return [
    ...groups.map((group) => ({ group, songs: songs.filter((s) => s.groupId === group.id) })),
    { group: null, songs: songs.filter((s) => !s.groupId) },
  ];
}
function songRow(s) {
  const selected = s.id === session.activeSongId,
    cover = songCoverURL(s);
  return `<button class="song-row ${selected ? 'selected' : ''}" role="option" aria-selected="${selected}" data-song-select="${esc(s.id)}"><span class="song-thumb">${cover ? `<img src="${cover}" alt="" loading="lazy" decoding="async">` : 'DC'}</span><span class="song-row-text"><b data-song-title="${esc(s.id)}">${esc(s.song.title)}</b><small>${s.charts.length} 个难度</small></span></button>`;
}
function songTreeView() {
  return libraryTree()
    .map(({ group, songs }) =>
      !group
        ? songs.map(songRow).join('')
        : `<section class="song-group ${group.open ? 'open' : ''} ${songs.some((s) => s.id === session.activeSongId) ? 'current' : ''}"><button class="song-group-head" data-song-group="${esc(group.id)}" aria-expanded="${group.open}"><svg class="icon" aria-hidden="true"><use href="#i-folder"></use></svg><b>${esc(group.name)}</b><small>${songs.length}</small></button><div class="song-group-body"><div>${songs.map(songRow).join('') || '<p class="field-hint">空分组</p>'}</div></div></section>`,
    )
    .join('');
}
function redrawLibrary() {
  librarySignature = '';
  renderLibrary();
}
function toggleGroup(id) {
  const group = libraryGroups().find((g) => g.id === id);
  if (!group) return;
  group.open = !group.open;
  // Only the class changes, so that the songs slide open instead of being drawn again.
  const head = $$('[data-song-group]').find((b) => b.dataset.songGroup === id);
  head.parentElement.classList.toggle('open', group.open);
  head.setAttribute('aria-expanded', String(group.open));
  librarySignature = '';
  save();
}
function setGroupsOpen(open) {
  for (const group of libraryGroups()) group.open = open;
  redrawLibrary();
  save();
}
/** The group with this name, made when it does not exist yet. An empty name means no group. */
function groupFor(name) {
  const label = String(name || '')
    .trim()
    .slice(0, 40);
  if (!label) return '';
  let group = libraryGroups().find((g) => g.name === label);
  if (!group) {
    group = { id: C.uid(), name: label, open: true };
    libraryGroups().push(group);
  }
  return group.id;
}
$('librarySortBtn').onclick = () => {
  session.library.sort = session.library.sort === 'name' ? 'added' : 'name';
  redrawLibrary();
  save();
  toast(session.library.sort === 'name' ? '歌曲按首字母排序' : '歌曲按添加顺序排序');
};
$('libraryFoldBtn').onclick = () => {
  if (!libraryGroups().length) {
    libraryManager();
    return;
  }
  setGroupsOpen(!libraryGroups().some((g) => g.open));
};
$('libraryManageBtn').onclick = () => libraryManager();

/* The dialog: tick songs, then move, export or import them together. */
function libraryManager(ticked = new Set()) {
  if (!mutationAllowed()) return;
  DCProject.sync(session);
  openModal(
    header('整理歌曲') +
      `<div class="modal-content library-manager"><div class="manager-bar"><input id="managerSearch" placeholder="搜索曲名 / 艺术家" aria-label="搜索歌曲"><select id="managerSort" aria-label="排序"><option value="added">按添加顺序</option><option value="name">按首字母</option></select><button id="managerOpen">全部展开</button><button id="managerClose">全部收起</button></div><form id="managerNew" class="manager-bar"><input id="managerGroupName" maxlength="40" placeholder="新分组名称" aria-label="新分组名称"><button type="submit">＋ 新建分组</button></form><div id="managerList" class="manager-list"></div><div class="manager-actions"><label class="check-line"><input id="managerAll" type="checkbox"> <span id="managerCount"></span></label><label class="manager-move">移到<select id="managerTarget"></select></label><button id="managerExport">批量导出</button><label class="button-link">批量导入<input id="managerImport" type="file" accept=".zip,.mcz,.mc,.json,.txt,audio/*" multiple hidden></label></div><p class="field-hint">批量导入的歌曲会放进“移到”所选的分组；从本站导出的多首歌曲包会恢复原来的分组。一首歌只属于一个分组，也可以不分组。</p></div>`,
    true,
  );
  $('managerSort').value = session.library.sort;
  const visible = () => {
      const query = $('managerSearch').value.trim().toLowerCase();
      return libraryTree().map(({ group, songs }) => ({
        group,
        songs: songs.filter((s) => (s.song.title + ' ' + s.song.artist).toLowerCase().includes(query)),
      }));
    },
    rename = (group, name) => {
      const label = name.trim().slice(0, 40);
      if (!label || (label !== group.name && libraryGroups().some((g) => g.name === label))) {
        toast(label ? '已有同名分组' : '分组名称不能为空');
        draw();
        return;
      }
      group.name = label;
      done();
    },
    done = () => {
      redrawLibrary();
      save();
      draw();
    };
  let target = '';
  function draw() {
    if (!$('managerList')) return;
    for (const id of [...ticked]) if (!session.songs.some((s) => s.id === id)) ticked.delete(id);
    const tree = visible(),
      shown = tree.flatMap((t) => t.songs);
    $('managerList').innerHTML = tree
      .filter((t) => t.group || t.songs.length)
      .map(
        ({ group, songs }) =>
          `<section><header><input type="checkbox" data-manager-group="${esc(group?.id || '')}" ${songs.length && songs.every((s) => ticked.has(s.id)) ? 'checked' : ''} ${songs.length ? '' : 'disabled'} aria-label="选择整个分组">${group ? `<input class="manager-name" value="${esc(group.name)}" maxlength="40" data-manager-rename="${esc(group.id)}" aria-label="分组名称"><small>${songs.length} 首</small><button data-manager-fold="${esc(group.id)}">${group.open ? '收起' : '展开'}</button><button class="danger-text" data-manager-remove="${esc(group.id)}" title="只解散分组，歌曲保留">解散</button>` : `<b>未分组</b><small>${songs.length} 首</small>`}</header>${
            !group || group.open
              ? songs
                  .map(
                    (s) =>
                      `<label class="manager-song"><input type="checkbox" data-manager-song="${esc(s.id)}" ${ticked.has(s.id) ? 'checked' : ''}><span class="song-thumb">${songCoverURL(s) ? `<img src="${songCoverURL(s)}" alt="">` : 'DC'}</span><span><b>${esc(s.song.title)}</b><small>${esc([s.song.artist, s.charts.length + ' 个难度'].filter(Boolean).join(' · '))}</small></span></label>`,
                  )
                  .join('')
              : ''
          }</section>`,
      )
      .join('');
    $('managerAll').checked = !!shown.length && shown.every((s) => ticked.has(s.id));
    $('managerCount').textContent = ticked.size ? `已选 ${ticked.size} 首` : '全选';
    $('managerExport').disabled = !ticked.size;
    $('managerTarget').innerHTML =
      `<option value="" disabled selected>选择分组…</option><option value="-">未分组</option>` +
      libraryGroups()
        .map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`)
        .join('');
    if (target && (target === '-' || groupName(target))) $('managerTarget').value = target;
    for (const el of $$('[data-manager-song]'))
      el.onchange = () => {
        if (el.checked) ticked.add(el.dataset.managerSong);
        else ticked.delete(el.dataset.managerSong);
        draw();
      };
    for (const el of $$('[data-manager-group]'))
      el.onchange = () => {
        const part = tree.find((t) => (t.group?.id || '') === el.dataset.managerGroup);
        for (const s of part.songs) ticked[el.checked ? 'add' : 'delete'](s.id);
        draw();
      };
    for (const el of $$('[data-manager-rename]'))
      el.onchange = () =>
        rename(
          libraryGroups().find((g) => g.id === el.dataset.managerRename),
          el.value,
        );
    for (const el of $$('[data-manager-fold]'))
      el.onclick = () => {
        const group = libraryGroups().find((g) => g.id === el.dataset.managerFold);
        group.open = !group.open;
        done();
      };
    for (const el of $$('[data-manager-remove]'))
      el.onclick = () => {
        const id = el.dataset.managerRemove;
        for (const s of session.songs) if (s.groupId === id) s.groupId = '';
        session.library.groups = libraryGroups().filter((g) => g.id !== id);
        done();
        toast('分组已解散，歌曲保留在未分组中');
      };
  }
  $('managerSearch').oninput = draw;
  $('managerSort').onchange = () => {
    session.library.sort = $('managerSort').value;
    done();
  };
  $('managerOpen').onclick = () => {
    setGroupsOpen(true);
    draw();
  };
  $('managerClose').onclick = () => {
    setGroupsOpen(false);
    draw();
  };
  $('managerNew').onsubmit = (e) => {
    e.preventDefault();
    const name = $('managerGroupName').value.trim();
    if (!name) return;
    if (libraryGroups().some((g) => g.name === name)) {
      toast('已有同名分组');
      return;
    }
    target = groupFor(name);
    $('managerGroupName').value = '';
    // Songs that are already ticked are what the new group is for.
    for (const s of session.songs) if (ticked.has(s.id)) s.groupId = target;
    const moved = ticked.size;
    ticked.clear();
    done();
    toast(moved ? `已建立“${name}”并移入 ${moved} 首歌曲` : `已建立分组“${name}”`);
  };
  $('managerAll').onchange = () => {
    for (const s of visible().flatMap((t) => t.songs))
      ticked[$('managerAll').checked ? 'add' : 'delete'](s.id);
    draw();
  };
  $('managerTarget').onchange = () => {
    target = $('managerTarget').value;
    if (!ticked.size) return;
    const moved = ticked.size;
    for (const s of session.songs) if (ticked.has(s.id)) s.groupId = target === '-' ? '' : target;
    ticked.clear();
    done();
    toast(`已将 ${moved} 首歌曲移到${target === '-' ? '未分组' : '“' + groupName(target) + '”'}`);
  };
  $('managerExport').onclick = () => exportModal(session.songs.filter((s) => ticked.has(s.id)));
  $('managerImport').onchange = async () => {
    const files = [...$('managerImport').files],
      group = target && target !== '-' ? target : '';
    $('modal').close();
    try {
      await handleImports(files, group);
    } catch (e) {
      toast('导入失败：' + e.message);
    }
  };
  draw();
}
