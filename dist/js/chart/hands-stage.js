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
 * Time is chart time in seconds (DCCore.beatToTime), so an <audio> element of the song can drive it.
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
    NORMAL = [0, -Math.sin(TILT), -Math.cos(TILT)]; // towards the player
  /* Two schemes (设置 → 预览画面 → 机械臂配色): bright, mid, dark per arm. */
  const SCHEMES = {
    'cyan-orange': {
      L: ['#5fd4ff', '#1f7fae', '#0c3f5c'],
      R: ['#ffad5c', '#c4681c', '#5e2f08'],
      names: ['青色', '橙色'],
    },
    'blue-red': {
      L: ['#6f9bff', '#2f5bd0', '#112a66'],
      R: ['#ff6b7c', '#c8303f', '#5e0d17'],
      names: ['蓝色', '红色'],
    },
  };
  const BODY = ['#c9a2ff', '#7d55c7'];
  /* The player, in metres: x right, y up, z into the machine. */
  const HIP = [0, 0.6, -0.5],
    SPINE = 0.55, // hip → base of the neck
    NECK = 0.12,
    HEAD_R = 0.1,
    SHOULDER_W = 0.21,
    UPPER = 0.32,
    FORE = 0.38, // elbow → finger tip
    REACH = (UPPER + FORE) * 0.985,
    SHRUG = 0.05,
    HIP_MAX = 0.3,
    HOLD_MIN = 0.07,
    TRAVEL = 0.22,
    EASE = 0.25; // seconds to put a forearm, the head or the body down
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
  function len(a) {
    return Math.hypot(a[0], a[1], a[2]);
  }
  function norm(a) {
    const l = len(a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  }
  function lerp(a, b, k) {
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  }
  const ease = (k) => k * k * (3 - 2 * k),
    clampLen = (v, max) => (len(v) > max ? mul(norm(v), max) : v);
  /* A point of the panel plane: (u, v) metres from its centre, lifted towards the player. */
  function plane(u, v, lift = 0) {
    return add(add(add(CENTER, mul(AXIS_U, u)), mul(AXIS_V, v)), mul(NORMAL, lift));
  }

  /* Events per limb from a report: { t, end (≥ t + HOLD_MIN), lanes }. Notes of one limb at one time merge. */
  function tracks(report) {
    const out = { L: [], R: [], LE: [], RE: [], B: [], H: [] };
    for (const n of report.notes) {
      const list = out[n.limb];
      if (!list) continue;
      const lane = n.lane ?? n.key - 1,
        last = list.at(-1);
      if (last && Math.abs(last.t - n.t) < 1e-6) {
        if (!last.lanes.includes(lane)) last.lanes.push(lane);
        last.end = Math.max(last.end, n.end ?? n.t, n.t + HOLD_MIN);
      } else list.push({ t: n.t, end: Math.max(n.end ?? n.t, n.t + HOLD_MIN), lanes: [lane] });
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
  function downAt(list, t) {
    const i = at(list, t),
      e = list[i],
      n = list[i + 1];
    if (e && t <= e.end) return { on: 1, lanes: e.lanes, pressing: true };
    if (n && n.t - t < EASE) return { on: ease(1 - (n.t - t) / EASE), lanes: n.lanes };
    if (e && t - e.end < EASE) return { on: ease(1 - (t - e.end) / EASE), lanes: e.lanes };
    return { on: 0, lanes: null };
  }

  function create(canvas, { report, audio = null, colors = 'cyan-orange', panel = null, onTime = () => {} }) {
    const COLORS = { ...(SCHEMES[colors] || SCHEMES['cyan-orange']), body: BODY },
      g = canvas.getContext('2d'),
      tr = tracks(report),
      usesBody = tr.B.length > 0,
      usesHead = tr.H.length > 0,
      usesElbow = { L: tr.LE.length > 0, R: tr.RE.length > 0 },
      last = report.notes.reduce((m, n) => Math.max(m, n.end ?? n.t, n.t), 0),
      first = report.notes.length ? report.notes[0].t : 0;

    /* The texture and where its pixels sit on the plane. */
    const TEX = 560,
      texRatio = Math.min(2, root.devicePixelRatio || 1),
      tex = panel && root.document ? root.document.createElement('canvas') : null,
      tg = tex?.getContext('2d') || null;
    let map = null; // { cx, cy, k (px per metre), box }
    if (tex && tg) {
      tex.width = tex.height = Math.round(TEX * texRatio);
      try {
        const lanes = panel.lanes(TEX, TEX),
          cx = lanes.reduce((s, p) => s + p[0], 0) / 6,
          cy = lanes.reduce((s, p) => s + p[1], 0) / 6,
          r = lanes.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / 6;
        if (r > 1) map = { cx, cy, k: r / LANE_R, box: panel.bounds(TEX, TEX), lanes };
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

    /* Where a hand is at time t: pressing, or lifted between two presses on a short arc. */
    function handAt(list, t, home) {
      const i = at(list, t),
        e = list[i],
        n = list[i + 1];
      if (e && t <= e.end) return { pos: add(middle(e.lanes), mul(NORMAL, 0.015)), press: e.lanes };
      const from = e ? middle(e.lanes) : LANES[home],
        to = n ? middle(n.lanes) : from,
        free = e ? e.end : -Infinity,
        span = n ? Math.min(TRAVEL, n.t - free) : 0,
        k = n && n.t - t < span ? ease(1 - (n.t - t) / span) : 0,
        lift = 0.06 + 0.1 * Math.sin(Math.PI * k) * Math.min(1, len(sub(to, from)) / 0.4);
      return {
        pos: add(lerp(from, to, k), mul(NORMAL, k > 0.97 ? 0.015 + (1 - k) * 1.5 : lift)),
        press: null,
      };
    }

    /*
     * A forearm lying on the panel: the elbow end and the hand end.
     *  - with the hand on a neighbouring lane: the forearm runs from beyond its lane to the hand's lane;
     *  - on two lanes: it lies across both, the hand lifted past the second;
     *  - otherwise the hand rests a forearm's length towards the panel centre.
     */
    function forearmDown(lanes, hand) {
      if (lanes.length > 1) {
        const [a, b] = lanes.map((l) => LANES[l]),
          dir = toward(a, b),
          mid = lerp(a, b, 0.5),
          half = len(sub(b, a)) / 2;
        const end = add(mid, mul(dir, half + 0.02));
        return {
          elbow: add(add(end, mul(dir, -FORE)), mul(NORMAL, 0.03)),
          hand: add(end, mul(NORMAL, 0.05)),
        };
      }
      const k = LANES[lanes[0]];
      if (hand.press) {
        const target = middle(hand.press),
          dir = toward(k, target),
          reach = len(sub(target, k));
        return {
          elbow: add(add(k, mul(dir, -Math.max(0.05, FORE - reach))), mul(NORMAL, 0.03)),
          hand: hand.pos,
        };
      }
      const dir = toward(k, CENTER),
        elbow = add(add(k, mul(dir, -0.05)), mul(NORMAL, 0.03));
      return { elbow, hand: add(add(elbow, mul(dir, FORE)), mul(NORMAL, 0.04)) };
    }

    /* Limb states at time t. */
    function limbsAt(t) {
      const out = {};
      for (const side of ['L', 'R']) {
        const hand = handAt(tr[side], t, homeOf[side]),
          arm = usesElbow[side] ? downAt(tr[side + 'E'], t) : { on: 0 },
          down = arm.on > 0 ? forearmDown(arm.lanes, hand) : null;
        out[side] = { hand, arm, down };
      }
      out.head = usesHead ? downAt(tr.H, t) : { on: 0 };
      out.body = usesBody ? downAt(tr.B, t) : { on: 0 };
      return out;
    }

    /*
     * The body for these limb states. Start from a standing pose swayed a little towards where the hands
     * are (averaged over half a second, so it does not jitter on fast notes); bring the head or the belly
     * onto their lane by bending at the hips and shifting the hips; then, for each arm that cannot reach,
     * shrug its shoulder (≤ SHRUG) and lean the chest the rest of the way.
     */
    function bodyAt(t, limbs) {
      let sway = [0, 0, 0];
      for (const dt of [-0.3, -0.15, 0, 0.15]) {
        const s = limbsAt(t + dt);
        sway = add(sway, mul(sub(lerp(s.L.hand.pos, s.R.hand.pos, 0.5), CENTER), 0.25));
      }
      let hip = HIP.slice(),
        dir = norm(add(SPINE_REST, [sway[0] * 0.35, 0, Math.max(0, sway[1]) * 0.2]));
      const reachTo = (point, length, k) => {
        // Bend from the hips so that hip + dir × length lands on point; shift the hips for what is left.
        const gap = len(sub(point, hip)) - length,
          shift = clampLen(mul(norm(sub(point, hip)), gap), HIP_MAX);
        hip = add(hip, mul(shift, k));
        dir = norm(lerp(dir, norm(sub(point, hip)), k));
      };
      const head = limbs.head;
      if (head.on > 0) reachTo(add(middle(head.lanes), mul(NORMAL, HEAD_R)), SPINE + NECK + HEAD_R, head.on);
      const belly = limbs.body;
      if (belly.on > 0) {
        // The belly sits a quarter up the spine and 12 cm in front of it.
        const target = add(middle(belly.lanes), mul(NORMAL, 0.03)),
          now = add(add(hip, mul(dir, SPINE * 0.3)), [0, 0, 0.12]);
        hip = add(hip, mul(clampLen(sub(target, now), HIP_MAX), belly.on));
      }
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
          const { hand, arm, down } = limbs[side],
            // With the forearm down, the elbow (one upper arm away) is what must be reached.
            target = arm.on > 0.5 ? down.elbow : hand.pos,
            range = arm.on > 0.5 ? UPPER : REACH,
            d = sub(target, S[side]),
            gap = len(d) - range;
          if (pass === 0 && arm.on <= 0.5)
            shrug[side] = mul(norm(d), Math.min(SHRUG, 0.02 + Math.max(0, gap)));
          if (gap > 0 || arm.on > 0.5) move = add(move, mul(norm(d), gap * (arm.on > 0.5 ? arm.on : 1)));
        }
        if (len(move) < 1e-4) break;
        const goal = add(neck, move),
          bend = norm(sub(goal, hip));
        dir = bend;
        hip = add(hip, clampLen(sub(goal, add(hip, mul(bend, SPINE))), 0.12));
        if (len(sub(hip, HIP)) > HIP_MAX) hip = add(HIP, clampLen(sub(hip, HIP), HIP_MAX));
      }
      // The head on the panel wins over the arms: bring it back onto its lane if they pulled it away.
      if (head.on > 0) reachTo(add(middle(head.lanes), mul(NORMAL, HEAD_R)), SPINE + NECK + HEAD_R, head.on);
      // What is still missing, the shoulders make up (they move a few centimetres in every direction).
      const before = parts();
      for (const side of ['L', 'R']) {
        const { hand, arm, down } = limbs[side],
          elbowDown = arm.on > 0.5,
          d = sub(elbowDown ? down.elbow : hand.pos, before.S[side]),
          gap = len(d) - (elbowDown ? UPPER : REACH);
        if (elbowDown || gap > 0)
          shrug[side] = add(shrug[side], mul(norm(d), Math.max(-SHRUG, Math.min(SHRUG, gap))));
      }
      const { neck, S } = parts();
      return { hip, dir, neck, S, head: add(neck, mul(dir, NECK + HEAD_R)) };
    }

    /* Two-bone IK: the elbow for a hand at `target`, bending down and outwards. Bones keep their length. */
    function armIK(side, s, target) {
      let d = sub(target, s),
        dist = len(d);
      if (dist > REACH) {
        target = add(s, mul(d, REACH / dist));
        d = sub(target, s);
        dist = REACH;
      }
      const u = norm(d),
        pole = [side === 'L' ? -0.5 : 0.5, -0.7, -0.2],
        v = norm(sub(pole, mul(u, dot(pole, u)))),
        cos = Math.max(-1, Math.min(1, (UPPER * UPPER + dist * dist - FORE * FORE) / (2 * UPPER * dist))),
        sin = Math.sqrt(1 - cos * cos);
      return { elbow: add(s, add(mul(u, UPPER * cos), mul(v, UPPER * sin))), hand: target };
    }

    let yaw = 0,
      playing = false,
      speed = 1,
      clock = Math.max(0, first - 1.5),
      started = 0,
      startClock = 0,
      frame = 0,
      dead = false,
      drag = null;
    const now = () => {
      if (!playing) return clock;
      if (audio && !audio.paused && speed === audio.playbackRate) return audio.currentTime;
      return startClock + ((performance.now() - started) / 1000) * speed;
    };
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
        scale = (Math.min(w, h * 1.4) * 1.68) / Math.max(0.05, z);
      return [w / 2 + dot(d, r) * scale, h * 0.5 - dot(d, up) * scale, z, scale];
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
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      const t = now();
      if (playing && t > last + 1.5) pause();
      const P = (p) => project(p, w, h);
      g.clearRect(0, 0, w, h);
      const sky = g.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#0c0f18');
      sky.addColorStop(1, '#171b29');
      g.fillStyle = sky;
      g.fillRect(0, 0, w, h);

      const limbs = limbsAt(t),
        body = bodyAt(t, limbs),
        held = new Array(6).fill(false),
        contacts = []; // [lane, colour]
      for (const side of ['L', 'R']) {
        const { hand, arm } = limbs[side];
        if (hand.press) for (const l of hand.press) ((held[l] = true), contacts.push([l, COLORS[side][0]]));
        if (arm.pressing) for (const l of arm.lanes) ((held[l] = true), contacts.push([l, COLORS[side][1]]));
      }
      for (const part of [limbs.head, limbs.body])
        if (part.pressing) for (const l of part.lanes) ((held[l] = true), contacts.push([l, COLORS.body[0]]));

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
        try {
          panel.paint(tg, TEX, TEX, t, held);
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
          side = n.limb === 'LE' ? 'L' : n.limb === 'RE' ? 'R' : 'body';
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
          ik = armIK(side, s, hand.pos);
        let elbow = ik.elbow,
          wrist = ik.hand;
        if (down) {
          elbow = lerp(ik.elbow, down.elbow, arm.on);
          wrist = lerp(ik.hand, down.hand, arm.on);
        }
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
      onTime(t);
      if (playing) frame = requestAnimationFrame(draw);
    }
    function play() {
      if (playing) return;
      if (clock >= last + 1) clock = Math.max(0, first - 1);
      playing = true;
      startClock = clock;
      started = performance.now();
      if (audio) {
        try {
          audio.currentTime = Math.max(0, clock);
          audio.playbackRate = speed;
          audio.play().catch(() => {});
        } catch {}
      }
      frame = requestAnimationFrame(draw);
    }
    function pause() {
      if (!playing) return;
      clock = now();
      playing = false;
      audio?.pause();
      cancelAnimationFrame(frame);
      draw();
    }
    function seek(t) {
      const was = playing;
      if (was) pause();
      clock = Math.max(0, t);
      if (was) play();
      else draw();
    }
    canvas.onpointerdown = (e) => {
      drag = { x: e.clientX, yaw };
      canvas.setPointerCapture?.(e.pointerId);
    };
    canvas.onpointermove = (e) => {
      if (!drag) return;
      yaw = Math.max(-1.1, Math.min(1.1, drag.yaw + (e.clientX - drag.x) / 240));
      if (!playing) draw();
    };
    canvas.onpointerup = canvas.onpointercancel = () => (drag = null);
    draw();
    return {
      play,
      pause,
      seek,
      draw,
      /** The pose at time t, for checks: bone lengths, head and lanes. */
      pose(t) {
        const limbs = limbsAt(t);
        return { limbs, body: bodyAt(t, limbs), lanes: LANES, textured: !!map };
      },
      get playing() {
        return playing;
      },
      get time() {
        return now();
      },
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
        audio?.pause();
      },
    };
  }
  root.DCHandsStage = { create, tracks, SCHEMES, UPPER, FORE, SPINE, NECK, HEAD_R };
})(typeof window === 'undefined' ? globalThis : window);
