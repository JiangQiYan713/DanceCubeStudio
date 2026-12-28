/*
 * 消息与社区 (官方账号): 系统通知, 私信 and 话题圈, laid out as in the official app.
 * 6.18.7 read only; 6.18.8 with the answers of the real service:
 * - GetChatList rows are { UserID, UserName, HeadimgURL, UnReadCount }; GetMessageListByOtherID answers
 *   { OtherUserInfo, MessageList } (opening a conversation marks it read on the official side).
 * - GetUnreadCount?onlyTotal=false answers [私信, 系统通知, …].
 * - 话题圈 topics and replies are the same rows (TopicID, UserID, UserName, HeadimgURL, Content as HTML with
 *   official emoji, PhotoList, LikeCount, IsLiked, ReplyCount, ParentID, IsAuthor). ordertype: 1 推荐,
 *   2 最新发布, 3 最多点赞, 4 最新回复. Like: POST LikeTopic?topicId (no unlike in the official app);
 *   reply: POST AddTopic { Content, ParentID, RefID, UserFileIDs }; delete own: POST DeleteTopic?topicId.
 * Content is shown through DCAccountFeedback (the song comments' safe renderer: the allowed formats and
 * official emoji only; the markup is parsed in a document of its own, nothing in it runs or loads).
 */
'use strict';
(function (root) {
  const A = root.DCAccountCore;
  const F = () => root.DCAccountFeedback;
  const BOARDS = [
    [1, '公告'],
    [2, '日常'],
    [3, '攻略'],
    [4, '成绩'],
    [5, '招新'],
  ];
  const ORDERS = [
    [2, '最新发布'],
    [1, '推荐'],
    [3, '最多点赞'],
    [4, '最新回复'],
  ];
  // 系统通知: words shown in the theme's accent colour
  const KEYWORDS = ['活动', '赠送', '赞', '回复', '评论', '奖励', '金币', '战队', '自制谱收入', '天梯赛'];
  // 系统通知 categories, by priority (the first that matches); everything else is 未分类
  // 6.18.12 (the user's rules): checked in this order, the first that matches; the text is trimmed, so
  // “starts with” means the notice itself
  const has = (t, ...words) => words.every((w) => t.includes(w));
  const KINDS = [
    // 6.18.13: 宝箱 first, before 恭喜您获得 (the user's rule)
    ['chest', '宝箱', (t) => t.includes('宝箱')],
    // 6.18.15: 恭喜您获得 without 宝箱 (宝箱 came first), or a gift from the system / 舞立方基地
    [
      'systemGift',
      '系统赠送',
      (t) => t.includes('恭喜您获得') || t.includes('系统已给您赠送') || t.includes('舞立方基地给您赠送'),
    ],
    // 6.18.15: 天梯赛 before 段位奖励, so that its season end (“…段位，奖励已发放”) stays under 天梯赛; 段位奖励
    // before 活动奖励, so that “第N期段位活动已结束…奖励已发放” is a 段位奖励
    ['ladder', '天梯赛', (t) => t.includes('天梯赛')],
    ['rankReward', '段位奖励', (t) => has(t, '段位', '奖励')],
    // 6.18.13: 活动 + 奖励, or 满足 … 条件 + 奖励 (打歌有礼), or 恭喜你 / 您获得
    [
      'award',
      '活动奖励',
      (t) =>
        (t.includes('奖励') && (t.includes('活动') || has(t, '满足', '条件'))) ||
        t.includes('恭喜你获得') ||
        t.includes('恭喜您获得'),
    ],
    ['coinDouble', '金币翻倍', (t) => t.includes('金币翻倍')],
    ['coinGain', '金币获得', (t) => has(t, '距您上次使用', '金币')],
    // from a player, not from the system or 舞立方基地
    ['gift', '用户赠送', (t) => t.includes('赠送') && !/^(系统|舞立方基地)/.test(t)],
    ['customIncome', '自制谱收益', (t) => has(t, '自制谱', '金币')],
    ['customReview', '自制谱审核', (t) => t.includes('审核') && (t.includes('自制谱') || t.includes('曲目'))],
    ['topicReport', '话题举报', (t) => has(t, '举报', '话题圈')],
    ['topicComment', '话题评论', (t) => t.includes('评论') && !t.includes('谱面')],
    // 6.18.15: replies about a comment on a chart (作者已回复你对谱面…的评论), before the comments themselves
    ['chartReply', '自制谱评论回复', (t) => has(t, '回复', '谱面', '评论')],
    // comments with 谱面 are on custom charts (有人评论你的谱面 / 作者已回复你对谱面…的评论)
    ['chartComment', '自制谱评论', (t) => has(t, '评论', '谱面')],
    ['star', '全民星', (t) => t.includes('全民星')],
    ['team', '战队', (t) => t.includes('战队')],
    // likes, by where the notice leads (its link)
    ['topicLike', '话题赞', (t, to) => t.includes('赞') && ['topic', 'reply'].includes(to?.kind)],
    ['chartLike', '自制谱评论赞', (t, to) => t.includes('赞') && to?.kind === 'music'],
  ];
  /* The two levels of 系统通知 (6.18.11; groups of 6.18.12 as the user decided): a first row of groups, and
     under a group its kinds; a group with one kind opens it at once. */
  const GROUPS = [
    ['reward', '奖励与赠送', ['chest', 'award', 'systemGift', 'gift', 'rankReward', 'coinDouble']],
    ['custom', '自制谱', ['customIncome', 'customReview', 'chartComment', 'chartReply', 'chartLike']],
    ['topic', '话题圈', ['topicLike', 'topicComment', 'topicReport']],
    ['rank', '排位赛', ['star', 'ladder']],
    ['team', '战队', ['team']],
    ['old', '旧版提醒', ['coinGain']],
    ['other', '未分类', ['other']],
  ];
  const groupOf = (kind) => (GROUPS.find(([, , kinds]) => kinds.includes(kind)) || GROUPS.at(-1))[0];
  const kindOf = (row) => {
    const text = [pick(row, 'Title', 'MessageTitle', 'ResourceName'), plain(pick(row, 'Content', 'Message'))]
      .join(' ')
      .trim();
    const to = targetOf(row);
    return (KINDS.find(([, , test]) => test(text, to)) || ['other'])[0];
  };
  /** Where a notice leads in the official app (its Url): a topic, a reply (its 楼中楼, repliesDetail) or a
      custom chart's page, or null. The id is kept even when the post itself is gone. */
  function targetOf(row) {
    const url = String(pick(row, 'Url') || '');
    const id = num(/[?&]id=(\d+)/.exec(url)?.[1]);
    if (!id) return null;
    if (/topicDetail/.test(url)) return { kind: 'topic', id };
    if (/repliesDetail/.test(url)) return { kind: 'reply', id };
    if (/mall\/detail/.test(url)) return { kind: 'music', id };
    return null;
  }
  const pick = (row, ...keys) => {
    for (const k of keys) if (row?.[k] !== undefined && row[k] !== null && row[k] !== '') return row[k];
    return '';
  };
  const truthy = (v) => [true, 1, '1', 'true', 'True'].includes(v);
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  /** The year (China time) of an official time, 0 when there is none. */
  function yearOf(value) {
    if (!value) return 0;
    const text = String(value),
      ms = /^\/Date\((\d+)/.exec(text)?.[1],
      date = ms
        ? new Date(+ms)
        : new Date(text.replace(' ', 'T') + (/[+Z]/.test(text.slice(10)) ? '' : '+08:00'));
    return Number.isNaN(date.getTime()) ? 0 : new Date(date.getTime() + 8 * 3600e3).getUTCFullYear();
  }
  function when(value) {
    if (!value) return '';
    const text = String(value);
    const ms = /^\/Date\((\d+)/.exec(text)?.[1];
    const date = ms
      ? new Date(+ms)
      : new Date(text.replace(' ', 'T') + (/[+Z]/.test(text.slice(10)) ? '' : '+08:00'));
    if (Number.isNaN(date.getTime())) return text;
    return date.toLocaleString('zh-CN', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  /** The text of official HTML (safe: parsed in a document of its own). */
  const plain = (value) => (F() ? F().plain(value) : String(value ?? '').replace(/<[^>]*>/g, ''));
  /** Official HTML as this page shows it (allowed formats and official emoji only). */
  const rich = (value, e) => (F() ? F().display(value, e) : e(plain(value)));
  /** The keywords of a notice marked; the text is escaped first, the words have no markup of their own. */
  function marked(text, e) {
    let out = e(text);
    // longest first, so 自制谱收入 is one mark; a word inside a mark is not marked again
    const words = [...KEYWORDS].sort((a, b) => b.length - a.length);
    const re = new RegExp(words.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
    out = out.replace(re, (k) => `<mark class="msg-key">${k}</mark>`);
    return out;
  }
  /** HTML for 话题圈 as the official topic editor sends it: emoji as src="static/emoji/…". */
  const topicHtml = (html) => String(html).replace(/src="\/static\//g, 'src="static/');
  const POST_BOARDS = BOARDS.filter(([v]) => v !== 1); // 公告 is the official team's
  const total = (data) => Number(data?.RecordCount ?? data?.TotalCount ?? data?.Total ?? NaN);
  const faceOf = (row) => A.mediaURL(pick(row, 'HeadimgURL', 'HeadImgUrl', 'SenderHeadimgURL')) || '';
  const faceHtml = (url, e) =>
    url
      ? `<img class="msg-face" src="${e(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
      : '<span class="msg-face"></span>';
  /** Unread counts: { chats, notices } from GetUnreadCount (an array, or an object in other versions). */
  function unreadOf(data) {
    if (Array.isArray(data)) return { chats: num(data[0]), notices: num(data[1]) };
    if (data && typeof data === 'object')
      return {
        chats: num(pick(data, 'ChatCount', 'PrivateCount', 'Chat')),
        notices: num(pick(data, 'SysCount', 'SystemCount', 'Sys')),
      };
    return { chats: NaN, notices: NaN };
  }

  async function render(h) {
    const { part, body } = h;
    const box = document.createElement('div');
    box.className = 'account-messages';
    body().replaceChildren(box);
    if (part === 'notices') return notices(h, box);
    if (part === 'chats') return chats(h, box);
    return topics(h, box);
  }

  /* 系统通知: GetMessageList?msgType=1, newest first, page by page, with category tabs (KINDS, 全部 first).
     The service's unread number (GetUnreadCount[1]) did not match the notices marked unread, so only whether
     there are unread notices is shown. Opening an unread one reads it with GetMessageInfo (as the official
     detail page does); a notice with a Url leads to its topic or custom chart, as in the official app. */
  async function notices(h, box) {
    const { request, esc: e, status, isCurrent } = h;
    let page = 1,
      rows = [],
      kind = 'all',
      count = NaN,
      serverUnread = false;
    // 6.18.11: two rows — 全部 and the groups; under a group of several kinds, its kinds, and its notices only
    // once a kind is picked; a group of one kind shows its notices at once
    const kindName = (k) => (k === 'other' ? '未分类' : KINDS.find((x) => x[0] === k)?.[1] || k);
    let group = 'all';
    box.innerHTML = `<header class="msg-head"><h3>系统通知</h3><span id="msgUnread" class="msg-unread"></span><button type="button" id="msgAllRead" class="comment-tool" hidden>全部标为已读</button></header><div class="notice-kinds" role="tablist" aria-label="通知分类"><button type="button" role="tab" data-group="all">全部<small data-group-count="all"></small></button>${GROUPS.map(([g, n]) => `<button type="button" role="tab" data-group="${g}">${n}<small data-group-count="${g}"></small></button>`).join('')}</div><div class="notice-kinds notice-subkinds" role="tablist" aria-label="二级分类" hidden></div><p class="field-hint">点未读通知即打开它，官方会把它记为已读；带 ↗ 的通知可以跳到对应的话题或自制谱。分类只按已读取的通知统计。</p><ul class="msg-list" id="msgNotices"></ul><div class="msg-more"><button type="button" id="msgMore" hidden>更多</button></div>`;
    const unreadRows = () => rows.some((r) => pick(r, 'IsRead') !== '' && !truthy(r.IsRead));
    const showUnread = () => {
      const label = box.querySelector('#msgUnread');
      if (!label) return;
      const any = serverUnread || unreadRows();
      label.textContent = any ? '有未读通知' : '没有未读';
      label.classList.toggle('on', any);
      box.querySelector('#msgAllRead').hidden = !any;
    };
    const askUnread = () =>
      request('/api/Message/GetUnreadCount', { params: { onlyTotal: false } })
        .then((data) => {
          if (!isCurrent()) return;
          serverUnread = unreadOf(data).notices > 0;
          showUnread();
          badges(request, true);
        })
        .catch(() => {});
    askUnread();
    const paint = () => {
      const counts = {},
        groupCounts = { all: rows.length };
      for (const r of rows) {
        counts[(r.__kind ??= kindOf(r))] = (counts[r.__kind] || 0) + 1;
        groupCounts[groupOf(r.__kind)] = (groupCounts[groupOf(r.__kind)] || 0) + 1;
      }
      for (const b of box.querySelectorAll('[data-group]'))
        b.setAttribute('aria-selected', String(b.dataset.group === group));
      for (const c of box.querySelectorAll('[data-group-count]'))
        c.textContent = groupCounts[c.dataset.groupCount] ? ' ' + groupCounts[c.dataset.groupCount] : '';
      const kinds = group === 'all' ? [] : GROUPS.find((g) => g[0] === group)[2];
      if (kinds.length === 1) kind = kinds[0];
      const subs = box.querySelector('.notice-subkinds');
      subs.hidden = kinds.length < 2;
      subs.innerHTML =
        kinds.length < 2
          ? ''
          : kinds
              .map(
                (k) =>
                  `<button type="button" role="tab" data-kind="${k}" aria-selected="${k === kind}">${kindName(k)}<small>${counts[k] ? ' ' + counts[k] : ''}</small></button>`,
              )
              .join('');
      for (const b of subs.querySelectorAll('[data-kind]'))
        b.onclick = () => {
          kind = b.dataset.kind;
          paint();
        };
      const list = box.querySelector('#msgNotices');
      if (group !== 'all' && !kinds.includes(kind)) {
        list.innerHTML = '<li class="empty-state">选择上面的二级分类查看通知</li>';
        showUnread();
        return;
      }
      const shown = rows.map((r, i) => [r, i]).filter(([r]) => group === 'all' || r.__kind === kind);
      list.innerHTML = shown.length
        ? shown
            .map(([r, i]) => {
              const title = pick(r, 'Title', 'MessageTitle', 'ResourceName'),
                text = plain(pick(r, 'Content', 'Message', 'MessageContent')),
                unread = pick(r, 'IsRead') !== '' && !truthy(r.IsRead),
                target = targetOf(r);
              return `<li class="${unread ? 'unread' : ''}"><button type="button" class="notice-row${target ? ' has-target' : ''}" data-notice="${i}"><span class="msg-line"><b>${marked(title || '系统通知', e)}</b><time>${e(when(pick(r, 'SendTime', 'AddTime', 'CreateTime', 'Time')))}</time></span>${text ? `<span class="msg-text">${marked(text, e)}</span>` : ''}${target ? `<small class="notice-go">${{ topic: '打开话题', reply: '打开回复', music: '打开自制谱' }[target.kind]} #${target.id} ↗</small>` : ''}${unread ? '<i class="msg-dot" aria-label="未读"></i>' : ''}</button></li>`;
            })
            .join('')
        : `<li class="empty-state">${rows.length ? '已读取的通知里没有这一类' : '没有系统通知'}</li>`;
      for (const b of list.querySelectorAll('[data-notice]')) b.onclick = () => openNotice(+b.dataset.notice);
      showUnread();
    };
    async function openNotice(i) {
      const r = rows[i];
      if (!r) return;
      if (pick(r, 'IsRead') !== '' && !truthy(r.IsRead)) {
        try {
          const info = await request('/api/Message/GetMessageInfo', {
            params: { messageId: pick(r, 'MessageID') },
          });
          if (!isCurrent()) return;
          Object.assign(r, info && typeof info === 'object' ? info : {});
          // the detail itself may still say unread; the list is asked again
          const again = A.list(
            await request('/api/Message/GetMessageList', { params: { msgType: 1, page: 1, pagesize: 20 } }),
          ).find((x) => pick(x, 'MessageID') === pick(r, 'MessageID'));
          if (again) r.IsRead = again.IsRead;
          status(truthy(r.IsRead) ? '已标为已读' : '官方仍记为未读');
          paint();
          askUnread();
        } catch (err) {
          status(err.message);
          return;
        }
      }
      const target = targetOf(r);
      if (target?.kind === 'topic' || target?.kind === 'reply') h.openTopic?.(target.id);
      else if (target?.kind === 'music') h.openMusic?.(target.id);
    }
    box.querySelector('#msgAllRead').onclick = async (event) => {
      if (!root.confirm?.('把全部系统通知标为已读？')) return;
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await request('/api/Message/SetRead', { method: 'POST', params: { msgType: 1 }, body: {} });
        for (const r of rows) r.IsRead = true;
        serverUnread = false;
        status('已全部标为已读');
        paint();
        askUnread();
      } catch (err) {
        status(err.message);
      } finally {
        button.disabled = false;
      }
    };
    for (const b of box.querySelectorAll('[data-group]'))
      b.onclick = () => {
        group = b.dataset.group;
        kind = 'all';
        paint();
      };
    async function more() {
      status('正在读取系统通知…');
      const data = await request('/api/Message/GetMessageList', {
        params: { msgType: 1, page, pagesize: 50 },
      });
      if (!isCurrent()) return;
      const batch = A.list(data);
      count = total(data);
      rows = rows.concat(batch);
      page++;
      paint();
      box.querySelector('#msgMore').hidden =
        !batch.length || (Number.isFinite(count) && rows.length >= count);
      status(
        rows.length ? '已读取 ' + rows.length + (Number.isFinite(count) ? ' / ' + count : '') + ' 条' : '',
      );
    }
    box.querySelector('#msgMore').onclick = () => more().catch((err) => status(err.message));
    await more();
  }

  /* 私信: the conversations (GetChatList: newest first, but without time or last message), and one
     conversation (GetMessageListByOtherID, which marks it read). The last message and its time are read
     with pagesize=1 only for rows on screen and only when nothing in them is unread, so a preview never
     marks a conversation read; unread ones show their count until opened. Sending: POST SendMessage
     { ReceiverID, Content }. The official app shows a message as plain text, so formats and emoji are kept
     only when asked (they would show as HTML there). */
  const previews = new Map(); // other user ID → { time, text }
  const frames = new Map(); // other user ID → a promise of the avatar frame address ('' when none)
  function frameOf(id, request) {
    if (!frames.has(id))
      frames.set(
        id,
        request('/api/User/GetInfo', { params: { userId: id } })
          .then((info) => A.mediaURL(info?.HeadimgBoxPath) || '')
          .catch(() => {
            frames.delete(id);
            return '';
          }),
      );
    return frames.get(id);
  }
  const CHAT_MAX = 200; // as the player page's message box
  async function chats(h, box) {
    const { request, esc: e, status, isCurrent, openPlayer } = h;
    status('正在读取私信…');
    const rows = A.list(await request('/api/Message/GetChatList')).filter((r) => num(pick(r, 'UserID')) > 0);
    if (!isCurrent()) return;
    const person = (r) => {
      const other = r.OtherUserInfo || {};
      return {
        id: num(pick(r, 'UserID', 'OtherUserID') || pick(other, 'UserID')),
        name: pick(r, 'UserName') || pick(other, 'UserName', 'NickName') || pick(r, 'OtherUserName'),
        face: faceOf(r) || faceOf(other),
      };
    };
    const unreadOfRow = (r) => num(pick(r, 'UnReadCount', 'Unread'));
    const anyUnread = rows.some((r) => unreadOfRow(r) > 0);
    const line = (r) => {
      const p = person(r),
        n = unreadOfRow(r),
        seen = previews.get(p.id);
      // 6.18.14: the ID stays on the first line (it used to be the placeholder the preview replaced)
      return `<span class="chat-text"><span class="chat-name"><b>${e(p.name || '玩家')}</b>${p.id ? `<span class="row-id"> | ${p.id}</span>` : ''}</span><small>${n ? `${n} 条未读 · 打开查看` : seen ? e(seen.text.slice(0, 60)) || '（表情）' : '…'}</small></span><span class="chat-side"><time>${seen ? e(when(seen.time)) : ''}</time>${n ? `<i class="badge">${n}</i>` : ''}</span>`;
    };
    box.innerHTML = `<header class="msg-head"><h3>私信</h3><span class="msg-unread ${anyUnread ? 'on' : ''}">${anyUnread ? '有未读私信' : rows.length ? '没有未读' : ''}</span></header><div class="notice-kinds chat-years" role="tablist" aria-label="按年份" hidden></div><p class="field-hint">会话按最近联系排列，按最后一条消息的年份分组。打开会话时官方会把其中的消息记为已读；没有未读的会话在列表里显示最后一条。<span id="chatYearsLoad"></span></p><div class="msg-chats"><ul class="msg-list chat-list">${
      rows.length
        ? rows
            .map(
              (r, i) =>
                `<li><button type="button" class="chat-row" data-chat="${i}">${faceHtml(person(r).face, e)}${line(r)}</button></li>`,
            )
            .join('')
        : '<li class="empty-state">没有私信</li>'
    }</ul><section id="msgChat" class="msg-chat" hidden></section></div>`;
    status('');
    const repaintRow = (i) => {
      const b = box.querySelector(`[data-chat="${i}"]`);
      if (!b) return;
      b.querySelector('.chat-text').remove();
      b.querySelector('.chat-side').remove();
      b.insertAdjacentHTML('beforeend', line(rows[i]));
    };
    /* 6.18.14: tabs by year, this year first, a year only when it has conversations. The official list has no
       time, so the last message of every conversation is read (a few at a time, top first). A conversation with
       unread messages is not read (that would mark it read): the list is newest first, so it takes the year of
       the nearest conversation above it, or this year at the top. */
    const thisYear = yearOf(new Date().toISOString());
    let year = 0,
      chosen = false;
    const known = (i) => {
      const p = previews.get(person(rows[i]).id);
      return p ? yearOf(p.time) || -1 : 0;
    };
    // > 0 a year; 0 not read yet; a conversation with unread messages, or whose last message has no time,
    // takes the year of the nearest one above it that has one
    const yearOfRow = (i) => {
      for (let j = i; j >= 0; j--) {
        const y = known(j);
        if (y > 0) return y;
        if (y === 0 && !unreadOfRow(rows[j])) return 0;
      }
      return thisYear;
    };
    const paintYears = () => {
      const years = [...new Set(rows.map((_, i) => yearOfRow(i)).filter((y) => y > 0))].sort((a, b) => b - a);
      if (!chosen || !years.includes(year)) year = years[0] || 0;
      const tabs = box.querySelector('.chat-years');
      tabs.hidden = !years.length;
      tabs.innerHTML = years
        .map(
          (y) =>
            `<button type="button" role="tab" data-year="${y}" aria-selected="${y === year}">${y}</button>`,
        )
        .join('');
      for (const t of tabs.querySelectorAll('[data-year]'))
        t.onclick = () => {
          year = +t.dataset.year;
          chosen = true;
          paintYears();
        };
      box.querySelectorAll('.chat-list > li').forEach((li, i) => {
        if (li.querySelector('[data-chat]')) li.hidden = yearOfRow(i) !== year;
      });
      const left = rows.filter((_, i) => !yearOfRow(i)).length;
      box.querySelector('#chatYearsLoad').textContent = left ? ` 正在读取各会话的时间，还剩 ${left} 个…` : '';
    };
    const queue = rows
      .map((_, i) => i)
      .filter((i) => !unreadOfRow(rows[i]) && !previews.has(person(rows[i]).id));
    let running = 0;
    const pump = () => {
      while (running < 4 && queue.length && isCurrent()) {
        const i = queue.shift(),
          p = person(rows[i]);
        running++;
        request('/api/Message/GetMessageListByOtherID', { params: { otherId: p.id, page: 1, pagesize: 1 } })
          .then((data) => {
            const m = (Array.isArray(data?.MessageList) ? data.MessageList : A.list(data))[0];
            previews.set(
              p.id,
              m
                ? { time: pick(m, 'SendTime', 'AddTime'), text: plain(pick(m, 'Content', 'Message')) }
                : { time: '', text: '' },
            );
          })
          .catch(() => previews.set(p.id, { time: '', text: '' }))
          .finally(() => {
            running--;
            if (!isCurrent()) return;
            repaintRow(i);
            paintYears();
            pump();
          });
      }
    };
    paintYears();
    pump();

    for (const b of box.querySelectorAll('[data-chat]')) b.onclick = () => openChat(+b.dataset.chat);
    async function openChat(i) {
      const b = box.querySelector(`[data-chat="${i}"]`),
        r = rows[i],
        p = person(r),
        pane = box.querySelector('#msgChat');
      for (const x of box.querySelectorAll('[data-chat]')) x.classList.toggle('active', x === b);
      pane.hidden = false;
      pane.innerHTML = `<header class="msg-head"><button type="button" class="chat-back" aria-label="返回会话列表">‹</button><span class="chat-face-box">${faceHtml(p.face, e)}</span><h4>${e(p.name || '玩家')}</h4>${p.id ? `<button type="button" class="link-button chat-profile">ID ${p.id}</button>` : ''}</header><div class="empty-state">正在读取…</div><div class="chat-send">${
        F()
          ? F().editorView(e, {
              tips: '写私信…',
              starsWanted: false,
              formats: '',
              note: '私信只发给对方。',
              max: CHAT_MAX,
              send: '发送',
            })
          : ''
      }<label class="check chat-rich"><input type="checkbox" id="chatRich"> 保留格式与表情（官方 App 按纯文本显示私信，对方会看到 HTML 代码）</label></div>`;
      // 6.18.16: the other person's avatar frame (their public profile), once per person
      if (p.id)
        frameOf(p.id, request).then((frame) => {
          const box = pane.querySelector('.chat-face-box');
          if (!frame || !box || box.querySelector('.chat-face-frame')) return;
          box.insertAdjacentHTML(
            'beforeend',
            `<img class="chat-face-frame" src="${e(frame)}" alt="" aria-hidden="true" referrerpolicy="no-referrer">`,
          );
        });
      box.querySelector('.msg-chats').classList.add('open');
      pane.querySelector('.chat-back').onclick = () => {
        pane.hidden = true;
        box.querySelector('.msg-chats').classList.remove('open');
      };
      if (p.id) pane.querySelector('.chat-profile').onclick = () => openPlayer?.(p.id);
      const load = async () => {
        const data = await request('/api/Message/GetMessageListByOtherID', {
          params: { otherId: p.id, page: 1, pagesize: 50 },
        });
        if (!isCurrent() || !pane.isConnected) return;
        const talk = Array.isArray(data?.MessageList) ? data.MessageList : A.list(data);
        const ordered = [...talk].sort((a, b) =>
          String(pick(a, 'SendTime', 'AddTime')).localeCompare(String(pick(b, 'SendTime', 'AddTime'))),
        );
        const html = `<ol class="chat-talk">${
          ordered
            .map((m) => {
              const sender = num(pick(m, 'SenderID')),
                mine = sender ? sender !== p.id : truthy(pick(m, 'IsSender'));
              return `<li class="${mine ? 'mine' : ''}"><div class="chat-bubble">${rich(pick(m, 'Content', 'Message'), e) || '（没有文字）'}</div><time>${e(when(pick(m, 'SendTime', 'AddTime')))}</time></li>`;
            })
            .join('') || '<li class="empty-state">没有消息</li>'
        }</ol>`;
        const old = pane.querySelector('.chat-talk, .empty-state');
        if (old) old.outerHTML = html;
        const talkBox = pane.querySelector('.chat-talk');
        talkBox.scrollTop = talkBox.scrollHeight;
        const last = ordered.at(-1);
        if (last)
          previews.set(p.id, {
            time: pick(last, 'SendTime', 'AddTime'),
            text: plain(pick(last, 'Content', 'Message')),
          });
        // the conversation is read now
        r.UnReadCount = 0;
        repaintRow(i);
        badges(request, true);
      };
      try {
        await load();
      } catch (err) {
        if (isCurrent()) (pane.querySelector('.empty-state') || pane).textContent = err.message;
      }
      const form = pane.querySelector('[data-comment-form]');
      if (form && F() && p.id) {
        const send = async (html) => {
          const keep = pane.querySelector('#chatRich').checked,
            content = keep ? html : F().plain(html);
          if (!content.trim()) throw Error('只有表情时请勾选“保留格式与表情”');
          if (F().plain(html).length > CHAT_MAX) throw Error(`私信最多 ${CHAT_MAX} 字`);
          await request('/api/Message/SendMessage', {
            method: 'POST',
            body: { ReceiverID: p.id, Content: content },
          });
          form.querySelector('.comment-input').innerHTML = '';
          status('私信已发送');
          await load();
        };
        const onSend = async (html) => {
          try {
            await send(html);
          } catch (err) {
            status(err.message);
          }
        };
        onSend.error = (text) => status(text);
        F().bindEditor(form, {
          onSend,
          onCancel: () => (form.querySelector('.comment-input').innerHTML = ''),
        });
      }
    }
  }

  /* 话题圈: five boards (opens on 日常 · 最新发布), a topic with its replies; like, reply, delete one's own. */
  async function topics(h, box) {
    const { request, esc: e, status, isCurrent, openPlayer } = h;
    const me = () => num(h.me?.());
    let board = 2,
      order = 2,
      page = 1,
      rows = [];
    box.innerHTML = `<header class="msg-head"><h3>话题圈</h3><span id="topicBulletin" class="msg-unread"></span><button type="button" id="topicNew" class="primary">＋ 发布话题</button></header><section id="topicCompose" class="topic-compose" hidden></section><div class="topic-boards" role="tablist">${BOARDS.map(([v, n]) => `<button type="button" role="tab" data-board="${v}">${n}</button>`).join('')}</div><label class="field topic-order">排序<select id="topicOrder">${ORDERS.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></label><ul class="msg-list topic-list" id="topicList"></ul><div class="msg-more"><button type="button" id="topicMore" hidden>更多</button></div><section id="topicView" class="topic-view" hidden></section>`;
    request('/api/Topic/GetBulletinUnread')
      .then((data) => {
        const n = num(
          typeof data === 'object' ? pick(data, 'Count', 'Total', 'UnReadCount', 'Unread') : data,
        );
        if (isCurrent() && n > 0 && box.querySelector('#topicBulletin'))
          box.querySelector('#topicBulletin').textContent = '公告 ' + n + ' 条未读';
      })
      .catch(() => {});
    const mine = (r) => truthy(r.IsAuthor) || (me() && num(r.UserID) === me());
    const author = (r) =>
      `${faceHtml(faceOf(r), e)}<span class="topic-who"><b>${e(pick(r, 'UserName', 'NickName') || '玩家')}</b>${num(r.UserID) ? `<button type="button" class="link-button" data-player="${num(r.UserID)}">ID ${num(r.UserID)}</button>` : ''}${mine(r) ? '<em class="tiny-tag">我</em>' : ''}</span><span class="topic-when"><time>${e(pick(r, 'AddTimeText') || when(pick(r, 'AddTime', 'CreateTime')))}</time>${num(r.TopicID) ? `<small class="topic-code" title="话题编号">#${num(r.TopicID)}</small>` : ''}</span>`;
    const photos = (r, all) => {
      const list = (Array.isArray(r.PhotoList) ? r.PhotoList : [])
        .map((p) => ({ thumb: A.mediaURL(p.Thumbnail || p.Url), full: A.mediaURL(p.Url || p.Thumbnail) }))
        .filter((p) => p.thumb);
      const shown = all ? list : list.slice(0, 3);
      return shown.length
        ? `<span class="topic-photos">${shown.map((p) => `<button type="button" class="topic-photo" data-image="${e(p.full)}" aria-label="查看图片"><img src="${e(p.thumb)}" alt="话题图片" loading="lazy" referrerpolicy="no-referrer"></button>`).join('')}${!all && list.length > 3 ? `<small>共 ${list.length} 张</small>` : ''}</span>`
        : '';
    };
    // pictures open in the viewer (the storage would download them)
    box.addEventListener('click', (event) => {
      const b = event.target.closest('[data-image]');
      if (!b || !root.DCImageView) return;
      event.stopPropagation();
      root.DCImageView.open(b.dataset.image, e);
    });
    const bindPlayers = (el) => {
      for (const b of el.querySelectorAll('[data-player]'))
        b.onclick = (event) => {
          event.stopPropagation();
          openPlayer?.(+b.dataset.player);
        };
    };
    const paint = () => {
      for (const b of box.querySelectorAll('[data-board]'))
        b.setAttribute('aria-selected', String(+b.dataset.board === board));
      box.querySelector('#topicOrder').value = String(order);
      const list = box.querySelector('#topicList');
      list.innerHTML = rows.length
        ? rows
            .map(
              (r, i) =>
                `<li class="topic-card" data-topic="${i}" tabindex="0"><div class="topic-author">${author(r)}</div><div class="topic-preview">${truthy(r.IsTop) ? '<i class="tiny-tag">置顶</i> ' : ''}${rich(r.Content, e) || '（没有文字）'}</div>${photos(r)}<small class="topic-counts">浏览 ${num(r.VisitCount)} · 回复 ${num(r.ReplyCount)} · 赞 ${num(r.LikeCount)}${r.VideoCover ? ' · 含视频' : ''}</small></li>`,
            )
            .join('')
        : '<li class="empty-state">这个板块还没有话题</li>';
      bindPlayers(list);
      for (const li of list.querySelectorAll('[data-topic]')) {
        li.onclick = (event) => {
          if (event.target.closest('a, button')) return;
          openTopic(rows[+li.dataset.topic]);
        };
        li.onkeydown = (event) => event.key === 'Enter' && li.onclick(event);
      }
    };
    async function load(reset) {
      if (reset) {
        page = 1;
        rows = [];
        box.querySelector('#topicView').hidden = true;
        box.classList.remove('topic-open');
      }
      status('正在读取话题…');
      const data = await request('/api/Topic/GetTopicList', {
        params: { page, pagesize: 10, topictype: board, ordertype: order, sorttype: 0 },
      });
      if (!isCurrent()) return;
      const batch = A.list(data),
        count = total(data);
      rows = rows.concat(batch);
      page++;
      paint();
      box.querySelector('#topicMore').hidden =
        batch.length < 10 || (Number.isFinite(count) && rows.length >= count);
      status('');
    }
    const like = async (r, button) => {
      if (truthy(r.IsLiked)) return status('已经赞过了');
      button.disabled = true;
      try {
        await request('/api/Topic/LikeTopic', { method: 'POST', params: { topicId: r.TopicID } });
        r.IsLiked = true;
        r.LikeCount = num(r.LikeCount) + 1;
        button.textContent = '已赞 ' + r.LikeCount;
        button.classList.add('on');
      } catch (err) {
        button.disabled = false;
        status(err.message);
      }
    };
    const remove = async (r, what) => {
      if (!root.confirm?.(`删除这条${what}？删除后不能恢复。`)) return false;
      try {
        await request('/api/Topic/DeleteTopic', { method: 'POST', params: { topicId: r.TopicID }, body: {} });
        status('已删除');
        return true;
      } catch (err) {
        status(err.message);
        return false;
      }
    };
    async function openTopic(r, focus = 0) {
      const id = num(pick(r, 'TopicID', 'ID'));
      const view = box.querySelector('#topicView');
      view.hidden = false;
      view.innerHTML = `<header class="msg-head"><button type="button" class="chat-back" aria-label="返回话题列表">‹</button><h4>话题</h4></header><div class="empty-state">正在读取…</div>`;
      box.classList.add('topic-open');
      view.querySelector('.chat-back').onclick = () => {
        view.hidden = true;
        box.classList.remove('topic-open');
      };
      view.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
      let replyTo = null;
      const [topic, replies, focused, under] = await Promise.all([
        request('/api/Topic/GetTopic', { params: { topicId: id } }).catch(() => r),
        request('/api/Topic/GetReplies', { params: { topicId: id, page: 1, pagesize: 50 } }).catch(() => []),
        focus ? request('/api/Topic/GetTopic', { params: { topicId: focus } }).catch(() => null) : null,
        focus
          ? request('/api/Topic/GetReplies', { params: { topicId: focus, page: 1, pagesize: 50 } }).catch(
              () => [],
            )
          : [],
      ]);
      if (!isCurrent()) return;
      const t = topic && typeof topic === 'object' && !Array.isArray(topic) ? { ...r, ...topic } : r;
      const list = A.list(replies);
      const sub = (x) =>
        `<li class="topic-sub"><div class="topic-author">${author(x)}</div><div class="topic-text">${rich(x.Content, e) || '（没有文字）'}</div>${photos(x, true)}</li>`;
      // the reply a 系统通知 points at, with the replies under it (楼中楼)
      const focusCard = !focus
        ? ''
        : focused && typeof focused === 'object' && num(focused.TopicID)
          ? `<section class="topic-focus"><h5>通知所指的回复</h5><div class="topic-author">${author(focused)}</div><div class="topic-text">${rich(focused.Content, e) || '（没有文字）'}</div>${photos(focused, true)}<ul class="msg-list topic-subs">${A.list(under).map(sub).join('') || '<li class="empty-state">这条回复下没有回复</li>'}</ul></section>`
          : `<section class="topic-focus"><h5>通知所指的回复 #${focus}</h5><p class="field-hint">这条回复可能已被删除。</p></section>`;
      const replyCard = (x, i) =>
        `<li data-reply="${i}" data-topic-id="${num(x.TopicID)}"><div class="topic-author">${author(x)}</div><div class="topic-text">${rich(x.Content, e) || '（没有文字）'}</div>${photos(x, true)}<footer class="topic-tools"><button type="button" class="comment-tool ${truthy(x.IsLiked) ? 'on' : ''}" data-like-reply="${i}">${truthy(x.IsLiked) ? '已赞' : '赞'} ${num(x.LikeCount)}</button>${t.ReplyForbidden ? '' : `<button type="button" class="comment-tool" data-reply-to="${i}">回复</button>`}${mine(x) ? `<button type="button" class="comment-tool danger-text" data-delete-reply="${i}">删除</button>` : ''}${num(x.ReplyCount) ? `<button type="button" class="comment-tool" data-subs="${i}" aria-expanded="false">${num(x.ReplyCount)} 条回复 ▾</button>` : ''}</footer><ul class="msg-list topic-subs" hidden></ul></li>`;
      view.querySelector('.empty-state').outerHTML =
        `${focusCard}<article class="topic-body"><div class="topic-author">${author(t)}</div><div class="topic-text">${rich(t.Content, e) || '（没有文字）'}</div>${photos(t, true)}${t.VideoCover ? '<p class="field-hint">这条话题含视频，请在官方 App 里观看。</p>' : ''}<footer class="topic-tools"><button type="button" class="comment-tool ${truthy(t.IsLiked) ? 'on' : ''}" id="topicLike">${truthy(t.IsLiked) ? '已赞' : '赞'} ${num(t.LikeCount)}</button><small>浏览 ${num(t.VisitCount)}</small>${mine(t) ? '<button type="button" class="comment-tool danger-text" id="topicDelete">删除我的话题</button>' : ''}</footer></article><h5>回复 ${list.length}${num(t.ReplyCount) > list.length ? ' / ' + num(t.ReplyCount) : ''}</h5><ul class="msg-list topic-replies">${list.map(replyCard).join('') || '<li class="empty-state">还没有回复</li>'}</ul>${t.ReplyForbidden ? '<p class="field-hint">作者关闭了回复。</p>' : `<div id="topicReplyBox"><p class="field-hint" id="topicReplyTo">回复楼主</p>${F() ? F().editorView(e, { tips: '写下回复…', starsWanted: false, note: '回复以当前账号公开发表在话题圈。' }) : ''}</div>`}`;
      bindPlayers(view);
      for (const b of view.querySelectorAll('[data-subs]'))
        b.onclick = async () => {
          const card = b.closest('li'),
            box2 = card.querySelector('.topic-subs');
          const open = b.getAttribute('aria-expanded') !== 'true';
          b.setAttribute('aria-expanded', String(open));
          box2.hidden = !open;
          if (!open || box2.childElementCount) return;
          box2.innerHTML = '<li class="empty-state">正在读取…</li>';
          try {
            const subs = A.list(
              await request('/api/Topic/GetReplies', {
                params: { topicId: num(list[+b.dataset.subs].TopicID), page: 1, pagesize: 50 },
              }),
            );
            box2.innerHTML = subs.map(sub).join('') || '<li class="empty-state">没有回复</li>';
            bindPlayers(box2);
          } catch (err) {
            box2.innerHTML = `<li class="empty-state">${e(err.message)}</li>`;
          }
        };
      if (focus) view.querySelector('.topic-focus')?.scrollIntoView?.({ block: 'start' });
      view.querySelector('#topicLike').onclick = (event) => like(t, event.currentTarget);
      view.querySelector('#topicDelete')?.addEventListener('click', async () => {
        if (!(await remove(t, '话题'))) return;
        view.hidden = true;
        box.classList.remove('topic-open');
        rows = rows.filter((x) => num(x.TopicID) !== id);
        paint();
      });
      for (const b of view.querySelectorAll('[data-like-reply]'))
        b.onclick = () => like(list[+b.dataset.likeReply], b);
      for (const b of view.querySelectorAll('[data-delete-reply]'))
        b.onclick = async () => {
          if (await remove(list[+b.dataset.deleteReply], '回复')) openTopic(r);
        };
      for (const b of view.querySelectorAll('[data-reply-to]'))
        b.onclick = () => {
          replyTo = list[+b.dataset.replyTo];
          view.querySelector('#topicReplyTo').textContent =
            '回复 ' + (replyTo.UserName || '玩家') + '（点“取消”改回回复楼主）';
          view.querySelector('.comment-input')?.focus();
        };
      const form = view.querySelector('[data-comment-form]');
      if (form && F()) {
        const send = async (html) => {
          await request('/api/Topic/AddTopic', {
            method: 'POST',
            body: {
              Content: topicHtml(html),
              ParentID: replyTo ? num(replyTo.TopicID) : id,
              RefID: replyTo ? num(replyTo.ParentID) : num(t.ParentID),
              UserFileIDs: [],
            },
          });
          status('回复已发送');
          openTopic(r);
        };
        send.error = (text) => status(text);
        F().bindEditor(form, {
          onSend: send,
          onCancel: () => {
            replyTo = null;
            view.querySelector('#topicReplyTo').textContent = '回复楼主';
          },
        });
      }
    }
    box.querySelector('#topicNew').onclick = () => {
      const pane = box.querySelector('#topicCompose');
      if (!pane.hidden) return (pane.hidden = true);
      pane.hidden = false;
      pane.innerHTML = `<h4>发布话题</h4><label class="field">板块<select id="topicBoard">${POST_BOARDS.map(([v, n]) => `<option value="${v}" ${v === board ? 'selected' : ''}>${n}</option>`).join('')}</select></label>${F() ? F().editorView(e, { tips: '说点什么…', starsWanted: false, note: '话题以当前账号公开发表，可以在话题里删除。' }) : ''}<label class="check"><input type="checkbox" id="topicNoReply"> 禁止回复</label>`;
      const form = pane.querySelector('[data-comment-form]');
      if (!form || !F()) return;
      const onSend = async (html) => {
        try {
          const type = +pane.querySelector('#topicBoard').value;
          await request('/api/Topic/AddTopic', {
            method: 'POST',
            body: {
              Content: topicHtml(html),
              UserFileIDs: [],
              ReplyForbidden: pane.querySelector('#topicNoReply').checked,
              VideoList: [],
              TopicType: type,
            },
          });
          status('话题已发布');
          pane.hidden = true;
          board = type;
          order = 2;
          await load(true);
        } catch (err) {
          status(err.message);
        }
      };
      onSend.error = (text) => status(text);
      F().bindEditor(form, { onSend, onCancel: () => (pane.hidden = true) });
      form.querySelector('.comment-input')?.focus();
    };
    for (const b of box.querySelectorAll('[data-board]'))
      b.onclick = () => {
        board = +b.dataset.board;
        load(true).catch((err) => status(err.message));
      };
    box.querySelector('#topicOrder').onchange = (event) => {
      order = +event.target.value;
      load(true).catch((err) => status(err.message));
    };
    box.querySelector('#topicMore').onclick = () => load(false).catch((err) => status(err.message));
    await load(true);
    // from a 系统通知 that leads to a topic
    // (a reply is shown in its topic: GetTopic tells its RootID; a post that is gone still shows its number)
    const start = num(h.topicStart?.());
    if (start && isCurrent()) {
      const post = await request('/api/Topic/GetTopic', { params: { topicId: start } }).catch(() => null);
      if (!isCurrent()) return;
      const rootId = num(post?.RootID) || num(post?.ParentID);
      if (post && rootId && rootId !== start && num(post.Lev) !== 1) openTopic({ TopicID: rootId }, start);
      else if (post) openTopic({ ...post, TopicID: start });
      else {
        const view = box.querySelector('#topicView');
        view.hidden = false;
        box.classList.add('topic-open');
        view.innerHTML = `<header class="msg-head"><button type="button" class="chat-back" aria-label="返回话题列表">‹</button><h4>话题 #${start}</h4></header><p class="empty-state">没有读到这条帖子，可能已被删除。帖子编号 #${start}。</p>`;
        view.querySelector('.chat-back').onclick = () => {
          view.hidden = true;
          box.classList.remove('topic-open');
        };
      }
    }
  }

  /* 私信提醒: unread counts as badges on the 系统通知 / 私信 tabs (at most every 5 minutes). */
  let lastBadge = 0;
  async function badges(request, force = false) {
    if (!force && Date.now() - lastBadge < 300000) return;
    lastBadge = Date.now();
    try {
      const n = unreadOf(await request('/api/Message/GetUnreadCount', { params: { onlyTotal: false } }));
      const set = (key, count, dot = false) => {
        const b = document.querySelector(`[data-account-tab="${key}"]`);
        if (!b || !Number.isFinite(count)) return;
        b.querySelector('.tab-badge')?.remove();
        if (count > 0)
          b.insertAdjacentHTML(
            'beforeend',
            dot
              ? '<i class="tab-badge dot" aria-label="有未读"></i>'
              : `<i class="tab-badge">${count > 99 ? '99+' : count}</i>`,
          );
      };
      // the service's notice number did not match the unread notices: only whether there are any
      set('notices', n.notices, true);
      set('chats', n.chats);
    } catch {}
  }

  root.DCAccountMessages = {
    render,
    badges,
    unreadOf,
    marked,
    kindOf,
    targetOf,
    topicHtml,
    BOARDS,
    ORDERS,
    KEYWORDS,
    KINDS,
    GROUPS,
    groupOf,
    plain,
    when,
  };
})(window);
