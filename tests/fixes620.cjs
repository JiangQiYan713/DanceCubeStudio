'use strict';
const distFile = require('./dist-file.cjs');
/* Regression tests for the problems fixed in 6.2.0. */
const fs = require('node:fs'),
  vm = require('node:vm'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  root = path.join(__dirname, '../dist'),
  read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
function sandbox(names, extra = {}) {
  const x = {
    console, Blob, URL, Response, TextEncoder, TextDecoder, DecompressionStream, AbortController, Intl,
    setTimeout, clearTimeout, crypto: require('node:crypto').webcrypto, ...extra,
  }; // prettier-ignore
  x.window = x;
  vm.createContext(x);
  for (const name of names) vm.runInContext(fs.readFileSync(distFile(name), 'utf8'), x);
  return x;
}
const names = [
    'core',
    'units',
    'settings-core',
    'project',
    'formats',
    'account-core',
    'show',
    'preview-shared',
    'play-core',
  ],
  x = sandbox(names),
  { DCCore: C, DCProject: P, DCFormats: F, DCAccountCore: A, DCShow: S, DCPlayCore: L } = x;
(async () => {
  // Backup names carry the hour, in 24-hour form, so two backups of one day do not collide.
  assert.equal(P.timestamp(new Date('2026-10-30T16:02:23Z')), '20261031000223');

  // ZIP: names with two dots are fine, paths that leave the folder are not.
  const zip = async (name) =>
    C.unzip(await C.zipStore([{ name, data: new TextEncoder().encode('x') }]).arrayBuffer());
  assert.equal((await zip('a..b/Song...final.mc'))[0].name, 'a..b/Song...final.mc');
  assert.equal((await zip('../evil.mc')).length, 0);
  assert.equal((await zip('a/../../evil.mc')).length, 0);

  // One shared request: one caller leaving does not cancel it for the others.
  let calls = 0, aborted = 0; // prettier-ignore
  const queue = new A.DetailQueue(
      (id, signal) =>
        new Promise((resolve, reject) => {
          calls++;
          const timer = setTimeout(() => resolve('song ' + id), 40);
          signal.addEventListener('abort', () => {
            clearTimeout(timer);
            aborted++;
            reject(Error('stopped'));
          });
        }),
      { interval: 0 },
    ),
    first = new AbortController(),
    a = queue.get(1, { signal: first.signal }),
    b = queue.get(1);
  setTimeout(() => first.abort(), 10);
  await assert.rejects(a, /取消/);
  assert.equal(await b, 'song 1');
  assert.deepEqual([calls, aborted], [1, 0]);
  const only = new AbortController(),
    c = queue.get(2, { signal: only.signal });
  setTimeout(() => only.abort(), 10);
  await assert.rejects(c, /取消/);
  assert.equal(aborted, 1, 'nobody is waiting any more, so the request stops');
  assert.equal(await queue.get(2), 'song 2', 'a cancelled request does not block the next one');

  // TXT numbers are never written like 1e-7, which the machine cannot read.
  const chart = C.validateChart({
      bpm: 120,
      notes: [
        { id: 'a', beat: 0.0000002, lane: 0, end: null },
        { id: 'b', beat: 3, lane: 1, end: 3.0000001 },
      ],
    }),
    txt = F.toTXT(chart);
  assert(!/\de[-+]?\d/i.test(String(txt.text ?? txt)), 'no exponent in TXT: ' + JSON.stringify(txt));

  // Defaults: lighter inside the Android app, unchanged elsewhere.
  assert.equal(P.DEFAULT_SETTINGS.targetFps, 120);
  const app = sandbox(['core', 'settings-core', 'project'], { DC_ANDROID: true }).DCProject.DEFAULT_SETTINGS;
  assert.deepEqual(
    [app.targetFps, app.spectrum, app.background.enabled, app.deviceMode],
    [60, false, false, 'auto'],
  );

  // Playtest: fakes are Perfect by themselves, whatever the player does, and count for nothing.
  const play = C.validateChart({
      bpm: 120,
      notes: [
        { id: 'one', beat: 2, lane: 0, end: null },
        { id: 'fake', beat: 4, lane: 0, end: 4 },
        { id: 'two', beat: 6, lane: 1, end: null },
        { id: 'three', beat: 8, lane: 2, end: null },
        { id: 'four', beat: 10, lane: 3, end: null },
      ],
    }),
    model = L.prepare(play),
    engine = new L.Engine(model),
    seen = [];
  engine.onJudge = (r) => seen.push(r);
  assert.equal(engine.potential(), 1, 'starts at 100.00%');
  const press = (lane, time) => {
    engine.setHeld(lane, true, time);
    engine.setHeld(lane, false, time + 0.02);
  };
  press(0, 1);
  assert.equal(engine.potential(), 1, 'a full score keeps it');
  press(0, 1.95);
  engine.advance(2.2);
  const fake = seen.find((r) => r.id === 'fake');
  assert.deepEqual([fake.grade, fake.units, fake.points, fake.auto], ['perfect', 0, 0, true]);
  assert.equal(engine.combo, 1);
  assert.equal(engine.rows.length, 1);
  assert.equal(model.total, 4);
  assert.equal(engine.potential(), 1, 'clicking at a fake costs nothing');
  press(1, 3.07);
  const great = seen.at(-1);
  assert.equal(great.grade, 'great');
  assert.equal(engine.potential(), (400 - 14) / 400);
  engine.advance(4.5);
  assert.equal(engine.potential(), (400 - 114) / 400, 'a miss costs its full score');
  press(3, 5);
  const end = engine.finish();
  assert.equal(end.potential, end.completion, 'at the end only the real result is left');

  // Tap zones decide presses, slide zones decide movement.
  const settings = (size) => Array.from({ length: 6 }, () => ({ size, distance: 0.9 })),
    fit = L.fitScale(settings(2)),
    tap = L.pads(1000, 1000, settings(2), fit),
    slide = L.pads(1000, 1000, settings(1.2), fit),
    [from, to] = [tap[0], tap[1]],
    at = (k) => [from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k],
    length = Math.hypot(to.x - from.x, to.y - from.y),
    between = 1 - (slide[1].r * 1.02) / length; // inside the tap zone of lane 1, not yet in its slide zone
  assert.equal(L.hitPad(...at(between), tap) !== null, true);
  assert.equal(
    L.traceInput(from.x, from.y, ...at(between), 0, tap, slide).some((s) => s.lane === 1),
    false,
  );
  assert.equal(L.traceInput(from.x, from.y, to.x, to.y, 0, tap, slide).at(-1).lane, 1);

  // Fake notes stay recognisable: dimmed, but visible.
  assert(x.DCPreview.FAKE_ALPHA > 0.2 && x.DCPreview.FAKE_ALPHA < 0.6);

  // One version everywhere.
  const { status, stdout } = require('node:child_process').spawnSync(
    process.execPath,
    [path.join(__dirname, '../tools/version.cjs'), '--check'],
    { encoding: 'utf8' },
  );
  assert.equal(status, 0, stdout);

  // The installed Android apps insert their script after this exact tag.
  assert(read('index.html').includes('<head>'));
  const page = read('index.html');
  for (const [, file] of page.matchAll(/(?:src|href)="([^":?#]+\.(?:js|css))/g))
    assert(fs.existsSync(path.join(root, file)), 'index.html points at an existing file: ' + file);
  const ids = [...page.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  console.log(
    'PASS 6.2.0 fixes: names, ZIP paths, shared requests, TXT numbers, app defaults, fakes, best possible result, zones, version.',
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
