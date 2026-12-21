'use strict';
(function (root) {
  const A = root.DCAccountCore,
    $ = (id) => document.getElementById(id);
  let vault,
    hooks,
    tab = 'overview',
    qrRun = 0,
    qrTimer,
    qrId = '',
    qrDeadline = 0,
    qrLink = '',
    smsUntil = 0,
    smsTimer,
    qrPollingRun = null,
    viewRun = 0,
    requestControllers = new Set(),
    cache = {},
    bagItems = [],
    machineSelection = [],
    storePage = 1,
    storeTotal = 0,
    storeItems = [],
    sortPrimary = 'expiry',
    sortSecondary = 'id',
    sortDir1 = 'asc',
    sortDir2 = 'asc',
    bagQuery = '',
    bagAvailability = 'all',
    shopFilter = {
      songName: '',
      songId: '',
      creatorId: '',
      good: '-1',
      tag: '',
      order: '1',
      direction: '2',
      show: 'all',
    },
    pendingRequest = 0,
    enrichmentController = null,
    apiNext = 0,
    apiGate = Promise.resolve(),
    durationCache = new Map(),
    catalogueController = null,
    catalogueState = null,
    catalogueKey = '';
  const labels = {
    overview: '资料与设置',
    shop: '自制谱商店',
    bag: '自制谱背包',
    scores: '成绩',
    favorites: '收藏',
    published: '我的发布',
    resources: '道具 / 装扮',
    people: '玩家 / 战队搜索',
    orders: '订单',
    team: '战队',
  };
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
  function cancelViewReads() {
    for (const controller of requestControllers) if (controller.apiReadOnly) controller.abort();
  }
  function status(message) {
    if ($('accountMessage')) $('accountMessage').textContent = message;
  }
  function stopQR() {
    qrRun++;
    clearTimeout(qrTimer);
    qrId = '';
    qrLink = '';
    qrDeadline = 0;
  }
  function stopPrivate() {
    stopCatalogue();
    catalogue.clear();
    catalogueState = null;
    catalogueKey = '';
    stopEnrichment();
    detailQueue.clear();
    durationCache.clear();
    for (const c of requestControllers) c.abort();
    requestControllers.clear();
    cache = {};
    bagItems = [];
    machineSelection = [];
    storeItems = [];
    viewRun++;
    pendingRequest++;
  }
  function expire() {
    vault.clear();
    vault.expired = true;
    stopPrivate();
    updateButton();
    hooks?.toast('舞立方登录已过期，请重新登录');
    if ($('accountBody') && $('modal').open) showLogin();
  }
  function updateButton() {
    if (!$('accountBtn')) return;
    const value = active();
    $('accountBtn').innerHTML =
      '<svg class="icon" aria-hidden="true"><use href="#i-user"></use></svg><span>' +
      (value ? hooks.esc(value.user.name || '账号') : vault?.expired ? '重新登录' : '登录') +
      '</span>';
    $('accountBtn').title = value
      ? '舞立方账号 · 本机缓存至 ' +
        new Date(value.expiresAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })
      : '舞立方账号登录，与 ChatGPT 站点登录独立';
  }
  async function request(path, { method = 'GET', params, body, auth = true, pending = false, signal } = {}) {
    if (!/^\/(?:token$|api\/[A-Za-z0-9/_]+$)/.test(path)) throw Error('接口路径无效');
    const account = active();
    if (auth && !account) {
      if (vault.expired) expire();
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
        data = text ? JSON.parse(text) : null;
      } catch {}
      if ((response.status === 401 || data?.error === 'invalid_token') && !pending) {
        if (auth) expire();
        throw Error('登录已失效，请重新登录');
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
  function shell() {
    const value = active(),
      e = hooks.esc;
    hooks.openModal(
      hooks.header('♙ 舞立方账号中心') +
        `<div class="modal-content account-shell"><div class="account-banner"><div><b>${e(value?.user.name || '游客')}</b><span>${value ? 'ID ' + e(value.user.id || '待读取') + ' · 本机登录有效至 ' + new Date(value.expiresAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) : '第三方玩家工具 · 直接连接官方服务'}</span></div><button id="accountLogout">${value ? '退出本机登录' : '登录账号'}</button></div><nav class="account-tabs" aria-label="账号功能">${Object.entries(
          labels,
        )
          .map(
            ([key, label]) =>
              `<button data-account-tab="${key}" class="${key === tab ? 'active' : ''}">${label}</button>`,
          )
          .join(
            '',
          )}</nav><p id="accountMessage" class="account-message" role="status"></p><div id="accountLoading" class="account-loading" hidden><label id="accountLoadingText"></label><progress id="accountLoadProgress" max="1" value="0"></progress></div><div id="accountBody"></div><p class="account-footnote">账号资料按需连接官方；编辑、模板和音频分析仍在本机运行。只有点击保存、装备或机台显示按钮才提交对应修改。秀谱支持外圈、内圈和滑条编辑；网页预览不代替机台判定。官方链接可能要求使用微信或官方 App，本站登录不会自动建立其会话。账号机台流速与网页预览流速分别保存；网页流速 1–12 使用 3 ÷ 流速计算基准出现时长，独立于账号机台设置。<button id="accountLegal" class="text-button">法律与数据说明 ↗</button></p></div>`,
      true,
    );
    $('modal').classList.add('account-modal');
    $('accountLogout').onclick = () => {
      if (!active()) {
        showLogin();
        return;
      }
      vault.clear();
      vault.expired = false;
      stopQR();
      stopPrivate();
      updateButton();
      showLogin();
      hooks.toast('已退出本机登录；歌曲与模板保留');
    };
    $('accountLegal').onclick = () => {
      stopQR();
      hooks.legal();
    };
    document.querySelectorAll('[data-account-tab]').forEach(
      (b) =>
        (b.onclick = () => {
          stopQR();
          stopEnrichment();
          stopCatalogue();
          tab = b.dataset.accountTab;
          render();
        }),
    );
  }
  async function loginSuccess(data) {
    detailQueue.clear();
    const account = vault.save(data),
      loginView = viewRun;
    stopQR();
    if (!account.persisted) hooks.toast('浏览器阻止了登录缓存，当前登录只保留至页面关闭');
    updateButton();
    try {
      const info = await request('/api/User/GetInfo', {
        params: { getNationRank: true, isSpeedNew: true, userId: account.user.id || 0 },
      });
      cache.profile = info;
      vault.updateUser(info);
    } catch (e) {
      hooks.toast('已登录，但账号资料暂未读取：' + e.message);
    }
    updateButton();
    if (loginView !== viewRun || !$('modal').open) return;
    tab = 'overview';
    shell();
    render();
  }
  function showLogin() {
    stopCatalogue();
    stopEnrichment();
    cancelViewReads();
    viewRun++;
    pendingRequest++;
    stopQR();
    clearInterval(smsTimer);
    shell();
    const e = hooks.esc;
    content().innerHTML = `<div class="account-login"><div class="account-login-heading"><span>♙</span><h4>${vault.expired ? '登录已过期，请重新登录' : '连接你的舞立方账号'}</h4><p>扫码或验证码提交到官方服务。本地缓存最长 7 天，按官方实际有效期提前失效。</p></div><label class="check-line"><input id="dcLoginAgree" type="checkbox"> 我已阅读<a href="LEGAL.md" target="_blank" rel="noopener">法律与数据说明</a>，了解本站为第三方玩家工具，并同意所选流程直接连接官方服务。</label><div class="login-methods"><button id="dcQrTab" class="active">微信扫码 / 手机微信</button><button id="dcPhoneTab">手机验证码</button></div><div id="dcQrForm"><div class="account-qr" id="dcQrFrame"><span>点击生成官方登录二维码</span></div><div class="button-row"><button id="dcQrGenerate" class="primary">生成 / 刷新二维码</button><a id="dcWeChatOpen" class="button-link" hidden target="_blank" rel="noopener noreferrer">在微信中打开</a></div><p id="dcQrStatus" class="field-hint">用微信扫一扫；确认后回到此页，网页会自动完成登录。手机微信直开仅在浏览器可识别官方二维码时提供；自动跳回浏览器还取决于官方配置。</p></div><form id="dcPhoneForm" hidden><label class="field">手机号<input id="dcPhone" type="tel" inputmode="tel" autocomplete="tel" maxlength="11" placeholder="请输入本人手机号" required pattern="1[3-9][0-9]{9}"></label><div class="captcha-row"><button type="button" id="dcCaptcha">读取图形验证码</button><img id="dcCaptchaImg" alt="官方图形验证码" hidden><label class="field">图形验证码<input id="dcGraphCode" autocomplete="off" maxlength="12"></label></div><div class="two-fields"><label class="field">短信验证码<input id="dcSmsCode" inputmode="numeric" autocomplete="one-time-code" maxlength="8" required></label><button id="dcSendSms" type="button">发送短信验证码</button></div><button type="submit" class="primary" id="dcPhoneSubmit">登录账号</button></form><div class="account-login-help"><p>账号登录与本站的 ChatGPT 访问登录互相独立。关闭弹窗会停止二维码轮询；7 天到期或官方返回失效时需重新登录。</p><a href="https://dancewebdemo.shenghuayule.com/dance/#/pages/login" target="_blank" rel="noopener noreferrer">打开官方登录页面 ↗</a><p>官方页面登录不会把其凭证自动传给本站。本站不要求你在聊天中粘贴 token。</p></div></div>`;
    const allowed = () => {
      if (!$('dcLoginAgree').checked) throw Error('请先阅读并勾选法律与数据说明');
    };
    $('dcQrTab').onclick = () => {
      clearInterval(smsTimer);
      $('dcPhoneForm').hidden = true;
      $('dcQrForm').hidden = false;
      $('dcQrTab').classList.add('active');
      $('dcPhoneTab').classList.remove('active');
    };
    $('dcPhoneTab').onclick = () => {
      stopQR();
      $('dcQrForm').hidden = true;
      $('dcPhoneForm').hidden = false;
      $('dcPhoneTab').classList.add('active');
      $('dcQrTab').classList.remove('active');
    };
    $('dcQrGenerate').onclick = async () => {
      try {
        allowed();
        stopQR();
        const run = qrRun,
          btn = $('dcQrGenerate');
        btn.disabled = true;
        status('正在请求官方二维码…');
        try {
          const data = await request('/api/Common/GetQrCode', { auth: false });
          if (run !== qrRun || !$('dcQrForm')) return;
          const url = A.mediaURL(data?.QrcodeUrl, { qr: true });
          if (!url || !data.ID) throw Error('官方没有返回可识别的二维码');
          qrId = String(data.ID);
          qrDeadline = Math.min(Date.now() + 180000, A.dateValue(data.ExpireTime) || Infinity);
          $('dcQrFrame').innerHTML =
            `<img id="dcQrImage" src="${e(url)}" referrerpolicy="no-referrer" alt="舞立方官方登录二维码">`;
          status('请使用微信扫描并确认登录');
          $('dcQrStatus').textContent = '二维码最多等待 3 分钟。微信确认后回到此页，登录状态将自动更新。';
          pollQR(run);
          decodeWeChatLink(url, run);
        } finally {
          if ($('dcQrGenerate')) $('dcQrGenerate').disabled = false;
        }
      } catch (err) {
        status(err.message);
      }
    };
    $('dcCaptcha').onclick = async () => {
      try {
        allowed();
        const phone = phoneValue();
        $('dcCaptcha').disabled = true;
        const data = await request('/api/Common/GetGraphCode', { auth: false, params: { phone } });
        if (!$('dcPhoneForm')) return;
        const value = String(data || '').replace(/^data:image\/[a-z]+;base64,/, '');
        if (!/^[A-Za-z0-9+/=\r\n]+$/.test(value) || value.length > 200000) throw Error('验证码图片格式无效');
        $('dcCaptchaImg').src = 'data:image/gif;base64,' + value;
        $('dcCaptchaImg').hidden = false;
        status('请填写图片中的验证码');
      } catch (err) {
        status(err.message);
      } finally {
        if ($('dcCaptcha')) $('dcCaptcha').disabled = false;
      }
    };
    $('dcSendSms').onclick = async () => {
      try {
        allowed();
        const phone = phoneValue(),
          graphCode = $('dcGraphCode').value.trim();
        if (!graphCode) throw Error('请先读取并填写图形验证码');
        if (Date.now() < smsUntil) throw Error('请等待短信倒计时结束');
        $('dcSendSms').disabled = true;
        await request('/api/Common/GetSMSCode', { auth: false, params: { phone, graphCode } });
        smsUntil = Date.now() + 60000;
        startSmsCountdown();
        status('短信请求已提交，请在手机查看验证码');
      } catch (err) {
        status(err.message);
        if ($('dcSendSms')) $('dcSendSms').disabled = false;
      }
    };
    $('dcPhoneForm').onsubmit = async (event) => {
      event.preventDefault();
      try {
        allowed();
        const phone = phoneValue(),
          code = $('dcSmsCode').value.trim();
        if (!/^\d{4,8}$/.test(code)) throw Error('请输入 4—8 位短信验证码');
        $('dcPhoneSubmit').disabled = true;
        status('正在登录…');
        const data = await request('/token', {
          method: 'POST',
          auth: false,
          body: new URLSearchParams({
            client_type: 'phone',
            grant_type: 'client_credentials',
            client_id: phone,
            client_secret: code,
          }),
        });
        await loginSuccess(data);
      } catch (err) {
        status(err.message);
      } finally {
        if ($('dcPhoneSubmit')) $('dcPhoneSubmit').disabled = false;
      }
    };
    startSmsCountdown();
  }
  function phoneValue() {
    const value = $('dcPhone').value.trim();
    if (!/^1[3-9]\d{9}$/.test(value)) throw Error('请输入正确的本人手机号');
    return value;
  }
  function startSmsCountdown() {
    clearInterval(smsTimer);
    function tick() {
      if (!$('dcSendSms')) {
        clearInterval(smsTimer);
        return;
      }
      const remaining = Math.max(0, Math.ceil((smsUntil - Date.now()) / 1000));
      $('dcSendSms').disabled = remaining > 0;
      $('dcSendSms').textContent = remaining ? remaining + ' 秒后可重试' : '发送短信验证码';
      if (!remaining) clearInterval(smsTimer);
    }
    tick();
    if (Date.now() < smsUntil) smsTimer = setInterval(tick, 1000);
  }
  async function decodeWeChatLink(url, run) {
    if (!('BarcodeDetector' in root)) return;
    try {
      const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' }),
        blob = await response.blob(),
        bitmap = await createImageBitmap(blob),
        detector = new BarcodeDetector({ formats: ['qr_code'] }),
        codes = await detector.detect(bitmap);
      bitmap.close();
      const candidate = new URL(codes[0]?.rawValue);
      if (
        !['weixin.qq.com', 'open.weixin.qq.com'].includes(candidate.hostname) ||
        !['http:', 'https:'].includes(candidate.protocol)
      )
        return;
      if (run !== qrRun || !$('dcWeChatOpen')) return;
      qrLink = candidate.href;
      $('dcWeChatOpen').href = qrLink;
      $('dcWeChatOpen').hidden = false;
    } catch {}
  }
  async function pollQR(run) {
    if (qrPollingRun === run || run !== qrRun || !qrId || !$('dcQrForm') || $('dcQrForm').hidden) return;
    if (Date.now() >= qrDeadline) {
      stopQR();
      status('二维码已到期，请刷新后扫码');
      return;
    }
    qrPollingRun = run;
    try {
      const data = await request('/token', {
        method: 'POST',
        auth: false,
        pending: true,
        body: new URLSearchParams({
          client_type: 'qrcode',
          grant_type: 'client_credentials',
          client_id: qrId,
        }),
      });
      if (run !== qrRun) return;
      if (data?.access_token) {
        await loginSuccess(data);
        return;
      }
    } catch (err) {
      if (run === qrRun) status(err.message + '；仍可刷新二维码重试');
    } finally {
      if (qrPollingRun === run) qrPollingRun = null;
    }
    if (run === qrRun) qrTimer = setTimeout(() => pollQR(run), 2500);
  }
  function requireAccount() {
    if (active()) return true;
    showLogin();
    status(vault.expired ? '本机登录已到期，请重新登录' : '此功能需要登录你的舞立方账号');
    return false;
  }
  async function render() {
    stopCatalogue();
    stopEnrichment();
    cancelViewReads();
    const run = ++viewRun;
    if (!content()) {
      shell();
    }
    document
      .querySelectorAll('[data-account-tab]')
      .forEach((b) => b.classList.toggle('active', b.dataset.accountTab === tab));
    status('');
    if (tab !== 'shop' && !requireAccount()) return;
    content().innerHTML = '<div class="empty-state">正在连接官方服务…</div>';
    try {
      if (tab === 'shop') {
        renderShop();
        return;
      }
      if (tab === 'bag') {
        await loadBag();
        if (run !== viewRun) return;
        renderBag();
        return;
      }
      if (tab === 'overview') {
        await overview(run);
        return;
      }
      if (tab === 'scores') {
        await scores(run);
        return;
      }
      if (tab === 'resources') {
        await resources(run);
        return;
      }
      if (tab === 'people') {
        await root.DCAccountPeople.render({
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
          tab === 'published'
            ? { page: 1, pagesize: 100 }
            : tab === 'orders'
              ? { status: 0, page: 1, pagesize: 100 }
              : tab === 'team'
                ? { teamId: 0 }
                : undefined,
        data = await request(paths[tab], { params });
      if (run !== viewRun) return;
      cache[tab] = data;
      renderDataView(data, tab);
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
  function metric(label, value) {
    return `<div><small>${hooks.esc(label)}</small><b>${hooks.esc(value ?? '—')}</b></div>`;
  }
  async function overview(run) {
    return root.DCAccountProfile.render({
      request,
      active,
      cache,
      body: content,
      status,
      esc: hooks.esc,
      isCurrent: () => run === viewRun && !!content(),
      updateUser: (info) => {
        vault.updateUser(info);
        updateButton();
      },
      refresh: render,
    });
  }
  async function loadBag(force = false) {
    if (cache.bag && !force) return;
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
    machineSelection = A.list(await request('/api/User/GetMyMusicForSelect'));
    bagItems = A.mergeSelection(collected, machineSelection);
    cache.bag = true;
  }
  function renderBag() {
    content().innerHTML = `<div class="account-list-heading"><div><h4>自制谱背包 <span>${bagItems.length}</span></h4><p>有效期、机台显示与下架状态取自官方；已下架资源仍可尝试导出备份。</p></div><button id="bagRefresh">刷新背包</button></div><div class="bag-filters"><input id="bagQuery" placeholder="搜索曲名 / ID / 谱师" value="${hooks.esc(bagQuery)}" aria-label="搜索背包"><label>上架状态<select id="bagAvailability"><option value="all">全部</option><option value="unlisted">已下架</option><option value="listed">仍在售</option><option value="unknown">状态未提供</option></select></label><label>第一优先<select id="bagSort1">${sortOptions(sortPrimary)}</select></label><select id="bagDir1" aria-label="第一优先顺序"><option value="asc">升序 / 优先显示</option><option value="desc">降序 / 优先隐藏</option></select><label>第二优先<select id="bagSort2">${sortOptions(sortSecondary)}</select></label><select id="bagDir2" aria-label="第二优先顺序"><option value="asc">升序 / 优先显示</option><option value="desc">降序 / 优先隐藏</option></select></div><div id="bagCards" class="music-cards compact-song-cards"></div>`;
    $('bagAvailability').value = bagAvailability;
    $('bagAvailability').onchange = (e) => {
      bagAvailability = e.target.value;
      bagPage = 1;
      drawBag();
    };
    $('bagDir1').value = sortDir1;
    $('bagDir2').value = sortDir2;
    $('bagQuery').oninput = (e) => {
      bagQuery = e.target.value;
      bagPage = 1;
      drawBag();
    };
    for (const id of ['bagSort1', 'bagSort2', 'bagDir1', 'bagDir2'])
      $(id).onchange = () => {
        sortPrimary = $('bagSort1').value;
        sortSecondary = $('bagSort2').value;
        sortDir1 = $('bagDir1').value;
        sortDir2 = $('bagDir2').value;
        drawBag();
      };
    $('bagRefresh').onclick = async () => {
      delete cache.bag;
      detailQueue.clear();
      render();
    };
    drawBag();
  }
  function sortOptions(selected) {
    return [
      ['expiry', '有效期'],
      ['id', 'ID'],
      ['name', '首字母 / 拼音'],
      ['level', '难度'],
      ['selected', '机台显示'],
    ]
      .map(([key, label]) => `<option value="${key}" ${selected === key ? 'selected' : ''}>${label}</option>`)
      .join('');
  }
  let bagPage = 1,
    dataPage = 1;
  function pager(id, page, total) {
    return `<div class="shop-pagination"><button id="${id}Prev" ${page === 1 ? 'disabled' : ''}>← 上页</button><span>第 ${page} / ${Math.max(1, Math.ceil(total / 12))} 页 · 共 ${total} 首</span><button id="${id}Next" ${page * 12 >= total ? 'disabled' : ''}>下页 →</button></div>`;
  }
  function drawBag() {
    stopEnrichment();
    const query = bagQuery.toLowerCase(),
      all = A.sortItems(
        bagItems.filter(
          (i) =>
            (A.name(i) + ' ' + A.musicId(i) + ' ' + (i.OwnerName || '')).toLowerCase().includes(query) &&
            (bagAvailability === 'all' || A.availability(i) === bagAvailability),
        ),
        sortPrimary,
        sortSecondary,
        { primary: sortDir1, secondary: sortDir2 },
      );
    bagPage = Math.min(bagPage, Math.max(1, Math.ceil(all.length / 12)));
    const items = all.slice((bagPage - 1) * 12, bagPage * 12);
    $('bagCards').innerHTML = items.length
      ? items.map((item, index) => card(item, index, 'bag')).join('')
      : '<p class="empty-state">没有匹配的自制谱</p>';
    let nav = $('bagPaging');
    if (!nav) {
      nav = document.createElement('div');
      nav.id = 'bagPaging';
      $('bagCards').after(nav);
    }
    nav.innerHTML = pager('bag', bagPage, all.length);
    $('bagPrev').onclick = () => {
      bagPage--;
      drawBag();
    };
    $('bagNext').onclick = () => {
      bagPage++;
      drawBag();
    };
    bindCards($('bagCards'), items, 'bag');
    hydrateCards(items, 'bag', 'bagCards');
  }
  function artwork(item) {
    const e = hooks.esc,
      m = A.mediaInfo(item);
    return `<div class="song-art"><div class="song-hex">${m.cover ? `<img class="song-cover" src="${e(m.cover)}" referrerpolicy="no-referrer" loading="lazy" alt="${e(A.name(item))} 曲绘">` : '<span>♫</span>'}</div>${m.title ? `<img class="song-title-art" src="${e(m.title)}" referrerpolicy="no-referrer" loading="lazy" alt="${e(A.name(item))} 标题图">` : ''}</div>`;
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
    return `<article class="music-card" data-card-index="${index}"><div class="music-art-wrap">${artwork(item)}<span class="jacket-badge ${expire.expired ? 'expired' : kind === 'bag' && expire.soon ? 'expiring' : ''}">${kind === 'bag' ? e(expire.text) : e(item.IsGood ? '精选' : '自制谱')}</span></div><div class="music-card-body">${item.__directLoad ? '<p class="account-note">商品信息未确认 · 可尝试按 ID 加载官方文件</p>' : ''}${A.availability(item) === 'unlisted' ? '<span class="availability unlisted">已下架 · 可尝试备份</span>' : ''}<small>#${id || '—'} · ${e(item.OwnerName || item.Creator || '作者待确认')}</small><h5 title="${e(A.name(item))}">${e(A.name(item))}</h5><div class="music-levels">${difficultyTags(item)}</div><div class="song-facts"><span>◷ ${e(A.durationText(item))}</span><span>${e(A.priceText(item))}</span></div>${item.__detailError ? '<p class="metadata-error">' + e(item.__detailError) + '</p>' : ''}<div class="music-card-actions"><button data-music-detail="${index}">详情 / 加载</button>${kind === 'bag' ? `<button data-machine-toggle="${index}" ${item.Selected === undefined ? 'disabled' : ''}>${item.Selected === true ? '☑ 机台显示' : '☐ 机台隐藏'}</button>` : ''}</div></div></article>`;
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
  async function hydrateCards(items, kind, containerId, redraw) {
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
          if (kind === 'scores' || kind === 'orders') {
            const resolved = A.recordMetadata(item, info);
            Object.assign(item, resolved.item);
          } else Object.assign(item, A.mergeMetadata(item, info), { MusicID: id });
        }
        const duration = await readDuration(item, signal);
        if (duration !== null) item.__duration = duration;
        delete item.__detailError;
      } catch (err) {
        if (signal.aborted) break;
        fail++;
        if (kind === 'scores' || kind === 'orders') item.__source = 'unknown';
        item.__detailError = '部分资料未加载，可点详情重试';
      }
      if (signal.aborted || run !== viewRun || !$(containerId)) break;
      const old = $(containerId).querySelector(`[data-card-index="${index}"]`);
      if (redraw) redraw();
      else if (old) {
        old.outerHTML = card(item, index, kind);
        bindCards($(containerId), items, kind);
      }
      done++;
      update();
    }
    if (enrichmentController === controller) enrichmentController = null;
  }
  function bindCards(container, items, kind) {
    container.querySelectorAll('.song-title-art').forEach(
      (img) =>
        (img.onerror = () => {
          img.hidden = true;
        }),
    );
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
            machineSelection = A.list(await request('/api/User/GetMyMusicForSelect'));
            const ids = A.selectMusic(machineSelection, A.musicId(item), next);
            await request('/api/User/SaveMyMusicSelection', { method: 'POST', body: ids });
            machineSelection = machineSelection.map((i) => ({ ...i, Selected: ids.includes(A.musicId(i)) }));
            bagItems = A.mergeSelection(bagItems, machineSelection);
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
    content().innerHTML = `<form id="shopForm" class="shop-filters"><label class="field">歌曲名<input id="shopName" placeholder="支持空格 / 外国语 / 纯数字曲名" value="${e(shopFilter.songName)}"></label><label class="field">歌曲 ID<input id="shopSongId" inputmode="numeric" placeholder="精确歌曲 ID" value="${e(shopFilter.songId)}"></label><label class="field">谱师 ID<input id="shopCreatorId" inputmode="numeric" placeholder="精确谱师账号编号" value="${e(shopFilter.creatorId)}"></label><select id="shopGood" aria-label="精选筛选"><option value="-1">所有（默认）</option><option value="1">精选</option></select><select id="shopShow" aria-label="谱面模式"><option value="all">全部模式</option><option value="show">仅含秀谱</option></select><input id="shopTag" placeholder="标签" value="${e(shopFilter.tag)}" aria-label="商店标签"><select id="shopOrder" aria-label="商店排序"><option value="1">时间（默认）</option><option value="3">价格</option><option value="2">热度</option><option value="5">谱面评分</option></select><select id="shopDirection" aria-label="排序方向"><option value="2">降序（默认）</option><option value="1">升序</option></select><div class="button-row"><button type="submit" class="primary">搜索</button><button type="button" id="shopRefresh">刷新</button></div></form><p class="account-note">指定歌曲 ID 时优先按 ID 精确查询，忽略曲名和谱师等筛选；商品信息缺失但官方返回匹配 ID 的谱面文件与有效时间参数时，可尝试加载。未输入 ID 时可组合筛选。歌曲名始终按文字搜索，包含空格、外国语或纯数字时会分页检索官方目录再匹配。谱师 ID 按官方作者编号校验，逐页读取，不会把同号歌曲当作者。完整检索每次最多读取 50 页，可停止或继续；只在全部读取后标记完整。</p><div class="button-row"><button id="shopStop" hidden>停止检索</button><button id="shopContinue" hidden>继续完整检索</button><button id="shopFull">完整曲名 / 谱师检索</button></div><div id="shopCards" class="music-cards compact-song-cards"></div><div class="shop-pagination"><button id="shopPrev">← 上页</button><span id="shopPageLabel"></span><button id="shopNext">下页 →</button></div>`;
    $('shopGood').value = shopFilter.good;
    $('shopShow').value = shopFilter.show;
    $('shopOrder').value = shopFilter.order;
    $('shopDirection').value = shopFilter.direction;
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
      shopFilter = collect();
      storePage = 1;
      loadShop(true);
    };
    $('shopRefresh').onclick = () => {
      shopFilter = collect();
      detailQueue.clear();
      catalogue.clear();
      catalogueState = null;
      storePage = 1;
      loadShop(true);
    };
    $('shopStop').onclick = () => stopCatalogue();
    $('shopContinue').onclick = () => loadShop(true);
    $('shopFull').onclick = () => {
      shopFilter = { ...collect(), full: true };
      storePage = 1;
      loadShop(true);
    };
    $('shopPrev').onclick = () => {
      storePage = Math.max(1, storePage - 1);
      loadShop();
    };
    $('shopNext').onclick = () => {
      storePage++;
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
      $('shopCards').innerHTML = storeItems.length
        ? storeItems.map((item, i) => card(item, i, 'shop')).join('')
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
      bindCards($('shopCards'), storeItems, 'shop');
      $('shopPageLabel').textContent =
        plan.kind === 'id'
          ? `歌曲 ID ${plan.id} · ${storeTotal} 项`
          : plan.kind === 'catalogue'
            ? `第 ${storePage} 页 · 已匹配 ${storeTotal} 项 · 已检索 ${catalogueState.loaded}/${Number.isFinite(catalogueState.total) ? catalogueState.total : '未知'} ${incomplete ? '（尚未完整，可继续）' : '（完整）'}`
            : `第 ${storePage} 页 · 官方返回 ${storeTotal} 项`;
      $('shopPrev').disabled = plan.kind === 'id' || storePage === 1;
      $('shopNext').disabled = plan.kind === 'id' || storeItems.length < 12 || storePage * 12 >= storeTotal;
      $('shopContinue').hidden = plan.kind !== 'catalogue' || !incomplete;
      $('shopContinue').disabled = !!catalogueState?.atLimit;
      hydrateCards(storeItems, 'shop', 'shopCards');
    };
    try {
      plan = A.shopQueryPlan({ ...shopFilter, page: storePage });
      if (plan.kind === 'catalogue') {
        const key = JSON.stringify({ ...shopFilter, page: 0 });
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
        storeTotal = catalogueState.items.length;
        storePage = Math.min(storePage, Math.max(1, Math.ceil(storeTotal / 12)));
        storeItems = catalogueState.items.slice((storePage - 1) * 12, storePage * 12);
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
          storeItems = resolved.item ? [resolved.item] : [];
          storeTotal = storeItems.length;
        } else {
          storeItems = A.list(data).filter((item) => A.shopMatches(item, plan));
          storeTotal = Number(data?.RecordCount) || 0;
          if (!storeItems.length && plan.songName) {
            shopFilter.full = true;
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
      content().innerHTML = `<button id="musicBack">← 返回${labels[tab]}</button><div class="music-detail">${artwork(info)}<div><small>#${id} · ${e(info.OwnerName || '')}</small><h4>${e(A.name(info))}</h4><p>${e(info.GoodsIntro || '暂无简介')}</p><div class="music-levels">${difficultyTags(info)}</div><p>${e(info.BPM)} BPM · 首音符 ${e(info.BeginSeconds)} 秒 · 可读经典谱 ${supported.length} 份</p><p>${e(A.priceText(info))} · ${e(A.durationText(info))}</p></div></div><p class="account-note">${item.__directLoad ? e(A.availability(info) === 'unlisted' ? '已下架 · 按 ID 尝试加载官方文件。' : '上架状态未确认 · 按 ID 尝试加载官方文件。') : ''}${e(support.reason || '经典谱可以转换并编辑；秀谱部分需单独保存。')}</p><div class="button-row"><button id="musicLoad" class="primary" ${!supported.length && !support.show.length ? 'disabled title="' + e(support.reason) + '"' : ''}>加载全部谱面 · ZIP / 编辑预览</button><button id="musicFavorite">加入收藏</button><a class="button-link" target="_blank" rel="noopener noreferrer" href="https://dancewebdemo.shenghuayule.com/dance/#/pages/mall/detail?id=${id}&type=2">在官方页面查看 / 购买 ↗</a></div><details class="resource-troubleshoot"><summary>官方原文件 / 读取失败排查</summary><p>必要的 TXT / SV 失败会停止载入；曲绘或音频失败会保留谱面并报告缺失。可从下列官方地址下载文件后在本地补充；不通过第三方代理绕过跨域或权限。</p><ul>${(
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
        )}</ul></details><p class="field-hint">仅转换接口返回的文件；转换后的原生 ZIP 及媒体保存在本机，不上传你的编辑修改。账号有效期不会改变谱面作者的使用要求。</p><progress id="musicLoadProgress" max="1" value="0" hidden></progress>`;
      status('');
      $('musicBack').onclick = render;
      const durationController = (enrichmentController = new AbortController());
      readDuration(info, durationController.signal).then((n) => {
        if (n !== null && run === viewRun) {
          info.__duration = n;
          status('歌曲时长 ' + A.durationText(info) + ' · 等级来自最新官方详情');
        }
      });
      $('musicFavorite').onclick = async () => {
        if (!requireAccount()) return;
        try {
          await request('/api/User/AddFavoriteMusic', { method: 'POST', params: { musicId: id } });
          status('已提交加入收藏');
        } catch (err) {
          status(err.message);
        }
      };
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
          const added = await hooks.loadPackage(result.blob, filename);
          if (!added) throw Error('没有歌曲成功载入');
          $('modal').close();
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

  async function scores(run) {
    content().innerHTML = `<div class="button-row"><button id="scoreRecent">最近游玩</button><label>成绩类型<select id="scoreIndex"><option value="1">经典 · 正常</option><option value="2">经典 · 专业</option><option value="3">秀模式</option></select></label><input id="scoreSongId" inputmode="numeric" placeholder="歌曲 ID（可选，不限定自制谱）" aria-label="成绩歌曲ID"><button id="scoreRank">读取成绩</button></div><div id="scoreBody"></div>`;
    const load = async (recent) => {
      const current = ++pendingRequest;
      try {
        $('scoreBody').innerHTML = '<p class="empty-state">读取中…</p>';
        const data = await request(recent ? '/api/User/GetLastPlay' : '/api/User/GetMyRankNew', {
          params: recent
            ? undefined
            : {
                musicIndex: $('scoreIndex').value,
                machineType: 0,
                ...($('scoreSongId').value.trim()
                  ? { musicIDList: String(A.positiveId($('scoreSongId').value.trim(), '歌曲 ID')) }
                  : {}),
              },
        });
        if (current !== pendingRequest || !$('scoreBody')) return;
        renderRecords(data, 'scores', 'scoreBody');
      } catch (err) {
        if ($('scoreBody')) $('scoreBody').textContent = err.message;
      }
    };
    $('scoreRecent').onclick = () => load(true);
    $('scoreRank').onclick = () => load(false);
    load(true);
  }
  function dataCards(data, kind) {
    const items = A.list(data);
    if (!items.length && (!data || Object.keys(data).length === 0))
      return '<p class="empty-state">暂无记录</p>';
    const dataRows = items.length ? items : [data];
    return `<div class="account-records">${dataRows
      .slice(0, 300)
      .map((item) => {
        const title =
          item.MusicName ||
          item.Name ||
          item.GoodsName ||
          item.ResourceName ||
          item.TeamName ||
          item.UserName ||
          item.MyOrderID ||
          item.OrderID ||
          labels[kind] ||
          '记录';
        const values = Object.entries(item || {}).filter(
          ([key, v]) =>
            v !== null &&
            typeof v !== 'object' &&
            !/(?:token|secret|phone|mobile|address|openId|unionId|path|url)/i.test(key),
        );
        const names = {
          UserID: 'ID',
          TeamID: '战队 ID',
          MusicID: '歌曲 ID',
          MusicLev: '谱面档位',
          MusicLevNew: '记录难度',
          MusicLevel: '等级',
          Score: '得分',
          MaxCombo: '最大连击',
          Combo: '连击',
          Rank: '名次',
          Level: '等级',
          Gold: '金币',
          StarCoin: '星券',
          AddTime: '记录时间',
          PlayTime: '游玩时间',
          CreateTime: '创建时间',
          ExpireTime: '有效期',
          TeamName: '战队',
          OwnerName: '谱师',
          PriceSale: '售价',
          StatusText: '状态',
          Status: '状态',
          PerfectCount: 'Perfect',
          GreatCount: 'Great',
          GoodCount: 'Good',
          BadCount: 'Bad',
          MissCount: 'Miss',
          MemberCount: '成员数量',
          LeaderName: '队长',
        };
        return `<article>${item.MusicID ? artwork(item) : ''}<h5>${hooks.esc(title)}</h5>${item.MusicID ? '<p class="source-status">' + (item.__source === 'custom' ? '已核对自制谱' : item.__source === 'conflict' ? '同号商品与成绩曲名不同 · 来源未确认' : item.__source === 'same-name' ? '仅同号同名，尚不能确认成绩属于自制谱' : '谱面记录 · 来源未确认') + '</p><div class="music-levels">' + difficultyTags(item) + '</div><p class="song-facts">' + hooks.esc(A.durationText(item)) + ' · ' + hooks.esc(A.priceText(item)) + '</p>' : ''}<dl>${
          values
            .filter(([key]) => names[key])
            .map(([key, v]) => `<div><dt>${names[key]}</dt><dd>${hooks.esc(v)}</dd></div>`)
            .join('') || '<div><dt>状态</dt><dd>已从官方读取，当前响应暂无可展示字段</dd></div>'
        }</dl>${Array.isArray(item.ItemRankList) ? dataCards(item.ItemRankList, 'scores') : ''}</article>`;
      })
      .join('')}</div>`;
  }
  function renderDataView(data, kind) {
    const items = A.list(data);
    if (['favorites', 'published'].includes(kind)) {
      dataPage = 1;
      const draw = () => {
        const page = items.slice((dataPage - 1) * 12, dataPage * 12);
        content().innerHTML = `<div class="account-list-heading"><h4>${labels[kind]}</h4><button id="listRefresh">刷新</button></div><p class="field-hint">每页补全最多 12 首；当前官方列表返回 ${items.length} 项。</p><div id="dataMusicCards" class="music-cards compact-song-cards">${page.map((item, i) => card(item, i, kind)).join('') || '<p class="empty-state">暂无记录</p>'}</div>${pager('data', dataPage, items.length)}`;
        bindCards($('dataMusicCards'), page, kind);
        $('listRefresh').onclick = () => {
          detailQueue.clear();
          render();
        };
        $('dataPrev').onclick = () => {
          dataPage--;
          draw();
        };
        $('dataNext').onclick = () => {
          dataPage++;
          draw();
        };
        hydrateCards(page, kind, 'dataMusicCards');
      };
      draw();
    } else {
      content().innerHTML = '<h4>' + labels[kind] + '</h4><div id="recordBody"></div>';
      renderRecords(data, kind, 'recordBody');
    }
  }
  function renderRecords(data, kind, target) {
    const rows = A.list(data).length ? A.list(data) : [data],
      flat = [];
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      if (Array.isArray(row.ItemRankList) && row.ItemRankList.length) {
        for (const child of row.ItemRankList) flat.push({ ...row, ...child, ItemRankList: undefined });
      } else flat.push(row);
    }
    let page = 1;
    const draw = () => {
      stopEnrichment();
      const subset = flat.slice((page - 1) * 12, page * 12);
      $(target).innerHTML =
        `<div id="recordRows">${dataCards(subset, kind)}</div>${pager('record', page, flat.length)}`;
      $('recordPrev').onclick = () => {
        page--;
        draw();
      };
      $('recordNext').onclick = () => {
        page++;
        draw();
      };
      const songs = subset.filter((row) => Number(row.MusicID) > 0);
      if (songs.length)
        hydrateCards(songs, kind, 'recordRows', () => {
          $('recordRows').innerHTML = dataCards(subset, kind);
        });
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
      cache,
      isCurrent: () => run === viewRun && !!content(),
      download: hooks.download,
      fetchResource,
      previewCursor: hooks.previewCursor,
    });
  }
  function init(h) {
    hooks = h;
    try {
      vault = new A.Vault(root.localStorage);
    } catch {
      vault = new A.Vault({
        getItem() {
          return null;
        },
        setItem() {
          throw Error('存储不可用');
        },
        removeItem() {},
      });
    }
    vault.read();
    updateButton();
    $('accountBtn').onclick = open;
    $('modal').addEventListener('close', () => {
      stopQR();
      stopEnrichment();
      clearInterval(smsTimer);
      if ($('accountBody')) {
        stopCatalogue();
        viewRun++;
        pendingRequest++;
        for (const c of requestControllers) c.abort();
        requestControllers.clear();
        $('accountBody').replaceChildren();
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      const before = !!vault.memory,
        value = active();
      if (before && !value) {
        expire();
        return;
      }
      if (qrId) {
        clearTimeout(qrTimer);
        pollQR(qrRun);
      }
    });
    root.addEventListener('storage', (event) => {
      if (event.key !== A.KEY) return;
      vault.memory = null;
      vault.memoryOnly = false;
      const value = active();
      stopPrivate();
      updateButton();
      if ($('accountBody') && $('modal').open) {
        if (value) {
          shell();
          render();
        } else showLogin();
      }
    });
    setInterval(() => {
      const had = !!vault.memory;
      if (had && !active()) expire();
    }, 30000);
  }
  function open() {
    stopQR();
    if (active()) {
      shell();
      render();
    } else showLogin();
  }
  function clear() {
    stopQR();
    stopPrivate();
    vault?.clear();
    if (vault) vault.expired = false;
    updateButton();
  }
  root.DCAccount = { init, open, clear };
})(window);
