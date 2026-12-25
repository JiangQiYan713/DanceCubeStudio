/* 6.12.0 启动链: 检查代码完整性 → 读取歌曲库 → 检查更新（按设置）→ 检查官方账号（只看本机）→ 准备界面 →
   主页. Each step is a line with its state and a bar for the whole start. Only a damaged library stops
   the start; every other step reports and goes on. */
'use strict';
const DCStartup = (() => {
  const STEPS = [
    ['code', '检查代码完整性'],
    ['library', '读取歌曲库'],
    ['update', '检查更新'],
    ['account', '检查官方账号'],
    ['ui', '准备界面'],
  ];
  const state = {};
  let account = '',
    updateWaiting = false;
  function draw() {
    const list = $('bootSteps');
    if (!list) return;
    list.innerHTML = STEPS.map(([key, name]) => {
      const s = state[key] || { mark: 'wait', text: '' };
      return `<li class="boot-step ${s.mark}" data-step="${key}"><i aria-hidden="true"></i><b>${esc(name)}</b><small>${esc(s.text || '')}</small></li>`;
    }).join('');
    const done = STEPS.reduce((t, [key]) => {
      const s = state[key];
      return t + (!s ? 0 : s.mark === 'run' ? Math.min(0.95, s.part || 0) : s.mark === 'wait' ? 0 : 1);
    }, 0);
    $('bootBar').value = done / STEPS.length;
  }
  /** mark: wait | run | ok | warn | skip | bad */
  function step(key, mark, text = '', part = 0) {
    state[key] = { mark, text, part };
    const index = STEPS.findIndex(([k]) => k === key);
    $('bootMessage').textContent =
      index + 1 + ' / ' + STEPS.length + ' · ' + STEPS[index][1] + (text ? '：' + text : '');
    draw();
  }
  function reset() {
    // The page runs the update check (step 3); the Android app is told before anything else.
    try {
      window.DCUpdate?.pageChecks?.();
    } catch {}
    for (const key of Object.keys(state)) delete state[key];
    draw();
  }

  async function integrity() {
    step('code', 'run', '');
    const result = await DCIntegrity.check((done, total) =>
      step(
        'code',
        'run',
        total ? done + ' / ' + total + ' 个文件' : '读取文件清单',
        total ? done / total : 0,
      ),
    );
    if (result.state === 'same') step('code', 'ok', '版本 ' + result.version + ' 已校验');
    else if (result.state === 'ok')
      step(
        'code',
        'ok',
        '更新后首次启动：' +
          result.total +
          ' 个文件全部一致' +
          (result.note ? '（' + result.note + '）' : ''),
      );
    else if (result.state === 'skip') step('code', 'skip', result.note);
    else {
      step('code', 'bad', result.bad.length + ' 个文件不一致，界面仍会打开');
      console.warn('Integrity', result.bad);
      toast(
        '代码完整性检查：' +
          result.bad.length +
          ' 个文件不一致（' +
          result.bad
            .slice(0, 3)
            .map((b) => b.path + ' ' + b.reason)
            .join('、') +
          (result.bad.length > 3 ? '…' : '') +
          '）。' +
          (window.DCUpdate ? '可在“检查更新”中重新下载代码。' : '请刷新页面。'),
      );
    }
    return result;
  }

  async function updates() {
    const bridge = window.DCUpdate;
    if (!bridge || typeof bridge.info !== 'function') {
      step('update', 'skip', '浏览器版本每次打开都读取最新代码');
      return null;
    }
    let info = {};
    try {
      info = JSON.parse(bridge.info());
    } catch {}
    // The page checks; the app then leaves its own check at start out (MainActivity, 6.12.0).
    try {
      bridge.pageChecks?.();
    } catch {}
    if (!info.auto) {
      step('update', 'skip', '已设为手动检查（应用设置 → 更新与诊断）');
      return null;
    }
    if (navigator.onLine === false) {
      step('update', 'skip', '未联网，跳过');
      return null;
    }
    step('update', 'run', '连接更新源…', 0.2);
    const skip = $('bootSkip');
    try {
      const running = DCUpdateBus.check(15000, (line) => step('update', 'run', line, 0.5));
      skip.hidden = false;
      skip.onclick = () => running.stop();
      const result = await running.finally(() => (skip.hidden = true));
      if (!result?.ok) {
        step('update', 'warn', '检查失败：' + (result?.error || '未知原因'));
        return null;
      }
      const p = DCUpdateCenter.plan(info, result);
      if (p.upToDate) step('update', 'ok', '已是最新版本');
      else {
        step(
          'update',
          'ok',
          '有新版本 ' +
            (p.siteNewer ? result.site : result.app?.version) +
            '，可在主页右上角或 应用设置 → 更新与诊断 更新',
        );
        markUpdate(true);
      }
      return result;
    } catch (e) {
      step('update', 'warn', String(e.message || e));
      return null;
    }
  }

  /** Local only: the saved login and when it runs out. The account page checks it online. */
  function accountSummary() {
    try {
      const list = new DCAccountStore.Accounts(localStorage).list(),
        active = list.find((a) => a.active);
      if (!active) return { mark: 'skip', text: list.length ? '没有选中的账号' : '未登录' };
      const name = active.user?.name || active.user?.id || '账号';
      if (active.expired)
        return {
          mark: 'warn',
          text: name + ' · ' + (active.renewable ? '登录已过期，可续期' : '登录已过期'),
        };
      const days = Math.max(0, Math.floor((active.expiresAt - Date.now()) / 86400000));
      return { mark: 'ok', text: name + ' · 剩余 ' + days + ' 天' };
    } catch (e) {
      return { mark: 'skip', text: '账号信息不可用' };
    }
  }
  function accountCheck() {
    const s = accountSummary();
    account = s.text;
    step('account', s.mark, s.mark === 'ok' ? s.text + '（进入账号页时联网确认）' : s.text);
  }
  function markUpdate(on) {
    updateWaiting = on;
    $('homeUpdateBtn')?.classList.toggle('has-update', on);
    const label = $('homeUpdateBtn')?.querySelector('span');
    if (label) label.textContent = on ? '有新版本' : '检查更新';
  }
  return {
    STEPS,
    step,
    reset,
    integrity,
    updates,
    accountCheck,
    markUpdate,
    accountText: () => accountSummary().text || account,
    get updateWaiting() {
      return updateWaiting;
    },
  };
})();
window.DCStartup = DCStartup;
