/*
 * 6.18.24 我的 · 战队: the team card and its member list. The official list (Team/GetTeamMemberList) comes
 * whole, so it is sorted here, by up to three keys the user sets in the list's top bar (kept in this browser):
 * by default 身份 (队长 → 副队长 → 精英成员 → 普通成员), then 战力值 (LvRatio), then 总积分 (PointTotal), each
 * highest first. A member opens the player's public profile.
 */
(function (root) {
  'use strict';
  const A = root.DCAccountCore;
  /* MemberType: 1 队长, 2 副队长, 4 精英成员, 3 普通成员 (as the service numbers them) — ranked here. */
  const ROLE_RANK = { 1: 4, 2: 3, 4: 2, 3: 1 };
  const ROLE_NAME = { 1: '队长', 2: '副队长', 4: '精英成员', 3: '普通成员' };
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const when = (v) => {
    const t = Date.parse(String(v || '').replace(' ', 'T'));
    return Number.isNaN(t) ? 0 : t;
  };
  /* The keys: [id, label, value of a member]. */
  const KEYS = [
    ['role', '身份', (m) => ROLE_RANK[num(m.MemberType)] || 0],
    ['power', '战力值', (m) => num(m.LvRatio)],
    ['total', '总积分', (m) => num(m.PointTotal)],
    ['month', '本月积分', (m) => num(m.PointCurMonth)],
    ['joined', '加入时间', (m) => when(m.AddTime)],
    ['active', '最近活跃', (m) => when(m.LastAccess)],
  ];
  const DEFAULT = [
    ['role', 'desc'],
    ['power', 'desc'],
    ['total', 'desc'],
  ];
  const STORE = 'dc-team-sort';
  function loadOrder() {
    try {
      const v = JSON.parse(root.localStorage?.getItem(STORE) || 'null');
      if (
        Array.isArray(v) &&
        v.length === 3 &&
        v.every(([k, d]) => KEYS.some(([id]) => id === k) && ['asc', 'desc'].includes(d))
      )
        return v;
    } catch {}
    return DEFAULT.map((x) => [...x]);
  }
  function saveOrder(order) {
    try {
      root.localStorage?.setItem(STORE, JSON.stringify(order));
    } catch {}
  }
  /** The members sorted by `order` ([[key, 'asc' | 'desc'] × 3]); ties keep the service's order. */
  function sorted(members, order = DEFAULT) {
    const fns = order.map(([k, d]) => [
      KEYS.find(([id]) => id === k)?.[2] || (() => 0),
      d === 'asc' ? 1 : -1,
    ]);
    return (members || [])
      .map((m, i) => [m, i])
      .sort(([a, i], [b, j]) => {
        for (const [f, s] of fns) {
          const x = f(a),
            y = f(b);
          if (x !== y) return (x - y) * s;
        }
        return i - j;
      })
      .map(([m]) => m);
  }
  const shown = (v) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('zh-CN'));
  /** The team card: logo, name, level and rank, the figures, and the player's own place in the team. */
  function head(team, e) {
    const logo = A.mediaURL(team.Logo),
      me = team.UserInfo,
      cell = (label, value, cls = '') =>
        `<div class="${cls}"><small>${label}</small><b>${e(value)}</b></div>`,
      members = num(team.CurrentCount),
      limit = num(team.MaxMember);
    return `<section class="team-card"><div class="team-card-top">${logo ? `<img class="team-logo" src="${e(logo)}" alt="战队标志" referrerpolicy="no-referrer">` : '<span class="team-logo empty">队</span>'}<div class="team-card-name"><h4>${e(team.TeamName || '战队')}</h4><p><span class="team-badge">Lv.${e(shown(team.TeamLv))}</span><span>全国第 ${e(shown(team.TeamRank))} 名</span><span>ID ${e(team.TeamID)}</span></p>${team.AddTime ? `<small>创建于 ${e(String(team.AddTime).slice(0, 10))}</small>` : ''}</div></div>${team.Intro ? `<p class="team-intro">${e(team.Intro)}</p>` : ''}<div class="team-figures">${cell('战队积分', shown(team.TeamPoint))}${cell('战队金币', shown(team.TeamGold))}${cell('成员', shown(members) + (limit ? ' / ' + shown(limit) : ''))}</div>${limit ? `<div class="team-fill" role="img" aria-label="成员 ${members} / ${limit}"><i style="transform:scaleX(${Math.min(1, members / limit).toFixed(3)})"></i></div>` : ''}${me ? `<div class="team-me"><span class="team-role role-${num(me.MemberType)}">${e(me.MemberTypeText || ROLE_NAME[num(me.MemberType)] || '成员')}</span><span>我的本月积分 <b>${e(shown(me.PointCurMonth))}</b></span><span>累计 <b>${e(shown(me.PointTotal))}</b></span>${me.AddTime ? `<span>加入于 ${e(String(me.AddTime).slice(0, 10))}</span>` : ''}</div>` : ''}</section>`;
  }
  function sortBar(order, e) {
    const options = (k) =>
      KEYS.map(([id, label]) => `<option value="${id}"${id === k ? ' selected' : ''}>${label}</option>`).join(
        '',
      );
    return `<div class="team-sort" role="group" aria-label="成员排序">${order
      .map(
        ([k, d], i) =>
          `<label><span>${['第一', '第二', '第三'][i]}</span><select data-team-key="${i}" aria-label="${['第一', '第二', '第三'][i]}排序">${options(k)}</select><button type="button" data-team-dir="${i}" aria-label="${d === 'asc' ? '升序' : '降序'}" title="${d === 'asc' ? '升序（低 → 高）' : '降序（高 → 低）'}">${d === 'asc' ? '↑' : '↓'}</button></label>`,
      )
      .join('')}<button type="button" id="teamSortReset" class="text-button">恢复默认</button></div>`;
  }
  /** A date as 年月日 (the service writes "2024-10-20 18:00:00"). */
  function day(v) {
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(v || ''));
    return m ? `${m[1]}年${+m[2]}月${+m[3]}日` : '—';
  }
  /* 6.18.25 one member: avatar, name and role on the left; on the right five figures, each name above its
     value and both right-aligned: 最近活跃, 加入时间, 本月积分, 总积分, 战力值. */
  function row(m, e) {
    const face = A.mediaURL(m.HeadimgURL),
      type = num(m.MemberType),
      cell = (label, value, cls = '') =>
        `<span class="team-stat${cls}"><small>${label}</small><b>${e(value)}</b></span>`;
    return `<button type="button" class="team-member" data-team-member="${e(m.UserID || '')}">${face ? `<img src="${e(face)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<i class="team-member-face">♪</i>'}<span class="team-member-name"><b>${e(m.UserName || '未提供名称')}</b><small><span class="team-role role-${type}">${e(m.MemberTypeText || ROLE_NAME[type] || '成员')}</span>${m.IsVIP ? '<span class="team-vip">VIP</span>' : ''}</small></span><span class="team-member-stats">${cell('最近活跃', m.LastAccessText || '—')}${cell('加入时间', day(m.AddTime), ' team-stat-date')}${cell('本月积分', shown(m.PointCurMonth))}${cell('总积分', shown(m.PointTotal))}${cell('战力值', shown(m.LvRatio))}</span></button>`;
  }
  /**
   * Draws the team into h.body(): h = { team, request, esc, body, isCurrent, openPlayer, status }.
   * The members are read once per opening (one request, the whole team).
   */
  async function render(h) {
    const e = h.esc,
      team = h.team;
    if (!team || !(num(team.TeamID) > 0)) {
      h.body().innerHTML = '<p class="empty-state">还没有加入战队</p>';
      return;
    }
    let order = loadOrder(),
      members = null,
      filter = '';
    h.body().innerHTML = `${head(team, e)}<section class="team-members"><header class="team-members-head"><h4>战队成员 <small id="teamMemberCount"></small></h4><input id="teamFilter" type="search" placeholder="搜索成员名称" aria-label="搜索成员名称"></header><div id="teamSortBar"></div><div id="teamMemberRows" class="team-member-list"><p class="field-hint">正在读取成员…</p></div></section>`;
    const draw = () => {
      if (!h.isCurrent() || !members) return;
      const list = sorted(members, order).filter(
        (m) =>
          !filter ||
          String(m.UserName || '')
            .toLowerCase()
            .includes(filter),
      );
      document.getElementById('teamMemberCount').textContent = filter
        ? `${list.length} / ${members.length} 人`
        : `${members.length} 人`;
      document.getElementById('teamSortBar').innerHTML = sortBar(order, e);
      document.getElementById('teamMemberRows').innerHTML = list.length
        ? list.map((m) => row(m, e)).join('')
        : '<p class="field-hint">没有符合条件的成员</p>';
      const bar = document.getElementById('teamSortBar');
      bar.querySelectorAll('[data-team-key]').forEach(
        (s) =>
          (s.onchange = () => {
            const i = +s.dataset.teamKey,
              other = order.findIndex(([k], j) => j !== i && k === s.value);
            // (one key once: choosing a key used by another level swaps the two)
            if (other >= 0) order[other] = [order[i][0], order[other][1]];
            order[i] = [s.value, order[i][1]];
            saveOrder(order);
            draw();
          }),
      );
      bar.querySelectorAll('[data-team-dir]').forEach(
        (b) =>
          (b.onclick = () => {
            const i = +b.dataset.teamDir;
            order[i] = [order[i][0], order[i][1] === 'asc' ? 'desc' : 'asc'];
            saveOrder(order);
            draw();
          }),
      );
      document.getElementById('teamSortReset').onclick = () => {
        order = DEFAULT.map((x) => [...x]);
        saveOrder(order);
        draw();
      };
      document
        .getElementById('teamMemberRows')
        .querySelectorAll('[data-team-member]')
        .forEach(
          (b) =>
            (b.onclick = () => num(b.dataset.teamMember) > 0 && h.openPlayer?.(num(b.dataset.teamMember))),
        );
    };
    document.getElementById('teamFilter').oninput = (ev) => {
      filter = ev.target.value.trim().toLowerCase();
      draw();
    };
    try {
      const data = await h.request('/api/Team/GetTeamMemberList', {
        params: {
          teamId: team.TeamID,
          orderby: 0,
          ordertype: 0,
          page: 1,
          pagesize: 300,
          getPointCurMonth: true,
        },
      });
      if (!h.isCurrent()) return;
      members = A.list(data);
      draw();
    } catch (err) {
      if (!h.isCurrent()) return;
      document.getElementById('teamMemberRows').innerHTML =
        `<p class="field-hint">成员读取未完成：${e(err.message)}</p><button type="button" id="teamRetry">重试</button>`;
      document.getElementById('teamRetry').onclick = () => render(h);
    }
  }
  root.DCAccountTeam = { render, sorted, head, row, day, KEYS, DEFAULT, ROLE_RANK };
})(typeof globalThis !== 'undefined' ? globalThis : this);
