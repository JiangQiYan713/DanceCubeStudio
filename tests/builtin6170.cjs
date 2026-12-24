'use strict';
/* 6.17.0 内置歌曲: TAPE ERROR - 41 is added once at start; deleted, it stays deleted until 设置 → 备份与恢复
   → 内置歌曲 puts it back; its BPM changes and SV survive the package. */
process.env.DC_TEST_HOME = '1';
process.env.DC_TEST_BUILTIN = '1';
const assert = require('node:assert/strict');
const { w, doc, until } = require('./app-harness.cjs');
const $ = (id) => doc.getElementById(id);
const tape = () => w.DC.state.songs.find((s) => s.song.title === 'TAPE ERROR - 41');

(async () => {
  await until(() => w.DCBuiltin && w.DC.state, 'app');
  await until(() => tape(), 'the new built-in song is added at start', 30000);
  assert.ok(
    w.DC.state.songs.some((s) => s.song.title === 'Crush BETA(VIP)'),
    'Crush is still there',
  );
  await until(() => w.localStorage.getItem('dc-studio-builtin') === '["tape-error-41"]', 'marked as added');
  const chart = w.DC.state.songs.find((s) => s.song.title === 'TAPE ERROR - 41').charts[0];
  assert.equal(String(chart.filename).split('/').pop(), '1743234864.mc');
  // Delete it: it does not come back by itself.
  w.__qa.deleteSong(tape().id);
  await until(() => $('deleteLocalSaved'), 'delete window');
  $('deleteLocalSaved').checked = true;
  $('deleteLocalSaved').onchange();
  $('deleteLocalConfirm').click();
  await until(() => !tape(), 'deleted', 20000);
  // Settings: 内置歌曲 shows it as deleted and restores it.
  $('settingsBtn').click();
  await until(() => $('restoreBuiltin'), 'settings');
  assert.match($('builtinCenter').textContent, /TAPE ERROR - 41.*已删除/);
  assert.match($('builtinCenter').textContent, /Crush BETA\(VIP\).*在歌曲库中/);
  assert.equal($('restoreBuiltin').disabled, false);
  $('restoreBuiltin').click();
  await until(() => tape(), 'restored', 30000);
  const again = tape();
  w.__qa.switchSong(again.id);
  await until(() => w.DC.currentChart?.notes?.length === 1162, 'its chart is read', 20000);
  const c = w.DC.currentChart;
  assert.equal(c.bpm, 172);
  assert.equal(c.timings.length, 12, 'BPM changes');
  assert.equal(c.effects.length, 15, 'SV');
  assert.equal(c.offset, 257);
  // Present again: the button says so.
  $('settingsBtn').click();
  await until(() => $('restoreBuiltin'), 'settings again');
  assert.equal($('restoreBuiltin').disabled, true);
  console.log('builtin6170 ok');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
