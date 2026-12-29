/* The account center: official requests, per-account environments and the section contents.
   The page frame, login forms, machine login and record cards live in account-*.js. */
'use strict';
(function (root) {
  const A = root.DCAccountCore,
    R = root.DCAccountRecords,
    $ = (id) => document.getElementById(id);
  /* What one account has loaded and chosen. Each account has its own; nothing is shared between them. */
  const environment = () => ({
    tab: 'overview',
    cache: {},
    bagItems: [],
    machineSelection: [],
    bagPage: 1,
    bagQuery: '',
    bagAvailability: 'all',
    sortPrimary: 'expiry',
    sortSecondary: 'id',
    sortDir1: 'asc',
    sortDir2: 'asc',
    storePage: 1,
    storeTotal: 0,
    storeItems: [],
    dataPage: 1,
    shopFilter: {
      songName: '',
      songId: '',
      creatorId: '',
      good: '-1',
      tag: '',
      order: '1',
      direction: '2',
      show: 'all',
    },
  });
  const environments = new Map();
  let vault,
    page,
    login,
    scan,
    hooks,
    my = environment(),
    viewRun = 0,
    requestControllers = new Set(),
    pendingRequest = 0,
    enrichmentController = null,
    apiNext = 0,
    apiGate = Promise.resolve(),
    durationCache = new Map(),
    officialIds = new Set(), // songs known to have no page in the shop
    catalogueController = null,
    catalogueState = null,
    catalogueKey = '';
  const labels = root.DCAccountPage.labels;
  // 6.18.11: 30 cards a page (was 12) in the shop, the bag and the lists; the official shop accepts pagesize=30
  const PAGE_SIZE = A.PAGE_SIZE || 30;
  const detailQueue = new A.DetailQueue((id, signal) =>
    request('/api/MusicData/GetGoodsInfo', { auth: !!active(), params: { musicId: id }, signal }),
  );
  const catalogue = new A.CatalogueSearch((params, signal) =>
    request('/api/Goods/GetGoodsMusic', { params, auth: !!active(), signal }),
  );
  function stopCatalogue() {
    catalogueController?.abort();
    catalogueController = null;
  }
  function stopEnrichment() {
    enrichmentController?.abort();
    enrichmentController = null;
    if ($('accountLoading')) $('accountLoading').hidden = true;
  }
  function active() {
    return vault?.read();
  }
  /* 6.15.0 游客查看: no account in use, only the official public data (排行榜, browsing the shop). */
  let guestMode = false;
  // 6.16.0, checked against the official service without a token: rankings, the shop, its details,
  // ratings and comments answer; search, player and team pages, and every 我的 list refuse (401).
  const GUEST_INFO = {
      ranking: '歌曲、积分、全民星、段位与战队排行（本店排名需要登录）',
      shop: '浏览自制谱、查看详情、评分与评论（下载、购买、评论需要登录）',
    },
    GUEST_LOCKED =
      '玩家 / 战队搜索与主页、最近游玩、最佳成绩、成绩截图、战队、收藏、订单、自制谱背包、创作者中心、道具装扮、机台设置、个人信息、本店排名、谱包下载、购买、评分、评论与点赞。';
  const guest = () => guestMode && !active();
  function cancelViewReads() {
    for (const controller of requestControllers) if (controller.apiReadOnly) controller.abort();
  }
  function status(message) {
    if ($('accountMessage')) $('accountMessage').textContent = message;
  }
  /* Stops everything still running for the account on screen. */
  function stopWork() {
    login.stop();
    scan.stop();
    stopCatalogue();
    stopEnrichment();
    for (const c of requestControllers) c.abort();
    requestControllers.clear();
    viewRun++;
    root.DCPublicData?.leave();
    pendingRequest++;
  }
  /* Search results and details may differ per account, so the shared stores are emptied on a change. */
  function forgetShared() {
    catalogue.clear();
    catalogueState = null;
    catalogueKey = '';
    detailQueue.clear();
    durationCache.clear();
  }
  /* Puts the environment of the current account in place. */
  function enter() {
    stopWork();
    forgetShared();
    const key = vault.activeKey;
    if (!environments.has(key)) environments.set(key, environment());
    my = environments.get(key);
    updateButton();
  }
  function expire(key = vault.activeKey) {
    vault.expire(key);
    if (key !== vault.activeKey) return;
    environments.delete(key);
    enter();
    hooks?.toast('舞立方登录已过期，请重新登录');
    if (page.isOpen()) showLogin();
  }
  function updateButton() {
    page.refresh();
    if (!$('accountBtn')) return;
    // 6.14.0: one fixed name; how each login stands is shown in the account window, not on the button.
    const value = vault.list().find((a) => a.active),
      name = '官方账号管理';
    $('accountBtn').innerHTML = page.group() + `<span>${hooks.esc(name)}</span>`;
    $('accountBtn').title = '舞立方账号：切换、登录与账号功能';
    $('accountBtn').classList.toggle('signed-in', !!value && !value.expired);
  }
  /* Keeping the login (6.8.0): a login that ends within two days, or has ended, is renewed with its refresh
     token (grant_type=refresh_token at /token, as the official service answers it); a refused request is
     renewed once and sent again. The official app never renews; without a refresh token nothing changes. */
  const RENEW_BEFORE = 2 * 86400000;
  /* 6.13.0 刷新记录: every renewal (automatic or by hand) with its result and the new end dates, so the
     user can check that renewing works. Kept on this device per account, never with a token. */
  const TOKEN_LOG = 'dc-studio-token-log',
    TOKEN_LOG_MAX = 50;
  function tokenLog(key) {
    try {
      const all = JSON.parse(localStorage.getItem(TOKEN_LOG)) || {};
      return Array.isArray(all[key]) ? all[key] : [];
    } catch {
      return [];
    }
  }
  function noteRenewal(key, entry) {
    try {
      const all = JSON.parse(localStorage.getItem(TOKEN_LOG)) || {};
      all[key] = [{ at: Date.now(), ...entry }, ...(Array.isArray(all[key]) ? all[key] : [])].slice(
        0,
        TOKEN_LOG_MAX,
      );
      localStorage.setItem(TOKEN_LOG, JSON.stringify(all));
    } catch {}
  }
  /*
   * 6.18.3: one renewal at a time across all the tabs (and windows) of this site. A refresh token works once —
   * the answer brings a new one and the old one is void — and the official service keeps only the newest
   * per account, so two tabs renewing with the same token make one of them fail; that one then must not
   * drop the token the other has just saved. Renewals queue on a Web Lock (or, without one, a short-lived
   * mark in localStorage), and each reads the saved login again before it sends anything.
   */
  const RENEW_LOCK = 'dc-studio-token-renew',
    LOCK_STALE = 20000;
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));
  async function oneAtATime(job) {
    const locks = root.navigator?.locks;
    if (locks?.request) return locks.request(RENEW_LOCK, job);
    const mine = Math.random().toString(36).slice(2),
      held = () => {
        try {
          const v = JSON.parse(localStorage.getItem(RENEW_LOCK));
          return v && Date.now() - v.at < LOCK_STALE ? v : null;
        } catch {
          return null;
        }
      };
    for (let waited = 0; held() && held().id !== mine && waited < LOCK_STALE; waited += 250) await pause(250);
    try {
      localStorage.setItem(RENEW_LOCK, JSON.stringify({ id: mine, at: Date.now() }));
    } catch {}
    try {
      return await job();
    } finally {
      try {
        if (held()?.id === mine) localStorage.removeItem(RENEW_LOCK);
      } catch {}
    }
  }
  const REFUSED =
    '官方服务没有接受刷新令牌：这个账号可能已在别的设备、官方 App 或另一个页面重新登录或刷新过（每个账号只有最新的刷新令牌有效），需要重新登录';
  /*
   * 6.18.4 唯一刷新设备: since every renewal voids the refresh token everywhere else, renewing automatically is
   * up to the user, per account and per device — off unless this device is ticked as the one that renews.
   * Renewing by hand (立即刷新) always works.
   */
  const RENEW_HERE = 'dc-studio-renew-here';
  function renewsHere(key) {
    try {
      return !!(JSON.parse(localStorage.getItem(RENEW_HERE)) || {})[key];
    } catch {
      return false;
    }
  }
  function setRenewsHere(key, on) {
    try {
      const all = JSON.parse(localStorage.getItem(RENEW_HERE)) || {};
      if (on) all[key] = true;
      else delete all[key];
      localStorage.setItem(RENEW_HERE, JSON.stringify(all));
    } catch {}
  }
  let renewing = null;
  function keepLogin(force = false, how = 'auto') {
    const key = vault?.activeKey,
      renewal = key && vault.renewal(key);
    if (how !== 'manual' && key && !renewsHere(key)) return Promise.resolve(false);
    if (!renewal) {
      if (how === 'manual' && key)
        noteRenewal(key, { how, ok: false, error: '没有可用的刷新令牌，需要重新登录' });
      return Promise.resolve(false);
    }
    if (!force && vault.read() && renewal.expiresAt - Date.now() > RENEW_BEFORE)
      return Promise.resolve(false);
    renewing ||= oneAtATime(async () => {
      const before = {
        expiresAt: renewal.expiresAt,
        refreshExpiresAt: vault.find(key)?.refreshExpiresAt || 0,
      };
      // (what is saved now: another tab may have renewed while this one waited)
      vault.reload();
      const current = vault.renewal(key);
      if (!current) {
        if (how === 'manual')
          noteRenewal(key, { how, ok: false, before, error: '没有可用的刷新令牌，需要重新登录' });
        updateButton();
        return false;
      }
      if (current.refresh !== renewal.refresh || current.expiresAt > renewal.expiresAt + 1000) {
        if (how === 'manual')
          noteRenewal(key, {
            how,
            ok: true,
            before,
            expiresAt: current.expiresAt,
            refreshExpiresAt: vault.find(key)?.refreshExpiresAt || 0,
            note: '另一个页面刚刚已刷新',
          });
        updateButton();
        return true;
      }
      try {
        const data = await send('/token', {
          method: 'POST',
          auth: false,
          pending: true,
          body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: current.refresh }),
        });
        if (!data?.access_token) {
          // Refused. Drop the token only if it is still the one that was refused.
          vault.reload();
          const now = vault.renewal(key);
          if (now && now.refresh !== current.refresh) {
            updateButton();
            return true;
          }
          vault.dropRefresh(key);
          noteRenewal(key, { how, ok: false, before, error: REFUSED });
          updateButton();
          return false;
        }
        if (vault.activeKey !== key) return false;
        // The same account keeps its place (and its key) even if the answer leaves out the user id.
        const saved = vault.save({ userId: vault.find(key)?.user.id, ...data });
        // 6.15.0: what the official answer said, as it came (no token), so varying lifetimes can be seen.
        const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
        noteRenewal(saved.key, {
          how,
          ok: true,
          before,
          expiresAt: saved.expiresAt,
          refreshExpiresAt: saved.refreshExpiresAt || 0,
          official: {
            expiresIn: num(data.expires_in),
            refreshMinutes: num(data.refreshTokenExpriesIn ?? data.refreshTokenExpiresIn),
            expires: typeof data['.expires'] === 'string' ? data['.expires'].slice(0, 60) : '',
          },
        });
        updateButton();
        return true;
      } catch (e) {
        noteRenewal(key, { how, ok: false, before, error: String(e?.message || e).slice(0, 200) });
        return false;
      }
    }).finally(() => {
      renewing = null;
    });
    return renewing;
  }
  /** 官方账号管理 → Token 刷新: the dates of the login, 立即刷新, and the history of renewals. */
  function tokenPanel() {
    const key = vault.activeKey,
      item = key && vault.find(key);
    if (!item) return;
    const e = hooks.esc,
      time = (ms) => (ms ? new Date(ms).toLocaleString() : '—'),
      left = (ms) => {
        const d = (ms - Date.now()) / 86400000;
        return ms
          ? d > 0
            ? '（剩 ' + (d >= 1 ? d.toFixed(1) + ' 天' : Math.max(1, Math.round(d * 24)) + ' 小时') + '）'
            : '（已过期）'
          : '';
      },
      rows = tokenLog(key),
      days = (d) => (d >= 1 ? +d.toFixed(2) + ' 天' : +(d * 24).toFixed(1) + ' 小时');
    hooks.openModal(
      hooks.header('Token 刷新') +
        `<div class="modal-content token-panel"><dl class="token-dates"><dt>登录令牌有效至</dt><dd>${item.token ? e(time(item.expiresAt) + left(item.expiresAt)) : '已过期'}</dd><dt>刷新令牌有效至</dt><dd>${item.refresh ? e(time(item.refreshExpiresAt) + left(item.refreshExpiresAt)) : '没有（需要重新登录才能续期）'}</dd></dl><p class="field-hint">刷新会用刷新令牌向官方服务换一个新的登录令牌和一个新的刷新令牌，有效期从刷新时算起，以官方每次返回的为准：实测并不固定（出现过 7 天、15 天、30 天），每条记录下面列出官方返回的原值。手动刷新可能让有效期比原来更短；勾选下面的选项后，到期前两天内会自动刷新。每个账号只有最新的刷新令牌有效：在别的设备、官方 App 或另一个浏览器重新登录或刷新后，这里的刷新令牌会作废，需要重新登录。记录只保存在本机，不含令牌本身。</p><label class="check-row token-renew-here"><input type="checkbox" id="tokenRenewHere" ${renewsHere(key) ? 'checked' : ''}> 将此设备作为唯一刷新登录的设备（到期前自动刷新）</label><p class="field-hint">不勾选时这台设备不会自动刷新，只在你点“立即刷新”时刷新。同一个账号只在一台设备上勾选：别处一刷新，这里的刷新令牌就会作废。</p><div class="modal-actions"><button type="button" id="tokenRenew" class="primary" ${item.refresh ? '' : 'disabled'}>立即刷新</button></div><h4>刷新记录 <small>${rows.length ? '最近 ' + rows.length + ' 次' : ''}</small></h4>${
          rows.length
            ? `<ol class="token-log">${rows
                .map(
                  (r) =>
                    `<li class="${r.ok ? 'ok' : 'bad'}"><b>${r.ok ? '成功' : '失败'} · ${r.how === 'manual' ? '手动' : '自动'}</b><small>${e(time(r.at))}</small>${
                      r.ok
                        ? `<span>登录令牌有效至 ${e(time(r.expiresAt))}${r.before?.expiresAt ? '（原 ' + e(time(r.before.expiresAt)) + '）' : ''}</span><span>刷新令牌有效至 ${e(time(r.refreshExpiresAt))}</span>${r.note ? `<span>${e(r.note)}</span>` : ''}${r.official ? `<span class="token-official">官方返回：登录令牌 ${r.official.expiresIn === null ? '未给出' : e(r.official.expiresIn + ' 秒（' + days(r.official.expiresIn / 86400) + '）')} · 刷新令牌 ${r.official.refreshMinutes === null ? '未给出' : e(r.official.refreshMinutes + ' 分钟（' + days(r.official.refreshMinutes / 1440) + '）')}</span>` : ''}`
                        : `<span>${e(r.error || '')}</span>`
                    }</li>`,
                )
                .join('')}</ol>`
            : '<p class="field-hint">还没有刷新记录。</p>'
        }</div>`,
    );
    $('tokenRenewHere').onchange = () => {
      setRenewsHere(key, $('tokenRenewHere').checked);
      hooks.toast(
        $('tokenRenewHere').checked ? '这台设备会在到期前自动刷新登录' : '这台设备不再自动刷新登录',
      );
      if ($('tokenRenewHere').checked) keepLogin();
    };
    $('tokenRenew').onclick = async () => {
      $('tokenRenew').disabled = true;
      $('tokenRenew').textContent = '正在刷新…';
      const ok = await keepLogin(true, 'manual');
      hooks.toast(ok ? '已刷新登录令牌' : '刷新未成功，详见刷新记录');
      tokenPanel();
    };
  }
  /* 6.18.8: the avatar and frame kept on this device by user ID, for the account picker offline. */
  function rememberFace(info) {
    if (!info?.UserID) return;
    root.DCAccountFaces?.remember(
      info.UserID,
      A.mediaURL(info.HeadimgURL || info.HeadImgUrl) || '',
      A.mediaURL(info.HeadimgBoxPath) || '',
    ).catch(() => {});
  }
  /* 6.18.16: each saved account's latest avatar and frame, kept even for the ones not opened lately: read
     (public profile, with the current login) when the picker opens, at most every 6 hours per account. */
  let facesRunning = false;
  async function keepAllFaces() {
    const F = root.DCAccountFaces;
    if (!F || facesRunning || !active() || (root.DCNet && !root.DCNet.online())) return;
    facesRunning = true;
    try {
      await F.load();
      for (const a of vault.state.list) {
        const id = Number(a.user?.id) || 0;
        if (!id || Date.now() - F.checked(id) < 6 * 3600e3) continue;
        try {
          const info = await request('/api/User/GetInfo', { params: { userId: id } });
          if (Number(info?.UserID) !== id) continue;
          vault.updateUser(info, a.key);
          await F.remember(
            id,
            A.mediaURL(info.HeadimgURL || info.HeadImgUrl) || '',
            A.mediaURL(info.HeadimgBoxPath) || '',
          );
        } catch {}
      }
    } finally {
      facesRunning = false;
    }
  }
  async function request(path, options = {}) {
    const auth = options.auth !== false;
    if (auth) await keepLogin();
    try {
      return await send(path, options);
    } catch (e) {
      if (!e.renewable) throw e;
      if (vault.activeKey === e.key && (await keepLogin(true))) return send(path, options);
      expire(e.key);
      throw Error('登录已失效，请重新登录');
    }
  }
  async function send(path, { method = 'GET', params, body, auth = true, pending = false, signal } = {}) {
    // /Music/GetMusicList is the official song list the favourites are picked from (6.8.0).
    if (!/^\/(?:token$|api\/[A-Za-z0-9/_]+$|Music\/GetMusicList$)/.test(path)) throw Error('接口路径无效');
    const account = active();
    if (auth && !account) {
      throw Error('请先登录舞立方账号');
    }
    const controller = new AbortController(),
      cancel = () => controller.abort();
    if (signal?.aborted) controller.abort();
    signal?.addEventListener('abort', cancel, { once: true });
    controller.apiReadOnly = method === 'GET';
    requestControllers.add(controller);
    const timeout = setTimeout(() => controller.abort(), 20000);
    const url = new URL(A.BASE + path);
    if (params) for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    const headers = { Accept: 'application/json' };
    if (auth) headers.Authorization = 'bearer ' + account.token;
    if (body instanceof URLSearchParams) headers['Content-Type'] = 'application/x-www-form-urlencoded';
    else if (body !== undefined) headers['Content-Type'] = 'application/json';
    const previous = apiGate;
    let releaseSlot;
    apiGate = new Promise((resolve) => (releaseSlot = resolve));
    try {
      await previous;
      if (controller.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, apiNext - Date.now())));
      if (controller.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      apiNext = Date.now() + 400;
      const response = await fetch(url.href, {
        method,
        headers,
        body: body === undefined ? undefined : body instanceof URLSearchParams ? body : JSON.stringify(body),
        mode: 'cors',
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
      });
      const text = await response.text();
      let data = text;
      try {
        data = text ? JSON.parse(A.exactIds(text)) : null;
      } catch {}
      if ((response.status === 401 || data?.error === 'invalid_token') && !pending) {
        const refused = Error('登录已失效，请重新登录');
        if (auth) Object.assign(refused, { renewable: true, key: account.key });
        throw refused;
      }
      if (
        pending &&
        [400, 401].includes(response.status) &&
        ['invalid_client', 'authorization_pending', 'invalid_grant', undefined].includes(data?.error)
      )
        return null;
      if (!response.ok || data?.error) {
        const reason =
          typeof data === 'object' ? data?.Message || data?.message || data?.error_description || '' : '';
        throw Error(String(reason || '官方接口返回 ' + response.status).slice(0, 220));
      }
      if (controller.signal.aborted || (auth && account.key !== vault.activeKey))
        throw new DOMException('Account changed', 'AbortError');
      return data;
    } catch (e) {
      if (e.name === 'AbortError') throw Error('请求已取消或超时，可重试');
      if (e instanceof TypeError) throw Error('无法连接官方接口；请检查网络或跨域限制后重试');
      throw e;
    } finally {
      releaseSlot();
      clearTimeout(timeout);
      requestControllers.delete(controller);
      signal?.removeEventListener('abort', cancel);
    }
  }
  function content() {
    return $('accountBody');
  }
  async function loginSuccess(data) {
    guestMode = false;
    const account = vault.save(data);
    environments.delete(account.key);
    enter();
    if (!account.persisted) hooks.toast('浏览器阻止了登录缓存，当前登录只保留至页面关闭');
    const loginView = viewRun;
    try {
      const info = await request('/api/User/GetInfo', {
        params: { getNationRank: true, isSpeedNew: true, userId: account.user.id || 0 },
      });
      my.cache.profile = info;
      vault.updateUser(info, account.key);
      rememberFace(info);
    } catch (e) {
      hooks.toast('已登录，但账号资料暂未读取：' + e.message);
    }
    updateButton();
    if (loginView === viewRun && page.isOpen()) go('overview');
  }
  function showLogin() {
    stopWork();
    page.show('login');
    status('');
    login.show(vault.expired);
  }
  /* A new login must not run inside another account's environment. */
  async function addAccount() {
    if (!(await reachable())) return;
    guestMode = false;
    vault.switchTo('');
    enter();
    showLogin();
  }
  function go(section) {
    stopWork();
    my.tab = section;
    render();
  }
  /** A player's page as a popup over the account page (6.8.0), from a comment or the player search. */
  function openPlayer(id) {
    if (!root.DCAccountPlayer) {
      my.peopleStart = { type: 'player', id: Number(id) };
      go('people');
      return;
    }
    root.DCAccountPlayer.open(
      {
        request,
        esc: hooks.esc,
        toast: hooks.toast,
        me: active()?.user?.id,
        covers: (rows, view, box, signal) => coverInto(rows, view, box, signal).catch(() => {}),
        openTeam(teamId) {
          my.peopleStart = { type: 'team', id: Number(teamId) };
          go('people');
        },
      },
      id,
    );
  }
  function showScan() {
    if (!requireAccount()) return;
    stopWork();
    page.show('scan');
    status('');
    scan.show();
  }
  /* 6.16.0: an account opens only when the official service answers; otherwise the picker stays. */
  /* 6.18.21: only “offline” is decided before the page opens (at once); whether the official service answers is
     checked in the background — waiting for it (up to 5 s) with the picker already closed looked like the
     app had frozen after 添加账号 / choosing an account. */
  async function reachable() {
    if (!root.DCNet) return true;
    if (!root.DCNet.online()) {
      hooks.toast('当前没有网络，账号暂不可用；可以用游客身份查看');
      page.openPicker();
      return false;
    }
    root.DCNet.reach(A.BASE + '/', 5000)
      .then((ok) => ok || hooks.toast('无法连接舞立方官方服务，请检查网络后重试'))
      .catch(() => {});
    return true;
  }
  async function switchAccount(key) {
    if (!(await reachable())) return;
    guestMode = false;
    if (key !== vault.activeKey) {
      vault.switchTo(key);
      enter();
    }
    if (!active()) await keepLogin();
    if (active()) go(my.tab);
    else showLogin();
  }
  function removeAccount(key) {
    if (!key) return;
    const current = key === vault.activeKey,
      id = vault.find(key)?.user?.id;
    vault.remove(key);
    // the kept avatar goes too, unless another saved login is the same person
    if (id && !vault.state.list.some((x) => x.user.id === id)) root.DCAccountFaces?.forget(id);
    environments.delete(key);
    if (!current) {
      updateButton();
      return;
    }
    enter();
    hooks.toast('已退出并从本机移除该账号；歌曲与模板保留');
    page.hide();
  }
  function requireAccount() {
    if (active()) return true;
    if (guest()) {
      status('游客模式不支持此功能，请先登录账号');
      return false;
    }
    showLogin();
    status(vault.expired ? '登录已到期，请重新登录' : '此功能需要登录舞立方账号');
    return false;
  }
  async function render() {
    stopCatalogue();
    stopEnrichment();
    cancelViewReads();
    const run = ++viewRun;
    page.show(my.tab);
    status('');
    if (guest() && my.tab === 'overview') {
      guestHome();
      return;
    }
    if (guest() && !['shop', 'ranking'].includes(my.tab)) {
      content().innerHTML =
        '<p class="empty-state guest-blocked">游客模式不支持（这部分官方数据需要登录才能读取）。</p>';
      return;
    }
    if (!['shop', 'ranking'].includes(my.tab) && !requireAccount()) return;
    content().innerHTML = '<div class="empty-state">正在连接官方服务…</div>';
    try {
      // 6.15.0: the official rankings, for an account (with 本店排名) or a guest.
      if (my.tab === 'ranking') {
        const box = document.createElement('div');
        box.className = 'account-ranking';
        content().replaceChildren(box);
        root.DCPublicData.render(box, {
          signed: active() ? (path, params, signal) => request(path, { params, signal }) : null,
          openPlayer: active() ? openPlayer : null,
        });
        return;
      }
      if (my.tab === 'shop') {
        renderShop();
        return;
      }
      if (my.tab === 'bag') {
        await loadBag();
        if (run !== viewRun) return;
        renderBag();
        return;
      }
      if (['overview', 'machine', 'info'].includes(my.tab)) {
        await profile(run, my.tab);
        return;
      }
      if (my.tab === 'scores') {
        await bestScores();
        return;
      }
      if (my.tab === 'recent') {
        await recentPlays(run);
        return;
      }
      if (my.tab === 'snapshots') {
        await root.DCAccountSnapshots.render({
          request,
          esc: hooks.esc,
          body: content,
          status,
          cache: my.cache,
          save: hooks.saveImage,
          isCurrent: () => run === viewRun && !!content(),
        });
        return;
      }
      if (my.tab === 'resources') {
        await resources(run);
        return;
      }
      root.DCAccountMessages?.badges(request);
      if (['notices', 'chats', 'topics'].includes(my.tab)) {
        await root.DCAccountMessages.render({
          part: my.tab,
          request,
          openPlayer,
          me: () => active()?.user?.id,
          // 6.18.9: a 系统通知 leads to its topic or custom chart, as in the official app
          openTopic: (topicId) => {
            my.topicStart = Number(topicId);
            go('topics');
          },
          topicStart: () => {
            const id = my.topicStart;
            my.topicStart = null;
            return id;
          },
          openMusic: (musicId) => musicDetail({ MusicID: Number(musicId) }),
          esc: hooks.esc,
          body: content,
          status,
          isCurrent: () => run === viewRun && !!content(),
        });
        return;
      }
      if (my.tab === 'people') {
        const start = my.peopleStart;
        my.peopleStart = null;
        await root.DCAccountPeople.render({
          start,
          openPlayer,
          request,
          esc: hooks.esc,
          body: content,
          status,
          isCurrent: () => run === viewRun && !!content(),
        });
        return;
      }
      const paths = {
          favorites: '/api/User/GetMyFavoriteMusic',
          published: '/api/MusicData/GetMyPublishMusic',
          orders: '/api/User/GetMyOrders',
          team: '/api/Team/GetTeamInfo',
        },
        params =
          my.tab === 'published'
            ? { page: 1, pagesize: 100 }
            : my.tab === 'orders'
              ? { status: 0, page: 1, pagesize: 100 }
              : my.tab === 'team'
                ? { teamId: 0 }
                : undefined,
        data = await request(paths[my.tab], { params });
      if (run !== viewRun) return;
      my.cache[my.tab] = data;
      renderDataView(data, my.tab);
    } catch (err) {
      if (run !== viewRun) return;
      content().innerHTML =
        '<div class="empty-state"><h4>暂时无法读取</h4><p>' +
        hooks.esc(err.message) +
        '</p><button id="accountRetry">重试</button></div>';
      if ($('accountRetry')) $('accountRetry').onclick = render;
      status(err.message);
    }
  }
  function profile(run, part) {
    return root.DCAccountProfile.render({
      part,
      request,
      active,
      cache: my.cache,
      body: content,
      status,
      esc: hooks.esc,
      bestAll: allBest,
      isCurrent: () => run === viewRun && !!content(),
      updateUser: (info) => {
        vault.updateUser(info);
        rememberFace(info);
        updateButton();
      },
      refresh: render,
    });
  }
  async function loadBag(force = false) {
    if (my.cache.bag && !force) return;
    const collected = [];
    let page = 1,
      total = Infinity;
    while (collected.length < total && page <= 100) {
      const data = await request('/api/User/GetMyBagMusic', { params: { page, pagesize: 100 } }),
        batch = A.list(data);
      collected.push(...batch);
      total = Number(data?.RecordCount) || collected.length;
      if (batch.length < 100) break;
      page++;
      status('正在读取背包 ' + collected.length + ' / ' + total);
    }
    if (page > 100) throw Error('背包超过 10000 项，当前未载入完整列表');
    my.machineSelection = A.list(await request('/api/User/GetMyMusicForSelect'));
    my.bagItems = A.mergeSelection(collected, my.machineSelection);
    my.cache.bag = true;
  }
  function renderBag() {
    content().innerHTML = `<div class="account-list-heading"><div><h4>自制谱背包 <span>${my.bagItems.length}</span></h4><p>有效期、机台显示与下架状态取自官方；已下架资源仍可尝试导出备份。只在机台列表里、官方没给有效期的谱面按永久显示。</p></div><button id="bagRefresh">刷新背包</button></div><div class="bag-filters"><label class="bag-search">搜索<input id="bagQuery" placeholder="曲名 / 歌曲 ID / 谱师" value="${hooks.esc(my.bagQuery)}"></label><label>只看<select id="bagAvailability"><option value="all">全部谱面</option><option value="listed">商店仍在售的</option><option value="unlisted">商店已下架的</option><option value="unknown">官方没说明是否在售的</option></select></label><div class="bag-sort"><label>先按<select id="bagSort1">${sortOptions(my.sortPrimary)}</select></label><select id="bagDir1" aria-label="先按的顺序"></select></div><div class="bag-sort"><label>相同时再按<select id="bagSort2">${sortOptions(my.sortSecondary)}</select></label><select id="bagDir2" aria-label="再按的顺序"></select></div></div><div id="bagCards" class="music-cards compact-song-cards"></div>`;
    $('bagAvailability').value = my.bagAvailability;
    $('bagAvailability').onchange = (e) => {
      my.bagAvailability = e.target.value;
      my.bagPage = 1;
      drawBag();
    };
    // the two orders say what comes first for the chosen key
    const dirs = () => {
      for (const [sel, key, dir] of [
        ['bagDir1', 'bagSort1', my.sortDir1],
        ['bagDir2', 'bagSort2', my.sortDir2],
      ]) {
        const [up, down] = SORT_WORDS[$(key).value] || SORT_WORDS.id;
        $(sel).innerHTML = `<option value="asc">${up}</option><option value="desc">${down}</option>`;
        $(sel).value = dir;
      }
    };
    dirs();
    $('bagQuery').oninput = (e) => {
      my.bagQuery = e.target.value;
      my.bagPage = 1;
      drawBag();
    };
    for (const id of ['bagSort1', 'bagSort2', 'bagDir1', 'bagDir2'])
      $(id).onchange = () => {
        my.sortPrimary = $('bagSort1').value;
        my.sortSecondary = $('bagSort2').value;
        my.sortDir1 = $('bagDir1').value;
        my.sortDir2 = $('bagDir2').value;
        dirs();
        drawBag();
      };
    $('bagRefresh').onclick = async () => {
      delete my.cache.bag;
      detailQueue.clear();
      render();
    };
    drawBag();
  }
  // asc / desc of A.sortItems in words, per key
  const SORT_WORDS = {
    expiry: ['先到期的在前', '后到期的在前（永久最前）'],
    id: ['歌曲 ID 从小到大', '歌曲 ID 从大到小'],
    name: ['曲名 A → Z（拼音）', '曲名 Z → A（拼音）'],
    level: ['最高难度从低到高', '最高难度从高到低'],
    selected: ['机台显示的在前', '机台隐藏的在前'],
  };
  function sortOptions(selected) {
    return [
      ['expiry', '有效期'],
      ['id', 'ID'],
      ['name', '曲名（拼音）'],
      ['level', '最高难度'],
      ['selected', '机台显示 / 隐藏'],
    ]
      .map(([key, label]) => `<option value="${key}" ${selected === key ? 'selected' : ''}>${label}</option>`)
      .join('');
  }
  function pager(id, page, total) {
    return `<div class="shop-pagination"><button id="${id}Prev" ${page === 1 ? 'disabled' : ''}>← 上页</button><span>第 ${page} / ${Math.max(1, Math.ceil(total / PAGE_SIZE))} 页 · 共 ${total} 首</span><button id="${id}Next" ${page * PAGE_SIZE >= total ? 'disabled' : ''}>下页 →</button></div>`;
  }
  function drawBag() {
    stopEnrichment();
    const query = my.bagQuery.toLowerCase(),
      all = A.sortItems(
        my.bagItems.filter(
          (i) =>
            (A.name(i) + ' ' + A.musicId(i) + ' ' + (i.OwnerName || '')).toLowerCase().includes(query) &&
            (my.bagAvailability === 'all' || A.availability(i) === my.bagAvailability),
        ),
        my.sortPrimary,
        my.sortSecondary,
        { primary: my.sortDir1, secondary: my.sortDir2 },
      );
    my.bagPage = Math.min(my.bagPage, Math.max(1, Math.ceil(all.length / PAGE_SIZE)));
    const items = all.slice((my.bagPage - 1) * PAGE_SIZE, my.bagPage * PAGE_SIZE);
    $('bagCards').innerHTML = items.length
      ? items.map((item, index) => card(item, index, 'bag')).join('')
      : '<p class="empty-state">没有匹配的自制谱</p>';
    let nav = $('bagPaging');
    if (!nav) {
      nav = document.createElement('div');
      nav.id = 'bagPaging';
      $('bagCards').after(nav);
    }
    nav.innerHTML = pager('bag', my.bagPage, all.length);
    $('bagPrev').onclick = () => {
      my.bagPage--;
      drawBag();
    };
    $('bagNext').onclick = () => {
      my.bagPage++;
      drawBag();
    };
    bindCards($('bagCards'), items, 'bag');
    hydrateCards(items, 'bag', 'bagCards');
  }
  function artwork(item) {
    const e = hooks.esc,
      m = { ...A.mediaInfo(item) },
      id = A.musicId(item),
      O = root.DCOfficialCovers;
    // 6.18.11: custom charts' cover and title picture from this device when kept (keepArt below)
    if (O?.known && id && Number(item.OwnerType) !== 1) {
      m.cover = O.known(id, 'cover', m.cover) || m.cover;
      m.title = O.known(id, 'title', m.title) || m.title;
    }
    return `<div class="song-art"><div class="song-hex">${m.cover ? `<img class="song-cover" src="${e(m.cover)}" referrerpolicy="no-referrer" loading="lazy" alt="${e(A.name(item))} 曲绘">` : '<span>♫</span>'}</div>${m.title ? `<img class="song-title-art" src="${e(m.title)}" referrerpolicy="no-referrer" loading="lazy" alt="${e(A.name(item))} 标题图">` : ''}</div>`;
  }
  /** Keeps the shown custom charts' covers and title pictures on this device (官方曲绘缓存's time). */
  function keepArt(items) {
    const O = root.DCOfficialCovers;
    if (!O?.art) return;
    for (const item of items) {
      const id = A.musicId(item),
        m = A.mediaInfo(item);
      if (!id || Number(item.OwnerType) === 1) continue;
      if (m.cover && !/^blob:/.test(m.cover)) O.art(id, 'cover', m.cover).catch(() => {});
      if (m.title && !/^blob:/.test(m.title)) O.art(id, 'title', m.title).catch(() => {});
    }
  }
  function difficultyTags(item) {
    return (
      A.difficulties(item)
        .map((d) => `<b class="${d.mode === 'show' ? 'show-level' : ''}">${hooks.esc(d.text)}</b>`)
        .join('') || '<span>难度待读取</span>'
    );
  }
  function card(item, index, kind) {
    const e = hooks.esc,
      id = A.musicId(item),
      expire = A.expiry(item);
    return `<article class="music-card" data-card-index="${index}"><div class="music-art-wrap">${artwork(item)}<span class="jacket-badge ${expire.expired ? 'expired' : kind === 'bag' && expire.soon ? 'expiring' : ''}">${kind === 'bag' ? e(expire.text) : e(item.IsGood ? '精选' : '自制谱')}</span></div><div class="music-card-body">${item.__directLoad ? '<p class="account-note">商品信息未确认 · 可尝试按 ID 加载官方文件</p>' : ''}${A.availability(item) === 'unlisted' ? '<span class="availability unlisted">已下架 · 可尝试备份</span>' : ''}<small>#${id || '—'} · ${e(item.OwnerName || item.Creator || '作者待确认')}</small><h5 title="${e(A.name(item))}">${e(A.name(item))}</h5><div class="music-levels">${difficultyTags(item)}</div><div class="song-facts"><span>◷ ${e(A.durationText(item))}</span><span>${e(A.priceText(item))}</span></div>${item.__detailError ? '<p class="metadata-error">' + e(item.__detailError) + '</p>' : ''}<div class="music-card-actions"><button data-music-detail="${index}">详情 / 加载</button>${kind === 'bag' ? `<button type="button" class="machine-switch" role="switch" aria-checked="${item.Selected === true}" data-machine-toggle="${index}" ${item.Selected === undefined ? 'disabled title="官方机台列表里没有这首"' : `title="${item.Selected === true ? '机台上显示，点击隐藏' : '机台上隐藏，点击显示'}"`}><i aria-hidden="true"></i><span>机台${item.Selected === true ? '显示' : '隐藏'}</span></button>` : ''}</div></div></article>`;
  }
  function readDuration(item, signal) {
    const url = A.mediaInfo(item).audio;
    if (!url || signal.aborted) return Promise.resolve(null);
    if (durationCache.has(url)) return Promise.resolve(durationCache.get(url));
    return new Promise((resolve) => {
      const audio = new Audio();
      let ended = false;
      const finish = (value) => {
          if (ended) return;
          ended = true;
          clearTimeout(timer);
          signal.removeEventListener('abort', cancel);
          audio.onloadedmetadata = audio.onerror = null;
          audio.removeAttribute('src');
          audio.load();
          if (value !== null) {
            durationCache.set(url, value);
            while (durationCache.size > 160) durationCache.delete(durationCache.keys().next().value);
          }
          resolve(value);
        },
        cancel = () => finish(null),
        timer = setTimeout(() => finish(null), 6000);
      audio.preload = 'metadata';
      audio.crossOrigin = 'anonymous';
      audio.onloadedmetadata = () => finish(Number.isFinite(audio.duration) ? audio.duration : null);
      audio.onerror = () => finish(null);
      signal.addEventListener('abort', cancel, { once: true });
      audio.src = url;
      audio.load();
    });
  }
  async function hydrateCards(items, kind, containerId) {
    stopEnrichment();
    const controller = (enrichmentController = new AbortController()),
      run = viewRun,
      signal = controller.signal;
    let done = 0,
      fail = 0;
    const loading = $('accountLoading');
    if (!loading) return;
    loading.hidden = !items.length;
    const update = () => {
      if (signal.aborted) return;
      $('accountLoadingText').textContent =
        `补全本页曲绘 / 等级 / 时长 ${done} / ${items.length}${fail ? ' · ' + fail + ' 项待重试' : ''}（逐首读取，间隔至少 400ms）`;
      $('accountLoadProgress').max = Math.max(1, items.length);
      $('accountLoadProgress').value = done;
    };
    update();
    for (const [index, item] of items.entries()) {
      if (signal.aborted || run !== viewRun || !$(containerId)) break;
      try {
        const id = A.musicId(item);
        if (id) {
          const info = await detailQueue.get(id, { signal });
          Object.assign(item, A.mergeMetadata(item, info), { MusicID: id });
        }
        const duration = await readDuration(item, signal);
        if (duration !== null) item.__duration = duration;
        delete item.__detailError;
      } catch (err) {
        if (signal.aborted) break;
        fail++;
        item.__detailError = '部分资料未加载，可点详情重试';
      }
      if (signal.aborted || run !== viewRun || !$(containerId)) break;
      const old = $(containerId).querySelector(`[data-card-index="${index}"]`);
      if (old) {
        swapCard(old, card(item, index, kind));
        bindCards($(containerId), items, kind);
      }
      done++;
      update();
    }
    if (enrichmentController === controller) enrichmentController = null;
  }
  /* Puts a newly drawn card in the place of an old one. Pictures already on screen are carried over, and a
     different picture is loaded first; a new <img> would leave a hole in the card until it has loaded. */
  function swapCard(old, html) {
    const box = document.createElement('template');
    box.innerHTML = html.trim();
    const next = box.content.firstElementChild;
    for (const kind of ['song-cover', 'song-title-art']) {
      const before = old.querySelector('img.' + kind),
        after = next.querySelector('img.' + kind);
      if (!before || !after) continue;
      const url = after.getAttribute('src');
      if (before.getAttribute('src') !== url) {
        const loader = new Image();
        loader.referrerPolicy = 'no-referrer';
        loader.onload = () => before.setAttribute('src', url);
        loader.src = url;
      }
      after.replaceWith(before);
    }
    old.replaceWith(next);
    return next;
  }
  function bindCards(container, items, kind) {
    container.querySelectorAll('.song-title-art').forEach(
      (img) =>
        (img.onerror = () => {
          img.hidden = true;
        }),
    );
    keepArt(items);
    container
      .querySelectorAll('[data-music-detail]')
      .forEach((b) => (b.onclick = () => musicDetail(items[+b.dataset.musicDetail])));
    container.querySelectorAll('[data-machine-toggle]').forEach(
      (b) =>
        (b.onclick = async () => {
          const item = items[+b.dataset.machineToggle],
            next = item.Selected !== true;
          b.disabled = true;
          try {
            my.machineSelection = A.list(await request('/api/User/GetMyMusicForSelect'));
            const ids = A.selectMusic(my.machineSelection, A.musicId(item), next);
            await request('/api/User/SaveMyMusicSelection', { method: 'POST', body: ids });
            my.machineSelection = my.machineSelection.map((i) => ({
              ...i,
              Selected: ids.includes(A.musicId(i)),
            }));
            my.bagItems = A.mergeSelection(my.bagItems, my.machineSelection);
            drawBag();
            status('机台显示已更新，下次机台读取时生效');
          } catch (e) {
            status(e.message);
            b.disabled = false;
          }
        }),
    );
  }
  function renderShop() {
    const e = hooks.esc;
    content().innerHTML = `<form id="shopForm" class="shop-filters"><label class="field">歌曲名<input id="shopName" placeholder="支持空格 / 外国语 / 纯数字曲名" value="${e(my.shopFilter.songName)}"></label><label class="field">歌曲 ID<input id="shopSongId" inputmode="numeric" placeholder="精确歌曲 ID" value="${e(my.shopFilter.songId)}"></label><label class="field">谱师 ID<input id="shopCreatorId" inputmode="numeric" placeholder="精确谱师账号编号" value="${e(my.shopFilter.creatorId)}"></label><select id="shopGood" aria-label="精选筛选"><option value="-1">所有（默认）</option><option value="1">精选</option></select><select id="shopShow" aria-label="谱面模式"><option value="all">全部模式</option><option value="show">仅含秀谱</option></select><input id="shopTag" placeholder="标签" value="${e(my.shopFilter.tag)}" aria-label="商店标签"><select id="shopOrder" aria-label="商店排序"><option value="1">时间（默认）</option><option value="3">价格</option><option value="2">热度</option><option value="5">谱面评分</option></select><select id="shopDirection" aria-label="排序方向"><option value="2">降序（默认）</option><option value="1">升序</option></select><div class="button-row"><button type="submit" class="primary">搜索</button><button type="button" id="shopRefresh">刷新</button></div></form><p class="account-note">指定歌曲 ID 时优先按 ID 精确查询，忽略曲名和谱师等筛选；商品信息缺失但官方返回匹配 ID 的谱面文件与有效时间参数时，可尝试加载。未输入 ID 时可组合筛选。歌曲名始终按文字搜索，包含空格、外国语或纯数字时会分页检索官方目录再匹配。谱师 ID 按官方作者编号校验，逐页读取，不会把同号歌曲当作者。完整检索每次最多读取 50 页，可停止或继续；只在全部读取后标记完整。</p><div class="button-row"><button id="shopStop" hidden>停止检索</button><button id="shopContinue" hidden>继续完整检索</button><button id="shopFull">完整曲名 / 谱师检索</button></div><div id="shopCards" class="music-cards compact-song-cards"></div><div class="shop-pagination"><button id="shopPrev">← 上页</button><span id="shopPageLabel"></span><button id="shopNext">下页 →</button></div>`;
    $('shopGood').value = my.shopFilter.good;
    $('shopShow').value = my.shopFilter.show;
    $('shopOrder').value = my.shopFilter.order;
    $('shopDirection').value = my.shopFilter.direction;
    const collect = () => ({
      songName: $('shopName').value.trim(),
      songId: $('shopSongId').value.trim(),
      creatorId: $('shopCreatorId').value.trim(),
      good: $('shopGood').value,
      show: $('shopShow').value,
      tag: $('shopTag').value.trim(),
      order: $('shopOrder').value,
      direction: $('shopDirection').value,
    });
    $('shopForm').onsubmit = (event) => {
      event.preventDefault();
      my.shopFilter = collect();
      my.storePage = 1;
      loadShop(true);
    };
    $('shopRefresh').onclick = () => {
      my.shopFilter = collect();
      detailQueue.clear();
      catalogue.clear();
      catalogueState = null;
      my.storePage = 1;
      loadShop(true);
    };
    $('shopStop').onclick = () => stopCatalogue();
    $('shopContinue').onclick = () => loadShop(true);
    $('shopFull').onclick = () => {
      my.shopFilter = { ...collect(), full: true };
      my.storePage = 1;
      loadShop(true);
    };
    $('shopPrev').onclick = () => {
      my.storePage = Math.max(1, my.storePage - 1);
      loadShop();
    };
    $('shopNext').onclick = () => {
      my.storePage++;
      loadShop();
    };
    loadShop();
  }
  async function loadShop(scan = false) {
    stopEnrichment();
    stopCatalogue();
    const run = ++pendingRequest,
      view = viewRun,
      controller = new AbortController();
    catalogueController = controller;
    if (!$('shopCards')) return;
    $('shopCards').innerHTML = '<p class="empty-state">正在读取商店…</p>';
    $('shopPrev').disabled = true;
    $('shopNext').disabled = true;
    $('shopContinue').hidden = true;
    let plan,
      incomplete = false,
      idReport = [];
    const valid = () => run === pendingRequest && view === viewRun && !!$('shopCards');
    const show = () => {
      if (!valid()) return;
      $('shopCards').innerHTML = my.storeItems.length
        ? my.storeItems.map((item, i) => card(item, i, 'shop')).join('')
        : '<p class="empty-state">' +
          (plan.kind === 'id'
            ? '未取得可加载的谱面；歌曲可能不存在、已删除或当前账号不可见。'
            : '没有当前条件下的已确认自制谱结果') +
          '</p>';
      if (plan.kind === 'id')
        $('shopCards').insertAdjacentHTML(
          'beforeend',
          '<section class="account-note"><b>ID 查询诊断</b><ul>' +
            idReport.map((line) => '<li>' + hooks.esc(line) + '</li>').join('') +
            '</ul><p>未取得文件不等于已删除。过期、已删除背包记录或历史购买记录是否仍可见由官方决定。</p></section>',
        );
      bindCards($('shopCards'), my.storeItems, 'shop');
      $('shopPageLabel').textContent =
        plan.kind === 'id'
          ? `歌曲 ID ${plan.id} · ${my.storeTotal} 项`
          : plan.kind === 'catalogue'
            ? `第 ${my.storePage} 页 · 已匹配 ${my.storeTotal} 项 · 已检索 ${catalogueState.loaded}/${Number.isFinite(catalogueState.total) ? catalogueState.total : '未知'} ${incomplete ? '（尚未完整，可继续）' : '（完整）'}`
            : `第 ${my.storePage} 页 · 官方返回 ${my.storeTotal} 项`;
      $('shopPrev').disabled = plan.kind === 'id' || my.storePage === 1;
      $('shopNext').disabled =
        plan.kind === 'id' || my.storeItems.length < PAGE_SIZE || my.storePage * PAGE_SIZE >= my.storeTotal;
      $('shopContinue').hidden = plan.kind !== 'catalogue' || !incomplete;
      $('shopContinue').disabled = !!catalogueState?.atLimit;
      hydrateCards(my.storeItems, 'shop', 'shopCards');
    };
    try {
      plan = A.shopQueryPlan({ ...my.shopFilter, page: my.storePage });
      if (plan.kind === 'catalogue') {
        const key = JSON.stringify({ ...my.shopFilter, page: 0 });
        $('shopStop').hidden = false;
        if (scan || !catalogueState || key !== catalogueKey) {
          catalogueKey = key;
          try {
            catalogueState = await catalogue.search(plan, {
              signal: controller.signal,
              progress: (p) => {
                if (!valid()) return;
                $('accountLoading').hidden = false;
                $('accountLoadingText').textContent =
                  `检索官方目录 ${p.loaded} / ${Number.isFinite(p.total) ? p.total : '未知'}，匹配 ${p.matched} 首；每次最多 50 页`;
                $('accountLoadProgress').max =
                  Number.isFinite(p.total) && p.total > 0 ? p.total : Math.max(1, p.loaded);
                $('accountLoadProgress').value = p.loaded;
              },
            });
          } catch (err) {
            if (!controller.signal.aborted) throw err;
            catalogueState = {
              items: [...catalogue.entries.values()].filter((row) => A.shopMatches(row, plan)),
              loaded: catalogue.entries.size,
              total: catalogue.total,
              complete: catalogue.complete,
            };
            status('检索已停止；已读取的结果保留，可继续。');
          }
        }
        if (!valid()) return;
        my.storeTotal = catalogueState.items.length;
        my.storePage = Math.min(my.storePage, Math.max(1, Math.ceil(my.storeTotal / PAGE_SIZE)));
        my.storeItems = catalogueState.items.slice((my.storePage - 1) * PAGE_SIZE, my.storePage * PAGE_SIZE);
        incomplete = !catalogueState.complete;
      } else {
        const data = await request(plan.path, {
          auth: !!active(),
          params: plan.params,
          signal: controller.signal,
        });
        if (!valid()) return;
        if (plan.kind === 'id') {
          const resolved = await A.resolveShopId(data, plan.id, {
            request,
            signal: controller.signal,
            loggedIn: !!active(),
          });
          if (!valid()) return;
          idReport = resolved.report;
          my.storeItems = resolved.item ? [resolved.item] : [];
          my.storeTotal = my.storeItems.length;
        } else {
          my.storeItems = A.list(data).filter((item) => A.shopMatches(item, plan));
          my.storeTotal = Number(data?.RecordCount) || 0;
          if (!my.storeItems.length && plan.songName) {
            my.shopFilter.full = true;
            return loadShop(true);
          }
        }
      }
      show();
    } catch (err) {
      if (!valid()) return;
      $('shopCards').innerHTML = '<p class="empty-state">' + hooks.esc(err.message) + '</p>';
      $('shopPageLabel').textContent = '查询未完成；网络失败不等于没有歌曲';
      status(err.message);
    } finally {
      if (valid()) $('shopStop').hidden = true;
      if (catalogueController === controller) catalogueController = null;
    }
  }
  async function musicDetail(item) {
    const id = A.musicId(item);
    if (!id) {
      status('此条目没有有效 MusicID');
      return;
    }
    stopEnrichment();
    const run = ++viewRun;
    status('正在读取谱包详情…');
    try {
      let info = await detailQueue.get(id, { force: true });
      if (item.__recordSource && !A.directPackage(info, id)) {
        const record = A.directPackage(item, id);
        if (record) info = record;
      }
      if (run !== viewRun) return;
      if (A.musicId(info) !== id || (!A.isGoods(info) && !(item.__directLoad && A.directPackage(info, id))))
        throw Error(
          '官方未返回该 ID 的有效自制谱商品；可能是官谱共享 ID、已删除或暂不可用，不能确认属于自制谱',
        );
      const e = hooks.esc,
        support = A.packageSupport(info),
        supported = support.classic;
      content().innerHTML = `<button id="musicBack">← 返回${labels[my.tab]}</button><div class="music-detail">${artwork(info)}<div><small>#${id} · ${e(info.OwnerName || '')}</small><h4>${e(A.name(info))}</h4><p>${e(info.GoodsIntro || '暂无简介')}</p><div class="music-levels">${difficultyTags(info)}</div><p>${e(info.BPM)} BPM · 首音符 ${e(info.BeginSeconds)} 秒 · 可读经典谱 ${supported.length} 份</p><p>${e(A.priceText(info))} · ${e(A.durationText(info))}</p></div></div><p class="account-note">${item.__directLoad ? e(A.availability(info) === 'unlisted' ? '已下架 · 按 ID 尝试加载官方文件。' : '上架状态未确认 · 按 ID 尝试加载官方文件。') : ''}${e(support.reason || '经典谱可以转换并编辑；秀谱部分需单独保存。')}</p><div class="button-row"><button id="musicLoad" class="primary" ${!supported.length && !support.show.length ? 'disabled title="' + e(support.reason) + '"' : ''}>加载全部谱面 · ZIP / 编辑预览</button></div><details class="resource-troubleshoot"><summary>官方原文件 / 读取失败排查</summary><p>必要的 TXT / SV 失败会停止载入；曲绘或音频失败会保留谱面并报告缺失。可从下列官方地址下载文件后在本地补充；不通过第三方代理绕过跨域或权限。</p><ul>${(
        info.ListFile || []
      )
        .map((file) => {
          const url = A.mediaURL(file.Url);
          return url
            ? `<li><a href="${e(url)}" target="_blank" rel="noopener noreferrer">槽位 ${e(file.MusicLev)} · ${{ 1: '谱面 TXT', 2: '音频', 3: '曲绘', 4: '标题图', 5: '变速 SV' }[file.FileType] || '资源'} ↗</a></li>`
            : '';
        })
        .join(
          '',
        )}</ul></details><section id="musicBuy" class="music-buy"></section><p class="field-hint">仅转换接口返回的文件；转换后的原生 ZIP 及媒体保存在本机，不上传你的编辑修改。账号有效期不会改变谱面作者的使用要求。</p><progress id="musicLoadProgress" max="1" value="0" hidden></progress><section id="musicFeedback" class="music-feedback"></section>`;
      status('');
      // 6.16.0: the official ratings and comments are public, so a guest reads them too (without
      // a token); rating, writing, likes and player pages stay with a login.
      root.DCAccountFeedback.render({
        box: $('musicFeedback'),
        musicId: id,
        info,
        userId: active()?.user?.id || '',
        request: active() ? request : (path, options = {}) => request(path, { ...options, auth: false }),
        esc: hooks.esc,
        status,
        openPlayer,
        isCurrent: () => run === viewRun,
      });
      if (active() && root.DCAccountBuy)
        root.DCAccountBuy.render({
          box: $('musicBuy'),
          musicId: id,
          name: A.name(info),
          userId: active()?.user?.id || '',
          request,
          esc: hooks.esc,
          status,
          isCurrent: () => run === viewRun,
        });
      else if (!active())
        $('musicBuy').innerHTML =
          '<p class="field-hint guest-off">购买：游客模式不支持（登录后可购买）。</p>';
      if (!active()) {
        $('musicLoad').disabled = true;
        $('musicLoad').title = '游客模式不支持：官方只在登录后提供谱包文件';
        $('musicLoad').textContent = '加载全部谱面 · 游客模式不支持';
      }
      $('musicBack').onclick = render;
      const durationController = (enrichmentController = new AbortController());
      readDuration(info, durationController.signal).then((n) => {
        if (n !== null && run === viewRun) {
          info.__duration = n;
          status('歌曲时长 ' + A.durationText(info) + ' · 等级来自最新官方详情');
        }
      });
      $('musicLoad').onclick = async () => {
        if (!requireAccount()) return;
        if (!hooks.canEdit()) return;
        $('musicLoad').disabled = true;
        $('musicLoadProgress').hidden = false;
        status('正在读取 TXT / SV 与媒体并转换…');
        const controller = new AbortController();
        controller.apiReadOnly = true;
        requestControllers.add(controller);
        const timeout = setTimeout(() => controller.abort(), 120000);
        try {
          const result = await root.DCOnlinePackage.make(
            info,
            (url, context) => fetchResource(url, { ...context, signal: controller.signal }),
            (p) => {
              if ($('musicLoadProgress')) $('musicLoadProgress').value = p;
            },
          );
          if (!active() || run !== viewRun) throw Error('账号或页面已变化，已取消载入');
          const filename = DCProject.fileName(result.song.title) + '-' + DCProject.timestamp() + '.zip';
          const added = await hooks.loadPackage(result.blob, filename, {
            title: result.song.title,
            owner: info.OwnerName || '',
            musicId: id,
          });
          if (added === -1) {
            status('已取消载入');
            return;
          }
          if (!added) throw Error('没有歌曲成功载入');
          page.hide();
          hooks.onLoaded?.();
          if (result.warnings.length) {
            hooks.toast('谱面已载入，媒体缺失详情见报告');
            const links = [
              ...(info.ListFile || [])
                .filter((f) => [2, 3, 4].includes(+f.FileType))
                .map((f) => ({
                  url: A.mediaURL(f.Url),
                  label:
                    { 2: '歌曲音频', 3: '曲绘（背景图）', 4: '标题图' }[+f.FileType] +
                    ' · 槽位 ' +
                    f.MusicLev,
                })),
              { url: A.mediaURL(info.PicPath), label: '备用曲绘（PicPath）' },
              { url: A.mediaURL(info.ResourcePath), label: '备用曲绘（ResourcePath）' },
            ].filter((f) => f.url);
            hooks.openModal(
              hooks.header('媒体载入报告') +
                '<div class="modal-content"><p>谱面已加入歌曲库。以下媒体未能读取，因此未包含在本次载入的谱包中：</p><ul>' +
                result.warnings.map((w) => '<li>' + e(w) + '</li>').join('') +
                '</ul><p>曲绘指歌曲背景图；标题图指秀谱使用的标题图片。未列出的媒体没有本次读取错误。官方服务器若不允许跨域读取，可下载对应原文件后本地补充。</p><details><summary>官方媒体原文件下载地址</summary><ul>' +
                links
                  .map(
                    (f) =>
                      '<li><a target="_blank" rel="noopener noreferrer" href="' +
                      e(f.url) +
                      '">' +
                      e(f.label) +
                      ' ↗</a></li>',
                  )
                  .join('') +
                '</ul></details></div>',
              true,
            );
          } else hooks.toast('已转换为原生 ZIP 并加入歌曲库');
        } catch (err) {
          if (run === viewRun)
            status('载入失败：' + (err.name === 'AbortError' ? '请求已取消或超时' : err.message));
        } finally {
          clearTimeout(timeout);
          requestControllers.delete(controller);
          if ($('musicLoad')) $('musicLoad').disabled = !supported.length && !support.show.length;
        }
      };
    } catch (err) {
      status(err.message);
    }
  }

  /* 最近游玩: the last thirty plays, always the whole list. */
  async function recentPlays(run) {
    const rows = A.list(await request('/api/User/GetLastPlay')).slice(0, 30);
    if (run !== viewRun) return;
    // 6.18.24: one page — 上次游玩 first, then the last thirty plays under their own heading
    content().innerHTML = `<div id="lastPlay"></div><div class="account-list-heading recent-heading"><h4>最近 ${rows.length} 次游玩</h4><button id="listRefresh">刷新</button></div>${R.recentSummary(rows)}<div id="recordRows" class="play-list"></div>`;
    $('listRefresh').onclick = render;
    $('recordRows').innerHTML =
      rows.map((row, i) => R.playRow(row, i, { esc: hooks.esc })).join('') ||
      '<p class="empty-state">还没有游玩记录</p>';
    fillCovers(rows, (row, i) => R.playRow(row, i, { esc: hooks.esc }));
    // 6.18.17 上次游玩: the official 玩家游戏参数详情 for the last machine, kept in step while this page is open
    const newest = (list) => String(list[0]?.RecordTime || '') + ':' + list.length;
    const drawLast = async (list) => {
      const session = R.lastSession(list);
      if (!session) return;
      let items = [];
      if (session.machine && session.machine !== '0')
        items = await request('/api/ReplyTextItem/GetAllList', {
          params: { machineId: session.machine, gold: '' },
        }).catch(() => []);
      if (run !== viewRun || !$('lastPlay')) return;
      $('lastPlay').innerHTML = R.lastPlayCard(session, items, { esc: hooks.esc });
      synced();
    };
    const synced = () => {
      if ($('lastPlaySync'))
        $('lastPlaySync').textContent = '已同步 ' + new Date().toLocaleTimeString('zh-CN', { hour12: false });
    };
    drawLast(rows).catch(() => {});
    const seen = newest(rows);
    const timer = setInterval(async () => {
      if (run !== viewRun || !$('lastPlay')) return clearInterval(timer);
      if (document.hidden) return;
      try {
        const now = A.list(await request('/api/User/GetLastPlay')).slice(0, 30);
        if (run !== viewRun) return clearInterval(timer);
        if (newest(now) !== seen) {
          clearInterval(timer);
          recentPlays(run).catch(() => {}); // new plays: the whole list again
        } else await drawLast(now);
      } catch {}
    }, 60000);
  }
  /* 最佳成绩 (6.6.0): one row per song and difficulty. Every condition is free; 不限 leaves it out. */
  const BEST_SORTS = [
    ['time', '达成时间'],
    ['percent', '完成度'],
    ['level', '等级'],
    ['tier', '难度'],
    ['score', '得分'],
    ['rank', '全国排名'],
  ];
  /** Best scores of all six song groups, merged; kept for this account until 刷新. */
  async function allBest(progress = () => {}) {
    if (my.cache.bestAll) return my.cache.bestAll;
    const groups = [];
    for (let i = 1; i <= R.SONG_GROUPS.length; i++) {
      progress('正在读取最佳成绩 · ' + R.SONG_GROUPS[i - 1] + '（' + i + ' / ' + R.SONG_GROUPS.length + '）');
      groups.push(
        A.list(await request('/api/User/GetMyRankNew', { params: { musicIndex: i, machineType: 0 } })),
      );
    }
    return (my.cache.bestAll = R.bestRecords(groups));
  }
  async function bestScores() {
    const f = (my.bestFilter ||= {
        group: 'all',
        owner: '',
        tier: '',
        old: '',
        kind: '',
        result: '',
        min: '',
        max: '',
        sort: 'time',
        desc: true,
        query: '',
      }),
      opt = (list, value) =>
        list
          .map(
            ([v, name]) =>
              `<option value="${v}" ${String(v) === String(value) ? 'selected' : ''}>${name}</option>`,
          )
          .join(''),
      any = [['', '不限']];
    content().innerHTML = `<form id="scoreForm" class="score-tools best-tools"><div class="best-filters"><label>曲库<select id="scoreGroup">${opt([['all', '全部'], ...R.SONG_GROUPS.map((n, i) => [String(i + 1), n])], f.group)}</select></label><label>来源<select id="scoreOwner">${opt([...any, ['1', '官谱'], ['2', '自制谱']], f.owner)}</select></label><label>难度<select id="scoreTier">${opt([...any, ...root.DCCore.LEVELS.map((l, i) => [String(i + 1), l.name])], f.tier)}</select></label><label>初 / 中 / 高<select id="scoreOld">${opt([...any, ...R.OLD_TAGS.map(([v, n]) => [v, n]), ['none', '无此标签']], f.old)}</select></label><label>谱面<select id="scoreKind">${opt([...any, ['classic', '经典'], ['show', '秀谱']], f.kind)}</select></label><label>成绩<select id="scoreResult">${opt([...any, ['perfect', '满分'], ['full', '全连（含满分）'], ['fullOnly', '全连（不含满分）'], ['missed', '未全连']], f.result)}</select></label><label class="best-range">等级<span><input id="scoreMin" type="number" min="1" max="30" step="1" inputmode="numeric" placeholder="不限" value="${f.min}" aria-label="最低等级">—<input id="scoreMax" type="number" min="1" max="30" step="1" inputmode="numeric" placeholder="不限" value="${f.max}" aria-label="最高等级"></span></label><label>排序<span class="best-sort"><select id="scoreSort">${opt(BEST_SORTS, f.sort)}</select><button type="button" id="scoreDir" aria-label="切换升序 / 降序"></button></span></label></div><div class="best-search"><input id="scoreQuery" placeholder="曲名，或歌曲 ID" aria-label="搜索曲名或歌曲 ID" value="${hooks.esc(f.query)}"><button type="button" id="scoreReset">清除条件</button><button type="button" id="scoreReload">刷新</button></div></form><div id="scoreBody"></div>`;
    let rows = [],
      at = 1;
    const PAGE = 20,
      read = () => {
        f.group = $('scoreGroup').value;
        f.owner = $('scoreOwner').value;
        f.tier = $('scoreTier').value;
        f.old = $('scoreOld').value;
        f.kind = $('scoreKind').value;
        f.result = $('scoreResult').value;
        f.min = $('scoreMin').value;
        f.max = $('scoreMax').value;
        f.sort = $('scoreSort').value;
        f.query = $('scoreQuery').value;
      },
      dir = () => {
        $('scoreDir').textContent = f.desc ? '↓ 高→低' : '↑ 低→高';
        if (f.sort === 'time') $('scoreDir').textContent = f.desc ? '↓ 新→旧' : '↑ 旧→新';
        if (f.sort === 'rank') $('scoreDir').textContent = f.desc ? '↓ 靠前在上' : '↑ 靠后在上';
      };
    const value = {
      time: (r) => String(r.RecordTime || ''),
      percent: (r) => Number(r.PlayerPercent) || 0,
      level: (r) => Number(r.MusicLevel) || 0,
      tier: (r) => (Number(r.MusicLev) % 100) * 100 + (Number(r.MusicLevel) || 0),
      score: (r) => Number(r.PlayerScore) || 0,
      rank: (r) => (Number(r.MusicRanking) > 0 ? -Number(r.MusicRanking) : -Infinity),
    };
    const draw = () => {
      if (!$('scoreBody')) return;
      read();
      dir();
      const query = f.query.trim().toLowerCase(),
        min = f.min === '' ? -Infinity : Number(f.min),
        max = f.max === '' ? Infinity : Number(f.max),
        list = rows.filter((r) => {
          const s = R.score(r),
            slot = Number(r.MusicLev),
            level = Number(r.MusicLevel);
          if (f.owner && Number(r.OwnerType) !== Number(f.owner)) return false;
          if (f.tier && slot % 100 !== Number(f.tier) + (slot > 100 ? 0 : 10)) return false;
          if (f.old === 'none' ? R.oldTag(r) : f.old && String(r.MusicLevOld) !== f.old) return false;
          if (f.kind && slot > 100 !== (f.kind === 'show')) return false;
          if (f.result === 'perfect' && !R.allPerfect(s)) return false;
          if (f.result === 'full' && !R.fullCombo(s)) return false;
          if (f.result === 'fullOnly' && (!R.fullCombo(s) || R.allPerfect(s))) return false;
          if (f.result === 'missed' && R.fullCombo(s)) return false;
          if ((min > -Infinity || max < Infinity) && !(level >= min && level <= max)) return false;
          if (query && !String(r.Name).toLowerCase().includes(query) && String(r.MusicID) !== query)
            return false;
          return true;
        }),
        key = value[f.sort] || value.time,
        sign = f.desc ? -1 : 1;
      list.sort((a, b) => {
        const x = key(a),
          y = key(b);
        return (
          (x < y ? -1 : x > y ? 1 : 0) * sign || String(b.RecordTime).localeCompare(String(a.RecordTime))
        );
      });
      const stats = R.bestStats(list),
        pages = Math.max(1, Math.ceil(list.length / PAGE));
      at = Math.max(1, Math.min(at, pages));
      const shown = list.slice((at - 1) * PAGE, at * PAGE),
        percent = (v) => (v === null ? '—' : (v * 100).toFixed(1) + '%');
      $('scoreBody').innerHTML =
        `<p class="best-summary">${list.length} 条成绩 · ${stats.songs} 首 · 全连 ${stats.full}（${percent(stats.fullRate)}）· 满分 ${stats.perfect}（${percent(stats.perfectRate)}）· 其中官谱全连 ${stats.official.full} / ${stats.official.charts}（${percent(stats.official.fullRate)}，官方的全连率只算官谱）</p><div id="recordRows" class="play-list">${shown.map((r, i) => R.bestRow(r, i, { esc: hooks.esc })).join('') || '<p class="empty-state">没有符合条件的成绩。可以把某个条件改回“不限”。</p>'}</div><div class="shop-pagination"><button id="recordPrev" ${at === 1 ? 'disabled' : ''}>← 上页</button><span>第 ${at} / ${pages} 页</span><button id="recordNext" ${at >= pages ? 'disabled' : ''}>下页 →</button></div>`;
      $('recordPrev').onclick = () => {
        at--;
        draw();
        $('scoreBody').scrollIntoView?.({ block: 'start' });
      };
      $('recordNext').onclick = () => {
        at++;
        draw();
        $('scoreBody').scrollIntoView?.({ block: 'start' });
      };
      fillCovers(shown, (r, i) => R.bestRow(r, i, { esc: hooks.esc }));
    };
    const load = async () => {
      const current = ++pendingRequest;
      stopEnrichment();
      $('scoreBody').innerHTML = '<p class="empty-state">读取中…</p>';
      try {
        let data;
        if (f.group === 'all')
          data = await allBest(
            (text) =>
              current === pendingRequest &&
              $('scoreBody') &&
              ($('scoreBody').innerHTML = `<p class="empty-state">${text}</p>`),
          );
        else
          data = R.bestRecords([
            A.list(
              await request('/api/User/GetMyRankNew', { params: { musicIndex: f.group, machineType: 0 } }),
            ),
          ]);
        if (current !== pendingRequest || !$('scoreBody')) return;
        rows = data;
        at = 1;
        draw();
      } catch (err) {
        if (current === pendingRequest && $('scoreBody')) $('scoreBody').textContent = err.message;
      }
    };
    $('scoreGroup').onchange = () => {
      read();
      load();
    };
    for (const id of ['scoreOwner', 'scoreTier', 'scoreOld', 'scoreKind', 'scoreResult', 'scoreSort'])
      $(id).onchange = () => {
        if (id === 'scoreSort') f.desc = true;
        at = 1;
        draw();
      };
    for (const id of ['scoreMin', 'scoreMax', 'scoreQuery'])
      $(id).oninput = () => {
        at = 1;
        draw();
      };
    $('scoreDir').onclick = () => {
      f.desc = !f.desc;
      draw();
    };
    $('scoreReset').onclick = () => {
      for (const [id, v] of [
        ['scoreOwner', ''],
        ['scoreTier', ''],
        ['scoreOld', ''],
        ['scoreKind', ''],
        ['scoreResult', ''],
        ['scoreMin', ''],
        ['scoreMax', ''],
        ['scoreQuery', ''],
      ])
        $(id).value = v;
      at = 1;
      draw();
    };
    $('scoreReload').onclick = () => {
      delete my.cache.bestAll;
      load();
    };
    $('scoreForm').onsubmit = (event) => event.preventDefault();
    dir();
    await load();
  }
  /* Covers: official songs through the official ranking list, which answers a song number with its cover
     (6.6.0); custom charts through their shop page. One song after the other. 6.14.0: the address and the
     picture are kept by DCOfficialCovers (24 hours by default, set in 保存与同步). */
  async function officialCover(id, signal) {
    const look = async () => {
      const data = await request('/api/User/GetMusicRankingNew', {
          params: {
            musicIndex: 0,
            page: 1,
            pagesize: 20,
            machineRank: false,
            keyword: String(id),
            isStrict: false,
          },
          signal,
          auth: false,
        }),
        hit = A.list(data).find((x) => Number(x.MusicID) === id);
      return (hit && A.mediaURL(hit.Cover)) || '';
    };
    return root.DCOfficialCovers ? root.DCOfficialCovers.get(id, look) : look();
  }
  /* Covers of custom charts, one song after the other. Official songs have none, so they are not asked for. */
  async function fillCovers(rows, view) {
    stopEnrichment();
    const controller = (enrichmentController = new AbortController());
    await coverInto(rows, view, $('recordRows'), controller.signal);
    if (enrichmentController === controller) enrichmentController = null;
  }
  /* 6.18.9: the same for any list of record cards (the player page too). */
  async function coverInto(rows, view, box, signal) {
    for (const [index, row] of rows.entries()) {
      const id = A.musicId(row);
      if (!id || row.__cover) continue;
      try {
        if (Number(row.OwnerType) !== 1 && !officialIds.has(id)) {
          const info = await detailQueue.get(id, { signal });
          if (signal.aborted || !box.isConnected) return;
          if (!A.isGoods(info)) {
            officialIds.add(id);
            row.OwnerType ??= 1;
          } else Object.assign(row, A.recordMetadata(row, info).item);
        }
        if (Number(row.OwnerType) === 1 || officialIds.has(id)) {
          const url = await officialCover(id, signal);
          if (signal.aborted || !box.isConnected) return;
          if (!url) continue;
          row.__cover = url;
        }
      } catch (err) {
        if (signal.aborted) return;
        continue;
      }
      const old = box.querySelector(`[data-card-index="${index}"]`);
      if (old) swapCard(old, view(row, index));
    }
  }
  function renderDataView(data, kind) {
    const items = A.list(data);
    if (kind === 'favorites') {
      renderFavorites(items);
      return;
    }
    if (kind === 'published') {
      my.dataPage = 1;
      const draw = () => {
        const page = items.slice((my.dataPage - 1) * PAGE_SIZE, my.dataPage * PAGE_SIZE);
        content().innerHTML = `<div class="account-list-heading"><h4>${labels[kind]}</h4><button id="listRefresh">刷新</button></div><p class="field-hint">每页补全最多 ${PAGE_SIZE} 首；当前官方列表返回 ${items.length} 项。</p><div id="dataMusicCards" class="music-cards compact-song-cards">${page.map((item, i) => card(item, i, kind)).join('') || '<p class="empty-state">暂无记录</p>'}</div>${pager('data', my.dataPage, items.length)}`;
        bindCards($('dataMusicCards'), page, kind);
        $('listRefresh').onclick = () => {
          detailQueue.clear();
          render();
        };
        $('dataPrev').onclick = () => {
          my.dataPage--;
          draw();
        };
        $('dataNext').onclick = () => {
          my.dataPage++;
          draw();
        };
        hydrateCards(page, kind, 'dataMusicCards');
      };
      draw();
    } else {
      if (kind === 'team') {
        // 6.18.24: the team card and the sortable member list (account-team.js)
        const run = viewRun;
        root.DCAccountTeam.render({
          team: data,
          request,
          esc: hooks.esc,
          body: content,
          openPlayer,
          isCurrent: () => run === viewRun && !!content(),
        });
        return;
      }
      content().innerHTML = '<div id="recordBody"></div>';
      renderOrders(data, 'recordBody');
    }
  }
  /* The official favourites (official songs, bound to the account): see account-favorites.js. */
  function renderFavorites(items) {
    const run = viewRun,
      box = document.createElement('div');
    content().replaceChildren(box);
    root.DCAccountFavorites.create({
      box,
      request,
      esc: hooks.esc,
      status,
      isCurrent: () => run === viewRun && box.isConnected,
      reload: render,
    }).show(items);
  }
  function renderOrders(data, target) {
    const rows = A.list(data);
    let at = 1;
    const draw = () => {
      stopEnrichment();
      const subset = rows.slice((at - 1) * PAGE_SIZE, at * PAGE_SIZE);
      $(target).innerHTML =
        `<div id="recordRows">${subset.length ? R.orderCards(subset, { esc: hooks.esc }) : '<p class="empty-state">暂无记录</p>'}</div>${pager('record', at, rows.length)}`;
      $('recordPrev').onclick = () => {
        at--;
        draw();
      };
      $('recordNext').onclick = () => {
        at++;
        draw();
      };
    };
    draw();
  }
  async function fetchResource(url, { signal, label = '资源', max = 100 * 1024 * 1024 } = {}) {
    let last;
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController(),
        cancel = () => controller.abort();
      if (signal?.aborted) throw new DOMException('已取消', 'AbortError');
      signal?.addEventListener('abort', cancel, { once: true });
      requestControllers.add(controller);
      const timeout = setTimeout(() => controller.abort(), 20000);
      try {
        const response = await fetch(url, {
          credentials: 'omit',
          mode: 'cors',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
          signal: controller.signal,
        });
        if (response.status >= 500 && attempt === 0) {
          await response.body?.cancel();
          last = Error(label + '服务器暂时不可用');
        } else {
          if (!response.ok) return response;
          return { data: await A.readBytes(response, max) };
        }
      } catch (err) {
        if (signal?.aborted) throw new DOMException('已取消', 'AbortError');
        last = err.name === 'AbortError' ? Error(label + '连接超时') : err;
      } finally {
        clearTimeout(timeout);
        signal?.removeEventListener('abort', cancel);
        requestControllers.delete(controller);
      }
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 600));
    }
    throw last || Error(label + '读取失败');
  }
  async function resources(run) {
    return root.DCAccountResources.render({
      request,
      esc: hooks.esc,
      body: content,
      status,
      cache: my.cache,
      isCurrent: () => run === viewRun && !!content(),
      download: hooks.download,
      fetchResource,
      previewCursor: hooks.previewCursor,
    });
  }
  function init(h) {
    hooks = h;
    let storage;
    try {
      storage = root.localStorage;
      storage.getItem(root.DCAccountStore.KEY);
    } catch {
      const blocked = () => {
        throw Error('存储不可用');
      };
      storage = { getItem: () => null, setItem: blocked, removeItem() {} };
    }
    vault = new root.DCAccountStore.Accounts(storage);
    const esc = hooks.esc;
    page = root.DCAccountPage.create({
      esc,
      accounts: () => vault.list(),
      portrait: () => (my.cache.profile ? root.DCAccountProfile.avatar(my.cache.profile, esc) : ''),
      onSection: go,
      onScan: showScan,
      onLogin: addAccount,
      onSwitch: switchAccount,
      onRemove: removeAccount,
      onClose: stopWork,
      onToken: tokenPanel,
      onGuest: enterGuest,
      onPickerOpen: () => keepAllFaces(),
      guest,
      legal: hooks.legal,
    });
    login = root.DCAccountLogin.create({ esc, body: content, request, status, success: loginSuccess });
    scan = root.DCAccountScan.create({ esc, body: content, request, user: () => active()?.user || {} });
    enter();
    // A login that is about to end, or has just ended, is renewed in the background.
    keepLogin();
    $('accountBtn').onclick = open;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        // Never keep the camera on in the background.
        if (page.isOpen() && page.view() === 'scan') scan.stop();
        return;
      }
      if (checkExpiry()) return;
      if (page.isOpen() && page.view() === 'scan') scan.show();
      login.resume();
    });
    root.addEventListener('storage', (event) => {
      if (event.key !== root.DCAccountStore.KEY) return;
      const before = vault.activeKey,
        usable = !!active();
      vault.reload();
      if (before === vault.activeKey && usable === !!active()) {
        updateButton();
        return;
      }
      enter();
      if (!page.isOpen()) return;
      if (active()) render();
      else showLogin();
    });
    setInterval(checkExpiry, 30000);
  }
  /* The login may run out while the page stays open. */
  let wasUsable = false;
  function checkExpiry() {
    const usable = !!active(),
      ended = wasUsable && !usable && vault.expired;
    wasUsable = usable;
    if (ended) expire();
    return ended;
  }
  /* 6.15.0: the picker always opens, so 游客查看 is there even before any login. */
  function open() {
    page.openPicker();
  }
  function enterGuest() {
    guestMode = true;
    if (vault.activeKey) vault.switchTo('');
    enter();
    my.tab = 'overview';
    render();
  }
  /* 6.16.0: the guest's 概览, like an account's: the entries it can open, and what needs a login. */
  function guestHome() {
    const e = hooks.esc,
      offline = root.DCNet && !root.DCNet.online();
    content().innerHTML = `<section class="guest-home"><h3>游客查看</h3><p class="account-note">不登录，只读取官方对所有人公开的数据；不保存任何账号信息。${offline ? '<br><b>当前没有网络：</b>联网后才能读取。' : ''}</p><div class="guest-entries">${root.DCAccountPage.GUEST_TABS.filter(
      (k) => k !== 'overview',
    )
      .map(
        (k) =>
          `<button type="button" class="guest-entry" data-guest-go="${e(k)}"><b>${e(labels[k])}</b><small>${e(GUEST_INFO[k] || '')}</small></button>`,
      )
      .join(
        '',
      )}</div><h4>需要登录</h4><p class="field-hint">${e(GUEST_LOCKED)}</p><div class="button-row"><button type="button" class="primary" id="guestLogin">登录账号</button></div></section>`;
    content()
      .querySelectorAll('[data-guest-go]')
      .forEach((b) => (b.onclick = () => go(b.dataset.guestGo)));
    $('guestLogin').onclick = addAccount;
  }
  /* Leaves every account, e.g. for a full reset. */
  function clear() {
    vault.clear();
    environments.clear();
    enter();
    page.hide();
  }
  root.DCAccount = {
    init,
    open,
    clear,
    guest: enterGuest,
    isGuest: () => guest(),
    scan: showScan,
    back: () => !!page?.back(),
  };
})(window);
