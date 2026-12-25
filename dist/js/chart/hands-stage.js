/*
 * 6.17.0 玩法分析 · 3D 演出. Written for DanceCube Studio (not taken from any other client): a two-colour
 * robot arm pair (left cyan, right orange) plays a 手序分析 report on the six keys.
 *
 * Plain canvas 2D with our own perspective projection, so it runs where WebGL does not.
 *   - Keys 1–6 sit on a panel leaning back 25°, as on the machine (1 upper left … 6 lower right).
 *   - Each arm is shoulder → elbow → hand. The hand reaches a key by two-bone IK; between presses it lifts
 *     off the panel and travels on an arc, starting at most 0.22 s before the next press.
 *   - 肘 (LE / RE): the forearm lies on the panel; a contact pad near the elbow covers the pressed key(s)
 *     and lights up. It is drawn only around the time it is used (most charts never show it).
 *   - 头 (H) and 身体 (B) appear only in charts that use them. The head leans onto key 1 or 4; the body has
 *     no clear contact surface on a real machine (players push with the belly), so a soft glow on key
 *     3 or 6 shows it.
 * Time is chart time in seconds (DCCore.beatToTime), so an <audio> element of the song can drive it.
 */
(function (root) {
  'use strict';
  const HEX = {
    1: [-0.5, 0.866],
    2: [-1, 0],
    3: [-0.5, -0.866],
    4: [0.5, 0.866],
    5: [1, 0],
    6: [0.5, -0.866],
  };
  const TILT = (25 * Math.PI) / 180,
    RADIUS = 0.42,
    CENTER = [0, 1.1, 0],
    NORMAL = norm([0, -Math.sin(TILT), -Math.cos(TILT)]); // towards the player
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
  let COLORS = { ...SCHEMES['cyan-orange'], body: BODY };
  const SHOULDER = { L: [-0.34, 0.92, -0.66], R: [0.34, 0.92, -0.66] },
    UPPER = 0.56,
    FORE = 0.56,
    HOLD_MIN = 0.07,
    TRAVEL = 0.22;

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
  const ease = (k) => k * k * (3 - 2 * k);
  /* A point of the panel: (u, v) in hexagon units. */
  function panel(u, v, lift = 0) {
    const p = [
      CENTER[0] + u * RADIUS,
      CENTER[1] + v * RADIUS * Math.cos(TILT),
      CENTER[2] + v * RADIUS * Math.sin(TILT),
    ];
    return add(p, mul(NORMAL, lift));
  }
  const keyAt = (k, lift = 0) => panel(HEX[k][0], HEX[k][1], lift);

  /* Two-bone IK: the elbow for a hand at `target`, bending down and outwards. */
  function elbowFor(side, target) {
    const s = SHOULDER[side],
      reach = (UPPER + FORE) * 0.985;
    let d = sub(target, s),
      dist = len(d);
    if (dist > reach) {
      target = add(s, mul(d, reach / dist));
      d = sub(target, s);
      dist = reach;
    }
    const u = norm(d),
      pole = sub(add(s, [side === 'L' ? -0.35 : 0.35, -0.55, -0.15]), s),
      v = norm(sub(pole, mul(u, dot(pole, u)))),
      cos = Math.max(-1, Math.min(1, (UPPER * UPPER + dist * dist - FORE * FORE) / (2 * UPPER * dist))),
      sin = Math.sqrt(1 - cos * cos);
    return { elbow: add(s, add(mul(u, UPPER * cos), mul(v, UPPER * sin))), hand: target };
  }

  /* Events per limb from a report: { t, end (≥ t + HOLD_MIN), keys }. Notes of one limb at one time merge. */
  function tracks(report) {
    const out = { L: [], R: [], LE: [], RE: [], B: [], H: [] };
    for (const n of report.notes) {
      const list = out[n.limb];
      if (!list) continue;
      const last = list.at(-1);
      if (last && Math.abs(last.t - n.t) < 1e-6) {
        if (!last.keys.includes(n.key)) last.keys.push(n.key);
        last.end = Math.max(last.end, n.end ?? n.t, n.t + HOLD_MIN);
      } else list.push({ t: n.t, end: Math.max(n.end ?? n.t, n.t + HOLD_MIN), keys: [n.key] });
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
  const centerOf = (keys) => {
    const u = keys.reduce((s, k) => s + HEX[k][0], 0) / keys.length,
      v = keys.reduce((s, k) => s + HEX[k][1], 0) / keys.length;
    return [u, v];
  };
  /* Where a hand is at time t: pressing, or lifted between two presses. */
  function handAt(list, t, home) {
    const i = at(list, t),
      e = list[i],
      n = list[i + 1];
    if (e && t <= e.end) {
      const [u, v] = centerOf(e.keys);
      return { pos: panel(u, v, 0.02), press: e.keys };
    }
    const from = e ? centerOf(e.keys) : HEX[home],
      to = n ? centerOf(n.keys) : from,
      free = e ? e.end : -Infinity,
      span = n ? Math.min(TRAVEL, n.t - free) : 0,
      k = n && n.t - t < span ? ease(1 - (n.t - t) / span) : 0,
      u = from[0] + (to[0] - from[0]) * k,
      v = from[1] + (to[1] - from[1]) * k,
      lift = 0.07 + 0.1 * Math.sin(Math.PI * k) * Math.min(1, Math.hypot(to[0] - from[0], to[1] - from[1]));
    return { pos: panel(u, v, k > 0.97 ? 0.02 + (1 - k) * 2 : lift), press: null };
  }
  /* A forearm: 0 (up) … 1 (lying on the panel), with the pad over the pressed keys. */
  function armAt(list, t) {
    const i = at(list, t),
      e = list[i],
      n = list[i + 1];
    if (e && t <= e.end) return { on: 1, keys: e.keys };
    if (n && n.t - t < 0.25) return { on: ease(1 - (n.t - t) / 0.25), keys: n.keys };
    if (e && t - e.end < 0.25) return { on: ease(1 - (t - e.end) / 0.25), keys: e.keys, off: true };
    return { on: 0, keys: null };
  }

  function create(canvas, { report, audio = null, colors = 'cyan-orange', onTime = () => {} }) {
    COLORS = { ...(SCHEMES[colors] || SCHEMES['cyan-orange']), body: BODY };
    const g = canvas.getContext('2d'),
      tr = tracks(report),
      usesBody = tr.B.length > 0,
      usesHead = tr.H.length > 0,
      last = report.notes.reduce((m, n) => Math.max(m, n.end ?? n.t, n.t), 0),
      first = report.notes.length ? report.notes[0].t : 0;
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
    /* Camera behind and above the player, turning around the panel centre (drag sideways). */
    function project(p, w, h) {
      const target = [0, 0.98, -0.12],
        dist = 2.5,
        eye = [-Math.sin(yaw) * dist, 2.75, -Math.cos(yaw) * dist];
      const f = norm(sub(target, eye)),
        r = norm([f[2], 0, -f[0]]),
        up = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]],
        d = sub(p, eye),
        z = dot(d, f),
        scale = (Math.min(w, h * 1.4) * 1.3) / Math.max(0.05, z);
      return [w / 2 + dot(d, r) * scale, h * 0.62 - dot(d, up) * scale, z, scale];
    }
    function draw() {
      if (dead) return;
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
      sky.addColorStop(0, '#11131c');
      sky.addColorStop(1, '#1c2030');
      g.fillStyle = sky;
      g.fillRect(0, 0, w, h);
      const items = []; // [depth, paint]
      // Panel and keys.
      const rim = [];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
        rim.push(P(panel(Math.cos(a) * 1.55, Math.sin(a) * 1.55, -0.01)));
      }
      items.push([
        1e9,
        () => {
          g.beginPath();
          rim.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
          g.closePath();
          g.fillStyle = '#252a3b';
          g.fill();
          g.strokeStyle = '#3a415a';
          g.lineWidth = 2;
          g.stroke();
        },
      ]);
      const lit = {};
      const light = (k, color, glow = false) => (lit[k] = { color, glow });
      const handState = {},
        armState = {};
      for (const side of ['L', 'R']) {
        handState[side] = handAt(tr[side], t, side === 'L' ? 2 : 5);
        armState[side] = armAt(tr[side + 'E'], t);
        if (handState[side].press) for (const k of handState[side].press) light(k, COLORS[side][0]);
        if (armState[side].on === 1 && !armState[side].off)
          for (const k of armState[side].keys) light(k, COLORS[side][1]);
      }
      const head = usesHead ? armAt(tr.H, t) : { on: 0 },
        body = usesBody ? armAt(tr.B, t) : { on: 0 };
      if (head.on === 1 && !head.off) for (const k of head.keys) light(k, COLORS.body[0]);
      if (body.on === 1 && !body.off) for (const k of body.keys) light(k, COLORS.body[0], true);
      for (let k = 1; k <= 6; k++) {
        const c = keyAt(k, 0),
          ring = [];
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * Math.PI * 2;
          ring.push(P(panel(HEX[k][0] + Math.cos(a) * 0.36, HEX[k][1] + Math.sin(a) * 0.36, 0)));
        }
        const centre = P(c),
          on = lit[k];
        items.push([
          1e8,
          () => {
            g.beginPath();
            ring.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
            g.closePath();
            g.fillStyle = on ? on.color : '#323a52';
            g.globalAlpha = on ? 0.9 : 1;
            g.fill();
            g.globalAlpha = 1;
            g.strokeStyle = on ? '#fff' : '#4d5675';
            g.lineWidth = on ? 2 : 1.2;
            g.stroke();
            if (on?.glow) {
              const r = centre[3] * 0.3;
              const glow = g.createRadialGradient(centre[0], centre[1], 0, centre[0], centre[1], r);
              glow.addColorStop(0, 'rgba(201,162,255,.65)');
              glow.addColorStop(1, 'rgba(201,162,255,0)');
              g.fillStyle = glow;
              g.fillRect(centre[0] - r, centre[1] - r, r * 2, r * 2);
            }
            g.fillStyle = on ? '#10131c' : '#8d97b8';
            g.font = `600 ${Math.max(10, centre[3] * 0.07)}px system-ui, sans-serif`;
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillText(String(k), centre[0], centre[1]);
          },
        ]);
      }
      // Coming notes: a ring closing in on its key during the last 0.6 s.
      for (const n of report.notes) {
        const dt = n.t - t;
        if (dt < 0 || dt > 0.6) continue;
        const k = 0.36 + dt * 1.1,
          ring = [];
        for (let i = 0; i < 20; i++) {
          const a = (i / 20) * Math.PI * 2;
          ring.push(P(panel(HEX[n.key][0] + Math.cos(a) * k, HEX[n.key][1] + Math.sin(a) * k, 0.005)));
        }
        const side =
          n.limb === 'L' || n.limb === 'LE' ? 'L' : n.limb === 'R' || n.limb === 'RE' ? 'R' : 'body';
        items.push([
          9e7,
          () => {
            g.beginPath();
            ring.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
            g.closePath();
            g.strokeStyle = COLORS[side][0];
            g.globalAlpha = 1 - dt / 0.6;
            g.lineWidth = n.limb.length > 1 ? 3.5 : 2;
            g.setLineDash(n.limb.length > 1 ? [5, 4] : []);
            g.stroke();
            g.setLineDash([]);
            g.globalAlpha = 1;
          },
        ]);
      }
      // Body (torso), head, then both arms.
      const lean = body.on
        ? lerp([0, 0, 0], sub(keyAt(body.keys[0], 0.22), [0, 0.42, -0.74]), body.on * 0.35)
        : [0, 0, 0];
      const torso = [add([0, 0.42, -0.74], lean), add([0, 0.9, -0.7], mul(lean, 0.4))];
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
      segment(torso[0], torso[1], 0.17, 'rgba(46,51,70,.7)', 'rgba(25,28,40,.7)');
      if (usesBody && body.on) joint(torso[0], 0.1, 'rgba(201,162,255,' + 0.25 * body.on + ')');
      const headHome = [0, 1.06, -0.74],
        headPos = head.on ? lerp(headHome, keyAt(head.keys[0], 0.1), head.on * 0.8) : headHome;
      segment(torso[1], headPos, 0.07, '#3a4058', '#1d2130');
      joint(headPos, 0.075, usesHead ? '#4a4f6a' : '#3a3f55', head.on ? COLORS.body[0] : '#22263a');
      for (const side of ['L', 'R']) {
        const [bright, mid, dark] = COLORS[side],
          hand = handState[side],
          arm = armState[side],
          s = SHOULDER[side];
        let elbow, wrist;
        const ik = elbowFor(side, hand.pos);
        if (arm.on > 0 && arm.keys) {
          // The forearm lies on the panel over its keys; the hand stays on its key or rests beyond the pad.
          const [u, v] = centerOf(arm.keys),
            pad = panel(u, v, 0.035),
            toward = hand.press ? hand.pos : panel(u * 0.35, v * 0.35 + 0.55, 0.08);
          const dir = norm(sub(toward, pad));
          const down = {
            elbow: add(pad, mul(dir, -0.07)),
            hand: len(sub(toward, pad)) > FORE ? add(pad, mul(dir, FORE)) : toward,
          };
          elbow = lerp(ik.elbow, down.elbow, arm.on);
          wrist = lerp(ik.hand, down.hand, arm.on);
        } else {
          elbow = ik.elbow;
          wrist = ik.hand;
        }
        joint(s, 0.055, dark, mid);
        segment(s, elbow, 0.075, mid, dark);
        segment(elbow, wrist, 0.06, bright, mid);
        joint(elbow, 0.05, dark, bright);
        // Elbow contact pad: only while the forearm is (nearly) down.
        if (arm.on > 0.05) {
          const padEnd = lerp(elbow, wrist, 0.32),
            pressing = arm.on === 1 && !arm.off;
          const a = P(elbow),
            b = P(padEnd);
          items.push([
            Math.min(a[2], b[2]) - 0.002,
            () => {
              g.lineCap = 'round';
              g.strokeStyle = pressing ? '#ffffff' : bright;
              g.globalAlpha = 0.35 + 0.65 * arm.on;
              g.lineWidth = 0.085 * ((a[3] + b[3]) / 2);
              g.beginPath();
              g.moveTo(a[0], a[1]);
              g.lineTo(b[0], b[1]);
              g.stroke();
              g.strokeStyle = mid;
              g.lineWidth = 0.05 * ((a[3] + b[3]) / 2);
              g.stroke();
              g.globalAlpha = 1;
            },
          ]);
        }
        // Gripper: a small two-colour claw.
        const tip = add(wrist, mul(NORMAL, -0.03));
        segment(wrist, tip, 0.05, hand.press ? '#ffffff' : bright, dark);
        joint(wrist, 0.04, mid, hand.press ? '#ffffff' : bright);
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
  root.DCHandsStage = { create, tracks, SCHEMES };
})(typeof window === 'undefined' ? globalThis : window);
