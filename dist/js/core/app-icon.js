/*
 * 6.18.24 应用图标随主题: the DanceCube Studio mark (a cube in a ring of six keys) in the colours of the theme
 * the user picked, the way some apps follow their user's look. The web page sets it as the tab icon; the
 * Android app (6.18.24 client and later) switches its launcher icon to the theme's when it goes to the
 * background (DCIcon bridge). tools/android-icons.cjs draws the launcher icons from the same colours.
 */
(function (root) {
  'use strict';
  const hex = (c) => {
    let h = String(c || '').replace('#', '');
    if (h.length === 3) h = [...h].map((x) => x + x).join('');
    return '#' + (h + '000000').slice(0, 6).toUpperCase();
  };
  const mix = (a, b, k) => {
    const p = (c) => [1, 3, 5].map((i) => parseInt(hex(c).slice(i, i + 2), 16));
    const [x, y] = [p(a), p(b)];
    return (
      '#' +
      x
        .map((v, i) =>
          Math.round(v + (y[i] - v) * k)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
        .toUpperCase()
    );
  };
  const light = (c) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex(c).slice(i, i + 2), 16));
    return 0.299 * r + 0.587 * g + 0.114 * b > 150;
  };
  /* The original neon mark (6.x launcher icon), kept exactly. */
  const NEON = {
    bg0: '#3A2A63',
    bg1: '#120E1C',
    ring: '#8E6BE0',
    dots: ['#FFD27A', '#BFA0FF', '#FF8FC6'],
    top: '#F1EAFF',
    left: '#BFA0FF',
    right: '#7C55D6',
  };
  /** The icon's colours from a theme's [page, panel, accent, second accent]. */
  function palette(id, colors) {
    if (id === 'neon' || !colors) return NEON;
    const [page, panel, accent, accent2] = colors,
      isLight = light(page);
    return {
      bg0: isLight ? mix(panel, accent, 0.12) : mix(panel, accent, 0.28),
      bg1: isLight ? mix(page, accent, 0.06) : page,
      ring: mix(accent, isLight ? '#000000' : '#FFFFFF', 0.12),
      dots: [accent2, mix(accent, '#FFFFFF', isLight ? 0.15 : 0.35), mix(accent2, accent, 0.5)],
      top: isLight ? mix(accent, '#FFFFFF', 0.82) : mix(accent, '#FFFFFF', 0.85),
      left: mix(accent, '#FFFFFF', isLight ? 0.1 : 0.3),
      right: mix(accent, '#000000', 0.3),
    };
  }
  /* The mark in a 108-unit square (Android's adaptive icon), as [kind, path data, colour key]. */
  const KEYS = [
    [54, 26],
    [78.25, 40],
    [78.25, 68],
    [54, 82],
    [29.75, 68],
    [29.75, 40],
  ];
  const RING =
    'M58.85,28.80 L73.40,37.20 M78.25,45.60 L78.25,62.40 M73.40,70.80 L58.85,79.20 M49.15,79.20 L34.60,70.80 M29.75,62.40 L29.75,45.60 M34.60,37.20 L49.15,28.80';
  const CUBE = [
    ['M54.00,36.50 L69.16,45.25 L54.00,54.00 L38.84,45.25 Z', 'top'],
    ['M38.84,45.25 L54.00,54.00 L54.00,71.50 L38.84,62.75 Z', 'left'],
    ['M54.00,54.00 L69.16,45.25 L69.16,62.75 L54.00,71.50 Z', 'right'],
  ];
  const dotColor = (p, i) => p.dots[i === 0 ? 0 : i % 2 ? 1 : 2];
  /** A square SVG (rounded corners) of the mark. */
  function svg(p) {
    const dots = KEYS.map(
      ([x, y], i) => `<circle cx="${x}" cy="${y}" r="3.1" fill="${dotColor(p, i)}"/>`,
    ).join('');
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="18 18 72 72"><defs><radialGradient id="g" cx="50%" cy="45%" r="70%">` +
      `<stop offset="0" stop-color="${p.bg0}"/><stop offset="1" stop-color="${p.bg1}"/></radialGradient></defs>` +
      `<rect x="18" y="18" width="72" height="72" rx="16" fill="url(#g)"/>` +
      `<path d="${RING}" stroke="${p.ring}" stroke-width="2.4" stroke-linecap="round" fill="none"/>${dots}` +
      CUBE.map(([d, k]) => `<path d="${d}" fill="${p[k]}"/>`).join('') +
      `</svg>`
    );
  }
  function themeOf(settings) {
    const themes = root.DCSettings?.THEMES || [];
    const t = themes.find(([id]) => id === settings.theme);
    if (settings.theme === 'custom' && settings.customColors) {
      const c = settings.customColors;
      return palette('custom', [c.bg, c.panel, c.accent, c.accent2 || c.accent]);
    }
    return palette(settings.theme, t?.[2]);
  }
  /** Sets the tab icon, and tells the Android app which launcher icon to use. */
  function apply(settings) {
    if (typeof document === 'undefined') return;
    const p = themeOf(settings || {});
    let link = document.querySelector('link[rel="icon"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      link.type = 'image/svg+xml';
      document.head.append(link);
    }
    const url = 'data:image/svg+xml,' + encodeURIComponent(svg(p));
    if (link.href !== url) link.href = url;
    // (the launcher has one icon per built-in theme; a custom theme keeps the closest of those, neon)
    const id = (root.DCSettings?.THEMES || []).some(([t, , c]) => t === settings?.theme && c)
      ? settings.theme
      : 'neon';
    try {
      root.DCIcon?.set?.(id);
    } catch (e) {
      console.warn('Launcher icon not changed:', e.message);
    }
  }
  root.DCAppIcon = { palette, svg, apply, RING, CUBE, KEYS, dotColor };
})(typeof globalThis !== 'undefined' ? globalThis : this);
