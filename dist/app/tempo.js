/* BPM / Offset: creation wizard, local measurement, review and the BPMList dialog. */
'use strict';
function creationWizard(newAudio = false, manualOnly = false) {
  pause();
  const current = chart();
  openModal(
    header(newAudio ? '新音乐：先建立节拍网格' : '创建空白谱面 · 节拍设置') +
      `<div class="modal-content"><p class="modal-copy">先校准节拍，再开始写谱。自动测量会分析变 BPM 和首拍；你也可以手动输入。取消整个窗口将不创建谱面。</p><form id="createTimingForm"><div class="two-fields"><label class="field">难度等级<input id="createLevel" type="number" min="0" max="100" step="1" value="12" required></label><label class="field">节拍来源<select id="createMode"><option value="measure">本地自动测量 BPM / Offset</option><option value="manual">不自动测量 · 手动输入第一段 BPM</option>${!newAudio ? '<option value="reuse">沿用当前已校准的 BPMList / Offset</option>' : ''}</select></label></div><div id="manualTimingFields" hidden><label class="field">第一段 BPM · 必填，覆盖整曲<input id="createBpm" type="number" min="0.01" max="2000" step="any" placeholder="请输入 BPM，例如 120"></label><p class="field-hint">手动模式初始 Offset = 0、音轨起拍 = 0；后续可在左侧 BPMList 添加分段。</p></div><div class="modal-actions"><button id="createSubmit" type="submit" class="primary">下一步</button></div></form></div>`,
  );
  $('createMode').value = manualOnly ? 'manual' : 'measure';
  const update = () => {
    const manual = $('createMode').value === 'manual';
    $('manualTimingFields').hidden = !manual;
    $('createBpm').required = manual;
    $('createSubmit').textContent = $('createMode').value === 'measure' ? '测量节拍 →' : '创建空白谱面';
  };
  $('createMode').onchange = update;
  update();
  $('createTimingForm').onsubmit = async (e) => {
    e.preventDefault();
    const mode = $('createMode').value,
      level = +$('createLevel').value,
      bpm = +$('createBpm').value;
    if (level < 0 || level > 100) return;
    if (mode === 'manual' && (!(bpm > 0) || bpm > 2000)) {
      toast('请先输入有效的第一段 BPM');
      return;
    }
    const origin = { kind: 'create', chartId: current.id, level, newAudio };
    if (mode === 'measure') {
      if (!audioBuffer) {
        toast('请先导入音乐，或切换到手动填写 BPM');
        return;
      }
      $('modal').close();
      measureTiming(origin).catch((err) => {
        if (!err.message.includes('取消')) toast(err.message);
      });
    } else {
      const timing =
        mode === 'manual' ? { bpm, offset: 0, timings: [], method: 'manual', confidence: 1 } : null;
      createBlankChart(origin, timing);
      $('modal').close();
    }
  };
}
function createBlankChart(origin, timing) {
  if (origin.chartId !== chart().id) {
    toast('当前谱面已切换，请重新创建');
    return;
  }
  pause();
  const original = timing ? C.applyTiming(chart(), timing) : chart();
  beforeChange();
  const next = C.validateChart({
    ...C.clone(original),
    id: C.uid(),
    filename: 'chart-' + Date.now() + '.mc',
    name: 'Dance Cube Lv.' + origin.level,
    level: origin.level,
    tier: C.inferTier(origin.level),
    mode: 'classic',
    readOnly: false,
    shownotes: undefined,
    showDataVersion: undefined,
    showSource: undefined,
    showStats: undefined,
    notes: [],
    effects: [],
    generated: null,
  });
  if (next.rawMC?.meta) next.rawMC.meta.id = 0;
  session.charts.push(next);
  session.activeChartId = next.id;
  selection.clear();
  position = 0;
  session.view.bottomBeat = null;
  changed();
  flushSave();
  toast('空白谱面已创建，BPMList 已覆盖整曲');
}
async function measureTiming(origin = { kind: 'calibrate', chartId: chart().id }) {
  if (!audioBuffer) throw Error('请先导入音乐');
  if (task?.type === 'generation' || task?.type === 'timing') throw Error('请先完成当前任务');
  pause();
  cancelAnalysis();
  timingOrigin = origin;
  const captured = chart().id,
    record = assetRecord(chart().audioName),
    signature = C.crc32(record.data),
    buffer = audioBuffer,
    sr = Math.min(44100, buffer.sampleRate),
    length = Math.ceil(buffer.duration * sr),
    mono = new Float32Array(length);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++)
      mono[i] +=
        (data[Math.min(data.length - 1, Math.floor((i * buffer.sampleRate) / sr))] || 0) /
        buffer.numberOfChannels;
  }
  beginTask('timing', '⌁ 本地 BPM / 变 BPM 与 Offset 校准');
  $('analysisBadge').textContent = '测量节拍';
  worker = new Worker('js/chart/analysis-worker.js?v=6.17.11');
  const currentWorker = worker;
  return new Promise((resolve, reject) => {
    rejectAnalysis = reject;
    const fail = (message) => {
      currentWorker.terminate();
      if (worker === currentWorker) worker = null;
      rejectAnalysis = null;
      completeTask(message, 0);
      showAnalysisState();
      if (origin.kind === 'create') creationWizard(origin.newAudio, true);
      reject(Error(message));
    };
    currentWorker.onerror = (e) => fail(e.message || '本地测量未完成');
    currentWorker.onmessage = (e) => {
      if (worker !== currentWorker) return;
      const m = e.data;
      if (m.type === 'progress') setProgress(m.value, m.detail);
      else if (m.type === 'error') fail(m.message);
      else if (m.type === 'timingDone') {
        currentWorker.terminate();
        worker = null;
        rejectAnalysis = null;
        if (chart().id !== captured || C.crc32(assetRecord(chart().audioName).data) !== signature) {
          fail('音乐或当前谱面已改变，测量结果未应用');
          return;
        }
        pendingTiming = m.timing;
        session.timingDraft = { result: pendingTiming, origin, chartId: captured };
        save();
        completeTask('BPM 与 Offset 候选已计算，请审核并试听');
        showAnalysisState();
        renderBPMList();
        timingReview();
        resolve(pendingTiming);
      }
    };
    currentWorker.postMessage(
      {
        type: 'timing',
        samples: mono.buffer,
        sampleRate: sr,
        options: {
          min: session.settings.tempoMin || 70,
          max: session.settings.tempoMax || 300,
          hint: chart().bpm,
          variable: true,
        },
      },
      [mono.buffer],
    );
  });
}
function timingSettings() {
  if (!mutationAllowed()) return;
  openModal(
    header('本地节拍测量') +
      `<div class="modal-content"><div class="local-engine">● 浏览器本地 · 不调用 API · 不上传音频</div><p class="modal-copy">逐窗估计 BPM、分割速度变化、拟合首拍相位。BPM 与首拍是候选，请用节拍器核对。限制范围可减少半速 / 倍速歧义。</p><form id="timingMeasureForm"><div class="two-fields"><label class="field">最低 BPM<input id="tempoMin" type="number" min="20" max="599" value="${settings().tempoMin || 70}" required></label><label class="field">最高 BPM<input id="tempoMax" type="number" min="21" max="600" value="${settings().tempoMax || 300}" required></label></div><div class="modal-actions"><button type="submit" class="primary">重新测量全曲 BPM / Offset</button></div></form></div>`,
  );
  $('timingMeasureForm').onsubmit = (e) => {
    e.preventDefault();
    const min = +$('tempoMin').value,
      max = +$('tempoMax').value;
    if (!(min > 0 && max > min && max <= 600)) {
      toast('BPM 范围需递增且不超过 600');
      return;
    }
    settings().tempoMin = min;
    settings().tempoMax = max;
    save();
    $('modal').close();
    measureTiming().catch((err) => {
      if (!err.message.includes('取消')) toast(err.message);
    });
  };
}
function timingReview() {
  const draft = session.timingDraft;
  if (!draft) {
    toast('没有待审核的测量结果');
    return;
  }
  if (draft.chartId !== chart().id) {
    toast('请切换回测量时的谱面后审核候选');
    return;
  }
  pendingTiming = draft.result;
  timingOrigin = draft.origin;
  const result = pendingTiming;
  openModal(
    header('审核 BPM / Offset 候选') +
      `<div class="modal-content"><div class="local-engine">本地计算完成 · ${result.segments.length} 个 BPM 段 · 可信度 ${(result.confidence * 100).toFixed(0)}%</div><p class="modal-copy">${esc(result.warnings.join(' '))}</p><div class="two-fields"><label class="field">初始 BPM<input id="reviewBpm" type="number" min="0.01" max="2000" step="any" value="${result.bpm}"></label><label class="field">Offset · Malody ms<input id="reviewOffset" type="number" step="0.01" value="${result.offset}"></label></div><p class="field-hint">首拍候选：音频 ${result.firstBeat.toFixed(4)} 秒。音轨起拍归零，Offset = −首拍秒数 × 1000。应用后可整次撤销。</p>${
        timingOrigin.kind === 'calibrate' && chart().notes.length && !isShow()
          ? `<fieldset class="settings-group"><legend>已有的 ${chart().notes.length} 个音符</legend><label class="check-line"><input type="radio" name="reviewNotes" value="align" checked><span><b>对线（推荐）</b> · 音符保持原来的发声时刻，再逐个落到新的拍线上</span></label><label class="check-line"><input type="radio" name="reviewNotes" value="beats"><span><b>保留拍数</b> · 音符仍在原来的拍上，时刻随新的 BPM 移动</span></label>${session.charts.filter((c) => c.mode !== 'show').length > 1 ? `<label class="check-line"><input id="reviewAllCharts" type="checkbox"> 同时应用到本曲使用同一音乐的其他经典难度</label>` : ''}</fieldset>`
          : ''
      }<div class="timing-review-rows"><div class="timing-review-row"><span>生效拍 / 连续可编辑</span><span>BPM</span><span>音频位置</span><span></span></div><div id="reviewRows">${result.timings.map((n, i) => `<div class="timing-review-row" data-review-row><input data-beat type="text" value="[${C.beatParts(n.beat).join(',')}]" aria-label="BPM 节点生效拍"><input data-bpm type="number" min="0.01" max="2000" step="any" value="${n.bpm}" aria-label="BPM 节点数值"><span>${fmt(n.time, true)}<small>候选 ${(n.confidence * 100).toFixed(0)}%</small></span><button data-delete-row>×</button></div>`).join('')}</div></div><details class="timing-windows"><summary>逐窗 BPM / 分段诊断（${result.windows?.length || 0} 个窗口）</summary><p class="field-hint">窗口会重叠；低匹配度可能来自切分、静音或变 BPM，不能直接当作生效节点。可在上表添加并微调边界。</p><table><thead><tr><th>音频范围</th><th>BPM 候选</th><th>匹配度</th></tr></thead><tbody>${(result.windows || []).map((w) => `<tr><td>${fmt(w.start)}—${fmt(w.end)}</td><td>${w.bpm.toFixed(3)}</td><td>${(w.confidence * 100).toFixed(0)}%</td></tr>`).join('')}</tbody></table></details><div class="button-row"><button id="reviewAdd">＋ BPM 分段</button><button id="reviewHalf">初始 BPM ÷ 2</button><button id="reviewDouble">初始 BPM × 2</button></div><label class="field">应用候选后试听<select id="reviewAudition"><option value="yes">开启节拍器，并从首拍附近播放</option><option value="no">暂不播放</option></select></label><div class="modal-actions"><button id="reviewManual">取消测量 / 手动设置</button><button id="reviewApply" class="primary">${timingOrigin.kind === 'generate' ? '使用候选并生成新难度' : timingOrigin.kind === 'create' ? '使用候选创建空白谱面' : '应用到当前 BPMList / Offset'}</button></div></div>`,
  );
  const bind = () =>
    $$('[data-delete-row]').forEach((b) => (b.onclick = () => b.closest('[data-review-row]').remove()));
  bind();
  $('reviewAdd').onclick = () => {
    $('reviewRows').insertAdjacentHTML(
      'beforeend',
      `<div class="timing-review-row" data-review-row><input data-beat type="text" value="${Math.max(1, Math.round(C.timeToBeat(chart(), position)))}" aria-label="BPM 节点生效拍"><input data-bpm type="number" min="0.01" max="2000" step="any" value="${result.bpm}" aria-label="BPM 节点数值"><span>手动</span><button data-delete-row>×</button></div>`,
    );
    bind();
  };
  $('reviewHalf').onclick = () => ($('reviewBpm').value = +$('reviewBpm').value / 2);
  $('reviewDouble').onclick = () => ($('reviewBpm').value = +$('reviewBpm').value * 2);
  $('reviewManual').onclick = () => {
    const origin = timingOrigin;
    delete session.timingDraft;
    pendingTiming = null;
    save();
    renderBPMList();
    if (origin.kind === 'create') creationWizard(origin.newAudio, true);
    else timingModal();
  };
  $('reviewApply').onclick = async () => {
    try {
      const r = {
        ...result,
        bpm: +$('reviewBpm').value,
        offset: +$('reviewOffset').value,
        timings: $$('[data-review-row]').map((row) => ({
          beat: C.parseBeat(row.querySelector('[data-beat]').value),
          bpm: +row.querySelector('[data-bpm]').value,
        })),
      };
      if (
        !Number.isFinite(r.offset) ||
        !$('reviewBpm').value ||
        !$('reviewOffset').value ||
        $$('[data-review-row] input').some((el) => !el.value)
      )
        throw Error('请填写完整 BPM / Offset 数值');
      C.applyTiming(chart(), r);
      const audition = $('reviewAudition').value === 'yes',
        origin = timingOrigin;
      $('modal').close();
      if (origin.kind === 'generate') {
        await generate(origin.options, r);
      } else if (origin.kind === 'create') createBlankChart(origin, r);
      else {
        pause();
        beforeChange();
        const align = document.querySelector('[name="reviewNotes"]:checked')?.value === 'align',
          targets = $('reviewAllCharts')?.checked
            ? session.charts.filter((c) => c.mode !== 'show' && c.audioName === chart().audioName)
            : [chart()],
          reports = [];
        // Everything is calculated first, so that an error leaves all charts as they were.
        const results = targets.map((ch) => {
          if (!align) return C.applyTiming(ch, r);
          const result = DCRealign.realign(ch, r);
          reports.push(result.report);
          return result.chart;
        });
        targets.forEach((ch, i) => Object.assign(ch, results[i]));
        selection.clear();
        changed();
        toast('BPMList / Offset 已更新' + realignText(reports) + '，可撤销恢复');
      }
      delete session.timingDraft;
      pendingTiming = null;
      renderBPMList();
      save();
      if (audition && origin.kind !== 'generate') {
        settings().beatSound.enabled = true;
        settings().metronome = true;
        seek(Math.max(0, -r.offset / 1000 - 0.5), true);
        syncUI();
        await play();
      }
    } catch (e) {
      toast('未应用：' + e.message);
    }
  };
}
function realignText(reports) {
  if (!reports.length) return '';
  const sum = (key) => reports.reduce((s, r) => s + r[key], 0),
    notes = sum('notes') || 1;
  return ` · ${sum('aligned')} / ${sum('notes')} 个音符已对线，平均移动 ${(reports.reduce((s, r) => s + r.mean * r.notes, 0) / notes).toFixed(1)} ms，最大 ${Math.max(...reports.map((r) => r.largest)).toFixed(0)} ms`;
}
/* Puts the notes on the lines of the BPMList the chart already has. */
function realignNotes() {
  if (!mutationAllowed()) return;
  if (isShow()) {
    toast('秀谱暂不支持对线');
    return;
  }
  if (!chart().notes.length) {
    toast('当前谱面没有音符');
    return;
  }
  try {
    const { chart: next, report } = DCRealign.realign(chart(), null);
    if (!report.moved) {
      toast('所有音符都已经在拍线上');
      return;
    }
    pause();
    beforeChange();
    Object.assign(chart(), next);
    selection.clear();
    changed();
    toast('对线完成' + realignText([report]) + '，可撤销恢复');
  } catch (e) {
    toast('对线未完成：' + e.message);
  }
}
$('realignBtn').onclick = realignNotes;
let tapTimes = [];
$('tapBpmBtn').onclick = () => {
  if (!mutationAllowed()) return;
  const now = performance.now() / 1000;
  if (tapTimes.length && now - tapTimes.at(-1) > 2.5) tapTimes = [];
  tapTimes.push(now);
  if (tapTimes.length > 17) tapTimes.shift();
  if (tapTimes.length < 4) {
    toast(`TAP ${tapTimes.length} / 4 · 按节拍继续点击`);
    return;
  }
  const gaps = tapTimes
      .slice(1)
      .map((t, i) => t - tapTimes[i])
      .sort((a, b) => a - b),
    median = gaps[Math.floor(gaps.length / 2)],
    valid = gaps.filter((g) => Math.abs(g / median - 1) < 0.22),
    bpm = +(60 / (valid.reduce((a, b) => a + b, 0) / valid.length)).toFixed(3);
  if (bpm <= 0 || bpm > 2000) return;
  pause();
  beforeChange();
  chart().bpm = bpm;
  chart().timingCalibration = { method: 'manual-tap', at: Date.now() };
  changed();
  toast(`初始 BPM 已设为 ${bpm} · TAP ${tapTimes.length} 次，可撤销`);
};
$('setFirstBeatBtn').onclick = () => {
  if (!mutationAllowed()) return;
  pause();
  beforeChange();
  chart().offset = +(-position * 1000).toFixed(2);
  chart().audioBeat = 0;
  chart().timingCalibration = { method: 'manual-first-beat', at: Date.now() };
  changed();
  toast('当前音频位置已设为第 0 拍，Offset = ' + chart().offset + ' ms');
};

$('measureTimingBtn').onclick = timingSettings;
$('timingDraftBtn').onclick = timingReview;

/* 6.17.0: BPMList (when beats fall) and 变速 Effect.scroll (how fast the notes fall) are two windows. */
const timingGuard = () => {
  if (!editableChart()) return false;
  if (task?.type === 'generation') {
    toast('生成完成后可以编辑节奏与变速');
    return false;
  }
  return true;
};
$('bpmListBtn').onclick = () => timingGuard() && timingModal('bpm');
$('timingBtn').onclick = () => timingGuard() && timingModal('effect');
/* The BPMList is no longer listed in the side panel (6.17.0); its button shows how many nodes there are. */
function renderBPMList() {
  $('timingDraftBtn').hidden = !session.timingDraft;
}
function timingModal(kind = 'bpm') {
  const ch = chart(),
    current = Math.max(0, Math.round(C.timeToBeat(ch, position) * settings().snap) / settings().snap);
  const bpmPart = `<div class="timing-section timing-bpm"><p class="modal-copy"><b>BPMList 决定每一拍落在音乐的什么时刻</b>，也就是判定时间。改 BPM 会移动之后所有拍子的时间，音符跟着拍子走。支持 MC 大拍数组输入，例如 [110,0,4]、[128,3,8]。</p><div class="node-scroll">${[{ beat: 0, bpm: ch.bpm }, ...ch.timings].map((n) => `<div class="timing-row"><button data-tempo-edit="${n.beat}">${beatLabel(n.beat)}</button><b>${n.bpm} BPM</b><button data-tempo-seek="${n.beat}" title="跳到这里">${fmt(Math.max(0, C.beatToTime(ch, n.beat)), true)}</button>${n.beat ? `<button data-tempo-remove="${n.beat}">×</button>` : '<small>初始</small>'}</div>`).join('')}</div><form id="tempoForm" class="inline-fields">${beatInput(current, 'tempoBeat', '生效拍')}<label class="field">BPM<input id="tempoBpm" type="number" min="0.01" max="2000" step="any" value="${bpmAt(current)}" required></label><button type="submit">添加 / 更新</button></form></div>`,
    effectPart = `<div class="timing-section timing-effect"><p class="modal-copy"><b>变速（Effect.scroll）只改变音符下落的快慢</b>，不改变判定时间。实际流速 = 基础流速 × 倍率，不额外乘 BPM 比值；负倍率与停流（0）保留。</p><div class="node-scroll">${
      ch.effects
        .filter((e) => 'scroll' in e)
        .map(
          (e) =>
            `<div class="timing-row"><button data-effect-edit="${C.beatValue(e.beat)}">${beatLabel(C.beatValue(e.beat))}</button><b>× ${e.scroll}</b><button data-effect-remove="${C.beatValue(e.beat)}">×</button></div>`,
        )
        .join('') || '<p class="field-hint">没有节点，全程倍率为 1。</p>'
    }</div><form id="effectForm" class="inline-fields">${beatInput(current, 'effectBeat', '生效拍')}<label class="field">倍率<input id="effectScroll" type="number" step="any" value="1" required></label><button type="submit">添加 / 更新</button></form></div>`;
  openModal(
    header(kind === 'bpm' ? '♩ BPMList · 节拍时间' : '≋ 变速设定 · 下落速度') +
      `<div class="modal-content">${kind === 'bpm' ? bpmPart : effectPart}<p class="field-hint">${kind === 'bpm' ? '要改音符下落的快慢，请用“变速设定”。' : '要改拍子的时间（BPM），请用“BPMList”。'}<button type="button" class="link-button" id="timingOther">${kind === 'bpm' ? '打开变速设定' : '打开 BPMList'}</button></p></div>`,
  );
  $('timingOther').onclick = () => timingModal(kind === 'bpm' ? 'effect' : 'bpm');
  $$('[data-tempo-seek]').forEach(
    (b) => (b.onclick = () => seek(C.beatToTime(ch, +b.dataset.tempoSeek), true)),
  );
  $$('[data-tempo-edit]').forEach(
    (b) =>
      (b.onclick = () => {
        $('tempoBeat').value = '[' + C.beatParts(+b.dataset.tempoEdit).join(',') + ']';
        $('tempoBpm').value = bpmAt(+b.dataset.tempoEdit);
      }),
  );
  $$('[data-effect-edit]').forEach(
    (b) =>
      (b.onclick = () => {
        $('effectBeat').value = '[' + C.beatParts(+b.dataset.effectEdit).join(',') + ']';
        $('effectScroll').value = ch.effects.find(
          (e) => C.beatValue(e.beat) === +b.dataset.effectEdit,
        ).scroll;
      }),
  );
  $$('[data-tempo-remove]').forEach(
    (b) =>
      (b.onclick = () => {
        pause();
        beforeChange();
        ch.timings = ch.timings.filter((n) => n.beat !== +b.dataset.tempoRemove);
        changed();
        timingModal(kind);
      }),
  );
  $$('[data-effect-remove]').forEach(
    (b) =>
      (b.onclick = () => {
        pause();
        beforeChange();
        ch.effects = ch.effects
          .map((e) => {
            if (C.beatValue(e.beat) === +b.dataset.effectRemove) {
              const v = C.clone(e);
              delete v.scroll;
              return v;
            }
            return e;
          })
          .filter((e) => Object.keys(e).length > 1);
        changed();
        timingModal(kind);
      }),
  );
  if ($('tempoForm'))
    $('tempoForm').onsubmit = (e) => {
      e.preventDefault();
      try {
        const beat = inputBeat('tempoBeat'),
          bpm = +$('tempoBpm').value;
        if (beat < 0 || !(bpm > 0 && bpm <= 2000)) throw Error('请输入有效 BPM 与非负拍数');
        pause();
        beforeChange();
        if (beat === 0) ch.bpm = bpm;
        else {
          ch.timings = ch.timings.filter((n) => Math.abs(n.beat - beat) > 1e-8);
          ch.timings.push({ beat, bpm });
          ch.timings.sort((a, b) => a.beat - b.beat);
        }
        changed();
        timingModal(kind);
      } catch (err) {
        toast(err.message);
      }
    };
  if ($('effectForm'))
    $('effectForm').onsubmit = (e) => {
      e.preventDefault();
      try {
        const beat = inputBeat('effectBeat'),
          scroll = +$('effectScroll').value;
        if (beat < 0 || !Number.isFinite(scroll)) throw Error('请输入有效拍数与流速倍率');
        pause();
        beforeChange();
        const existing = ch.effects.find((n) => Math.abs(C.beatValue(n.beat) - beat) < 1e-8);
        if (existing) existing.scroll = scroll;
        else ch.effects.push({ beat: C.beatArray(beat), scroll });
        ch.effects.sort((a, b) => C.beatValue(a.beat) - C.beatValue(b.beat));
        changed();
        timingModal(kind);
      } catch (err) {
        toast(err.message);
      }
    };
}
