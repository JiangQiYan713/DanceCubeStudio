'use strict';
/* 6.18.6 新版内置歌曲: TAPE ERROR - 41 第 2 版（大师 0 级 + 曲绘）. A copy still exactly the first version is
   replaced by the new one; a copy the user changed stays and the new version is added beside it. */
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const { w, doc, until } = require('./app-harness.cjs');
const $ = (id) => doc.getElementById(id);
const tapes = () => w.DC.state.songs.filter((s) => s.song.title === 'TAPE ERROR - 41');
const REV = 'dc-studio-builtin-rev';

(async () => {
  await until(() => w.DC?.state && $('boot').hidden && w.DCBuiltin, 'boot');
  const C = w.DCCore,
    b = w.DCBuiltin.list.find((x) => x.id === 'tape-error-41');
  assert.equal(b.revision, 2);
  // The package of this version: 大师 0 级 with its picture.
  const file = fs.readFileSync(path.join(__dirname, '../dist/assets/builtin/tape-error-41.zip')),
    entries = await C.unzip(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)),
    mcEntry = entries.find((e) => e.name === '1743234864.mc'),
    mc = JSON.parse(new TextDecoder().decode(mcEntry.data));
  assert.equal(mc.meta.background, '可显示区域.jpg');
  assert.deepEqual([mc.extra.dc_studio_v2.tier, mc.extra.dc_studio_v2.level], [3, 0]);
  const jpg = entries.find((e) => e.name === '可显示区域.jpg');
  assert(
    jpg && jpg.data.length < 250 * 1024 && jpg.data[0] === 0xff && jpg.data[1] === 0xd8,
    'JPEG under 250 KB',
  );
  // The first version, as users have it: 专家 12, no picture.
  mc.meta.background = '';
  Object.assign(mc.extra.dc_studio_v2, { tier: 2, level: 12 });
  const first = () =>
    new w.File(
      [
        C.zipStore([
          { name: '1743234864.mc', data: new TextEncoder().encode(JSON.stringify(mc, null, 2)) },
          entries.find((e) => e.name === '1743234864.ogg'),
        ]),
      ],
      'TAPE ERROR - 41.zip',
      { type: 'application/zip' },
    );
  await new Promise((r) => setTimeout(r, 1500)); // (the start-up check has run: nothing to update)
  assert.equal(tapes().length, 0);

  // 1. Unchanged first version → replaced.
  await w.__qa.importFiles([first()]);
  await until(() => tapes().length === 1, 'first version imported');
  assert.equal(await w.DCBuiltin.fingerprintOf(tapes()[0].id), b.previous[0], 'the first version as shipped');
  w.localStorage.removeItem(REV);
  await w.DCBuiltin.upgrade();
  await until(() => tapes().length === 1 && !w.DCTask.busy, 'replaced', 30000);
  const now = tapes()[0];
  assert.equal(await w.DCBuiltin.fingerprintOf(now.id), b.fingerprint, 'the new version');
  const chart =
    (await w.DCBuiltin.fingerprintOf(now.id), w.DC.state.songs.find((s) => s.id === now.id).charts[0]);
  assert.deepEqual([chart.level, chart.tier, chart.backgroundName], [0, 3, '可显示区域.jpg']);
  assert.equal(JSON.parse(w.localStorage.getItem(REV))['tape-error-41'], 2);
  // Run again: nothing changes.
  await w.DCBuiltin.upgrade();
  assert.equal(tapes().length, 1);

  // 2. A changed first version stays; the new one is added beside it.
  w.__qa.deleteSong(now.id);
  await until(() => $('deleteLocalSaved'), 'delete window');
  $('deleteLocalSaved').checked = true;
  $('deleteLocalSaved').onchange();
  $('deleteLocalConfirm').click();
  await until(() => !tapes().length && !w.DCTask.busy, 'deleted', 20000);
  await w.__qa.importFiles([first()]);
  await until(() => tapes().length === 1, 'first version again');
  const mine = tapes()[0];
  w.__qa.switchSong(mine.id);
  await until(() => w.DC.currentChart?.notes?.length === 1162, 'opened');
  // the user's own change: 等级 13
  $('level').value = '13';
  $('level').dispatchEvent(new w.Event('change'));
  await until(() => w.DC.currentChart.level === 13, 'level changed');
  w.localStorage.removeItem(REV);
  await w.DCBuiltin.upgrade();
  await until(() => tapes().length === 2 && !w.DCTask.busy, 'new version beside it', 30000);
  assert(
    tapes().some((s) => s.id === mine.id),
    'the changed copy is kept',
  );
  const prints = await Promise.all(tapes().map((s) => w.DCBuiltin.fingerprintOf(s.id)));
  assert(prints.includes(b.fingerprint));
  console.log('builtin6186 ok');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
