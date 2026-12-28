/* The page of another player as a popup over everything (6.8.0), like 「Ta的主页」 of the official app:
   public profile, best scores by the official categories, and the official actions: a private message, block
   or unblock, and a report with the official reasons. Every action asks first and goes to the official
   service only on confirmation. The official service does not show another player's power history
   (GetLvRatioHistory answers 不允许查看其它用户), and the phone number in its answer is never shown. */
'use strict';
(function (root) {
  const A = root.DCAccountCore;
  // musicIndex = position + 1, as in the official app.
  const TABS = ['最新', '国语', '粤语', '韩文', '欧美', '其他'];
  // The reasons of the official report page, with their order; 其它 needs a text.
  const REASONS = [
    '广告',
    '色情低俗',
    '政治敏感',
    '违法暴力',
    '侵犯公民个人信息',
    '欺诈骗钱',
    '与事实不符',
    '其它',
  ];
  const MESSAGE_MAX = 200,
    PAGE = 30;

  let layer = null,
    opened = 0;

  function close() {
    opened++;
    layer?.remove();
    layer = null;
    document.removeEventListener('keydown', onKey, true);
  }
  function onKey(event) {
    if (event.key !== 'Escape' || !layer) return;
    event.stopPropagation();
    if (layer.querySelector('.player-ask')) layer.querySelector('[data-player-cancel]')?.click();
    else close();
  }

  /* h: { request, esc, toast, me (own user id), openTeam(id) } */
  async function open(h, id) {
    id = Number(id);
    if (!(id > 0)) return;
    close();
    const run = ++opened,
      e = h.esc,
      current = () => run === opened && !!layer,
      cache = new Map();
    let info = null,
      coverController = null,
      tab = 0,
      shown = PAGE,
      busy = false;
    layer = document.createElement('div');
    layer.className = 'player-layer';
    layer.innerHTML = `<div class="player-panel" role="dialog" aria-modal="true" aria-label="玩家主页"><header class="player-bar"><b>玩家主页</b><small>ID ${id}</small><button type="button" class="player-close" data-player-close aria-label="关闭">×</button></header><div class="player-body"><p class="account-note">正在读取玩家资料…</p></div></div>`;
    document.body.append(layer);
    document.addEventListener('keydown', onKey, true);
    layer.onclick = (event) => {
      if (event.target === layer || event.target.closest('[data-player-close]')) close();
    };
    layer.querySelector('[data-player-close]').focus();
    const body = () => layer.querySelector('.player-body');
    try {
      info = await h.request('/api/User/GetInfo', { params: { getNationRank: true, userId: id } });
      if (!current()) return;
      if (!info || typeof info !== 'object' || Number(info.UserID) !== id)
        throw Error('官方未返回该玩家的资料');
    } catch (err) {
      if (current()) body().innerHTML = `<p class="account-note">资料读取未完成：${e(err.message)}</p>`;
      return;
    }
    const self = String(id) === String(h.me || '');
    const isPrivate = () => root.DCAccountPeople.privateProfile(info) || info.IsPrivate === true;

    function stats() {
      return root.DCAccountPeople.publicValues(info)
        .filter(([, v]) => v !== null && v !== undefined && v !== '')
        .map(([k, v]) => `<div><small>${e(k)}</small><b>${e(v)}</b></div>`)
        .join('');
    }
    function actions() {
      if (self) return '<p class="field-hint">这是你自己的账号。</p>';
      const blocked = !!info.IsInBlackList;
      // As the official app: no message to a private or blocked player.
      return `<div class="player-actions">${!isPrivate() && !blocked ? '<button type="button" data-player-act="message">✉ 私信</button>' : ''}<button type="button" data-player-act="block">${blocked ? '取消拉黑' : '拉黑'}</button><button type="button" data-player-act="report" class="danger-quiet">举报</button></div><div class="player-ask-slot"></div>`;
    }
    function draw() {
      if (!current()) return;
      const team = Number(info.TeamID) > 0;
      body().innerHTML = `<section class="player-head">${root.DCAccountPeople.portrait(info, e)}<div><h3>${e(info.UserName || '玩家 ' + id)}</h3><p>ID ${id}${info.CityName ? ' · ' + e(info.CityName) : ''}${info.IsInBlackList ? ' · <span class="player-flag">已拉黑</span>' : ''}</p>${team ? `<button type="button" class="link-button" data-player-team="${e(info.TeamID)}">战队：${e(info.TeamName || info.TeamID)}</button>` : ''}</div></section>${actions()}${
        isPrivate()
          ? '<p class="account-note">🔒 该玩家设置了资料保密，官方只返回了基本资料。</p>'
          : `<div class="account-metrics">${stats()}</div><section class="player-scores"><h4>最佳成绩</h4><div class="favorite-tabs" role="tablist">${TABS.map((name, i) => `<button type="button" role="tab" aria-selected="${i === tab}" class="${i === tab ? 'on' : ''}" data-player-tab="${i}">${name}</button>`).join('')}</div><div id="playerScores" class="player-score-list"></div></section><p class="field-hint">战力变化只有本人可以查看（官方不提供其他玩家的战力历史）。</p>`
      }`;
      bind();
      if (!isPrivate()) scores();
    }
    async function scores() {
      const box = layer?.querySelector('#playerScores'),
        at = tab;
      if (!box) return;
      if (!cache.has(at)) {
        box.innerHTML = '<p class="account-note">正在读取成绩…</p>';
        try {
          const data = await h.request('/api/User/GetMyRankNew', {
            params: { musicIndex: at + 1, userId: id },
          });
          // 6.18.9: one row per chart, newest first, drawn like the own best scores (cover, difficulty, time)
          cache.set(
            at,
            root.DCAccountRecords.bestRecords([A.list(data)]).sort((a, b) =>
              String(b.RecordTime || '').localeCompare(String(a.RecordTime || '')),
            ),
          );
        } catch (err) {
          if (current() && tab === at)
            box.innerHTML = `<p class="account-note">成绩读取未完成：${e(err.message)}</p>`;
          return;
        }
      }
      if (!current() || tab !== at || !layer.querySelector('#playerScores')) return;
      const list = cache.get(at),
        target = layer.querySelector('#playerScores');
      target.innerHTML = list.length
        ? `<p class="field-hint">${list.length} 条成绩 · ${new Set(list.map((r) => r.MusicID)).size} 首</p><div class="play-list player-best">${list
            .slice(0, shown)
            .map((row, i) => root.DCAccountRecords.bestRow(row, i, { esc: e }))
            .join(
              '',
            )}</div>${list.length > shown ? `<button type="button" data-player-more>再显示 ${Math.min(PAGE, list.length - shown)} 条</button>` : ''}`
        : '<p class="empty-state">无数据返回</p>';
      coverController?.abort();
      coverController = new AbortController();
      h.covers?.(
        list.slice(0, shown),
        (row, i) => root.DCAccountRecords.bestRow(row, i, { esc: e }),
        target.querySelector('.player-best'),
        coverController.signal,
      );
      const more = target.querySelector('[data-player-more]');
      if (more)
        more.onclick = () => {
          shown += PAGE;
          scores();
        };
    }
    function ask(html, confirm) {
      const slot = layer.querySelector('.player-ask-slot');
      slot.innerHTML = `<div class="player-ask" role="group">${html}<div class="button-row"><button type="button" data-player-cancel>取消</button><button type="button" class="primary" data-player-ok>确认</button></div><p class="player-ask-status" aria-live="polite"></p></div>`;
      const say = (text) => (slot.querySelector('.player-ask-status').textContent = text);
      slot.querySelector('[data-player-cancel]').onclick = () => (slot.innerHTML = '');
      slot.querySelector('[data-player-ok]').onclick = async (event) => {
        if (busy) return;
        const button = event.currentTarget;
        let done = false;
        busy = true;
        button.disabled = true;
        try {
          done = await confirm(say);
        } catch (err) {
          say(err.message);
        } finally {
          busy = false;
          if (button.isConnected) button.disabled = false;
        }
        if (done && current()) draw();
      };
      slot.querySelector('textarea, select, [data-player-ok]')?.focus();
    }
    function bind() {
      layer.querySelectorAll('[data-player-tab]').forEach((b) => {
        b.onclick = () => {
          tab = Number(b.dataset.playerTab);
          shown = PAGE;
          layer.querySelectorAll('[data-player-tab]').forEach((x) => {
            x.classList.toggle('on', x === b);
            x.setAttribute('aria-selected', String(x === b));
          });
          scores();
        };
      });
      const team = layer.querySelector('[data-player-team]');
      if (team)
        team.onclick = () => {
          const teamId = Number(team.dataset.playerTeam);
          close();
          h.openTeam?.(teamId);
        };
      layer.querySelectorAll('[data-player-act]').forEach((b) => {
        b.onclick = () => {
          const name = e(info.UserName || '玩家 ' + id);
          if (b.dataset.playerAct === 'message')
            ask(
              `<label class="field">发给 ${name} 的私信<textarea id="playerMessage" maxlength="${MESSAGE_MAX}" rows="3" placeholder="最多 ${MESSAGE_MAX} 字"></textarea></label>`,
              async (say) => {
                const text = layer.querySelector('#playerMessage').value.trim();
                if (!text) throw Error('请先写私信内容');
                await h.request('/api/Message/SendMessage', {
                  method: 'POST',
                  body: { ReceiverID: id, Content: text.slice(0, MESSAGE_MAX) },
                });
                h.toast?.('私信已发送');
                say('私信已发送');
                return true;
              },
            );
          else if (b.dataset.playerAct === 'block') {
            const blocked = !!info.IsInBlackList;
            ask(
              `<p>${blocked ? `取消拉黑 ${name}？` : `拉黑 ${name}？拉黑后对方不能再给你发私信，可以在这里或官方 App 的黑名单里取消。`}</p>`,
              async () => {
                await h.request('/api/User/OperateRelation', {
                  method: 'PUT',
                  params: { opType: blocked ? 2 : 1, otherUserIDs: id },
                });
                info.IsInBlackList = !blocked;
                h.toast?.(blocked ? '已取消拉黑' : '已拉黑');
                return true;
              },
            );
          } else
            ask(
              `<label class="field">举报 ${name} 的理由<select id="playerReason">${REASONS.map((r) => `<option>${r}</option>`).join('')}</select></label><label class="field" id="playerReasonTextWrap" hidden>说明<textarea id="playerReasonText" maxlength="${MESSAGE_MAX}" rows="2"></textarea></label><p class="field-hint">举报由官方处理，请如实选择理由。</p>`,
              async () => {
                const reason = layer.querySelector('#playerReason').value,
                  text = layer.querySelector('#playerReasonText').value.trim(),
                  content = reason === '其它' ? text : reason;
                if (!content) throw Error('选择“其它”时请写明理由');
                await h.request('/api/User/ReportUser', {
                  method: 'POST',
                  params: { userId: id, content: content.slice(0, MESSAGE_MAX) },
                });
                h.toast?.('举报已提交');
                return true;
              },
            );
          const reason = layer.querySelector('#playerReason');
          if (reason)
            reason.onchange = () =>
              (layer.querySelector('#playerReasonTextWrap').hidden = reason.value !== '其它');
        };
      });
    }
    draw();
  }

  root.DCAccountPlayer = { open, close, TABS, REASONS, isOpen: () => !!layer };
})(typeof window === 'undefined' ? globalThis : window);
