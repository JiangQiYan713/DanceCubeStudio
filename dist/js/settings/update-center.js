/* 更新与版本 in the web settings (6.8.0). In the Android app it talks to window.DCUpdate (MainActivity's
   UpdateBridge): automatic checks on or off, the versions of the app and of the downloaded code, the next
   version, and earlier versions to roll back to. A version whose client changed needs the app updated first;
   others only download code. A prerelease is only offered here and by the app menu, never by the automatic
   check. Rolling back asks for every warning to be ticked first. In a browser the page
   only shows the version of the code: a browser always loads the newest code. */
'use strict';
(function (root) {
  const SITE_ONLY = 'site';

  function versionParts(v) {
    const m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(v || ''));
    return m ? m.slice(1).map(Number) : null;
  }
  function compare(a, b) {
    const x = versionParts(a),
      y = versionParts(b);
    if (!x || !y) return x ? 1 : y ? -1 : 0;
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
    return 0;
  }
  /* 6.21.2: the Windows client (desktop/) answers through the same bridge and says so. */
  const windows = (info) => info?.client === 'windows',
    clientName = (info) => (windows(info) ? 'Windows 客户端' : '安卓客户端');
  function when(date) {
    const t = Date.parse(date);
    if (!Number.isFinite(t)) return '时间未知';
    const d = new Date(t),
      two = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
  }
  /* What the page offers for the newest version, given the app and code installed. */
  function plan(info, result) {
    const history = Array.isArray(result?.history) ? result.history : [],
      latest = history.find((r) => r.version === result?.site) || null,
      siteNewer = compare(result?.site, info.site) > 0,
      appNewer = !!result?.app && Number(result.app.code) > Number(info.appCode),
      needsApp = siteNewer && Number(latest?.minApp || 0) > Number(info.appCode);
    return {
      latest,
      siteNewer,
      appNewer,
      needsApp,
      canSite: siteNewer && !needsApp,
      upToDate: !siteNewer && !appNewer,
    };
  }
  /* Warnings for installing an earlier version; all have to be ticked. */
  function warnings(entry, info, kind) {
    const list = [];
    if (kind === SITE_ONLY) {
      list.push(
        '旧版本的代码可能读不懂新版本保存的歌曲、谱面或设置，也可能把它们改成旧格式。我已在“备份与恢复”中导出了备份，或者接受丢失数据的风险。',
        `回滚后显示的是 ${entry.version} 的功能，之后的新功能和修复都会消失；旧版本里已知的问题会重新出现。`,
        compare(entry.version, '6.8.0') < 0
          ? '6.8.0 之前的版本网页里没有这个更新页面。要回到最新版本，请用返回键打开应用菜单，点“检查更新”或“重新下载站点”。'
          : '开启自动检查时，下次启动会再次提示更新到最新版本。',
      );
      if (Number(entry.app?.code) < Number(info.appCode))
        list.push(
          `这个版本原本搭配安卓应用 ${entry.app?.version || '旧版'}，在当前应用 ${info.app} 上运行可能出现兼容问题。`,
        );
    } else {
      list.push(
        '多数手机不允许降级安装，需要先卸载当前应用；部分 root 后的手机可以直接降级覆盖，但旧应用可能读不懂新版本留下的数据，出现闪退或数据损坏。',
        '如果需要卸载，卸载会删除应用里保存的全部歌曲、谱面、设置和登录信息。我已经导出了需要保留的内容，或者接受这个风险。',
        '旧应用启动后可能会自动下载最新代码，或提示更新；旧应用也不支持之后新增的功能。',
      );
    }
    return list;
  }

  function render(box, { esc: e, toast = () => {} }) {
    if (!box) return;
    const bridge = root.DCUpdate,
      siteVersion = document.querySelector('.version')?.textContent?.trim() || '';
    if (!bridge || typeof bridge.info !== 'function') {
      box.innerHTML = `<div class="update-versions"><div><small>网页代码</small><b>${e(siteVersion || '未知')}</b></div></div><p class="field-hint">浏览器每次打开都会读取最新代码，不需要手动更新。${root.DC_ANDROID ? '当前安卓应用版本较旧，没有更新页面：请用返回键打开应用菜单里的“检查更新”。' : '安卓应用 6.8.0 起可以在这里检查更新、只更新代码或回滚到旧版本。'}</p>`;
      return;
    }
    let info = {},
      result = null,
      busy = false,
      confirming = null;
    const read = () => {
      try {
        info = JSON.parse(bridge.info());
      } catch (err) {
        info = {};
      }
    };
    const draw = () => {
      read();
      const p = result?.ok ? plan(info, result) : null;
      const history = Array.isArray(result?.history) ? result.history : [];
      box.innerHTML = `<div class="update-versions"><div><small>${clientName(info)}</small><b>${e(info.app || '未知')}</b><span>${windows(info) ? '数据在程序旁边的 data 文件夹' : 'versionCode ' + e(info.appCode || '—')}</span></div><div><small>已下载的代码</small><b>${e(info.site || siteVersion || '未知')}</b><span>正在运行 ${e(siteVersion || '—')}</span></div></div><label class="check-line"><input id="updateAuto" type="checkbox" ${info.auto !== false ? 'checked' : ''}> 启动时自动检查更新</label><div id="updateResult" class="update-result">${
        !result
          ? '<p class="field-hint">点上面的“检查更新”后，这里列出最新版本和历史版本，可以回滚。</p>'
          : !result.ok
            ? `<p class="field-hint">检查更新失败：${e(result.error || '未知原因')}</p>`
            : `${
                p.upToDate
                  ? `<p class="update-ok">已是最新版本（代码 ${e(result.site)}${result.app ? '，客户端 ' + e(result.app.version) : ''}）。</p>`
                  : `<div class="update-next"><small>下一个版本${p.latest?.prerelease ? ' · <span class="update-pre">预发布</span>' : ''}</small><b>${e(p.siteNewer ? result.site : result.app?.version)}</b><span>${e(p.latest ? '发布于 ' + when(p.latest.date) : '')}</span>${p.latest?.prerelease ? '<p class="field-hint">预发布版本仍在测试，自动检查不会推送它，只有手动检查时才会出现。</p>' : ''}${p.needsApp ? `<p class="update-warn">这个版本更改了客户端本体，必须先更新${windows(info) ? '客户端' : '安卓应用'}，之后再更新代码。</p>` : p.siteNewer && !p.appNewer ? '<p class="field-hint">客户端没有变更，只需要更新代码（从 GitHub 下载有变化的文件）。</p>' : ''}<div class="button-row">${p.appNewer ? `<button id="updateApp" type="button" class="primary">更新客户端 ${e(result.app.version)}</button>` : ''}${p.siteNewer ? `<button id="updateSite" type="button" ${p.canSite ? (p.appNewer ? '' : 'class="primary"') : 'disabled title="请先更新客户端"'}>只更新代码 ${e(result.site)}</button>` : ''}</div></div>`
              }<details class="update-history" ${confirming ? 'open' : ''}><summary>历史版本 ${history.length}</summary><ol>${history
                .map((r) => {
                  const current = r.version === info.site,
                    tooNew = Number(r.minApp || 0) > Number(info.appCode),
                    older = Number(r.app?.code) < Number(info.appCode);
                  return `<li><div><b>${e(r.version)}</b><small>${r.prerelease ? '<span class="update-pre">预发布</span> ' : ''}${e(when(r.date))} · ${r.client ? '客户端有变更' : '仅代码'}${current ? ' · 当前代码' : ''}</small></div><div class="button-row">${
                    current
                      ? ''
                      : `<button type="button" data-rollback-site="${e(r.ref)}" ${tooNew ? 'disabled title="需要更新的客户端"' : ''}>${compare(r.version, info.site) < 0 ? '回滚代码' : '安装此代码'}</button>`
                  }${older && r.app?.file ? `<button type="button" data-rollback-app="${e(r.ref)}">下载此版本客户端</button>` : ''}</div>${confirming && confirming.ref === r.ref ? confirmView(r, confirming.kind) : ''}</li>`;
                })
                .join('')}</ol></details>`
      }</div>`;
      bind();
    };
    const confirmView = (entry, kind) => {
      const list = warnings(entry, info, kind);
      return `<div class="update-confirm" role="group" aria-label="确认风险"><p class="update-warn">${kind === SITE_ONLY ? `回滚代码到 ${e(entry.version)}` : `下载安卓应用 ${e(entry.app?.version || entry.version)}`}：请逐条阅读并勾选。</p>${list
        .map(
          (text, i) =>
            `<label class="check-line"><input type="checkbox" data-update-ack="${i}"> <span>${e(text)}</span></label>`,
        )
        .join(
          '',
        )}<div class="button-row"><button type="button" id="updateConfirmNo">取消</button><button type="button" id="updateConfirmYes" class="danger" disabled>${kind === SITE_ONLY ? '回滚代码' : '在浏览器中下载'}</button></div></div>`;
    };
    const bind = () => {
      const $ = (id) => box.querySelector('#' + id);
      $('updateAuto').onchange = (event) => {
        bridge.setAuto(event.target.checked);
        toast(event.target.checked ? '启动时会自动检查更新' : '已关闭自动检查更新');
      };
      if ($('updateApp')) $('updateApp').onclick = () => bridge.updateApp();
      if ($('updateSite')) $('updateSite').onclick = () => bridge.updateSite();
      box.querySelectorAll('[data-rollback-site]').forEach((button) => {
        button.onclick = () => {
          confirming = { ref: button.dataset.rollbackSite, kind: SITE_ONLY };
          draw();
        };
      });
      box.querySelectorAll('[data-rollback-app]').forEach((button) => {
        button.onclick = () => {
          confirming = { ref: button.dataset.rollbackApp, kind: 'app' };
          draw();
        };
      });
      const acks = [...box.querySelectorAll('[data-update-ack]')];
      acks.forEach((input) => {
        input.onchange = () => ($('updateConfirmYes').disabled = !acks.every((x) => x.checked));
      });
      if ($('updateConfirmNo'))
        $('updateConfirmNo').onclick = () => {
          confirming = null;
          draw();
        };
      if ($('updateConfirmYes'))
        $('updateConfirmYes').onclick = () => {
          if (!acks.every((x) => x.checked) || !confirming) return;
          const { ref, kind } = confirming;
          confirming = null;
          if (kind === SITE_ONLY) bridge.installSite(ref);
          else bridge.openApp(ref);
          draw();
        };
    };
    // 6.12.0: answers come through DCUpdateBus (update-terminal.js), shared with the start-up check.
    // 6.14.0: the check itself is started from the home page only; the last answer is shown here.
    if (!result && root.DCUpdateBus.last) result = root.DCUpdateBus.last;
    const off = root.DCUpdateBus.listen((answer) => {
      if (!box.isConnected) return off();
      busy = false;
      result = answer;
      draw();
    });
    draw();
  }

  root.DCUpdateCenter = { render, plan, warnings, compare, when, clientName };
})(typeof window === 'undefined' ? globalThis : window);
