/* 6.12.0 pages. The app opens on 主页 (home): only entries. 本地歌曲库 lists the songs; 编辑 (the editor,
   the old workspace) and 试玩 are opened from it for one song and one difficulty. 工具 and 关于 gather what the 更多 menu had.
   Pages are layers over the editor: the editor keeps its state while another page is shown, and returning
   from the background keeps the page. The Android back key goes one page up (editor → library → home). */
'use strict';
const DCPages = (() => {
  const LAYERS = {
    home: 'homePage',
    library: 'libraryPage',
    tools: 'toolsPage',
    about: 'aboutPage',
  };
  let current = 'editor',
    picked = null,
    query = '',
    coverWatch = null;

  function show(page) {
    if (!(page in LAYERS) && page !== 'editor') page = 'home';
    // 6.14.0 制谱须知: the editor opens only once the user has agreed; otherwise the library stays.
    if (page === 'editor' && window.DCChartConsent && !DCChartConsent.agreed()) {
      DCChartConsent.ensure().then((ok) => {
        if (ok) show('editor');
        else if (current !== 'library') show('library');
      });
      if (current === 'editor') page = 'library';
      else return false;
    }
    if (current === 'editor' && page !== 'editor') {
      pause();
      flushSave(false);
      // 6.13.0: the other pages hold no song: its music and pictures are let go until it opens again.
      releaseSong();
    }
    if (page !== 'library') {
      for (const m of $$('.pop-menu')) m.hidden = true;
      stopPreview();
    }
    current = page;
    document.documentElement.dataset.appPage = page;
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

  /* ---- 本地歌曲库 (6.13.0) ----
     No song is opened on this page: it shows the outline of the library and thumbnails of the covers that
     are on screen. Group tabs choose what is listed; a song opens in a bottom sheet, where a difficulty is
     picked before 编辑 or 试玩 loads it (DCTask, with 停止). ⚙ 管理 ticks songs for export, moving or
     deleting several at once. */
  let tab = 'all',
    managing = false,
    pickedChart = null;
  const ticked = new Set();
  const matches = (item) => {
    if (!query) return true;
    const q = query.toLowerCase();
    return (
      (item.song.title || '').toLowerCase().includes(q) || (item.song.artist || '').toLowerCase().includes(q)
    );
  };
  function listed() {
    const songs = libraryTree().flatMap((t) => t.songs);
    return songs.filter(
      (s) => (tab === 'all' || (tab === 'none' ? !s.groupId : s.groupId === tab)) && matches(s),
    );
  }
  const tierColor = (c) => C.LEVELS[c.tier]?.color || 'var(--accent)';
  function card(item) {
    const chosen = managing ? ticked.has(item.id) : item.id === picked;
    return `<button type="button" class="lib-card ${chosen ? 'selected' : ''}" data-lib-song="${esc(item.id)}" aria-pressed="${chosen}">${managing ? `<span class="lib-tick" aria-hidden="true">${chosen ? '✓' : ''}</span>` : ''}${DCCovers.slot(item, 'lib-cover')}<b>${esc(item.song.title || '未命名歌曲')}</b><small>${esc(item.song.artist || '未填写艺术家')}</small><span class="lib-levels">${item.charts
      .map((c) => `<i style="--tier:${tierColor(c)}">${esc(String(c.level))}</i>`)
      .join('')}</span></button>`;
  }
  function renderTabs() {
    const groups = libraryGroups(),
      none = session.songs.filter((s) => !s.groupId).length;
    if (tab !== 'all' && tab !== 'none' && !groups.some((g) => g.id === tab)) tab = 'all';
    const tabs = [
      ['all', '全部', session.songs.length],
      ...groups.map((g) => [g.id, g.name, session.songs.filter((s) => s.groupId === g.id).length]),
      ...(groups.length && none ? [['none', '未分组', none]] : []),
    ];
    $('libGroupTabs').innerHTML = tabs
      .map(
        ([id, name, n]) =>
          `<button type="button" role="tab" data-lib-tab="${esc(id)}" aria-selected="${id === tab}" class="${id === tab ? 'active' : ''}">${esc(name)} <small>${n}</small></button>`,
      )
      .join('');
    $$('[data-lib-tab]').forEach(
      (b) =>
        (b.onclick = () => {
          tab = b.dataset.libTab;
          renderLibraryPage();
        }),
    );
  }
  function renderLibraryPage() {
    if (!session) return;
    $('libPageCount').textContent = session.songs.length + ' 首';
    $('libSortName').textContent = LIBRARY_SORTS.find(([id]) => id === session.library.sort)?.[1] || '';
    renderTabs();
    const songs = listed();
    $('libPageList').innerHTML =
      songs.map(card).join('') ||
      `<p class="lib-empty">${query ? '没有找到匹配的歌曲' : tab === 'all' ? '歌曲库是空的：点“新建”添加歌曲' : '这个分组里还没有歌曲'}</p>`;
    DCCovers.watch($('libPageList'));
    $$('[data-lib-song]').forEach((b) => (b.onclick = () => pick(b.dataset.libSong)));
    renderManageBar();
    if (!managing && picked && session.songs.some((s) => s.id === picked)) renderSheet();
    else closeSheet();
  }
  /** One card changes; the rest of the list stays as it is. */
  function redrawCard(id) {
    const el = document.querySelector(`[data-lib-song="${String(id).replace(/["\\]/g, '\\$&')}"]`),
      item = session.songs.find((s) => s.id === id);
    if (!el || !item) return;
    el.outerHTML = card(item);
    const fresh = document.querySelector(`[data-lib-song="${String(id).replace(/["\\]/g, '\\$&')}"]`);
    fresh.onclick = () => pick(id);
    DCCovers.watch(fresh);
  }
  function pick(id) {
    if (managing) {
      if (ticked.has(id)) ticked.delete(id);
      else ticked.add(id);
      redrawCard(id);
      renderManageBar();
      return;
    }
    const before = picked;
    picked = id;
    pickedChart = null;
    if (before && before !== id) redrawCard(before);
    redrawCard(id);
    renderSheet();
    if (before !== id || preview.song !== id) startPreview(id);
  }
  /** No song chosen any more: the sheet closes and the music stops. */
  function unpick() {
    const was = picked;
    picked = null;
    pickedChart = null;
    stopPreview();
    closeSheet();
    if (was) redrawCard(was);
  }
  /* 6.15.0: the chosen song plays from the start, over and over, until another is chosen, the choice is
     cancelled, or 编辑 / 试玩 opens it. Read from its stored file without loading the song. */
  const preview = { audio: null, url: '', song: null, state: '' };
  const PREVIEW_TEXT = {
    loading: '♪ 音乐加载中…',
    playing: '♪ 音乐播放中（循环）',
    none: '这首歌还没有音乐',
    missing: '音乐文件不在本机缓存里',
    blocked: '浏览器没有允许自动播放，点这里播放',
  };
  function previewState(state) {
    preview.state = state;
    const el = $('libPreview');
    if (!el) return;
    el.textContent = PREVIEW_TEXT[state] || '';
    el.dataset.state = state;
    el.hidden = !state;
  }
  function stopPreview() {
    preview.song = null;
    if (preview.audio) {
      preview.audio.pause();
      preview.audio.removeAttribute('src');
    }
    if (preview.url) URL.revokeObjectURL(preview.url);
    preview.audio = null;
    preview.url = '';
    previewState('');
  }
  async function startPreview(id) {
    stopPreview();
    const item = session.songs.find((s) => s.id === id),
      ch = item && (item.charts.find((c) => c.id === item.activeChartId) || item.charts[0]);
    if (!ch?.audioName) return previewState('none');
    preview.song = id;
    previewState('loading');
    try {
      const file = DCLocalLibrary.resolve(item, ch, ch.audioName, session.songs, assets)[0],
        record = file && (DCMedia.isStub(file.value) ? await DCMedia.read(file.key) : file.value);
      if (preview.song !== id) return;
      if (!record?.data) return previewState('missing');
      preview.url = URL.createObjectURL(new Blob([record.data], { type: record.mime || 'audio/mpeg' }));
      const audio = new Audio(preview.url);
      audio.loop = true;
      audio.volume = Math.max(0, Math.min(1, (settings().volume ?? 80) / 100));
      preview.audio = audio;
      await audio.play();
      if (preview.song === id) previewState('playing');
    } catch (err) {
      if (preview.song === id) previewState(preview.audio ? 'blocked' : 'missing');
    }
  }
  function closeSheet() {
    $('libSheet').hidden = true;
    $('libSheet').innerHTML = '';
    document.documentElement.classList.remove('lib-sheet-open');
  }
  function renderSheet() {
    const item = session.songs.find((s) => s.id === picked);
    if (!item) return closeSheet();
    if (!item.charts.some((c) => c.id === pickedChart))
      pickedChart = item.charts.length === 1 ? item.charts[0].id : null;
    const group = libraryGroups().find((g) => g.id === item.groupId),
      ready = !!pickedChart;
    $('libSheet').hidden = false;
    document.documentElement.classList.add('lib-sheet-open');
    $('libSheet').innerHTML =
      `<div class="lib-sheet-head">${DCCovers.slot(item, 'lib-sheet-cover')}<div><h3>${esc(item.song.title || '未命名歌曲')}</h3><p>${esc(item.song.artist || '未填写艺术家')}${group ? ' · ' + esc(group.name) : ''}</p><button type="button" id="libPreview" class="lib-preview" data-state="${preview.state}" ${preview.state ? '' : 'hidden'}>${PREVIEW_TEXT[preview.state] || ''}</button></div><button type="button" class="lib-sheet-close" id="libSheetClose" aria-label="取消选择">×</button></div><p class="lib-sheet-label">选择难度</p><div class="lib-charts" role="radiogroup" aria-label="难度">${item.charts
        .map(
          (c) =>
            `<div class="lib-chart"><button type="button" role="radio" data-lib-chart="${esc(c.id)}" aria-checked="${c.id === pickedChart}" class="${c.id === pickedChart ? 'active' : ''}" style="--tier:${tierColor(c)}"><b>${esc(String(c.level))}</b><span>${esc(c.name)}<small>${c.mode === 'show' ? '秀谱 · ' : ''}${esc(C.LEVELS[c.tier]?.name || '')}</small></span></button>${item.charts.length > 1 ? `<button type="button" class="lib-chart-delete" data-lib-chart-delete="${esc(c.id)}" title="删除这个难度" aria-label="删除难度 ${esc(c.name)}">×</button>` : ''}</div>`,
        )
        .join(
          '',
        )}</div><div class="lib-sheet-actions"><button type="button" class="primary" id="libOpenEditor" ${ready ? '' : 'disabled'}><span aria-hidden="true">✏️</span>编辑</button><button type="button" id="libOpenPlay" ${ready && !isShowChart(item) ? '' : 'disabled'}><span aria-hidden="true">🎮</span>试玩</button></div><p class="field-hint" id="libSheetHint">${ready ? (isShowChart(item) ? '秀谱暂不支持试玩，可以编辑。' : '') : '先选一个难度，再编辑或试玩。'}</p><div class="lib-sheet-more"><button type="button" id="libAutoChart" ${ready && !isShowChart(item) ? '' : 'disabled'} title="按所选难度的音乐和节奏自动写一个新的经典难度（名称带 AUTO），原难度不变"><svg class="icon" aria-hidden="true"><use href="#i-magic"></use></svg> 自动写谱 <small>实验室</small></button><button type="button" id="libAddClassic">＋ 经典难度</button><button type="button" id="libAddShow">＋ 秀谱难度</button><button type="button" id="libMerge" ${session.songs.length > 1 ? '' : 'disabled'}>⇄ 合并同一首歌的难度…</button></div>`;
    DCCovers.watch($('libSheet'));
    $('libSheetClose').onclick = unpick;
    $('libPreview').onclick = () => {
      if (preview.state === 'blocked' && preview.audio)
        preview.audio.play().then(
          () => previewState('playing'),
          () => {},
        );
    };
    $$('[data-lib-chart]').forEach(
      (b) =>
        (b.onclick = () => {
          pickedChart = b.dataset.libChart;
          renderSheet();
        }),
    );
    $$('[data-lib-chart-delete]').forEach(
      (b) => (b.onclick = () => deleteLocalModal(item.id, b.dataset.libChartDelete)),
    );
    // A new difficulty is made in the editor (BPM, music and undo are there): the song opens first.
    const firstChart = () => pickedChart || item.charts[0].id;
    $('libAddClassic').onclick = () => openSong(item.id, firstChart(), 'edit', addClassicChart);
    $('libAddShow').onclick = () => openSong(item.id, firstChart(), 'edit', addShowChart);
    $('libMerge').onclick = () => {
      stopPreview();
      mergeSongsModal(item.id);
    };
    // 自动写谱 makes a new difficulty from the chosen one, in the editor (music and analysis are there).
    $('libAutoChart').onclick = () => openSong(item.id, pickedChart, 'edit', generatorModal);
    $('libOpenEditor').onclick = () => openSong(item.id, pickedChart, 'edit');
    $('libOpenPlay').onclick = () => openSong(item.id, pickedChart, 'play');
  }
  const isShowChart = (item) => item.charts.find((c) => c.id === pickedChart)?.mode === 'show';

  /* ⚙ 管理: several songs at once. */
  function setManaging(on) {
    if (on) stopPreview();
    managing = on;
    if (!on) ticked.clear();
    $('libManageBtn').setAttribute('aria-pressed', String(on));
    $('libManageBtn').classList.toggle('active', on);
    renderLibraryPage();
  }
  function renderManageBar() {
    $('libManageBar').hidden = !managing;
    document.documentElement.classList.toggle('lib-managing', managing);
    if (!managing) return;
    for (const id of [...ticked]) if (!session.songs.some((s) => s.id === id)) ticked.delete(id);
    $('libPickedCount').textContent = ticked.size ? `已选 ${ticked.size} 首` : '点歌曲来选择';
    for (const id of ['libExportPicked', 'libDeletePicked', 'libMoveTo']) $(id).disabled = !ticked.size;
    $('libMoveTo').innerHTML =
      '<option value="" selected disabled>选择分组…</option><option value="-">未分组</option>' +
      libraryGroups()
        .map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`)
        .join('');
  }
  const tickedSongs = () => session.songs.filter((s) => ticked.has(s.id));

  /** Opens a song at one difficulty in the editor or the playtest, through the task terminal. */
  async function openSong(id, chartId, mode, then) {
    const item = session.songs.find((s) => s.id === id),
      ch = item?.charts.find((c) => c.id === chartId);
    if (!item || !ch) return;
    stopPreview();
    const result = await DCTask.run(
      (mode === 'play' ? '试玩：' : '编辑：') + (item.song.title || '未命名歌曲') + ' · ' + ch.name,
      async (t) => {
        t.step('保存未写入的修改');
        if (saveTimer) flushSave(false);
        t.step('读取谱面 · ' + (ch.stub ? ch.noteCount || 0 : ch.notes.length) + ' 个音符');
        await openChart(id, chartId, t);
        t.check();
        t.progress(0.95, '准备' + (mode === 'play' ? '试玩' : '编辑界面'));
      },
    );
    if (!result.ok) return;
    if (mode === 'play') $('playLabBtn').click();
    else {
      // 制谱须知 first (asked once; not agreeing keeps the library page).
      if (window.DCChartConsent && !(await DCChartConsent.ensure())) return;
      show('editor');
      // On a phone the editor opens on its notes, not on its own song list.
      if (deviceKind() === 'phone') openWorkspace();
      then?.();
    }
  }

  /** The library page and the home page show again what changed (songs added, renamed, removed). */
  function refresh() {
    if (current === 'library') renderLibraryPage();
    if (current === 'home') renderHome();
  }

  function menu(button, box, on) {
    const open = on ?? box.hidden;
    for (const m of $$('.pop-menu')) m.hidden = true;
    for (const b of $$('[aria-haspopup="menu"]')) b.setAttribute('aria-expanded', 'false');
    box.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  }
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.menu-wrap')) for (const m of $$('.pop-menu')) m.hidden = true;
  });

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
    $('libraryPage').addEventListener('click', (event) => {
      if (!picked || managing || !event.target.isConnected) return; // a card or the sheet drawn again by this click
      if (
        event.target.closest(
          '.lib-card, #libSheet, .page-head, .lib-tab-row, .lib-manage-bar, .pop-menu, dialog',
        )
      )
        return;
      unpick();
    });
    // 6.15.0: the editor's top-left button goes back to the library with this song's difficulties shown.
    $('homeBtn').onclick = () => {
      picked = session.activeSongId;
      pickedChart = session.activeChartId;
      show('library');
      if (picked) startPreview(picked);
    };
    $('libraryPageBtn').onclick = () => show('library');
    // The logo no longer leaves the editor for 主页 by surprise: it does what the 歌曲库 button does.
    document.querySelector('.topbar .brand').onclick = (event) => {
      event.preventDefault();
      $('homeBtn').click();
    };
    // 6.14.0: the only place to check for updates; it asks first, then opens the terminal.
    $('homeUpdateBtn').onclick = () => {
      openModal(
        header('检查更新') +
          `<div class="modal-content"><p class="modal-copy">${window.DC_ANDROID ? '连接 GitHub（或加速节点）读取最新版本，显示每一步，可以随时停止。发现新版本时会再问你是否更新，不会自动安装。' : '重新读取网站的文件清单，看是否有更新的版本。有新版本时刷新页面即可使用。'}</p><div class="modal-actions"><button type="button" data-close>取消</button><button type="button" class="primary" id="homeUpdateGo">开始检查</button></div></div>`,
      );
      $('homeUpdateGo').onclick = () => {
        $('modal').close();
        DCUpdateTerminal.open();
      };
    };
    $('libSearch').oninput = () => {
      query = $('libSearch').value.trim();
      renderLibraryPage();
    };
    $('libSortBtn').onclick = () => {
      $('libSortMenu').innerHTML = LIBRARY_SORTS.map(
        ([id, label]) =>
          `<button type="button" role="menuitemradio" aria-checked="${id === session.library.sort}" data-lib-sort="${id}">${id === session.library.sort ? '✓ ' : ''}${esc(label)}</button>`,
      ).join('');
      $$('[data-lib-sort]').forEach(
        (b) =>
          (b.onclick = () => {
            session.library.sort = b.dataset.libSort;
            librarySignature = '';
            menu($('libSortBtn'), $('libSortMenu'), false);
            save();
            renderLibraryPage();
          }),
      );
      menu($('libSortBtn'), $('libSortMenu'));
    };
    $('libNewBtn').onclick = () => menu($('libNewBtn'), $('libNewMenu'));
    $$('[data-lib-new]').forEach(
      (b) =>
        (b.onclick = () => {
          menu($('libNewBtn'), $('libNewMenu'), false);
          if (b.dataset.libNew === 'blank') newSongModal();
          else pickFiles(tab !== 'all' && tab !== 'none' ? tab : '');
        }),
    );
    $('libManageBtn').onclick = () => setManaging(!managing);
    $('libManageDone').onclick = () => setManaging(false);
    $('libPickAll').onclick = () => {
      for (const s of listed()) ticked.add(s.id);
      renderLibraryPage();
    };
    $('libPickNone').onclick = () => {
      ticked.clear();
      renderLibraryPage();
    };
    $('libMoveTo').onchange = () => {
      const target = $('libMoveTo').value,
        moved = ticked.size;
      if (!moved) return;
      for (const s of tickedSongs()) s.groupId = target === '-' ? '' : target;
      librarySignature = '';
      save();
      toast(`已将 ${moved} 首歌曲移到${target === '-' ? '未分组' : '“' + groupName(target) + '”'}`);
      renderLibraryPage();
    };
    $('libExportPicked').onclick = () => exportModal(tickedSongs());
    $('libDeletePicked').onclick = () => deleteSongsModal(tickedSongs(), () => setManaging(false));
    $('libGroupsBtn').onclick = () => libraryManager(new Set(ticked));
    const tools = {
      keytest: () => {
        $('playLabBtn').click();
        requestAnimationFrame(() => document.querySelector('[data-play-page="keytest"]')?.click());
      },
      play: () => $('playLabBtn').click(),
      rec: () => $('recLabBtn').click(),
      skin: () => $('skinBtn').click(),
      storage: () => DCStorageReport.open(),
      convert: () => DCConvert.open(),
      tasklog: () => DCTask.historyModal(),
      guide: () => $('userGuideBtn').click(),
      dev: () => $('devGuideBtn').click(),
      plan: () => $('planBtn').click(),
      legal: () => $('legalBtn').click(),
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
    get tab() {
      return tab;
    },
    open: openSong,
  };
})();
window.DCPages = DCPages;
