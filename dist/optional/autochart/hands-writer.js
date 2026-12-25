/*
 * 6.17.14 自动写谱 · 手序编排 (DCHandsWriter). Written by Claude (Anthropic) for DanceCube Studio.
 *
 * The rhythm comes from the charting engine (charting.js, stages 1–5); this writes the lanes the way the
 * 手序分析 (js/chart/hands*.js) says good charts are played. Every bar style has a template taken from
 * the play of charts we checked with players:
 *   交互   hands strictly taking turns, each moving a row at most          18727 combo 113 / 2226
 *   散点   turns too, the keys spread wider                                18727 combo 113
 *   滑键   three or four keys round the ring, down: left 1 2 3 / 4 1 2 3,
 *          right 4 5 6 / 1 4 5 6, the next slide by the other hand          18727 combo 48 / 459 / 1671
 *   锁手   holds by turns, the tap between by the other hand               17099 (19) combo 662, 18727 combo 1907
 *   双押海 doubles one key a side, sliding in parallel 14 25 36             18727 combo 459 / 2318
 *   纵连   blocks of two on one key, left then right (规律)                 TAPE ERROR - 41 combo 841
 *   协调   the other hand mirrors                                          —
 * Doubles on one side keep the way round of the last one (双押方向, 18727 combo 2226). A hand is never asked
 * for two presses less than 0.1 s apart while the other is free, and a holding hand plays nothing.
 *
 * assign(chart, groups, options) returns what charting.js's own assign() returns: [{ group, lanes, holds }].
 * Each bar draws from its own seeded random numbers, so options.attempts = { [bar index]: n } rewrites
 * only those bars (the 手序 review in app/generator.js uses it).
 */
(function (root) {
  'use strict';
  const C = root.DCCore;
  const SIDE = { L: [1, 2, 3], R: [4, 5, 6] },
    ROW = { 1: 0, 2: 1, 3: 2, 4: 0, 5: 1, 6: 2 },
    sideOf = (k) => (k <= 3 ? 'L' : 'R'),
    other = (h) => (h === 'L' ? 'R' : 'L'),
    mirror = (k) => (k <= 3 ? k + 3 : k - 3),
    SLIDES = {
      L: [
        [1, 2, 3],
        [4, 1, 2, 3],
        [1, 2, 3, 6],
      ],
      R: [
        [4, 5, 6],
        [1, 4, 5, 6],
        [4, 5, 6, 3],
      ],
    },
    // 锁手 (17099 combo 662, 18727 combo 1907: hold, tap, hold, tap by turns): the holds go left and right,
    // the tap between by the hand that is not holding. Written without the crossings of those charts (left
    // hand on 6, right on 3), which only fit their speed: each hand keeps its side, taps on 1 and 4.
    LOCK = { R: [5, 6], L: [2, 3] },
    LOCK_TAP = { L: 1, R: 4 },
    PARALLEL = [
      [1, 4],
      [2, 5],
      [3, 6],
      [2, 5],
    ],
    BLOCKS = [
      ['L', 2],
      ['R', 5],
      ['L', 3],
      ['R', 4],
      ['L', 1],
      ['R', 6],
    ];
  function randomOf(seed) {
    let s = seed >>> 0 || 1;
    return () => {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return (s >>> 0) / 4294967296;
    };
  }
  const pick = (list, random) => list[Math.floor(random() * list.length) % list.length];

  function assign(chart, groups, options = {}) {
    const seed = +options.seed || 7321,
      attempts = options.attempts || {},
      FAST = 0.1,
      hands = { L: { key: 2, at: -10, free: -10 }, R: { key: 5, at: -10, free: -10 } },
      out = [];
    let bar = null,
      random = Math.random,
      turn = 'L',
      way = { L: null, R: null }, // the way round of the last double on each side
      slide = null, // { hand, keys, i }
      slideHand = 'L',
      lockAt = { L: 0, R: 0 },
      lockHand = 'L',
      parallel = 0,
      block = { i: 0, n: 0 };
    const freeAt = (h, t) => hands[h].free <= t + 1e-6,
      rested = (h, t) => t - hands[h].at >= FAST - 1e-6;
    /** The hand for a single note: the wish if it can, else the other. */
    function handFor(wish, t) {
      const ok = (h) => freeAt(h, t) && rested(h, t);
      if (ok(wish)) return wish;
      if (ok(other(wish))) return other(wish);
      return freeAt(wish, t) ? wish : freeAt(other(wish), t) ? other(wish) : null;
    }
    // Keys still held at time t (a note there would be a chart error).
    let now = 0;
    const held = (k) => ['L', 'R'].some((h) => hands[h].key === k && hands[h].free > now + 1e-6),
      fit = (h, k, random) => (held(k) ? near(h, random) : k);
    /** A key on the hand's side close to where it is (a row at most), not the one it just pressed. */
    function near(h, random, spread = 1) {
      const from = hands[h].key,
        open = SIDE[h].filter((k) => !held(k)),
        list = open.filter((k) => k !== from && Math.abs(ROW[k] - ROW[from]) <= spread);
      return list.length ? pick(list, random) : pick(open.length ? open : SIDE[h], random);
    }
    function press(h, key, t, end) {
      hands[h].key = key;
      hands[h].at = t;
      hands[h].free = end ?? t;
    }
    for (const group of groups) {
      const { slot } = group,
        t = slot.time;
      now = t;
      if (group.bar !== bar) {
        bar = group.bar;
        random = randomOf(seed * 31 + bar.index * 7919 + (attempts[bar.index] || 0) * 104729);
        slide = null;
        block = { i: Math.floor(random() * 3) * 2, n: 0 };
        if (random() < 0.5) turn = other(turn);
      }
      const style = bar.style,
        holdTo = group.length ? slot.beat + group.length : null,
        end = holdTo === null ? null : C.beatToTime(chart, holdTo) + 0.05,
        nextTime = group.next?.time ?? Infinity,
        lanes = [],
        holds = [];
      // A hold only when the other hand is free to play what comes meanwhile.
      const holdOk = (h) => holdTo !== null && (end <= nextTime + 0.02 || freeAt(other(h), nextTime));
      if (group.size >= 2) {
        const both = freeAt('L', t) && freeAt('R', t);
        let keys;
        if (both) {
          if (style === '双押海' || style === '复合') {
            // 平行双押滑: 14 25 36 25 …, one key a side.
            keys = PARALLEL[parallel++ % PARALLEL.length].slice();
            if (held(keys[0]) || held(keys[1])) keys = [near('L', random), near('R', random)];
          } else if (random() < 0.3 && style !== '交互') {
            // One side, the way round of the last double there (双押方向).
            const side = random() < 0.5 ? 'L' : 'R',
              [a, b] = random() < 0.5 ? [SIDE[side][0], SIDE[side][1]] : [SIDE[side][1], SIDE[side][2]],
              upper = way[side] || pick(['L', 'R'], random);
            way[side] = upper;
            keys = upper === 'L' ? [a, b] : [b, a]; // keys[0] for the left hand
          } else keys = [near('L', random), near('R', random)];
          // keys[0] → left hand, keys[1] → right hand.
          const tL = holdOk('L') && holdOk('R') && end <= nextTime + 0.02;
          press('L', keys[0], t, tL ? end : null);
          press('R', keys[1], t, tL ? end : null);
          for (const k of keys) {
            lanes.push(k - 1);
            holds.push(tL ? holdTo : null);
          }
          out.push({ group, lanes, holds });
          continue;
        }
        // One hand holds: a single by the other.
      }
      // Single notes.
      let h = null,
        key = null;
      if (style === '锁手') {
        if (holdTo !== null) {
          const lh = other(lockHand);
          h = handFor(lh, t);
          const cycle = LOCK[h];
          key = fit(h, cycle[lockAt[h]++ % cycle.length], random);
          lockHand = h;
        } else {
          // The tap between: by the hand that is not holding.
          h = handFor(other(lockHand), t);
          key = h && fit(h, LOCK_TAP[h], random);
        }
      } else if (style === '滑键') {
        const gapOk = group.next ? group.next.time - t <= 0.2 + 1e-6 : false;
        if (!slide && gapOk) {
          const hs = handFor(slideHand, t);
          if (hs) slide = { hand: hs, keys: pick(SLIDES[hs], random), i: 0 };
        }
        if (slide && freeAt(slide.hand, t)) {
          h = slide.hand;
          key = fit(h, slide.keys[slide.i++], random);
          if (slide.i >= slide.keys.length) {
            slideHand = other(slide.hand); // the next slide by the other hand (18727 combo 1671)
            slide = null;
          }
        } else {
          slide = null;
          h = handFor(turn, t);
          key = h && near(h, random);
        }
      } else if (style === '纵连') {
        // 规律: two on one key, then the other hand (TAPE ERROR - 41 combo 841).
        const [bh, bk] = BLOCKS[block.i % BLOCKS.length];
        h = handFor(bh, t);
        key = h === bh ? fit(h, bk, random) : near(h, random);
        if (++block.n >= 2) ((block.n = 0), block.i++);
      } else if (style === '协调') {
        h = handFor(turn, t);
        key = h && (hands[other(h)].at > t - 0.6 ? mirror(hands[other(h)].key) : near(h, random));
        if (key && (sideOf(key) !== h || held(key))) key = near(h, random);
      } else {
        // 交互 and the rest: turns; 散点 spreads wider.
        h = handFor(turn, t);
        key = h && near(h, random, style === '散点' || style === '跳拍' ? 2 : 1);
      }
      if (!h) continue; // both hands holding
      const hold = holdOk(h);
      press(h, key, t, hold ? end : null);
      turn = other(h);
      out.push({ group, lanes: [key - 1], holds: [hold ? holdTo : null] });
    }
    return out;
  }

  /**
   * A bar's score from a 手序 report (js/chart/hands.js): notes that cannot be played count most, then
   * notes for elbows, head, knee or body (a generated chart is for two hands), then hard notes.
   */
  function review(report, barOf) {
    const bars = new Map();
    for (const n of report.notes) {
      const b = barOf(n);
      if (b === undefined) continue;
      const x = bars.get(b) || { notes: 0, conflict: 0, limbs: 0, hard: 0 };
      x.notes++;
      if (n.conflict) x.conflict++;
      if (n.limb !== 'L' && n.limb !== 'R') x.limbs++;
      if (n.hard) x.hard++;
      bars.set(b, x);
    }
    const bad = [];
    for (const [b, x] of bars) {
      x.score = x.conflict * 10 + x.limbs * 3 + x.hard;
      if (x.conflict || x.limbs || x.hard > x.notes * 0.5) bad.push(b);
    }
    return { bars, bad };
  }
  root.DCHandsWriter = { VERSION: '1.0.0', assign, review };
})(typeof window === 'undefined' ? globalThis : window);
