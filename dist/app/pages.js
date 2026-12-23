/* 6.12.0 pages. The app opens on 主页 (home): only entries. 本地歌曲库 lists the songs; 制谱 (the editor,
   the old workspace) and 试玩 are opened from it for one song. 工具 and 关于 gather what the 更多 menu had.
   Pages are layers over the editor: the editor keeps its state while another page is shown, and returning
   from the background keeps the page. The Android back key goes one page up (editor → library → home). */
'use strict';
const DCPages = (() => {
  const LAYERS = { home: 'homePage', library: 'libraryPage', tools: 'toolsPage', about: 'aboutPage' };
  let current = 'editor',
    picked = null,
    query = '',
    coverWatch = null;

  function show(page) {
    if (!(page in LAYERS) && page !== 'editor') page = 'home';
    if (current === 'editor' && page !== 'editor') {
      pause();
      flushSave(false);
    }
    current = page;
    document.documentElement.dataset.page = page;
    for (const [name, id] of Object.entries(LAYERS)) $(id).hidden = name !== page;
    if (page === 'home') renderHome();
    if (page === 'library') renderLibraryPage();
    if (page === 'editor') {
      drawDirty = true;
      requestAnimationFrame(() => {
        applyDeviceLayout();
        drawEditor();
        drawTimeline();
      });
    }
    return true;
  }
  /** Back key: one page up. False on the home page (the app then asks whether to leave). */
  function back() {
    if (current === 'home') return false;
    if (current === 'editor') return show('library');
    return show('home');
  }

  /* ---- 主页 ---- */
  function renderHome() {
    $('homeLibraryCount').textContent = session ? session.songs.length + ' 首歌曲' : '';
    $('homeAccountState').textContent = DCStartup.accountText() || '未登录';
    renderNet();
  }
  function renderNet() {
    const on = navigator.onLine !== false;
    $('homeNet').textContent = on ? '在线' : '离线';
    $('homeNet').classList.toggle('offline', !on);
    $('homeNet').title = on ? '已连接网络' : '未连接网络：本地歌曲、制谱和试玩照常可用';
  }
  addEventListener('online', renderNet);
  addEventListener('offline', renderNet);

  /* ---- 本地歌曲库 ---- */
  const matches = (item) => {
    if (!query) return true;
    const q = query.toLowerCase();
    return (
      (item.song.title || '').toLowerCase().includes(q) || (item.song.artist || '').toLowerCase().includes(q)
    );
  };
  function card(item) {
    const cover = songCoverURL(item),
      chosen = item.id === picked,
      levels = item.charts
        .map(
          (c) =>
            `<i style="--tier:${C.LEVELS[c.tier]?.color || 'var(--accent)'}">${esc(String(c.level))}</i>`,
        )
        .join('');
    return `<button type="button" class="lib-card ${chosen ? 'selected' : ''} ${item.id === session.activeSongId ? 'current' : ''}" data-lib-song="${esc(item.id)}" aria-pressed="${chosen}"><span class="lib-cover">${cover ? `<img src="${cover}" alt="" loading="lazy" decoding="async">` : 'DC'}</span><span class="lib-text"><b>${esc(item.song.title || '未命名歌曲')}</b><small>${esc(item.song.artist || '未填写艺术家')}</small><span class="lib-levels">${levels}</span></span></button>`;
  }
  function renderLibraryPage() {
    if (!session) return;
    if (!session.songs.some((s) => s.id === picked)) picked = session.activeSongId;
    $('libPageCount').textContent = session.songs.length + ' 首';
    const tree = libraryTree()
      .map(({ group, songs }) => ({ group, songs: songs.filter(matches) }))
      .filter(({ group, songs }) => songs.length || (group && !query));
    $('libPageList').innerHTML =
      tree
        .map(({ group, songs }) =>
          !group
            ? `<section class="lib-group open"><h3>未分组 <small>${songs.length}</small></h3><div class="lib-grid">${songs.map(card).join('')}</div></section>`
            : `<section class="lib-group ${group.open || query ? 'open' : ''}"><button type="button" class="lib-group-head" data-lib-group="${esc(group.id)}" aria-expanded="${!!(group.open || query)}"><svg class="icon" aria-hidden="true"><use href="#i-folder"></use></svg><b>${esc(group.name)}</b><small>${songs.length}</small></button><div class="lib-grid">${songs.map(card).join('') || '<p class="field-hint">空分组</p>'}</div></section>`,
        )
        .join('') ||
      `<p class="lib-empty">${query ? '没有找到匹配的歌曲' : '歌曲库是空的：点“导入”或“新建歌曲”'}</p>`;
    $$('[data-lib-song]').forEach(
      (b) =>
        (b.onclick = () => {
          picked = b.dataset.libSong;
          renderLibraryPage();
        }),
    );
    $$('[data-lib-group]').forEach(
      (b) =>
        (b.onclick = () => {
          const group = libraryGroups().find((g) => g.id === b.dataset.libGroup);
          if (!group) return;
          group.open = !group.open;
          librarySignature = '';
          save();
          renderLibraryPage();
        }),
    );
    renderDetail();
  }
  function renderDetail() {
    const item = session.songs.find((s) => s.id === picked);
    if (!item) {
      $('libPageDetail').innerHTML = '<p class="field-hint">选择一首歌曲</p>';
      return;
    }
    const cover = songCoverURL(item),
      group = libraryGroups().find((g) => g.id === item.groupId);
    $('libPageDetail').innerHTML =
      `<div class="lib-detail-cover">${cover ? `<img src="${cover}" alt="">` : '<span>DC</span>'}</div><h3>${esc(item.song.title || '未命名歌曲')}</h3><p class="lib-detail-artist">${esc(item.song.artist || '未填写艺术家')}</p><p class="field-hint">${group ? '分组 ' + esc(group.name) + ' · ' : ''}${item.charts.length} 个难度</p><ol class="lib-detail-charts">${item.charts
        .map(
          (c) =>
            `<li style="--tier:${C.LEVELS[c.tier]?.color || 'var(--accent)'}"><b>${esc(String(c.level))}</b><span>${esc(c.name)}<small>${c.mode === 'show' ? '秀谱 · ' : ''}${esc(C.LEVELS[c.tier]?.name || '')}</small></span></li>`,
        )
        .join(
          '',
        )}</ol><div class="lib-detail-actions"><button type="button" class="primary" id="libOpenEditor"><svg class="icon" aria-hidden="true"><use href="#i-edit"></use></svg>制谱</button><button type="button" id="libOpenPlay"><svg class="icon" aria-hidden="true"><use href="#i-play"></use></svg>试玩</button><button type="button" id="libExport"><svg class="icon" aria-hidden="true"><use href="#i-export"></use></svg>导出</button><button type="button" id="libDelete" class="danger-text">删除…</button></div>`;
    $('libOpenEditor').onclick = () => openSong(item.id, () => show('editor'));
    $('libOpenPlay').onclick = () => openSong(item.id, () => $('playLabBtn').click());
    $('libExport').onclick = () => openSong(item.id, () => $('exportBtn').click());
    $('libDelete').onclick = () => deleteLocalModal(item.id);
  }
  async function openSong(id, then) {
    if (id !== session.activeSongId) await switchSong(id);
    if (session.activeSongId === id) then();
  }
  /** Redraws the library page when it is shown (covers read later, songs added or removed). */
  function refresh() {
    if (current === 'library') renderLibraryPage();
    if (current === 'home') renderHome();
  }

  function bind() {
    DCUpdateTerminal.setup({ esc, header, open: openModal });
    $$('[data-home]').forEach(
      (b) =>
        (b.onclick = () => {
          const to = b.dataset.home;
          if (to === 'settings') $('settingsBtn').click();
          else if (to === 'account') $('accountBtn').click();
          else show(to);
        }),
    );
    $$('[data-page-home]').forEach((b) => (b.onclick = () => show('home')));
    $('homeBtn').onclick = () => show('home');
    $('libraryPageBtn').onclick = () => show('library');
    document.querySelector('.topbar .brand').onclick = (event) => {
      event.preventDefault();
      show('home');
    };
    $('homeUpdateBtn').onclick = () => DCUpdateTerminal.open();
    $('libSearch').oninput = () => {
      query = $('libSearch').value.trim();
      renderLibraryPage();
    };
    $('libPageImport').onclick = () => $('addSongsBtn').click();
    $('libPageNew').onclick = () => $('newSongBtn').click();
    $('libPageManage').onclick = () => $('libraryManageBtn').click();
    $('libPageSort').onclick = () => {
      $('librarySortBtn').click();
      renderLibraryPage();
    };
    $('libPageStorage').onclick = () => $('storageBtn').click();
    const tools = {
      keytest: () => {
        $('playLabBtn').click();
        requestAnimationFrame(() => document.querySelector('[data-play-page="keytest"]')?.click());
      },
      play: () => $('playLabBtn').click(),
      rec: () => $('recLabBtn').click(),
      skin: () => $('skinBtn').click(),
      storage: () => $('storageBtn').click(),
      import: () => $('importBtn').click(),
      export: () => $('exportBtn').click(),
      guide: () => $('userGuideBtn').click(),
      dev: () => $('devGuideBtn').click(),
      plan: () => $('planBtn').click(),
      legal: () => $('legalBtn').click(),
      update: () => DCUpdateTerminal.open(),
    };
    $$('[data-page-tool]').forEach((b) => (b.onclick = () => tools[b.dataset.pageTool]?.()));
  }
  return {
    show,
    back,
    refresh,
    bind,
    get current() {
      return current;
    },
    get picked() {
      return picked;
    },
  };
})();
window.DCPages = DCPages;
