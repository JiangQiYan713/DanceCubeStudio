/*
 * 6.17.14 手序分析 · 参数 (DCHandsConfig): the keys' geometry, the time limits and the default weights of
 * the cost model, in one place. js/chart/hands.js reads them; analyze(chart, { weights }) can override
 * weights for one run (see W). Changing a number here changes every analysis: note why in a comment.
 */
(function (root) {
  'use strict';
  'use strict';
  const VERSION = '1.4.0';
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
  const W = Object.freeze({
    travel: 0.6, // per unit of distance
    speed: 2.2, // per unit of (speed − comfortable speed)²
    comfort: 6, // keys of distance per second that cost nothing extra
    rush: 1.4, // per (0.15 s / time since the limb was last used), above 1
    cross: 1.6, // a hand on the other side (2.6 for the far key 2 / 5)
    crossed: 8, // hands crossed over each other (6.18.0: up to twice that from the third press crossed on)
    uncross: 5, // 6.18.0: crossed hands swapping back inside a dense run (under 0.3 s since the last note)
    forearm: 3.2, // a forearm on a tap
    forearmHold: 2.2, // a forearm on a hold
    forearmTap: 6, // 6.17.15: a resting forearm rolled onto a tap its free hand could take
    forearmMove: 1.5, // a forearm that moves to another key
    forearmHigh: 3, // a forearm on an upper key (1 / 4): the arm has to point down (an elbow tap on 4 is awkward)
    body: 7, // body or head
    knee: 12, // a knee on 3 or 6: the player stands on one leg, dearer than the head
    kneeLight: 8, // … where no more than three keys are down (6.18.23: 4 → 8, Burn combo 1235: the right hand holds 6, the left forearm 14)
    headHold: 3, // per second the head stays on a key
    kneeHold: 1, // per second a knee stays on a key
    slowRepeat: 5, // head or knee again within 0.6 s
    blockAhead: 2, // per later note (up to 6) the hand of a holding forearm could not press
    kneeBelly: 8, // belly and knee on the panel at once
    swap: 3, // per key just let go by another limb (within 0.6 s)
    lieDown: 2, // a forearm laid along the key its hand holds
    handBelow: 5, // a hand pressing below its resting elbow: the whole shoulder has to lift (elbow 2, hand 3)
    handFirst: 2.5, // a forearm taking a hold that appears alone while the hand on that side is free
    jackSplit: 14, // 6.18.4 同键成对: two hands taking turns on one key (they collide; the key is hard to find)
    jack: 2, // same hand, same key, faster than FAST (the second of two: still fine)
    tooFast: 12, // a third press in a row less than FAST apart by one limb
    pairFast: 4, // a forearm across two keys for a tap inside a fast run of chords
    crossUneven: 20, // 6.18.22 a forearm across both sides (3+6, 1+4) on a hold and a tap
    armPair: 4, // 6.18.19 全身打法: a double on one arm's pair split between the two hands in a 多押 chart
    // 6.18.23 (6.18.22 had these as W.lock, which the 锁手 weight below overrode)
    guardArm: 12, // 一肘压保护套: the repeated guard pair not by its arm
    elbowLift: 8, // 6.18.23 an elbow tapping alone right after its arm's hand + elbow (全身打法)
    kneeElbow: 8, // 6.18.23 an elbow while a knee is down (全身打法)
    kneeCrossHold: 6, // 6.18.23 with a knee down, a hand holding a key on the far side (全身打法)
    crossDouble: 8, // 6.18.23 a double on one side with the other side's hand in it (全身打法)
    guardFocus: 12, // 一肘压保护套: the arm on the guards taking a note between
    elbowReach: 6, // an elbow on the far bottom key (right elbow 3, left elbow 6), on top of W.cross
    slide: 0.2, // going on round a slide with the same hand (no lift)
    slideBreak: 3, // another hand taking the next note of a slide
    slideCd: 3, // 6.17.13: a slide straight after one's own slide
    slideFar: 1.5, // a slide started on the far side while the other hand is not over there
    slideHand: 2.5, // a slide by the hand whose way round it is not (per note)
    scatter: 6, // the same hand twice in a row in 散点
    triplet: 6, // 6.17.15 三连音: the two taps not by one hand, or the 保护套 by the same hand
    pairSlide: 6, // 6.17.14: 平行双押滑 with an elbow or a hand on the other side
    rhythm: 4, // a 规律 block not one hand's, or two blocks in a row by one hand
    lock: 4, // 锁手: two holds in a row by one hand
    runEnd: 8, // 6.18.1 连打串收尾: a run tapped under the other hand's hold, its last tap after the hold by another hand
    lockInertia: 4, // 6.17.15 锁手惯性: and per hold of the run before it (up to 4), the run having set the way
    orient: 3, // 6.17.13: a double on one side taken the other way round from the last
    oneArm: 3, // a double in a fast run of doubles not played by one arm's hand + elbow
    anchor: 6, // a run of doubles with one fixed key: the fixed key stays with the hand on its side
    topTwist: 3, // elbow 1 + hand 4 or elbow 4 + hand 1: 1 + 2 / 4 + 5 come first
    handsChart: 30, // 6.18.4: an elbow in the fast doubles of a chart for two hands (they are hard-held by the hands)
    blurElbow: 10, // an elbow inside a run of single notes closer than the Perfect window (hands hard-hold it)
    conflict: 1000,
  });
  const EPS = 1e-6,
    MOMENT = 0.04, // seconds: starts closer than this are pressed together (inside the Perfect window)
    GUARD = 0.2, // seconds: one 物量 step — any touch scores it, the hand may leave at once
    // 6.17.14: but only those under 0.11 s look like 保护套 (most in the charts checked are 0.1 s or less,
    // 1/16 or 1/32 of a beat). Longer ones look like short holds: players hold them in 锁手 runs (18727
    // combo 1900–1906, half a beat at 200 BPM, left 2, right 1, left 4, right 5, left 6), though the hand
    // may still let go early (combo 48: the left hand leaves the 6 for the 2 at once).
    GUARD_LOOK = 0.11,
    GUARD_TEXT = '保护套（1 物量短条，按单点）';
  /** Weights for one run: the defaults with some changed ({ scatter: 8 }). */
  const weights = (over) => Object.freeze({ ...W, ...(over || {}) });
  root.DCHandsConfig = Object.freeze({
    VERSION,
    POS,
    dist,
    sideOf,
    SWEEP,
    FAST,
    CHORD_FAST,
    BLUR,
    tooFast,
    RING,
    RING_NEXT,
    LIMBS,
    SLIDE_GAP,
    ROW,
    ringDir,
    NAMES,
    ARM_PAIRS,
    REACH,
    HOME,
    W,
    EPS,
    MOMENT,
    GUARD,
    GUARD_LOOK,
    GUARD_TEXT,
    armChord,
    pairsOf,
    uniq,
    weights,
  });
})(typeof self === 'undefined' ? globalThis : self);
