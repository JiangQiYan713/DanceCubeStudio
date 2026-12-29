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
  // 6.17.14: the numbers live in hands-config.js, the pattern marks in hands-patterns.js.
  const C = root.DCHandsConfig,
    { VERSION, POS, dist, sideOf, SWEEP, FAST, CHORD_FAST, BLUR, tooFast, RING, RING_NEXT, LIMBS } = C,
    { SLIDE_GAP, ROW, ringDir, NAMES, ARM_PAIRS, REACH, HOME, EPS, MOMENT, GUARD, GUARD_LOOK, GUARD_TEXT } =
      C,
    { armChord, pairsOf, uniq } = C,
    markSlides = root.DCHandsPatterns.mark;
  // The weights of the run in progress (search sets them from options.weights).
  let W = C.W;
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
        shortHold: guard && te - t >= GUARD_LOOK,
        realEnd: te,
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
    // 6.17.15: a double one key further round on each side a moment later is the next step of a parallel slide,
    // not part of a four-key chord (18727 combo 1799–1803: 14, 25 36 ms later, then 36 — both hands slide).
    // (Chords staggered by a 1/32 beat, as in 6079, are closer than 25 ms or all on one side.)
    const slideOn = (g, n) =>
      n.t - g.t > 0.025 &&
      g.notes.length === 2 &&
      sideOf(g.notes[0].key) !== sideOf(g.notes[1].key) &&
      g.notes.some((m) => sideOf(m.key) === sideOf(n.key) && RING_NEXT(m.key, n.key));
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
            !n.blur &&
            !slideOn(g, n)))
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
  const DENSE_PAIR = 0.2;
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
              tapped =
                group.notes.length === 1 &&
                state.limbs[y].ends[k] - state.limbs[y].used < 0.1 + EPS &&
                // (6.18.23: but not a tap then a hold with a knee down in a 全身打法 chart — Burn combo 231: the
                // right hand taps 6 and takes the 6 hold, 不需要拆手)
                !(group.fullBody && state.limbs.K.busy > t + EPS && group.byKey[k].hold);
            // (Nor right after 交互, where the hands pass over each other's keys by turns — 18727 combo 2245:
            // left 2, right 3, then 3+6 is left 3 / right 6.)
            const turns =
              group.index > 0 &&
              group.list[group.index - 1].scatter &&
              state.limbs[y].used >= group.list[group.index - 1].t - EPS;
            if (gone > -EPS && gone < 0.6 && !tapped && !turns) c += W.swap;
          }
      // 平行双押滑: each hand on its own side, no elbows.
      if (group.pairSlide) {
        if (p.limb !== 'L' && p.limb !== 'R') c += W.pairSlide;
        else if (p.keys.some((k) => sideOf(k) !== p.limb)) c += W.pairSlide;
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
      if (arcNote && !arcNote.arcWeak && !onArc && !(arcNote.arcSecond && p.limb === arcNote.arcHand)) {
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
        // (6.18.5: a slide that guides nothing is not followed blindly — the usual costs still count)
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
          c += W.lock + W.lockInertia * Math.min(4, group.lockDepth || 0);
          why.push('锁手同手');
        } else if (holder) why.push('锁手换手');
      }
      // 同键成对: the second of a pair by the hand that took the first.
      if ((p.limb === 'L' || p.limb === 'R') && group.jackPair === 'b') {
        if (Math.abs(limb.used - group.list[group.index - 1].t) > EPS) {
          c += W.jackSplit;
          why.push('同键两手拆打');
        } else why.push('同键成对硬抗');
      }
      // 连打串收尾: the run's last tap by the hand that tapped it.
      if ((p.limb === 'L' || p.limb === 'R') && group.runEnd !== undefined) {
        if (Math.abs(limb.used - group.list[group.runEnd].t) > EPS) {
          c += W.runEnd;
          why.push('连打串换手');
        } else why.push('连打串同手收尾');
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
      // 三连音: the two taps by one hand, the 保护套 by the other.
      if ((p.limb === 'L' || p.limb === 'R') && (group.triplet === 'b' || group.triplet === 'c')) {
        const same = Math.abs(limb.used - before.t) < EPS;
        if ((group.triplet === 'b') !== same) {
          c += W.triplet;
          why.push(group.triplet === 'b' ? '三连音两点换手' : '三连音保护套同手');
        } else why.push(group.triplet === 'b' ? '三连音同手两点' : '保护套交给另一只手');
      }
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
        group.triplet !== 'b' &&
        // (not a hold of 锁手: with the right on 5 the left takes 3, then the 6 hold — 18727 combo 1921)
        group.lockPrev === undefined &&
        before?.scatter &&
        // (the same run: 18727 combo 2102, the next sweep of 保护套 0.225 s later starts afresh)
        t - before.t < 0.155 + EPS &&
        Math.abs(limb.used - before.t) < EPS &&
        // (6.18.23: nor a tap then a hold on the same key with a knee down in a 全身打法 chart — the hand that
        // tapped takes the hold, 点条不拆手: Burn combo 231, right hand 6 then the 6 hold)
        !(group.fullBody && hold && from === key && state.limbs.K.busy > t + EPS) &&
        // (6.18.5: nor before the hands have started taking turns — the run's second note, straight out of a
        // double, one step along the hand's own side with 0.14 s or more to get there: 18727 combo 905, after
        // 1 + 6 the right hand takes 5 then the 4 hold. Once 交互 is going it is kept: combo 2226.)
        !(
          group.index > 1 &&
          !group.list[group.index - 2].scatter &&
          group.list[group.index - 2].notes.length > 1 &&
          t - before.t > 0.14 - EPS &&
          from &&
          ringDir(from, key) &&
          sideOf(from) === p.limb &&
          sideOf(key) === p.limb
        )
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
        // 6.18.23 膝盖压条: the hand on its own side takes a hold, the other one comes over for the taps (Burn
        // combo 347: left knee on 3, right hand on the 6 hold, the left hand taps 5 4 1; mirrored, the left hand
        // holds 3 and the right one taps 2 1 4) — a hand held over on the far side is stuck there
        if (group.fullBody && hold && sideOf(key) !== p.limb && (at.K || state.limbs.K.busy > t + EPS)) {
          c += W.kneeCrossHold;
          why.push('膝盖压条时本侧手按条');
        }
        const speed = d / gap,
          // (off the end of a parallel slide of 保护套 the keys' spring sends the hand on: 5867 Burn, beat
          // 460.5 — 45 right after the 14 25 36 sweep)
          // (6.17.14: or a 平行双押滑, the hand sliding one row along its own side — 18727 combo 2318)
          glide =
            group.pairSlide &&
            from &&
            sideOf(key) === p.limb &&
            sideOf(from) === p.limb &&
            // (6.17.15: or jumping back two rows along its side to go round again — 34 then 16 at 790)
            Math.abs(ROW[key] - ROW[from]) <= 2 &&
            t - limb.used < 0.2,
          bounce = (limb.sweep && t - limb.used < 0.2) || glide;
        if (glide) why.push('平行双押滑');
        else if (bounce) why.push('借回弹');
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
        if (tooFast(limb, t, group) && !bounce && !group.hardChords) {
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
        // 6.17.15: not for a tap while that arm's hand is free — the hand takes it by turning the forearm round
        // the resting elbow (苹果铃声 combo 1591: right elbow on the 5 hold, right hand on the 6 guard, then the
        // 4 hold; combo 1740 the same on the left).
        const hand = state.limbs[p.limb[0]];
        if (!hold && !(hand.busy > t + EPS) && !at[p.limb[0]]) c += W.forearmTap;
        // (6.17.13: not a tap of 交互, which the hands take by turns — 5867 Burn combo 476, with the left elbow
        // down on 2 the left hand takes 3)
        if (group.scatter && !hold) c += W.scatter;
      } else if (p.limb === 'LE' || p.limb === 'RE') {
        c += hold ? W.forearmHold : W.forearm;
        // (6.18.19: lying flat across the top edge, 1 + 4, in a 多押 chart's run of arm pairs, the forearm does
        // not point down — Burn combo 1117 and 1202)
        const flatTop =
          (group.armPair || group.lockArm) && p.keys.length === 2 && p.keys.includes(1) && p.keys.includes(4);
        if (p.keys.some((k) => k === 1 || k === 4) && !flatTop) c += W.forearmHigh;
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
        // (6.17.15: three or four fast doubles are the hands' alone)
        if (group.hardChords) {
          // (6.18.4: in a chart for two hands, not at all)
          c += W.blurElbow + (group.handsChart ? W.handsChart : 0);
          why.push('高速双押硬抗');
        }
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
        // (6.18.19: not in a 多押 chart's run of arm pairs — there the forearm across both is how it is played,
        // even across the top: Burn combo 1117, right elbow on 14; combo 1202, left elbow on 14)
        const pairRun = (group.armPair || group.lockArm) && p.keys.length === 2;
        if (p.keys.length === 2 && !pairRun && !at[p.limb[0]] && state.limbs[p.limb[0]].busy <= t + EPS)
          c += 1;
        // 6.18.22: across both sides on a hold and a tap (3 hold + 6): the forearm stays down over the other
        // side for nothing — the hands take it (Burn combo 1253 / 1330: left hand on the 3 hold, right hand 6)
        if (
          p.keys.length === 2 &&
          sideOf(p.keys[0]) !== sideOf(p.keys[1]) &&
          Math.abs(group.byKey[p.keys[0]].te - group.byKey[p.keys[1]].te) > 0.1 + EPS
        )
          c += W.crossUneven;
        // (lying across both sides — 3 + 6, 1 + 4 — its elbow end is over there too: half of it, 6.17.12)
        if (p.keys.length === 2 && !pairRun && sideOf(p.keys[0]) !== sideOf(p.keys[1]))
          c += W.elbowReach * 0.5;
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
        // 6.18.23 肘交互之后: an elbow tapping alone just after its arm pressed hand + elbow together (under
        // 0.2 s) — the elbow lifts, the hand is the nimble one (Burn combo 1253 / 1331: after 4 + 5, 1 + 2 by
        // hands and elbows, the right hand 6 5 6 5)
        if (
          group.fullBody &&
          p.keys.length === 1 &&
          // (not one pressing its key again: combo 1023, 4 + 5 then 1 2 + 5, the right elbow stays on 5)
          from !== key &&
          !at[p.limb[0]] &&
          group.index > 0 &&
          t - group.list[group.index - 1].t < DENSE_PAIR + EPS &&
          Math.abs(limb.used - state.limbs[p.limb[0]].used) < EPS &&
          t - limb.used < 0.35 + EPS &&
          !(state.limbs[p.limb[0]].busy > t + EPS)
        ) {
          c += W.elbowLift;
          why.push('肘交互后用手');
        }
        // 6.18.23 膝盖压条时能不肘就不肘: with a knee down the body leans on one leg, and the hands are the
        // nimble ones (Burn combo 222: left knee on 3, right hand 6 6, left hand 1 1, right hand 5 5, left hand 2 2)
        // (only an elbow alone whose own hand is free: one holding a key, or pressing with it, needs the elbow —
        // combo 570: the left hand holds 3, the left elbow taps 2; combo 568: 1 + 4 by the right forearm)
        // (but with the other arm idle it comes over: combo 359, right hand on the 6 hold, the left hand 5 4 1)
        const own = p.limb[0],
          far = own === 'L' ? 'R' : 'L',
          otherArmFree =
            !at[far] &&
            !at[far + 'E'] &&
            [far, far + 'E'].every(
              (l) => !(state.limbs[l].busy > t + EPS) && t - state.limbs[l].used > 0.4 - EPS,
            );
        if (
          group.fullBody &&
          p.keys.length === 1 &&
          !at[own] &&
          (!(state.limbs[own].busy > t + EPS) || otherArmFree) &&
          (at.K || state.limbs.K.busy > t + EPS)
        ) {
          c += W.kneeElbow;
          why.push('膝盖压条时少用肘');
        }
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
    const crossedNow = lk !== null && rk !== null && POS[lk][0] > POS[rk][0] + EPS,
      // (反手 proper: the left hand over on the right side and the right hand on the left — not one hand above
      // the other on one side)
      reversed = crossedNow && POS[lk][0] > POS[rk][0] + 0.75;
    if (crossedNow && !sliding && !oriented) {
      // 6.18.0 反手: the more the hands play crossed the more awkward it gets — a press or two are nothing,
      // then up to twice the price (holding still, crossed, does not count)
      const long = Math.min(1, Math.max(0, (state.crossN || 0) - 2) / 6);
      cost += W.crossed * (1 + long);
      for (const n of notes) if (n.p.limb === 'L' || n.p.limb === 'R') n.why.push('双手交叉');
    } else if (!reversed && state.crossFrom !== undefined && lk !== null && rk !== null) {
      // … but a player who crossed by accident plays on crossed and goes back where the notes thin out:
      // swapping back in the middle of a dense run is where the misses come.
      // (Sliding back one key each — 6 → 3 and 1 → 4 after crossed 1 / 6 holds, 18727 combo 1708 — is the
      // smooth way back, not a swap.)
      const gap = group.index > 0 ? t - group.list[group.index - 1].t : 1,
        step = (l, k) => {
          const from = state.limbs[l].keys[0];
          return from === k || RING_NEXT(from, k);
        };
      if (gap < 0.3 && !(step('L', lk) && step('R', rk))) {
        cost += W.uncross * (1 - gap / 0.3);
        for (const n of notes) if (n.p.limb === 'L' || n.p.limb === 'R') n.why.push('密集处回位');
      }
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
      // (6.18.23: twice that in a 全身打法 chart — Burn combo 1245: 45 12 45 12, not the left hand over on 4)
      if (!['LLE', 'RRE'].includes(limbs)) cost += W.oneArm * (group.fullBody ? 2 : 1);
    }
    // 6.18.23: a double on one side with the other side's hand in it — the hands cross for nothing (Burn
    // combo 459: 56 by the right arm, not the left hand; combo 1286 / 1359: 56 / 45 by the right arm, 23 / 12
    // by the left)
    if (group.sideArm) {
      const keys = group.notes.map((n) => n.key);
      {
        const away = sideOf(keys[0]) === 'L' ? 'R' : 'L';
        if (picks.some((p) => p.limb === away)) {
          cost += W.crossDouble;
          for (const n of notes) n.why.push('同侧双押不交叉双手');
        }
      }
    }
    // 6.18.22: one arm's hand and elbow across both sides on a hold and a tap (right hand on the 3 hold, right
    // elbow on 6): as the forearm lying across them, the hands take it (Burn combo 1330)
    for (const side of ['L', 'R']) {
      const h = picks.find((p) => p.limb === side && p.keys.length === 1),
        e = picks.find((p) => p.limb === side + 'E' && p.keys.length === 1);
      if (
        h &&
        e &&
        sideOf(h.keys[0]) !== sideOf(e.keys[0]) &&
        Math.abs(group.byKey[h.keys[0]].te - group.byKey[e.keys[0]].te) > 0.1 + EPS
      )
        cost += W.crossUneven;
    }
    // 6.18.23 四押保护套接肘交互: the second double by the two elbows (see g.fourArms)
    if (group.fourArms && !(picks.length === 2 && picks.every((p) => p.limb === 'LE' || p.limb === 'RE'))) {
      cost += W.guardArm;
      for (const n of notes) n.why.push('四押保护套用双手双肘');
    }
    // 6.18.22 一肘压保护套: the locked pair by its arm only, and nothing else by that arm (see g.lockArm)
    const armOf = (l) => (l === 'L' || l === 'LE' ? 'L' : l === 'R' || l === 'RE' ? 'R' : null);
    if (group.lockArm && picks.length && !picks.every((p) => armOf(p.limb) === group.lockArm)) {
      cost += W.guardArm;
      for (const n of notes) n.why.push('保护套由一侧手臂压住');
    }
    if (group.focusAway && picks.some((p) => armOf(p.limb) === group.focusAway)) {
      cost += W.guardFocus;
      for (const n of notes) n.why.push('压保护套的手臂不接单点');
    }
    // 6.18.19 全身打法: an arm pair split between the two hands costs (see g.armPair)
    if (
      group.armPair &&
      picks.length === 2 &&
      picks.every((p) => (p.limb === 'L' || p.limb === 'R') && p.keys.length === 1)
    ) {
      cost += W.armPair;
      for (const n of notes) n.why.push('多押谱双手分接同侧双押');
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
    // (6.18.0: since when the hands have been crossed, the left one right of the right one)
    const crossed = POS[limbs.L.keys[0]]?.[0] > POS[limbs.R.keys[0]]?.[0] + 0.75,
      crossFrom = crossed ? (state.crossFrom ?? group.t) : undefined,
      crossN = crossed ? (state.crossN || 0) + 1 : 0;
    return { cost: state.cost + cost, limbs, back: state, pick: picks, crossFrom, crossN };
  }
  const signature = (s) =>
    LIMBS.map((l) => {
      const x = s.limbs[l];
      return x.keys.join('') + (x.busy > -Infinity ? Math.round(x.busy * 50) : '-');
    }).join('|') + (s.crossFrom !== undefined ? 'x' + Math.min(6, s.crossN) : '');

  /**
   * chart: { bpm, notes: [{ lane 0–5, beat, end }], timings?, offset?, audioBeat?, mode? }
   * options: { beatToTime?(chart, beat), lag? (ms, default 40), beam? (default 24) }
   */
  function search(chart, options = {}) {
    W = C.weights(options.weights);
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
    // 6.17.15: fast doubles are split (elbows on one key of each, hands sharing the rest) only when there are
    // five or more of them; three or four are hard-held by the hands — the same two keys again and again
    // always (18727 combo 1793–1797: three 14 guards), changing ones unless nothing follows inside half a beat,
    // which leaves time to get the arms back (5867 Burn, beat 454.5: 12 45 12, then 45 half a beat later —
    // the elbows 2 and 5, the hands 1 and 4).
    const beatOf = (g) => g.notes[0].beat;
    const splitOk = (run, chords) => {
      if (handsOnly) return false;
      if (chords >= 5) return true;
      const pairs = new Set(
        run
          .filter((g) => g.notes.length >= 2)
          .map((g) =>
            g.notes
              .map((n) => n.key)
              .sort()
              .join(''),
          ),
      );
      if (pairs.size <= 1) return false;
      const next = groups[groups.indexOf(run.at(-1)) + 1];
      return !next || beatOf(next) === undefined || beatOf(next) - beatOf(run.at(-1)) >= 0.5 - 1e-6;
    };
    // 6.18.4: a chart for two hands (no moment with three or more keys down — not a 多押 chart) splits fast
    // doubles (elbows) only of 14 and 36, the pairs across the top and the bottom; if it has fast doubles of
    // any other pair it is written for the hands, and all its fast doubles are hard-held (18172 level 20:
    // 16 56 34 23 every 0.12 s, two hands, no elbow). 多押 charts keep the split (5867 Burn's 45 / 14 tail).
    const SPLIT_PAIRS = new Set(['14', '36']),
      pairKey = (g) => [...new Set(g.notes.map((n) => n.key))].sort().join(''),
      handsOnly = (() => {
        // (options.multi: whether the whole chart is a 多押 one, for a passage cut out of it)
        if (options.multi ?? groups.some((g) => g.peak > 2)) return false;
        for (let i = 0; i < groups.length;) {
          let j = i;
          while (j + 1 < groups.length && groups[j + 1].t - groups[j].t < FAST) j++;
          const run = groups.slice(i, j + 1),
            doubles = run.filter((g) => new Set(g.notes.map((n) => n.key)).size >= 2);
          if (run.length >= 3 && doubles.length >= 3 && doubles.length * 2 >= run.length)
            if (doubles.some((g) => !SPLIT_PAIRS.has(pairKey(g)))) return true;
          i = j + 1;
        }
        return false;
      })();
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
        const many = run.length >= 3 && chords >= 3 && chords * 2 >= run.length;
        g.fastChords = many && splitOk(run, chords);
        // (the hard-held ones: the hands repeat them, no split)
        g.hardChords = many && !g.fastChords && g.notes.length >= 2;
        g.handsChart = handsOnly;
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
      if (j - i >= 3 && splitOk(groups.slice(i, j + 1), j - i + 1))
        for (let k = i; k <= j; k++) groups[k].fastChords = true;
      i = j + 1;
    }
    // 6.18.19 全身打法: in a chart where three keys and more are down at a fifth of all moments or more (5867
    // Burn 23 级, 14384 Minecraft 0 级, 6079 苹果铃声 0 级), players think in arms and elbows, not in two hands:
    // a double on one arm's pair (1+2, 2+3, 4+5, 5+6, or 1+4 / 3+6) among other notes is that arm's — its hand
    // and elbow, or the forearm across both — so the other hand stays free for the single notes and nothing
    // has to travel far (Burn combo 1025–1109: elbows on the guards; combo 1134: left elbow 12, right elbow 45,
    // left hand 6, right elbow 45, left elbow 12; combo 1199: right elbow 56, left hand 3, right elbow 56,
    // left elbow 14). A chart for two hands keeps its two-hand doubles.
    const SIDE_OF_PAIR = (g) => {
        const k = g.notes.map((n) => n.key);
        return k[0] !== k[1] && sideOf(k[0]) === sideOf(k[1]);
      },
      DENSE = 0.2,
      fullBody =
        options.fullBody ??
        (groups.length > 0 && groups.filter((g) => g.peak > 2).length >= 0.2 * groups.length);
    groups.forEach((g, i) => {
      g.fullBody = fullBody;
      // 6.18.23 同侧双押用这一侧手臂: in a 全身打法 chart, a double on one side that is two 保护套 (Burn combo
      // 1286 / 1288 / 1359 / 1361: 56, 23, 45, 12), or that comes as the other side's two-key hold lets go
      // (combo 459: the left forearm leaves 12 as 56 comes) goes to that side's arm, not a hand from over there
      // (a plain tap double keeps its hands: combo 302, 1 + 2 by the right and left hand)
      {
        const ks = g.notes.map((n) => n.key);
        g.sideArm =
          fullBody &&
          g.notes.length === 2 &&
          ks[0] !== ks[1] &&
          sideOf(ks[0]) === sideOf(ks[1]) &&
          (g.notes.every((n) => n.guard) ||
            // (a lone tap double: one repeated at once keeps its hands — combo 428 / 430, 2 + 3 twice)
            (!(groups[i + 1] && groups[i + 1].t - g.t < 0.35 + EPS) &&
              groups.slice(Math.max(0, i - 4), i).some((h) => {
                const far = h.notes.filter(
                  (n) => sideOf(n.key) !== sideOf(ks[0]) && Math.abs(n.te - g.t) < 0.05 + EPS,
                );
                return far.length >= 2;
              })));
      }
      const keys = [...new Set(g.notes.map((n) => n.key))],
        // (dense: notes less than 0.2 s before and after — Burn's runs at 200 BPM come every 0.15 s; slower
        // passages leave the hands time to travel, and the confirmed 苹果铃声 / Minecraft charts keep their hands)
        near = (h) => h && Math.abs(h.t - g.t) < DENSE + EPS;
      g.armPair =
        fullBody &&
        !g.fastChords &&
        keys.length === 2 &&
        g.notes.length === 2 &&
        Math.abs(g.notes[0].te - g.notes[1].te) < 0.1 + EPS &&
        (armChord(keys, 'LE') || armChord(keys, 'RE')) &&
        // (6.18.22: side pairs only — a 14 between 25 and a 交互 is two hands, Burn combo 1044 / 1070; 14 and 36
        // go to an elbow inside a run with one arm on a guard pair, see g.lockArm)
        sideOf(keys[0]) === sideOf(keys[1]) &&
        near(groups[i - 1]) &&
        near(groups[i + 1]);
    });
    // 6.18.22 一肘压保护套: in a 全身打法 chart, a guard pair on one side (1+2, 2+3 left; 4+5, 5+6 right) repeated
    // three times or more, each time under 0.35 s after the last with one other press between, is that arm's
    // throughout — hand and elbow, the elbow not turning — while the other side takes everything between and
    // the single right after: single notes the other hand, a pair of the other arm that arm (Burn combo 1024:
    // left arm on 12, right hand 4 / 3; 1050: right arm on 45, left hand 1 / 6; 1134: right arm on 45, left
    // arm 12, left hand 6; 1193: right arm on 56, left arm 14, left hand 3). The other arm then plays for
    // precision; passages of whole-body coordination (Burn combo 1253) have no such repeated pair.
    if (fullBody) {
      const SIDE = { 12: 'L', 23: 'L', 45: 'R', 56: 'R' },
        pairOfGroup = (g) =>
          g.notes.length === 2 && new Set(g.notes.map((n) => n.key)).size === 2 ? pairKey(g) : null;
      for (let i = 0; i < groups.length; i++) {
        const P = pairOfGroup(groups[i]);
        if (!SIDE[P] || groups[i].lockArm) continue;
        const at = [i];
        for (let j = i + 1; j < groups.length; j++) {
          const last = at.at(-1);
          if (j - last > 2 || groups[j].t - groups[last].t > 0.35 + EPS) break;
          if (pairOfGroup(groups[j]) === P) at.push(j);
        }
        if (at.length < 3) continue;
        const arm = SIDE[P],
          other = arm === 'L' ? 'R' : 'L',
          last = at.at(-1),
          end =
            last + 1 < groups.length && groups[last + 1].t - groups[last].t < DENSE + EPS ? last + 1 : last;
        // (and the press just before, as just after: Burn combo 1220, the 36 before the left arm's 23 run is
        // the right arm's; combo 1075, the right hand's 6 ends the 交互 before it)
        // (a double only: a single just before is the run's own hand coming in — Burn combo 1131, right hand 4 4
        // then right arm 45)
        const start =
          at[0] > 0 &&
          groups[at[0]].t - groups[at[0] - 1].t < DENSE + EPS &&
          groups[at[0] - 1].notes.length > 1 &&
          // (6.18.23: nor the last of a run of one double — combo 1100, 36 by the two hands three times)
          !(at[0] > 1 && pairKey(groups[at[0] - 2]) === pairKey(groups[at[0] - 1]))
            ? at[0] - 1
            : at[0];
        for (let k = start; k <= end; k++) {
          const g = groups[k],
            keys = [...new Set(g.notes.map((n) => n.key))];
          if (at.includes(k)) g.lockArm = arm;
          else if (g.lockArm)
            continue; // (already another run's)
          else if (keys.length === 1) g.focusAway = arm;
          else if (armChord(keys, other + 'E')) g.lockArm = other;
        }
        i = last;
      }
    }
    // 6.18.23 四押保护套接肘交互: two guard doubles under 0.05 s apart making 1245 or 2356 (14 then 25: drawn
    // as a slide), with a same-side pair under 0.35 s after, are no slide but the two arms — hands on the first,
    // elbows on the second: the elbow 交互 follows at once, and hands that slid down would have no time to lift
    // for it (Burn combo 1319: 14 25, then 45 12 45 12 by hands and elbows)
    if (fullBody)
      groups.forEach((g, i) => {
        const a = groups[i - 1],
          next = groups[i + 1],
          guards2 = (h) => h && h.notes.length === 2 && h.notes.every((n) => n.guard),
          ks =
            guards2(a) && guards2(g)
              ? [...a.notes, ...g.notes]
                  .map((n) => n.key)
                  .sort()
                  .join('')
              : '';
        if (
          (ks === '1245' || ks === '2356') &&
          g.t - a.t < 0.05 + EPS &&
          next &&
          next.t - g.t < 0.35 + EPS &&
          next.notes.length === 2 &&
          SIDE_OF_PAIR(next)
        )
          g.fourArms = true;
      });
    markSlides(groups); // again, now that the fast runs of doubles are known
    // (6.18.23: 40 in a 全身打法 chart, where hands, elbows and a knee give many more ways through — at 24 Burn
    // combo 1446 lost its last way without a conflict)
    const beam = Math.max(4, Math.min(256, options.beam || (fullBody ? 40 : 24)));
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
            ((g.seesaw || g.shape || g.armPair || g.lockArm === 'L') && armChord(keys, 'LE')) ||
            // (6.18.23: see g.sideArm)
            (g.sideArm && armChord(keys, 'LE')) ||
            g.fourArms ||
            (g.fastChords && keys.length >= 2),
          RE:
            need > 2 ||
            (g.peak > 2 && keys.some((k) => g.byKey[k].hold)) ||
            ((g.seesaw || g.shape || g.armPair || g.lockArm === 'R') && armChord(keys, 'RE')) ||
            // (6.18.23: see g.sideArm)
            (g.sideArm && armChord(keys, 'RE')) ||
            g.fourArms ||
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
            // (6.18.22: a run with one arm on a guard pair is ours as a whole — V26 does not know the lock)
            locked: !!(g.lockArm || g.focusAway),
            anchor: g.anchor !== undefined,
            arc: !!n.arc,
            scatter: !!g.scatter,
            rhythm: !!g.rhythm,
            led:
              g.orient !== undefined ||
              g.lockPrev !== undefined ||
              g.runEnd !== undefined ||
              !!g.jackPair ||
              !!g.pairSlide,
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
              [NAMES[p.limb], ...why, ...(n.guard && !n.shortHold ? [GUARD_TEXT] : [])].join(' · ') +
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
            n.locked ||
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
  root.DCHands = {
    VERSION,
    analyze,
    search,
    fromTXT,
    NAMES,
    LIMBS,
    config: C,
    patterns: root.DCHandsPatterns,
  };
})(typeof self === 'undefined' ? globalThis : self);
