/*
 * 键位状态提示区 (6.7.0): one trapezoid per lane, its wide side toward the frame and its narrow side toward
 * the centre, with the lane number. While a lane is held, the number turns bold and the shape fills with
 * the theme colour, drawn a few pixels inside the border. Shape, size and distance from the centre are the
 * player's to set. By Claude (Anthropic).
 */
'use strict';
(function (root) {
  const DEFAULTS = Object.freeze({
    statusShow: true,
    statusTaper: 0.75, // narrow side ÷ wide side
    statusSize: 1.3,
    statusDistance: 1.3, // from the centre, as a share of the frame radius
    statusInset: 3.5, // px between the border and the fill
    statusOpacity: 68, // fill, %
  });
  const RANGES = {
    statusTaper: [0.1, 1, '梯度（窄边 ÷ 宽边）须为 0.1～1'],
    statusSize: [0.2, 3, '提示区大小须为 0.2～3 倍'],
    statusDistance: [0, 1.6, '提示区中心距离须为 0～1.6 倍'],
    statusInset: [0, 20, '填充与边框的距离须为 0～20 px'],
    statusOpacity: [0, 100, '填充不透明度须为 0～100%'],
  };
  function settings(config = {}) {
    const out = {};
    for (const key of Object.keys(DEFAULTS))
      out[key] = typeof config[key] === typeof DEFAULTS[key] ? config[key] : DEFAULTS[key];
    return out;
  }
  function validate(config) {
    const s = settings(config);
    for (const [key, [min, max, message]] of Object.entries(RANGES))
      if (!Number.isFinite(s[key]) || s[key] < min || s[key] > max) throw Error(message);
    return s;
  }
  /** Direction and frame radius of every lane on screen, from the preview layout. */
  function lanes(l) {
    const origin = l.origin || [0, 0];
    return l.boundary.map((p, lane) => {
      const dx = p[0] - origin[0],
        dy = p[1] - origin[1],
        length = Math.hypot(dx, dy) || 1;
      return {
        lane,
        ux: dx / length,
        uy: dy / length,
        radius: length * l.scale,
        cx: l.cx + origin[0] * l.scale,
        cy: l.cy + origin[1] * l.scale,
      };
    });
  }
  /** Corners of a convex polygon moved `d` pixels inwards (fewer corners never: the shape only shrinks). */
  function inset(points, d) {
    if (!d) return points.map((p) => p.slice());
    const n = points.length,
      area = points.reduce((sum, [x, y], i) => {
        const [x2, y2] = points[(i + 1) % n];
        return sum + x * y2 - x2 * y;
      }, 0),
      sign = area > 0 ? 1 : -1,
      lines = points.map(([x, y], i) => {
        const [x2, y2] = points[(i + 1) % n],
          len = Math.hypot(x2 - x, y2 - y) || 1,
          nx = (-(y2 - y) / len) * sign,
          ny = ((x2 - x) / len) * sign;
        return { x: x + nx * d, y: y + ny * d, dx: x2 - x, dy: y2 - y };
      });
    return lines.map((b, i) => {
      const a = lines[(i + n - 1) % n],
        det = a.dx * b.dy - a.dy * b.dx;
      if (Math.abs(det) < 1e-9) return [b.x, b.y];
      const t = ((b.x - a.x) * b.dy - (b.y - a.y) * b.dx) / det;
      return [a.x + a.dx * t, a.y + a.dy * t];
    });
  }
  /** The six trapezoids: { lane, points (wide side first), fill, label: [x, y], size }. */
  function shapes(l, config) {
    const s = settings(config);
    return lanes(l).map((g) => {
      const R = g.radius,
        mid = R * s.statusDistance,
        height = R * 0.2 * s.statusSize,
        wide = R * 0.46 * s.statusSize,
        narrow = wide * s.statusTaper,
        px = -g.uy,
        py = g.ux,
        at = (along, across) => [g.cx + g.ux * along + px * across, g.cy + g.uy * along + py * across],
        outer = mid + height / 2,
        inner = mid - height / 2,
        points = [at(outer, -wide / 2), at(outer, wide / 2), at(inner, narrow / 2), at(inner, -narrow / 2)],
        // A fill wider than the shape would cover the border: keep at least a sliver.
        room = Math.max(0, Math.min(s.statusInset, height / 2 - 0.5, (narrow || wide) / 2 - 0.5));
      return {
        lane: g.lane,
        points,
        fill: inset(points, room),
        label: at(mid, 0),
        size: Math.max(9, Math.min(height * 0.62, 40)),
      };
    });
  }
  const path = (c, points) => {
    c.beginPath();
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
  };
  function theme() {
    const style = root.getComputedStyle?.(document.documentElement),
      value = (key, fallback) => style?.getPropertyValue('--' + key).trim() || fallback;
    return {
      accent: value('accent', '#c0a0ff'),
      text: value('text', '#ede9f4'),
      on: value('on-accent', '#1a102b'),
      muted: value('muted', '#95899e'),
    };
  }
  /** Draws the area; `held[lane]` true while that lane is on. Returns the shapes. */
  function draw(c, l, config, held = []) {
    const s = settings(config);
    if (!s.statusShow) return [];
    const list = shapes(l, s),
      t = theme();
    c.save();
    for (const shape of list) {
      const on = !!held[shape.lane];
      if (on) {
        path(c, shape.fill);
        c.globalAlpha = s.statusOpacity / 100;
        c.fillStyle = t.accent;
        c.fill();
        c.globalAlpha = 1;
      }
      path(c, shape.points);
      c.lineWidth = on ? 2 : 1.4;
      c.strokeStyle = on ? t.accent : t.muted;
      c.stroke();
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = `${on ? 800 : 500} ${shape.size}px system-ui`;
      c.fillStyle = on ? t.on : t.text;
      c.fillText(String(shape.lane + 1), shape.label[0], shape.label[1]);
    }
    c.restore();
    return list;
  }
  /** The geometric centre of every tap zone: where a press in an overlap is measured from. */
  function drawCentres(c, pads) {
    const t = theme();
    c.save();
    for (const p of pads) {
      const r = Math.max(2.5, Math.min(5, p.r * 0.06));
      c.beginPath();
      c.arc(p.x, p.y, r, 0, Math.PI * 2);
      c.fillStyle = t.accent;
      c.fill();
      c.lineWidth = 1.2;
      c.strokeStyle = t.text;
      c.stroke();
      c.beginPath();
      c.moveTo(p.x - r * 2.2, p.y);
      c.lineTo(p.x + r * 2.2, p.y);
      c.moveTo(p.x, p.y - r * 2.2);
      c.lineTo(p.x, p.y + r * 2.2);
      c.globalAlpha = 0.7;
      c.stroke();
      c.globalAlpha = 1;
    }
    c.restore();
  }
  root.DCPlayStatus = { DEFAULTS, RANGES, settings, validate, shapes, inset, draw, drawCentres, lanes };
})(typeof window === 'undefined' ? globalThis : window);
