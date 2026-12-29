'use strict';
/* 手序正解用例：hands-cases/cases.json 里记录的、玩家给出过正解的段落。改手序算法之后跑一遍。

     node tools/hands-cases.cjs                 每个段落和正解比对（只比对正解里写到的音符）
     node tools/hands-cases.cjs --close         另外找“代价接近”的音符：任一权重 ×0.75 或 ×1.33 时就换肢体的音符
     node tools/hands-cases.cjs --charts <dir>  另外用整张谱再比一遍（<dir> 放 cases.json 里 chart 写的 TXT），
                                                并检查整谱规则（如 23896 全程不用肘）
     node tools/hands-cases.cjs --only 18727    只跑 id 含这些词的用例（可写多个，逗号分隔）
     node tools/hands-cases.cjs --readme        由 cases.json 重写 hands-cases/README.md
     node tools/hands-cases.cjs --cut <谱面.txt> <bpm> <起拍> <止拍>
                                                新增用例用：截出片段（自动加宽到与整谱结果相同），打印一条用例草稿

   正解里一个音符可写几个可接受的肢体，用“/”隔开（如 4L/LE）。
   片段（notes）按谱面 TXT 的写法：键-拍[-条尾]，空格分隔。片段在截取时已核对过：分析结果与整张谱逐音符相同。
   status：confirmed 已给出正解，必须一致；pending 说法之间有冲突，等确认，不一致只提示。 */
require('../tests/setup.cjs');
const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm');
const root = path.join(__dirname, '..'),
  dist = path.join(root, 'dist'),
  file = path.join(root, 'hands-cases/cases.json');

function load() {
  if (!globalThis.DCHands) {
    vm.runInThisContext(fs.readFileSync(path.join(dist, 'js/core/core.js'), 'utf8'));
    globalThis.FenglvHands = require(path.join(dist, 'js/chart/fenglv-hands.js'));
    for (const f of ['hands-config', 'hands-patterns', 'hands'])
      require(path.join(dist, 'js/chart', f + '.js'));
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

const parseNotes = (text) =>
  text.split(/\s+/).flatMap((item) => {
    const [keys, beat, end] = item.split('-');
    return [...keys].map((k) => ({ lane: +k - 1, beat: +beat, end: end === undefined ? null : +end }));
  });
const parseAnswer = (text) =>
  text.split(/\s+/).map((t) => {
    // (6.18.22: several limbs with “/” when the player accepts each — 4L/LE: left hand, or the left forearm)
    const [, beat, key, limb] = t.match(/^([\d.]+):(\d)([A-Z]+(?:\/[A-Z]+)*)$/);
    return { beat: +beat, key: +key, limb };
  });

/** The chart a case is played on: its own notes, or the built-in song cut to the case's window. */
const builtins = {};
async function chartOf(c, charts) {
  if (c.chart.startsWith('builtin:')) {
    const name = c.chart.slice(8);
    if (!builtins[name]) {
      const zip = fs.readFileSync(path.join(dist, 'assets/builtin', name + '.zip')),
        files = await DCCore.unzip(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength)),
        mc = files.find((f) => f.name.endsWith('.mc'));
      builtins[name] = DCCore.fromMC(JSON.parse(new TextDecoder().decode(mc.data)), mc.name);
    }
    const ch = builtins[name];
    return { ...ch, notes: ch.notes.filter((n) => n.beat >= c.window[0] && n.beat <= c.window[1]) };
  }
  if (charts) {
    const p = path.join(charts, c.chart);
    if (fs.existsSync(p))
      return { bpm: c.bpm, notes: DCHands.fromTXT(fs.readFileSync(p, 'utf8')), whole: true };
  }
  return { bpm: c.bpm, notes: parseNotes(c.notes), multi: c.multi };
}

const play = (ch, weights) =>
  DCHands.analyze(ch, {
    ...(ch.timings?.length ? { beatToTime: DCCore.beatToTime } : {}),
    ...(weights ? { weights } : {}),
    // (a passage cut out of a 多押 chart: 6.18.4 splits fast doubles by the whole chart)
    ...(ch.multi !== undefined ? { multi: ch.multi } : {}),
  }).notes;
const keyOf = (n) => n.beat + ':' + n.key;
const inShow = (c) => (n) => n.beat >= c.show[0] - 1e-9 && n.beat <= c.show[1] + 1e-9;

/** Compares one case; returns { c, off: [{ at, want, got }] }. With `alt`, any one of the answers will do
    (the differences from the main answer are shown when none fits). */
function check(c, notes) {
  const got = new Map(notes.filter(inShow(c)).map((n) => [keyOf(n), n.limb]));
  const offOf = (answer) =>
    parseAnswer(answer)
      .map((a) => ({ at: a.beat + ':' + a.key, want: a.limb, got: got.get(a.beat + ':' + a.key) || '无' }))
      .filter((x) => !x.want.split('/').includes(x.got));
  const all = [c.answer, ...(c.alt || [])].map(offOf),
    fit = all.findIndex((off) => !off.length);
  return { c, off: fit >= 0 ? [] : all[0], which: fit };
}

/** Notes in the shown range that change limb when one weight is scaled: the close calls. */
function close(c, ch, base) {
  const W = DCHands.config.W,
    now = new Map(base.filter(inShow(c)).map((n) => [keyOf(n), n.limb])),
    flips = new Map(); // note → [weight ×f: limb]
  for (const k of Object.keys(W)) {
    if (k === 'conflict') continue;
    for (const f of [0.75, 1.33]) {
      for (const n of play(ch, { [k]: W[k] * f }).filter(inShow(c))) {
        const was = now.get(keyOf(n));
        if (was && was !== n.limb) {
          if (!flips.has(keyOf(n))) flips.set(keyOf(n), []);
          flips.get(keyOf(n)).push(k + '×' + f + '→' + n.limb);
        }
      }
    }
  }
  return [...flips].map(([at, why]) => ({ at, now: now.get(at), why }));
}

async function run({ only = [], charts = null, probe = false, log = console.log } = {}) {
  const { cases, rules = [] } = load(),
    results = [];
  for (const c of cases) {
    if (only.length && !only.some((w) => c.id.includes(w))) continue;
    const ch = await chartOf(c, charts),
      notes = play(ch),
      r = check(c, notes);
    r.whole = !!ch.whole;
    if (probe) r.close = close(c, ch, notes);
    results.push(r);
    const mark = r.off.length ? (c.status === 'pending' ? '? ' : 'XX') : 'ok';
    log(
      mark +
        ' ' +
        c.id.padEnd(16) +
        (r.whole ? '整谱 ' : '') +
        (r.off.length ? r.off.map((x) => x.at + ' 应为 ' + x.want + ' 现为 ' + x.got).join('，') : '') +
        (r.which > 0 ? '（第 ' + (r.which + 1) + ' 种正解）' : ''),
    );
    if (r.off.length && c.note) log('   ' + c.note);
    for (const x of r.close || []) log('   接近 ' + x.at + x.now + '：' + x.why.join(' '));
  }
  // Rules over whole charts (only with --charts).
  for (const rule of charts ? rules : []) {
    const p = path.join(charts, rule.chart);
    if (!fs.existsSync(p)) continue;
    const notes = play({ bpm: rule.bpm, notes: DCHands.fromTXT(fs.readFileSync(p, 'utf8')) }),
      count = (l) => notes.filter((n) => n.limb === l).length,
      bad = [
        ...(rule.none || []).filter((l) => count(l)).map((l) => l + ' 用了 ' + count(l) + ' 次'),
        ...(rule.some || []).filter((l) => !count(l)).map((l) => l + ' 一次都没用'),
      ];
    results.push({ c: { id: rule.id, status: 'confirmed' }, off: bad.map((b) => ({ at: b })) });
    log(
      (bad.length ? 'XX' : 'ok') +
        ' ' +
        rule.id.padEnd(16) +
        rule.say +
        (bad.length ? '：' + bad.join('，') : ''),
    );
  }
  const failed = results.filter((r) => r.off.length && r.c.status !== 'pending');
  log(
    '\n' +
      results.length +
      ' 项：' +
      (results.length - results.filter((r) => r.off.length).length) +
      ' 一致，' +
      failed.length +
      ' 不一致，' +
      results.filter((r) => r.off.length && r.c.status === 'pending').length +
      ' 待确认' +
      (probe ? '，' + results.filter((r) => r.close?.length).length + ' 个段落有代价接近的音符' : ''),
  );
  return { results, failed };
}

/** hands-cases/README.md from cases.json. */
function readme() {
  const { cases, rules = [] } = load(),
    songs = [...new Set(cases.map((c) => c.song))],
    cell = (s) => String(s || '').replace(/\|/g, '/');
  let out =
    '# 手序正解用例\n\n' +
    '玩家给出过正解的段落，用来验证手序算法（`dist/js/chart/hands*.js`）的修改。改完算法跑一遍：\n\n' +
    '```\nnode tools/hands-cases.cjs            # 和正解比对\nnode tools/hands-cases.cjs --close    # 再列出代价接近、权重稍一变就换肢体的音符\n```\n\n' +
    '`cases.json` 是数据（这份说明由 `node tools/hands-cases.cjs --readme` 生成）。每条只比对正解里写到的音符，' +
    '其余音符算法自由选择。片段截自原谱，按谱面 TXT 的写法（`键-拍[-条尾]`）；截取时核对过，与整张谱的分析结果逐音符相同。' +
    '肢体：L / R 左右手，LE / RE 左右肘，K 膝，B 肚子，H 头。状态：✓ 已给出正解；？ 说法之间有冲突，待确认。\n\n' +
    '新增用例：在 `cases.json` 里加一条（`chart` `bpm` `show` 显示范围、`window` 截取范围、`notes` 片段、`answer` 正解），再跑一遍。\n';
  for (const song of songs) {
    const list = cases.filter((c) => c.song === song);
    out +=
      '\n## ' +
      song +
      (list[0].music !== 'builtin' ? '（id ' + list[0].music + '）' : '（内置）') +
      '\n\n难度：' +
      list[0].level +
      '\n\n| | combo | 拍 | 正解 | 原因 | 约在版本 |\n|---|---|---|---|---|---|\n';
    for (const c of list)
      out +=
        '| ' +
        (c.status === 'pending' ? '？' : '✓') +
        ' | ' +
        cell(c.combo) +
        ' | ' +
        c.show.join('–') +
        ' | ' +
        cell(c.say) +
        (c.note ? '（' + (c.status === 'pending' ? '待确认：' : '') + cell(c.note) + '）' : '') +
        ' | ' +
        cell(c.why) +
        ' | ' +
        c.from +
        ' |\n';
  }
  if (rules.length) {
    out += '\n## 整谱规则\n\n需要整张谱（`--charts <目录>`）才检查。\n\n';
    for (const r of rules) out += '- ' + r.chart + '：' + r.say + '\n';
  }
  fs.writeFileSync(path.join(root, 'hands-cases/README.md'), out);
}

/** A draft case: the notes of [a, b] cut wide enough to play as in the whole chart. */
function cut(txt, bpm, a, b, print = true) {
  load();
  const whole = { bpm, notes: DCHands.fromTXT(fs.readFileSync(txt, 'utf8')) },
    show = (notes) =>
      play({ bpm, notes })
        .filter((n) => n.beat >= a && n.beat <= b)
        .map((n) => n.beat + ':' + n.key + n.limb)
        .join(' '),
    want = show(whole.notes);
  let from = a - 8,
    notes;
  for (;;) {
    notes = whole.notes.filter((n) => n.beat >= from && n.beat <= b + 2);
    if (show(notes) === want || from <= 0) break;
    from = Math.max(0, from - 4);
  }
  const draft = {
    id: '',
    chart: path.basename(txt),
    bpm,
    song: '',
    music: 0,
    level: '',
    combo: '',
    show: [a, b],
    answer: want,
    say: '',
    why: '',
    from: fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim(),
    status: 'confirmed',
    window: [from, b + 2],
    notes: notes.map((n) => n.lane + 1 + '-' + n.beat + (n.end === null ? '' : '-' + n.end)).join(' '),
  };
  if (!print) return draft;
  console.log('当前算法：' + want + (show(notes) === want ? '' : '\n（片段已截到谱首，仍与整谱不同）'));
  console.log(JSON.stringify(draft, null, 2));
}

module.exports = { run, load, cut };
if (require.main === module) {
  const args = process.argv.slice(2),
    arg = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
  if (args.includes('--cut')) {
    const [txt, bpm, a, b] = args.slice(args.indexOf('--cut') + 1);
    cut(txt, +bpm, +a, +b);
  } else if (args.includes('--readme')) {
    readme();
    console.log('wrote hands-cases/README.md');
  } else
    run({
      only: (arg('--only') || '').split(',').filter(Boolean),
      charts: arg('--charts'),
      probe: args.includes('--close'),
    }).then(({ failed }) => process.exit(failed.length ? 1 : 0));
}
