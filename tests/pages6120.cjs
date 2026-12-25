'use strict';
/* 6.12.0: the start-up steps, 主页 and its pages, the library page, the back key, saving every N seconds,
   the update terminal (browser and Android bridge, stopping), and the library copy to a chosen folder
   through a stand-in for the Android bridge. Invented data only. */
process.env.DC_TEST_AUTOSAVE = '1';
process.env.DC_TEST_HOME = '1';
const assert = require('node:assert/strict');
const { w, doc, uiErrors, until, wait } = require('./app-harness.cjs');
const $ = (id) => doc.getElementById(id);
(async () => {
  try {
    await until(() => w.DC?.state && $('boot').hidden, 'boot');

    // Start-up: five steps, each finished; the app opens on 主页.
    const steps = [...doc.querySelectorAll('#bootSteps .boot-step')];
    assert.equal(steps.length, 5);
    assert(
      steps.every((li) => /\b(ok|skip|warn)\b/.test(li.className)),
      steps.map((li) => li.className).join(),
    );
    assert.match(steps[0].textContent, /已校验/);
    assert.match(steps[2].textContent, /浏览器版本/);
    assert.match(steps[3].textContent, /未登录/);
    assert.equal(doc.documentElement.dataset.appPage, 'home');
    assert.equal($('homePage').hidden, false);
    assert.match($('homeLibraryCount').textContent, /1 首歌曲/);

    // 本地歌曲库 (6.13.0): the songs, search, a chosen song, a difficulty, then 编辑.
    doc.querySelector('[data-home="library"]').click();
    assert.equal($('libraryPage').hidden, false);
    assert.equal($('homePage').hidden, true);
    assert.equal(doc.querySelectorAll('[data-lib-song]').length, 1);
    const title = w.DC.state.songs[0].song.title;
    $('libSearch').value = 'no-such-song-zz';
    $('libSearch').oninput();
    assert.equal(doc.querySelectorAll('[data-lib-song]').length, 0);
    assert.match($('libPageList').textContent, /没有找到/);
    $('libSearch').value = title.slice(0, 2);
    $('libSearch').oninput();
    assert.equal(doc.querySelectorAll('[data-lib-song]').length, 1);
    doc.querySelector('[data-lib-song]').click();
    assert(doc.querySelector('#libSheet h3').textContent.includes(title));
    if (w.DC.state.songs[0].charts.length > 1) assert($('libOpenEditor').disabled, 'a difficulty first');
    doc.querySelector('[data-lib-chart]').click();
    assert.equal($('libOpenEditor').disabled, false);
    assert.match($('libOpenEditor').textContent, /✏️\s*编辑/);
    $('libOpenEditor').click();
    await until(() => doc.documentElement.dataset.appPage === 'editor', 'editor').catch((e) => {
      throw Error(e.message + ' ' + JSON.stringify(w.DCTask.history()[0]) + ' ' + $('taskLog')?.textContent);
    });
    assert.equal($('libraryPage').hidden, true);

    // Back key: editor → library → home → leave the app.
    assert.equal(w.DCBack(), true);
    assert.equal(doc.documentElement.dataset.appPage, 'library');
    assert.equal(w.DCBack(), true);
    assert.equal(doc.documentElement.dataset.appPage, 'home');
    assert.equal(w.DCBack(), false);

    // 工具 and 关于.
    doc.querySelector('[data-home="tools"]').click();
    assert.equal($('toolsPage').hidden, false);
    // 6.17.10: 工具 keeps the tools only; 存储明细 (and 键位测试, 运行记录) moved to 应用设置, 试玩 to the library.
    assert.deepEqual(
      [...doc.querySelectorAll('#toolsPage [data-page-tool]')].map((b) => b.dataset.pageTool),
      ['rec', 'skin', 'convert'],
    );
    doc.querySelector('#toolsPage [data-page-home]').click();
    w.DCWebSettings.open();
    doc.querySelector('[data-settings-tab="storage"]').click();
    doc.querySelector('[data-settings-launch="storage"]').click();
    await until(() => $('modal').open && $('storageReport'), 'storage panel');
    $('modal').close();
    doc.querySelector('[data-home="about"]').click();
    assert.equal($('aboutPage').hidden, false);
    // The editor's own tool buttons still choose tools (6.12.0 tiles use data-page-tool).
    assert(doc.querySelector('[data-tool="hold"]'));
    assert(!doc.querySelector('#toolsPage [data-tool]'));

    // Saving every N seconds: the default is 60, a change waits, leaving the page writes it.
    w.localStorage.removeItem('dc-studio-autosave-seconds');
    assert.equal(w.DCAutosave.seconds(), 60);
    w.DCPages.show('editor');
    $('creator').value = 'Waiting save';
    $('creator').dispatchEvent(new w.Event('input', { bubbles: true }));
    $('creator').dispatchEvent(new w.Event('change', { bubbles: true }));
    await wait(400);
    assert.match($('saveState').textContent, /有未保存的修改 · 60 秒内/);
    w.dispatchEvent(new w.Event('pagehide'));
    await until(() => /已自动保存|已保存/.test($('saveState').textContent), 'saved on pagehide');
    w.DCAutosave.set(0);
    assert.equal(w.DCAutosave.seconds(), 0);
    w.DCAutosave.set(30, true);
    assert.equal(w.DCAutosave.seconds(), 30);
    assert.equal(w.DCAutosave.notice(), true);
    w.DCAutosave.set(0, false);

    // 设置 → 保存与同步: in a browser the folder copy is not offered.
    $('settingsBtn').click();
    await until(() => doc.getElementById('saveCenter'), 'settings');
    assert.match($('saveCenter').textContent, /仅安卓客户端可用/);
    assert.equal(doc.querySelectorAll('#autosaveSeconds option').length, 6);
    $('modal').close();

    // Update terminal in a browser: files.json of the site is read again.
    w.DCUpdateTerminal.open();
    await until(() => /已是最新版本/.test($('updateLog')?.textContent || ''), 'browser check').catch((e) => {
      throw Error(e.message + ': ' + $('updateLog')?.textContent);
    });
    $('modal').close();

    // Update terminal with the Android bridge: the app's steps are lines; 停止 ends the wait.
    const calls = [];
    w.DCUpdate = {
      info: () => JSON.stringify({ bridge: 1, app: '6.12.0', appCode: 61200, site: '6.12.0', auto: true }),
      check() {
        calls.push('check');
        setTimeout(() => w.DCUpdateLog('确定最新提交…'), 5);
        setTimeout(() => w.DCUpdateResult(JSON.stringify({ ok: true, site: '6.12.0', history: [] })), 20);
      },
      cancel: () => calls.push('cancel'),
    };
    w.DCUpdateTerminal.open();
    await until(() => /已是最新版本/.test($('updateLog').textContent), 'bridge check');
    assert.match($('updateLog').textContent, /确定最新提交/);
    $('modal').close();
    w.DCUpdate.check = () => calls.push('slow check');
    w.DCUpdateTerminal.open();
    $('updateStop').click();
    assert.match($('updateLog').textContent, /已停止/);
    assert(calls.includes('cancel'));
    $('modal').close();
    delete w.DCUpdate;

    // The library copy in a chosen folder, through a stand-in for SyncBridge.
    const files = new Map(),
      removed = [];
    let open = null;
    w.DCSync = {
      status: () =>
        JSON.stringify({ bridge: 1, enabled: true, chosen: true, granted: true, name: '主存储/DC' }),
      begin(path) {
        open = { path, parts: [] };
        return true;
      },
      chunk(data) {
        open.parts.push(Buffer.from(data, 'base64'));
        return true;
      },
      finish() {
        files.set(open.path, Buffer.concat(open.parts));
        return true;
      },
      remove(path) {
        removed.push(path);
        for (const k of [...files.keys()]) if (k === path || k.startsWith(path + '/')) files.delete(k);
        return true;
      },
    };
    const S = w.DCLibrarySync,
      song = w.DC.state.songs[0];
    let result = await S.run(true);
    assert.equal(result.error, '', result.error);
    const paths = [...files.keys()];
    assert(paths.length >= 2, paths.join());
    assert(
      paths.every((p) =>
        p.startsWith(title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 80) + '-' + song.id.slice(0, 6) + '/'),
      ),
      paths.join(),
    );
    assert(paths.some((p) => p.endsWith('.mc')));
    const media = paths.find((p) => !p.endsWith('.mc') && !p.endsWith('.json'));
    assert(media, 'media copied too');
    // Nothing changed: nothing is written again.
    const before = files.size;
    files.clear();
    result = await S.run(false);
    assert.equal(result.files, 0);
    assert.equal(files.size, 0);
    // The song moves into a group: its folder moves inside the group's folder.
    // A forgotten list (another folder chosen): everything is written again.
    w.localStorage.removeItem('dc-studio-sync-index');
    result = await S.run(true);
    assert.equal(result.error, '', result.error);
    assert.equal(files.size, before);
    w.__qa.project().songs[0].groupId = w.__qa.groupFor('收藏 A');
    result = await S.run(false);
    assert.equal(result.error, '');
    assert(
      removed.some((p) => !p.includes('/')),
      'old folder removed: ' + removed.join(),
    );
    assert(
      [...files.keys()].every((p) => p.startsWith('收藏 A/')),
      [...files.keys()].join(),
    );
    delete w.DCSync;

    await wait(50);
    assert.equal(uiErrors.length, 0, uiErrors.map(String).join(';'));
    console.log(
      'PASS start-up steps, home / library / tools / about pages, back key, autosave interval, update terminal, folder copy.',
    );
    process.exit(0);
  } catch (e) {
    console.error(e);
    process.exit(1);
  }
})();
