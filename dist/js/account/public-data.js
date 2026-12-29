/* 6.14.0 官方公开数据: the official rankings that the official service shows without a login — 歌曲排名
   (全国 / 专业模式), 积分排名, 全民星排名, 段位排名 and 战队排名. Read-only GETs to the fixed official
   address, never with a login or token, one after the other (as the account page does).
   6.15.0: shown as 排行榜 inside the account page, for an account or for 游客 (guest). 本店排名 (by the
   store the player last played at) needs a login: with an account it is asked through the account's own
   request (`opts.signed`); for a guest its button is grey (游客模式不支持). */
'use strict';
(function (root) {
  const BASE = 'https://dancedemo.shenghuayule.com/Dance',
    PATHS = new Set([
      '/api/User/GetMusicRankingNew',
      '/api/User/GetRankByMusicID',
      '/api/User/GetStrictRankByMusicID',
      '/api/User/ScoreRank',
      '/api/User/ScoreRankMonth',
      '/api/User/GetRankListPersonalMatch',
      '/api/User/GetRankListPersonalMatchDesc',
      '/api/GameLevel/GetRank',
      '/api/Team/GetTeamList',
      '/api/Team/GetTeamListByMonth',
    ]),
    CATEGORIES = [
      [1, '最新'],
      [2, '国语'],
      [3, '粤语'],
      [4, '韩语'],
      [5, '欧美'],
      [6, '其他'],
    ],
    LADDER = ['一星', '二星', '三星', '钻石', '星钻', '表神', '里神'],
    SLOTS = {
      11: '基础',
      12: '进阶',
      13: '专家',
      14: '大师',
      15: '传奇',
      101: '基础秀',
      102: '进阶秀',
      103: '专家秀',
      104: '大师秀',
      105: '传奇秀',
    },
    TABS = [
      ['song', '歌曲排名'],
      ['score', '积分排名'],
      ['star', '全民星排名'],
      ['ladder', '段位排名'],
      ['team', '战队排名'],
    ];
  const e = (v) =>
    String(v ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  let gate = Promise.resolve(),
    next = 0,
    controller = null;
  /** One read-only request without a login: fixed address, known paths, one every 400 ms. */
  async function get(path, params = {}, signal) {
    if (!PATHS.has(path)) throw Error('接口路径无效');
    const url = new URL(BASE + path);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    const previous = gate;
    let release;
    gate = new Promise((r) => (release = r));
    try {
      await previous;
      await new Promise((r) => setTimeout(r, Math.max(0, next - Date.now())));
      if (signal?.aborted) throw new DOMException('已取消', 'AbortError');
      next = Date.now() + 400;
      const timer = new AbortController(),
        stop = () => timer.abort();
      signal?.addEventListener('abort', stop, { once: true });
      const t = setTimeout(stop, 20000);
      try {
        const response = await fetch(url.href, {
          headers: { Accept: 'application/json' },
          mode: 'cors',
          credentials: 'omit',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
          signal: timer.signal,
        });
        const text = await response.text();
        if (!response.ok) throw Error('官方服务返回 ' + response.status);
        return text ? JSON.parse(text) : null;
      } finally {
        clearTimeout(t);
        signal?.removeEventListener('abort', stop);
      }
    } finally {
      release();
    }
  }
  const list = (data) => (Array.isArray(data) ? data : Array.isArray(data?.List) ? data.List : []);
  const media = (value) => {
    const core = root.DCAccountCore;
    if (!value) return '';
    return (core ? core.mediaURL(value) : null) || '';
  };
  const face = (url, cls = 'pub-face') => {
    const src = media(url);
    return src
      ? `<img class="${cls}" src="${e(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
      : `<span class="${cls} blank" aria-hidden="true"></span>`;
  };
  const num = (n) => (Number.isFinite(+n) ? (+n).toLocaleString('zh-CN') : e(n));

  /* ---- state ---- */
  const state = {
    tab: 'song',
    category: 1,
    strict: false,
    machine: false,
    keyword: '',
    page: 1,
    scoreMonth: false,
    starPrevious: false,
    starDesc: false,
    ladder: 0,
    ladderPrevious: false,
    teamMonth: false,
    teamPage: 1,
    song: null, // { id, name, cover, slot }
  };
  let box = null;

  function chips(name, items, value) {
    return `<div class="pub-chips" role="tablist">${items
      .map(
        ([v, label, off]) =>
          `<button type="button" role="tab" data-pub-${name}="${e(v)}" class="${String(v) === String(value) ? 'active' : ''}" aria-selected="${String(v) === String(value)}" ${off ? `disabled title="${e(off)}"` : ''}>${e(label)}</button>`,
      )
      .join('')}</div>`;
  }
  /* 6.15.0: the song ranking's scope — 全国 (public), 本店 (needs the account) or 专业模式 (public). */
  let signed = null,
    player = null;
  const scope = () => (state.strict ? 'strict' : state.machine && signed ? 'machine' : 'all');
  const SCOPE_NAME = { all: '全国', machine: '本店', strict: '专业模式' };
  /** A request of the song ranking: 本店 goes through the account, the rest stays without a login. */
  function songGet(path, params, signal) {
    if (scope() === 'machine') return signed(path, { ...params, machineRank: true }, signal);
    return get(path, params, signal);
  }
  function pager(page, count, size, name) {
    const pages = Math.max(1, Math.ceil((+count || 0) / size));
    return `<div class="pub-pager"><button type="button" data-pub-${name}-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>上一页</button><span>第 ${page} / ${pages} 页</span><button type="button" data-pub-${name}-page="${page + 1}" ${page >= pages ? 'disabled' : ''}>下一页</button></div>`;
  }
  function frame(body, note = '') {
    return `<div class="pub-tabs">${chips('tab', TABS, state.tab)}</div>${note ? `<p class="field-hint pub-note">${note}</p>` : ''}<div class="pub-body" id="pubBody">${body}</div>`;
  }
  function loading() {
    return '<p class="pub-empty pub-loading" role="status">正在读取官方数据…</p>';
  }

  /* ---- views ---- */
  async function songView(signal) {
    if (state.song) return songRank(signal);
    const params = {
      musicIndex: state.keyword ? 0 : state.category,
      page: state.page,
      pagesize: 15,
      machineRank: false,
      keyword: state.keyword,
      isStrict: state.strict,
    };
    const data = await songGet('/api/User/GetMusicRankingNew', params, signal),
      rows = list(data);
    return `${rows.length ? `<ul class="pub-songs">${rows.map(songRow).join('')}</ul>` : '<p class="pub-empty">没有找到歌曲。</p>'}${pager(state.page, data?.RecordCount, 15, 'song')}`;
  }
  function songRow(item) {
    const id = Number(item.MusicID),
      levels = (item.MusicDataItemList || [])
        .filter((d) => SLOTS[d.MusicLev] && Number(d.MusicLevel) >= 0)
        .sort((a, b) => a.MusicLev - b.MusicLev);
    return `<li class="pub-song"><span class="pub-cover" data-pub-cover="${id}" data-src="${e(media(item.Cover))}"></span><div class="pub-song-text"><b>${e(item.Name)}</b><small>编号 ${id}</small><div class="pub-levels">${levels
      .map(
        (d) =>
          `<button type="button" data-pub-song="${id}" data-pub-slot="${d.MusicLev}" data-pub-name="${e(item.Name)}" data-pub-src="${e(media(item.Cover))}" title="${e(SLOTS[d.MusicLev])}${e(d.MusicLevel)} · 第一名 ${e(d.UserName || '暂无')}">${e(SLOTS[d.MusicLev])} ${e(d.MusicLevel)}<small>${e(d.UserName || '暂无')}</small></button>`,
      )
      .join('')}</div></div></li>`;
  }
  async function songRank(signal) {
    const s = state.song,
      path = state.strict ? '/api/User/GetStrictRankByMusicID' : '/api/User/GetRankByMusicID',
      params = state.strict
        ? { musicId: s.id, lvNew: s.slot }
        : { musicId: s.id, lvNew: s.slot, machineRank: false },
      rows = list(await (state.strict ? get(path, params, signal) : songGet(path, params, signal)));
    return `<div class="pub-song-head"><button type="button" id="pubSongBack">← 歌曲列表</button><span class="pub-cover" data-pub-cover="${s.id}" data-src="${e(s.cover)}"></span><div><b>${e(s.name)}</b><small>${e(SLOTS[s.slot] || '')} · ${SCOPE_NAME[scope()]}排名 · 官方列出前 10 名</small></div></div>${
      rows.length
        ? `<ol class="pub-rank">${rows
            .map(
              (r, i) =>
                `<li><span class="pub-no">${e(r.LvIndex || i + 1)}</span>${face(r.LvURL)}<span class="pub-who"><b>${e(r.LvName)}</b><small>${idChip(idOf(r))}${idOf(r) ? ' · ' : ''}${e(r.LvCityName || '')}${r.Time ? ' · ' + e(r.Time) : ''}</small></span><span class="pub-score"><b>${num(r.Score)}</b><small>${e(r.PercentScore ?? '')}%${String(r.AllComFlag) === '1' ? ' · 全连' : ''}${+r.MissCount ? ' · Miss ' + e(r.MissCount) : ''}</small></span></li>`,
            )
            .join('')}</ol>`
        : '<p class="pub-empty">这个难度还没有排名。</p>'
    }`;
  }
  async function scoreView(signal) {
    const rows = list(
      await get(state.scoreMonth ? '/api/User/ScoreRankMonth' : '/api/User/ScoreRank', {}, signal),
    );
    return `${chips(
      'score',
      [
        ['all', '总排名'],
        ['month', '月排名'],
      ],
      state.scoreMonth ? 'month' : 'all',
    )}${table(rows, (r, i) => [r.Index || i + 1, r.URL, r.Name, '', num(r.Score), '积分'])}`;
  }
  async function starView(signal) {
    const head = chips(
      'star',
      [
        ['now', '本月'],
        ['previous', '上月'],
        ['desc', '说明'],
      ],
      state.starDesc ? 'desc' : state.starPrevious ? 'previous' : 'now',
    );
    if (state.starDesc) {
      const d = await get('/api/User/GetRankListPersonalMatchDesc', {}, signal);
      return `${head}<div class="pub-desc">${d?.Text ? `<p>${e(d.Text).replace(/\n/g, '<br>')}</p>` : ''}${
        list(d).length
          ? `<table class="pub-table"><thead><tr><th>名次</th><th>金币</th><th>积分</th></tr></thead><tbody>${list(
              d,
            )
              .map((r) => `<tr><td>${e(r.Rank)}</td><td>${e(r.Gold)}</td><td>${e(r.Point)}</td></tr>`)
              .join('')}</tbody></table>`
          : ''
      }</div>`;
    }
    const rows = list(
      await get('/api/User/GetRankListPersonalMatch', { isPrevious: state.starPrevious }, signal),
    );
    return (
      head +
      table(rows, (r, i) => [
        i + 1,
        r.HeadimgURL,
        r.UserName,
        '胜场 ' + num(r.WinTimes),
        num(r.StarCount),
        '星',
      ])
    );
  }
  async function ladderView(signal) {
    const head =
      chips(
        'ladder',
        LADDER.map((n, i) => [i, n]),
        state.ladder,
      ) +
      chips(
        'ladderwhen',
        [
          ['now', '本期'],
          ['previous', '上期'],
        ],
        state.ladderPrevious ? 'previous' : 'now',
      );
    const rows = list(
      await get(
        '/api/GameLevel/GetRank',
        { top: 100, lev: state.ladder, previous: state.ladderPrevious },
        signal,
      ),
    );
    return (
      head +
      (rows.length
        ? table(rows, (r, i) => [
            r.Rank || r.Index || i + 1,
            r.HeadimgURL || r.URL || r.LvURL,
            r.UserName || r.Name || r.LvName,
            r.CityName || '',
            num(r.Score ?? r.Point ?? r.StarCount ?? ''),
            '',
          ])
        : '<p class="pub-empty">官方这一期没有返回数据（段位赛不在进行时常见）。</p>')
    );
  }
  async function teamView(signal) {
    const data = await get(
        state.teamMonth ? '/api/Team/GetTeamListByMonth' : '/api/Team/GetTeamList',
        { page: state.teamPage, pagesize: 20 },
        signal,
      ),
      rows = list(data);
    return `${chips(
      'team',
      [
        ['all', '总排名'],
        ['month', '月排名'],
      ],
      state.teamMonth ? 'month' : 'all',
    )}${table(rows, (r, i) => [(state.teamPage - 1) * 20 + i + 1, r.Logo, r.TeamName, `Lv${e(r.TeamLv)} · ${e(r.CurrentCount)}/${e(r.MaxMember)} 人`, num(r.TeamPoint), '积分', 0])}${pager(state.teamPage, data?.RecordCount, 20, 'team')}`;
  }
  /* 6.18.25: the player's ID on each ranking row; with an account it opens the player's page. */
  const idOf = (r) => Number(r?.UserID ?? r?.UserId ?? r?.LvUserID ?? r?.LvUserId ?? 0) || 0;
  function idChip(id) {
    if (!(id > 0)) return '';
    return player
      ? `<button type="button" class="pub-id" data-pub-player="${id}" title="打开玩家主页">ID ${id}</button>`
      : `<span class="pub-id" title="登录后可打开玩家主页">ID ${id}</span>`;
  }
  function table(rows, cells) {
    if (!rows.length) return '<p class="pub-empty">官方没有返回数据。</p>';
    return `<ol class="pub-rank">${rows
      .map((r, i) => {
        const [no, pic, name, sub, value, unit, id = idOf(r)] = cells(r, i),
          chip = idChip(id);
        return `<li><span class="pub-no">${e(no)}</span>${face(pic)}<span class="pub-who"><b>${e(name)}</b>${sub || chip ? `<small>${chip}${chip && sub ? ' · ' : ''}${sub || ''}</small>` : ''}</span><span class="pub-score"><b>${value}</b>${unit ? `<small>${e(unit)}</small>` : ''}</span></li>`;
      })
      .join('')}</ol>`;
  }

  /* ---- drawing ---- */
  const VIEWS = { song: songView, score: scoreView, star: starView, ladder: ladderView, team: teamView };
  function note() {
    if (state.tab !== 'song') return '公开数据，不需要登录，也不会发送你的登录信息。';
    return signed
      ? '本店排名按你最近游玩的门店统计（使用当前账号读取）。专业模式与全国排名分开统计。'
      : '本店排名需要登录（按最近游玩的门店统计），游客模式不支持。专业模式与全国排名分开统计。';
  }
  function songTools() {
    if (state.tab !== 'song' || state.song) return '';
    return `<form class="pub-search" id="pubSearch"><input id="pubKeyword" type="search" placeholder="搜索歌名或编号" value="${e(state.keyword)}" maxlength="40"><button type="submit">搜索</button></form>${state.keyword ? '' : chips('cat', CATEGORIES, state.category)}${chips(
      'mode',
      [
        ['all', '全国排名'],
        ['machine', '本店排名', signed ? '' : '游客模式不支持（需要登录）'],
        ['strict', '专业模式'],
      ],
      scope(),
    )}`;
  }
  async function draw() {
    if (!box) return;
    controller?.abort();
    const c = (controller = new AbortController());
    box.innerHTML = frame(songTools() + loading(), note());
    bind();
    let html;
    try {
      html = await VIEWS[state.tab](c.signal);
    } catch (err) {
      if (c.signal.aborted) return;
      html = `<p class="pub-empty">读取失败：${e(err.name === 'AbortError' ? '超时' : err.message)}</p><button type="button" id="pubRetry">重试</button>`;
    }
    if (c !== controller || !box) return;
    box.innerHTML = frame(songTools() + html, note());
    bind();
    covers(c.signal);
  }
  /* Covers come from the cover cache (24 hours by default), so lists shown again are not downloaded again. */
  async function covers(signal) {
    // A picture that does not load becomes an empty circle, not a broken-image mark.
    for (const img of box.querySelectorAll('img.pub-face'))
      img.addEventListener(
        'error',
        () => {
          const blank = document.createElement('span');
          blank.className = 'pub-face blank';
          img.replaceWith(blank);
        },
        { once: true },
      );
    const O = root.DCOfficialCovers;
    for (const slot of box.querySelectorAll('[data-pub-cover]')) {
      if (signal.aborted) return;
      const id = +slot.dataset.pubCover,
        src = slot.dataset.src;
      if (!src) continue;
      const url = O ? await O.fromURL(id, src).catch(() => src) : src;
      if (signal.aborted || !slot.isConnected) return;
      if (url) slot.style.backgroundImage = `url("${url.replace(/["\\]/g, '')}")`;
    }
  }
  function bind() {
    const on = (sel, f) => box.querySelectorAll(sel).forEach((b) => (b.onclick = () => f(b)));
    on('[data-pub-tab]', (b) => {
      state.tab = b.dataset.pubTab;
      state.song = null;
      draw();
    });
    on('[data-pub-cat]', (b) => {
      state.category = +b.dataset.pubCat;
      state.page = 1;
      draw();
    });
    on('[data-pub-mode]', (b) => {
      state.strict = b.dataset.pubMode === 'strict';
      state.machine = b.dataset.pubMode === 'machine';
      state.page = 1;
      draw();
    });
    on('[data-pub-song-page]', (b) => {
      state.page = Math.max(1, +b.dataset.pubSongPage);
      draw();
    });
    on('[data-pub-song]', (b) => {
      state.song = {
        id: +b.dataset.pubSong,
        slot: +b.dataset.pubSlot,
        name: b.dataset.pubName,
        cover: b.dataset.pubSrc,
      };
      draw();
    });
    on('[data-pub-player]', (b) => player?.(+b.dataset.pubPlayer));
    on('#pubSongBack', () => {
      state.song = null;
      draw();
    });
    on('[data-pub-score]', (b) => {
      state.scoreMonth = b.dataset.pubScore === 'month';
      draw();
    });
    on('[data-pub-star]', (b) => {
      state.starDesc = b.dataset.pubStar === 'desc';
      state.starPrevious = b.dataset.pubStar === 'previous';
      draw();
    });
    on('[data-pub-ladder]', (b) => {
      state.ladder = +b.dataset.pubLadder;
      draw();
    });
    on('[data-pub-ladderwhen]', (b) => {
      state.ladderPrevious = b.dataset.pubLadderwhen === 'previous';
      draw();
    });
    on('[data-pub-team]', (b) => {
      state.teamMonth = b.dataset.pubTeam === 'month';
      state.teamPage = 1;
      draw();
    });
    on('[data-pub-team-page]', (b) => {
      state.teamPage = Math.max(1, +b.dataset.pubTeamPage);
      draw();
    });
    on('#pubRetry', () => draw());
    const form = box.querySelector('#pubSearch');
    if (form)
      form.onsubmit = (event) => {
        event.preventDefault();
        state.keyword = box.querySelector('#pubKeyword').value.trim().slice(0, 40);
        state.page = 1;
        draw();
      };
  }
  root.DCPublicData = {
    /**
     * Shows the rankings in `target` (6.15.0: the account page's 排行榜). opts.signed(path, params, signal)
     * reads with the current account (本店排名); without it the page is in 游客 mode.
     */
    render(target, opts = {}) {
      box = target;
      signed = typeof opts.signed === 'function' ? opts.signed : null;
      player = typeof opts.openPlayer === 'function' ? opts.openPlayer : null;
      if (!signed) state.machine = false;
      draw();
    },
    /** Leaving the page: requests still waiting are dropped. */
    leave() {
      controller?.abort();
      controller = null;
    },
    get,
    state,
    PATHS,
  };
})(window);
