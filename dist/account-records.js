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
  /* A record names its difficulty slot MusicLev; song lists call the same number MusicLevNew. */
  function withSlot(item) {
    const slot = Number(item.MusicLev);
    return item.MusicLevNew === undefined && slot > 10 ? { ...item, MusicLevNew: slot } : item;
  }
  function sourceText(item) {
    if (Number(item.OwnerType) === 1) return '官谱';
    if (Number(item.OwnerType) === 2 || item.__source === 'custom') return '自制谱';
    if (item.__source === 'conflict') return '同号商品与成绩曲名不同 · 来源未确认';
    if (item.__source === 'same-name') return '仅同号同名，来源未确认';
    return '来源未确认';
  }
  /* h: { esc, artwork(item), difficultyTags(item) } */
  function scoreCards(rows, h) {
    const e = h.esc;
    return `<div class="account-records score-records">${rows
      .map((row) => {
        const item = withSlot(row),
          s = score(item);
        return `<article class="score-card">${item.MusicID ? h.artwork(item) : ''}<div class="score-main"><h5>${e(s.title)}</h5><div class="music-levels">${h.difficultyTags(item)}</div><p class="source-status">${e([sourceText(item), s.time.slice(0, 16)].filter(Boolean).join(' · '))}</p>${s.judge.length ? `<dl class="score-judge">${s.judge.map(([label, value]) => `<div><dt>${label}</dt><dd>${shown(value)}</dd></div>`).join('')}</dl>` : ''}</div><div class="score-result"><b>${s.percent === null ? shown(s.score) : s.percent.toFixed(2) + '%'}</b>${s.percent === null ? '' : `<span>${shown(s.score)} 分</span>`}${s.combo === null ? '' : `<span>${shown(s.combo)} 连击</span>`}${s.rank === null || s.rank <= 0 ? '' : `<span>第 ${shown(s.rank)} 名</span>`}</div></article>`;
      })
      .join('')}</div>`;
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
  root.DCAccountRecords = { SONG_GROUPS, score, withSlot, sourceText, scoreCards, orderCards, teamView };
})(typeof window === 'undefined' ? globalThis : window);
