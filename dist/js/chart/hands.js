/*
 * 6.17.0 DanceCube Studio 手序分析 (DCHands). Written by Claude (Anthropic) for DanceCube Studio.
 *
 * Which limb plays each note of a classic six-key chart, where it is hard, and where a chart asks for
 * more than a player can give. Built after studying 大枫树·枫律 V26 by 梅普露 (fenglv-hands.js, used
 * with the author's permission and credited in THANKS.md); its ideas (groups of simultaneous starts,
 * holds that keep a hand, a beam of candidate paths, explanations per note) are taken over, the code
 * and the cost model are our own. What is new, see HANDS.md:
 *   - besides both hands, the forearms (elbows) and, for four or more keys at once, the body and head
 *     (dearer with four: a player uses them for five or six, or when the arms cannot reach).
 *     A forearm presses one key or two neighbouring keys of its own side (hand on 1, elbow on 2);
 *     it is slow, so the search uses it only when the hands cannot do it alone, or to hold a long
 *     note while the hands play on (elbows on 2 and 5, hands above them);
 *   - fake notes (end = start) are left out and listed, also when they come from a TXT file;
 *   - a note on a key whose own hold has not ended is a chart error, not a hard note;
 *   - the result keeps the input order (inputIndex) and gives every note a limb, a reason and flags.
 *
 * Key numbers 1–6 as on the machine, seen from the player: 1 upper left, 2 left, 3 lower left,
 * 4 upper right, 5 right, 6 lower right (lane + 1 of the editor).
 */
(function (root) {
  'use strict';
  const VERSION = '1.0.0';
  // Positions on the hexagon (unit radius).
  const POS = {
    1: [-0.5, 0.866],
    2: [-1, 0],
    3: [-0.5, -0.866],
    4: [0.5, 0.866],
    5: [1, 0],
    6: [0.5, -0.866],
  };
  const dist = (a, b) => Math.hypot(POS[a][0] - POS[b][0], POS[a][1] - POS[b][1]);
  const sideOf = (k) => (k <= 3 ? 'L' : 'R');
  // Presses closer than this count as fast: two in a row one limb can force, a third needs a split.
  // Presses of one limb less than FAST apart are fast: two of them a limb can force (硬抗), a third in a row
  // needs a split (TAPE ERROR - 41 at 1:42: 4 4 5, 87 ms apart; 5867 Burn's tail, 75 ms). Judged by time, not
  // by note value (a 1/16 is 150 ms at 100 BPM and 75 ms at 200). A stream with the hands alternating every
  // 57 ms (9669, 261 BPM) is 115 ms per hand: not fast.
  const SWEEP = 0.04, // 6.17.12: 保护套 swept by a parallel slide, one key after the other
    FAST = 0.1,
    CHORD_FAST = 0.125,
    BLUR = 0.045,
    // Inside a fast run of chords both hands are busy every few hundredths, so the limit is stricter: no
    // third press within 0.25 s (5867 Burn's tail: a hand on 4 at 0, 75, 225 ms is too much).
    tooFast = (limb, t, group) => {
      const [a, b] = limb.recent || [];
      if (a === undefined || b === undefined) return false;
      if (group.blur) return false; // hard-held: each hand keeps its own key (5809 combo 67)
      return group.fastChords ? t - b < 0.25 - EPS : t - a < FAST && a - b < FAST;
    };
  const RING = [1, 4, 5, 6, 3, 2],
    RING_NEXT = (a, b) => {
      const i = RING.indexOf(a),
        j = RING.indexOf(b);
      return i >= 0 && j >= 0 && (Math.abs(i - j) === 1 || Math.abs(i - j) === 5);
    };
  const LIMBS = ['L', 'R', 'LE', 'RE', 'B', 'H', 'K'];
  /*
   * 6.17.12 滑键: notes on keys next to each other round the ring 1-4-5-6-3-2, turning one way, each within
   * SLIDE_GAP of the last, three or more — the hand stays on the panel and slides round instead of lifting
   * and striking (18727 combo 48: 4 1 2 3 6 with the left hand; combo 459: 1+4, 2+5, 3+6 — left 1→2→3,
   * right 4→5→6; combo 146: 1 2 3, then 6 of 1+6). Only down or along a row: a slide upwards (3→2, 6→5,
   * 2→1, 5→4) is what players avoid — the keys of a real machine stand out, and fingers hit them.
   * A note of a chord can take part; a hold only at the end of a slide.
   *
   * 散点: single notes less than FAST apart, six or more, not a slide — players play them as 交互, the hands
   * strictly taking turns (18727 combo 113: right 5, left 6, right 4, left 1, right 3, left 2 …).
   */
  const SLIDE_GAP = 0.2,
    ROW = { 1: 0, 4: 0, 2: 1, 5: 1, 3: 2, 6: 2 },
    ringDir = (a, b) => {
      const d = (RING.indexOf(b) - RING.indexOf(a) + 6) % 6;
      return d === 1 ? 1 : d === 5 ? -1 : 0;
    };
  function markSlides(groups) {
    for (const g of groups) {
      delete g.scatter;
      delete g.follow;
      delete g.rhythm;
      for (const n of g.notes)
        for (const k of [
          'arc',
          'arcFrom',
          'arcT',
          'arcUntil',
          'arcHand',
          'arcLen',
          'arcSecond',
          'arcPrevKey',
          'arcPrevT',
        ])
          delete n[k];
    }
    const done = []; // finished slides, in order of their end
    const lastOn = {};
    for (const g of groups) for (const n of g.notes) (lastOn[n.key] ||= []).push(n.t);
    let chains = [];
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i],
        used = new Set(),
        next = [];
      for (const c of chains) {
        const last = c.notes.at(-1);
        if (g.t - last.t > SLIDE_GAP + EPS || last.te > last.t + 0.25) continue;
        // (not when the next chord presses the same key again — the hand stays: 18727 combo 2235, 2 then 2+3)
        if (g.notes.some((n) => n.key === last.key)) continue;
        const m = g.notes.find((n) => {
          const d = ringDir(last.key, n.key);
          return !used.has(n) && d && (!c.dir || d === c.dir) && ROW[n.key] >= ROW[last.key];
        });
        if (!m) continue;
        used.add(m);
        next.push({ notes: [...c.notes, m], dir: c.dir || ringDir(last.key, m.key) });
      }
      for (const c of chains)
        if (!next.some((x) => x.notes[0] === c.notes[0]) && c.notes.length >= 3) finish(c);
      for (const n of g.notes) if (!used.has(n)) next.push({ notes: [n], dir: 0 });
      chains = next;
    }
    for (const c of chains) if (c.notes.length >= 3) finish(c);
    function finish(c) {
      // (Not out of a back-and-forth: in 1 4 1 4 5 the last 1 starts no slide — 苹果铃声 combo 1916, 交互.)
      const [h, second] = c.notes;
      // (nor out of a jack: in 1 1 2 3 the second 1 is the other hand's tap, 交互 — 18727 combo 2226)
      const near = (key, gap) => (lastOn[key] || []).some((t) => t < h.t - EPS && t > h.t - gap - EPS);
      if (near(second.key, SLIDE_GAP) || near(h.key, FAST)) c.notes.shift();
      if (c.notes.length < 3) return;
      // (the slide that ended just before this one starts, for taking turns: 456 456 456 …)
      const before = done
        .filter((x) => x.at(-1).t < c.notes[0].t - EPS && x.at(-1).t > c.notes[0].t - 0.35)
        .at(-1);
      if (before) ((c.notes[0].arcPrevKey = before.at(-1).key), (c.notes[0].arcPrevT = before.at(-1).t));
      done.push(c.notes);
      c.notes.forEach((n, k) => {
        n.arc = true;
        // Counter-clockwise (1→2→3, 4→1→2…) is the left hand's way round, clockwise (4→5→6) the right's.
        n.arcHand = c.dir < 0 ? 'L' : 'R';
        n.arcLen = c.notes.length;
        // (a short slide whose first key is on the far side may as well start at its second key, by the slide
        // hand, the first key left to the other hand — 18727 combo 1953: 4 right, then left 1 2 3)
        if (k === 1 && c.notes.length < 5 && sideOf(c.notes[0].key) !== n.arcHand) n.arcSecond = true;
        if (k) ((n.arcFrom = c.notes[k - 1].key), (n.arcT = c.notes[k - 1].t));
        // (a short hold inside a slide is let go as the hand moves on: Minecraft beat 361, 2 3 6 with 2 and 3
        // 保护套 ending right as the next one starts)
        if (k < c.notes.length - 1) n.arcUntil = c.notes[k + 1].t;
      });
    }
    // Inside a fast run of doubles, which the arms take in turns, only a double sliding as a whole — both
    // hands going round, each down or along (18727 combo 459: 1+4, 2+5, 3+6 — left 1 2 3, right 4 5 6), not
    // one hand sliding while the other goes up (combo 788: 1+6, 2+5, 3+4).
    for (const g of groups)
      if (g.fastChords && !g.notes.every((n) => n.arc))
        for (const n of g.notes)
          for (const k of ['arc', 'arcFrom', 'arcT', 'arcUntil', 'arcHand', 'arcLen', 'arcSecond'])
            delete n[k];
    for (let i = 0; i < groups.length;) {
      let j = i;
      const single = (g) => g.notes.length === 1 && !g.notes[0].arc;
      // 6.17.13: and single notes up to 0.155 s apart, six or more, or four with some under FAST — 交互, the
      // hands taking turns (5867 Burn combo 476: with both elbows down, left 3, right 5, left 1, right 3 …;
      // 18727 combo 2226: left 1, right 1, left 2, right 3).
      while (
        j + 1 < groups.length &&
        single(groups[j]) &&
        single(groups[j + 1]) &&
        groups[j + 1].t - groups[j].t < 0.155 + EPS
      )
        j++;
      const quick = groups.slice(i, j).some((g, k) => groups[i + k + 1].t - g.t < FAST + EPS);
      if (j - i >= 5 || (j - i >= 2 && quick)) {
        const run = groups.slice(i, j + 1),
          guards = run.filter((g) => g.notes[0].guard).length,
          // (only with the 保护套 on one side and the taps on the other: 18727 combo 1064, 2 guards with 5 6)
          sides = (guard) =>
            new Set(run.filter((g) => !!g.notes[0].guard === guard).map((g) => sideOf(g.notes[0].key))),
          apart =
            sides(true).size === 1 && sides(false).size === 1 && [...sides(true)][0] !== [...sides(false)][0];
        // (保护套 and taps mixed: one hand follows the 保护套, the other takes the taps — less to keep in mind)
        for (const g of run)
          ((g.scatter = true), (g.follow = apart && guards >= 2 && run.length - guards >= 2));
      }
      i = j + 1;
    }
    /*
     * 6.17.13 双押方向: a double on one side (both keys of 1 2 3, or of 4 5 6) is taken the same way round —
     * which hand on the upper key — as the last double on that side; the chart leads that way (18727
     * combo 2232–2239: 4+5 left 4 / right 5, then 2+3 left 2 / right 3, then 5+6 left 5 / right 6 — left 6 /
     * right 5 would send the left hand from 6 all the way to the 1 that follows).
     */
    const lastOnSide = {};
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i],
        keys = g.notes.map((n) => n.key);
      delete g.orient;
      if (keys.length !== 2 || sideOf(keys[0]) !== sideOf(keys[1]) || ROW[keys[0]] === ROW[keys[1]]) continue;
      // (compared with the last double on the same side: 4+5, then 5+6 — 2+3 in between is the other side's)
      const last = lastOnSide[sideOf(keys[0])];
      if (last !== undefined && g.t - groups[last].t < 1.5) g.orient = last;
      lastOnSide[sideOf(keys[0])] = i;
    }
    /*
     * 6.17.13 锁手: holds and taps taking turns, each hold lasting until the next one starts (18727 combo 1907–
     * 1960: 3 hold, 1, 2 hold, 1, 3 hold, 1 …). The hand that tapped in between takes the next hold, so the
     * holds go left, right, left, right and each hand plays hold, tap, hold, tap — the way through that
     * players find (one hand on every hold drops it). A slide of holds counts as one (4 5 6, combo 1902).
     */
    const holdAlone = (g) => g.notes.length === 1 && g.notes[0].hold;
    let chain = 0;
    for (let i = 0, last = -1; i < groups.length; i++) {
      const g = groups[i];
      delete g.lockPrev;
      if (!holdAlone(g)) {
        if (g.notes.length > 1) ((chain = 0), (last = -1));
        continue;
      }
      const n = g.notes[0],
        p = groups[last],
        between = last >= 0 ? groups.slice(last + 1, i) : [];
      if (
        p &&
        g.t - p.t < 0.65 + EPS &&
        between.length <= 1 &&
        between.every((x) => x.notes.length === 1) &&
        p.notes[0].te > g.t - 0.05
      ) {
        if (!(n.arcFrom === p.notes[0].key && Math.abs(n.arcT - p.t) < EPS)) g.lockPrev = last;
        chain++;
      } else chain = 0;
      g.lockRun = chain;
      last = i;
    }
    // (four holds or more in such a run)
    for (let i = groups.length - 1, best = 0; i >= 0; i--) {
      const g = groups[i];
      if (g.lockRun === undefined) continue;
      best = g.lockRun === 0 ? 0 : Math.max(best, g.lockRun);
      if (g.lockRun >= 3 || best >= 3) g.lockOk = true;
      if (g.lockRun === 0) best = 0;
    }
    for (const g of groups) {
      if (g.lockPrev !== undefined && !groups[g.lockPrev].lockOk && !g.lockOk) delete g.lockPrev;
      delete g.lockRun;
      delete g.lockOk;
    }
    // 规律: single notes in blocks on one key each, all blocks n long (n ≥ 2), four blocks or more, not fast
    // (0.15–0.6 s apart, evenly): left n, right n, left n … is the easiest to keep in time, even with a hand
    // reaching across (TAPE ERROR - 41 combo 841: 2 2 left, 3 3 right, 6 6 left, 5 5 right). Faster runs are
    // left to the split (拆手).
    const plain = (g) => g.notes.length === 1 && !g.notes[0].arc && !g.scatter;
    for (let i = 0; i < groups.length;) {
      let j = i;
      while (j + 1 < groups.length && plain(groups[j]) && plain(groups[j + 1])) {
        const gap = groups[j + 1].t - groups[j].t;
        if (gap < 0.15 - EPS || gap > 0.6 + EPS) break;
        j++;
      }
      const run = groups.slice(i, j + 1),
        blocks = [];
      for (const g of run)
        if (blocks.length && blocks.at(-1).key === g.notes[0].key) blocks.at(-1).list.push(g);
        else blocks.push({ key: g.notes[0].key, list: [g] });
      // stretches of blocks all n long (the first and last may be cut short by the stretch's edges)
      for (let a = 0; a < blocks.length;) {
        const n = blocks[a + 1]?.list.length;
        let b = a + 1;
        while (b + 1 < blocks.length && blocks[b + 1].list.length === n) b++;
        // (b: the last block n long; one more, shorter, may end it)
        const last = b + 1 < blocks.length && blocks[b + 1].list.length < n ? b + 1 : b,
          first = blocks[a].list.length <= n ? a : a + 1,
          part = blocks.slice(first, last + 1),
          list = part.flatMap((x) => x.list),
          gaps = list.slice(1).map((g, k) => g.t - list[k].t);
        if (n >= 2 && b - a >= 3 && gaps.length && Math.max(...gaps) <= Math.min(...gaps) * 1.5 + EPS)
          part.forEach((x) => x.list.forEach((g, k) => (g.rhythm = k ? 'in' : 'start')));
        a = Math.max(a + 1, b);
      }
      i = j + 1;
    }
  }
  const NAMES = { L: '左手', R: '右手', LE: '左肘', RE: '右肘', B: '身体', H: '头', K: '膝盖' };
  /*
   * Hand and elbow of one arm, as players use them (hand key → elbow key):
   *   left  4-1, 1-2, 2-3, 3-6;   right 1-4, 4-5, 5-6, 6-3.
   * The elbow is the lower end of the forearm, the hand the upper end. A forearm on its own presses its
   * elbow key, or lies over one of these pairs (both keys, the hand then off the panel).
   */
  const ARM_PAIRS = {
    LE: [
      [4, 1],
      [1, 2],
      [2, 3],
      [6, 3],
      [3, 2],
    ],
    RE: [
      [1, 4],
      [4, 5],
      [5, 6],
      [3, 6],
      [6, 5],
    ],
  };
  // (Never the left elbow on 6 or the right one on 3: with 3 and 6 for the elbows the left one always takes 3
  // and the right one 6 — the other way round the arm looks broken (14384 combo 1130). Likewise 1 / 4.)
  // With the elbow still on a key the forearm can turn so the hand presses either neighbour of that key on
  // the ring 1-4-5-6-3-2 (it cannot reach over one: 2 and 4 have 1 between them): left elbow on 3 → hand on
  // 2 or 6, on 2 → 1 or 3; right elbow on 5 → 4 or 6, on 6 → 5 or 3 (6079 at 2:10: elbows hold 3 and 5,
  // the hands play 2 / 6 and 6 / 4; at 1:29: right hand 3, right elbow 6, then the hand turns to 5).
  const uniq = (sets) => [...new Map(sets.map((x) => [x.join(), x])).values()];
  const pairsOf = (arm) => uniq(ARM_PAIRS[arm].map(([h, e]) => [Math.min(h, e), Math.max(h, e)]));
  const armChord = (keys, arm) =>
    keys.length === 2 && ARM_PAIRS[arm].some(([h, e]) => keys.includes(h) && keys.includes(e));
  // What each limb may press. Knee: one at a time (a player has to stand), only 3 or 6.
  const REACH = {
    L: [[1], [2], [3], [4], [5], [6]],
    R: [[4], [5], [6], [1], [2], [3]],
    // (A forearm may still reach over to the far bottom key on its own, left elbow on 6 or right elbow on
    // 3, while its hand stays free; only its hand cannot turn back from there.)
    LE: uniq([...ARM_PAIRS.LE.map(([, e]) => [e]), [6], ...pairsOf('LE')]),
    RE: uniq([...ARM_PAIRS.RE.map(([, e]) => [e]), [3], ...pairsOf('RE')]),
    B: [[3], [6]],
    H: [[1], [4]],
    K: [[3], [6]],
  };
  const HOME = { L: 2, R: 5, LE: 2, RE: 5, B: 3, H: 1, K: 3 };
  const W = {
    travel: 0.6, // per unit of distance
    speed: 2.2, // per unit of (speed − comfortable speed)²
    comfort: 6, // keys of distance per second that cost nothing extra
    rush: 1.4, // per (0.15 s / time since the limb was last used), above 1
    cross: 1.6, // a hand on the other side (2.6 for the far key 2 / 5)
    crossed: 8, // hands crossed over each other
    forearm: 3.2, // a forearm on a tap
    forearmHold: 2.2, // a forearm on a hold
    forearmMove: 1.5, // a forearm that moves to another key
    forearmHigh: 3, // a forearm on an upper key (1 / 4): the arm has to point down (an elbow tap on 4 is awkward)
    body: 7, // body or head
    knee: 12, // a knee on 3 or 6: the player stands on one leg, dearer than the head
    kneeLight: 4, // … where no more than three keys are down
    headHold: 3, // per second the head stays on a key
    kneeHold: 1, // per second a knee stays on a key
    slowRepeat: 5, // head or knee again within 0.6 s
    blockAhead: 2,
    kneeBelly: 8,
    swap: 3, // per key just let go by another limb (within 0.6 s)
    lieDown: 2, // a forearm laid along the key its hand holds
    handBelow: 5, // a hand pressing below its resting elbow: the whole shoulder has to lift (elbow 2, hand 3)
    handFirst: 2.5, // a forearm taking a hold that appears alone while the hand on that side is free // belly and knee on the panel at once // per later note (up to 6) the hand of a holding forearm could not press
    jack: 2, // same hand, same key, faster than FAST (the second of two: still fine)
    tooFast: 12, // a third press in a row less than FAST apart by one limb
    pairFast: 4, // a forearm across two keys for a tap inside a fast run of chords
    elbowReach: 6, // an elbow on the far bottom key (right elbow 3, left elbow 6), on top of W.cross
    slide: 0.2, // going on round a slide with the same hand (no lift)
    slideBreak: 3,
    slideCd: 3, // 6.17.13: a slide straight after one's own slide
    slideFar: 1.5, // a slide started on the far side while the other hand is not over there
    slideHand: 2.5, // a slide by the hand whose way round it is not (per note) // another hand taking the next note of a slide
    scatter: 6, // the same hand twice in a row in 散点
    rhythm: 4,
    lock: 4,
    orient: 3, // 6.17.13: a double on one side taken the other way round from the last // 锁手: two holds in a row by one hand // a 规律 block not one hand's, or two blocks in a row by one hand
    oneArm: 3, // a double in a fast run of doubles not played by one arm's hand + elbow
    anchor: 6, // a run of doubles with one fixed key: the fixed key stays with the hand on its side
    topTwist: 3, // elbow 1 + hand 4 or elbow 4 + hand 1: 1 + 2 / 4 + 5 come first
    blurElbow: 10, // an elbow inside a run of single notes closer than the Perfect window (hands hard-hold it)
    conflict: 1000,
  };
  const EPS = 1e-6,
    MOMENT = 0.04, // seconds: starts closer than this are pressed together (inside the Perfect window)
    GUARD = 0.2, // seconds: one 物量 step
    GUARD_TEXT = '保护套（1 物量短条，按单点）';

  /* ---- time ---- */
  function clockOf(chart) {
    const bpm = Number(chart.bpm);
    if (!(bpm > 0)) throw TypeError('BPM 无效');
    const points = [{ beat: 0, bpm }, ...(chart.timings || []).map((t) => ({ beat: +t.beat, bpm: +t.bpm }))]
      .filter((t) => t.bpm > 0 && Number.isFinite(t.beat))
      .sort((a, b) => a.beat - b.beat);
    const raw = (beat) => {
      let t = 0;
      for (let i = 0; i < points.length; i++) {
        const from = points[i].beat,
          to = i + 1 < points.length ? points[i + 1].beat : Infinity;
        if (beat <= from) break;
        t += ((Math.min(beat, to) - from) * 60) / points[i].bpm;
      }
      if (beat < 0) t = (beat * 60) / points[0].bpm;
      return t;
    };
    const zero = raw(Number(chart.audioBeat) || 0) + (Number(chart.offset) || 0) / 1000;
    return (beat) => raw(beat) - zero;
  }

  /* ---- input ---- */
  function prepare(chart, options) {
    if (chart.mode === 'show') throw TypeError('秀谱不在手序分析范围内');
    const time = options.beatToTime ? (b) => options.beatToTime(chart, b) : clockOf(chart),
      lag = Math.max(0, Math.min(0.2, (options.lag ?? 40) / 1000)),
      notes = [],
      skipped = [];
    (chart.notes || []).forEach((n, inputIndex) => {
      const lane = Number(n.lane),
        beat = Number(n.beat),
        end = n.end === undefined || n.end === null ? null : Number(n.end);
      if (!(lane >= 0 && lane <= 5) || !Number.isFinite(beat)) {
        skipped.push({ inputIndex, why: '键位或拍数无效' });
        return;
      }
      if (end !== null && Math.abs(end - beat) < 1e-9) {
        skipped.push({ inputIndex, why: '假键：不需要按' });
        return;
      }
      const t = time(beat),
        te = end === null ? t : time(end),
        // 保护套: a hold shorter than 0.2 s counts 1 (物量 = 1 + floor(seconds / 0.2)), so a touch within
        // the judgement window scores all of it. Played as a tap: it does not keep a hand.
        guard = end !== null && te > t && te - t < GUARD;
      notes.push({
        inputIndex,
        id: n.id ?? null,
        key: lane + 1,
        beat,
        end,
        t,
        te: guard ? t : te,
        hold: end !== null && te > t && !guard,
        guard,
      });
    });
    notes.sort((a, b) => a.t - b.t || a.key - b.key);
    // 6.17.12: three or more 保护套 at once — more than two hands — are not a chord the whole body leans on: a
    // 保护套 is judged like a hold, and may be touched up to 100 ms early, so the hands sweep them as a
    // parallel slide, the left hand 1 → 2 → 3 and the right 4 → 5 → 6, SWEEP apart (5867 Burn, beat 460: six
    // 保护套 played as 14, 25, 36, the hands then bouncing off 3 / 6 up to the 45 that follows).
    {
      const at = new Map();
      for (const n of notes) {
        const k = Math.round(n.t * 1e5);
        at.set(k, [...(at.get(k) || []), n]);
      }
      let moved = false;
      for (const list of at.values()) {
        if (list.length < 3 || !list.every((n) => n.guard)) continue;
        for (const side of [
          [1, 2, 3],
          [4, 5, 6],
        ])
          side
            .map((key) => list.find((n) => n.key === key))
            .filter(Boolean)
            .forEach((n, k) => {
              n.t += k * SWEEP;
              n.te = n.t;
              n.sweep = true;
              moved ||= k > 0;
            });
      }
      if (moved) notes.sort((a, b) => a.t - b.t || a.key - b.key);
    }
    // 6.17.7: single notes less than BLUR apart, three or more in a row (5809 求佛DJ combo 67 and 1319: 3 / 6
    // every 39 ms), come faster than the Perfect window (±40 ms) tells them apart: a player hard-holds them —
    // each hand keeps its own key and taps it again, no elbows. They stay one press each (not merged into
    // chords below).
    {
      const starts = [...new Set(notes.map((n) => n.t))],
        alone = (t) => notes.filter((n) => Math.abs(n.t - t) < EPS).length === 1;
      for (let i = 0; i < starts.length;) {
        let j = i;
        while (j + 1 < starts.length && starts[j + 1] - starts[j] < BLUR && alone(starts[j + 1])) j++;
        if (j - i >= 2 && alone(starts[i]))
          for (const n of notes) if (n.t >= starts[i] - EPS && n.t <= starts[j] + EPS) n.blur = true;
        i = j + 1;
      }
    }
    const groups = [];
    for (const n of notes) {
      const g = groups.at(-1);
      // Starts less than 30 ms apart are one chord to a player (6079 staggers chords by 1/32 beat).
      // (A second note on a key already in the group starts a new one: that is a repeat, not a chord.)
      if (
        g &&
        (Math.abs(g.t - n.t) < EPS ||
          (n.t - g.t <= MOMENT + EPS &&
            !g.notes.some((m) => m.key === n.key) &&
            // A 保护套 is judged at its head: notes after it, even by a few hundredths, are the next press
            // (TAPE ERROR - 41, combo 101: guards 2 / 5, then 3 / 6 a 1/16 beat later: left hand 2 → 3,
            // right hand 5 → 6, not a four-key chord).
            !g.notes.some((m) => m.guard || m.blur) &&
            !n.guard &&
            !n.blur))
      )
        g.notes.push(n);
      else groups.push({ t: n.t, notes: [n], blur: !!n.blur });
    }
    // The most keys down at once from each start until its longest hold ends: forearms and body are
    // only worth it where the hands alone are not enough. Starts less than 30 ms apart count as one
    // moment (some charts stagger a chord by 1/32 beat, as 6079 does): a player presses them together.
    const ends = notes.filter((n) => n.hold).map((n) => [n.t, n.te]);
    for (const g of groups) {
      const until = Math.max(g.t, ...g.notes.map((n) => n.te));
      let peak = 0;
      for (const h of groups) {
        if (h.t < g.t - EPS) continue;
        if (h.t > until + EPS) break;
        const down =
          // (A 保护套 or a blurred single note is down only at its own moment: 18727 combo 1710, three guard
          // doubles within 75 ms, is not a six-key chord.)
          notes.filter((n) => Math.abs(n.t - h.t) <= (n.guard || n.blur ? EPS : MOMENT + EPS)).length +
          ends.filter(([a, b]) => a < h.t - MOMENT - EPS && b > h.t + EPS).length;
        peak = Math.max(peak, down);
      }
      g.peak = peak;
    }
    markSlides(groups);
    return { notes, groups, skipped, lag };
  }

  /* ---- one state of the search: where each limb is and until when it is busy ---- */
  function startState() {
    const limbs = {};
    for (const l of LIMBS) limbs[l] = { keys: [HOME[l]], free: -Infinity, used: -Infinity, busy: -Infinity };
    return { cost: 0, limbs, back: null, pick: null };
  }
  /* Every way to give the keys of a group to limbs that are free. */
  function assignments(keys, state, t, allow) {
    const out = [],
      free = LIMBS.filter((l) => state.limbs[l].busy <= t + EPS && allow[l]);
    /*
     * Hand and forearm are one arm. While the forearm is down:
     *   - on one key, the hand can only press the key paired with it in ARM_PAIRS (left elbow 3 → hand 2);
     *   - on two keys, the forearm lies along them and the hand is past the panel's edge: no hand press.
     * (So for 2 4 held, then 3 5, then 1: hands 2 / 4, elbows 3 / 5, and the head takes 1.)
     */
    const down = (l, picks) => {
      const p = picks.find((x) => x.limb === l);
      if (p) return p.extend != null ? [p.extend, ...p.keys] : p.keys;
      const x = state.limbs[l];
      if (x.busy <= t + EPS) return null;
      const on = Object.keys(x.ends || {})
        .map(Number)
        .filter((k) => x.ends[k] > t + EPS);
      return on.length ? on : x.keys;
    };
    const armOk = (picks) => {
      for (const [hand, arm] of [
        ['L', 'LE'],
        ['R', 'RE'],
      ]) {
        const h = down(hand, picks),
          a = down(arm, picks);
        if (!h || !a) continue;
        if (a.length > 1) return false;
        const partners = ARM_PAIRS[arm].filter(([, e]) => e === a[0]).map(([k]) => k);
        if (h.some((k) => !partners.includes(k))) return false;
      }
      return true;
    };
    const walk = (left, used, picks) => {
      if (!left.length) {
        if (armOk(picks)) out.push(picks);
        return;
      }
      const k = left[0];
      // A forearm already holding one key may roll onto the neighbour as well (肘部加压相邻键).
      for (const l of ['LE', 'RE']) {
        const x = state.limbs[l];
        const on = Object.keys(x.ends || {})
          .map(Number)
          .filter((y) => x.ends[y] > t + EPS);
        if (used.has(l) || !allow[l] || on.length !== 1) continue;
        if (!REACH[l].some((set) => set.length === 2 && set.includes(k) && set.includes(on[0]))) continue;
        used.add(l);
        walk(
          left.filter((y) => y !== k),
          used,
          [...picks, { limb: l, keys: [k], extend: on[0] }],
        );
        used.delete(l);
      }
      for (const l of free) {
        if (used.has(l)) continue;
        for (const set of REACH[l]) {
          if (!set.includes(k) || !set.every((x) => left.includes(x))) continue;
          if (set.length === 2 && set[0] !== k) continue; // a pair once, from its first key
          used.add(l);
          walk(
            left.filter((x) => !set.includes(x)),
            used,
            [...picks, { limb: l, keys: set }],
          );
          used.delete(l);
        }
      }
    };
    walk(keys, new Set(), []);
    return out;
  }
  function stepCost(state, picks, group, held, explain) {
    let cost = 0;
    const t = group.t,
      notes = [];
    const at = Object.fromEntries(picks.map((p) => [p.limb, p]));
    for (const p of picks) {
      const limb = state.limbs[p.limb],
        key = p.keys[0],
        from = limb.keys[0],
        d = Math.min(...p.keys.map((k) => dist(from, k))),
        gap = Math.max(0.02, t - Math.max(limb.free, -1e9)),
        hold = p.keys.some((k) => group.byKey[k].hold);
      let c = 0;
      const why = [];
      // A key just let go is pressed again by the limb that held it: right after a four-key hold the four
      // taps go to the same hands and elbows (5867 Burn, beat 28: left hand 2, left elbow 3, right hand 5,
      // right elbow 6), not to two forearms lying across.
      for (const k of p.keys)
        for (const y of LIMBS)
          if (y !== p.limb && state.limbs[y].ends?.[k] !== undefined) {
            const gone = t - state.limbs[y].ends[k],
              // (Not after a tap: in a fast jack the other hand taking the key is the point — 18727 combo 351.)
              // (Single notes only: in chords the same limbs keep their keys — 苹果铃声 1:43.)
              tapped = group.notes.length === 1 && state.limbs[y].ends[k] - state.limbs[y].used < 0.1 + EPS;
            // (Nor right after 交互, where the hands pass over each other's keys by turns — 18727 combo 2245:
            // left 2, right 3, then 3+6 is left 3 / right 6.)
            const turns =
              group.index > 0 &&
              group.list[group.index - 1].scatter &&
              state.limbs[y].used >= group.list[group.index - 1].t - EPS;
            if (gone > -EPS && gone < 0.6 && !tapped && !turns) c += W.swap;
          }
      // 6.17.13 反手滑: the hand a slide's way round belongs to is over on the other side (holding a key
      // there, or just having pressed one): then the other hand slides instead, free (18727 combo 1680: the
      // right hand has just pressed 3, the left hand slides 1 4 5 6 and holds 6, the right holds 1).
      const away = (l) => {
        const x = state.limbs[l];
        return x.keys.some((k) => sideOf(k) !== l) && (x.busy > t - EPS || t - x.used < 0.5);
      };
      // 6.17.12 滑键: the hand that pressed the previous note of a slide goes on round to this one.
      const arcNote =
          p.keys.length === 1 && group.notes.find((n) => n.key === key && n.arcFrom !== undefined),
        onArc = arcNote && from === arcNote.arcFrom && Math.abs(limb.used - arcNote.arcT) < EPS;
      // (any other limb: an elbow taking it too — 23896 beat 418.25, the right hand slides 4 5 6 and keeps 6)
      if (arcNote && !onArc && !(arcNote.arcSecond && p.limb === arcNote.arcHand)) {
        const other = ['L', 'R']
          .map((l) => state.limbs[l])
          .find((x, i) =>
            ['L', 'R'][i] !== p.limb[0] || p.limb.length > 1
              ? x.keys[0] === arcNote.arcFrom && Math.abs(x.used - arcNote.arcT) < EPS
              : false,
          );
        if (other) {
          c += W.slideBreak;
          why.push('打断滑键');
        }
      }
      if ((p.limb === 'L' || p.limb === 'R') && onArc) {
        // (Each way round has its hand: 18727 combo 48, 4 1 2 3 6, is the left hand's; 4 5 6 the right's.)
        c += W.slide + (arcNote.arcHand !== p.limb && !away(arcNote.arcHand) ? W.slideHand : 0);
        why.push('滑键');
        cost += c;
        notes.push({ p, why, cost: c });
        continue;
      }
      // The first note of a slide: the hand whose way round it is.
      const head = group.notes.find((n) => n.key === key && n.arc && n.arcFrom === undefined);
      if ((p.limb === 'L' || p.limb === 'R') && p.keys.length === 1 && head) {
        // Slides one after the other take turns (456 456 456 …: right, left, right) — one hand sliding on
        // and on tires; the other shares it.
        if (
          head.arcPrevT !== undefined &&
          Math.abs(limb.used - head.arcPrevT) < EPS &&
          limb.keys.includes(head.arcPrevKey)
        ) {
          c += W.slideCd;
          why.push('连续滑键换手');
        }
        if (head.arcHand !== p.limb) {
          if (!away(head.arcHand)) c += W.slideHand;
        } else if (sideOf(key) !== p.limb && head.arcLen < 5) {
          // Starting a short slide on the far side (the right hand sliding 1 4 5) suits when the other hand
          // is over on this hand's side — holding a key there, or just having pressed one (6.17.12). (A whole
          // round is the slide hand's from the start: 18727 combo 48, the left hand from 4 round to 6.)
          const other = state.limbs[p.limb === 'L' ? 'R' : 'L'],
            there = other.keys.some((k) => sideOf(k) === p.limb);
          if (!(there && (other.busy > t + EPS || t - other.used < 0.3))) c += W.slideFar;
        }
      }
      // 锁手: the next hold by the hand that did not hold the last one.
      if ((p.limb === 'L' || p.limb === 'R') && p.keys.length === 1 && group.lockPrev !== undefined) {
        const prev = group.list[group.lockPrev],
          holder = ['L', 'R'].find(
            (l) =>
              Math.abs(state.limbs[l].used - prev.t) < EPS && state.limbs[l].keys.includes(prev.notes[0].key),
          );
        if (holder === p.limb) {
          c += W.lock;
          why.push('锁手同手');
        } else if (holder) why.push('锁手换手');
      }
      // 规律 blocks: a block is one hand's, the next block the other hand's.
      if ((p.limb === 'L' || p.limb === 'R') && group.rhythm && group.index > 0) {
        const prev = group.list[group.index - 1],
          same = Math.abs(limb.used - prev.t) < EPS;
        if (prev.rhythm && (group.rhythm === 'start') === same) {
          c += W.rhythm;
          why.push('打乱规律');
        } else if (group.rhythm === 'start' && prev.rhythm) why.push('按规律换手');
      }
      // 散点 played as 交互: the hands strictly take turns.
      const before = group.index > 0 ? group.list[group.index - 1] : null;
      if (
        (p.limb === 'L' || p.limb === 'R') &&
        group.follow &&
        before?.scatter &&
        limb.used > -Infinity &&
        t - limb.used < 0.5 &&
        !!limb.guard !== !!group.notes[0].guard
      ) {
        c += W.scatter;
        why.push('保护套与单点换手');
      } else if (
        (p.limb === 'L' || p.limb === 'R') &&
        group.scatter &&
        !group.follow &&
        before?.scatter &&
        Math.abs(limb.used - before.t) < EPS
      ) {
        c += W.scatter;
        why.push('散点同手连打');
      }
      // Straight off a 保护套 onto the next key round the ring, the hand slides over (no rush to get there).
      const slide =
        (p.limb === 'L' || p.limb === 'R') && limb.guard && t - limb.used < 0.15 && RING_NEXT(from, key);
      if (slide) {
        c += W.travel * d + (sideOf(key) !== p.limb ? W.cross : 0);
        why.push('保护套后滑到相邻键');
      } else if (p.limb === 'L' || p.limb === 'R') {
        c += W.travel * d;
        const speed = d / gap,
          // (off the end of a parallel slide of 保护套 the keys' spring sends the hand on: 5867 Burn, beat
          // 460.5 — 45 right after the 14 25 36 sweep)
          bounce = limb.sweep && t - limb.used < 0.2;
        if (bounce) why.push('借回弹');
        else if (speed > W.comfort) {
          c += W.speed * ((speed - W.comfort) / W.comfort) ** 2;
          if (speed > W.comfort * 1.8) why.push('急跨 ' + Math.round(gap * 1000) + ' ms');
        }
        const rush = 0.15 / Math.max(0.02, t - limb.used);
        if (rush > 1 && !bounce) c += W.rush * (rush - 1);
        // The key that stays in an anchored run of doubles belongs to the hand on its side; the other hand
        // never takes it (and the anchor hand takes nothing else).
        if (group.anchor !== undefined) {
          const own = sideOf(group.anchor);
          if ((key === group.anchor) !== (p.limb === own)) {
            c += W.anchor;
            why.push('不动键换手');
          } else if (key === group.anchor) why.push('一手守住不动的键');
          else why.push('另一手专注定位');
        }
        // Two fast presses one hand can still force (硬抗); a third in a row has to be split between the hands
        // (or handed to an elbow) — TAPE ERROR - 41 at 1:42: 4 4 5 is right, left, right.
        if (tooFast(limb, t, group) && !bounce) {
          c += W.tooFast;
          why.push('连续高速，需要拆手');
        } else if (d < EPS && t - limb.used < FAST) {
          // (A chord repeated by both hands is hard-held: 23896 combos 407–411; the higher price is for a
          // single key, which the other hand could take — 18727 combo 351.)
          c += group.notes.length > 1 ? 0.8 : W.jack;
          why.push('同手快速连打');
        }
        // With its elbow resting on a key, the hand reaches that key's neighbours by turning the forearm: not
        // a reach across (6079 at 2:10: left elbow on 3, left hand on 6).
        const elbowArm = p.limb + 'E',
          ex = state.limbs[elbowArm],
          // (In a fast run, an elbow that tapped a moment ago is still there: 5867's tail, left elbow on 1,
          // left hand on 4.)
          rest = Object.keys(ex?.ends || {})
            .map(Number)
            .filter(
              (y) => ex.ends[y] > t + EPS || ((group.fast || group.fastChords) && t - ex.used < 2.5 * FAST),
            )
            .concat(at[elbowArm]?.keys || []),
          turn = rest.length === 1 && ARM_PAIRS[elbowArm].some(([h, e]) => h === key && e === rest[0]);
        const row = (k) => (k === 1 || k === 4 ? 0 : k === 2 || k === 5 ? 1 : 2);
        if (turn) {
          why.push('肘不动，小臂转向');
          // 6.17.9: elbow on 1 with the hand on 4 (or elbow 4, hand 1) twists the forearm across the top row
          // and swaps what the eye reads by colour; 1 + 2 / 4 + 5 are the elbow pairs players reach for first
          // (苹果铃声 1:43, combo 1263: left elbow 2 + left hand 1 throughout, not right elbow 4 + right hand 1).
          // (Not in a fast run of chords, where elbow 1 + hand 4 is how 14 + 45 is split: 5867 Burn's tail.)
          if (!group.fastChords && ((key === 4 && rest[0] === 1) || (key === 1 && rest[0] === 4)))
            c += W.topTwist;
          // Pointing the forearm down (hand below the elbow) is the less natural way round.
          if (row(key) > row(rest[0])) c += W.handBelow;
        } else if (sideOf(key) !== p.limb) {
          // (half in a slow 规律 run: there is time to get over — TAPE ERROR - 41 combo 846, left hand on 6)
          c += (key === 2 || key === 5 ? W.cross * 1.6 : W.cross) * (group.rhythm ? 0.5 : 1);
          why.push('伸到对侧');
        }
        // 6.17.10: any hand pressing a lower row than its own resting elbow (right elbow 4, right hand 5) has
        // the shoulder up the same way, pair or not.
        if (!turn && rest.length === 1 && row(key) > row(rest[0])) c += W.handBelow;
      } else if (p.extend) {
        c += W.forearm + 1;
        why.push('肘部加压相邻键');
        // (6.17.13: not a tap of 交互, which the hands take by turns — 5867 Burn combo 476, with the left elbow
        // down on 2 the left hand takes 3)
        if (group.scatter && !hold) c += W.scatter;
      } else if (p.limb === 'LE' || p.limb === 'RE') {
        c += hold ? W.forearmHold : W.forearm;
        if (p.keys.some((k) => k === 1 || k === 4)) c += W.forearmHigh;
        if (
          p.keys.length === 1 &&
          !group.fastChords &&
          (at[p.limb[0]]?.keys || []).some(
            (k) => (k === 4 && p.keys[0] === 1) || (k === 1 && p.keys[0] === 4),
          )
        )
          c += W.topTwist;
        if (tooFast(limb, t, group)) c += W.tooFast;
        if (group.blur) c += W.blurElbow;
        // In a fast run of chords the forearm strikes one key and the hand the other; lying across two keys
        // and lifting again at once is not how it is played.
        if (group.fastChords && p.keys.length === 2 && !hold) c += W.pairFast;
        // A hold that appears on its own goes to the free hand first: that is what a player does on sight,
        // even knowing the chart (TAPE ERROR - 41 ending: hands hold 2 / 4 first, elbows take 3 / 5 later).
        const hand = state.limbs[p.limb[0]],
          rowOf = (k) => (k === 1 || k === 4 ? 0 : k === 2 || k === 5 ? 1 : 2);
        // The elbow coming down above a key its own hand still holds (elbow 2 over a hand on 3): the same
        // lifted shoulder as a hand turning below a resting elbow, whichever came first.
        const handKeys = [
          ...Object.keys(hand.ends || {})
            .map(Number)
            .filter((k) => hand.ends[k] > t + EPS),
          ...(at[p.limb[0]]?.keys || []),
        ];
        if (p.keys.length === 1 && handKeys.some((k) => rowOf(k) > rowOf(p.keys[0]))) c += W.handBelow;
        if (hold && !at[p.limb[0]] && hand.busy <= t + EPS && group.notes.length === 1) c += W.handFirst;
        // A forearm on the far bottom key (right elbow on 3, left elbow on 6) reaches over like a hand does.
        // 6.17.10: and the upper arm is too short for it — the body has to lean over, which costs effort,
        // mobility and balance (left elbow 1/2 with right elbow 3: no; the left elbow takes 3, the right 6).
        if (p.keys.length === 1 && sideOf(p.keys[0]) !== p.limb[0]) c += W.cross + W.elbowReach;
        // 6.17.13: lying across two keys while its own hand is free: players take one with the elbow and the
        // other with the hand (5867 Burn combo 476: 2+5+6 is left elbow 2, right elbow 6, right hand 5).
        if (p.keys.length === 2 && !at[p.limb[0]] && state.limbs[p.limb[0]].busy <= t + EPS) c += 1;
        // (lying across both sides — 3 + 6, 1 + 4 — its elbow end is over there too: half of it, 6.17.12)
        if (p.keys.length === 2 && sideOf(p.keys[0]) !== sideOf(p.keys[1])) c += W.elbowReach * 0.5;
        // (6.17.13: at most 1.5 for the hurry when it has just let go of a hold and slides along to the next
        // key — 5867 Burn beat 136, the right elbow from the 6 hold to 5; quick elbow taps keep the full price)
        const slid =
          d < 1.01 && Object.values(limb.ends || {}).some((e) => e > limb.used + 0.2 && t - e < 0.25);
        if (d > EPS && limb.used > -Infinity)
          c += W.forearmMove * d + (slid ? Math.min(1.5, (0.3 / gap) * 2) : (0.3 / gap) * 2);
        // Look ahead while it holds: notes on this arm's side that its hand could not press from there (a
        // forearm across two keys lifts the hand; on one key the hand reaches only its neighbours) — 6079,
        // beat 274: a right forearm on 3 would leave the right hand unable to play 4 and 5.
        const te = Math.max(...p.keys.map((k) => group.byKey[k].te)),
          side = p.limb[0],
          reach =
            p.keys.length === 1 ? ARM_PAIRS[p.limb].filter(([, e]) => e === p.keys[0]).map(([h]) => h) : [];
        let blocked = 0;
        for (let i = (group.index ?? Infinity) + 1; group.list && i < group.list.length; i++) {
          const later = group.list[i];
          if (later.t >= te - EPS || blocked >= 6) break;
          for (const n of later.notes) if (sideOf(n.key) === side && !reach.includes(n.key)) blocked++;
        }
        c += W.blockAhead * Math.min(6, blocked);
        // 6.17.7: the hand already holds a key of this forearm's pair (right hand on 3, elbow down on 6 —
        // 14384 combo 1130, the left hand on 1 too): the forearm just lies down along it, the arm stays put.
        if (
          p.keys.length === 1 &&
          handKeys.some((k) => ARM_PAIRS[p.limb].some(([h, e]) => h === k && e === p.keys[0])) &&
          Object.values(hand.ends || {}).some((e) => e > t + EPS)
        )
          c -= W.lieDown;
        why.push(p.keys.length === 2 ? '肘压两键' : '肘部按键');
      } else {
        // Head (5 keys and more), knee (one, on 3 or 6) and body (6 keys): only where arms are not enough.
        // A knee holding 3 / 6 while the hands roam (5867 Burn): with only three keys down at the most, a hand
        // reaching over usually does it (14384, beat 393), so the knee costs more there.
        c += p.limb === 'K' ? W.knee + (group.peak <= 3 ? W.kneeLight : 0) : W.body;
        // Neck and knee are far less nimble than an elbow: long holds and quick repeats cost more, the head
        // most (a good chart does not ask for long, fast or precise head work).
        const long = Math.max(...p.keys.map((k) => group.byKey[k].te - t));
        if (p.limb === 'H') c += W.headHold * long;
        if (p.limb === 'K') c += W.kneeHold * long;
        if ((p.limb === 'H' || p.limb === 'K') && t - limb.used < 0.6) c += W.slowRepeat;
        // Belly and knee together: the hips go forward for the belly while one leg is lifted — awkward.
        const other = p.limb === 'K' ? 'B' : p.limb === 'B' ? 'K' : null;
        if (other && (at[other] || state.limbs[other].busy > t + EPS)) c += W.kneeBelly;
        why.push(p.limb === 'B' ? '身体按键' : p.limb === 'H' ? '头部按键' : '膝盖按键');
      }
      cost += c;
      notes.push({ p, why, cost: c });
    }
    let oriented = false; // (crossed hands along the way the doubles lead are fine)
    // 6.17.13 双押方向: the same hand on the upper key as in the last double on one side.
    if (group.orient !== undefined && picks.length === 2 && picks.every((p) => p.keys.length === 1)) {
      let back = state;
      for (let k = group.index - 1; k > group.orient && back; k--) back = back.back;
      const before = back?.pick,
        upper = (ps) => {
          const [a, b] = ps.map((p) => p.keys[0]);
          return ps[ROW[a] < ROW[b] ? 0 : 1].limb;
        };
      if (
        before?.length === 2 &&
        before.every((p) => (p.limb === 'L' || p.limb === 'R') && p.keys.length === 1) &&
        picks.every((p) => p.limb === 'L' || p.limb === 'R') &&
        upper(before) !== upper(picks)
      ) {
        cost += W.orient;
        for (const n of notes) n.why.push('双押方向反了');
      } else if (before?.length === 2) oriented = true;
    }
    // Hands crossed: the left hand right of the right hand.
    const lk = at.L ? at.L.keys[0] : (held.L ?? null),
      rk = at.R ? at.R.keys[0] : (held.R ?? null);
    // (Not where a hand ends a slide on the far side: the left hand sliding 4 1 2 3 6 holds 6 and the right
    // hand takes 1 — 18727 combo 48.)
    const sliding = group.notes.some((n) => n.arcFrom !== undefined);
    if (lk !== null && rk !== null && POS[lk][0] > POS[rk][0] + EPS && !sliding && !oriented) {
      cost += W.crossed;
      for (const n of notes) if (n.p.limb === 'L' || n.p.limb === 'R') n.why.push('双手交叉');
    }
    // 6.17.10: inside a fast run of doubles each double is one arm — its hand and its elbow — and the arms
    // take turns (Burn's tail: 45 = right hand 4 + right elbow 5, 14 = left elbow 1 + left hand 4; 苹果铃声
    // combo 1551: 32 = left elbow 3 + left hand 2, 41 = right elbow 4 + right hand 1). Two hands, or a forearm
    // lying across both keys, cost more there.
    if (group.fastChords && picks.length && new Set(group.notes.map((n) => n.key)).size === 2) {
      const limbs = picks
        .map((p) => p.limb)
        .sort()
        .join('');
      if (!['LLE', 'RRE'].includes(limbs)) cost += W.oneArm;
    }
    return explain ? { cost, notes } : cost;
  }
  function advance(state, picks, group, cost, lag) {
    const limbs = { ...state.limbs };
    for (const p of picks) {
      const end = Math.max(
        ...p.keys.map((k) => {
          const n = group.byKey[k];
          return n.arcUntil !== undefined && n.te > n.arcUntil - EPS
            ? Math.min(n.te, n.arcUntil) - 0.01
            : n.te;
        }),
      );
      if (p.extend) {
        const x = limbs[p.limb];
        limbs[p.limb] = {
          ...x,
          keys: [p.extend, ...p.keys],
          ends: { ...x.ends, [p.keys[0]]: end },
          used: group.t,
          recent: [group.t, ...(x.recent || [])].slice(0, 2),
          busy: Math.max(x.busy, end),
          free: Math.max(x.free, end + lag),
        };
        continue;
      }
      limbs[p.limb] = {
        keys: p.keys,
        ends: Object.fromEntries(p.keys.map((k) => [k, group.byKey[k].te])),
        used: group.t,
        recent: [group.t, ...(state.limbs[p.limb].recent || [])].slice(0, 2),
        busy: end > group.t + EPS ? end : group.t,
        // (A hold can be let go a little early to get to the next key: Minecraft beat 361–365, the left
        // hand slides 2 3 6, holds 6, and then goes to 1.)
        // (23896 beat 418.25: the hands slide to 3 + 6, held 0.24 s, and are back on 1 + 4 0.16 s later.)
        free: end > group.t + EPS ? end + lag - Math.min(0.1, (end - group.t) * 0.4) : group.t,
        guard: p.keys.every((k) => group.byKey[k].guard),
        sweep: p.keys.every((k) => group.byKey[k].sweep),
      };
    }
    return { cost: state.cost + cost, limbs, back: state, pick: picks };
  }
  const signature = (s) =>
    LIMBS.map((l) => {
      const x = s.limbs[l];
      return x.keys.join('') + (x.busy > -Infinity ? Math.round(x.busy * 50) : '-');
    }).join('|');

  /**
   * chart: { bpm, notes: [{ lane 0–5, beat, end }], timings?, offset?, audioBeat?, mode? }
   * options: { beatToTime?(chart, beat), lag? (ms, default 40), beam? (default 24) }
   */
  function search(chart, options = {}) {
    const { notes, groups, skipped, lag } = prepare(chart, options);
    // Seesaw: a two-key hand–elbow chord of one arm with one of the other arm less than 0.1 s before or
    // after (5867 Burn, beats 219–220: 4+5, 1+2, 4+5 …). Only there is a forearm worth it for two keys.
    groups.forEach((g, i) => {
      const keys = [...new Set(g.notes.map((n) => n.key))],
        mine = armChord(keys, 'LE') ? 'RE' : armChord(keys, 'RE') ? 'LE' : null,
        near = (h) =>
          h && Math.abs(h.t - g.t) < 0.1 + EPS && armChord([...new Set(h.notes.map((n) => n.key))], mine);
      g.seesaw = !!mine && (near(groups[i - 1]) || near(groups[i + 1]));
      // 6.17.9: a two-key hand–elbow chord between chords of three keys and more that contain both keys
      // (苹果铃声 1:43, combo 1263: 1+2+4, 1+2, 1+2+4 …): the same arm keeps its hand and elbow on them. A
      // player reads the passage as one shape by its colours; switching limbs for every other chord does not
      // happen. Elbows may take it, and changing who presses which key costs (see W.keep).
      const both = (h) =>
        h &&
        Math.abs(h.t - g.t) < 0.6 + EPS &&
        new Set(h.notes.map((n) => n.key)).size > 2 &&
        keys.every((k) => h.notes.some((n) => n.key === k));
      // (Side pairs only — 1+2, 4+5, 2+3, 5+6: a 1+4 or 3+6 double is two hands.)
      g.shape =
        keys.length === 2 &&
        sideOf(keys[0]) === sideOf(keys[1]) &&
        (both(groups[i - 1]) || both(groups[i + 1]));
    });
    // 6.17.9: a run of doubles with one key in all of them while the other wanders without a rule (21 13 16 15
    // 14 15 16 13 21: 1 throughout, the other on 2, 3, 6, 5, 4 …). A player keeps one hand on the key that
    // stays — it only follows the beat — and lets the other hand do the finding. Three or more different
    // partners count; a swing between two (21 14 21 14, or 21 21 14 14 14 21 14) is a fixed shape already
    // and needs nothing.
    const two = (g) => new Set(g.notes.map((n) => n.key)).size === 2 && g.notes.length === 2;
    for (let i = 0; i < groups.length;) {
      if (!two(groups[i])) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < groups.length && two(groups[j + 1]) && groups[j + 1].t - groups[j].t < 0.5 + EPS) j++;
      // the longest stretches sharing one key
      for (let a = i; a <= j;) {
        let best = null;
        for (const k of groups[a].notes.map((n) => n.key)) {
          let b = a;
          while (b + 1 <= j && groups[b + 1].notes.some((n) => n.key === k)) b++;
          if (!best || b > best.b) best = { k, b };
        }
        const run = groups.slice(a, best.b + 1),
          others = new Set(run.map((g) => g.notes.find((n) => n.key !== best.k).key));
        // Only when the doubles are many (six and more): in a short stretch the hands may swap for a moment —
        // 14, 12, 15: left 1, then left 2 / right 1, then left 1 again — which costs a player little.
        if (run.length >= 6 && others.size >= 3) for (const g of run) g.anchor = best.k;
        a = best.b + 1;
      }
      i = j + 1;
    }
    // Fast runs: presses less than FAST apart, three or more in a row. Judged by time, not by note value
    // (a 1/16 at 100 BPM is 150 ms and needs no split; at 200 BPM it is 75 ms). A run of double chords
    // (5867 Burn's tail, 45 12 45 14 … every 75 ms) may use the elbows: the elbows take one key of each pair
    // and the hands share the rest.
    for (let i = 0; i < groups.length;) {
      let j = i;
      while (j + 1 < groups.length && groups[j + 1].t - groups[j].t < FAST) j++;
      const run = groups.slice(i, j + 1),
        chords = run.filter((g) => new Set(g.notes.map((n) => n.key)).size >= 2).length;
      for (const g of run) {
        g.fast = run.length >= 3;
        g.fastChords = run.length >= 3 && chords >= 3 && chords * 2 >= run.length;
      }
      i = j + 1;
    }
    // 6.17.10: doubles alternating a little slower still need both arms (苹果铃声 combo 1551: 32 41 32 41 …
    // every 107 ms with the right knee on 6: left elbow 3 + left hand 2, right elbow 4 + right hand 1). Runs of
    // doubles only — at least four in a row, all of two keys, under CHORD_FAST apart.
    const pairOf = (g) => g.notes.length === 2 && new Set(g.notes.map((n) => n.key)).size === 2;
    for (let i = 0; i < groups.length;) {
      let j = i;
      while (
        j + 1 < groups.length &&
        pairOf(groups[j]) &&
        pairOf(groups[j + 1]) &&
        groups[j + 1].t - groups[j].t < CHORD_FAST
      )
        j++;
      if (j - i >= 3) for (let k = i; k <= j; k++) groups[k].fastChords = true;
      i = j + 1;
    }
    markSlides(groups); // again, now that the fast runs of doubles are known
    const beam = Math.max(4, Math.min(256, options.beam || 24));
    let states = [startState()];
    const problems = [];
    groups.forEach((g, i) => ((g.list = groups), (g.index = i)));
    for (const g of groups) {
      g.byKey = {};
      for (const n of g.notes) {
        if (g.byKey[n.key]) n.duplicate = true;
        else g.byKey[n.key] = n;
      }
      const keys = Object.keys(g.byKey).map(Number);
      const next = new Map();
      for (const s of states) {
        // Keys still held, and the limbs holding them.
        const held = {},
          heldKeys = new Set();
        let busy = 0;
        for (const l of LIMBS)
          if (s.limbs[l].busy > g.t + EPS) {
            busy++;
            held[l] = s.limbs[l].keys[0];
            for (const [k, end] of Object.entries(s.limbs[l].ends || {}))
              if (end > g.t + EPS) heldKeys.add(+k);
          }
        const need = keys.length + busy;
        g.crowd = need;
        const allow = {
          L: true,
          R: true,
          // A forearm: three keys and more, a hold that has to stay while others come, or a two-key chord that
          // is exactly one arm's hand–elbow pair (1+2 / 4+5 … struck by hand and elbow together, 5867).
          LE:
            need > 2 ||
            (g.peak > 2 && keys.some((k) => g.byKey[k].hold)) ||
            ((g.seesaw || g.shape) && armChord(keys, 'LE')) ||
            (g.fastChords && keys.length >= 2),
          RE:
            need > 2 ||
            (g.peak > 2 && keys.some((k) => g.byKey[k].hold)) ||
            ((g.seesaw || g.shape) && armChord(keys, 'RE')) ||
            (g.fastChords && keys.length >= 2),
          // The head from five keys down (TAPE ERROR - 41's ending), a knee when the arms are full (four
          // or more, as in 5867 Burn), the body (肚子) only for six (6079).
          H: need > 4,
          K: need > 3 || (g.peak > 2 && keys.some((k) => (k === 3 || k === 6) && g.byKey[k].hold)),
          B: g.peak > 5, // (six keys really down — not limbs that are merely still busy: 18727 combo 1710)
        };
        // A key pressed again while its own hold has not ended: the chart asks for the impossible.
        const clash = keys.filter((k) => heldKeys.has(k));
        let options = assignments(keys, s, g.t, allow);
        let penalty = 0;
        if (!options.length) {
          // Nothing free enough: the cheapest assignment as if the busiest limbs were free, marked.
          const loose = { ...s, limbs: { ...s.limbs } };
          for (const l of LIMBS) loose.limbs[l] = { ...s.limbs[l], busy: -Infinity };
          options = assignments(keys, loose, g.t, {
            L: true,
            R: true,
            LE: true,
            RE: true,
            // (Body and head still only for the keys they are for: 18727 combo 1710, three guard doubles
            // within 75 ms, is no belly.)
            B: g.peak > 5,
            H: g.peak > 4,
            K: true,
          });
          penalty = W.conflict;
        }
        for (const picks of options) {
          const c = stepCost(s, picks, g, held) + penalty + clash.length * W.conflict,
            n = advance(s, picks, g, c, lag);
          n.conflict = penalty > 0 || clash.length > 0;
          const sig = signature(n),
            old = next.get(sig);
          if (!old || old.cost > n.cost) next.set(sig, n);
        }
      }
      states = [...next.values()].sort((a, b) => a.cost - b.cost).slice(0, beam);
    }
    // Back from the best end.
    const path = [];
    for (let s = states[0]; s && s.pick; s = s.back) path.push(s);
    path.reverse();
    const decisions = [];
    path.forEach((s, gi) => {
      const g = groups[gi],
        before = s.back,
        held = {};
      for (const l of LIMBS) if (before.limbs[l].busy > g.t + EPS) held[l] = before.limbs[l].keys[0];
      const { notes: told } = stepCost(before, s.pick, g, held, true);
      for (const { p, why } of told)
        for (const k of p.keys) {
          const n = g.byKey[k];
          decisions.push({
            id: n.id,
            inputIndex: n.inputIndex,
            groupIndex: gi,
            key: k,
            beat: n.beat,
            endBeat: n.end,
            t: n.t,
            end: n.te,
            guard: n.guard,
            fastChords: !!g.fastChords,
            anchor: g.anchor !== undefined,
            arc: !!n.arc,
            scatter: !!g.scatter,
            rhythm: !!g.rhythm,
            led: g.orient !== undefined || g.lockPrev !== undefined,
            limb: p.limb,
            hand: p.limb === 'L' || p.limb === 'LE' ? 'L' : p.limb === 'R' || p.limb === 'RE' ? 'R' : '',
            hard:
              why.some((w) => w !== '伸到对侧' && w !== '肘压两键' && w !== '肘部按键') ||
              p.limb === 'B' ||
              p.limb === 'H' ||
              p.limb === 'K' ||
              ((p.limb === 'LE' || p.limb === 'RE') && !n.hold),
            conflict: !!s.conflict,
            reason:
              [NAMES[p.limb], ...why, ...(n.guard ? [GUARD_TEXT] : [])].join(' · ') +
              (s.conflict ? ' · 当前方案无法同时按到' : ''),
          });
        }
      for (const n of g.notes)
        if (n.duplicate) {
          skipped.push({ inputIndex: n.inputIndex, why: '同一时刻同一键重复' });
          problems.push({ beat: n.beat, key: n.key, why: '同一时刻同一键有两个音符' });
        }
    });
    decisions.sort((a, b) => a.t - b.t || a.key - b.key);
    // A note on a key whose hold is still going: a problem of the chart itself.
    const holding = new Map();
    for (const d of decisions) {
      const until = holding.get(d.key);
      if (until !== undefined && d.t < until - EPS) {
        d.conflict = true;
        d.chartError = true;
        d.reason += ' · 这个键的长条还没结束';
        problems.push({ beat: d.beat, key: d.key, why: '长条结束前同一键又有音符' });
      }
      if (d.end > d.t + EPS) holding.set(d.key, Math.max(until ?? -Infinity, d.end));
    }
    const count = (f) => decisions.filter(f).length,
      groupsOf = (f) => new Set(decisions.filter(f).map((d) => d.groupIndex)).size;
    const stats = {
      total: decisions.length,
      groups: groups.length,
      skipped: skipped.length,
      fake: skipped.filter((s) => s.why.startsWith('假键')).length,
      ...Object.fromEntries(LIMBS.map((l) => [l, count((d) => d.limb === l)])),
      cross: count((d) => (d.limb === 'L' || d.limb === 'R') && sideOf(d.key) !== d.limb),
      hard: count((d) => d.hard),
      conflicts: count((d) => d.conflict),
      hardGroups: groupsOf((d) => d.hard),
      conflictGroups: groupsOf((d) => d.conflict),
      maxTogether: Math.max(0, ...together(decisions)),
    };
    stats.hardPer100 = stats.total ? (100 * stats.hard) / stats.total : 0;
    return {
      engine: 'DanceCube Studio 手序 ' + VERSION + '（自有双手模型）',
      notes: decisions,
      stats,
      skipped: skipped.sort((a, b) => a.inputIndex - b.inputIndex),
      problems,
      signature: decisions.map((d) => (d.limb.length === 1 ? d.limb : d.limb.toLowerCase()[0])).join(''),
    };
  }
  /* How many keys are down at each start (new ones and holds still going). */
  function together(decisions) {
    const out = [];
    for (let i = 0; i < decisions.length; i++) {
      const t = decisions[i].t;
      if (i && Math.abs(decisions[i - 1].t - t) < EPS) continue;
      out.push(
        decisions.filter((d) => d.t <= t + EPS && (Math.abs(d.t - t) < EPS || d.end > t + EPS)).length,
      );
    }
    return out;
  }
  /** Notes of a TXT file as editor notes (lane 0–5, beat, end), fakes kept as end = beat. */
  function fromTXT(text) {
    const notes = [];
    for (const line of String(text)
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)) {
      const m = line.trim().match(/^([1-6]{1,6})-([-+]?[\d.]+)(?:-([-+]?[\d.]+))?$/);
      if (!m) continue;
      const beat = +m[2],
        end = m[3] === undefined ? null : +m[3];
      for (const k of m[1]) notes.push({ lane: +k - 1, beat, end });
    }
    return notes;
  }
  /**
   * The analysis. With 大枫树·枫律 V26 loaded (root.FenglvHands), the hands are V26's: our search only
   * decides what the hands cannot do (fakes and chart errors out, forearms, body and head where more
   * than two keys are down), and V26 then solves the two-hand part, unchanged, on what is left.
   * Without V26, or with options.engine = 'own', our own search gives the hands as well.
   */
  /*
   * The search works with V26's key numbers 1–6; what leaves this file also carries `lane` (0–5), the name
   * the rest of DanceCube Studio uses for a track (chart notes, preview, 试玩).
   */
  function withLanes(report) {
    for (const n of report.notes) n.lane = n.key - 1;
    for (const p of report.problems) p.lane = p.key - 1;
    return report;
  }
  /*
   * 保护套 right after a note on its own key (a jack whose second note is a 1-物量 short hold): the same
   * limb touches again, as players do (单手硬抗, TAPE ERROR - 41 beats 16.75 / 17), instead of the other
   * hand coming in. Such a "rider" is left out of the search and gets its leader's limb afterwards. Only a
   * rider alone at its moment, within 0.25 s of its leader's release, with nothing on that key between.
   */
  function riders(chart, options) {
    const { notes, groups } = prepare(chart, options),
      inRhythm = new Set(groups.filter((g) => g.rhythm).flatMap((g) => g.notes)),
      out = new Map(),
      last = {},
      at = new Map();
    for (const n of notes) at.set(Math.round(n.t * 1e5), (at.get(Math.round(n.t * 1e5)) || 0) + 1);
    // 6.17.10: a 保护套 inside a jack — another note on its key soon after, too (18727 combo 351–353: 6, 6 保护套,
    // 6 every 75 ms) — is just a tap of that jack, and a jack that fast is split between the hands (交互).
    const nextOnKey = (n) => notes.find((m) => m.key === n.key && m.t > n.t + EPS);
    for (const n of notes) {
      const lead = last[n.key],
        after = nextOnKey(n),
        inJack = after && after.t - n.t < 0.2 + EPS && n.t - lead?.t < 0.2 + EPS,
        // (and nothing else in between: 1, 4, 1, 4 保护套 every 107 ms is 交互, not one hand — 苹果铃声 combo 1916)
        between = lead && notes.some((m) => m.t > lead.t + EPS && m.t < n.t - EPS),
        // (nor when the next note of any key follows within 0.15 s: then it is part of a fast interaction)
        rushed = notes.some((m) => m.t > n.t + EPS && m.t < n.t + 0.15);
      if (rushed) {
        last[n.key] = n;
        continue;
      }
      if (
        n.guard &&
        lead &&
        !inRhythm.has(n) &&
        !inJack &&
        !between &&
        n.t - lead.te <= 0.25 + EPS &&
        at.get(Math.round(n.t * 1e5)) === 1
      )
        out.set(n.inputIndex, { lead: out.get(lead.inputIndex)?.lead ?? lead.inputIndex, n });
      last[n.key] = n;
    }
    return out;
  }
  function analyze(chart, options = {}) {
    const ride = riders(chart, options);
    if (!ride.size) return withLanes(combined(chart, options));
    const keep = [];
    (chart.notes || []).forEach((_, i) => ride.has(i) || keep.push(i));
    const r = combined({ ...chart, notes: keep.map((i) => chart.notes[i]) }, options);
    for (const n of r.notes) n.inputIndex = keep[n.inputIndex];
    for (const n of r.skipped) n.inputIndex = keep[n.inputIndex];
    const byIndex = new Map(r.notes.map((n) => [n.inputIndex, n]));
    for (const [index, { lead, n }] of ride) {
      const base = byIndex.get(lead);
      if (!base) continue;
      r.notes.push({
        ...base,
        id: chart.notes[index].id ?? null,
        inputIndex: index,
        key: n.key,
        beat: n.beat,
        endBeat: n.end,
        t: n.t,
        end: n.te,
        guard: true,
        hard: false,
        conflict: false,
        reason: NAMES[base.limb] + ' · 同一只手再点一下（' + GUARD_TEXT + '）',
      });
      r.stats[base.limb]++;
      r.stats.total++;
    }
    r.notes.sort((a, b) => a.t - b.t || a.key - b.key);
    let gi = -1,
      last = null;
    for (const n of r.notes) {
      if (last === null || Math.abs(n.t - last) > EPS) gi++;
      last = n.t;
      n.groupIndex = gi;
    }
    r.stats.groups = gi + 1;
    r.signature = r.notes.map((d) => (d.limb.length === 1 ? d.limb : d.limb.toLowerCase()[0])).join('');
    return withLanes(r);
  }
  function combined(chart, options) {
    const own = search(chart, options),
      F = root.FenglvHands;
    if (options.engine === 'own' || !F) return own;
    // Notes of forearms, body and head stay ours, and so do hand notes held or pressed while one of them is
    // down: there the hand's place depends on its forearm (see armOk), which V26 does not know.
    const busy = own.notes
        .filter((n) => n.limb !== 'L' && n.limb !== 'R')
        .map((n) => [n.t - 0.05, Math.max(n.end, n.t) + 0.05]),
      during = (n) => busy.some(([a, b]) => n.t <= b && Math.max(n.end, n.t) >= a);
    // 6.17.10: a 保护套 with another note within 0.15 s before or after is a tap of a fast interaction; V26
    // reads it as a hold and keeps one hand on it (苹果铃声 combo 1916: 1 4 1 4 保护套 every 107 ms).
    const starts = own.notes.map((n) => n.t),
      near = (n) => starts.some((t) => Math.abs(t - n.t) > EPS && Math.abs(t - n.t) < 0.15),
      // the whole run around it too (notes chained less than 0.15 s apart), so one solver plays it
      quick = new Set();
    {
      const sorted = [...own.notes].sort((a, b) => a.t - b.t);
      for (let i = 0; i < sorted.length;) {
        let j = i;
        while (j + 1 < sorted.length && sorted[j + 1].t - sorted[j].t < 0.15) j++;
        const run = sorted.slice(i, j + 1);
        if (run.some((n) => n.guard && near(n))) for (const n of run) quick.add(n.inputIndex);
        i = j + 1;
      }
    }
    const quickGuard = (n) => quick.has(n.inputIndex);
    const extra = new Map(
      // (Fast runs of double chords are ours too: V26 splits by note value, and has no elbows.)
      own.notes
        .filter(
          (n) =>
            !n.hand ||
            n.limb.length > 1 ||
            during(n) ||
            n.fastChords ||
            n.anchor ||
            n.arc ||
            n.scatter ||
            n.rhythm ||
            n.led ||
            quickGuard(n),
        )
        .map((n) => [n.inputIndex, n]),
    );
    // A hand holding one of our notes is not free for V26 either, which never sees that hold: notes that
    // start while one of ours is held stay ours too (5867 Burn, beat 4: the right hand holds 5, so the 6
    // goes to the left hand, not to the right one), and so do notes up to 0.3 s after that hold, where the
    // limb that just let go is the natural one again (beat 61: the left hand that held 1 takes 1). Repeat until
    // nothing more joins.
    for (let grew = true; grew;) {
      grew = false;
      // (6.17.12: and the rest of a chord one of whose notes is ours — 5867 Burn beat 87.5: the 4 of 1 + 4 ends
      // a slide of the right hand, so the 1 is not V26's right hand too)
      const mine = new Set([...extra.values()].map((n) => n.groupIndex));
      for (const n of own.notes)
        if (!extra.has(n.inputIndex) && mine.has(n.groupIndex)) {
          extra.set(n.inputIndex, n);
          grew = true;
        }
      const holds = [...extra.values()].filter((n) => n.end > n.t + EPS).map((n) => [n.t, n.end + 0.3]);
      for (const n of own.notes)
        if (!extra.has(n.inputIndex) && holds.some(([a, b]) => n.t > a + EPS && n.t < b - EPS)) {
          extra.set(n.inputIndex, n);
          grew = true;
        }
    }
    const rest = [],
      back = [];
    const guards = new Set(own.notes.filter((n) => n.guard).map((n) => n.inputIndex)),
      firstOf = new Map(),
      chordBeat = new Map();
    for (const n of own.notes)
      if (!firstOf.has(n.groupIndex) || n.t < firstOf.get(n.groupIndex).t) firstOf.set(n.groupIndex, n);
    for (const n of own.notes) chordBeat.set(n.inputIndex, firstOf.get(n.groupIndex).beat);
    (chart.notes || []).forEach((n, i) => {
      if (extra.has(i) || own.skipped.some((s) => s.inputIndex === i)) return;
      back.push(i);
      // V26 gets each note at its chord's first beat, so a staggered chord stays a chord there too.
      rest.push({
        id: n.id,
        lane: n.lane,
        beat: chordBeat.get(i) ?? n.beat,
        end: guards.has(i) ? null : n.end,
      });
    });
    const v = F.analyzeStudio(
      { ...chart, mode: undefined, notes: rest },
      {
        profile: options.profile || 'smart',
        learn: 'off',
        lag: options.lag ?? 65,
        beatToTime: options.beatToTime,
      },
    );
    const byIndex = new Map(own.notes.map((n) => [n.inputIndex, n])),
      notes = [];
    for (const d of v.notes) {
      const index = back[d.inputIndex],
        mine = byIndex.get(index);
      notes.push({
        ...mine,
        id: chart.notes[index].id ?? null,
        inputIndex: index,
        limb: d.hand,
        hand: d.hand,
        hard: d.hard,
        conflict: d.conflict || !!mine?.chartError,
        reason:
          NAMES[d.hand] +
          ' · ' +
          d.reason +
          (mine?.guard ? ' · ' + GUARD_TEXT : '') +
          (mine?.chartError ? ' · 这个键的长条还没结束' : ''),
        from: 'V26',
      });
    }
    for (const n of extra.values()) notes.push({ ...n, from: 'DCS' });
    notes.sort((a, b) => a.t - b.t || a.key - b.key);
    // Groups again, over all notes.
    let gi = -1,
      last = null;
    for (const n of notes) {
      if (last === null || Math.abs(n.t - last) > EPS) gi++;
      last = n.t;
      n.groupIndex = gi;
    }
    const count = (f) => notes.filter(f).length,
      groupsOf = (f) => new Set(notes.filter(f).map((d) => d.groupIndex)).size;
    const stats = {
      ...own.stats,
      total: notes.length,
      groups: gi + 1,
      ...Object.fromEntries(LIMBS.map((l) => [l, count((d) => d.limb === l)])),
      cross: count((d) => (d.limb === 'L' || d.limb === 'R') && sideOf(d.key) !== d.limb),
      hard: count((d) => d.hard),
      conflicts: count((d) => d.conflict),
      hardGroups: groupsOf((d) => d.hard),
      conflictGroups: groupsOf((d) => d.conflict),
    };
    stats.hardPer100 = stats.total ? (100 * stats.hard) / stats.total : 0;
    return {
      engine: 'DanceCube Studio 手序 ' + VERSION + ' + 大枫树·枫律 V' + String(F.version).split('.')[0],
      notes,
      stats,
      skipped: own.skipped,
      problems: own.problems,
      signature: notes.map((d) => (d.limb.length === 1 ? d.limb : d.limb.toLowerCase()[0])).join(''),
    };
  }
  root.DCHands = { VERSION, analyze, search, fromTXT, NAMES, LIMBS };
})(typeof window === 'undefined' ? globalThis : window);
