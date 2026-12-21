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
    };
  }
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
    const cover = Number(item.OwnerType) === 1 || item.__source === 'conflict' ? '' : A.mediaInfo(item).cover;
    return `<span class="record-hex" style="--tier:${color}"><span>${cover ? `<img class="song-cover" src="${h.esc(cover)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<b>${h.esc(text)}</b>`}</span></span>`;
  }
  const chip = (t) =>
      `<b class="tier-chip" style="--tier:${t.color}">${t.name}${t.level && ' ' + t.level}</b>`,
    accuracy = (s) => (s.percent === null ? '—' : s.percent.toFixed(2) + '%'),
    noMiss = (s) => s.judge.some(([name, value]) => name === 'Miss' && value === 0);
  /* h: { esc } */
  function playRow(row, index, h) {
    const e = h.esc,
      s = score(row),
      t = tier(row),
      total = s.judge.reduce((sum, [, v]) => sum + v, 0);
    return `<article class="play-row" data-card-index="${index}">${badge(row, h, t.level || '♫', t.color)}<div class="play-main"><h5>${e(s.title)}</h5><p>${chip(t)}<small>${e([s.time.slice(5, 16), sourceText(row)].filter(Boolean).join(' · '))}</small></p>${total ? `<div class="judge-bar">${s.judge.map(([name, v]) => (v ? `<i class="${name.toLowerCase()}" style="flex:${v}"></i>` : '')).join('')}</div><dl class="score-judge">${s.judge.map(([name, v]) => `<div class="${name.toLowerCase()}"><dt>${name}</dt><dd>${shown(v)}</dd></div>`).join('')}</dl>` : ''}</div><div class="score-result"><b>${accuracy(s)}</b><span>${shown(s.score)} 分</span><span>${shown(s.combo)} 连击</span>${noMiss(s) ? '<em>全连</em>' : ''}</div></article>`;
  }
  function recentSummary(rows) {
    if (!rows.length) return '';
    const all = rows.map(score),
      percents = all.map((s) => s.percent).filter((p) => p !== null),
      levels = rows.map((r) => Number(tier(r).level)).filter((n) => n > 0),
      metric = (label, value) => `<div><small>${label}</small><b>${value}</b></div>`;
    return `<div class="account-metrics">${metric('平均准确率', percents.length ? (percents.reduce((a, b) => a + b, 0) / percents.length).toFixed(2) + '%' : '—')}${metric('全连', all.filter(noMiss).length + ' 次')}${metric('最高等级', levels.length ? Math.max(...levels) : '—')}${metric('平均等级', levels.length ? (levels.reduce((a, b) => a + b, 0) / levels.length).toFixed(1) : '—')}</div>`;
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
        return `<div>${chip(tier(record))}<b>${accuracy(s)}</b><span>${shown(s.score)} 分</span><span>${shown(s.combo)} 连击${noMiss(s) ? ' <em>全连</em>' : ''}</span><small>${s.rank > 0 ? '全国第 ' + shown(s.rank) : ''}</small></div>`;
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
  root.DCAccountRecords = {
    SONG_GROUPS,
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
