/* 6.12.0 检查更新 as a terminal: each step of the check as a line, a bar, and 停止 at any time.
   DCUpdateBus carries the Android app's answers (window.DCUpdateResult, window.DCUpdateLog from
   MainActivity) to everyone listening: the start-up check, this terminal and the 更新与版本 settings page.
   In a browser the check reads files.json of the site again, without the cache: a newer version there
   means the page only has to be reloaded. */
'use strict';
(function (root) {
  const results = new Set(),
    logs = new Set();
  const parse = (text) => {
    try {
      return typeof text === 'string' ? JSON.parse(text) : text;
    } catch {
      return { ok: false, error: '返回内容无效' };
    }
  };
  // 6.14.0: the last answer, for the 更新与版本 page (it has no check of its own any more).
  let last = null;
  root.DCUpdateResult = (text) => {
    const result = parse(text);
    last = result;
    for (const f of [...results]) f(result);
  };
  root.DCUpdateLog = (text) => {
    for (const f of [...logs]) f(String(text));
  };
  const bus = {
    get last() {
      return last;
    },
    listen(f) {
      results.add(f);
      return () => results.delete(f);
    },
    log(f) {
      logs.add(f);
      return () => logs.delete(f);
    },
    /** One check through the Android app. Rejects after `timeout` ms, or when stopped. */
    check(timeout = 20000, onLog = () => {}) {
      const bridge = root.DCUpdate;
      let stop = () => {};
      const promise = new Promise((resolve, reject) => {
        const offResult = bus.listen((r) => {
            done();
            resolve(r);
          }),
          offLog = bus.log(onLog),
          timer = setTimeout(() => {
            done();
            try {
              bridge.cancel?.();
            } catch {}
            reject(Error('检查超时'));
          }, timeout);
        const done = () => {
          offResult();
          offLog();
          clearTimeout(timer);
        };
        stop = () => {
          done();
          try {
            bridge.cancel?.();
          } catch {}
          reject(Error('已停止'));
        };
        try {
          bridge.check();
        } catch (e) {
          done();
          reject(e);
        }
      });
      promise.stop = () => stop();
      return promise;
    },
  };
  root.DCUpdateBus = bus;

  /* ---- The terminal ---- */
  const two = (n) => String(n).padStart(2, '0'),
    clock = () => {
      const d = new Date();
      return two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds());
    };
  let hooks = null;
  function setup(h) {
    hooks = h;
  }
  function open() {
    if (!hooks) return;
    const e = hooks.esc,
      bridge = root.DCUpdate,
      siteVersion = document.querySelector('.version')?.textContent?.trim() || '';
    hooks.open(
      hooks.header('检查更新', '每一步都会显示在这里，可以随时停止；停止不会改动已安装的版本。') +
        `<div class="modal-content update-terminal"><pre id="updateLog" class="terminal" role="log" aria-live="polite"></pre><progress id="updateBar"></progress><div class="modal-actions" id="updateActions"><button type="button" id="updateStop" class="danger-text">停止</button><button type="button" data-close>关闭</button></div></div>`,
    );
    const $ = (id) => document.getElementById(id),
      log = (text, kind = '') => {
        const box = $('updateLog');
        if (!box) return;
        const line = document.createElement('div');
        line.className = kind;
        line.textContent = '[' + clock() + '] ' + text;
        box.append(line);
        box.scrollTop = box.scrollHeight;
      },
      finish = (buttons = '') => {
        $('updateBar')?.setAttribute('value', '1');
        $('updateBar')?.setAttribute('max', '1');
        if ($('updateStop')) $('updateStop').hidden = true;
        if (buttons) $('updateActions').insertAdjacentHTML('afterbegin', buttons);
      };
    let running = null,
      stopped = false;
    $('updateStop').onclick = () => {
      stopped = true;
      running?.stop?.();
      log('已停止。已安装的版本没有改动。', 'warn');
      finish();
    };
    if (!bridge || typeof bridge.info !== 'function') {
      log('浏览器版本 · 当前代码 ' + siteVersion);
      log('读取网站上的文件清单（不使用缓存）…');
      const abort = new AbortController();
      running = { stop: () => abort.abort() };
      fetch('files.json', { cache: 'no-store', signal: abort.signal })
        .then((r) => (r.ok ? r.json() : Promise.reject(Error('HTTP ' + r.status))))
        .then((m) => {
          if (stopped) return;
          const newest = String(m?.version || '');
          if (!newest) log('网站没有提供版本信息。', 'warn');
          else if (newest === siteVersion) log('已是最新版本 ' + newest + '。', 'ok');
          else log('网站上的版本是 ' + newest + '，刷新页面即可使用。', 'ok');
          finish(
            newest && newest !== siteVersion
              ? '<button type="button" class="primary" id="updateReload">刷新页面</button>'
              : '',
          );
          if ($('updateReload')) $('updateReload').onclick = () => location.reload();
        })
        .catch((err) => {
          if (stopped) return;
          log('检查失败：' + (err.message || err), 'bad');
          finish();
        });
      return;
    }
    let info = {};
    try {
      info = JSON.parse(bridge.info());
    } catch {}
    const client = root.DCUpdateCenter.clientName(info);
    log(client + ' ' + (info.app || '未知') + ' · 已下载的代码 ' + (info.site || siteVersion));
    log('向' + client + '请求检查…');
    running = bus.check(60000, (line) => !stopped && log(line));
    running
      .then((result) => {
        if (stopped) return;
        if (!result?.ok) {
          log('检查失败：' + (result?.error || '未知原因'), 'bad');
          finish();
          return;
        }
        const p = root.DCUpdateCenter.plan(info, result);
        log('最新代码 ' + result.site + (result.app ? ' · 最新客户端 ' + result.app.version : ''));
        if (p.upToDate) {
          log('已是最新版本。', 'ok');
          finish();
          return;
        }
        if (p.needsApp) log('新代码需要先更新' + client + '。', 'warn');
        finish(
          (p.appNewer
            ? `<button type="button" class="primary" id="updateAppNow">更新客户端 ${e(result.app.version)}</button>`
            : '') +
            (p.canSite
              ? `<button type="button" class="primary" id="updateSiteNow">更新代码到 ${e(result.site)}</button>`
              : ''),
        );
        root.DCStartup?.markUpdate(true);
        if ($('updateAppNow')) $('updateAppNow').onclick = () => bridge.updateApp();
        if ($('updateSiteNow'))
          $('updateSiteNow').onclick = () => {
            log('开始下载代码：更新时显示每个步骤，可随时停止。');
            bridge.updateSite();
          };
      })
      .catch((err) => {
        if (stopped) return;
        log(String(err.message || err), 'bad');
        finish();
      });
  }
  root.DCUpdateTerminal = { setup, open };
})(typeof window === 'undefined' ? globalThis : window);
