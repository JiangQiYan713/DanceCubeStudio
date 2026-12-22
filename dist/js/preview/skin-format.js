/* Website skin JSON is authoritative; UIS/XML are generated only for compatibility export. */
'use strict';
(function (root) {
  const C = root.DCCore,
    M = root.DCMui,
    enc = (s) => new TextEncoder().encode(s),
    dec = (b) => new TextDecoder().decode(b),
    clone = C.clone,
    bad = new Set(['__proto__', 'prototype', 'constructor']),
    nums = (s) => (String(s).match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
  function docOf(manifest) {
    const doc = clone(manifest.configuration);
    if (!doc || !Array.isArray(doc.nodes) || doc.nodes.length > 2000 || !Array.isArray(doc.comments))
      throw Error('网页皮肤 configuration 无效');
    if (doc.comments.some((v) => typeof v !== 'string' || !/^\s*(?:#|\/\/)/.test(v) || /[\r\n]/.test(v)))
      throw Error('注释必须为独立注释行');
    doc.web = clone(manifest.webConfig || {});
    for (const [key, fallback, min, max] of [
      ['hue', 0, -180, 180],
      ['brightness', 100, 0, 200],
      ['opacity', 100, 0, 100],
    ]) {
      const value = Number(doc.web[key] ?? fallback);
      if (!Number.isFinite(value) || value < min || value > max) throw Error('网页显示参数无效：' + key);
      doc.web[key] = value;
    }
    manifest.webConfig = clone(doc.web);
    for (const n of doc.nodes) {
      if (n.kind === 'directive') {
        if (typeof n.raw !== 'string' || !n.raw.startsWith('@') || /[\r\n]/.test(n.raw))
          throw Error('皮肤指令无效');
        continue;
      }
      if (
        !['section', 'motion'].includes(n.kind) ||
        typeof n.name !== 'string' ||
        bad.has(n.name) ||
        /[\r\n=]/.test(n.name) ||
        !n.props ||
        typeof n.props !== 'object' ||
        Array.isArray(n.props)
      )
        throw Error('皮肤组件无效');
      for (const [k, v] of Object.entries(n.props)) {
        if (
          bad.has(k) ||
          /[\r\n=]/.test(k) ||
          (!['string', 'number', 'boolean'].includes(typeof v) && !Array.isArray(v)) ||
          (Array.isArray(v) && v.some((x) => typeof x !== 'number' || !Number.isFinite(x)))
        )
          throw Error('皮肤属性类型无效：' + k);
        n.props[k] = Array.isArray(v) ? v.join(',') : String(v);
      }
    }
    const errors = M.validate(doc);
    if (errors.length) throw Error(errors[0]);
    return doc;
  }
  function typed(doc) {
    const next = clone(doc);
    delete next.web;
    for (const n of next.nodes)
      if (n.props && n.kind === 'section')
        for (const [k, v] of Object.entries(n.props)) {
          const spec = M.spec(k, v);
          if (['integer', 'float'].includes(spec.type) && String(v).trim() && Number.isFinite(Number(v)))
            n.props[k] = Number(v);
          else if (spec.type === 'boolean') n.props[k] = v === 'true';
          else if (['pair', 'color'].includes(spec.type) && !M.validateValue(k, v))
            n.props[k] = String(v).split(',').map(Number);
        }
    return next;
  }
  function atlasOf(manifest) {
    const a = manifest.atlas;
    if (!a) return null;
    if (
      typeof a.image !== 'string' ||
      /^(?:\/|https?:)|(?:^|\/)\.\.(?:\/|$)/i.test(a.image) ||
      !a.frames ||
      Object.keys(a.frames).length > 4000
    )
      throw Error('网页图集格式无效');
    const frames = {};
    for (const [name, f] of Object.entries(a.frames)) {
      if (
        bad.has(name) ||
        !Array.isArray(f.rect) ||
        f.rect.length !== 4 ||
        f.rect.some((x) => !Number.isFinite(x) || x < 0) ||
        f.rect[2] <= 0 ||
        f.rect[3] <= 0 ||
        !Array.isArray(f.sourceSize) ||
        f.sourceSize.length !== 2 ||
        f.sourceSize.some((x) => !Number.isFinite(x) || x <= 0 || x > 32768) ||
        !Array.isArray(f.offset) ||
        f.offset.length !== 2 ||
        f.offset.some((x) => !Number.isFinite(x))
      )
        throw Error('图集元素无效：' + name);
      const [x, y, w, h] = f.rect;
      frames[name] = {
        ...(f.extra || {}),
        textureRect: `{{${x},${y}},{${w},${h}}}`,
        textureRotated: f.rotated === true,
        spriteSourceSize: `{${f.sourceSize.join(',')}}`,
        spriteOffset: `{${f.offset.join(',')}}`,
        spriteSize: `{${w},${h}}`,
      };
    }
    return { frames, metadata: { ...(a.metadata || {}), textureFileName: a.image } };
  }
  function decode(files) {
    const f =
      files.find((f) => f.name === 'dc-skin.json') || files.find((f) => f.name.endsWith('/dc-skin.json'));
    if (!f) return null;
    if (f.data.length > 4 * 1024 * 1024) throw Error('网页皮肤配置超过 4 MB');
    const manifest = JSON.parse(dec(f.data));
    if (manifest.format !== 'dc-web-skin-1' || manifest.version !== 1) throw Error('不支持的网页皮肤格式');
    const doc = docOf(manifest),
      atlas = atlasOf(manifest);
    return { manifest, doc, atlas };
  }
  function manifest(skin) {
    const mui = skin.files.find((f) => /\.mui$/i.test(f.name)),
      meta = skin.files.find((f) => /(?:^|\/)preview\.json$/i.test(f.name));
    let metadata = clone(skin.webManifest?.metadata || {});
    if (meta && !skin.webManifest)
      try {
        metadata = JSON.parse(dec(meta.data));
      } catch {}
    const doc = skin.webManifest ? docOf(skin.webManifest) : M.parse(mui ? dec(mui.data) : ''),
      atlas = skin.atlas
        ? {
            image: skin.atlas.metadata?.textureFileName || 'main.png',
            metadata: clone(skin.atlas.metadata || {}),
            frames: Object.fromEntries(
              Object.entries(skin.atlas.frames).map(([name, f]) => [
                name,
                {
                  rect: nums(f.textureRect),
                  rotated: !!f.textureRotated,
                  sourceSize: nums(f.spriteSourceSize),
                  offset: nums(f.spriteOffset),
                  extra: Object.fromEntries(
                    Object.entries(f).filter(
                      ([key]) =>
                        ![
                          'textureRect',
                          'textureRotated',
                          'spriteSourceSize',
                          'spriteOffset',
                          'spriteSize',
                        ].includes(key),
                    ),
                  ),
                },
              ]),
            ),
          }
        : null;
    return {
      format: 'dc-web-skin-1',
      version: 1,
      title: skin.title,
      metadata,
      atlas,
      configuration: typed(doc),
      webConfig: clone(skin.webConfig || {}),
    };
  }
  function webFiles(skin) {
    const m = manifest(skin);
    return [
      ...skin.files.filter((f) => !/(?:^|\/)dc-skin\.json$/i.test(f.name)),
      { name: 'dc-skin.json', data: enc(JSON.stringify(m, null, 2)) },
    ];
  }
  function update(skin, doc) {
    const f = skin.files.find((f) => /(?:^|\/)dc-skin\.json$/i.test(f.name));
    if (!f) throw Error('缺少网页皮肤配置');
    const m = JSON.parse(dec(f.data));
    m.configuration = typed(doc);
    m.webConfig = clone(doc.web || skin.webConfig || {});
    f.data = enc(JSON.stringify(m, null, 2));
  }
  function xml(v) {
    const escape = (s) =>
      String(s).replace(
        /[<>&"']/g,
        (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c],
      );
    if (Array.isArray(v)) return '<array>' + v.map(xml).join('') + '</array>';
    if (v && typeof v === 'object')
      return (
        '<dict>' +
        Object.entries(v)
          .map(([k, v]) => '<key>' + escape(k) + '</key>' + xml(v))
          .join('') +
        '</dict>'
      );
    if (typeof v === 'boolean') return v ? '<true/>' : '<false/>';
    if (typeof v === 'number')
      return (
        (Number.isInteger(v) ? '<integer>' : '<real>') + v + (Number.isInteger(v) ? '</integer>' : '</real>')
      );
    return '<string>' + escape(v ?? '') + '</string>';
  }
  function malodyFiles(skin, { bom = false, lineEnding = 'lf', includeWeb = false, muiSource = null } = {}) {
    const m = manifest(skin),
      doc = muiSource === null ? docOf(m) : M.parse(muiSource),
      errors = M.validate(doc);
    if (errors.length) throw Error(errors[0]);
    doc.web = m.webConfig;
    const text = (s) =>
        enc(
          (bom ? '\uFEFF' : '') +
            (lineEnding === 'crlf' ? s.replace(/\r?\n/g, '\r\n') : s.replace(/\r\n/g, '\n')),
        ),
      files = skin.files.filter(
        (f) => !/(?:^|\/)(?:dc-skin\.json|main\.plist|preview\.json)$|\.mui$/i.test(f.name),
      );
    files.push(
      { name: 'script-key-6K.mui', data: text(M.serialize(doc, { includeWeb })) },
      { name: 'preview.json', data: text(JSON.stringify({ ...m.metadata, title: m.title }, null, 2)) },
    );
    if (skin.atlas)
      files.push({
        name: 'main.plist',
        data: text(
          '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0">' + xml(skin.atlas) + '</plist>\n',
        ),
      });
    return files;
  }
  function boxes(atlas) {
    return Object.entries(atlas?.frames || {}).map(([name, f], index) => {
      const [x, y, w, h] = nums(f.textureRect),
        [ox = 0, oy = 0] = nums(f.spriteOffset),
        px = w / 2 - ox,
        py = h / 2 + oy;
      return {
        name,
        index: index + 1,
        x,
        y,
        w: f.textureRotated ? h : w,
        h: f.textureRotated ? w : h,
        pivot: f.textureRotated ? [x + h - py, y + px] : [x + px, y + py],
      };
    });
  }
  root.DCSkinFormat = { decode, manifest, docOf, typed, webFiles, update, malodyFiles, boxes };
})(typeof window === 'undefined' ? globalThis : window);
