/* The account page: a full page over the workspace with its own navigation, plus the account
   picker that opens from the user button. Contents of a section are drawn by account.js. */
'use strict';
(function (root) {
  const $ = (id) => document.getElementById(id);
  // 6.16.0: 玩家 / 战队搜索 is official data; 收藏 and 订单 are the account's own; 我的发布 is 创作者中心.
  const SECTIONS = [
    [
      '我的',
      [
        ['overview', '概览', 'home'],
        ['recent', '最近游玩', 'clock'],
        ['scores', '最佳成绩', 'chart'],
        ['snapshots', '成绩截图', 'image'],
        ['team', '战队', 'team'],
        ['favorites', '收藏', 'heart'],
        ['orders', '订单', 'receipt'],
      ],
    ],
    // 6.18.7: as in the official app — 系统通知, 私信 and 话题圈 (read here; replying stays in the app).
    [
      '消息与社区',
      [
        ['notices', '系统通知', 'bell'],
        ['chats', '私信', 'mail'],
        ['topics', '话题圈', 'chat'],
      ],
    ],
    [
      '官方数据',
      [
        ['ranking', '排行榜', 'chart'],
        ['people', '玩家 / 战队搜索', 'search'],
      ],
    ],
    [
      '自制谱',
      [
        ['bag', '自制谱背包', 'bag'],
        ['shop', '自制谱商店', 'shop'],
        ['published', '创作者中心', 'upload'],
      ],
    ],
    [
      '装扮与设置',
      [
        ['resources', '道具 / 装扮', 'skin'],
        ['machine', '机台设置', 'settings'],
        ['info', '个人信息', 'user'],
      ],
    ],
  ];
  /* 6.15.0 游客查看: without an account only what the official service shows to everyone. */
  const GUEST_TABS = ['overview', 'ranking', 'shop'];
  const labels = Object.fromEntries(
    SECTIONS.flatMap(([, items]) => items.map(([key, label]) => [key, label])),
  );
  const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"></use></svg>`,
    until = (time) =>
      new Date(time).toLocaleString('zh-CN', {
        timeZone: 'Asia/Shanghai',
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });

  /* h: { esc, accounts(), portrait(), onSection(key), onScan(), onLogin(), onSwitch(key), onRemove(key),
          onClose(), legal() } */
  function create(h) {
    const e = h.esc;
    let view = '';
    const isOpen = () => !!$('accountPage') && !$('accountPage').hidden,
      phone = () => document.documentElement.dataset.device === 'phone';
    // 6.18.8: the kept copies first (DCAccountFaces, by user ID: shown offline and after the login ran out),
    // with the avatar frame around the large faces.
    const face = (user, size = '') => {
      const kept = (user?.id && root.DCAccountFaces?.get(user.id)) || {},
        src = kept.face || user?.avatar,
        // 6.18.19: the kept copy of the frame, else its official address (shown while online)
        frame = kept.frame || user?.frame || '',
        inner = `<span class="account-face ${size}">${src ? `<img src="${e(src)}" alt="" referrerpolicy="no-referrer">` : icon('user')}</span>`;
      return size === 'large' && frame
        ? `<span class="account-face-box">${inner}<img class="account-face-frame" src="${e(frame)}" alt="" aria-hidden="true" referrerpolicy="no-referrer"></span>`
        : inner;
    };

    /* The saved accounts as overlapping faces, the current one first, then an empty place with a plus. */
    function group() {
      const all = [...h.accounts()].sort((a, b) => !!b.active - !!a.active),
        rest = all.length - 3;
      return `<span class="account-group-faces">${all
        .slice(0, 3)
        .map((a) => face(a.user))
        .join(
          '',
        )}${rest > 0 ? `<span class="account-face more">+${rest}</span>` : ''}<span class="account-face empty">${icon('plus')}</span></span>`;
    }
    function build() {
      const page = document.createElement('section');
      page.id = 'accountPage';
      page.className = 'account-page';
      page.setAttribute('aria-label', '舞立方账号');
      page.innerHTML = `<header class="account-bar"><button id="accountBack" class="account-home" aria-label="返回主页">${icon('back')}<span id="accountBackText">返回主页</span></button><button id="accountSwitch" class="account-switch" aria-haspopup="dialog" title="切换账号"></button></header><div class="account-frame"><aside class="account-side"><div id="accountHero" class="account-hero"></div><button id="accountScan" class="primary account-scan-button">${icon('scan')}<span>扫码登录机台</span></button><nav class="account-tabs" aria-label="账号功能">${SECTIONS.map(
        ([title, items]) =>
          `<div class="account-tab-group"><h3>${title}</h3><div>${items.map(([key, label, name]) => `<button data-account-tab="${key}">${icon(name)}<span>${label}</span></button>`).join('')}</div></div>`,
      ).join(
        '',
      )}</nav><button id="accountLogout" class="danger-text">退出此账号</button></aside><div class="account-content"><header id="accountSectionHead" class="account-section-head"><nav class="account-crumbs" aria-label="位置"><button type="button" id="accountOverview" class="account-overview" aria-label="账号信息概览">${icon('home')}<span>账号信息概览</span></button><span id="accountCrumbSep" class="account-crumb-sep" aria-hidden="true">›</span><h2 id="accountTitle"></h2></nav></header><p id="accountMessage" class="account-message" role="status"></p><div id="accountLoading" class="account-loading" hidden><label id="accountLoadingText"></label><progress id="accountLoadProgress" max="1" value="0"></progress></div><div id="accountBody"></div><p class="account-footnote">第三方玩家工具，直接连接官方服务。只有点击保存、装备、机台显示或扫码登录才会提交操作；歌曲与编辑内容始终留在本机。<button id="accountLegal" class="text-button">法律与数据说明 ↗</button></p></div></div>`;
      document.body.append(page);
      // 6.18.17: ‹ 概览 goes straight to the overview from any section (switching accounts keeps the section
      // that was open; this is the way home); on the overview it leaves the page
      // 6.18.19: the bar always holds 返回 (leave the page), 概览 (this account's home) and 切换账号; a
      // section's own title sits inside the page's frame, under the bar.
      $('accountBack').onclick = hide;
      $('accountOverview').onclick = () => h.onSection('overview');
      $('accountSwitch').onclick = openPicker;
      $('accountScan').onclick = h.onScan;
      $('accountLegal').onclick = h.legal;
      $('accountLogout').onclick = () => {
        const account = h.accounts().find((a) => a.active);
        if (account) askRemove(account, () => h.onRemove(account.key));
      };
      page.querySelectorAll('[data-account-tab]').forEach((b) => {
        b.onclick = () => h.onSection(b.dataset.accountTab);
      });
      return page;
    }
    /* view: a section key, 'login' or 'scan' */
    function show(next) {
      const page = $('accountPage') || build(),
        moved = view !== next || page.hidden;
      view = next;
      page.hidden = false;
      document.documentElement.classList.add('account-open');
      page.dataset.view = next === 'overview' ? 'home' : ['login', 'scan'].includes(next) ? next : 'section';
      refresh();
      if (moved)
        for (const el of [page, page.querySelector('.account-frame'), page.querySelector('.account-content')])
          el.scrollTop = 0;
    }
    /* Everything outside the section body: name, avatar, active entry. */
    function refresh() {
      if (!$('accountPage')) return;
      const account = h.accounts().find((a) => a.active),
        user = account?.user;
      $('accountTitle').textContent =
        view === 'login' ? '登录舞立方账号' : view === 'scan' ? '扫码登录机台' : labels[view] || '';
      // Not the nickname: this opens the list of saved accounts, not the profile.
      // 6.18.19: the account being viewed (its face ringed), not the whole group
      $('accountSwitch').innerHTML =
        `<span class="account-switch-face">${face(user)}</span><span class="account-switch-label">${user ? '切换账号' : '选择账号'}</span>`;
      const usable = (!!user && !account.expired) || !!h.guest?.();
      // 6.18.24: 账号信息概览 opens the breadcrumb at the top left of the frame, level with the section's title
      // (on every page that has one, 扫码登录机台 included); the overview itself has no head
      $('accountOverview').hidden = !usable || view === 'login';
      $('accountCrumbSep').hidden = $('accountOverview').hidden;
      $('accountSectionHead').hidden = view === 'overview';
      const guest = !user && !!h.guest?.();
      $('accountHero').innerHTML = user
        ? `${h.portrait() || face(user, 'large')}<div><b>${e(user.name)}</b><small>ID ${e(user.id || '待读取')}</small><small>${account.expired ? '登录已过期' : '登录有效至 ' + until(account.expiresAt) + (account.renewable ? ' · 到期前自动续期' : '')}</small><button type="button" id="accountToken" class="account-token">Token 刷新与记录</button></div>`
        : `${face(null, 'large')}<div><b>游客</b><small>${guest ? '游客模式：只能查看官方公开数据（排行榜、自制谱商店与评论）' : '登录后可使用背包、成绩与机台功能'}</small>${guest ? '<button type="button" id="accountGuestLogin" class="account-token">登录账号</button>' : ''}</div>`;
      $('accountLogout').hidden = !user;
      $('accountScan').hidden = !user;
      $('accountPage').classList.toggle('guest-mode', guest);
      $('accountPage')
        .querySelectorAll('[data-account-tab]')
        .forEach((b) => (b.hidden = guest && !GUEST_TABS.includes(b.dataset.accountTab)));
      $('accountPage')
        .querySelectorAll('.account-tab-group')
        .forEach(
          (g) =>
            (g.hidden = ![...g.querySelectorAll('[data-account-tab]')].some(
              // On a phone 概览 is the page itself, not an entry: a guest's 我的 would be empty.
              (b) => !b.hidden && !(guest && phone() && b.dataset.accountTab === 'overview'),
            )),
        );
      if ($('accountGuestLogin')) $('accountGuestLogin').onclick = () => h.onLogin();
      if ($('accountToken')) $('accountToken').onclick = () => h.onToken?.();
      $('accountPage')
        .querySelectorAll('[data-account-tab]')
        .forEach((b) => b.classList.toggle('active', b.dataset.accountTab === view));
    }
    function hide() {
      closePicker();
      if (!isOpen()) return;
      $('accountPage').hidden = true;
      document.documentElement.classList.remove('account-open');
      $('accountBody').replaceChildren();
      h.onClose();
    }
    /* One step back: section → overview → workspace. Desktop and tablet keep the navigation in view,
       so there the first step already leaves. Returns false when nothing was open. */
    function back() {
      // Windows over the page close first: picture viewers, the power chart, a question.
      const over = document.querySelector('#snapshotViewer, .picture-viewer, #powerDialog, #accountConfirm');
      if (over) {
        if (typeof over.close === 'function') over.close();
        else over.remove();
        return true;
      }
      if ($('accountPicker')) {
        closePicker();
        return true;
      }
      if (!isOpen()) return false;
      const phone = document.documentElement.dataset.device === 'phone',
        usable = h.accounts().some((a) => a.active && !a.expired) || !!h.guest?.();
      if (view === 'scan' || (phone && view !== 'overview' && usable)) h.onSection('overview');
      else hide();
      return true;
    }
    // 6.18.16: the × on each account shows only after 管理账号 (kept while the picker repaints)
    let managing = false;
    function openPicker(keep = false) {
      const wasManaging = keep && managing;
      closePicker();
      managing = wasManaging;
      const layer = document.createElement('div'),
        rows = h.accounts();
      layer.id = 'accountPicker';
      layer.className = 'account-picker';
      // 6.16.0: without a network only 游客查看 opens (it says what cannot be read); a saved account or a
      // new login would only fail.
      const offline = !!root.DCNet && !root.DCNet.online();
      // 6.14.0: a window in the middle of the screen; each account says how its login stands.
      const state = (a) =>
        a.expired
          ? a.renewable
            ? '<span class="session-state warn">已过期 · 点击自动续期</span>'
            : '<span class="session-state bad">需要重新登录</span>'
          : `<span class="session-state ok">登录有效 · 至 ${e(until(a.expiresAt))}</span>`;
      layer.innerHTML = `<div class="account-picker-panel" role="dialog" aria-modal="true" aria-label="选择账号"><div class="account-picker-head"><h3>选择账号 <small>${rows.length ? rows.length + ' 个已保存' : '还没有登录'}</small></h3><button type="button" class="account-picker-close" id="accountPickerClose" aria-label="关闭">×</button></div><div class="account-picker-list">${rows.map((a) => `<div class="account-picker-row ${a.active ? 'active' : ''} ${a.expired ? 'expired' : ''}"><button data-account-open="${e(a.key)}" title="${offline ? '离线：需要联网才能使用账号' : e(a.user.name)}" ${offline ? 'disabled' : ''}>${face(a.user, 'large')}<b>${e(a.user.name)}</b>${a.active ? '<small>当前账号</small>' : ''}${offline ? '<span class="session-state bad">离线 · 需要联网</span>' : state(a)}</button><button class="account-remove" data-account-remove="${e(a.key)}" aria-label="移除 ${e(a.user.name)}" title="从本机移除" ${managing ? '' : 'hidden'}>×</button></div>`).join('')}<div class="account-picker-row guest-row"><button id="accountGuest" title="不登录，只看官方公开数据"><span class="account-face large guest">${icon('chart')}</span><b>游客查看</b><small>排行榜 · 商店 · 评论</small></button></div><div class="account-picker-row"><button id="accountAdd" title="${offline ? '离线：需要联网才能登录' : '登录' + (rows.length ? '另一个' : '') + '账号'}" ${offline ? 'disabled' : ''}><span class="account-face large empty">${icon('plus')}</span><b>${rows.length ? '添加账号' : '登录'}</b><small>扫码或短信</small></button></div></div>${offline ? '<p class="merge-warning account-offline">当前没有网络：已保存的账号和登录暂不可用，只能以游客身份进入。</p>' : ''}${rows.length ? `<div class="account-picker-manage"><button type="button" id="accountManage" class="${managing ? 'primary' : ''}" aria-pressed="${managing}">${managing ? '完成' : '管理账号'}</button>${managing ? '<small>点头像右上角的 × 从本机移除账号</small>' : ''}</div>` : ''}<p class="field-hint">点头像进入该账号的主页。每个账号的背包、成绩与设置各自独立；登录信息只保存在本机。“游客查看”不需要登录，只能看排行榜、自制谱商店和评论等官方公开数据。</p></div>`;
      document.body.append(layer);
      layer.onclick = (event) => {
        if (event.target === layer) closePicker();
      };
      $('accountPickerClose').onclick = closePicker;
      if ($('accountManage'))
        $('accountManage').onclick = () => {
          managing = !managing;
          openPicker(true);
          $('accountManage')?.focus();
        };
      $('accountGuest').onclick = () => {
        closePicker();
        h.onGuest?.();
      };
      $('accountAdd').onclick = () => {
        closePicker();
        h.onLogin();
      };
      layer.querySelectorAll('[data-account-open]').forEach((b) => {
        b.onclick = () => {
          closePicker();
          h.onSwitch(b.dataset.accountOpen);
        };
      });
      layer.querySelectorAll('[data-account-remove]').forEach((b) => {
        b.onclick = () => {
          const account = rows.find((a) => a.key === b.dataset.accountRemove);
          askRemove(account, () => {
            h.onRemove(account.key);
            if (h.accounts().length) openPicker(true);
            else closePicker();
          });
        };
      });
      if (!keep) layer.querySelector('button').focus();
      // 6.18.16: kept faces for accounts that have none yet (read with the current login)
      if (!keep) h.onPickerOpen?.();
    }
    // a newly kept face shows at once
    root.addEventListener?.('dc-account-faces', () => {
      if ($('accountPicker') && !$('accountConfirm')) openPicker(true);
    });
    // The picker follows the network while it is open.
    root.DCNet?.on(() => {
      if ($('accountPicker') && !$('accountConfirm')) openPicker(true);
    });
    function closePicker() {
      $('accountPicker')?.remove();
      $('accountConfirm')?.remove();
    }
    /* Removing an account is one tap away from switching, so it is asked first. */
    function askRemove(account, then) {
      $('accountConfirm')?.remove();
      const layer = document.createElement('div');
      layer.id = 'accountConfirm';
      layer.className = 'account-picker account-confirm';
      layer.innerHTML = `<div class="account-picker-panel" role="alertdialog" aria-modal="true" aria-labelledby="accountConfirmTitle" aria-describedby="accountConfirmText"><h3 id="accountConfirmTitle">退出并移除此账号？</h3><div class="account-confirm-who">${face(account.user, 'large')}<b>${e(account.user.name)}</b></div><p id="accountConfirmText" class="field-hint">只从本机删除登录信息，官方账号与成绩不受影响。之后需要重新扫码或短信登录。</p><div class="modal-actions"><button id="accountConfirmNo" type="button">取消</button><button id="accountConfirmYes" type="button" class="danger">退出并移除</button></div></div>`;
      document.body.append(layer);
      const close = () => layer.remove();
      layer.onclick = (event) => {
        if (event.target === layer) close();
      };
      $('accountConfirmNo').onclick = close;
      $('accountConfirmYes').onclick = () => {
        close();
        then();
      };
      $('accountConfirmNo').focus();
    }
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || $('modal')?.open || document.fullscreenElement) return;
      if (back()) event.preventDefault();
    });
    return { show, refresh, hide, back, openPicker, isOpen, group, view: () => view };
  }
  root.DCAccountPage = { create, labels, SECTIONS, GUEST_TABS };
})(typeof window === 'undefined' ? globalThis : window);
