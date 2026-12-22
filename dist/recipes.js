'use strict';
(function (root) {
  const C = root.DCCore,
    FORMAT = 'dc-recipe-1',
    LIBRARY = 'dc-recipe-library-1';
  const LIMITS = { items: 500, notes: 20000, bytes: 8 * 1024 * 1024 };
  function clean(value, max) {
    return String(value ?? '')
      .trim()
      .slice(0, max);
  }
  function validate(value) {
    if (!value || value.format !== FORMAT) throw Error('不是支持的配方模板文件');
    if (!Array.isArray(value.notes) || !value.notes.length || value.notes.length > LIMITS.notes)
      throw Error('每份模板需要 1—20000 个音符');
    const notes = value.notes
      .map((n, i) => {
        const beat = C.beatValue(n.beat),
          end = n.end === null ? null : C.beatValue(n.end),
          lane = n.lane;
        if (
          !Number.isInteger(lane) ||
          lane < 0 ||
          lane > 5 ||
          beat < 0 ||
          beat > 100000 ||
          (end !== null && (end < beat || end > 100000))
        )
          throw Error('模板第 ' + (i + 1) + ' 个音符无效');
        return { beat: C.beatArray(beat), lane, end: end === null ? null : C.beatArray(end) };
      })
      .sort((a, b) => C.beatValue(a.beat) - C.beatValue(b.beat) || a.lane - b.lane);
    const first = C.beatValue(notes[0].beat);
    if (Math.abs(first) > 1e-7) throw Error('模板首音符必须从相对第 0 拍开始');
    const extent = Math.max(...notes.map((n) => C.beatValue(n.end ?? n.beat))),
      span = value.span ? C.beatValue(value.span) : extent;
    if (!Number.isFinite(span) || span < extent - 1e-7 || span > 100000) throw Error('模板长度无效');
    return {
      format: FORMAT,
      id: clean(value.id, 100) || C.uid(),
      name: clean(value.name, 80) || '未命名配方',
      description: clean(value.description, 600),
      tags: [
        ...new Set((Array.isArray(value.tags) ? value.tags : []).map((t) => clean(t, 24)).filter(Boolean)),
      ].slice(0, 12),
      createdAt: Number.isFinite(value.createdAt) ? value.createdAt : Date.now(),
      updatedAt: Number.isFinite(value.updatedAt) ? value.updatedAt : Date.now(),
      source: {
        title: clean(value.source?.title, 120),
        chart: clean(value.source?.chart, 120),
        bpm: Number.isFinite(value.source?.bpm) ? value.source.bpm : null,
      },
      span: C.beatArray(span),
      notes,
    };
  }
  function capture(notes, meta = {}) {
    if (!notes.length) throw Error('先在谱面里框选一段音符');
    const first = Math.min(...notes.map((n) => n.beat)),
      last = Math.max(...notes.map((n) => n.end ?? n.beat));
    return validate({
      format: FORMAT,
      id: C.uid(),
      name: meta.name || '选区配方',
      description: meta.description || '',
      tags: meta.tags || [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      source: meta.source,
      span: C.beatArray(last - first),
      notes: notes.map((n) => ({
        lane: n.lane,
        beat: C.beatArray(n.beat - first),
        end: n.end === null ? null : C.beatArray(n.end - first),
      })),
    });
  }
  function parse(value) {
    const records = value?.format === LIBRARY ? value.recipes : [value];
    if (!Array.isArray(records) || !records.length || records.length > LIMITS.items)
      throw Error('模板库需要 1—500 份模板');
    return records.map(validate);
  }
  function merge(current, incoming) {
    const output = current.map(validate),
      ids = new Set(output.map((r) => r.id));
    for (const item of incoming) {
      const next = validate(item);
      if (ids.has(next.id)) next.id = C.uid();
      ids.add(next.id);
      output.push(next);
    }
    if (output.length > LIMITS.items) throw Error('本机模板库最多保存 500 份，请先导出并移除一些模板');
    if (new TextEncoder().encode(JSON.stringify(output)).length > LIMITS.bytes)
      throw Error('模板库超过 8 MB，请先导出部分模板');
    return output;
  }
  function instantiate(recipe, { beat = 0, scale = 1, mirror = null, repeat = 1, gap = 0 } = {}) {
    const r = validate(recipe);
    if (
      !Number.isFinite(beat) ||
      beat < 0 ||
      ![0.25, 0.5, 1, 2, 4].includes(scale) ||
      !Number.isInteger(repeat) ||
      repeat < 1 ||
      repeat > 32 ||
      !Number.isFinite(gap) ||
      gap < 0
    )
      throw Error('插入拍位、缩放或重复设置无效');
    if (mirror !== null && !C.MIRRORS[mirror]) throw Error('镜像方式无效');
    const span = C.beatValue(r.span) * scale;
    if (repeat > 1 && span + gap <= 0) throw Error('单拍模板重复时需要大于 0 的间隔');
    if (r.notes.length * repeat > LIMITS.notes) throw Error('一次插入最多 20000 个音符');
    const notes = [];
    for (let i = 0; i < repeat; i++)
      for (const n of r.notes) {
        const start = beat + i * (span + gap) + C.beatValue(n.beat) * scale,
          end = n.end === null ? null : beat + i * (span + gap) + C.beatValue(n.end) * scale;
        if (start > 100000 || end > 100000) throw Error('插入位置超出谱面上限');
        notes.push({
          id: C.uid(),
          lane: mirror ? C.MIRRORS[mirror][n.lane] : n.lane,
          beat: +start.toFixed(9),
          end: end === null ? null : +end.toFixed(9),
        });
      }
    return notes.sort((a, b) => a.beat - b.beat || a.lane - b.lane);
  }
  function collisions(existing, items) {
    const lanes = Array.from({ length: 6 }, () => []);
    for (const n of [...existing, ...items]) lanes[n.lane].push(n);
    const added = new Set(items.map((n) => n.id));
    for (const lane of lanes) {
      lane.sort((a, b) => a.beat - b.beat);
      const active = [];
      for (const n of lane) {
        for (let i = active.length - 1; i >= 0; i--)
          if ((active[i].end ?? active[i].beat) < n.beat - 1e-6) active.splice(i, 1);
        for (const p of active) if ((added.has(n.id) || added.has(p.id)) && C.overlaps(n, p)) return true;
        active.push(n);
      }
    }
    return false;
  }
  /*
   * Built-in templates (6.7.0), from the hand shapes that recur in the featured custom charts studied for
   * the auto-charting engine: lanes 1–3 are the left hand and 4–6 the right; lanes in clockwise order
   * are 4 5 6 3 2 1. Read-only; a copy can be saved and changed. Notes: [beat, lane, end?] (lanes 0–5).
   */
  const BUILT = [
    [
      '交互 · 八分',
      '左右手交替的八分音符，最常见的铺底。',
      ['交互', '八分', '入门'],
      [
        [0, 1],
        [0.5, 4],
        [1, 1],
        [1.5, 4],
        [2, 0],
        [2.5, 3],
        [3, 2],
        [3.5, 5],
      ],
    ],
    [
      '交互 · 十六分',
      '十六分交互，两手各打八分。适合鼓点密集的段落。',
      ['交互', '十六分'],
      Array.from({ length: 8 }, (_, i) => [
        i * 0.25,
        i % 2 ? [3, 4, 4, 5][(i >> 1) % 4] : [1, 1, 0, 2][(i >> 1) % 4],
      ]),
    ],
    [
      '旋转楼梯 · 顺时针',
      '沿六边形顺时针走一圈的十六分，常用于上行音阶或过门。',
      ['楼梯', '旋转', '十六分'],
      [3, 4, 5, 2, 1, 0].map((lane, i) => [i * 0.25, lane]),
    ],
    [
      '旋转楼梯 · 逆时针',
      '逆时针走一圈，与顺时针成对使用。',
      ['楼梯', '旋转', '十六分'],
      [0, 1, 2, 5, 4, 3].map((lane, i) => [i * 0.25, lane]),
    ],
    [
      '同手邻键双押',
      '同一只手按相邻两轨，约占精选谱双押的三成。',
      ['双押', '同手', '四分'],
      [
        [0, 0],
        [0, 1],
        [1, 4],
        [1, 5],
        [2, 1],
        [2, 2],
        [3, 3],
        [3, 4],
      ],
    ],
    [
      '对称双押 · 重拍',
      '两手镜像的双押落在重拍上，适合副歌开头。',
      ['双押', '对称', '重拍'],
      [
        [0, 1],
        [0, 4],
        [1, 0],
        [1, 3],
        [2, 2],
        [2, 5],
        [3, 1],
        [3, 4],
      ],
    ],
    [
      '锁手 · 左长条右交互',
      '左手按住一根长条，右手打八分。锁手只在左右分工明确时使用。',
      ['锁手', '长条', '八分'],
      [
        [0, 1, 4],
        [0, 4],
        [0.5, 3],
        [1, 4],
        [1.5, 5],
        [2, 4],
        [2.5, 3],
        [3, 4],
        [3.5, 5],
      ],
    ],
    [
      '交互长条',
      '左右手轮流按一拍长条，提前半拍松手，适合长音旋律。',
      ['长条', '交互', '旋律'],
      [
        [0, 1, 0.5],
        [1, 4, 1.5],
        [2, 0, 2.5],
        [3, 3, 3.5],
      ],
    ],
    [
      '三连音',
      '八分三连音，一拍三下，左右手一组。',
      ['三连音', '节奏'],
      [
        [0, 3],
        [1 / 3, 4],
        [2 / 3, 5],
        [1, 2],
        [4 / 3, 1],
        [5 / 3, 0],
      ],
    ],
    [
      '抖动 · 同手',
      '同一只手在两轨之间快速交替，用于颤音或滚奏。',
      ['抖动', '十六分', '同手'],
      Array.from({ length: 8 }, (_, i) => [i * 0.25, i % 2 ? 5 : 4]),
    ],
    [
      '纵连 · 四连',
      '同一轨连续四个八分，用于重复的鼓点。',
      ['纵连', '八分'],
      [0, 0.5, 1, 1.5].map((b) => [b, 4]),
    ],
    [
      '鼓点 · 底鼓双押军鼓单点',
      '一三拍双押、二四拍单点，贴合流行乐的鼓组。',
      ['鼓点', '双押', '流行'],
      [
        [0, 1],
        [0, 4],
        [1, 3],
        [2, 0],
        [2, 5],
        [3, 2],
        [3.5, 3],
      ],
    ],
    [
      '收尾 · 双押长条',
      '段落结尾的重击接一组双押长条。',
      ['收尾', '双押', '长条'],
      [
        [0, 1],
        [0, 4],
        [0.5, 0],
        [0.5, 3],
        [1, 2, 3],
        [1, 5, 3],
      ],
    ],
    [
      '切分 · 反拍',
      '重拍起头，之后落在反拍上，配合切分节奏的人声。',
      ['切分', '反拍'],
      [
        [0, 1],
        [0.75, 4],
        [1.5, 0],
        [2.5, 3],
        [3, 2],
        [3.5, 5],
      ],
    ],
  ];
  const BUILTIN = BUILT.map(([name, description, tags, notes], i) =>
    validate({
      format: FORMAT,
      id: 'builtin-' + String(i + 1).padStart(2, '0'),
      name,
      description,
      tags: ['内置', ...tags],
      createdAt: 0,
      updatedAt: 0,
      source: { title: 'DanceCube Studio 内置', chart: '', bpm: null },
      notes: notes.map(([beat, lane, end]) => ({
        beat: C.beatArray(beat),
        lane,
        end: end === undefined ? null : C.beatArray(end),
      })),
    }),
  );
  const isBuiltin = (recipe) => /^builtin-\d+$/.test(recipe?.id || '');
  function bundle(recipes) {
    return { format: LIBRARY, exportedAt: new Date().toISOString(), recipes: recipes.map(validate) };
  }
  root.DCRecipes = {
    FORMAT,
    LIBRARY,
    LIMITS,
    validate,
    capture,
    parse,
    merge,
    instantiate,
    collisions,
    bundle,
    BUILTIN,
    isBuiltin,
  };
})(typeof window === 'undefined' ? globalThis : window);
