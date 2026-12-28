/* Automatic chart generation. */
'use strict';
const PATTERNS = ['双押海', '交互', '纵连', '滑键', '散点', '锁手', '跳拍', '复合', '协调'];
async function generatorModal() {
  if (!editableChart()) return;
  // 6.15.0: the charting engine is an optional component, fetched (after asking) the first time.
  try {
    if (!(await DCOptional.ensure('autochart'))) return;
  } catch (err) {
    toast('自动写谱组件不可用：' + err.message);
    return;
  }
  if (!audioBuffer) {
    toast('请先导入或恢复音乐');
    return;
  }
  if (task?.type === 'generation') {
    toast('自动写谱正在进行，使用右下角进度面板控制');
    return;
  }
  const saved = session.generator || {
    level: chart().level,
    useEffects: false,
    notesPerSecond: 40,
    seed: 20261030,
    writer: 'hands',
    weights: Object.fromEntries(PATTERNS.map((k, i) => [k, [40, 45, 25, 35, 50, 20, 25, 35, 30][i]])),
  };
  const refs = referenceProfiles
    .map(
      (p) =>
        `<b>Lv.${p.level}</b> ${p.notes} 音符 · ${p.density.toFixed(2)} 音符/拍 · 双押组 ${(p.chordRate * 100).toFixed(1)}% · 长按 ${(p.holdRate * 100).toFixed(1)}%`,
    )
    .join('<br>');
  openModal(
    header('✦ 自动写谱实验室') +
      `<div class="modal-content"><div class="local-engine">● 编排引擎 3.0 · 手序编排 1.0 · 由 Claude 设计 · 本机计算，不上传音频</div><p class="modal-copy">先逐音听清八个频段的起音，再按 400 份官方精选自制谱统计出的习惯判断哪些声音该落键、哪里用双押和长条，重复的乐句沿用相同节奏，最后按双手移动安排轨道。会新建一张难度，原有难度保留。</p><div class="model-card">参考谱面<br>${refs}<br>用来校准同等级的密度和换键习惯。生成的等级是估计值，仍需试听后定级。</div><div class="two-fields"><label class="field">期望等级<input id="genLevel" type="number" min="1" max="100" step="1" value="${saved.level}"></label><label class="field">生成显示速度<select id="genSpeed"><option value="20">慢 · 20 音符 / 秒</option><option value="40">标准 · 40 音符 / 秒</option><option value="80">快 · 80 音符 / 秒</option></select></label></div><label class="field">轨道编排<select id="genWriter"><option value="hands">手序编排（实验）· 按高质量谱面的正解手序写轨道，再用手序分析复核</option><option value="classic">经典 · 编排引擎 3.0 的双手束搜索</option></select></label><p class="modal-footnote">手序编排：交互、滑键、锁手、平行双押滑、规律块各有取自实际谱面正解的模板（参考谱面见 HANDS.md）；写完后逐小节做手序分析，有按不到、要用肘或过半吃力的小节换写法重写，最多三轮。</p><div class="two-fields"><label class="field">随机种子<input id="genSeed" type="number" step="1" value="${saved.seed || 20261030}"></label><label class="field">变速演出<select id="genEffects"><option value="yes">融入变速</option><option value="no">不使用变速</option></select></label></div><p class="modal-footnote">默认不使用变速：精选谱的低分评价里，过度变速是常见原因。融入变速时优先沿用当前谱的 scroll 节点；无节点则按候选段落配置温和倍率。BPM 与音符时刻保持音乐同步。</p><div class="section-caption"><span>配置权重 · 0 为关闭</span><span>按每两小节分配</span></div><div class="weight-grid">${PATTERNS.map((name, i) => `<label class="range-field">${name}<output id="weightOut${i}">${saved.weights?.[name] ?? 30}</output><input id="weight${i}" type="range" min="0" max="100" value="${saved.weights?.[name] ?? 30}" data-pattern="${i}"></label>`).join('')}</div><label class="check-line"><input id="genMulti" type="checkbox"> 允许多押（超过双手限制，默认关闭）</label><label class="field">生成前的节拍校准<select id="genTiming"><option value="measure">重新分析 BPM / 变 BPM 与 Offset（推荐）</option><option value="current">使用已人工校准的 BPMList / Offset</option></select></label><p class="field-hint">测量后先审核候选表，再生成新难度；当前原谱保留。</p><div class="modal-actions"><button id="genStart" class="primary">分析音频并开始生成 →</button></div><p class="modal-footnote">过程显示真实进度，可暂停或取消。取消会保留已写入的新难度草稿；撤销可移除本次生成。所有分析在浏览器本机执行，不调用远程 AI。</p></div>`,
  );
  $('genSpeed').value = saved.notesPerSecond || 40;
  $('genEffects').value = saved.useEffects ? 'yes' : 'no';
  $('genWriter').value = saved.writer === 'classic' ? 'classic' : 'hands';
  function collect() {
    return {
      allowMulti: $('genMulti').checked,
      maxChord: 3,
      timingMode: $('genTiming').value,
      level: C.clamp(+$('genLevel').value || 1, 1, 100),
      useEffects: $('genEffects').value === 'yes',
      notesPerSecond: +$('genSpeed').value,
      seed: +$('genSeed').value || 20261030,
      writer: $('genWriter').value,
      sensitivity: settings().sensitivity,
      weights: Object.fromEntries(PATTERNS.map((k, i) => [k, +$('weight' + i).value])),
    };
  }
  for (const el of [
    ...$$('[data-pattern]'),
    $('genLevel'),
    $('genSpeed'),
    $('genSeed'),
    $('genEffects'),
    $('genMulti'),
    $('genWriter'),
  ])
    el.oninput = () => {
      PATTERNS.forEach((k, i) => ($('weightOut' + i).textContent = $('weight' + i).value));
      session.generator = collect();
      save();
    };
  $('genStart').onclick = async () => {
    const options = collect();
    if (!Object.values(options.weights).some((n) => n > 0)) {
      toast('至少设置一种非零配置权重');
      return;
    }
    session.generator = options;
    save();
    $('modal').close();
    try {
      if (options.timingMode !== 'current')
        await measureTiming({ kind: 'generate', options, chartId: chart().id });
      else await generate(options);
    } catch (e) {
      if (!e.message.includes('取消')) toast('生成未完成：' + e.message);
    }
  };
}
$('generateBtn').onclick = generatorModal;
async function generate(options, timing = null) {
  pause();
  if (!analysis) await runAnalysis(false);
  toast('正在编排谱面，需要几秒…');
  await new Promise((r) => setTimeout(r, 60)); // let the message appear before the calculation
  const original = timing ? C.applyTiming(chart(), timing) : chart(),
    heard = { ...analysis, gridOnsets: DCRhythm.gridOnsets(original, analysis, settings()) },
    makePlan = (attempts) =>
      C.generatePlan(original, heard, referenceProfiles, {
        ...options,
        attempts,
        freqLow: settings().freqLow,
        freqHigh: settings().freqHigh,
      });
  let plan = makePlan({});
  if (!plan.notes.length) throw Error('未检测到足够鼓点，请提高灵敏度或检查音频');
  if (plan.writer === 'hands') plan = await reviewPlan(original, plan, makePlan);
  for (const n of plan.notes) delete n.bar;
  const job = beginTask('generation', '✦ 自动写谱 · 逐批写入');
  beforeChange();
  const next = C.validateChart({
    ...C.clone(original),
    id: C.uid(),
    filename: 'generated-' + Date.now() + '.mc',
    name: `Dance Cube Lv.${options.level} · AUTO`,
    level: options.level,
    tier: C.inferTier(options.level),
    notes: [],
    effects: plan.effects,
    generated: {
      engine: plan.writer === 'hands' ? 'charting-3+hands-writer-1' : 'charting-3',
      referenceLevel: plan.referenceLevel,
      options,
      patterns: plan.patterns,
      report: plan.report,
      ...(plan.hands ? { hands: plan.hands } : {}),
    },
  });
  if (next.rawMC?.meta) next.rawMC.meta.id = 0;
  session.charts.push(next);
  session.activeChartId = next.id;
  selection.clear();
  syncUI();
  rebuildCaches();
  const count = plan.notes.length,
    batch = Math.max(1, Math.round(options.notesPerSecond / 20));
  let i = 0,
    lastPersist = 0;
  while (i < count && !job.cancelled) {
    while (job.paused && !job.cancelled) await new Promise((r) => setTimeout(r, 60));
    if (job.cancelled) break;
    const added = plan.notes.slice(i, i + batch);
    next.notes.push(...added);
    i += added.length;
    rebuildCaches();
    const last = added.at(-1);
    position = Math.max(0, C.beatToTime(next, last.beat) - 0.08);
    const g = geometry();
    session.view.bottomBeat = last.beat - (g.h - g.h * 0.55) / g.px;
    $('noteCount').textContent = next.notes.length.toLocaleString();
    $('holdCount').textContent = next.notes.filter((n) => n.end !== null).length;
    updateTransport();
    setProgress(
      (i / count) * 100,
      `已写入 ${i} / ${count} 音符 · ${options.notesPerSecond} 音符/秒 · 参考 Lv.${plan.referenceLevel}`,
    );
    if (performance.now() - lastPersist > 800) {
      flushSave();
      lastPersist = performance.now();
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  const cancelled = job.cancelled;
  completeTask(
    cancelled
      ? `已取消 · 保留 ${next.notes.length} 个音符的草稿，可继续编辑或撤销`
      : `生成完成 · ${next.notes.length} 音符 · 平均 ${plan.report.rate} 音符/秒 · ${Math.round(plan.report.clear * 100)}% 落在清晰起音上` +
          (plan.hands
            ? ` · 手序复核：按不到 ${plan.hands.conflicts}、用肘等 ${plan.hands.limbs}、吃力 ${plan.hands.hard} · 重写 ${plan.hands.rewritten} 小节`
            : ''),
    cancelled ? (i / count) * 100 : 100,
  );
  position = Math.max(0, C.beatToTime(next, next.notes[0]?.beat || 0) - 0.4);
  session.view.bottomBeat = null;
  changed();
  flushSave();
  setTool('select');
  toast(cancelled ? '生成已取消，已保留当前草稿' : '新难度已生成，可以试听、框选和继续修改');
}

/*
 * 6.17.14 手序编排 review: the plan goes through the 手序分析 (js/chart/hands-worker.js); bars with notes
 * that cannot be played, need an elbow or are mostly hard are written again with other random numbers
 * (DCHandsWriter: options.attempts), up to three rounds. The plan with the lowest score is kept.
 */
async function handsReport(base, notes) {
  // 6.18.7: the 手序分析 is the optional 玩法分析 component
  const w = await DCOptional.worker('hands');
  return new Promise((resolve, reject) => {
    w.onmessage = (e) => {
      w.terminate();
      e.data.error ? reject(Error(e.data.error)) : resolve(e.data.report);
    };
    w.onerror = (e) => {
      w.terminate();
      reject(Error(e.message || '手序分析不可用'));
    };
    w.postMessage({
      id: 1,
      chart: { ...base, notes: notes.map(({ lane, beat, end }) => ({ lane, beat, end })) },
    });
  });
}
async function reviewPlan(original, plan, makePlan) {
  const base = { ...C.clone({ ...original, notes: [], rawMC: null }), mode: original.mode },
    attempts = {},
    bestAttempt = {},
    bestScore = {},
    rewritten = new Set();
  const judge = async (plan) => {
    const report = await handsReport(base, plan.notes),
      review = DCHandsWriter.review(report, (n) => plan.notes[n.inputIndex]?.bar);
    return { plan, report, review, total: [...review.bars.values()].reduce((a, x) => a + x.score, 0) };
  };
  let best = null;
  try {
    for (let round = 0; round < 4; round++) {
      toast(round ? `手序复核：重写 ${rewritten.size} 个小节（第 ${round} 轮）…` : '手序复核中…');
      const now = await judge(plan);
      // Each bar keeps the attempt that scored best.
      for (const [b, x] of now.review.bars)
        if (bestScore[b] === undefined || x.score < bestScore[b]) {
          bestScore[b] = x.score;
          bestAttempt[b] = attempts[b] || 0;
        }
      if (!best || now.total < best.total) best = now;
      if (!now.review.bad.length || round === 3) break;
      for (const b of now.review.bad) {
        attempts[b] = (attempts[b] || 0) + 1;
        rewritten.add(b);
      }
      plan = makePlan({ ...attempts });
    }
    // The best attempt of every bar together, if that is better still.
    if (rewritten.size) {
      const mixed = await judge(makePlan({ ...bestAttempt }));
      if (mixed.total < best.total) best = mixed;
    }
  } catch (err) {
    toast('手序复核不可用，保留未复核的编排：' + err.message);
    return best?.plan || plan;
  }
  const s = best.report.stats;
  best.plan.hands = {
    conflicts: s.conflicts,
    limbs: s.LE + s.RE + s.B + s.H + s.K,
    hard: s.hard,
    hardPer100: +s.hardPer100.toFixed(1),
    rewritten: rewritten.size,
  };
  return best.plan;
}
