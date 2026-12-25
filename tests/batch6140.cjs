'use strict';
/* 6.14.0: charts of songs not in use are read only when needed (stubs after saving, loaded on opening and
   for export); the 制谱须知 before the editor (refuse → library, agree with or without the official upload
   notice, withdraw); 检查更新 only on 主页 and only after asking; the terminal's grey 停止 in a phase that
   cannot stop; the account window; the official cover cache (kept time, 0 = off, clear); the 官方公开数据
   page (no login sent, fixed paths). Invented data only; no request leaves the test. */
process.env.DC_TEST_HOME = '1';
process.env.DC_TEST_CONSENT = '1';
const assert = require('node:assert/strict');
const { w, doc, downloads, uiErrors, until, wait } = require('./app-harness.cjs');
const $ = (id) => doc.getElementById(id);

// The official service, invented: only the public paths, and no login header may be sent.
const official = [];
const harnessFetch = w.fetch;
w.fetch = async (input, init = {}) => {
  const url = new URL(String(input), w.location.href);
  if (url.hostname === 'dancedemo.shenghuayule.com') {
    official.push({ url, headers: init.headers || {} });
    const json = (v) =>
      new w.Response(JSON.stringify(v), { headers: { 'content-type': 'application/json' } });
    if (url.pathname.endsWith('/GetMusicRankingNew'))
      return json({
        RecordCount: 31,
        List: [
          {
            MusicID: 77,
            Name: 'Fixture <Song>',
            Cover: 'https://asset-music.oss-cn-shanghai.aliyuncs.com/x.jpg/200',
            MusicDataItemList: [
              { MusicLev: 11, MusicLevel: 3, UserName: '甲' },
              { MusicLev: 14, MusicLevel: 15, UserName: '乙' },
            ],
          },
        ],
      });
    if (url.pathname.endsWith('/GetRankByMusicID'))
      return json([
        {
          LvIndex: 1,
          LvName: '甲',
          LvCityName: '城',
          Score: 50100,
          PercentScore: '99.40',
          AllComFlag: '1',
          MissCount: 0,
        },
      ]);
    if (url.pathname.endsWith('/GetStrictRankByMusicID')) return json([]);
    if (url.pathname.endsWith('/ScoreRank') || url.pathname.endsWith('/ScoreRankMonth'))
      return json([{ Index: 1, Name: '积分王', Score: 123456 }]);
    if (url.pathname.endsWith('/GetTeamList'))
      return json({
        RecordCount: 1,
        List: [{ TeamName: '战队', TeamLv: 3, CurrentCount: 9, MaxMember: 50, TeamPoint: 99 }],
      });
    if (url.pathname.endsWith('/GetRank')) return json([]);
    return json([]);
  }
  if (url.hostname.endsWith('.aliyuncs.com'))
    return new w.Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/jpeg' } });
  return harnessFetch(input, init);
};

(async () => {
  try {
    await until(() => w.DC?.state && $('boot').hidden, 'boot');
    const qa = w.__qa;

    // A second song: the library exported and imported again.
    w.DCPages.show('library');
    $('libManageBtn').click();
    $('libPickAll').click();
    $('libExportPicked').click();
    $('packageExportForm').dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true }));
    await until(() => downloads.length && !w.DCTask.busy, 'export');
    $('libManageDone').click();
    const zip = downloads.at(-1);
    await qa.importFiles([new w.File([await zip.arrayBuffer()], 'copy.zip', { type: 'application/zip' })]);
    await until(() => w.DC.state.songs.length === 2, 'import');

    // ---- Charts on demand: after saving, only the song in use holds its notes. ----
    w.DC.flushSave(false);
    await until(
      () =>
        w.DC.state.songs
          .filter((s) => s.id !== w.DC.state.activeSongId)
          .every((s) => s.charts.every((c) => c.stub)),
      'others become stubs',
    );
    assert(w.DC.state.songs.find((s) => s.id === w.DC.state.activeSongId).charts.every((c) => !c.stub));
    const other = w.DC.state.songs.find((s) => s.id !== w.DC.state.activeSongId),
      stub = other.charts[0];
    assert(
      !('notes' in stub) && Number.isFinite(stub.noteCount) && stub.bytes > 0,
      'a stub keeps its figures',
    );
    // The library still shows every difficulty with its level.
    w.DCPages.show('library');
    assert.equal(doc.querySelectorAll('[data-lib-song]').length, 2);
    // Work that reads another song pins it while it runs (a save in between would trim it again).
    w.DCCharts.pin(other.id, 'test');
    const live = await w.DCCharts.ensure(other.id);
    assert(
      live.charts.every((c) => Array.isArray(c.notes)),
      'loaded when needed',
    );
    w.DCCharts.unpin(other.id, 'test');

    // ---- 制谱须知 ----
    assert.equal(w.DCChartConsent.agreed(), false, 'not agreed by default');
    const openEditor = async () => {
      w.DCPages.show('library');
      doc.querySelector('[data-lib-song]').click();
      const chip = doc.querySelector('[data-lib-chart]');
      chip.click();
      $('libOpenEditor').click();
      await until(() => $('consentDialog'), 'consent asked');
    };
    await openEditor();
    assert.equal(doc.documentElement.dataset.appPage, 'library', 'not in the editor yet');
    const items = [...doc.querySelectorAll('[data-consent-item]')];
    assert.equal(items.length, 2);
    assert.match(doc.querySelector('.consent-item').textContent, /第三方工具/);
    assert($('consentNext').disabled, 'every item first');
    items[0].checked = true;
    items[0].dispatchEvent(new w.Event('change'));
    assert($('consentNext').disabled);
    // Refusing: back to the library, asked again next time.
    $('consentRefuse').click();
    $('consentLeave').click();
    await until(() => !$('consentDialog'), 'closed');
    await wait(20);
    assert.equal(doc.documentElement.dataset.appPage, 'library');
    assert.equal(w.DCChartConsent.agreed(), false);
    // Direct calls to show('editor') are held too.
    w.DCPages.show('editor');
    await until(() => $('consentDialog'), 'asked again');
    assert.equal(doc.documentElement.dataset.appPage, 'library');
    const tickAll = () =>
      doc.querySelectorAll('[data-consent-item]').forEach((b) => {
        b.checked = true;
        b.dispatchEvent(new w.Event('change'));
      });
    tickAll();
    $('consentNext').click();
    // 有: the official notice, two dated sections by Kanami, the upload link; read to the end.
    $('consentUpload').click();
    const notices = [...doc.querySelectorAll('.consent-notice summary')].map((s) => s.textContent);
    assert(notices.some((t) => t.includes('2025-09-29') && t.includes('Kanami')));
    assert(notices.some((t) => t.includes('2025-10-16')));
    assert(
      doc.querySelector('.consent-link a').href.startsWith('https://danceweb.shenghuayule.com/MusicMaker/'),
    );
    await wait(30); // jsdom has no layout: the list counts as read to the end
    assert(!$('consentAgree').disabled);
    $('consentAgree').click();
    await until(() => doc.documentElement.dataset.appPage === 'editor', 'editor after agreeing');
    assert.equal(JSON.parse(w.localStorage.getItem('dc-studio-chart-consent')).upload, true);
    // Withdrawn under 关于 → 制谱须知 (6.17.10; was in the settings): the editor goes, and 没有 reminds where
    // to withdraw.
    w.DCPages.show('about');
    doc.querySelector('[data-page-tool="consent"]').click();
    assert.match($('consentAbout').textContent, /已于/);
    assert.match($('consentAbout').textContent, /官方自制谱上传须知/);
    $('consentWithdraw').click();
    assert.equal(w.DCChartConsent.agreed(), false);
    assert.notEqual(doc.documentElement.dataset.appPage, 'editor');
    if ($('modal').open) $('modal').close();
    await openEditor();
    tickAll();
    $('consentNext').click();
    $('consentNoUpload').click();
    assert.match(doc.querySelector('#consentDialog').textContent, /撤回同意/);
    $('consentAgree').click();
    await until(() => doc.documentElement.dataset.appPage === 'editor', 'editor (no upload)');
    assert.equal(JSON.parse(w.localStorage.getItem('dc-studio-chart-consent')).upload, false);

    // ---- The editor shows the song in use only: no song list, no delete, no 新建 ----
    // 6.15.0: the figures are in 谱面信息 → 歌曲信息, and the 歌曲库 button goes back to choose a difficulty.
    assert($('songStats').textContent.includes('分组'));
    for (const id of [
      'songLibrary',
      'chartList',
      'deleteSongBtn',
      'mergeSongsBtn',
      'importBtn',
      'exportBtn',
      'newChartBtn',
    ])
      assert(!$(id), id + ' is gone');
    $('homeBtn').click();
    assert.equal(doc.documentElement.dataset.appPage, 'library');
    assert.equal($('libSheet').hidden, false, 'the song in use, ready to choose a difficulty');

    // ---- 检查更新: on 主页 only, after asking ----
    w.DCPages.show('home');
    let opened = 0;
    const realOpen = w.DCUpdateTerminal.open;
    w.DCUpdateTerminal.open = () => opened++;
    $('homeUpdateBtn').click();
    assert.equal(opened, 0, 'asks first');
    assert($('homeUpdateGo'));
    $('homeUpdateGo').click();
    assert.equal(opened, 1);
    w.DCUpdateTerminal.open = realOpen;
    assert.match($('homeUpdateBtn').textContent, /检查更新/);
    // 6.17.10: checking by hand is in 应用设置 → 更新与诊断.
    w.DCWebSettings.open();
    assert(doc.querySelector('#settingsPage-update [data-settings-launch="update"]'));
    $('modal').close();
    assert(!doc.querySelector('[data-page-tool="update"]'));

    // ---- The terminal: 停止 turns grey where the work cannot stop ----
    let release;
    const job = w.DCTask.run('测试写入', async (t) => {
      t.step('一');
      await wait(900); // long enough for the terminal to show
      t.commit();
      await new Promise((r) => (release = r));
    });
    await until(() => release, 'commit reached');
    const stop = $('taskStop');
    assert(stop.disabled && stop.classList.contains('locked') && /不能停止/.test(stop.textContent));
    release();
    await job;

    // ---- Official covers: kept for the chosen time; 0 keeps none; clearing ----
    const O = w.DCOfficialCovers;
    assert.equal(O.hours(), 24, '24 hours by default');
    let asked = 0;
    const look = async () => {
      asked++;
      return 'https://asset-music.oss-cn-shanghai.aliyuncs.com/77.jpg/200';
    };
    const first = await O.get(77, look),
      again = await O.get(77, look);
    assert.equal(asked, 1, 'not asked again while fresh');
    assert(first && first === again);
    assert.equal((await O.stats()).count, 1);
    await O.tidy(Date.now() + 25 * 3600000);
    assert.equal((await O.stats()).count, 0, 'gone after its time');
    await O.get(77, look);
    assert.equal(asked, 2);
    await O.clear();
    assert.equal((await O.stats()).count, 0);
    O.setHours(0);
    await O.get(77, look);
    await O.get(77, look);
    assert.equal(asked, 4, '0: asked every time');
    assert.equal((await O.stats()).count, 0, '0: nothing kept');
    O.setHours(24);

    // ---- 官方公开数据 (6.15.0: 排行榜 in the account window, for 游客 too) ----
    official.length = 0;
    w.DCPages.show('home');
    assert(!doc.querySelector('[data-home="public"]'), 'no separate page any more');
    $('accountBtn').click();
    await until(() => $('accountGuest'), 'guest entry');
    const pickerRows = [...doc.querySelectorAll('.account-picker-row')];
    assert(pickerRows.at(-2).contains($('accountGuest')) && pickerRows.at(-1).contains($('accountAdd')));
    $('accountGuest').click();
    // 6.16.0: a guest starts on its 概览, with the entries it can open.
    await until(() => doc.querySelector('[data-guest-go="ranking"]'), 'guest overview');
    assert.deepEqual(
      [...doc.querySelectorAll('[data-guest-go]')].map((b) => b.dataset.guestGo),
      ['ranking', 'shop'],
    );
    assert.match($('accountBody').textContent, /需要登录/);
    doc.querySelector('[data-guest-go="ranking"]').click();
    await until(() => doc.querySelector('.pub-song'), 'song list');
    assert(w.DCAccount.isGuest());
    const publicBody = {
      get textContent() {
        return $('accountBody').textContent;
      },
    };
    const tab = (k) => doc.querySelector('[data-account-tab="' + k + '"]');
    assert.equal(tab('ranking').hidden, false);
    assert.equal(tab('shop').hidden, false);
    assert(tab('scores').hidden && tab('bag').hidden, 'login-only parts are hidden');
    assert.match(doc.querySelector('.pub-song b').textContent, /Fixture <Song>/, 'names are text');
    assert.match(publicBody.textContent, /游客模式不支持/);
    assert(doc.querySelector('[data-pub-mode="machine"]').disabled, '本店排名 grey for a guest');
    const songAsk = official.find((r) => r.url.pathname.endsWith('/GetMusicRankingNew'));
    assert.equal(songAsk.url.searchParams.get('musicIndex'), '1');
    assert.equal(songAsk.url.searchParams.get('machineRank'), 'false');
    doc.querySelector('[data-pub-cat="5"]').click();
    await until(() => official.some((r) => r.url.searchParams.get('musicIndex') === '5'), 'category');
    await until(() => doc.querySelector('[data-pub-song]'), 'list again');
    doc.querySelector('[data-pub-slot="14"]').click();
    await until(() => doc.querySelector('.pub-rank li'), 'song ranking');
    assert(
      official.some(
        (r) => r.url.pathname.endsWith('/GetRankByMusicID') && r.url.searchParams.get('lvNew') === '14',
      ),
    );
    $('pubSongBack').click();
    await until(() => doc.querySelector('[data-pub-mode="strict"]'), 'back to the list');
    doc.querySelector('[data-pub-mode="strict"]').click();
    await until(() => doc.querySelector('[data-pub-slot="11"]'), 'strict list');
    doc.querySelector('[data-pub-slot="11"]').click();
    await until(() => doc.querySelector('.pub-empty:not(.pub-loading)'), 'strict ranking');
    assert(official.some((r) => r.url.pathname.endsWith('/GetStrictRankByMusicID')));
    doc.querySelector('[data-pub-tab="score"]').click();
    await until(() => /积分王/.test(publicBody.textContent), 'score ranking');
    doc.querySelector('[data-pub-score="month"]').click();
    await until(() => official.some((r) => r.url.pathname.endsWith('/ScoreRankMonth')), 'month');
    doc.querySelector('[data-pub-tab="ladder"]').click();
    await until(() => /没有返回数据/.test(publicBody.textContent), 'empty ladder');
    doc.querySelector('[data-pub-tab="team"]').click();
    await until(() => /战队/.test(publicBody.textContent), 'teams');
    assert(
      official.every((r) => !('Authorization' in r.headers)),
      'no login is sent',
    );
    await assert.rejects(w.DCPublicData.get('/api/User/GetInfo'), /接口路径无效/);
    w.DCAccount.back();
    w.DCPages.show('home');

    // ---- The account window: it opens even with no account saved, for 游客查看 ----
    $('accountBtn').click();
    await until(() => doc.querySelector('.account-picker'), 'picker');
    $('accountAdd').click();
    await until(() => $('accountPage') && $('accountPage').dataset.view === 'login', 'login');
    assert(!w.DCAccount.isGuest(), 'logging in leaves 游客');
    w.DCAccount.back();

    assert.equal(uiErrors.length, 0, uiErrors.map(String).join('\n'));
    console.log('6.14.0 batch: charts on demand, 制谱须知, 检查更新, grey 停止, cover cache, 官方公开数据');
    process.exit(0);
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
})();
