/* The official favourites: official songs only, bound to the account and used to find songs quickly on the
   arcade machine. The list comes from GetMyFavoriteMusic; songs are added from the official song list
   (/Music/GetMusicList, category 1–6) with AddFavoriteMusic and removed with DelFavoriteMusic, as in the
   official app. */
'use strict';
(function (root) {
  /* The official categories. Cantonese is empty at the moment (the licences ran out); the tab stays, so the
     songs show up again by themselves if they come back. */
  const CATEGORIES = [
    [1, '最新'],
    [2, '国语'],
    [3, '粤语'],
    [4, '韩语'],
    [5, '欧美'],
    [6, '其他'],
  ];
  // One wording for every empty category: the cause may be licences, the network or a silent official fix.
  const EMPTY = '无数据返回';

  const songId = (x) => Number(x?.MusicID ?? x?.MusicId ?? x?.musicId);
  const songName = (x) => String(x?.Name ?? x?.MusicName ?? x?.ResourceName ?? '');
  function rows(value) {
    const list = Array.isArray(value) ? value : Array.isArray(value?.List) ? value.List : [];
    return list
      .map((x) => ({ id: songId(x), name: songName(x) }))
      .filter((x) => Number.isInteger(x.id) && x.id > 0);
  }
  function match(row, query) {
    const q = String(query || '')
      .trim()
      .toLowerCase();
    return !q || row.name.toLowerCase().includes(q) || String(row.id) === q.replace(/^#/, '');
  }
  const byName = (a, b) => a.name.localeCompare(b.name, 'zh-CN-u-co-pinyin');

  /* h = {box, request, esc, status, isCurrent, reload} */
  function create(h) {
    const e = h.esc;
    let favourites = [],
      ids = new Set(),
      view = 'list',
      category = 1,
      query = '';
    const lists = new Map(),
      $ = (id) => h.box.querySelector('#' + id);

    async function load() {
      favourites = rows(await h.request('/api/User/GetMyFavoriteMusic')).sort(byName);
      ids = new Set(favourites.map((x) => x.id));
    }
    async function toggle(id, name, button) {
      const on = ids.has(id);
      if (button) button.disabled = true;
      try {
        await h.request(on ? '/api/User/DelFavoriteMusic' : '/api/User/AddFavoriteMusic', {
          method: 'POST',
          params: { musicId: id },
        });
        if (on) {
          ids.delete(id);
          favourites = favourites.filter((x) => x.id !== id);
        } else {
          ids.add(id);
          favourites = [...favourites, { id, name }].sort(byName);
        }
        h.status?.(on ? `已取消收藏《${name}》` : `已收藏《${name}》`);
      } catch (err) {
        h.status?.((on ? '取消收藏失败：' : '收藏失败：') + err.message);
      } finally {
        if (button) button.disabled = false;
      }
      draw();
    }
    function drawList() {
      const found = favourites.filter((r) => match(r, query));
      h.box.innerHTML = `<div class="account-list-heading"><h4>收藏 <span>${favourites.length}</span></h4><div class="button-row"><button id="favoriteAdd" type="button" class="primary">＋ 添加</button><button id="listRefresh" type="button">刷新</button></div></div>${favourites.length > 8 ? `<input id="favoriteQuery" placeholder="搜索曲名 / ID" aria-label="搜索收藏" value="${e(query)}">` : ''}<ol id="favoriteList" class="favorite-list">${
        found
          .map(
            (r) =>
              `<li><b>${e(r.name)}</b><small>#${e(r.id)}</small><button type="button" class="favorite-remove" data-favorite-remove="${e(r.id)}" aria-label="取消收藏 ${e(r.name)}" title="取消收藏">×</button></li>`,
          )
          .join('') ||
        `<p class="empty-state">${favourites.length ? '没有匹配的歌曲' : '还没有收藏，点“＋ 添加”从官方歌曲列表里选'}</p>`
      }</ol><p class="field-hint">收藏只能放官谱，编号就是歌曲 ID。收藏和官方账号绑定，用来在机台上快速找到歌曲。</p>`;
      $('favoriteAdd').onclick = () => {
        view = 'pick';
        query = '';
        draw();
      };
      $('listRefresh').onclick = () => h.reload();
      if ($('favoriteQuery'))
        $('favoriteQuery').oninput = (event) => {
          query = event.target.value;
          const at = event.target.selectionStart;
          drawList();
          $('favoriteQuery').focus();
          $('favoriteQuery').setSelectionRange(at, at);
        };
      h.box.querySelectorAll('[data-favorite-remove]').forEach((button) => {
        button.onclick = () => {
          const id = Number(button.dataset.favoriteRemove),
            row = favourites.find((x) => x.id === id);
          toggle(id, row?.name || '#' + id, button);
        };
      });
    }
    async function drawPick() {
      h.box.innerHTML = `<div class="account-list-heading"><h4>添加收藏 <span>已收藏 ${ids.size}</span></h4><button id="favoriteDone" type="button">完成</button></div><div class="favorite-tabs" role="tablist" aria-label="官方歌曲分类">${CATEGORIES.map(
        ([id, label]) =>
          `<button type="button" role="tab" data-favorite-category="${id}" aria-selected="${id === category}">${label}</button>`,
      ).join(
        '',
      )}</div><input id="favoritePickQuery" placeholder="在本类中搜索曲名 / ID" aria-label="搜索官方歌曲" value="${e(query)}"><div id="favoritePickList" class="favorite-pick-list"><progress></progress></div><p class="field-hint">点歌曲右侧的星标收藏或取消，立即同步到官方账号。</p>`;
      $('favoriteDone').onclick = () => {
        view = 'list';
        query = '';
        draw();
      };
      h.box.querySelectorAll('[data-favorite-category]').forEach((button) => {
        button.onclick = () => {
          category = Number(button.dataset.favoriteCategory);
          drawPick();
        };
      });
      $('favoritePickQuery').oninput = (event) => {
        query = event.target.value;
        fill();
      };
      let list = lists.get(category);
      if (!list) {
        try {
          list = rows(
            await h.request('/Music/GetMusicList', {
              params: { getAdvanced: true, getNotDisplay: false, category },
            }),
          );
          lists.set(category, list);
        } catch (err) {
          if (h.isCurrent() && $('favoritePickList'))
            $('favoritePickList').innerHTML =
              `<p class="empty-state">官方歌曲列表暂未载入：${e(err.message)}</p>`;
          return;
        }
      }
      if (h.isCurrent() && view === 'pick') fill();
    }
    function fill() {
      const box = $('favoritePickList'),
        list = lists.get(category);
      if (!box || !list) return;
      const found = list.filter((r) => match(r, query));
      box.innerHTML = list.length
        ? found
            .map(
              (r) =>
                `<div class="favorite-pick"><b>${e(r.name)}</b><small>#${e(r.id)}</small><button type="button" class="favorite-star${ids.has(r.id) ? ' on' : ''}" data-favorite-toggle="${e(r.id)}" aria-pressed="${ids.has(r.id)}" aria-label="${ids.has(r.id) ? '取消收藏' : '收藏'} ${e(r.name)}">${ids.has(r.id) ? '★' : '☆'}</button></div>`,
            )
            .join('') || '<p class="empty-state">没有匹配的歌曲</p>'
        : `<p class="empty-state">${e(EMPTY)}</p>`;
      box.querySelectorAll('[data-favorite-toggle]').forEach((button) => {
        button.onclick = () => {
          const id = Number(button.dataset.favoriteToggle),
            row = list.find((x) => x.id === id);
          toggle(id, row?.name || '#' + id, button);
        };
      });
    }
    function draw() {
      if (!h.isCurrent()) return;
      if (view === 'pick') {
        if (h.box.querySelector('#favoritePickList')) {
          const heading = h.box.querySelector('.account-list-heading span');
          if (heading) heading.textContent = '已收藏 ' + ids.size;
          fill();
        } else drawPick();
      } else drawList();
    }
    return {
      async show(initial) {
        if (initial) {
          favourites = rows(initial).sort(byName);
          ids = new Set(favourites.map((x) => x.id));
        } else await load();
        draw();
      },
      state: () => ({ view, category, ids: [...ids] }),
    };
  }

  root.DCAccountFavorites = { create, rows, match, CATEGORIES, EMPTY };
})(typeof window === 'undefined' ? globalThis : window);
