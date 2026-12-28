/*
 * 6.18.7 消息与社区 (官方账号): 系统通知, 私信 and 话题圈, laid out as in the official app. Read only: nothing is
 * sent, liked, deleted or marked as read from here (replying, posting and voting stay in the official app).
 * The official service's answers are read loosely — field names as the official app uses them (Title,
 * Content, SendTime, IsRead, OtherUserID, UnReadCount, TopicID, ReplyCount, …), with fallbacks.
 */
'use strict';
(function (root) {
  const A = root.DCAccountCore;
  // 话题圈 boards and orders of the official app (topictype / ordertype)
  const BOARDS = [
    [1, '公告'],
    [2, '日常'],
    [3, '攻略'],
    [4, '成绩'],
    [5, '招新'],
  ];
  const ORDERS = [
    [1, '推荐'],
    [4, '最新回复'],
  ];
  const pick = (row, ...keys) => {
    for (const k of keys) if (row?.[k] !== undefined && row[k] !== null && row[k] !== '') return row[k];
    return '';
  };
  const truthy = (v) => [true, 1, '1', 'true', 'True'].includes(v);
  function when(value) {
    if (!value) return '';
    const text = String(value);
    const ms = /^\/Date\((\d+)/.exec(text)?.[1];
    const date = ms ? new Date(+ms) : new Date(text.replace(' ', 'T'));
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
  /** Text of a message or topic: the official service may send HTML (rich text); only its text is shown. */
  function plain(value) {
    const text = String(value ?? '');
    if (!/[<&]/.test(text)) return text;
    const box = document.createElement('div');
    box.innerHTML = text.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n');
    return box.textContent.trim();
  }
  const total = (data) => Number(data?.RecordCount ?? data?.TotalCount ?? data?.Total ?? NaN);

  async function render(h) {
    const { part, body, esc } = h;
    const box = document.createElement('div');
    box.className = 'account-messages';
    body().replaceChildren(box);
    const note = `<p class="field-hint">这里只读：回复、发帖、点赞和投票请在官方 App 里进行。${part === 'notices' ? '在这里查看不会把通知标为已读。' : ''}</p>`;
    if (part === 'notices') return notices(h, box, note);
    if (part === 'chats') return chats(h, box, note);
    return topics(h, box, note, esc);
  }

  /* 系统通知: GetMessageList?msgType=1, newest first, page by page. */
  async function notices(h, box, note) {
    const { request, esc, status, isCurrent } = h;
    let page = 1,
      rows = [],
      count = NaN;
    box.innerHTML = `<header class="msg-head"><h3>系统通知</h3><span id="msgUnread" class="msg-unread"></span></header>${note}<ul class="msg-list" id="msgNotices"></ul><div class="msg-more"><button type="button" id="msgMore" hidden>更多</button></div>`;
    request('/api/Message/GetUnreadCount', { params: { onlyTotal: true } })
      .then((data) => {
        const n = Number(
          typeof data === 'object' ? pick(data, 'Total', 'Count', 'UnReadCount', 'Unread') : data,
        );
        if (isCurrent() && Number.isFinite(n) && box.querySelector('#msgUnread'))
          box.querySelector('#msgUnread').textContent = n > 0 ? n + ' 条未读' : '没有未读';
      })
      .catch(() => {});
    async function more() {
      status('正在读取系统通知…');
      const data = await request('/api/Message/GetMessageList', {
        params: { msgType: 1, page, pagesize: 20 },
      });
      if (!isCurrent()) return;
      const batch = A.list(data);
      rows = rows.concat(batch);
      count = total(data);
      page++;
      const list = box.querySelector('#msgNotices');
      list.innerHTML = rows.length
        ? rows
            .map((r) => {
              const title = pick(r, 'Title', 'MessageTitle'),
                text = plain(pick(r, 'Content', 'Message', 'MessageContent'));
              return `<li class="${truthy(pick(r, 'IsRead')) || pick(r, 'IsRead') === '' ? '' : 'unread'}"><div class="msg-line"><b>${esc(title || '系统通知')}</b><time>${esc(when(pick(r, 'SendTime', 'AddTime', 'CreateTime', 'Time')))}</time></div>${text ? `<p>${esc(text)}</p>` : ''}</li>`;
            })
            .join('')
        : '<li class="empty-state">没有系统通知</li>';
      box.querySelector('#msgMore').hidden =
        !batch.length || (Number.isFinite(count) && rows.length >= count);
      status(
        rows.length ? '已读取 ' + rows.length + (Number.isFinite(count) ? ' / ' + count : '') + ' 条' : '',
      );
    }
    box.querySelector('#msgMore').onclick = () => more().catch((e) => status(e.message));
    await more();
  }

  /* 私信: the conversations (GetChatList), and one conversation (GetMessageListByOtherID). */
  async function chats(h, box, note) {
    const { request, esc, status, isCurrent, openPlayer } = h;
    status('正在读取私信…');
    const data = await request('/api/Message/GetChatList');
    if (!isCurrent()) return;
    const rows = A.list(data);
    const person = (r) => {
      const other = r.OtherUserInfo || {};
      return {
        id: Number(pick(r, 'OtherUserID') || pick(other, 'UserID', 'ID')),
        name:
          pick(other, 'UserName', 'NickName') || pick(r, 'OtherUserName', 'SenderUserName', 'ReceiverName'),
        face: A.mediaURL(pick(other, 'HeadimgURL', 'HeadImgUrl') || pick(r, 'SenderHeadimgURL')) || '',
      };
    };
    const unread = rows.reduce((a, r) => a + (Number(pick(r, 'UnReadCount', 'Unread')) || 0), 0);
    box.innerHTML = `<header class="msg-head"><h3>私信</h3><span class="msg-unread">${unread ? unread + ' 条未读' : rows.length ? '没有未读' : ''}</span></header>${note}<div class="msg-chats"><ul class="msg-list chat-list">${
      rows.length
        ? rows
            .map((r, i) => {
              const p = person(r),
                n = Number(pick(r, 'UnReadCount', 'Unread')) || 0;
              return `<li><button type="button" class="chat-row" data-chat="${i}">${p.face ? `<img src="${esc(p.face)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="chat-face"></span>'}<span class="chat-text"><b>${esc(p.name || '玩家 ' + (p.id || ''))}</b><small>${esc(plain(pick(r, 'Content', 'Message', 'LastMessage')).slice(0, 80))}</small></span><span class="chat-side"><time>${esc(when(pick(r, 'SendTime', 'AddTime', 'Time')))}</time>${n ? `<i class="badge">${n}</i>` : ''}</span></button></li>`;
            })
            .join('')
        : '<li class="empty-state">没有私信</li>'
    }</ul><section id="msgChat" class="msg-chat" hidden></section></div>`;
    status('');
    for (const b of box.querySelectorAll('[data-chat]'))
      b.onclick = async () => {
        const r = rows[+b.dataset.chat],
          p = person(r),
          pane = box.querySelector('#msgChat');
        for (const x of box.querySelectorAll('[data-chat]')) x.classList.toggle('active', x === b);
        pane.hidden = false;
        pane.innerHTML = `<header class="msg-head"><button type="button" class="chat-back" aria-label="返回会话列表">‹</button><h4>${esc(p.name || '玩家 ' + p.id)}</h4>${p.id ? '<button type="button" class="chat-profile">看主页</button>' : ''}</header><div class="empty-state">正在读取…</div>`;
        box.querySelector('.msg-chats').classList.add('open');
        pane.querySelector('.chat-back').onclick = () => {
          pane.hidden = true;
          box.querySelector('.msg-chats').classList.remove('open');
        };
        if (p.id) pane.querySelector('.chat-profile').onclick = () => openPlayer?.(p.id);
        try {
          const talk = A.list(
            await request('/api/Message/GetMessageListByOtherID', {
              params: { otherId: p.id, page: 1, pagesize: 50 },
            }),
          );
          if (!isCurrent()) return;
          const ordered = [...talk].sort(
            (a, b) =>
              new Date(String(pick(a, 'SendTime', 'AddTime')).replace(' ', 'T')) -
              new Date(String(pick(b, 'SendTime', 'AddTime')).replace(' ', 'T')),
          );
          pane.querySelector('.empty-state').outerHTML = `<ol class="chat-talk">${
            ordered
              .map((m) => {
                const mine =
                  truthy(pick(m, 'IsSender')) ||
                  (p.id && Number(pick(m, 'SenderID')) && Number(pick(m, 'SenderID')) !== p.id);
                return `<li class="${mine ? 'mine' : ''}"><p>${esc(plain(pick(m, 'Content', 'Message')))}</p><time>${esc(when(pick(m, 'SendTime', 'AddTime')))}</time></li>`;
              })
              .join('') || '<li class="empty-state">没有消息</li>'
          }</ol><p class="field-hint">回复请在官方 App 里进行。</p>`;
        } catch (e) {
          if (isCurrent()) pane.querySelector('.empty-state').textContent = e.message;
        }
      };
  }

  /* 话题圈: five boards (公告 / 日常 / 攻略 / 成绩 / 招新), a topic with its replies. */
  async function topics(h, box, note) {
    const { request, esc, status, isCurrent, openPlayer } = h;
    let board = 2,
      order = 1,
      page = 1,
      rows = [];
    box.innerHTML = `<header class="msg-head"><h3>话题圈</h3><span id="topicBulletin" class="msg-unread"></span></header>${note}<div class="topic-boards" role="tablist">${BOARDS.map(([v, n]) => `<button type="button" role="tab" data-board="${v}">${n}</button>`).join('')}</div><label class="field topic-order">排序<select id="topicOrder">${ORDERS.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></label><ul class="msg-list topic-list" id="topicList"></ul><div class="msg-more"><button type="button" id="topicMore" hidden>更多</button></div><section id="topicView" class="topic-view" hidden></section>`;
    request('/api/Topic/GetBulletinUnread')
      .then((data) => {
        const n = Number(
          typeof data === 'object' ? pick(data, 'Count', 'Total', 'UnReadCount', 'Unread') : data,
        );
        if (isCurrent() && n > 0 && box.querySelector('#topicBulletin'))
          box.querySelector('#topicBulletin').textContent = '公告 ' + n + ' 条未读';
      })
      .catch(() => {});
    const paint = () => {
      for (const b of box.querySelectorAll('[data-board]'))
        b.setAttribute('aria-selected', String(+b.dataset.board === board));
      box.querySelector('#topicList').innerHTML = rows.length
        ? rows
            .map(
              (r, i) =>
                `<li><button type="button" class="topic-row" data-topic="${i}"><span class="msg-line"><b>${truthy(pick(r, 'IsTop')) ? '<i class="tiny-tag">置顶</i> ' : ''}${esc(pick(r, 'Title') || plain(pick(r, 'Content')).slice(0, 40) || '（无标题）')}</b></span><small>${esc(pick(r, 'UserName', 'NickName', 'SenderUserName'))} · ${esc(when(pick(r, 'AddTime', 'CreateTime', 'SendTime', 'UpdateTime')))} · 回复 ${Number(pick(r, 'ReplyCount')) || 0} · 赞 ${Number(pick(r, 'LikeCount')) || 0}</small></button></li>`,
            )
            .join('')
        : '<li class="empty-state">这个板块还没有话题</li>';
      for (const b of box.querySelectorAll('[data-topic]'))
        b.onclick = () => openTopic(rows[+b.dataset.topic]);
    };
    async function load(reset) {
      if (reset) {
        page = 1;
        rows = [];
        box.querySelector('#topicView').hidden = true;
      }
      status('正在读取话题…');
      const data = await request('/api/Topic/GetTopicList', {
        params: { page, pagesize: 10, topictype: board, ordertype: order, sorttype: 0 },
      });
      if (!isCurrent()) return;
      const batch = A.list(data);
      rows = rows.concat(batch);
      page++;
      paint();
      const count = total(data);
      box.querySelector('#topicMore').hidden =
        batch.length < 10 || (Number.isFinite(count) && rows.length >= count);
      status('');
    }
    async function openTopic(r) {
      const id = Number(pick(r, 'TopicID', 'ID'));
      const view = box.querySelector('#topicView');
      view.hidden = false;
      view.innerHTML = `<header class="msg-head"><button type="button" class="chat-back" aria-label="返回话题列表">‹</button><h4>${esc(pick(r, 'Title') || '话题')}</h4></header><div class="empty-state">正在读取…</div>`;
      view.querySelector('.chat-back').onclick = () => (view.hidden = true);
      view.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
      try {
        const [topic, replies] = await Promise.all([
          request('/api/Topic/GetTopic', { params: { topicId: id } }).catch(() => r),
          request('/api/Topic/GetReplies', { params: { topicId: id, page: 1, pagesize: 20 } }).catch(
            () => [],
          ),
        ]);
        if (!isCurrent()) return;
        const t = topic && typeof topic === 'object' && !Array.isArray(topic) ? { ...r, ...topic } : r;
        const author = Number(pick(t, 'UserID', 'SenderID'));
        view.querySelector('.empty-state').outerHTML =
          `<article class="topic-body"><p class="topic-meta">${esc(pick(t, 'UserName', 'NickName', 'SenderUserName'))} · ${esc(when(pick(t, 'AddTime', 'CreateTime', 'SendTime')))}${author ? ' · <button type="button" class="link-button topic-author">看主页</button>' : ''}</p><p class="topic-text">${esc(plain(pick(t, 'Content')))}</p></article><h5>回复</h5><ul class="msg-list topic-replies">${
            A.list(replies)
              .map(
                (x) =>
                  `<li><div class="msg-line"><b>${esc(pick(x, 'UserName', 'NickName', 'SenderUserName') || '玩家')}</b><time>${esc(when(pick(x, 'AddTime', 'CreateTime', 'SendTime')))}</time></div><p>${esc(plain(pick(x, 'Content')))}</p></li>`,
              )
              .join('') || '<li class="empty-state">还没有回复</li>'
          }</ul>`;
        if (author) view.querySelector('.topic-author').onclick = () => openPlayer?.(author);
      } catch (e) {
        if (isCurrent()) view.querySelector('.empty-state').textContent = e.message;
      }
    }
    for (const b of box.querySelectorAll('[data-board]'))
      b.onclick = () => {
        board = +b.dataset.board;
        load(true).catch((e) => status(e.message));
      };
    box.querySelector('#topicOrder').onchange = (e) => {
      order = +e.target.value;
      load(true).catch((err) => status(err.message));
    };
    box.querySelector('#topicMore').onclick = () => load(false).catch((e) => status(e.message));
    await load(true);
  }

  /* 私信提醒: unread counts as badges on the 系统通知 / 私信 tabs (at most every 5 minutes). */
  let lastBadge = 0;
  async function badges(request, force = false) {
    if (!force && Date.now() - lastBadge < 300000) return;
    lastBadge = Date.now();
    try {
      const data = await request('/api/Message/GetUnreadCount', { params: { onlyTotal: false } });
      const num = (...keys) => Number(typeof data === 'object' ? pick(data, ...keys) : NaN);
      const sys = num('SysCount', 'SystemCount', 'Sys', 'System', 'MsgType1'),
        chat = num('ChatCount', 'PrivateCount', 'Chat', 'Private', 'MsgType2'),
        all = Number(typeof data === 'object' ? pick(data, 'Total', 'Count', 'UnReadCount') : data);
      const set = (key, n) => {
        const b = document.querySelector(`[data-account-tab="${key}"]`);
        if (!b) return;
        b.querySelector('.tab-badge')?.remove();
        if (n > 0) b.insertAdjacentHTML('beforeend', `<i class="tab-badge">${n > 99 ? '99+' : n}</i>`);
      };
      if (Number.isFinite(sys) || Number.isFinite(chat)) {
        set('notices', sys);
        set('chats', chat);
      } else if (Number.isFinite(all)) set('notices', all);
    } catch {}
  }

  root.DCAccountMessages = { render, badges, BOARDS, ORDERS, plain, when };
})(window);
