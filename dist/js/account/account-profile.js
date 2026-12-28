'use strict';
(function (root) {
  const A = root.DCAccountCore,
    $ = (id) => document.getElementById(id),
    groups = [
      {
        name: '音符速度',
        show: false,
        list: [
          {
            name: '长条样式',
            label: 26,
            type: 6,
            value: 0,
            option: [
              { label: 'SHOW长条', value: 0 },
              { label: '经典长条', value: 1 },
            ],
          },
          { name: '外圈音符', label: 'MusicSpeed', type: 4, value: 0 },
          { name: '内圈音符', label: 13, type: 4, value: 0 },
          { name: '滑条音符', label: 20, type: 4, value: 0 },
        ],
      },
      {
        name: '背景提示',
        show: false,
        list: [
          {
            name: '背景亮度',
            label: 'Brightness',
            type: 5,
            value: 0,
            option: [
              { label: '不显示mv', value: 0 },
              { label: '全黑', value: 6 },
              { label: '分区', value: 7 },
              { label: '1（最暗）', value: 1 },
              { label: '2', value: 2 },
              { label: '3', value: 3 },
              { label: '4', value: 4 },
              { label: '5（最亮）', value: 5 },
            ],
          },
          {
            name: '判定提示',
            label: 'JudgeTip',
            value: 0,
            type: 2,
            option: [
              { label: '关', value: false },
              { label: '开', value: true },
            ],
          },
          {
            name: '屏幕提示',
            label: 'TipsType',
            value: 0,
            type: 2,
            option: [
              { label: '连击数', value: 0 },
              { label: '完成度', value: 1 },
              { label: '距离历史记录', value: 3 },
              { label: '关闭', value: 2 },
            ],
          },
          {
            name: '对方完成度',
            label: 31,
            value: 1,
            type: 2,
            option: [
              { label: '关', value: 0 },
              { label: '开', value: 1 },
            ],
          },
        ],
      },
      {
        name: '玩法设置',
        show: false,
        list: [
          {
            name: '判定难度',
            label: 'StrictMode',
            value: 0,
            type: 2,
            option: [
              { label: '正常', value: 0 },
              { label: '专业', value: 1 },
              { label: '休闲', value: 2 },
            ],
          },
          {
            name: '生存模式',
            label: 4,
            value: 0,
            type: 2,
            option: [
              { label: '关', value: 0 },
              { label: '开', value: 1 },
            ],
          },
          {
            name: '镜像模式',
            label: 'MirrorModeVal',
            value: 0,
            type: 2,
            option: [
              { label: '关闭', value: 0 },
              { label: '左右', value: 1 },
              { label: '上下', value: 2 },
              { label: '旋转', value: 3 },
            ],
          },
          {
            name: '音符隐藏',
            label: 3,
            value: 0,
            type: 2,
            option: [
              { label: '关闭', value: 0 },
              { label: '前隐', value: 1 },
              { label: '后隐', value: 2 },
              { label: '全隐', value: 3 },
            ],
          },
        ],
      },
      {
        name: '音量设置',
        show: false,
        list: [
          { name: '耳机音量', label: 11, value: 5, type: 1, min: 0, max: 10 },
          { name: 'KEY音音量', label: 14, value: 10, type: 1, min: 0, max: 10 },
          {
            name: 'KEY音开关',
            label: 15,
            value: 1,
            type: 2,
            option: [
              { label: '关闭', value: 0 },
              { label: '全部开启', value: 1 },
              { label: '仅内屏', value: 2 },
            ],
          },
          {
            name: 'KEY音类型',
            label: 34,
            value: 1,
            type: 2,
            option: [
              { label: '类型一', value: 1 },
              { label: '类型二', value: 2 },
              { label: '类型三', value: 3 },
              { label: '类型四', value: 4 },
              { label: '类型五', value: 5 },
              { label: '类型六', value: 6 },
              { label: '类型七', value: 7 },
            ],
          },
        ],
      },
      {
        name: '特效设置',
        show: false,
        list: [
          {
            name: '滑条亮度',
            label: 16,
            value: 2,
            type: 2,
            option: [
              { label: '低', value: 0 },
              { label: '中', value: 1 },
              { label: '高', value: 2 },
            ],
          },
          {
            name: '特效亮度',
            label: 17,
            value: 2,
            type: 2,
            option: [
              { label: '低', value: 0 },
              { label: '中', value: 1 },
              { label: '高', value: 2 },
            ],
          },
        ],
      },
      {
        name: '其它设置',
        show: false,
        list: [
          { name: '全局偏移量', label: 18, value: 0, type: 1, min: -10, max: 10 },
          {
            name: '自动偏移量',
            label: 'OffsetAutoAdjust',
            value: 0,
            type: 2,
            option: [
              { label: '关', value: false },
              { label: '开', value: true },
            ],
          },
          { name: '歌曲偏移量', label: '', value: 0, type: 3 },
          {
            name: '防误触',
            label: 19,
            value: 0,
            type: 2,
            option: [
              { label: '关', value: 0 },
              { label: '开', value: 1 },
            ],
          },
          {
            name: '隐私设置',
            label: 'PrivacyLevel',
            value: 0,
            type: 2,
            option: [
              { label: '公开', value: 1 },
              { label: '战队内公开', value: 2 },
              { label: '保密', value: 3 },
            ],
          },
          {
            name: '顶部段位信息框',
            label: 54,
            value: 0,
            type: 2,
            option: [
              { label: '关', value: 0 },
              { label: '开', value: 1 },
            ],
          },
          {
            name: '自制谱自动使用',
            label: 61,
            value: 1,
            type: 2,
            option: [
              { label: '关', value: 0 },
              { label: '开', value: 1 },
            ],
          },
        ],
      },
      {
        name: '读谱辅助',
        show: false,
        list: [
          {
            name: '读谱引导',
            label: 24,
            value: 1,
            type: 2,
            option: [
              { label: '关', value: 0 },
              { label: '开', value: 1 },
            ],
          },
          {
            name: '内圈提示',
            label: 38,
            value: 1,
            type: 2,
            option: [
              { label: '关', value: 0 },
              { label: '开', value: 1 },
            ],
          },
        ],
      },
    ];
  const legacy = {
    StrictMode: 'strictMode',
    JudgeTip: 'judgeTip',
    MirrorModeVal: 'mirrorModeVal',
    ResultPush: 'resultPush',
    ResultPushPic1: 'resultPushPic1',
    ResultPushPic2: 'resultPushPic2',
    ResultPushPic3: 'resultPushPic3',
    OffsetAutoAdjust: 'offsetAutoAdjust',
    PrivacyLevel: 'privacyLevel',
    Brightness: 'Brightness',
    TipsType: 'TipsType',
  };
  const number = (value) =>
    value === null || value === undefined || !Number.isFinite(Number(value))
      ? '—'
      : Number(value).toLocaleString('zh-CN', { maximumFractionDigits: 4 });
  /** The home figures in groups (6.6.0). `stats` comes from the best scores, worked out here. */
  const masked = (info) =>
    info.Phone
      ? String(info.Phone).slice(0, 3) + '****' + String(info.Phone).slice(-4)
      : info.Mobile
        ? '已绑定（官方保留）'
        : '官方未返回号码';
  const EYE =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    EYE_OFF =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M3 3l18 18"/></svg>';
  function profileGroups(info, balance, ladder, stats) {
    const rate = (v) => (v === null || v === undefined ? '—' : (v * 100).toFixed(2) + '%'),
      mine = stats === undefined ? '统计中…' : stats === null ? '—' : null,
      // 6.17.0: official and custom charts apart; stats without them (older callers) count as one part.
      none = { charts: null, full: null, perfect: null, perfectRate: null };
    if (stats) stats = { ...stats, official: stats.official || stats, custom: stats.custom || none };
    return [
      {
        title: '战力与成就',
        // 6.18.11: three rows — 全连, 满分, then 战力值 with 平均完成度 (official / custom side by side)
        rows: [3, 3, 2],
        items: [
          {
            icon: '🎯',
            label: '全连率',
            value:
              info.ComboPercent === null || info.ComboPercent === undefined
                ? '—'
                : number(Number(info.ComboPercent) / 100) + '%',
            hint: '官方数据：只统计官谱（含秀谱），百分比截断到两位小数',
          },
          {
            icon: '🔗',
            label: '全连成绩 · 官谱',
            value: mine || number(stats?.official.full),
            of: mine ? '' : number(stats?.official.charts),
            own: true,
            hint: '官方的全连率只统计官谱（含秀谱）',
          },
          {
            icon: '🧩',
            label: '全连成绩 · 自制谱',
            value: mine || number(stats?.custom.full),
            of: mine ? '' : number(stats?.custom.charts),
            own: true,
          },
          { icon: '✨', label: '满分率 · 官谱', value: mine || rate(stats?.official.perfectRate), own: true },
          {
            icon: '💯',
            label: '满分成绩 · 官谱',
            value: mine || number(stats?.official.perfect),
            of: mine ? '' : number(stats?.official.charts),
            own: true,
          },
          {
            icon: '🧩',
            label: '满分成绩 · 自制谱',
            value: mine || number(stats?.custom.perfect),
            of: mine ? '' : number(stats?.custom.charts),
            own: true,
          },
          {
            icon: '⚔️',
            label: '战力值',
            value: number(info.LvRatio),
            action: 'power',
            hint: '点击查看战力变化',
          },
          {
            icon: '📊',
            label: '平均完成度',
            value: mine || (stats.average === null ? '—' : stats.average.toFixed(2) + '%'),
            own: true,
          },
        ],
      },
      {
        title: '积分',
        items: [
          {
            icon: '🌏',
            label: '全国总积分排名',
            value: info.RankNation === 0 ? '未上榜' : number(info.RankNation),
          },
          { icon: '💠', label: '个人总积分', value: number(info.MusicScore) },
        ],
      },
      {
        title: '金币与星券',
        items: [
          { icon: '🪙', label: '金币', value: number(balance.Gold) },
          { icon: '🎟️', label: '星券', value: number(balance.StarCoin) },
        ],
      },
      {
        title: '战绩与天梯',
        items: [
          { icon: '🏅', label: '我的战绩', value: number(info.WinTimes) },
          { icon: '🪜', label: '天梯分', value: number(ladder?.QuanMinLevels?.Current?.LevelPoint) },
        ],
      },
    ];
  }
  /** Flat list, as before 6.6.0; kept for the tests and for other callers. */
  function profileValues(info, balance, ladder) {
    return [
      {
        icon: '👥',
        label: '所属战队',
        value: Number(info.TeamID) > 0 ? info.TeamName || '战队 ' + info.TeamID : '未加入战队',
      },
      ...profileGroups(info, balance, ladder, null)
        .flatMap((g) => g.items)
        .filter((x) => !x.own),
    ];
  }
  function badgeIndex(value, ladder) {
    const n = Number(value);
    return Number.isInteger(n) && n >= 0 ? (ladder && n >= 4 ? n + 1 : n) : null;
  }
  function historyPoints(value) {
    return A.list(value)
      .slice(-1000)
      .filter((x) => x && Number.isFinite(Number(x.LvRatio)))
      .map((x, i) => ({
        value: Number(x.LvRatio),
        label: String(
          x.LogTime || x.Date || x.RecordDate || x.AddTime || x.CreateTime || '记录 ' + (i + 1),
        ).slice(0, 10),
      }));
  }
  /* Rows of the power table, newest first. The official list carries LvRatioOld (the value before the
     change); when it is missing the change is taken from the record before it in time. */
  function historyRows(value) {
    const stamp = (x) => String(x.LogTime || x.Date || x.RecordDate || x.AddTime || x.CreateTime || ''),
      rows = A.list(value)
        .filter((x) => x && Number.isFinite(Number(x.LvRatio)))
        .map((x, i) => ({ value: Number(x.LvRatio), old: x.LvRatioOld, time: stamp(x), order: i }))
        .sort((a, b) =>
          a.time && b.time && a.time !== b.time ? (a.time < b.time ? -1 : 1) : a.order - b.order,
        );
    rows.forEach((row, i) => {
      const old = row.old === null || row.old === undefined || row.old === '' ? NaN : Number(row.old);
      row.change = Number.isFinite(old) ? row.value - old : i ? row.value - rows[i - 1].value : null;
      row.computed = !Number.isFinite(old) && i > 0;
    });
    return rows.reverse();
  }
  function historyTable(rows) {
    if (!rows.length) return '';
    const e = (s) =>
        String(s).replace(
          /[&<>"']/g,
          (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
        ),
      change = (row) =>
        row.change === null
          ? '<td class="power-same">—</td>'
          : `<td class="${row.change > 0 ? 'power-up' : row.change < 0 ? 'power-down' : 'power-same'}">${row.change > 0 ? '+' : ''}${number(row.change)}${row.computed ? '<sup title="官方未返回变化前的值，按上一条记录计算">*</sup>' : ''}</td>`;
    return `<div class="power-table-wrap"><table class="power-table"><thead><tr><th>记录时间</th><th>战力值</th><th>变化</th></tr></thead><tbody>${rows
      .map((row) => `<tr><td>${e(row.time || '—')}</td><td>${number(row.value)}</td>${change(row)}</tr>`)
      .join(
        '',
      )}</tbody></table></div><p class="field-hint">按记录时间从新到旧排列。变化 = 官方返回的本次战力 − 变化前战力${rows.some((r) => r.computed) ? '；带 * 的行官方未返回变化前的值，按上一条记录计算' : ''}。</p>`;
  }
  function settingValue(info, key) {
    if (typeof key === 'number') {
      const row = (info.ParamValues || []).find((x) => Number(x.ParamType) === key);
      return row?.Value;
    }
    return info[key];
  }
  function settingDisplay(field, value) {
    return field.type === 4 && Number.isFinite(Number(value)) ? Number(value) / 1000 : value;
  }
  function settingPlan(info, key, value) {
    if (typeof value === 'number' && !Number.isFinite(value)) throw Error('设置值必须为有效数字');
    if ((key === 'MusicSpeed' || [13, 20].includes(key)) && !Number.isFinite(Number(value) * 1000))
      throw Error('该数字无法按接口单位表示');
    if (key === 'MusicSpeed')
      return {
        path: '/api/User/ChangeSpeed',
        method: 'PUT',
        params: { speed: Math.round(Number(value) * 1000) },
      };
    if (typeof key === 'number')
      return {
        path: '/api/User/ChangeSettingNew',
        method: 'POST',
        params: {
          paramType: key,
          value: [13, 20].includes(key) ? Math.round(Number(value) * 1000) : Number(value),
        },
        body: {},
      };
    const params = {};
    for (const [field, param] of Object.entries(legacy)) {
      if (info[field] === undefined || info[field] === null)
        throw Error('官方未返回完整设置快照，暂不能安全提交此项；请刷新或使用官方设置页面');
      params[param] = field === key ? value : info[field];
    }
    return { path: '/api/User/ChangeSetting', method: 'PUT', params, body: {} };
  }
  function avatar(info, e) {
    const face = A.mediaURL(info.HeadimgURL || info.HeadImgUrl),
      frame = A.mediaURL(info.HeadimgBoxPath),
      title = A.mediaURL(info.TitleUrl);
    return `<div class="profile-portrait ${title ? 'has-title' : ''}"><div class="portrait-face">${face ? `<img src="${e(face)}" alt="头像" referrerpolicy="no-referrer">` : '♙'}</div>${frame ? `<img class="portrait-frame" src="${e(frame)}" alt="佩戴的头像框" referrerpolicy="no-referrer">` : ''}${title ? `<img class="portrait-title" src="${e(title)}" alt="佩戴的称号" referrerpolicy="no-referrer">` : ''}</div>`;
  }
  function honours(info, ladder, e) {
    const value = info?.QuanMinLevels;
    return `<section class="account-group honour-group"><h4>${ladder ? '🏆 天梯赛荣誉栏' : '⭐ 全民星荣誉栏'}</h4><div class="honour-items">${[
      ['Last', '历史赛季'],
      ['Current', '当前赛季'],
      ['First', '历史最高'],
    ]
      .map(([key, label]) => {
        const item = value?.[key],
          index = badgeIndex(item?.LevelGrade, ladder);
        return `<div><small>${label}</small>${index !== null ? `<img src="${e(A.mediaURL(`https://dancewebdemo.shenghuayule.com/dance/static/userCenter_img/quanminxingBadge${index}.png`))}" alt="官方段位徽章 ${index}" referrerpolicy="no-referrer" loading="lazy">` : ''}<b>${e(item?.MatchName || '暂无官方记录')}</b>${item ? `<span>${number(item.LevelPoint)} 分</span>` : ''}</div>`;
      })
      .join('')}</div></section>`;
  }
  function drawHistory(points) {
    if (!points.length) return '<div class="empty-state">官方未返回战力历史记录</div>';
    const w = 680,
      h = 170,
      left = 55,
      right = 20,
      top = 15,
      bottom = 38,
      min = Math.min(...points.map((x) => x.value)),
      max = Math.max(...points.map((x) => x.value)),
      span = max - min || 1,
      x = (i) => left + (points.length === 1 ? 0.5 : i / (points.length - 1)) * (w - left - right),
      y = (v) => top + ((max - v) / span) * (h - top - bottom),
      poly = points.map((p, i) => x(i) + ',' + y(p.value)).join(' '),
      ticks = [...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1])];
    const e = (s) =>
      String(s).replace(
        /[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
      );
    return `<svg class="power-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="战力历史，横坐标为官方日期或记录序号"><path d="M${left},${top} V${h - bottom} H${w - right}" fill="none" stroke="currentColor" opacity=".35"/><polyline points="${poly}" fill="none" stroke="var(--accent)" stroke-width="2.5"/>${[min, max].map((v) => `<text x="${left - 8}" y="${y(v) + 4}" text-anchor="end">${number(v)}</text>`).join('')}${ticks.map((i) => `<text x="${x(i)}" y="${h - 12}" text-anchor="middle">${e(points[i].label)}</text>`).join('')}${points.length <= 200 ? points.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.value)}" r="3" fill="var(--accent)"><title>${e(p.label)} · ${number(p.value)}</title></circle>`).join('') : ''}</svg><p class="field-hint">${points.length} 条记录；未返回日期时使用记录序号，横向间隔不代表实际时间。</p>`;
  }
  /* h.part: 'overview' (figures and history), 'machine' (arcade settings) or 'info' (personal data). */
  async function render(h) {
    const { request, active, cache, isCurrent } = h,
      userId = active().user.id || 0,
      info =
        cache.profile ||
        (await request('/api/User/GetInfo', { params: { getNationRank: true, isSpeedNew: true, userId } }));
    if (!isCurrent()) return;
    cache.profile = info;
    h.updateUser(info);
    if (h.part === 'machine') machineSettings(h, info, userId);
    else if (h.part === 'info') personalInfo(h, info, userId);
    else await overview(h, info, userId);
  }
  async function overview(h, info, userId) {
    const { request, cache, body, status, esc: e, isCurrent } = h;
    let balance = cache.balance || {},
      ladder = cache.ladder || null,
      stats = cache.bestStats;
    const groups = () =>
      profileGroups(info, balance, ladder, stats)
        .map(
          (g) =>
            `<section class="metric-group"><h4>${e(g.title)}</h4>${(g.rows || [g.items.length])
              .map((n, r, all) => {
                const from = all.slice(0, r).reduce((a, b) => a + b, 0);
                return `<div class="account-metrics${g.rows ? ' metric-row' : ''}" ${g.rows ? `style="--cols:${n}"` : ''}>${metricCells(g.items.slice(from, from + n))}</div>`;
              })
              .join('')}</section>`,
        )
        .join('');
    const metricCells = (list) =>
      list
        .map((x) =>
          x.action
            ? `<button type="button" class="metric-button" data-metric="${x.action}" title="${e(x.hint)}"><small>${x.icon} ${e(x.label)}</small><b>${e(x.value)}</b><i>${e(x.hint)} ›</i></button>`
            : `<div ${x.own ? 'class="own-metric" title="客户端根据最佳成绩计算，官方不提供"' : ''}><small>${x.icon} ${e(x.label)}</small><b class="${x.of ? 'metric-of' : ''}">${e(x.value)}${x.of ? `<span title="总记录">/${e(x.of)}</span>` : ''}</b>${x.own ? '<i>客户端统计</i>' : ''}</div>`,
        )
        .join('');
    const team = Number(info.TeamID) > 0 ? info.TeamName || '战队 ' + info.TeamID : '未加入战队';
    body().innerHTML = `<div class="profile-overview"><p class="profile-team">👥 ${e(team)}</p><div id="officialMetrics" class="metric-groups">${groups()}</div><p class="field-hint">满分：每个音符都是 Perfect，得分恰好等于连击数 × 100。完成度显示的 100.00% 是四舍五入，不一定是满分。</p><div id="honourGroups" class="honour-groups">${honours(ladder, true, e)}${honours(info, false, e)}</div></div><button id="accountRefresh">刷新资料</button>`;
    const bind = () => {
      $('officialMetrics').querySelector('[data-metric="power"]').onclick = () => powerDialog(h, userId);
    };
    const redraw = () => {
      if (!isCurrent()) return;
      $('officialMetrics').innerHTML = groups();
      bind();
    };
    bind();
    $('accountRefresh').onclick = () => {
      for (const key of ['profile', 'balance', 'ladder', 'power', 'bestAll', 'bestStats']) delete cache[key];
      h.refresh();
    };
    try {
      balance = cache.balance || (await request('/api/User/GetAccountInfo', { params: { userId } }));
      cache.balance = balance;
    } catch (err) {
      if (isCurrent()) status('余额暂不可用：' + err.message);
    }
    redraw();
    if (!isCurrent()) return;
    try {
      ladder =
        cache.ladder ||
        (await request('/api/User/GetInfo', {
          params: { getNationRank: true, isSpeedNew: true, matchType: 4, userId },
        }));
      cache.ladder = ladder;
    } catch (err) {
      if (isCurrent()) status('天梯荣誉暂不可用：' + err.message);
    }
    if (!isCurrent()) return;
    redraw();
    $('honourGroups').innerHTML = honours(ladder, true, e) + honours(info, false, e);
    if (stats === undefined && h.bestAll)
      try {
        stats = cache.bestStats = root.DCAccountRecords.bestStats(await h.bestAll());
      } catch (err) {
        stats = null;
        if (isCurrent()) status('成绩统计暂不可用：' + err.message);
      }
    redraw();
  }
  /* 战力变化: only read when asked for, in a window of its own. */
  async function powerDialog(h, userId) {
    const { request, cache } = h;
    document.getElementById('powerDialog')?.remove();
    const layer = document.createElement('div');
    layer.id = 'powerDialog';
    layer.className = 'account-picker account-confirm power-dialog';
    layer.innerHTML = `<div class="account-picker-panel" role="dialog" aria-modal="true" aria-labelledby="powerTitle"><div class="account-list-heading"><h3 id="powerTitle">📈 战力变化</h3><button type="button" id="powerClose" aria-label="关闭">×</button></div><div id="powerHistory"><progress></progress><p class="field-hint">正在读取官方战力历史…</p></div><div class="modal-actions"><button type="button" id="powerReload">重新加载</button></div></div>`;
    document.body.append(layer);
    const close = () => layer.remove();
    layer.onclick = (event) => {
      if (event.target === layer) close();
    };
    $('powerClose').onclick = close;
    const load = async () => {
      $('powerHistory').innerHTML = '<progress></progress><p class="field-hint">正在读取官方战力历史…</p>';
      try {
        const data = cache.power || (await request('/api/User/GetLvRatioHistory', { params: { userId } }));
        cache.power = data;
        if (layer.isConnected)
          $('powerHistory').innerHTML = drawHistory(historyPoints(data)) + historyTable(historyRows(data));
      } catch (err) {
        if (layer.isConnected) $('powerHistory').textContent = '战力曲线暂未载入：' + err.message;
      }
    };
    $('powerReload').onclick = () => {
      delete cache.power;
      load();
    };
    $('powerClose').focus();
    await load();
  }
  function personalInfo(h, info, userId) {
    const { request, cache, body, status, esc: e, isCurrent } = h;
    const face = A.mediaURL(info.HeadimgURL || info.HeadImgUrl);
    body().innerHTML = `${root.DCAccountAvatar ? root.DCAccountAvatar.section(face, e) : ''}<section class="account-group"><form id="personalInfoForm" class="personal-fields"><label class="field">昵称<input id="profileName" maxlength="40" value="${e(info.UserName || '')}" required></label><label class="field">地区（自定义文字）<input id="profileCity" maxlength="80" value="${e(info.CityName || '')}" placeholder="例如 广东 广州"></label><label class="field">性别<select id="profileSex"><option value="0">未设置</option><option value="1">男</option><option value="2">女</option></select></label><label class="field">绑定手机<span class="phone-field"><input id="profilePhone" readonly value="${e(masked(info))}" aria-label="绑定手机状态">${info.Phone ? `<button type="button" id="profilePhoneEye" class="phone-eye" aria-pressed="false" aria-label="显示完整号码（3 秒后隐藏）" title="显示完整号码（3 秒后隐藏）">${EYE_OFF}</button>` : ''}</span></label><div class="personal-links"><button type="submit" class="primary">保存个人信息</button></div></form><p class="field-hint">仅点击保存才提交昵称、性别与地区；地区按文字发送，是否接受由官方校验。头像框与称号自动同步佩戴状态，动图按原文件播放。</p></section>`;
    // 6.18.11: the eye shows the whole number for 3 seconds, then hides it again
    const eye = $('profilePhoneEye');
    let hideTimer = 0;
    if (eye)
      eye.onclick = () => {
        clearTimeout(hideTimer);
        const show = (on) => {
          if (!eye.isConnected) return;
          $('profilePhone').value = on ? String(info.Phone) : masked(info);
          eye.innerHTML = on ? EYE : EYE_OFF;
          eye.setAttribute('aria-pressed', String(on));
        };
        show(true);
        hideTimer = setTimeout(() => show(false), 3000);
      };
    $('profileSex').value = String(info.Sex ?? 0);
    root.DCAccountAvatar?.bind({ ...h, refresh: h.refresh }, info, userId);
    $('personalInfoForm').onsubmit = async (event) => {
      event.preventDefault();
      const button = event.submitter || $('personalInfoForm').querySelector('button[type=submit]');
      button.disabled = true;
      try {
        const current = await request('/api/User/GetInfo', {
          params: { userId, getNationRank: false, isSpeedNew: true },
        });
        if (!isCurrent()) return;
        await request('/api/User/ChangeInfo', {
          method: 'PUT',
          params: { userId },
          body: {
            UserName: $('profileName').value.trim(),
            Sex: Number($('profileSex').value),
            CityName: $('profileCity').value.trim(),
            HeadimgURL: '',
          },
        });
        delete cache.profile;
        status('个人信息已提交，正在重新读取');
        h.refresh();
      } catch (err) {
        status(err.message);
      } finally {
        if (button.isConnected) button.disabled = false;
      }
    };
  }
  function machineSettings(h, info, userId) {
    const { request, cache, body, status, esc: e, isCurrent } = h;
    body().innerHTML = `<section class="account-group settings-parent"><p class="field-hint">这些设置保存在舞立方账号里，下次在机台登录时生效，与本站的网页设置互不影响。每项点“保存”后才提交。</p><div id="machineGroups"></div><a class="button-link" href="https://dancewebdemo.shenghuayule.com/dance/#/pages/userCenter/setting" target="_blank" rel="noopener noreferrer">其它参数 / 歌曲偏移在官方设置 ↗</a></section>`;
    function settingsDraw() {
      if (!isCurrent() || !$('machineGroups')) return;
      $('machineGroups').innerHTML = groups
        .map(
          (group, gi) =>
            `<details class="machine-setting-group" ${gi === 0 ? 'open' : ''}><summary>${e(group.name)}</summary><div class="compact-settings">${group.list
              .map((field, fi) => {
                const value = settingValue(info, field.label),
                  speed = field.type === 4,
                  available = value !== undefined && value !== null,
                  display = settingDisplay(field, value),
                  id = 'machine-' + gi + '-' + fi;
                return `<form data-setting-group="${gi}" data-setting-index="${fi}"><label class="field">${e(field.name)}${!field.label ? '<span class="field-hint">官方独立设定</span>' : field.option ? `<select id="${id}" ${!available ? 'disabled' : ''}>${!available ? '<option>官方未返回</option>' : ''}${field.option.map((option) => `<option value="${String(option.value)}" ${String(option.value) === String(value) ? 'selected' : ''}>${e(option.label)}</option>`).join('')}</select>` : `<input id="${id}" type="number" step="any" value="${available ? e(display) : ''}" placeholder="官方未返回" ${!available ? 'disabled' : ''} required>`}</label><button type="submit" ${!available || !field.label ? 'disabled' : ''}>保存</button></form>`;
              })
              .join('')}</div></details>`,
        )
        .join('');
      $('machineGroups')
        .querySelectorAll('form')
        .forEach(
          (form) =>
            (form.onsubmit = async (event) => {
              event.preventDefault();
              const field = groups[+form.dataset.settingGroup].list[+form.dataset.settingIndex],
                input = form.querySelector('input,select'),
                button = form.querySelector('button');
              button.disabled = true;
              try {
                let value = field.option
                  ? field.option.find((o) => String(o.value) === input.value)?.value
                  : Number(input.value);
                if (value === undefined || (typeof value === 'number' && !Number.isFinite(value)))
                  throw Error('设置值无效');
                const current = await request('/api/User/GetInfo', {
                  params: { userId, getNationRank: false, isSpeedNew: true },
                });
                if (!isCurrent()) return;
                const plan = settingPlan(current, field.label, value);
                await request(plan.path, plan);
                info = await request('/api/User/GetInfo', {
                  params: { userId, getNationRank: true, isSpeedNew: true },
                });
                cache.profile = info;
                if (!isCurrent()) return;
                status(field.name + '已提交并重新读取');
                settingsDraw();
              } catch (err) {
                status(err.message);
              } finally {
                if (button.isConnected) button.disabled = false;
              }
            }),
        );
    }
    settingsDraw();
  }
  root.DCAccountProfile = {
    render,
    avatar,
    profileValues,
    profileGroups,
    badgeIndex,
    historyPoints,
    historyRows,
    settingValue,
    settingDisplay,
    settingPlan,
    groups,
  };
})(typeof window === 'undefined' ? globalThis : window);
