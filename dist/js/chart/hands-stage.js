/*
 * 玩法分析 · 3D 演出 (6.17.0, reworked in 6.17.2). Written for DanceCube Studio, not taken from any other
 * client: a two-colour robot arm pair plays a 手序分析 report in front of a floating, tilted panel.
 *
 *   - The panel is our own 2D preview (current skin, notes, hit effects, combo and the 键位状态提示区),
 *     painted each frame into a texture by `panel.paint` (handsPanel in app/labs.js) and laid on a plane
 *     leaning back 25°, like a hologram. Lanes are 0–5 as everywhere else in the project.
 *   - Contact points are the geometric centres of the 键位状态提示区: an outer-key player, as the
 *     machine is built. A lane lights in that area while a limb holds it.
 *   - Bones keep their length. Shoulder → elbow → hand by two-bone IK; a hand that cannot reach moves its
 *     shoulder a little (≤ 5 cm), then the chest leans, then the hips shift. A forearm lying on the panel
 *     must keep its elbow one upper arm away from the shoulder, so the player leans in for elbow presses.
 *     The head never stretches out: to reach lane 0 or 3 the whole body bends forward from the hips. The
 *     body (肚子) has no clear contact surface on a real machine, so a glow shows it.
 *   - Elbow pads, head and body are drawn only when the chart uses them.
 * Time is chart time in seconds (DCCore.beatToTime), which is the song's own time: the decoded song is
 * started at that point, as in the editor.
 */
(function (root) {
  'use strict';
  /* Fallback lane directions (no preview texture, e.g. in tests): lane 0 upper left … lane 5 lower right. */
  const HEX = [
    [-0.5, 0.866],
    [-1, 0],
    [-0.5, -0.866],
    [0.5, 0.866],
    [1, 0],
    [0.5, -0.866],
  ];
  const TILT = (25 * Math.PI) / 180,
    LANE_R = 0.34, // metres from the panel centre to a contact point
    CENTER = [0, 1.12, 0],
    AXIS_U = [1, 0, 0],
    AXIS_V = [0, Math.cos(TILT), Math.sin(TILT)],
    NORMAL = [0, Math.sin(TILT), -Math.cos(TILT)]; // towards the player (perpendicular to AXIS_U and AXIS_V)
  /* Two schemes (设置 → 3D 演出 → 机械臂配色): bright, mid, dark per arm. 6.17.12: the default is blue / gold —
   * clear of the default cursor's cyan, orange, green and magenta and of the body's violet (it was cyan /
   * orange, which looked like single and double taps). */
  const SCHEMES = {
    'blue-gold': {
      L: ['#6d8cff', '#3150c8', '#14245e'],
      R: ['#ffd84a', '#c79a12', '#5c4504'],
      names: ['蓝色', '金色'],
    },
    'blue-red': {
      L: ['#6f9bff', '#2f5bd0', '#112a66'],
      R: ['#ff6b7c', '#c8303f', '#5e0d17'],
      names: ['蓝色', '红色'],
    },
  };
  const BODY = ['#c9a2ff', '#7d55c7'];
  /* The player, in metres: x right, y up, z into the machine. */
  /* Hand and elbow lanes of one arm (hands.js ARM_PAIRS, as lanes): hand → elbow. */
  const RING_LANES = [0, 3, 4, 5, 2, 1]; // keys 1 4 5 6 3 2 round the hexagon
  const ARM_PAIRS = {
    L: [
      [3, 0],
      [0, 1],
      [1, 2],
      [5, 2],
      [2, 1],
    ],
    R: [
      [0, 3],
      [3, 4],
      [4, 5],
      [2, 5],
      [5, 4],
    ],
  };
  const HIP = [0, 0.6, -0.5],
    HIP_W = 0.1, // hip joint, either side of the centre
    THIGH = 0.33,
    SHIN = 0.36,
    SPINE = 0.55, // hip → base of the neck
    NECK = 0.12,
    HEAD_R = 0.1,
    SHOULDER_W = 0.21,
    UPPER = 0.32,
    FORE = 0.38, // elbow → finger tip
    REACH = (UPPER + FORE) * 0.985,
    SHRUG = 0.07,
    HIP_MAX = 0.4,
    LEAN_HIP = 0.04, // 6.17.12: hips the other way when one forearm presses low on its side
    LEAN_CHEST = 0.12, // and the chest towards it
    SQUAT = 0.09, // hips lower with both forearms down
    SLIDE_MAX = 0.25, // 滑键: a hand slides to the next key round the ring if it is due within this
    HOLD_MIN = 0.07,
    TRAVEL = 0.22,
    EASE = 0.25, // seconds to put a forearm, the head or the body down
    SLIDE = 0.08; // seconds for a forearm that stays down to move to its next lanes
  const SPINE_REST = norm([0, 1, 0.08]);

  function add(a, b) {
    return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  }
  function sub(a, b) {
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  }
  function mul(a, k) {
    return [a[0] * k, a[1] * k, a[2] * k];
  }
  function dot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  }
  function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }
  function len(a) {
    return Math.hypot(a[0], a[1], a[2]);
  }
  function norm(a) {
    const l = len(a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  }
  /** '#rrggbb' with an alpha. */
  function alpha(hex, a) {
    const v = parseInt(hex.slice(1), 16);
    return `rgba(${v >> 16},${(v >> 8) & 255},${v & 255},${a})`;
  }
  function lerp(a, b, k) {
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  }
  // Minimum jerk (Flash & Hogan): the path a human hand takes between two points; speed and acceleration
  // are both zero at the ends, so a limb starts and stops without a kick.
  const ease = (k) => k * k * k * (10 - k * (15 - 6 * k)),
    clampLen = (v, max) => (len(v) > max ? mul(norm(v), max) : v);
  /* A point of the panel plane: (u, v) metres from its centre, lifted towards the player. */
  function plane(u, v, lift = 0) {
    return add(add(add(CENTER, mul(AXIS_U, u)), mul(AXIS_V, v)), mul(NORMAL, lift));
  }

  /* Events per limb from a report: { t, end (≥ t + HOLD_MIN), lanes }. Notes of one limb at one time merge. */
  function tracks(report) {
    const out = { L: [], R: [], LE: [], RE: [], B: [], H: [], K: [] };
    for (const n of report.notes) {
      const list = out[n.limb];
      if (!list) continue;
      const lane = n.lane ?? n.key - 1,
        last = list.at(-1);
      // Each lane keeps its own end (`ends`): a forearm on a tap and a hold lies over both only until the
      // tap is done, then on the hold alone (6079, beat 96: elbow on 2 + 3, then the hand plays 2).
      const until = Math.max(n.end ?? n.t, n.t + HOLD_MIN);
      if (last && Math.abs(last.t - n.t) < 1e-6) {
        if (!last.lanes.includes(lane)) last.lanes.push(lane);
        last.ends[lane] = Math.max(last.ends[lane] ?? 0, until);
        last.end = Math.max(last.end, until);
      } else if (last && n.limb.length > 1 && last.end > n.t + 1e-6) {
        // A forearm (or head, body, knee) still down presses one more lane (肘部加压相邻键): from now on it
        // covers both, as long as each is held.
        const ends = {};
        for (const l of last.lanes) if (last.ends[l] > n.t + 1e-6) ends[l] = last.ends[l];
        ends[lane] = Math.max(ends[lane] ?? 0, until);
        list.push({
          t: n.t,
          end: Math.max(...Object.values(ends)),
          lanes: Object.keys(ends).map(Number),
          ends,
        });
        last.end = n.t;
      } else list.push({ t: n.t, end: until, lanes: [lane], ends: { [lane]: until }, arc: !!n.arc });
    }
    for (const l of Object.values(out)) l.sort((a, b) => a.t - b.t);
    return out;
  }
  /* The event at or before t (binary search). */
  function at(list, t) {
    let lo = 0,
      hi = list.length - 1,
      i = -1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      if (list[m].t <= t) {
        i = m;
        lo = m + 1;
      } else hi = m - 1;
    }
    return i;
  }
  /* A limb that goes down and stays (forearm, head, body): 0 (away) … 1 (on the panel), and its lanes. */
  function downAt(list, t, blocked = null) {
    const i = at(list, t),
      e = list[i],
      n = list[i + 1];
    const same = (a, b) =>
      a && b && a.lanes.length === b.lanes.length && a.lanes.every((l) => b.lanes.includes(l));
    if (e && t <= e.end) {
      // A lane let go while the others stay down: the forearm comes off it over SLIDE (mix), and not at all if
      // the same lane is pressed again right away.
      const keep = (l) =>
          !e.ends || e.ends[l] >= t - 1e-9 || (n && n.lanes.includes(l) && n.t - e.ends[l] < SLIDE),
        held = e.lanes.filter(keep),
        out = { on: 1, lanes: held.length ? held : e.lanes, pressing: true };
      if (held.length && held.length < e.lanes.length) {
        const off = Math.max(...e.lanes.filter((l) => !keep(l)).map((l) => e.ends[l]));
        if (t - off < SLIDE) out.mix = { from: e.lanes, to: held, w: ease((t - off) / SLIDE) };
      }
      // Still down when the next press is on other lanes right away: slide over in the last 80 ms.
      if (n && !same(e, n) && n.t - t < SLIDE && n.t - e.end < SLIDE)
        out.mix = { from: out.lanes, to: n.lanes, w: ease(1 - (n.t - t) / SLIDE) };
      return out;
    }
    // A quick repeat on the same lanes: it stays down in between (no lifting for a few hundredths).
    // (Not if the hand presses in between where that forearm would not let it: then it lifts.)
    if (e && n && same(e, n) && n.t - e.end < 2 * EASE && !blocked?.(e.lanes, e.end, n.t))
      return { on: 1, lanes: e.lanes };
    // Going down for the next press and coming up from the last one can overlap: the larger wins, so the
    // value never jumps from one frame to the next.
    const rise = n && n.t - t < EASE ? ease(1 - (n.t - t) / EASE) : 0,
      fall = e && t - e.end < EASE ? ease(1 - (t - e.end) / EASE) : 0;
    if (!rise && !fall) return { on: 0, lanes: null };
    const out = rise >= fall ? { on: rise, lanes: n.lanes } : { on: fall, lanes: e.lanes };
    // Both at once on different lanes: the place moves from one to the other by their weights (mix.w = 1:
    // all the next press), instead of switching over in one frame.
    if (rise && fall)
      out.mix = { from: e.lanes, to: n.lanes, w: ease((t - e.end) / Math.max(1e-3, n.t - e.end)) };
    return out;
  }

  function create(
    canvas,
    {
      report,
      sound = null,
      colors = 'blue-gold',
      outline = true,
      panel = null,
      onTime = () => {},
      // 6.17.13 正解音: the editor's beat sound (设置 → 节拍音) at every note while the song plays —
      // { prefs: settings.beatSound, record: the uploaded sound or null }; off when prefs.enabled is false.
      answer = null,
      // 6.21.1 节拍音: { prefs, record, times } like answer — the count-in (or every beat); playing from the
      // start then begins before it. answer.times, when given, are the 正解音 moments (heads, maybe tails).
      metronome = null,
      // 6.18.7 主音量 (0–100): the song and the 正解音 go through it
      volume = 100,
      // 6.18.19 预留: seconds before the first note where playing from the start begins (two beats, like
      // the two beats before the editor's writable area), so the robot does not start on the first frame
      lead = 0,
    },
  ) {
    let g = canvas.getContext('2d'); // (6.21.4: another canvas while a video frame is drawn, see renderTo)
    const COLORS = { ...(SCHEMES[colors] || SCHEMES['blue-gold']), body: BODY },
      /* 6.17.12 光标描边: note id → the colour of the limb that plays it (left hand, elbow and knee on 3: the
       * left arm's; right likewise; head and belly white). */
      marks = outline
        ? new Map(
            report.notes
              .filter((n) => n.id != null && n.limb)
              .map((n) => {
                const lane = n.lane ?? n.key - 1,
                  side =
                    n.limb === 'K'
                      ? lane === 2
                        ? 'L'
                        : 'R'
                      : n.limb === 'H' || n.limb === 'B'
                        ? null
                        : n.limb[0];
                return [n.id, side ? (SCHEMES[colors] || SCHEMES['blue-gold'])[side][0] : '#ffffff'];
              }),
          )
        : null,
      tr = tracks(report),
      usesBody = tr.B.length > 0,
      usesHead = tr.H.length > 0,
      usesElbow = { L: tr.LE.length > 0, R: tr.RE.length > 0 },
      usesKnee = tr.K.length > 0,
      last = report.notes.reduce((m, n) => Math.max(m, n.end ?? n.t, n.t), 0),
      first = report.notes.length ? report.notes[0].t : 0,
      // 6.18.21: as on the editor's timeline — from 0:00 when the first note (less the two beats) comes after
      // the music starts, from below 0 (−0:0x) when it comes earlier
      countIn =
        metronome?.prefs?.enabled && metronome.prefs.volume > 0 && metronome.times?.length
          ? metronome.times[0].time - 0.3
          : Infinity,
      begin = Math.min(countIn, lead > 0 ? Math.min(0, first - lead) : Math.max(0, first - 1.5));

    /* The texture and where its pixels sit on the plane. */
    /*
     * The preview is painted at ZOOM_TEX of the texture, around its centre: with the default 键位状态提示区
     * (1.3 × the frame radius) the areas stick out of the preview's own picture, and must not be cut off.
     */
    let texRatio = Math.min(2, root.devicePixelRatio || 1); // (a video is drawn from a finer one)
    const screenTex = texRatio;
    const TEX = 720,
      ZOOM_TEX = 0.62,
      shift = (TEX * (1 - ZOOM_TEX)) / 2,
      inTex = ([x, y]) => [x * ZOOM_TEX + shift, y * ZOOM_TEX + shift],
      tex = panel && root.document ? root.document.createElement('canvas') : null,
      tg = tex?.getContext('2d') || null;
    let map = null; // { cx, cy, k (px per metre), box }
    if (tex && tg) {
      tex.width = tex.height = Math.round(TEX * texRatio);
      try {
        const lanes = panel.lanes(TEX, TEX).map(inTex),
          cx = lanes.reduce((s, p) => s + p[0], 0) / 6,
          cy = lanes.reduce((s, p) => s + p[1], 0) / 6,
          r = lanes.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / 6;
        if (r > 1)
          map = {
            cx,
            cy,
            k: r / LANE_R,
            box: [...inTex(panel.bounds(TEX, TEX).slice(0, 2)), ...inTex(panel.bounds(TEX, TEX).slice(2))],
            lanes,
          };
      } catch {
        map = null;
      }
    }
    const fromTex = (x, y, lift = 0) => plane((x - map.cx) / map.k, -(y - map.cy) / map.k, lift);
    const LANES = map
      ? map.lanes.map(([x, y]) => fromTex(x, y))
      : HEX.map(([u, v]) => plane(u * LANE_R, v * LANE_R));
    const laneAt = (lane, lift = 0) => add(LANES[lane], mul(NORMAL, lift));
    const middle = (lanes) => {
      const p = lanes.reduce((s, l) => add(s, LANES[l]), [0, 0, 0]);
      return mul(p, 1 / lanes.length);
    };
    const toward = (a, b) => {
      // A direction along the panel from a to b.
      const d = sub(b, a);
      return norm(sub(d, mul(NORMAL, dot(d, NORMAL))));
    };
    const homeOf = { L: 1, R: 4 };
    /*
     * Making way (让位): where both hands take turns on one lane within half a second (a jack split between
     * them), each strikes its own side of the status zone — the left hand a little left, the right hand a
     * little right — as players do so the hands do not knock together.
     */
    const YIELD = 0.035;
    for (const [side, other, sign] of [
      ['L', 'R', -1],
      ['R', 'L', 1],
    ])
      for (const e of tr[side])
        e.shift = tr[other].some((o) => Math.abs(o.t - e.t) < 0.5 && o.lanes.some((l) => e.lanes.includes(l)))
          ? sign * YIELD
          : 0;
    /*
     * 6.17.10: a hand striking next to its own elbow (right hand 4 with the right elbow on 5): players let the
     * key "make way" and touch it a little towards the elbow's side, so the forearm meets the elbow's key
     * nearer the middle, not right at the joint — the strike comes from turning the forearm, which is easier
     * on the arm than pushing it forward with the upper arm.
     */
    const PAIR_SHIFT = 0.03;
    for (const side of ['L', 'R'])
      for (const e of tr[side]) {
        const el = tr[side + 'E'].find(
          (x) => x.t <= e.t + 0.15 && Math.max(x.end, x.t) >= e.t - 0.15 && x.lanes.length === 1,
        );
        if (!el || !ARM_PAIRS[side].some(([h, k]) => e.lanes.includes(h) && k === el.lanes[0])) continue;
        const dx = dot(sub(LANES[el.lanes[0]], middle(e.lanes)), AXIS_U);
        if (Math.abs(dx) > 0.01) e.shift = (e.shift || 0) + Math.sign(dx) * PAIR_SHIFT;
        e.paired = true;
      }
    const spot = (e) => add(middle(e.lanes), mul(AXIS_U, e.shift || 0));
    /*
     * 6.17.12 滑键: a hand going on round the ring to the next key of a slide does not lift and strike again —
     * it stays on the panel and glides over, the elbow's swing carrying it round (no lift, no fall: that is
     * the effort a slide saves). And a hand going back and forth between two neighbouring keys in an even
     * rhythm (a b a b) lifts only a little: players let the keys' spring send the hand back.
     */
    const ringNext = (a, b) => {
      const i = RING_LANES.indexOf(a),
        j = RING_LANES.indexOf(b);
      return i >= 0 && j >= 0 && (Math.abs(i - j) === 1 || Math.abs(i - j) === 5);
    };
    for (const side of ['L', 'R']) {
      const list = tr[side];
      list.forEach((e, i) => {
        const n = list[i + 1],
          p = list[i - 1];
        if (!n || e.lanes.length !== 1 || n.lanes.length !== 1) return;
        if (e.arc && n.arc && n.t - e.t < SLIDE_MAX && ringNext(e.lanes[0], n.lanes[0])) e.slideTo = true;
        const q = list[i + 2];
        if (
          p &&
          p.lanes.length === 1 &&
          p.lanes[0] === n.lanes[0] &&
          ringNext(e.lanes[0], n.lanes[0]) &&
          Math.abs(n.t - e.t - (e.t - p.t)) < 0.03 &&
          n.t - e.t < 0.4
        )
          e.bounce = true;
        if (
          q &&
          q.lanes.length === 1 &&
          q.lanes[0] === e.lanes[0] &&
          ringNext(e.lanes[0], n.lanes[0]) &&
          Math.abs(q.t - n.t - (n.t - e.t)) < 0.03 &&
          n.t - e.t < 0.4
        )
          e.bounce = true;
      });
    }

    /* Where a hand is at time t: pressing, or lifted between two presses on a short arc. */
    function handAt(list, t, home) {
      const i = at(list, t),
        e = list[i],
        n = list[i + 1];
      // The hand leaves at least 30 ms before its next press (a short note may "end" after the next one is
      // due), so it always travels there instead of jumping.
      // A tap only touches the panel briefly: it lets go after a third of the gap, so a quick jump (67 ms in
      // 6079 at 0:35) gets most of the time to travel.
      // 6.18.4: and the further the next key, the earlier (up to 0.12 s, ~2.5 m/s): a hold ending on the next
      // press 25 cm away no longer leaves the hand a single frame to cross (the arm seemed to twitch).
      const tap = e && e.end - e.t <= HOLD_MIN + 1e-6,
        needs = e && n ? Math.min(0.12, Math.max(0.03, len(sub(spot(n), spot(e))) / 2.5)) : 0.03,
        release = e
          ? n
            ? Math.min(e.end, tap ? e.t + Math.max(0.02, 0.35 * (n.t - e.t)) : Math.max(e.t, n.t - needs))
            : e.end
          : -Infinity;
      if (e && e.slideTo && n) {
        // On the panel all the way: pressing until it is off this key, then gliding to the next.
        const k = ease(Math.max(0, Math.min(1, (t - e.t - 0.25 * (n.t - e.t)) / (0.75 * (n.t - e.t)))));
        return {
          pos: add(lerp(spot(e), spot(n), k), mul(NORMAL, 0.015)),
          press: k < 0.5 ? e.lanes : null,
          slide: true,
        };
      }
      if (e && t <= release) return { pos: add(spot(e), mul(NORMAL, 0.015)), press: e.lanes };
      const from = e ? spot(e) : LANES[home],
        to = n ? spot(n) : from,
        free = release,
        span = n ? Math.max(0.01, Math.min(TRAVEL, n.t - free)) : 0,
        k = n && n.t - t < span ? ease(1 - (n.t - t) / span) : 0,
        // (Higher between strikes next to its elbow: the forearm turns up, lifting the elbow's contact too.)
        // 6.17.13: and lower the less time there is: a hand tapping every 130 ms (17099 combo 1792, 2 / 3
        // 保护套 交互) barely leaves the key — lifting 6 cm each time would cost a sprinter's power.
        room = n && e ? Math.max(0.3, Math.min(1, (n.t - e.t) / 0.3)) : 1,
        lift =
          room *
          ((e?.paired || n?.paired ? 0.1 : e?.bounce && n ? 0.03 : 0.06) +
            (e?.bounce && n ? 0.04 : 0.1) * Math.sin(Math.PI * k) * Math.min(1, len(sub(to, from)) / 0.4));
      // 6.18.0 惯性: after a quick big move with nothing for this hand next, the hand is not stopped dead — it
      // runs on a few centimetres the way it was going (past the 6 after sliding 1 2 3 6) and comes back slowly.
      let carry = [0, 0, 0];
      const p = list[i - 1];
      if (e && p && (!n || n.t - free > 0.35) && e.end - e.t <= 0.15 && e.t - p.t < 0.3) {
        const way = sub(spot(e), spot(p)),
          far = len(way);
        if (far > 0.2) {
          const x = t - free,
            out = x < 0.15 ? ease(x / 0.15) : Math.exp(-(x - 0.15) / 0.25);
          carry = mul(norm(way), 0.05 * Math.min(1, far / 0.4) * out * (1 - k));
        }
      }
      return {
        pos: add(add(lerp(from, to, k), carry), mul(NORMAL, k > 0.97 ? 0.015 + (1 - k) * 1.5 : lift)),
        press: null,
      };
    }

    /*
     * A forearm lying on the panel: the elbow end and the hand end.
     *  - with the hand on a neighbouring lane: the forearm runs from beyond its lane to the hand's lane;
     *  - on two lanes: it lies across both, the hand lifted past the second;
     *  - otherwise the hand rests a forearm's length towards the panel centre.
     */
    function forearmDown(side, lanes, hand) {
      const pairs = ARM_PAIRS[side];
      if (lanes.length > 1) {
        // Lying over a hand–elbow pair: elbow end past the elbow lane, hand end past the hand lane.
        const pair = pairs.find(([h, e]) => lanes.includes(h) && lanes.includes(e)) || [lanes[1], lanes[0]],
          a = LANES[pair[1]],
          b = LANES[pair[0]],
          dir = toward(a, b),
          end = add(b, mul(dir, 0.02));
        return {
          elbow: add(add(end, mul(dir, -FORE)), mul(NORMAL, 0.03)),
          hand: add(end, mul(NORMAL, 0.05)),
        };
      }
      // One lane: the forearm points where the hand is going, so it turns about the pad with the hand instead
      // of snapping from one lane to the other (elbow on 3: hand 2, then hand 6); it never jumps, since the
      // hand does not.
      const k = LANES[lanes[0]],
        partners = pairs.filter(([, e]) => e === lanes[0]).map(([h]) => LANES[h]),
        rest = partners.length ? partners[0] : CENTER,
        flat = sub(hand.pos, mul(NORMAL, dot(sub(hand.pos, k), NORMAL))),
        d = len(sub(flat, k)),
        // (Only right over the elbow's own lane is the hand's direction undefined: there, the partner lane.)
        w = ease(Math.max(0, Math.min(1, (d - 0.04) / 0.08))),
        target = lerp(rest, flat, w),
        dir = toward(k, target),
        reach = Math.min(FORE - 0.05, len(sub(target, k)) || 0.3),
        elbow = add(add(k, mul(dir, -(FORE - reach))), mul(NORMAL, 0.03)),
        lift = hand.press ? 0.015 : 0.07; // 6.17.10: the hand lifts higher between strikes (forearm turning)
      return { elbow, hand: add(add(elbow, mul(dir, FORE)), mul(NORMAL, lift)) };
    }

    /* Moving the forearm to other lanes: the elbow slides, the forearm turns (its direction is blended, not
     * its two ends, so it never gets shorter on the way). */
    function forearmAt(side, arm, hand) {
      if (!arm.mix) return forearmDown(side, arm.lanes, hand);
      const a = forearmDown(side, arm.mix.from, hand),
        b = forearmDown(side, arm.mix.to, hand),
        w = arm.mix.w,
        elbow = lerp(a.elbow, b.elbow, w),
        dir = norm(lerp(norm(sub(a.hand, a.elbow)), norm(sub(b.hand, b.elbow)), w));
      return { elbow, hand: add(elbow, mul(dir, FORE)) };
    }
    /* Where a head, belly or knee goes: its lanes, or between two sets while it moves over. */
    const placeOf = (x) => (x.mix ? lerp(middle(x.mix.from), middle(x.mix.to), x.mix.w) : middle(x.lanes));
    /* Does the hand press, between a and b, a lane its forearm on `lanes` would not let it reach? */
    const blockedBy = Object.fromEntries(
      ['L', 'R'].map((side) => [
        side,
        (lanes, a, b) => {
          const ok =
            lanes.length === 1 ? ARM_PAIRS[side].filter(([, e]) => e === lanes[0]).map(([h]) => h) : [];
          return tr[side].some(
            (h) => h.t > a - 1e-6 && h.t < b + 1e-6 && h.lanes.some((l) => !ok.includes(l)),
          );
        },
      ]),
    );
    /* Limb states at time t. */
    /*
     * 6.18.0 让位: arms that pass close by each other (锁手, hands changing sides) do not go through each other.
     * A hand on its way (not pressing) lifts over the other arm's forearm; the other arm, if its hand is
     * pressing, drops its elbow a little. Both are smooth in the distance, and both are work the effort counts.
     */
    const SHOULDER_AT = {
        L: [-SHOULDER_W, HIP[1] + SPINE, HIP[2] + 0.05],
        R: [SHOULDER_W, HIP[1] + SPINE, HIP[2] + 0.05],
      },
      CLEAR = 0.13;
    function segmentDistance(p, a, b) {
      const ab = sub(b, a),
        k = Math.max(0, Math.min(1, dot(sub(p, a), ab) / Math.max(1e-9, dot(ab, ab))));
      return len(sub(p, add(a, mul(ab, k))));
    }
    // How much a free hand would have to lift over the other forearm at one instant (0–1), and whether it is
    // free to (not pressing, sliding or lying down).
    function liftNeed(out, side) {
      const other = side === 'L' ? 'R' : 'L',
        me = out[side],
        you = out[other];
      // (the other forearm: lying down, or from its hand towards its shoulder)
      const elbow = you.down
          ? you.down.elbow
          : add(you.hand.pos, mul(norm(sub(SHOULDER_AT[other], you.hand.pos)), FORE * 0.8)),
        d = segmentDistance(me.hand.pos, you.hand.pos, elbow);
      return d >= CLEAR ? 0 : ease(1 - d / CLEAR);
    }
    const freeHand = (l) => (l.hand.press || l.hand.slide || l.down ? 0 : 1);
    /* Closest distance between segments ab and cd. */
    function segmentsDistance(a, b, c, d) {
      const u = sub(b, a),
        v = sub(d, c),
        w = sub(a, c),
        A = dot(u, u),
        B = dot(u, v),
        C = dot(v, v),
        D = dot(u, w),
        E = dot(v, w),
        den = A * C - B * B;
      let sN = den < 1e-12 ? 0 : (B * E - C * D) / den;
      sN = Math.max(0, Math.min(1, sN));
      let tN = C < 1e-12 ? 0 : (B * sN + E) / C;
      if (tN < 0 || tN > 1) {
        tN = Math.max(0, Math.min(1, tN));
        sN = A < 1e-12 ? 0 : Math.max(0, Math.min(1, (B * tN - D) / A));
      }
      return len(sub(add(a, mul(u, sN)), add(c, mul(v, tN))));
    }
    /*
     * Both arms, making way for each other: where the forearms come closer than CLEAR, the arm reaching
     * further across the body raises its elbow and goes over, the other lowers its elbow (锁手: the right hand
     * holding 3 while the left taps 1 and 2). Hands stay where they press; only the elbows move, smoothly in
     * the distance and in how far each arm reaches across.
     */
    const forearmOf = (side, hand) => [
      hand.pos,
      add(hand.pos, mul(norm(sub(SHOULDER_AT[side], hand.pos)), FORE)),
    ];
    /*
     * 6.18.4 让位 planned ahead: not checked frame by frame while playing (that made the arms twitch) but worked
     * out once for the whole chart, before the first frame, from where the hands go. Every 20 ms: how close
     * the forearms come (the elbows make way), which arm goes over, and how far each free hand must lift over
     * the other forearm. Then smoothed: a player sees it coming — the arms get ready up to 0.25 s before they
     * meet and part slowly after — so nothing snaps. The extra motion is work the effort counts, and making
     * way takes attention too (it adds to the strain behind the face).
     */
    const PLAN_DT = 0.02,
      AHEAD = 0.25;
    let plan = null;
    function planOf() {
      if (plan) return plan;
      const from = Math.max(0, first - 1),
        n = Math.max(2, Math.ceil((last + 1 - from) / PLAN_DT) + 1),
        near = new Float32Array(n),
        lean = new Float32Array(n),
        lift = { L: new Float32Array(n), R: new Float32Array(n) },
        free = { L: new Float32Array(n), R: new Float32Array(n) };
      for (let i = 0; i < n; i++) {
        const l = limbsRaw(from + i * PLAN_DT),
          [a, b] = forearmOf('L', l.L.hand),
          [c, d] = forearmOf('R', l.R.hand);
        near[i] = ease(Math.max(0, 1 - segmentsDistance(a, b, c, d) / CLEAR));
        // (> 0: the left hand reaches further across than the right one; a little towards the left going over)
        lean[i] = l.L.hand.pos[0] + l.R.hand.pos[0] + 0.08;
        for (const side of ['L', 'R']) {
          free[side][i] = freeHand(l[side]);
          lift[side][i] = free[side][i] ? liftNeed(l, side) : 0;
        }
      }
      // ready ahead, part slowly: the largest need within ±AHEAD, fading with the distance in time; then a short blur
      const R = Math.round(AHEAD / PLAN_DT),
        spread = (src) => {
          const out = new Float32Array(n);
          for (let i = 0; i < n; i++) {
            let m = 0;
            for (let j = Math.max(0, i - R); j <= Math.min(n - 1, i + R); j++)
              m = Math.max(m, src[j] * (1 - Math.abs(j - i) / (R + 1)));
            out[i] = m;
          }
          return blur(out, 3);
        },
        blur = (src, r) => {
          const out = new Float32Array(n);
          for (let i = 0; i < n; i++) {
            let sum = 0,
              c = 0;
            for (let j = Math.max(0, i - r); j <= Math.min(n - 1, i + r); j++) ((sum += src[j]), c++);
            out[i] = sum / c;
          }
          return out;
        };
      const k = spread(near),
        share = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let w = 0,
          sum = 0;
        for (let j = Math.max(0, i - R); j <= Math.min(n - 1, i + R); j++) {
          const x = near[j] * (1 - Math.abs(j - i) / (R + 1));
          ((w += x), (sum += lean[j] * x));
        }
        share[i] = w > 1e-6 ? Math.max(-1, Math.min(1, sum / w / 0.15)) : 1;
      }
      const shareSmooth = blur(share, 5);
      plan = { from, n, k, share: shareSmooth, lift: {}, free: {} };
      for (const side of ['L', 'R']) {
        plan.lift[side] = spread(lift[side]);
        // (a hand about to press lowers in time: lift only where it stays free 60 ms around, eased in and out)
        const stays = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          let m = 1;
          for (let j = Math.max(0, i - 3); j <= Math.min(n - 1, i + 3); j++) m = Math.min(m, free[side][j]);
          stays[i] = m;
        }
        plan.free[side] = blur(stays, 2);
      }
      return plan;
    }
    function planAt(track, t) {
      const p = planOf(),
        x = (t - p.from) / PLAN_DT,
        i = Math.max(0, Math.min(p.n - 2, Math.floor(x))),
        f = Math.max(0, Math.min(1, x - i));
      return track[i] * (1 - f) + track[i + 1] * f;
    }
    function yieldAt(t) {
      const p = planOf();
      return { k: planAt(p.k, t), share: planAt(p.share, t) };
    }
    function armsAt(limbs, body, t) {
      const y = t == null ? { k: 0 } : yieldAt(t);
      if (y.k < 1e-3) return { L: armPose('L', limbs, body, t), R: armPose('R', limbs, body, t) };
      return {
        L: armPose('L', limbs, body, t, y.k * y.share),
        R: armPose('R', limbs, body, t, -y.k * y.share),
        yielded: y.k,
      };
    }
    function limbsRaw(t) {
      const out = {};
      for (const side of ['L', 'R']) {
        const hand = handAt(tr[side], t, homeOf[side]),
          arm = usesElbow[side] ? downAt(tr[side + 'E'], t, blockedBy[side]) : { on: 0 },
          down = arm.on > 0 ? forearmAt(side, arm, hand) : null;
        out[side] = { hand, arm, down };
      }
      return out;
    }
    function limbsAt(t) {
      const out = limbsRaw(t),
        p = planOf();
      for (const side of ['L', 'R']) {
        const up = planAt(p.lift[side], t) * planAt(p.free[side], t);
        if (up > 1e-3)
          out[side].hand = {
            ...out[side].hand,
            pos: add(out[side].hand.pos, mul(NORMAL, 0.09 * up)),
            over: up,
          };
      }
      out.head = usesHead ? downAt(tr.H, t) : { on: 0 };
      out.body = usesBody ? downAt(tr.B, t) : { on: 0 };
      out.knee = usesKnee ? downAt(tr.K, t) : { on: 0 };
      return out;
    }

    /*
     * The body for these limb states. Start from a standing pose swayed a little towards where the hands
     * are (averaged over half a second, so it does not jitter on fast notes); bring the head or the belly
     * onto their lane by bending at the hips and shifting the hips; then, for each arm that cannot reach,
     * shrug its shoulder (≤ SHRUG) and lean the chest the rest of the way.
     */
    function solveBody(t, limbs, preset = null) {
      let sway = [0, 0, 0];
      for (const dt of [-0.3, -0.15, 0, 0.15]) {
        const s = limbsAt(t + dt);
        sway = add(sway, mul(sub(lerp(s.L.hand.pos, s.R.hand.pos, 0.5), CENTER), 0.25));
      }
      // 6.18.0 托举: the legs move the hips after the hands — a little down when they work low, up when high,
      // and sideways towards them — so the arms travel less (14 36 14 36: the thighs lift and lower the body).
      let hip = add(HIP, [
          Math.max(-0.05, Math.min(0.05, sway[0] * 0.18)),
          Math.max(-0.03, Math.min(0.015, sway[1] * 0.2)),
          0,
        ]),
        dir = norm(add(SPINE_REST, [sway[0] * 0.35, 0, Math.max(0, sway[1]) * 0.2]));
      const reachTo = (point, length, k) => {
        // Bend from the hips so that hip + dir × length lands on point; shift the hips for what is left.
        const gap = len(sub(point, hip)) - length,
          shift = clampLen(mul(norm(sub(point, hip)), gap), HIP_MAX);
        hip = add(hip, mul(shift, k));
        dir = norm(lerp(dir, norm(sub(point, hip)), k));
      };
      const head = limbs.head;
      if (head.on > 0) reachTo(add(placeOf(head), mul(NORMAL, HEAD_R)), SPINE + NECK + HEAD_R, head.on);
      const belly = limbs.body;
      if (belly.on > 0) {
        // The belly sits a quarter up the spine and 12 cm in front of it.
        const target = add(placeOf(belly), mul(NORMAL, 0.03)),
          now = add(add(hip, mul(dir, SPINE * 0.3)), [0, 0, 0.12]);
        hip = add(hip, mul(clampLen(sub(target, now), HIP_MAX), belly.on));
      }
      // A knee on lane 2 (key 3, left leg) or 5 (key 6, right leg): the thigh keeps its length, so the hips
      // come forward and up; the other leg stands.
      const knee = limbs.knee,
        kneeSide = knee.on > 0 ? (knee.lanes[0] === 2 ? -1 : 1) : 0,
        kneeTarget = knee.on > 0 ? add(placeOf(knee), mul(NORMAL, 0.05)) : null,
        hipJoint = (side) => add(hip, mul(norm(sub(AXIS_U, mul(dir, dir[0]))), side * HIP_W)),
        kneeReach = () => {
          if (!kneeTarget) return;
          const d = sub(kneeTarget, hipJoint(kneeSide)),
            gap = len(d) - THIGH;
          hip = add(hip, mul(clampLen(mul(norm(d), gap), HIP_MAX), knee.on));
        };
      kneeReach();
      const shrug = { L: [0, 0, 0], R: [0, 0, 0] };
      const parts = () => {
        const neck = add(hip, mul(dir, SPINE)),
          side = norm(sub(AXIS_U, mul(dir, dir[0])));
        return {
          neck,
          S: {
            L: add(add(neck, add(mul(side, -SHOULDER_W), [0, -0.03, 0])), shrug.L),
            R: add(add(neck, add(mul(side, SHOULDER_W), [0, -0.03, 0])), shrug.R),
          },
        };
      };
      for (let pass = 0; pass < 8; pass++) {
        const { neck, S } = parts();
        let move = [0, 0, 0];
        for (const side of ['L', 'R']) {
          // The hand must be within reach; with the forearm down, the elbow must be one upper arm away. The
          // two demands are weighted by how far down the forearm is, so the body moves without jumps.
          const { hand, arm, down } = limbs[side],
            on = down ? arm.on : 0,
            dh = sub(hand.pos, S[side]),
            gh = Math.max(0, len(dh) - REACH);
          move = add(move, mul(norm(dh), gh * (1 - on)));
          if (pass === 0) shrug[side] = mul(norm(dh), Math.min(SHRUG, 0.02 + gh) * (1 - on));
          if (on > 0) {
            const de = sub(down.elbow, S[side]);
            move = add(move, mul(norm(de), (len(de) - UPPER) * on));
          }
        }
        if (len(move) < 1e-4) break;
        const goal = add(neck, move),
          bend = norm(sub(goal, hip));
        dir = bend;
        hip = add(hip, clampLen(sub(goal, add(hip, mul(bend, SPINE))), 0.12));
        if (len(sub(hip, HIP)) > HIP_MAX) hip = add(HIP, clampLen(sub(hip, HIP), HIP_MAX));
      }
      /*
       * 6.17.12: one forearm alone on the lower keys of its side (left elbow on 2 / 3): the player leans —
       * chest towards that side, hips the other way — so that shoulder sinks and the elbow presses without
       * effort. Both forearms down at once (four keys): the player squats instead, knees bent, hips lower.
       */
      const low = (side) => {
          const { arm, down } = limbs[side],
            lanes = arm.mix ? arm.mix.to : arm.lanes;
          return down && lanes
            ? lanes.every((l) => (side === 'L' ? l === 1 || l === 2 : l === 4 || l === 5))
              ? arm.on
              : 0
            : 0;
        },
        onL = limbs.L.down ? limbs.L.arm.on : 0,
        onR = limbs.R.down ? limbs.R.arm.on : 0,
        squat = Math.min(onL, onR);
      for (const [side, sign, other] of [
        ['L', -1, onR],
        ['R', 1, onL],
      ]) {
        const k = low(side) * (1 - other);
        if (k > 0) {
          hip = add(hip, mul(AXIS_U, -sign * LEAN_HIP * k));
          dir = norm(add(dir, mul(AXIS_U, sign * LEAN_CHEST * k)));
        }
      }
      if (squat > 0) hip = add(hip, [0, -SQUAT * squat, 0]);
      // Head and knee on the panel win over the arms: bring them back if the arms pulled the body away.
      kneeReach();
      if (head.on > 0) reachTo(add(placeOf(head), mul(NORMAL, HEAD_R)), SPINE + NECK + HEAD_R, head.on);
      // What is still missing, the shoulders make up (they move a few centimetres in every direction).
      const before = parts();
      for (const side of ['L', 'R']) {
        const { hand, arm, down } = limbs[side],
          on = down ? arm.on : 0,
          dh = sub(hand.pos, before.S[side]),
          gh = Math.max(0, len(dh) - REACH);
        let d = mul(norm(dh), Math.min(SHRUG, gh) * (1 - on));
        if (on > 0) {
          const de = sub(down.elbow, before.S[side]);
          d = add(d, mul(norm(de), Math.max(-SHRUG, Math.min(SHRUG, len(de) - UPPER)) * on));
        }
        shrug[side] = add(shrug[side], d);
      }
      if (preset) {
        hip = preset.hip;
        dir = preset.dir;
        shrug.L = preset.shrug.L;
        shrug.R = preset.shrug.R;
      }
      // (the shoulder of the leaning side lower still)
      for (const [side, sign, other] of [
        ['L', -1, onR],
        ['R', 1, onL],
      ]) {
        const k = low(side) * (1 - other);
        if (k > 0 && !preset) shrug[side] = add(shrug[side], [0, -0.03 * k, 0]);
      }
      const { neck, S } = parts();
      // Legs: feet stay on the floor; the knee bends forwards. A raised knee goes onto its lane.
      const legs = {};
      for (const side of [-1, 1]) {
        const top = hipJoint(side),
          foot = [side * 0.13, 0, HIP[2] - 0.04],
          d = sub(foot, top),
          dist = Math.min(len(d), (THIGH + SHIN) * 0.999),
          u = norm(d),
          pole = norm(sub([0, 0, 1], mul(u, u[2]))),
          cos = (THIGH * THIGH + dist * dist - SHIN * SHIN) / (2 * THIGH * dist),
          stand = add(
            top,
            add(mul(u, THIGH * cos), mul(pole, THIGH * Math.sqrt(Math.max(0, 1 - cos * cos)))),
          ),
          standFoot = add(top, mul(u, dist));
        if (side === kneeSide) {
          // Blend the directions, not the points, so thigh and shin keep their length on the way up.
          const up = add(top, mul(norm(sub(kneeTarget, top)), THIGH)),
            k = add(top, mul(norm(sub(lerp(stand, up, knee.on), top)), THIGH)),
            hang = add(k, mul(norm([0, -1, -0.35]), SHIN)),
            f = add(k, mul(norm(sub(lerp(standFoot, hang, knee.on), k)), SHIN));
          legs[side] = { top, knee: k, foot: f };
        } else legs[side] = { top, knee: stand, foot: standFoot };
      }
      return { hip, dir, neck, S, legs, shrug, head: add(neck, mul(dir, NECK + HEAD_R)) };
    }
    /*
     * The body, smoothed over ±60 ms: hips, spine and shoulder shifts are a weighted mean of the solved
     * poses around t, so a sudden change of what the limbs need (a forearm moving to other lanes, a hand
     * that has to reach) shows as a quick lean instead of a jerk. Bones are drawn at their length anyway.
     */
    const SMOOTH = [
      [-0.06, 1],
      [-0.04, 2],
      [-0.02, 3],
      [0, 4],
      [0.02, 3],
      [0.04, 2],
      [0.06, 1],
    ];
    function bodyAt(t, limbs) {
      let hip = [0, 0, 0],
        dir = [0, 0, 0],
        L = [0, 0, 0],
        R = [0, 0, 0],
        sum = 0;
      for (const [dt, w] of SMOOTH) {
        const b = solveBody(t + dt, dt ? limbsAt(t + dt) : limbs);
        hip = add(hip, mul(b.hip, w));
        dir = add(dir, mul(b.dir, w));
        L = add(L, mul(b.shrug.L, w));
        R = add(R, mul(b.shrug.R, w));
        sum += w;
      }
      return solveBody(t, limbs, {
        hip: mul(hip, 1 / sum),
        dir: norm(dir),
        shrug: { L: mul(L, 1 / sum), R: mul(R, 1 / sum) },
      });
    }

    /* Two-bone IK: the elbow for a hand at `target`, bending down and outwards. Bones keep their length. */
    function armIK(side, s, target, prefer = null) {
      let d = sub(target, s),
        dist = len(d);
      if (dist > REACH) {
        target = add(s, mul(d, REACH / dist));
        d = sub(target, s);
        dist = REACH;
      }
      const u = norm(d),
        pole = prefer || [side === 'L' ? -0.5 : 0.5, -0.7, -0.2],
        v = norm(sub(pole, mul(u, dot(pole, u)))),
        cos = Math.max(-1, Math.min(1, (UPPER * UPPER + dist * dist - FORE * FORE) / (2 * UPPER * dist))),
        sin = Math.sqrt(1 - cos * cos);
      return { elbow: add(s, add(mul(u, UPPER * cos), mul(v, UPPER * sin))), hand: target };
    }

    /* Elbow and wrist of one arm: IK to the hand, blended with the forearm lying down; bones keep length. */
    /*
     * With shoulder and hand fixed, the elbow can still turn around the line between them. It turns as
     * little as it can: toward where it was on average over ±60 ms (the least kinetic energy for the arm),
     * so a quick jump of a folded arm does not swing the elbow 30 cm in one frame (6079, 0:35).
     */
    function swivel(side, s, t) {
      let sum = [0, 0, 0];
      for (const [dt, w] of SMOOTH) {
        const h = handAt(tr[side], t + dt, homeOf[side]).pos;
        sum = add(sum, mul(sub(armIK(side, s, h).elbow, s), w));
      }
      return sum;
    }
    /*
     * The elbow's direction `pole`, turned around the shoulder–hand line: give > 0 lifts it (up to 55°, out
     * to the side first, the way an elbow goes up), give < 0 lowers it (up to 40°). Turning, not adding, so
     * the elbow stays on its circle; the turning sense never flips from one frame to the next.
     */
    function turnElbow(side, axis, pole, give) {
      const u = norm(axis),
        from = sub(pole, mul(u, dot(pole, u)));
      if (len(from) < 1e-6) return pole;
      const a = norm(from),
        c0 = norm(cross(u, a)),
        toward = give > 0 ? [side === 'L' ? -1 : 1, 0.6, 0] : [0, -1, -0.2],
        c = dot(c0, toward) >= 0 ? c0 : mul(c0, -1),
        by = Math.abs(give) * (give > 0 ? 0.96 : 0.7);
      return add(mul(a, Math.cos(by)), mul(c, Math.sin(by)));
    }
    function armPose(side, limbs, body, t, give = 0) {
      const { hand, arm, down } = limbs[side],
        s = body.S[side],
        // (让位: give > 0 raises the elbow to go over the other arm, give < 0 lowers it)
        turn = t == null ? null : swivel(side, s, t),
        prefer = turn && give ? turnElbow(side, sub(hand.pos, s), turn, give) : turn,
        ik = armIK(side, s, hand.pos, prefer);
      if (!down) return { elbow: ik.elbow, wrist: ik.hand };
      // Where the body could not bring the shoulder close enough, the elbow lifts a little off the panel
      // instead (and on the way down the arm keeps its length too).
      // Directions are blended, not points (a point halfway can pass close to the shoulder and swing the bone).
      const upper = norm(lerp(norm(sub(ik.elbow, s)), norm(sub(down.elbow, s)), arm.on)),
        elbow = add(s, mul(upper, UPPER)),
        fore = norm(lerp(norm(sub(ik.hand, ik.elbow)), norm(sub(down.hand, elbow)), arm.on));
      return { elbow, wrist: add(elbow, mul(fore, FORE)) };
    }

    /*
     * Simulated effort (模拟体力). Every part of the model has a simulated mass in mokg (模拟千克; shares of a
     * 60 mokg body after the usual anthropometric tables: trunk ~50 %, head 8 %, thigh 10 %, shank and foot
     * 6 %, upper arm 3 %, forearm and hand 2 %), distances are the stage's metres (the panel is machine
     * sized). The pose is sampled at 60 per second; for each part its kinetic energy (moving its centre plus
     * turning it: ½·m·v² + ½·(m/12)·|vA − vB|² for a rod A–B) and potential energy (m·g·height, so bending
     * down and straightening up count, thighs included) are followed, and every rise is work the muscles
     * had to do (moJ, 模拟焦耳). 6.18.24 静力: holding still costs too — the trunk and head bent forward over
     * the hips (leaning down for the elbows) and a lifted leg (a knee on the panel) are held against gravity:
     * per second, STATIC × m·g × the lever (how far the part's centre is out from the joint carrying it,
     * horizontally). Burn 23 级 played the confirmed way empties the reserve (体力槽耗尽型), as players say.
     */
    const MASS = { head: 4.9, trunk: 29.8, upper: 1.7, fore: 1.3, thigh: 6, shin: 3.7 },
      G = 9.8,
      CARRY = 0.5,
      STATIC = 0.6,
      // (a lifted leg: the other leg carries the body alone and the knee presses down — far more tiring than
      // its lever alone says)
      STATIC_LEG = 3;
    // (the lever of a part held out: its centre from its joint, along the floor; standing straight costs nothing)
    const leverOf = (a, b, base) => {
      const mid = lerp(a, b, 0.5),
        from = base || a;
      return Math.hypot(mid[0] - from[0], mid[2] - from[2]);
    };
    function partsOf(t) {
      const limbs = limbsAt(t),
        body = bodyAt(t, limbs),
        out = [
          ['head', body.head, body.head, 'torso'],
          ['trunk', body.hip, body.neck, 'torso'],
        ],
        arms = armsAt(limbs, body, t);
      for (const side of ['L', 'R']) {
        const { elbow, wrist } = arms[side];
        out.push(
          ['upper', body.S[side], elbow, 'arms', body.S[side]],
          ['fore', elbow, wrist, 'arms', body.S[side]],
        );
      }
      for (const side of [-1, 1]) {
        const leg = body.legs[side];
        out.push(['thigh', leg.top, leg.knee, 'legs'], ['shin', leg.knee, leg.foot, 'legs']);
      }
      return out;
    }
    /* Runs in slices of ~30 ms so the page stays responsive; resolves with the totals (null if closed). */
    /* 6.18.19: worked out once (the window's figures and the preparation share it). */
    let effortRun = null;
    function effort(step = 1 / 60, progress = null) {
      if (step === 1 / 60 && effortRun) return effortRun;
      const run = effortWork(step, progress);
      if (step === 1 / 60) effortRun = run.then((x) => x || ((effortRun = null), x));
      return run;
    }
    async function effortWork(step, progress) {
      const from = Math.max(0, first - 0.5),
        to = last + 0.5,
        by = { arms: 0, torso: 0, legs: 0 },
        perSecond = [],
        cum = []; // spent so far, every 0.1 s (for the stamina bar)
      let prev = partsOf(from),
        // (the rest pose's leans, before the first note)
        rest = Object.fromEntries(
          prev
            .filter(([k]) => k === 'head' || k === 'trunk')
            .map(([k, a, b]) => [k, leverOf(a, b, prev[1][1])]),
        ),
        spentSoFar = 0,
        prevE = null,
        slice = Date.now();
      for (let t = from + step; t <= to; t += step) {
        if (Date.now() - slice > 30) {
          progress?.((t - from) / (to - from));
          await new Promise((done) => setTimeout(done, 0));
          if (dead) return null;
          slice = Date.now();
        }
        // 6.18.0 托举: an arm's work is counted from its shoulder — what the shoulder's own motion carries
        // along (the legs lifting, lowering and shifting the body under the hands) is the legs' work, at half
        // the price (big muscles: the arms tire less when the body moves them).
        const cur = partsOf(t),
          energy = cur.map(([kind, a, b, , s], i) => {
            const m = MASS[kind],
              [, pa, pb, , ps] = prev[i],
              vs = s ? mul(sub(s, ps), 1 / step) : [0, 0, 0],
              va = sub(mul(sub(a, pa), 1 / step), vs),
              vb = sub(mul(sub(b, pb), 1 / step), vs),
              v = lerp(va, vb, 0.5),
              mid = sub(lerp(a, b, 0.5), s ? [0, s[1], 0] : [0, 0, 0]),
              rel = sub(va, vb),
              own = 0.5 * m * dot(v, v) + 0.5 * (m / 12) * dot(rel, rel) + m * G * mid[1];
            return s ? [own, (0.5 * m * dot(vs, vs) + m * G * s[1]) * CARRY] : [own, 0];
          });
        // 静力 (6.18.24): trunk and head from the hips, a leg from its hip once its foot is off the floor
        {
          const hip = cur[1][1];
          let held = 0,
            legsHeld = 0;
          cur.forEach(([kind, a, b], i) => {
            // (beyond the way the player stands at rest: leaning over the panel at all is free)
            if (kind === 'head' || kind === 'trunk')
              held += MASS[kind] * G * Math.max(0, leverOf(a, b, hip) - (rest[kind] || 0));
            else if (kind === 'thigh' && cur[i + 1][2][1] > 0.05) {
              // (the shin hangs from the knee, which the thigh holds up: both from the hip)
              const top = a;
              legsHeld +=
                MASS.thigh * G * leverOf(a, b, top) +
                MASS.shin * G * leverOf(cur[i + 1][1], cur[i + 1][2], top);
            }
          });
          const still = (held * STATIC + legsHeld * STATIC_LEG) * step;
          by.torso += held * STATIC * step;
          by.legs += legsHeld * STATIC_LEG * step;
          const sec = Math.floor(t - from);
          perSecond[sec] = (perSecond[sec] || 0) + still;
          spentSoFar += still;
        }
        if (prevE)
          cur.forEach(([, , , group], i) => {
            const own = Math.max(0, energy[i][0] - prevE[i][0]),
              carried = Math.max(0, energy[i][1] - prevE[i][1]),
              work = own + carried;
            by[group] += own;
            by.legs += carried;
            const sec = Math.floor(t - from);
            perSecond[sec] = (perSecond[sec] || 0) + work;
            spentSoFar += work;
          });
        cum[Math.floor((t - from) / 0.1 + 1e-6)] = spentSoFar;
        prev = cur;
        prevE = energy;
      }
      const total = by.arms + by.torso + by.legs,
        seconds = Math.max(1, to - from);
      let peak = 0,
        peakAt = from;
      for (let i = 0; i + 5 <= perSecond.length; i++) {
        const sum = perSecond.slice(i, i + 5).reduce((a, b) => a + (b || 0), 0);
        if (sum > peak) ((peak = sum), (peakAt = from + i));
      }
      for (let i = 1; i < cum.length; i++) if (cum[i] === undefined) cum[i] = cum[i - 1];
      spent = { from, cum, total };
      if (!playing) draw();
      return { total, by, power: total / seconds, peak5: peak / 5, peakAt, seconds };
    }
    let spent = null; // { from, cum, total } once worked out
    /*
     * 6.17.13 功率曲线, top right: simulated power (moW, the work of each 0.1 s ÷ 0.1 s, smoothed over 0.5 s)
     * from 8 s before now to 2 s after, the current moment a line; the scale is the chart's busy end (98%).
     */
    let powerCurve = null;
    function powerOf() {
      if (powerCurve || !spent) return powerCurve;
      const raw = spent.cum.map((c, i) => (c - (spent.cum[i - 1] || 0)) / 0.1),
        smooth = raw.map((_, i) => {
          let sum = 0,
            n = 0;
          for (let j = i - 2; j <= i + 2; j++) if (j >= 0 && j < raw.length) ((sum += raw[j]), n++);
          return sum / n;
        });
      // (the scale: the 98th percentile — a single spike would flatten the rest)
      const sorted = [...smooth].sort((a, b) => a - b);
      powerCurve = { values: smooth, top: Math.max(1, sorted[Math.floor(sorted.length * 0.98)] || 0) };
      return powerCurve;
    }
    function powerChart(t, w) {
      const p = powerOf();
      if (!p) return;
      const bw = Math.min(220, w * 0.34),
        bh = 54,
        x = w - bw - 12,
        y = 12,
        BEFORE = 8,
        AFTER = 2,
        at = (s) => p.values[Math.floor((s - spent.from) / 0.1)] || 0,
        nowP = t < spent.from ? 0 : at(t);
      g.save();
      g.fillStyle = 'rgba(10,12,20,.55)';
      g.fillRect(x - 6, y - 6, bw + 12, bh + 24);
      g.beginPath();
      for (let i = 0; i <= 80; i++) {
        const s = t - BEFORE + ((BEFORE + AFTER) * i) / 80,
          px = x + (bw * i) / 80,
          py = y + bh - bh * Math.min(1, at(s) / p.top);
        i ? g.lineTo(px, py) : g.moveTo(px, py);
      }
      const line = g.createLinearGradient(0, y + bh, 0, y);
      line.addColorStop(0, '#5fe3a1');
      line.addColorStop(0.6, '#f2c94c');
      line.addColorStop(1, '#ff6b6b');
      g.strokeStyle = line;
      g.lineWidth = 1.6;
      g.stroke();
      const nx = x + (bw * BEFORE) / (BEFORE + AFTER);
      g.strokeStyle = 'rgba(255,255,255,.55)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(nx, y);
      g.lineTo(nx, y + bh);
      g.stroke();
      g.fillStyle = '#dfe6ff';
      g.font = '600 11px system-ui, sans-serif';
      g.textAlign = 'left';
      g.textBaseline = 'top';
      g.fillText(`功率 ${Math.round(nowP)} moW`, x, y + bh + 4);
      g.textAlign = 'right';
      g.fillStyle = 'rgba(223,230,255,.6)';
      g.fillText(`刻度 ${Math.round(p.top)}`, x + bw, y + bh + 4);
      g.restore();
    }
    /*
     * 6.18.0 表情, under the stamina bar. 6.18.2: not the power curve itself — a player does not frown at every
     * burst — but how tired the player is: a small reserve of strength (体能) that recovers. Below a power the
     * body sustains (CP, breathing keeps up) the reserve refills, the faster the lighter the work; above it the
     * reserve drains by the excess (lactic acid, 无氧). Short bursts cost a little and come back; a long hard
     * stretch empties it. The face shows the emptying (and a little of how hard it is right now: focus).
     * Relaxed — serious — tense — all out; sweat from tense on; at the top, squeezed eyes, gritted teeth, red
     * cheeks and a shake. (The camera sees the player's back, so the face is a badge.)
     */
    const FATIGUE = { cp: 260, reserve: 4000, tau: 12 };
    let fatigueCurve = null;
    function fatigueOf() {
      if (fatigueCurve || !spent) return fatigueCurve;
      const { cp, reserve, tau } = FATIGUE,
        dt = 0.1,
        left = [],
        focus = [];
      let w = reserve,
        load = 0;
      for (let i = 0; i < spent.cum.length; i++) {
        const power = (spent.cum[i] - (spent.cum[i - 1] || 0)) / dt;
        if (power > cp) w = Math.max(0, w - (power - cp) * dt);
        else w += (reserve - w) * (1 - power / cp) * (dt / tau);
        // (focus: the work of the last ~1.5 s against what can be sustained)
        // (making way takes attention: the planned 让位 adds to the strain)
        const way = Math.max(
          planAt(planOf().k, spent.from + i * dt),
          planAt(planOf().lift.L, spent.from + i * dt),
          planAt(planOf().lift.R, spent.from + i * dt),
        );
        load += (Math.min(2, power / cp + way * 0.6) - load) * (dt / 1.5);
        left.push(w / reserve);
        focus.push(load);
      }
      fatigueCurve = { left, focus };
      return fatigueCurve;
    }
    function effortLevel(t) {
      const f = fatigueOf();
      if (!f || t < spent.from) return 0;
      const i = Math.min(f.left.length - 1, Math.floor((t - spent.from) / 0.1)),
        tired = 1 - f.left[i],
        focus = Math.min(1, f.focus[i] / 1.5) * 0.45;
      return Math.min(1.2, 1 - (1 - tired) * (1 - focus));
    }
    /** What is left of the reserve at t (0–1). */
    function reserveAt(t) {
      const f = fatigueOf();
      if (!f || t < spent.from) return 1;
      return f.left[Math.min(f.left.length - 1, Math.floor((t - spent.from) / 0.1))];
    }
    const MOODS = [
      [0.35, '轻松'],
      [0.6, '认真'],
      [0.85, '紧绷'],
      [Infinity, '拼命'],
    ];
    function face(t) {
      if (!powerOf()) return;
      const r = effortLevel(t),
        mood = MOODS.find(([top]) => r < top)[1],
        R0 = 20,
        shake = r >= 0.85 ? Math.sin(t * 47) * 1.2 * Math.min(1, (r - 0.85) / 0.15) : 0,
        cx = 12 + R0 + shake,
        cy = 50 + R0;
      g.save();
      g.fillStyle = 'rgba(10,12,20,.55)';
      g.fillRect(6, 44, R0 * 2 + 78, R0 * 2 + 12);
      // Head: the body's violet, warmer as it gets harder.
      const skin = g.createRadialGradient(cx - 5, cy - 6, 2, cx, cy, R0);
      skin.addColorStop(0, '#e6d6ff');
      skin.addColorStop(1, r < 0.6 ? '#9b7ad8' : r < 0.85 ? '#a97ac8' : '#b9709e');
      g.fillStyle = skin;
      g.beginPath();
      g.arc(cx, cy, R0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = COLORS.body[1];
      g.lineWidth = 1.5;
      g.stroke();
      g.strokeStyle = '#1c1530';
      g.fillStyle = '#1c1530';
      g.lineCap = 'round';
      g.lineWidth = 1.8;
      const k = Math.min(1, r),
        ey = cy - 3;
      // Brows: raised and soft when relaxed, flat, then pulled down to the middle.
      const tilt = -2 + 6 * k;
      for (const s of [-1, 1]) {
        g.beginPath();
        g.moveTo(cx + s * 9, ey - 6 - (k < 0.35 ? 1 : 0));
        g.lineTo(cx + s * 3, ey - 6 + tilt * 0.6);
        g.stroke();
      }
      // Eyes.
      for (const s of [-1, 1]) {
        const ex = cx + s * 6;
        g.beginPath();
        if (r >= 0.85) {
          // > <
          g.moveTo(ex - s * 3, ey - 2.5);
          g.lineTo(ex + s * 1.5, ey);
          g.lineTo(ex - s * 3, ey + 2.5);
          g.stroke();
        } else if (r < 0.35) {
          // ^ ^ (smiling eyes)
          g.arc(ex, ey + 1.5, 2.6, Math.PI * 1.15, Math.PI * 1.85);
          g.stroke();
        } else {
          g.ellipse(ex, ey, 1.8, 2.2 - (k - 0.35), 0, 0, Math.PI * 2);
          g.fill();
        }
      }
      // Mouth: a smile, a line, a tight frown — gritted teeth at the top.
      const my = cy + 7;
      if (r >= 0.85) {
        g.fillStyle = '#fff';
        g.strokeStyle = '#1c1530';
        g.lineWidth = 1.2;
        g.beginPath();
        g.rect(cx - 6, my - 3, 12, 6);
        g.fill();
        g.stroke();
        g.beginPath();
        g.moveTo(cx - 6, my);
        g.lineTo(cx + 6, my);
        for (const x of [-3, 0, 3]) (g.moveTo(cx + x, my - 3), g.lineTo(cx + x, my + 3));
        g.stroke();
        // Red cheeks.
        g.fillStyle = 'rgba(255,90,110,.45)';
        for (const s of [-1, 1]) {
          g.beginPath();
          g.ellipse(cx + s * 11, cy + 3, 3.2, 2, 0, 0, Math.PI * 2);
          g.fill();
        }
      } else {
        const bend = 4 - 8 * Math.min(1, k / 0.85); // + smile … − frown
        g.beginPath();
        g.moveTo(cx - 5, my);
        g.quadraticCurveTo(cx, my + bend, cx + 5, my);
        g.stroke();
      }
      // Sweat: one drop from tense on, three at the top.
      const drops = r >= 0.85 ? 3 : r >= 0.6 ? 1 : 0;
      g.fillStyle = 'rgba(140,200,255,.9)';
      for (let i = 0; i < drops; i++) {
        const dx = cx + R0 - 2 + i * 5,
          dy = cy - R0 + 4 + i * 6 + ((t * 18 + i * 7) % 6);
        g.beginPath();
        g.moveTo(dx, dy - 4);
        g.quadraticCurveTo(dx + 3, dy + 1, dx, dy + 2.5);
        g.quadraticCurveTo(dx - 3, dy + 1, dx, dy - 4);
        g.fill();
      }
      g.fillStyle = '#dfe6ff';
      g.font = '600 12px system-ui, sans-serif';
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillText(mood, cx + R0 + 16 - shake, cy - 6);
      g.fillStyle = 'rgba(223,230,255,.6)';
      g.font = '500 10px system-ui, sans-serif';
      // 体能: what is left of the reserve, as a short bar (green → amber → red)
      const left = reserveAt(t),
        bx = cx + R0 + 16 - shake,
        by = cy + 6,
        bw = 52;
      g.fillText('体能', bx, by + 8.5);
      g.fillStyle = 'rgba(255,255,255,.12)';
      g.fillRect(bx + 24, by + 6, bw - 24, 5);
      g.fillStyle = left > 0.6 ? '#5fd38d' : left > 0.3 ? '#f2b84b' : '#ff6b6b';
      g.fillRect(bx + 24, by + 6, (bw - 24) * left, 5);
      g.restore();
    }
    /* Stamina bar, top left: simulated energy spent up to now against what the whole chart takes. */
    function staminaBar(t, w) {
      if (!spent || !spent.total) return;
      const i = Math.max(0, Math.min(spent.cum.length - 1, Math.floor((t - spent.from) / 0.1))),
        now = t < spent.from ? 0 : spent.cum[i] || 0,
        k = Math.min(1, now / spent.total),
        x = 12,
        y = 12,
        bw = Math.min(200, w * 0.32),
        bh = 8;
      g.save();
      g.fillStyle = 'rgba(10,12,20,.55)';
      g.fillRect(x - 6, y - 6, bw + 12, bh + 26);
      g.fillStyle = 'rgba(255,255,255,.12)';
      g.fillRect(x, y, bw, bh);
      const fill = g.createLinearGradient(x, 0, x + bw, 0);
      fill.addColorStop(0, '#5fe3a1');
      fill.addColorStop(0.6, '#f2c94c');
      fill.addColorStop(1, '#ff6b6b');
      g.fillStyle = fill;
      g.fillRect(x, y, bw * k, bh);
      g.fillStyle = '#dfe6ff';
      g.font = '600 11px system-ui, sans-serif';
      g.textAlign = 'left';
      g.textBaseline = 'top';
      g.fillText(`体力 ${Math.round(now)} / ${Math.round(spent.total)} moJ`, x, y + bh + 4);
      g.restore();
    }

    let yaw = 0,
      playing = false,
      speed = 1,
      clock = begin,
      started = 0,
      startClock = 0,
      frame = 0,
      dead = false,
      drag = null,
      zoom = 1,
      source = null;
    const pointers = new Map();
    /*
     * The song plays from its decoded buffer (sound = { ctx: AudioContext, buffer }), started at the chart
     * time like the editor does, and the picture follows the audio clock. An <audio> element is not used:
     * its seeking in MP3 is approximate, so after a jump on the progress bar the sound drifted off the notes.
     */
    const clockNow = () => (sound ? sound.ctx.currentTime : performance.now() / 1000);
    const now = () => (playing ? startClock + (clockNow() - started) * speed : clock);
    /* Camera behind and above the player, turning around the panel (drag sideways). */
    function project(p, w, h) {
      const target = [0, 1.0, 0.02],
        dist = 1.75,
        eye = [-Math.sin(yaw) * dist, 3.05, -Math.cos(yaw) * dist];
      const f = norm(sub(target, eye)),
        r = norm([f[2], 0, -f[0]]),
        up = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]],
        d = sub(p, eye),
        z = dot(d, f),
        scale = (Math.min(w, h * 1.4) * 2.05 * zoom) / Math.max(0.05, z);
      return [w / 2 + dot(d, r) * scale, h * 0.56 - dot(d, up) * scale, z, scale];
    }
    /* One texture triangle onto one screen triangle (affine; the panel is split finely enough). */
    function triangle(img, s0, s1, s2, t0, t1, t2) {
      const [x0, y0] = s0,
        [x1, y1] = s1,
        [x2, y2] = s2,
        [u0, v0] = t0,
        [u1, v1] = t1,
        [u2, v2] = t2,
        det = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0);
      if (Math.abs(det) < 1e-9) return;
      const a = ((x1 - x0) * (v2 - v0) - (x2 - x0) * (v1 - v0)) / det,
        b = ((y1 - y0) * (v2 - v0) - (y2 - y0) * (v1 - v0)) / det,
        c = ((x2 - x0) * (u1 - u0) - (x1 - x0) * (u2 - u0)) / det,
        d = ((y2 - y0) * (u1 - u0) - (y1 - y0) * (u2 - u0)) / det,
        e = x0 - a * u0 - c * v0,
        f = y0 - b * u0 - d * v0,
        mx = (x0 + x1 + x2) / 3,
        my = (y0 + y1 + y2) / 3,
        grow = (x, y) => {
          const dx = x - mx,
            dy = y - my,
            l = Math.hypot(dx, dy) || 1;
          return [x + (dx / l) * 0.6, y + (dy / l) * 0.6]; // hides the seams between triangles
        };
      g.save();
      g.beginPath();
      [grow(x0, y0), grow(x1, y1), grow(x2, y2)].forEach(([x, y], i) =>
        i ? g.lineTo(x, y) : g.moveTo(x, y),
      );
      g.closePath();
      g.clip();
      g.transform(a, b, c, d, e, f);
      g.drawImage(img, 0, 0, TEX, TEX);
      g.restore();
    }

    function draw() {
      if (dead || !g) return;
      const ratio = Math.min(2, root.devicePixelRatio || 1),
        w = canvas.clientWidth || 640,
        h = canvas.clientHeight || 360;
      if (canvas.width !== Math.round(w * ratio)) canvas.width = Math.round(w * ratio);
      if (canvas.height !== Math.round(h * ratio)) canvas.height = Math.round(h * ratio);
      const t = now();
      if (playing && t > last + 1.5) pause();
      texture(screenTex);
      picture(t, w, h, ratio);
      onTime(t);
      if (playing) frame = requestAnimationFrame(draw);
    }
    /* 6.21.4 演出视频: the picture at time t on another canvas, w × h units at `ratio` pixels each, seen from
       the given camera ({ yaw, zoom }, see `camera`). What is on screen is not touched. */
    function renderTo(target, t, { w, h, ratio = 1, camera = null }) {
      const mine = [g, yaw, zoom];
      texture(Math.min(w, h) * ratio >= 1000 ? 1.5 : Math.max(1, screenTex));
      g = target;
      if (camera) ({ yaw, zoom } = camera);
      try {
        picture(t, w, h, ratio);
      } finally {
        [g, yaw, zoom] = mine;
      }
    }
    function texture(k) {
      if (!tex || texRatio === k) return;
      texRatio = k;
      tex.width = tex.height = Math.round(TEX * k);
    }
    function picture(t, w, h, ratio) {
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      const P = (p) => project(p, w, h);
      g.clearRect(0, 0, w, h);
      const sky = g.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#0c0f18');
      sky.addColorStop(1, '#171b29');
      g.fillStyle = sky;
      g.fillRect(0, 0, w, h);

      const limbs = limbsAt(t),
        body = bodyAt(t, limbs),
        arms = armsAt(limbs, body, t),
        held = new Array(6).fill(false),
        contacts = []; // [lane, colour]
      for (const side of ['L', 'R']) {
        const { hand, arm } = limbs[side];
        if (hand.press) for (const l of hand.press) ((held[l] = true), contacts.push([l, COLORS[side][0]]));
        if (arm.pressing) for (const l of arm.lanes) ((held[l] = true), contacts.push([l, COLORS[side][1]]));
      }
      for (const part of [limbs.head, limbs.body, limbs.knee])
        if (part.pressing) for (const l of part.lanes) ((held[l] = true), contacts.push([l, COLORS.body[0]]));

      // The floor (y = 0) the player stands on: a faint grid and the two foot prints.
      g.lineWidth = 1;
      g.strokeStyle = 'rgba(120,140,200,.10)';
      const floorLine = (a, b) => {
        const pa = P(a),
          pb = P(b);
        if (pa[2] < 0.1 || pb[2] < 0.1) return;
        g.beginPath();
        g.moveTo(pa[0], pa[1]);
        g.lineTo(pb[0], pb[1]);
        g.stroke();
      };
      for (let x = -1.2; x <= 1.21; x += 0.3) floorLine([x, 0, -1.2], [x, 0, 0.9]);
      for (let z = -1.2; z <= 0.91; z += 0.3) floorLine([-1.2, 0, z], [1.2, 0, z]);
      // The floating panel: a faint plate, the light from its stand, then the preview texture.
      let corners;
      if (map) {
        const [x0, y0, x1, y1] = map.box,
          m = 0.06 * TEX;
        corners = [
          [x0 - m, y0 - m],
          [x1 + m, y0 - m],
          [x1 + m, y1 + m],
          [x0 - m, y1 + m],
        ];
      } else {
        const r = LANE_R * 1.45;
        corners = [
          [-r, r],
          [r, r],
          [r, -r],
          [-r, -r],
        ];
      }
      const corner3 = corners.map(([x, y]) => (map ? fromTex(x, y, -0.005) : plane(x, y, -0.005))),
        corner2 = corner3.map(P);
      const stand = P([0, 0.05, 0.25]),
        beam = g.createLinearGradient(stand[0], stand[1], stand[0], corner2[3][1]);
      beam.addColorStop(0, 'rgba(120,170,255,.22)');
      beam.addColorStop(1, 'rgba(120,170,255,0)');
      g.fillStyle = beam;
      g.beginPath();
      g.moveTo(stand[0] - 8, stand[1]);
      g.lineTo(corner2[3][0], corner2[3][1]);
      g.lineTo(corner2[2][0], corner2[2][1]);
      g.lineTo(stand[0] + 8, stand[1]);
      g.closePath();
      g.fill();
      g.beginPath();
      g.ellipse(stand[0], stand[1], 30, 7, 0, 0, Math.PI * 2);
      g.fillStyle = 'rgba(120,170,255,.25)';
      g.fill();
      g.beginPath();
      corner2.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      g.fillStyle = 'rgba(70,110,200,.10)';
      g.fill();
      g.save();
      g.shadowColor = 'rgba(130,190,255,.8)';
      g.shadowBlur = 14;
      g.strokeStyle = 'rgba(150,200,255,.55)';
      g.lineWidth = 1.5;
      g.stroke();
      g.restore();
      if (map) {
        tg.setTransform(texRatio, 0, 0, texRatio, 0, 0);
        tg.clearRect(0, 0, TEX, TEX);
        tg.setTransform(texRatio * ZOOM_TEX, 0, 0, texRatio * ZOOM_TEX, texRatio * shift, texRatio * shift);
        try {
          panel.paint(tg, TEX, TEX, t, held, marks);
        } catch {}
        const [x0, y0] = corners[0],
          [x1, y1] = corners[2],
          N = 8,
          grid = [];
        for (let j = 0; j <= N; j++)
          for (let i = 0; i <= N; i++) {
            const x = x0 + ((x1 - x0) * i) / N,
              y = y0 + ((y1 - y0) * j) / N;
            grid.push({ s: P(fromTex(x, y)), t: [x, y] });
          }
        g.globalAlpha = 0.94;
        for (let j = 0; j < N; j++)
          for (let i = 0; i < N; i++) {
            const a = grid[j * (N + 1) + i],
              b = grid[j * (N + 1) + i + 1],
              c = grid[(j + 1) * (N + 1) + i],
              d = grid[(j + 1) * (N + 1) + i + 1];
            triangle(tex, a.s, b.s, d.s, a.t, b.t, d.t);
            triangle(tex, a.s, d.s, c.s, a.t, d.t, c.t);
          }
        g.globalAlpha = 1;
      } else {
        LANES.forEach((p, lane) => {
          const q = P(p);
          g.beginPath();
          g.arc(q[0], q[1], q[3] * 0.08, 0, Math.PI * 2);
          g.fillStyle = held[lane] ? '#c0a0ff' : '#323a52';
          g.fill();
          g.fillStyle = held[lane] ? '#1a102b' : '#8d97b8';
          g.font = `600 ${Math.max(10, q[3] * 0.06)}px system-ui, sans-serif`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText(String(lane + 1), q[0], q[1]);
        });
      }
      // A soft ring in the limb's colour where it touches.
      for (const [lane, color] of contacts) {
        const q = P(laneAt(lane, 0.004));
        g.beginPath();
        g.arc(q[0], q[1], q[3] * 0.05, 0, Math.PI * 2);
        g.strokeStyle = color;
        g.lineWidth = 3;
        g.stroke();
      }
      // Coming notes that are not for a hand: a dashed ring closing in on the contact point.
      for (const n of report.notes) {
        const dt = n.t - t;
        if (dt < 0 || dt > 0.6 || n.limb.length === 1) continue;
        const q = P(laneAt(n.lane ?? n.key - 1, 0.004)),
          side = n.limb === 'LE' ? 'L' : n.limb === 'RE' ? 'R' : 'body'; // head, body, knee: purple
        g.beginPath();
        g.arc(q[0], q[1], q[3] * (0.05 + dt * 0.18), 0, Math.PI * 2);
        g.strokeStyle = COLORS[side][0];
        g.globalAlpha = 1 - dt / 0.6;
        g.lineWidth = 2.5;
        g.setLineDash([5, 4]);
        g.stroke();
        g.setLineDash([]);
        g.globalAlpha = 1;
      }

      const items = []; // [depth, paint]
      const segment = (a, b, width, color, edge) => {
        const pa = P(a),
          pb = P(b);
        items.push([
          (pa[2] + pb[2]) / 2,
          () => {
            g.lineCap = 'round';
            g.strokeStyle = edge;
            g.lineWidth = width * ((pa[3] + pb[3]) / 2) + 2;
            g.beginPath();
            g.moveTo(pa[0], pa[1]);
            g.lineTo(pb[0], pb[1]);
            g.stroke();
            g.strokeStyle = color;
            g.lineWidth = width * ((pa[3] + pb[3]) / 2);
            g.stroke();
          },
        ]);
      };
      const joint = (p, r, color, ring = null) => {
        const q = P(p);
        items.push([
          q[2] - 0.001,
          () => {
            g.beginPath();
            g.arc(q[0], q[1], Math.max(2, r * q[3]), 0, Math.PI * 2);
            g.fillStyle = color;
            g.fill();
            if (ring) {
              g.strokeStyle = ring;
              g.lineWidth = 2;
              g.stroke();
            }
          },
        ]);
      };
      // Legs: feet on the floor; the thighs follow the hips when the player leans or bends.
      {
        for (const side of [-1, 1]) {
          const leg = body.legs[side],
            raised = side === (limbs.knee.on > 0 ? (limbs.knee.lanes[0] === 2 ? -1 : 1) : 0);
          // 6.18.0: the legs in the arms' colours (left leg left arm's), a little dimmer
          const [, mid, dark] = COLORS[side < 0 ? 'L' : 'R'];
          segment(leg.top, leg.knee, 0.075, alpha(mid, 0.75), alpha(dark, 0.75));
          segment(leg.knee, leg.foot, 0.06, alpha(mid, 0.65), alpha(dark, 0.65));
          joint(
            leg.knee,
            0.045,
            raised && limbs.knee.pressing ? 'rgba(201,162,255,.9)' : 'rgba(64,69,94,.6)',
            raised ? COLORS.body[0] : null,
          );
        }
      }
      // Torso, shoulders, neck and head (all bones keep their length).
      // Half transparent, so the notes behind stay readable.
      segment(body.hip, body.neck, 0.15, 'rgba(46,51,70,.5)', 'rgba(22,25,36,.5)');
      segment(body.S.L, body.S.R, 0.065, 'rgba(58,64,88,.65)', 'rgba(22,25,36,.65)');
      segment(
        body.neck,
        add(body.neck, mul(body.dir, NECK)),
        0.045,
        'rgba(58,64,88,.6)',
        'rgba(22,25,36,.6)',
      );
      const headOn = limbs.head.pressing;
      joint(
        body.head,
        HEAD_R,
        headOn ? 'rgba(90,80,130,.85)' : 'rgba(64,69,94,.55)',
        headOn ? COLORS.body[0] : 'rgba(34,38,58,.6)',
      );
      if (usesBody && limbs.body.on > 0) {
        const belly = add(add(body.hip, mul(body.dir, SPINE * 0.3)), [0, 0, 0.12]),
          q = P(belly);
        items.push([
          q[2] - 0.01,
          () => {
            const r = q[3] * 0.16,
              glow = g.createRadialGradient(q[0], q[1], 0, q[0], q[1], r);
            glow.addColorStop(0, `rgba(201,162,255,${0.7 * limbs.body.on})`);
            glow.addColorStop(1, 'rgba(201,162,255,0)');
            g.fillStyle = glow;
            g.fillRect(q[0] - r, q[1] - r, r * 2, r * 2);
          },
        ]);
      }
      for (const side of ['L', 'R']) {
        const [bright, mid, dark] = COLORS[side],
          { hand, arm, down } = limbs[side],
          s = body.S[side],
          { elbow, wrist } = arms[side];
        joint(s, 0.045, dark, mid);
        segment(s, elbow, 0.06, mid, dark);
        segment(elbow, wrist, 0.05, bright, mid);
        joint(elbow, 0.04, dark, bright);
        // Elbow contact pad: only while the forearm is (nearly) down.
        if (down && arm.on > 0.05) {
          const padEnd = lerp(elbow, wrist, 0.4),
            a = P(elbow),
            b = P(padEnd);
          items.push([
            Math.min(a[2], b[2]) - 0.002,
            () => {
              g.lineCap = 'round';
              g.strokeStyle = arm.pressing ? '#ffffff' : bright;
              g.globalAlpha = 0.35 + 0.65 * arm.on;
              g.lineWidth = 0.075 * ((a[3] + b[3]) / 2);
              g.beginPath();
              g.moveTo(a[0], a[1]);
              g.lineTo(b[0], b[1]);
              g.stroke();
              g.strokeStyle = mid;
              g.lineWidth = 0.042 * ((a[3] + b[3]) / 2);
              g.stroke();
              g.globalAlpha = 1;
            },
          ]);
        }
        // Gripper: a small two-colour claw.
        const tip = add(wrist, mul(NORMAL, -0.025));
        segment(wrist, tip, 0.045, hand.press ? '#ffffff' : bright, dark);
        joint(wrist, 0.035, mid, hand.press ? '#ffffff' : bright);
      }
      items.sort((a, b) => b[0] - a[0]);
      for (const [, paint] of items) paint();
      staminaBar(t, w);
      powerChart(t, w);
      face(t);
    }
    function play() {
      if (playing) return;
      if (clock >= last + 1) clock = begin;
      playing = true;
      startClock = clock;
      if (sound) {
        sound.ctx.resume?.().catch?.(() => {});
        const at = sound.ctx.currentTime + 0.03;
        started = at;
        try {
          source = sound.ctx.createBufferSource();
          source.buffer = sound.buffer;
          source.playbackRate.value = speed;
          source.connect(mainOut());
          // Before the song starts (negative time) wait; otherwise start inside the buffer.
          source.start(at + Math.max(0, -clock) / speed, Math.max(0, clock));
        } catch {
          source = null;
        }
        startAnswers(at);
      } else started = clockNow();
      frame = requestAnimationFrame(draw);
    }
    let mainGain = null;
    function mainOut() {
      if (!mainGain) {
        mainGain = sound.ctx.createGain();
        mainGain.gain.value = Math.max(0, Math.min(1, volume / 100));
        mainGain.connect(sound.ctx.destination);
      }
      return mainGain;
    }
    /* 正解音 and 节拍音 on the song's own clock (6.21.1: their own volumes, not the music's). */
    const channels = [
      answer && {
        ...answer,
        times:
          answer.times ||
          [...new Set(report.notes.map((n) => Math.round(n.t * 1000) / 1000))]
            .sort((a, b) => a - b)
            .map((time) => ({ time })),
      },
      metronome,
    ].filter((c) => c?.prefs?.enabled && c.prefs.volume > 0 && c.times?.length);
    let sfxGain = null;
    const sfxOut = () => {
      if (!sfxGain) {
        sfxGain = sound.ctx.createGain();
        sfxGain.connect(sound.ctx.destination);
      }
      return sfxGain;
    };
    const Voice = () => root.DCBeatSound?.Player;
    async function channelBuffer(c) {
      const Player = Voice();
      if (!sound || !Player) return null;
      c.player ||= new Player({ audio: () => sound.ctx, output: sfxOut });
      c.player.setRecord(c.record || null);
      return c.player.prepare(c.prefs).catch(() => c.player.prepare({ type: 'wood' }));
    }
    function startAnswers(at) {
      for (const c of channels)
        (async () => {
          try {
            const buffer = await channelBuffer(c),
              from = clock;
            if (!buffer || !playing || dead || startClock !== from) return; // paused or jumped meanwhile
            // (times before 0 — the count-in — are scheduled on the same clock as the rest)
            c.player.start(null, c.prefs, {
              epoch: at,
              position: from,
              rate: speed,
              buffer,
              times: c.times,
            });
          } catch {}
        })();
    }
    /* 6.21.4 演出视频: the sound from `from` to `to` (chart seconds) as one buffer: the song with 正解音 and
       节拍音, at the volumes set, as it is heard while playing at 1×. */
    async function soundtrack(from, to, rate = 48000) {
      const Offline = root.OfflineAudioContext || root.webkitOfflineAudioContext;
      if (!Offline) return null;
      if (!sound && !channels.length) return null;
      const ctx = new Offline(2, Math.max(1, Math.ceil((to - from) * rate)), rate),
        add = (buffer, when, gain, offset = 0) => {
          const node = ctx.createBufferSource(),
            level = ctx.createGain();
          node.buffer = buffer;
          level.gain.value = gain;
          node.connect(level);
          level.connect(ctx.destination);
          node.start(Math.max(0, when), offset);
        };
      if (sound && to > 0 && from < sound.buffer.duration)
        add(sound.buffer, -from, Math.max(0, Math.min(1, volume / 100)), Math.max(0, from));
      for (const c of channels) {
        const buffer = await channelBuffer(c),
          late = root.DCBeatSound.delay(c.prefs) / 1000;
        if (buffer)
          for (const { time } of c.times) {
            const when = time - from - late;
            if (when >= 0 && time < to) add(buffer, when, c.prefs.volume / 100);
          }
      }
      return ctx.startRendering();
    }
    /*
     * 6.18.19 准备: everything the first seconds of playing would otherwise work out between frames — the
     * planned making way, the simulated effort (power curve, stamina, faces), the 正解音 sound and a first
     * picture — done before playing is allowed. Doing it while playing made the opening stutter.
     * progress(share 0–1, what) reports along the way.
     */
    let prepared = null;
    function prepare(progress = () => {}) {
      prepared ||= (async () => {
        const tick = () => new Promise((done) => setTimeout(done, 0));
        progress(0, '规划动作');
        await tick();
        planOf();
        progress(0.08, '模拟体力');
        await tick();
        const x = await effort(1 / 60, (k) => progress(0.08 + 0.8 * k, '模拟体力'));
        if (dead) return null;
        progress(0.9, '体力与功率曲线');
        await tick();
        fatigueOf();
        powerOf();
        progress(0.95, '正解音');
        for (const c of channels)
          try {
            await channelBuffer(c);
          } catch {}
        if (dead) return null;
        // the skin's pictures, then a few frames over the opening notes (pictures decoded and effects made
        // the first time they are drawn)
        progress(0.97, '载入皮肤');
        try {
          await panel?.prepare?.();
        } catch {}
        // (6.18.21: into the hidden texture only — drawn on the stage, the robot flashed other poses)
        const times = [...new Set(report.notes.slice(0, 40).map((n) => n.t))].slice(0, 12);
        if (map)
          for (const t of times) {
            if (dead) return null;
            try {
              tg.setTransform(
                texRatio * ZOOM_TEX,
                0,
                0,
                texRatio * ZOOM_TEX,
                texRatio * shift,
                texRatio * shift,
              );
              panel.paint(tg, TEX, TEX, t + 0.05, new Array(6).fill(false), marks);
            } catch {}
            await tick();
          }
        draw();
        progress(1, '准备完成');
        return x;
      })();
      return prepared;
    }
    function pause() {
      if (!playing) return;
      clock = now();
      playing = false;
      stopSound();
      cancelAnimationFrame(frame);
      draw();
    }
    function seek(t) {
      const was = playing;
      if (was) pause();
      clock = Math.max(begin, t);
      if (was) play();
      else draw();
    }
    function stopSound() {
      for (const c of channels) c.player?.stop();
      try {
        source?.stop();
        source?.disconnect();
      } catch {}
      source = null;
    }
    /* One finger (or the mouse) turns the view; two fingers pinch to zoom; the wheel zooms too. */
    const setZoom = (z) => {
      zoom = Math.max(0.6, Math.min(2.6, z));
      if (!playing) draw();
    };
    const spread = () => {
      const [a, b] = [...pointers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y) || 1;
    };
    canvas.style && (canvas.style.touchAction = 'none');
    canvas.onpointerdown = (e) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      canvas.setPointerCapture?.(e.pointerId);
      drag = pointers.size === 2 ? { pinch: spread(), zoom } : { x: e.clientX, yaw };
    };
    canvas.onpointermove = (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!drag) return;
      if (drag.pinch && pointers.size === 2) return setZoom(drag.zoom * (spread() / drag.pinch));
      if (drag.pinch) return;
      yaw = Math.max(-1.1, Math.min(1.1, drag.yaw + (e.clientX - drag.x) / 240));
      if (!playing) draw();
    };
    canvas.onpointerup = canvas.onpointercancel = (e) => {
      pointers.delete(e.pointerId);
      const rest = [...pointers.values()][0];
      drag = rest ? { x: rest.x, yaw } : null;
    };
    canvas.onwheel = (e) => {
      e.preventDefault?.();
      setZoom(zoom * Math.exp(-e.deltaY * 0.0015));
    };
    canvas.ondblclick = () => {
      yaw = 0;
      setZoom(1);
    };
    draw();
    return {
      play,
      pause,
      seek,
      draw,
      prepare,
      renderTo,
      soundtrack,
      get camera() {
        return { yaw, zoom };
      },
      /** Where playing from the start begins (two beats before the first note when `lead` is given). */
      get begin() {
        return begin;
      },
      /** The pose at time t, for checks: bone lengths, head and lanes. */
      pose(t) {
        const limbs = limbsAt(t);
        const body = bodyAt(t, limbs);
        return {
          limbs,
          body,
          arms: armsAt(limbs, body, t),
          lanes: LANES,
          textured: !!map,
        };
      },
      /** 6.18.0 表情 (6.18.2: from tiredness): the level at t, the face for it, and the reserve left (0–1). */
      mood(t) {
        const r = effortLevel(t);
        return { level: r, name: MOODS.find(([top]) => r < top)[1], reserve: reserveAt(t) };
      },
      /** Simulated effort over the chart (moJ, moW); see `effort`. */
      effort,
      get playing() {
        return playing;
      },
      get time() {
        return now();
      },
      get zoom() {
        return zoom;
      },
      setZoom,
      get duration() {
        return last + 1;
      },
      setSpeed(v) {
        const was = playing;
        if (was) pause();
        speed = v;
        if (was) play();
      },
      destroy() {
        dead = true;
        playing = false;
        cancelAnimationFrame(frame);
        stopSound();
      },
    };
  }
  root.DCHandsStage = { create, tracks, SCHEMES, UPPER, FORE, SPINE, NECK, HEAD_R, THIGH, SHIN, ease };
})(typeof window === 'undefined' ? globalThis : window);
