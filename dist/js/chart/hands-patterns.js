/*
 * 6.17.14 手序分析 · 配置识别 (DCHandsPatterns): marks on the groups of simultaneous notes that the search
 * in js/chart/hands.js prices — slides, 交互 (scatter), the way round of doubles, 锁手, parallel double
 * slides, 规律 blocks. One function per pattern; mark(groups) runs them in order (later ones read the marks
 * of earlier ones: 散点 leaves out slides, 规律 leaves out both). Each pattern names in its comment the
 * charts whose play it follows.
 */
(function (root) {
  'use strict';
  const { EPS, FAST, CHORD_FAST, SLIDE_GAP, ROW, RING, RING_NEXT, ringDir, sideOf } = root.DCHandsConfig;
  /* 滑键 (and the reset of every mark) */
  function markArcs(groups) {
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
          'arcWeak',
        ])
          delete n[k];
    }
    const done = []; // finished slides, in order of their end
    const lastOn = {},
      groupOf = new Map();
    for (const g of groups) for (const n of g.notes) groupOf.set(n, g);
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
    /*
     * 6.18.5 引导: a short slide guides the hands only when what comes after it needs it — a slide of five
     * keys or more (one hand round the ring: 5 4 1 2 3 6), or the same slide again on other keys (18727 combo
     * 2237), or it goes on from one. Otherwise it is just a few keys in a row (18727 combo 821: after the 6 hold and the 1, the
     * 2 + 4 is right 4 / left 2 and the 3 the left's), and the slide's hand is only a slight preference:
     * the hands' usual costs decide.
     */
    const like = (x, y) => x.length === y.length && x.dir === y.dir;
    done.forEach((c, i) => {
      if (c.length >= 5) return;
      const start = c[0].t,
        end = c.at(-1).t,
        guides =
          done.some(
            (d, j) =>
              j !== i && d[0].t > start + EPS && d[0].t - end < 1 + EPS && (d.length >= 5 || like(c, d)),
          ) ||
          // (or the last part of a round of slides, the hands taking turns: 18727 combo 1671, 1 2 3 6 / 1 4 5 6 /
          // then 1 4 5 6 again)
          done.some(
            (d, j) =>
              j !== i &&
              d[0].t < start - EPS &&
              start - d.at(-1).t < 1 + EPS &&
              (d.length >= 5 || like(c, d)),
          );
      if (!guides) for (const n of c) n.arcWeak = true;
    });
    function finish(c) {
      // (Not out of a back-and-forth: in 1 4 1 4 5 the last 1 starts no slide — 苹果铃声 combo 1916, 交互.)
      const [h, second] = c.notes;
      // (nor out of a jack: in 1 1 2 3 the second 1 is the other hand's tap, 交互 — 18727 combo 2226)
      const near = (key, gap) => (lastOn[key] || []).some((t) => t < h.t - EPS && t > h.t - gap - EPS);
      if (near(second.key, SLIDE_GAP) || near(h.key, FAST)) c.notes.shift();
      if (c.notes.length < 3) return;
      // (the slide that ended just before this one starts, for taking turns: 456 456 456 …)
      const before = done
        .filter((x) => x.at(-1).t < c.notes[0].t - EPS && x.at(-1).t > c.notes[0].t - SLIDE_GAP - EPS)
        .at(-1);
      if (before) ((c.notes[0].arcPrevKey = before.at(-1).key), (c.notes[0].arcPrevT = before.at(-1).t));
      done.push(c.notes);
      c.notes.dir = c.dir;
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
    // 6.18.5 双押海: in a run of three doubles or more, a short slide through them that takes a hand over to
    // the other side (25 34 16: 2 3 6 for the left, 4 1 2 3 for the right) is no guide — each hand keeps its
    // side, left 2 / right 5, left 3 / right 4, left 1 / right 6 (打法 a). Only a slide of five keys or more
    // with single notes in it goes round.
    const sea = new Set();
    for (let i = 0; i < groups.length;) {
      let j = i;
      while (
        j + 1 < groups.length &&
        groups[j].notes.length === 2 &&
        groups[j + 1].notes.length === 2 &&
        groups[j + 1].t - groups[j].t < SLIDE_GAP + EPS
      )
        j++;
      if (j - i >= 2) for (let k = i; k <= j; k++) sea.add(groups[k]);
      i = j + 1;
    }
    for (const c of done) {
      const inSea = c.filter((n) => sea.has(groupOf.get(n))).length;
      // (a slide made of the doubles alone is the sea's, however long: 4 1 2 3 6 out of 34 16 25 34 16)
      if (!inSea || (c.length >= 5 && inSea < c.length)) continue;
      if (new Set(c.map((n) => sideOf(n.key))).size < 2) continue;
      for (const n of c)
        for (const k of ['arc', 'arcFrom', 'arcT', 'arcUntil', 'arcHand', 'arcLen', 'arcSecond', 'arcWeak'])
          delete n[k];
    }
    for (const g of groups)
      if (g.fastChords && !g.notes.every((n) => n.arc))
        for (const n of g.notes)
          for (const k of ['arc', 'arcFrom', 'arcT', 'arcUntil', 'arcHand', 'arcLen', 'arcSecond'])
            delete n[k];
  }
  /* 散点 / 交互, 保护套 followed by one hand */
  function markScatter(groups) {
    // 6.18.23 无规则散点 (全身打法): in a long run of single notes (16 or more, each under 0.155 s after the last), a short
    // slide of three or four keys is chance, not a slide — 交互 throughout, the hands taking turns even when
    // they end up crossed (Burn combo 1536–1637: … 2 3 6 5 … is left 2, right 3, left 6, right 5).
    for (let i = 0; i < groups.length;) {
      let j = i;
      while (
        j + 1 < groups.length &&
        groups[j].notes.length === 1 &&
        groups[j + 1].notes.length === 1 &&
        groups[j + 1].t - groups[j].t < 0.155 + EPS
      )
        j++;
      // (in a 全身打法 chart only — g.fullBody, set by hands.js before its second pass: 18727 combo 1093 keeps
      // its slides)
      if (j - i >= 15 && groups[i].fullBody) {
        const notes = groups.slice(i, j + 1).map((g) => g.notes[0]),
          // (the slides there, by their first note's arcLen; a long one stays)
          short = notes.filter((n) => n.arc && (n.arcLen || 0) <= 4);
        for (const n of short)
          for (const k of ['arc', 'arcFrom', 'arcT', 'arcUntil', 'arcHand', 'arcLen', 'arcSecond', 'arcWeak'])
            delete n[k];
      }
      i = j + 1;
    }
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
  }
  /* 三连音：两个单点 + 一个保护套 */
  function markTriplet(groups) {
    /*
     * 6.17.15 三连音: two taps and a 保护套 at even steps, again and again (18727 combo 1049–1111: 6 3 4·, 5 6 2·,
     * 3 6 1·, 2 3 5·). One hand plays the two taps, the other the 保护套. Only when the taps are next to each
     * other on the ring and the second is not higher up (3 → 6, 5 → 6, 2 → 3; not 6 → 5), and only for two such
     * units or more in a row.
     */
    const tap = (g) => g && g.notes.length === 1 && !g.notes[0].guard,
      guard = (g) => g && g.notes.length === 1 && g.notes[0].guard,
      units = [];
    for (let i = 0; i + 2 < groups.length; i++) {
      const [a, b, c] = groups.slice(i, i + 3),
        d = b.t - a.t;
      if (!tap(a) || !tap(b) || !guard(c) || d > FAST + EPS || Math.abs(c.t - b.t - d) > 0.02) continue;
      const ka = a.notes[0].key,
        kb = b.notes[0].key;
      if (!RING_NEXT(ka, kb) || ROW[kb] < ROW[ka]) continue;
      // (set apart from what comes before and after)
      const before = groups[i - 1],
        after = groups[i + 3];
      if ((before && a.t - before.t < 1.5 * d) || (after && after.t - c.t < 1.5 * d)) continue;
      units.push(i);
    }
    for (const g of groups) delete g.triplet;
    for (const i of units)
      if (units.includes(i - 3) || units.includes(i + 3))
        ((groups[i].triplet = 'a'), (groups[i + 1].triplet = 'b'), (groups[i + 2].triplet = 'c'));
  }
  /* 双押方向 */
  function markOrient(groups) {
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
  }
  /* 锁手 */
  function markLock(groups) {
    /*
     * 6.17.13 锁手: holds and taps taking turns, each hold lasting until the next one starts (18727 combo 1907–
     * 1960: 3 hold, 1, 2 hold, 1, 3 hold, 1 …). The hand that tapped in between takes the next hold, so the
     * holds go left, right, left, right and each hand plays hold, tap, hold, tap — the way through that
     * players find (one hand on every hold drops it). Holds in a row along the ring are no slide here
     * (6.17.14: 18727 combo 1900–1906 is left 2, right 1, left 4, right 5, left 6 — the right hand then has
     * a reason to be at 3).
     */
    const holdAlone = (g) => g.notes.length === 1 && (g.notes[0].hold || g.notes[0].shortHold);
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
        p.notes[0].realEnd > g.t - 0.05
      ) {
        g.lockPrev = last;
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
      // (its holds go on no slide: the hands take them by turns)
      if (g.lockPrev !== undefined)
        for (const k of ['arc', 'arcFrom', 'arcT', 'arcUntil', 'arcHand', 'arcLen', 'arcSecond'])
          delete g.notes[0][k];
    }
    for (const g of groups) {
      // (6.17.15 锁手惯性: how many holds of the run came before — the longer the run, the stronger its lead)
      if (g.lockPrev !== undefined) g.lockDepth = g.lockRun;
      else delete g.lockDepth;
      delete g.lockRun;
      delete g.lockOk;
    }
  }
  /* 同键成对 */
  function markJackPairs(groups) {
    /*
     * 6.18.4 同键成对: single notes in pairs on one key, the pairs changing key (11 44 55 66, two pairs or
     * more, each press under 0.2 s after the last). Players hard-hold each pair with one hand and the hands
     * take turns pair by pair (left 1 1, right 4 4, left 5 5, right 6 6) — not a split note by note: two
     * hands on one key collide, and a beginner of 拆手 can hardly find the key twice in a row.
     */
    const tap = (g) => g && g.notes.length === 1 && !g.notes[0].hold && !g.notes[0].shortHold,
      key = (g) => g.notes[0].key;
    for (const g of groups) delete g.jackPair;
    for (let i = 0; i < groups.length;) {
      let j = i;
      while (
        tap(groups[j]) &&
        tap(groups[j + 1]) &&
        key(groups[j]) === key(groups[j + 1]) &&
        groups[j + 1].t - groups[j].t < 0.2 &&
        (j === i || groups[j].t - groups[j - 1].t < 0.2) &&
        (j === i || key(groups[j - 1]) !== key(groups[j])) &&
        (!tap(groups[j + 2]) ||
          key(groups[j + 2]) !== key(groups[j]) ||
          groups[j + 2].t - groups[j + 1].t >= 0.2)
      )
        j += 2;
      if (j - i >= 4)
        for (let k = i; k < j; k += 2) {
          groups[k].jackPair = 'a';
          groups[k + 1].jackPair = 'b';
        }
      i = Math.max(i + 1, j);
    }
  }
  /* 连打串收尾 */
  function markRunEnd(groups) {
    /*
     * 6.18.1 连打串收尾 (TAPE ERROR - 41 combo 714–800): one hand holds, the other taps a run of three or more
     * at an even step (left 2 hold, right 1 3 6 …). The hold ends just before the run's last tap: that tap
     * is still the tapping hand's (… 4, right), not the hand just let go — players finish the phrase with
     * the hand already in it.
     */
    const tap = (g) => g && g.notes.length === 1 && !g.notes[0].hold && !g.notes[0].shortHold;
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      delete g.runEnd;
      if (!tap(g) || i < 4) continue;
      const step = g.t - groups[i - 1].t;
      if (step > 0.4 + EPS || step < 0.05) continue;
      let j = i - 1;
      while (j > 0 && tap(groups[j]) && Math.abs(groups[j].t - groups[j - 1].t - step) < 0.02) j--;
      // groups[j] starts the hold the run plays under (a hold alone, or a hold with the run's first tap)
      const run = i - j - 1,
        hold = groups[j].notes.find((n) => n.hold);
      if (run < 3 || !hold || Math.abs(groups[j + 1].t - groups[j].t - step) > 0.02) continue;
      if (hold.realEnd > g.t - EPS || hold.realEnd < groups[i - 1].t - EPS) continue;
      // (not back on the held key itself: the hand that held it presses it again — 18727 combo 16)
      if (g.notes[0].key === hold.key) continue;
      g.runEnd = i - 1;
    }
  }
  /* 平行双押滑 */
  function markPairSlide(groups) {
    /*
     * 6.17.14 平行双押滑: four or more quick doubles (≤ 0.155 s apart), each one key on each side, every
     * side moving one row at a time — each hand keeps its side and slides, even up (18727 combo 2318: 34 25
     * 16 25 34 16 is left 3 2 1 2 3 1, right 4 5 6 5 4 6; with the left hand locked in its own slide the right
     * hand has no choice but to slide 6 5 4 upwards), no elbows.
     */
    for (const g of groups) delete g.pairSlide;
    const across = (g) => g.notes.length === 2 && sideOf(g.notes[0].key) !== sideOf(g.notes[1].key),
      sideKey = (g, side) => g.notes.find((n) => sideOf(n.key) === side).key,
      stepOk = (a, b) =>
        // (a jump of two rows does not end it: 34 then 16 at 790, the hands jump back and slide on)
        ['L', 'R'].every((side) => Math.abs(ROW[sideKey(a, side)] - ROW[sideKey(b, side)]) <= 2) &&
        ['L', 'R'].some((side) => sideKey(a, side) !== sideKey(b, side));
    for (let i = 0; i < groups.length;) {
      let j = i;
      if (across(groups[i]))
        while (
          j + 1 < groups.length &&
          across(groups[j + 1]) &&
          groups[j + 1].t - groups[j].t < 0.155 + EPS &&
          stepOk(groups[j], groups[j + 1])
        )
          j++;
      // 6.17.15: three are enough when each step moves both hands one key on round the ring, under FAST apart
      // (18727 combo 1799–1803: 14 25 36 in 75 ms, after three 14 guards hard-held — both hands slide on).
      const tight =
        j - i === 2 &&
        groups
          .slice(i, j)
          .every(
            (g, k) =>
              groups[i + k + 1].t - g.t < FAST + EPS &&
              ['L', 'R'].every((side) => RING_NEXT(sideKey(g, side), sideKey(groups[i + k + 1], side))),
          );
      if (j - i >= 3 || tight) for (let k = i; k <= j; k++) groups[k].pairSlide = true;
      i = j + 1;
    }
  }
  /* 规律 */
  function markRhythm(groups) {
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
  const PATTERNS = [
    markArcs,
    markScatter,
    markTriplet,
    markOrient,
    markLock,
    markRunEnd,
    markJackPairs,
    markPairSlide,
    markRhythm,
  ];
  /** All marks, in order. */
  function mark(groups) {
    for (const f of PATTERNS) f(groups);
  }
  root.DCHandsPatterns = Object.freeze({
    mark,
    markArcs,
    markScatter,
    markTriplet,
    markOrient,
    markLock,
    markRunEnd,
    markJackPairs,
    markPairSlide,
    markRhythm,
  });
})(typeof self === 'undefined' ? globalThis : self);
