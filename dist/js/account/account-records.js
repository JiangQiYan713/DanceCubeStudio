/* Turns score, order and team responses of the official service into cards. No requests here. */
'use strict';
(function (root) {
  const A = root.DCAccountCore;
  // musicIndex of /api/User/GetMyRankNew, in the order of the official app's song tabs.
  const SONG_GROUPS = ['最新', '国语', '粤语', '韩文', '欧美', '其他'];
  const count = (value) =>
      value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
        ? null
        : Number(value),
    shown = (value) => (value === null ? '—' : value.toLocaleString('zh-CN')),
    first = (item, ...keys) => {
      for (const key of keys) if (item[key] !== undefined && item[key] !== null) return item[key];
      return undefined;
    };
  /* One play or best score, whichever of the official field names it uses. */
  function score(item) {
    const percent = count(first(item, 'PlayerPercent'));
    return {
      title: String(first(item, 'MusicName', 'Name', 'GoodsName') || '未命名歌曲'),
      score: count(first(item, 'PlayerScore', 'Score')),
      percent: percent === null ? null : percent / 100,
      combo: count(first(item, 'ComboCount', 'MaxCombo', 'Combo')),
      judge: [
        ['Perfect', count(first(item, 'PlayerPerfect', 'PerfectCount'))],
        ['Great', count(first(item, 'PlayerGreat', 'GreatCount'))],
        ['Good', count(first(item, 'PlayerGood', 'GoodCount'))],
        ['Miss', count(first(item, 'PlayerMiss', 'MissCount'))],
      ].filter(([, value]) => value !== null),
      rank: count(first(item, 'MusicRanking', 'Rank')),
      time: String(first(item, 'RecordTime', 'PlayTime', 'AddTime') || ''),
      miss: count(first(item, 'PlayerMiss', 'MissCount')),
    };
  }
  /** 全连: no miss. */
  const fullCombo = (s) => s.miss === 0;
  /**
   * 满分, a special full combo: every note perfect, so the score is exactly 100 per note of the combo.
   * Not "100.00%": the percentage is rounded, and one great in a long chart still shows 100.00%.
   */
  const allPerfect = (s) => fullCombo(s) && s.combo > 0 && s.score === s.combo * 100;
  /** The old difficulty label of a classic chart: 0 初级, 1 中级, 2 高级; anything else has none. */
  const OLD_TAGS = [
    ['0', '初级', '#27cb36'],
    ['1', '中级', '#728cf9'],
    ['2', '高级', '#de3739'],
  ];
  const oldTag = (item) => OLD_TAGS.find(([v]) => v === String(item.MusicLevOld)) || null;
  const resultTag = (s) =>
    allPerfect(s) ? '<em class="all-perfect">满分</em>' : fullCombo(s) ? '<em>全连</em>' : '';
  /** The difficulty of a record: slot 11–15 classic, 101–105 show. */
  function tier(item) {
    const slot = Number(item.MusicLev),
      show = slot > 100,
      known = root.DCCore.LEVELS[(slot % 100) - 11] || root.DCCore.LEVELS[(slot % 100) - 1],
      level = Number(item.MusicLevel);
    return {
      name: known ? known.name + (show ? '秀' : '') : show ? '秀谱' : '经典',
      color: known?.color || '#8f93a3',
      level: item.MusicLevel != null && Number.isFinite(level) && level >= 0 ? String(level) : '',
      show,
    };
  }
  function sourceText(item) {
    if (Number(item.OwnerType) === 1) return '官谱';
    if (Number(item.OwnerType) === 2 || ['custom', 'same-name'].includes(item.__source)) return '自制谱';
    if (item.__source === 'conflict') return '同号商品与成绩曲名不同 · 来源未确认';
    return '';
  }
  /* A hexagon in the colour of the difficulty: the cover when there is one, else the level itself. */
  function badge(item, h, text, color) {
    // Official songs: the cover from the official ranking list, found by the song number (6.6.0).
    const cover =
      item.__cover ||
      (Number(item.OwnerType) === 1 || item.__source === 'conflict' ? '' : A.mediaInfo(item).cover);
    return `<span class="record-hex" style="--tier:${color}"><span>${cover ? `<img class="song-cover" src="${h.esc(cover)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<b>${h.esc(text)}</b>`}</span></span>`;
  }
  const chip = (t) =>
      `<b class="tier-chip" style="--tier:${t.color}">${t.name}${t.level && ' ' + t.level}</b>`,
    accuracy = (s) => (s.percent === null ? '—' : s.percent.toFixed(2) + '%'),
    noMiss = fullCombo,
    oldChip = (item) => {
      const tag = oldTag(item);
      return tag ? `<b class="tier-chip old" style="--tier:${tag[2]}">${tag[1]}</b>` : '';
    };
  // 6.18.14: “曲名 | 歌曲 ID”, the ID grey and not bold, as in the chat list
  const songId = (row) =>
    Number(row.MusicID) > 0 ? `<span class="row-id"> | ${Number(row.MusicID)}</span>` : '';
  /* h: { esc } */
  function playRow(row, index, h) {
    const e = h.esc,
      s = score(row),
      t = tier(row),
      total = s.judge.reduce((sum, [, v]) => sum + v, 0);
    return `<article class="play-row" data-card-index="${index}">${badge(row, h, t.level || '♫', t.color)}<div class="play-main"><h5 class="id-title"><span>${e(s.title)}</span>${songId(row)}</h5><p>${chip(t)}<small>${e([s.time.slice(5, 16), sourceText(row)].filter(Boolean).join(' · '))}</small></p>${total ? `<div class="judge-bar">${s.judge.map(([name, v]) => (v ? `<i class="${name.toLowerCase()}" style="flex:${v}"></i>` : '')).join('')}</div><dl class="score-judge">${s.judge.map(([name, v]) => `<div class="${name.toLowerCase()}"><dt>${name}</dt><dd>${shown(v)}</dd></div>`).join('')}</dl>` : ''}</div><div class="score-result"><b>${accuracy(s)}</b><span>${shown(s.score)} 分</span><span>${shown(s.combo)} 连击</span>${resultTag(s)}</div></article>`;
  }
  /* One best score: a song at one difficulty. The official list gives combo and miss, no judgements. */
  function bestRow(row, index, h) {
    const e = h.esc,
      s = score(row),
      t = tier(row),
      when = s.time ? '达成 ' + s.time.slice(0, 16) : '';
    return `<article class="play-row best-row" data-card-index="${index}">${badge(row, h, t.level || '♫', t.color)}<div class="play-main"><h5 class="id-title"><span>${e(s.title)}</span>${songId(row)}</h5><p>${chip(t)}${oldChip(row)}<small>${e([when, sourceText(row)].filter(Boolean).join(' · '))}</small></p>${s.combo !== null && s.miss !== null && s.combo + s.miss > 0 ? `<div class="judge-bar" title="最大连击与 Miss 的比例">${s.combo ? `<i class="perfect" style="flex:${s.combo}"></i>` : ''}${s.miss ? `<i class="miss" style="flex:${s.miss}"></i>` : ''}</div><dl class="score-judge"><div class="perfect"><dt>最大连击</dt><dd>${shown(s.combo)}</dd></div><div class="miss"><dt>Miss</dt><dd>${shown(s.miss)}</dd></div>${s.rank > 0 ? `<div><dt>全国</dt><dd>第 ${shown(s.rank)}</dd></div>` : ''}</dl>` : ''}</div><div class="score-result"><b>${accuracy(s)}</b><span>${shown(s.score)} 分</span>${resultTag(s)}</div></article>`;
  }
  /** Every record of GetMyRankNew answers as one row each, with its song; the same song and slot once. */
  function bestRecords(groups) {
    const seen = new Map();
    for (const rows of groups)
      for (const song of songs(rows))
        for (const record of song.records) {
          const key = song.MusicID + ':' + record.MusicLev,
            old = seen.get(key);
          const row = {
            ...record,
            MusicID: song.MusicID,
            Name: song.Name,
            MusicName: song.Name,
            OwnerType: song.OwnerType,
            MusicLevel: record.MusicLevel ?? record.MusicRank,
          };
          if (!old || String(row.RecordTime) > String(old.RecordTime)) seen.set(key, row);
        }
    return [...seen.values()];
  }
  /**
   * Figures the official service does not give, from the best scores. 6.16.1: the official 全连率
   * counts official charts only (OwnerType 1, classic and show): checked on a real account, 461 of
   * 1211 official charts = 38.0677 %, shown by the service as 38.06 (cut, not rounded), while all
   * 2119 records give 29.35 %. So `official` and `custom` are counted apart as well.
   */
  function bestStats(rows) {
    const part = (list) => {
      const s = list.map(score),
        full = s.filter(fullCombo).length,
        perfect = s.filter(allPerfect).length;
      return {
        charts: list.length,
        full,
        perfect,
        fullRate: list.length ? full / list.length : null,
        perfectRate: list.length ? perfect / list.length : null,
      };
    };
    const all = rows.map(score),
      full = all.filter(fullCombo).length,
      perfect = all.filter(allPerfect).length,
      percents = all.map((s) => s.percent).filter((p) => p !== null);
    return {
      charts: rows.length,
      songs: new Set(rows.map((r) => r.MusicID)).size,
      full,
      perfect,
      fullRate: rows.length ? full / rows.length : null,
      perfectRate: rows.length ? perfect / rows.length : null,
      average: percents.length ? percents.reduce((a, b) => a + b, 0) / percents.length : null,
      official: part(rows.filter((r) => Number(r.OwnerType) === 1)),
      custom: part(rows.filter((r) => Number(r.OwnerType) !== 1)),
    };
  }
  function recentSummary(rows) {
    if (!rows.length) return '';
    const all = rows.map(score),
      percents = all.map((s) => s.percent).filter((p) => p !== null),
      levels = rows.map((r) => Number(tier(r).level)).filter((n) => n > 0),
      metric = (label, value) => `<div><small>${label}</small><b>${value}</b></div>`;
    return `<div class="account-metrics">${metric('平均准确率', percents.length ? (percents.reduce((a, b) => a + b, 0) / percents.length).toFixed(2) + '%' : '—')}${metric('全连', all.filter(noMiss).length + ' 次')}${metric('满分', all.filter(allPerfect).length + ' 次')}${metric('最高等级', levels.length ? Math.max(...levels) : '—')}${metric('平均等级', levels.length ? (levels.reduce((a, b) => a + b, 0) / levels.length).toFixed(1) : '—')}</div>`;
  }
  /** The answer of GetMyRankNew as songs, each with its difficulties from hard to easy. */
  function songs(rows) {
    return rows
      .filter((row) => row && typeof row === 'object')
      .map((row) => ({
        ...row,
        Name: row.Name || row.MusicName || '未命名歌曲',
        records: (Array.isArray(row.ItemRankList) && row.ItemRankList.length ? row.ItemRankList : [row])
          .slice()
          .sort((a, b) => Number(b.MusicLev) - Number(a.MusicLev)),
      }));
  }
  function songCard(song, index, h) {
    const e = h.esc,
      top = tier(song.records[0]);
    return `<article class="best-card" data-card-index="${index}"><header>${badge(song, h, '♫', top.color)}<div><h5>${e(song.Name)}</h5><small>${e(['#' + song.MusicID, sourceText(song)].filter(Boolean).join(' · '))}</small></div></header><div class="best-rows">${song.records
      .map((record) => {
        const s = score(record);
        return `<div>${chip(tier(record))}<b>${accuracy(s)}</b><span>${shown(s.score)} 分</span><span>${shown(s.combo)} 连击${resultTag(s) ? ' ' + resultTag(s) : ''}</span><small>${s.rank > 0 ? '全国第 ' + shown(s.rank) : ''}</small></div>`;
      })
      .join('')}</div></article>`;
  }
  function orderCards(rows, h) {
    const e = h.esc;
    return `<div class="account-records">${rows
      .map((row) => {
        const item = { ...(row.x || {}), ...row },
          picture = A.mediaURL(item.PicPath),
          price = count(item.Price),
          unit = { 1: '元', 2: '金币', 3: '星券' }[Number(item.AccountItemType)] || '',
          facts = [
            String(item.OrderTime || '').slice(0, 16),
            item.OrderStatusText || (count(item.OrderStatus) === null ? '' : '状态 ' + item.OrderStatus),
            Number(item.Amount) > 1 ? '数量 ' + item.Amount : '',
            item.ReceiverName ? '赠予 ' + item.ReceiverName : '',
          ].filter(Boolean);
        return `<article class="order-card">${picture ? `<img src="${e(picture)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<i>♫</i>'}<div><h5>${e(item.GoodsName || '订单 ' + (item.OrderNo || item.MyOrderID || item.OrderID || ''))}</h5><p>${e(facts.join(' · '))}</p>${item.OrderNo ? `<small>${e(item.OrderNo)}</small>` : ''}</div><b>${price === null ? '' : shown(price) + unit}</b></article>`;
      })
      .join('')}</div>`;
  }
  function teamView(team, h) {
    const e = h.esc;
    if (!team || !(Number(team.TeamID) > 0)) return '<p class="empty-state">还没有加入战队</p>';
    const logo = A.mediaURL(team.Logo),
      me = team.UserInfo,
      metric = (label, value) => `<div><small>${label}</small><b>${e(value)}</b></div>`,
      members = count(team.CurrentCount),
      limit = count(team.MaxMember);
    return `<section class="team-head">${logo ? `<img src="${e(logo)}" alt="战队标志" referrerpolicy="no-referrer">` : ''}<div><h4>${e(team.TeamName || '战队')}</h4><p>ID ${e(team.TeamID)}${team.AddTime ? ' · 创建于 ' + e(String(team.AddTime).slice(0, 10)) : ''}</p></div></section>${team.Intro ? `<p class="account-note">${e(team.Intro)}</p>` : ''}<div class="account-metrics">${metric('战队等级', shown(count(team.TeamLv)))}${metric('全国排名', shown(count(team.TeamRank)))}${metric('战队积分', shown(count(team.TeamPoint)))}${metric('战队金币', shown(count(team.TeamGold)))}${metric('成员', shown(members) + (limit ? ' / ' + shown(limit) : ''))}</div>${me ? `<section class="account-group"><h4>我在战队</h4><div class="account-metrics">${metric('身份', me.MemberTypeText || '成员')}${metric('本月积分', shown(count(me.PointCurMonth)))}${metric('累计积分', shown(count(me.PointTotal)))}</div></section>` : ''}`;
  }
  /* 6.18.17 上次游玩: the plays of the last visit — the newest plays in a row on the same machine, at most 30
     minutes apart (GetLastPlay is newest first). Times are China time, as the service gives them. */
  const timeOf = (row) => {
    const t = String(row?.RecordTime || '');
    const ms = /^\/Date\((\d+)/.exec(t)?.[1];
    const d = ms ? new Date(+ms) : new Date(t.replace(' ', 'T') + (/[+Z]/.test(t.slice(10)) ? '' : '+08:00'));
    return Number.isNaN(d.getTime()) ? 0 : d.getTime();
  };
  function lastSession(rows, gap = 30 * 60000) {
    const list = (rows || []).filter((r) => r && timeOf(r));
    if (!list.length) return null;
    const machine = String(list[0].MachineID ?? ''),
      session = [list[0]];
    for (let i = 1; i < list.length; i++) {
      if (String(list[i].MachineID ?? '') !== machine || timeOf(session.at(-1)) - timeOf(list[i]) > gap)
        break;
      session.push(list[i]);
    }
    return { machine, rows: session, end: timeOf(session[0]), start: timeOf(session.at(-1)) };
  }
  /* The official page 玩家游戏参数详情 (ReplyTextItem/GetAllList for that machine): the player's figures and
     the machine's 点灯状态. Left out: 新增金币 (the machine passes the gold of that game; without it the figure
     is the service's own, of unclear meaning) and the advertisement rows (ItemType 0). */
  const SKIP_ITEMS = [0, 10],
    SAME_AS_PAGE = /昵称|称号|战队/;
  function lastPlayCard(session, items, h) {
    const e = h.esc;
    if (!session) return '';
    const clock = (ms) =>
      new Date(ms).toLocaleString('zh-CN', {
        timeZone: 'Asia/Shanghai',
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    const hm = (ms) =>
      new Date(ms).toLocaleTimeString('zh-CN', {
        timeZone: 'Asia/Shanghai',
        hour: '2-digit',
        minute: '2-digit',
      });
    const ago = Math.max(0, Date.now() - session.end),
      agoText =
        ago < 60000
          ? '刚刚'
          : ago < 3600000
            ? Math.round(ago / 60000) + ' 分钟前'
            : ago < 86400000
              ? Math.round(ago / 3600000) + ' 小时前'
              : Math.round(ago / 86400000) + ' 天前';
    const list = (Array.isArray(items) ? items : []).filter(
      (x) => x && x.IsEnabled !== false && !SKIP_ITEMS.includes(Number(x.ItemType)),
    );
    // (6.18.24: and what the account page shows anyway — 游戏昵称, 称号, 我的战队)
    const light = list.find((x) => Number(x.ItemType) === 8),
      figures = list.filter((x) => x !== light && !SAME_AS_PAGE.test(String(x.Title || '')));
    const scores = session.rows.map(score),
      percents = scores.map((x) => x.percent).filter((x) => x !== null);
    return `<section class="last-play" aria-label="上次游玩"><header><h4>上次游玩</h4><span class="last-play-when">${e(agoText)} · ${e(session.rows.length > 1 ? clock(session.start) + ' – ' + hm(session.end) : clock(session.end))}</span><small id="lastPlaySync" class="last-play-sync"></small></header><div class="last-play-stats"><div><small>这次游玩</small><b>${session.rows.length} 首</b></div><div><small>平均准确率</small><b>${percents.length ? (percents.reduce((a, b) => a + b, 0) / percents.length).toFixed(2) + '%' : '—'}</b></div><div><small>全连</small><b>${scores.filter(noMiss).length} 首</b></div></div>${light ? `<p class="last-play-light"><span>💡 ${e(light.Title || '点灯状态')}</span>${e(String(light.ContentText ?? light.Content ?? '')).replace(/\r?\n/g, '<br>')}</p>` : ''}${figures.length ? `<dl class="last-play-figures">${figures.map((x) => `<div><dt>${e(x.Title || '')}</dt><dd>${e(String(x.ContentText ?? x.Content ?? '—'))}</dd></div>`).join('')}</dl>` : ''}<p class="field-hint">机台扫码后看到的“玩家游戏参数详情”，按你最近一次游玩的机台读取；打开本页时每分钟自动同步一次。</p></section>`;
  }
  root.DCAccountRecords = {
    lastSession,
    lastPlayCard,
    SONG_GROUPS,
    OLD_TAGS,
    oldTag,
    fullCombo,
    allPerfect,
    bestRow,
    bestRecords,
    bestStats,
    score,
    tier,
    sourceText,
    playRow,
    recentSummary,
    songs,
    songCard,
    orderCards,
    teamView,
  };
})(typeof window === 'undefined' ? globalThis : window);
