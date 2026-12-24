'use strict';
/* Song groups: normalising, list, sorting, the tidy-up dialog, batch export and import; and the screen direction. */
const assert = require('node:assert/strict');
const { w, doc, downloads, uiErrors, wait, until } = require('./app-harness.cjs');
const $ = (id) => doc.getElementById(id),
  plain = (x) => JSON.parse(JSON.stringify(x));
(async () => {
  try {
    await until(() => w.DC?.state && $('boot').hidden, 'boot');
    const C = w.DCCore,
      qa = w.__qa,
      pack = (title) =>
        new File(
          [
            C.zipStore([
              {
                name: 'a.mc',
                data: new TextEncoder().encode(
                  JSON.stringify(
                    C.toMC(
                      C.validateChart({
                        name: title,
                        bpm: 120,
                        audioName: 'local.wav',
                        notes: [{ id: 'n', lane: 0, beat: 1, end: null }],
                      }),
                      { title, artist: 'QA' },
                    ),
                  ),
                ),
              },
              { name: 'local.wav', data: new Uint8Array([1, 2, 3, title.length]) },
            ]),
          ],
          title + '.zip',
          { type: 'application/zip' },
        ),
      own = () => w.DC.state.songs.filter((s) => s.song.artist === 'QA'),
      // 6.14.0: the songs are listed on the library page only (the editor no longer has a song list).
      shown = () => {
        w.DCPages.show('library');
        return [...doc.querySelectorAll('#libPageList [data-lib-song] > b')].map((e) => e.textContent);
      },
      sortBy = (id) => {
        w.DCPages.show('library');
        $('libSortBtn').click();
        doc.querySelector(`[data-lib-sort="${id}"]`).click();
      },
      groupOf = (title) => {
        const s = w.DC.state;
        return s.library.groups.find((g) => g.id === s.songs.find((x) => x.song.title === title).groupId)
          ?.name;
      },
      submit = (form) => form.dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true })),
      pick = (el, value) => {
        el.value = value;
        el.dispatchEvent(new w.Event('change'));
      },
      tick = (title) => {
        const id = w.DC.state.songs.find((s) => s.song.title === title).id,
          el = doc.querySelector(`[data-manager-song="${id}"]`);
        el.checked = true;
        el.dispatchEvent(new w.Event('change'));
      };

    // Old projects have no groups; unknown group numbers and repeated groups are dropped.
    const raw = plain(w.DC.state);
    delete raw.library;
    raw.songs[0].groupId = 'gone';
    let clean = w.DCProject.normalize(raw);
    assert.deepEqual(plain(clean.library), { sort: 'added', groups: [] });
    assert.equal(clean.songs[0].groupId, '');
    raw.library = {
      sort: 'x',
      groups: [{ id: 'g', name: 'A' }, { id: 'g', name: 'B' }, null, { name: 'C' }],
    };
    clean = w.DCProject.normalize(raw);
    assert.deepEqual(plain(clean.library), { sort: 'added', groups: [{ id: 'g', name: 'A', open: true }] });

    for (const title of ['夏夜', 'Zenith', '爱', 'aurora']) await qa.importFiles([pack(title)]);
    assert.equal(own().length, 4);

    // A-Z sorts Chinese titles by pinyin among the others.
    const added = shown();
    sortBy('name');
    const own4 = (list) => list.filter((t) => ['夏夜', 'Zenith', '爱', 'aurora'].includes(t)),
      sorted = own4(shown());
    assert.deepEqual([...sorted].sort(), [...own4(added)].sort());
    assert(sorted.indexOf('aurora') < sorted.indexOf('Zenith'));
    assert(sorted.indexOf('爱') < sorted.indexOf('夏夜'), 'ai before xia');
    // 6.7.0: a third order, by artist, then back to the order of adding.
    sortBy('artist');
    assert.equal(w.DC.state.library.sort, 'artist');
    sortBy('added');
    assert.deepEqual(shown(), added, 'back to the order of adding');

    // Ticked songs go into a new group (歌曲库 → ⚙ 管理 → 分组管理).
    $('libManageBtn').click();
    $('libGroupsBtn').click();
    assert($('managerExport').disabled);
    tick('夏夜');
    tick('爱');
    $('managerGroupName').value = '华语 <b>';
    submit($('managerNew'));
    assert.equal(groupOf('夏夜'), '华语 <b>');
    assert.equal(groupOf('爱'), '华语 <b>');
    assert.equal(groupOf('Zenith'), undefined);
    const tabName = () =>
      [...doc.querySelectorAll('[data-lib-tab]')].find(
        (b) => b.dataset.libTab !== 'all' && b.dataset.libTab !== 'none',
      );
    w.DCPages.refresh();
    assert.match(tabName().textContent, /^华语 <b>/, 'names are text');
    assert.equal(tabName().querySelector('b'), null);
    $('managerGroupName').value = '华语 <b>';
    submit($('managerNew'));
    assert.equal(w.DC.state.library.groups.length, 1, 'no second group of that name');

    // A song is in one group only.
    $('managerGroupName').value = '欧美';
    submit($('managerNew'));
    tick('Zenith');
    pick($('managerTarget'), w.DC.state.library.groups[1].id);
    assert.equal(groupOf('Zenith'), '欧美');
    tick('爱');
    pick($('managerTarget'), w.DC.state.library.groups[1].id);
    assert.equal(groupOf('爱'), '欧美');
    tick('爱');
    pick($('managerTarget'), '-');
    assert.equal(groupOf('爱'), undefined);

    // Export of ticked songs keeps the groups; importing gives them back.
    tick('夏夜');
    tick('爱');
    downloads.length = 0;
    $('managerExport').click();
    assert.equal($('exportScope').value, 'chosen');
    submit($('packageExportForm'));
    // Covers drawn in the background are blob URLs too: the export is the ZIP.
    const isZip = (b) => !/^image\//.test(b.type);
    await until(() => downloads.some(isZip), 'export');
    const data = await downloads.filter(isZip).at(-1).arrayBuffer(),
      files = await C.unzip(data),
      manifest = JSON.parse(new TextDecoder().decode(files.find((f) => f.name === 'dc-library.json').data));
    // 6.11.1: the group is the folder a song sits in, not a field of the package. Characters a folder
    // name cannot hold become _.
    assert.deepEqual(
      manifest.songs.map((s) => [s.song.title, s.group, s.folder.split('/').length]),
      [
        ['夏夜', undefined, 3],
        ['爱', undefined, 2],
      ],
    );
    assert(manifest.songs[0].folder.startsWith('华语 _b_/'));
    assert(files.some((f) => f.name.startsWith('华语 _b_/夏夜-')));
    if ($('modal').open) $('modal').close();
    $('libGroupsBtn').click();
    doc.querySelector('[data-manager-remove]').click();
    assert.equal(groupOf('夏夜'), undefined, 'dissolving a group keeps its songs');
    assert.equal(own().length, 4);
    $('modal').close();
    const target = qa.groupFor('收件箱');
    await qa.importFiles([new File([data], 'songs.zip', { type: 'application/zip' })], target);
    const group = (s) => w.DC.state.library.groups.find((g) => g.id === s.groupId)?.name,
      fresh = own().slice(4);
    assert.deepEqual(plain(fresh.map((s) => [s.song.title, group(s)])), [
      ['夏夜', '华语 _b_'],
      ['爱', '收件箱'],
    ]);

    $('libManageDone').click();

    // The Android application turns the screen itself; the same direction is not sent twice.
    const sent = [];
    w.DCScreen = { direction: (value) => sent.push(value) };
    const settings = qa.project().settings;
    settings.screenMode = 'landscape';
    qa.layout();
    qa.layout();
    settings.landscapeFlip = true;
    qa.layout();
    settings.screenMode = 'portrait';
    qa.layout();
    settings.screenMode = 'free';
    qa.layout();
    assert.deepEqual(sent, ['landscape', 'landscape-reverse', 'portrait', 'system']);
    await wait(50);
    assert.equal(uiErrors.length, 0, uiErrors.map(String).join(';'));
    console.log(
      'PASS song groups, pinyin order, batch move / export / import, folding and screen direction.',
    );
  } finally {
    w.__qa?.pause();
    w.close();
  }
})()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
