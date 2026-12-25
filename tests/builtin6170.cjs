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
  // 6.17.0 song window: 含多押 / 含变速 under the difficulty; 玩法分析 only with a difficulty chosen.
  $('settingsBtn') && $('modal').close();
  w.DCPages.show('library');
  await until(() => doc.querySelector('[data-lib-song="' + again.id + '"]'), 'library card');
  doc.querySelector('[data-lib-song="' + again.id + '"]').click();
  await until(() => $('libAnalyze'), 'song window');
  const chip = doc.querySelector('[data-lib-chart]');
  assert.match(chip.textContent, /含多押 · 含变速/);
  assert.doesNotMatch(chip.textContent, /含假键/);
  if (chip.getAttribute('aria-checked') !== 'true') chip.click();
  await until(() => $('libAnalyze') && !$('libAnalyze').disabled, '玩法分析 with a difficulty');
  const order = [...doc.querySelectorAll('.lib-sheet-actions button')].map((b) => b.id);
  assert.deepEqual(order, ['libOpenEditor', 'libAnalyze', 'libOpenPlay'], 'between 编辑 and 试玩');
  doc.querySelector('[data-lib-chart]').click();
  await until(() => $('libAnalyze').disabled, 'grey without a difficulty');
  doc.querySelector('[data-lib-chart]').click();
  await until(() => !$('libOpenEditor').disabled, 'chosen again');
  // The restored song's audio analysis runs in the task terminal first.
  for (let i = 0; i < 120 && (w.DC.task || w.DCTask.busy); i++) await new Promise((r) => setTimeout(r, 500));
  $('libOpenEditor').click();
  // 6.17.0 editor: BPMList and 变速设定 are two windows; no BPM list in the side panel any more.
  for (let i = 0; i < 60 && w.DCPages.current !== 'editor'; i++) await new Promise((r) => setTimeout(r, 250));
  assert.equal(w.DCPages.current, 'editor');
  assert.equal($('bpmList'), null);
  assert.equal($('bpmCount').textContent, '13');
  assert.equal($('effectCount').textContent, '15');
  $('bpmListBtn').click();
  await until(() => $('tempoForm'), 'BPMList window');
  assert.equal($('effectForm'), null, 'only the BPMList');
  assert.match($('modalBody').textContent, /判定时间/);
  $('timingOther').click();
  await until(() => $('effectForm'), '变速 window');
  assert.equal($('tempoForm'), null);
  assert.match($('modalBody').textContent, /下落的快慢/);
  $('modal').close();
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
