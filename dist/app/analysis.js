/* Background task panel, audio analysis, song sections and onset candidates. */
'use strict';
/* 6.11.1: analysing on opening a song is a choice, off unless chosen (localStorage, this device only). */
const AUTO_ANALYSIS_KEY = 'dc-studio-auto-analysis';
function autoAnalysis() {
  try {
    return localStorage.getItem(AUTO_ANALYSIS_KEY) === '1';
  } catch {
    return false;
  }
}
/** 分析当前歌曲: the saved analysis when there is one, otherwise a new one. With one shown: anew. */
async function analyzeCurrent() {
  if (analysis) return runAnalysis(true);
  if (!audioBuffer) throw Error('请先导入可播放的音频');
  const ch = chart(),
    record = assetRecord(ch.audioName, ch),
    id = record && ch.audioName + ':' + DCMedia.meta(record)?.crc + ':' + ch.bpm;
  const cached = id && (await DCAnalysisCache.get(id).catch(() => null));
  if (cached?.version === 4 && chart() === ch) {
    analysisCacheId = id;
    analysis = cached;
    refreshGridOnsets();
    showAnalysisState();
    drawDirty = true;
    drawTimeline();
    return analysis;
  }
  return runAnalysis(false);
}
function showAnalysisState() {
  $('analyzeBtn').textContent = analysis ? '⌁ 重新分析当前歌曲' : '⌁ 分析当前歌曲';
  if (analysis) {
    $('analysisBadge').textContent = '分析完成';
    $('analysisStatus').innerHTML =
      `<i></i><span>${analysis.gridOnsets?.length || 0} 个网格采音候选 · ${analysis.sections.length} 段 · 频谱上限 ${Math.round(analysis.sampleRate / 2)} Hz</span>`;
  } else {
    $('analysisBadge').textContent = audioBuffer ? (autoAnalysis() ? '待分析' : '未分析') : '无音频';
    $('analysisStatus').innerHTML =
      '<i></i><span>' +
      (!audioBuffer
        ? '导入音乐以启用采音辅助'
        : autoAnalysis()
          ? '正在准备音频分析'
          : '未分析 · 需要波形、鼓点或段落时点“分析当前歌曲”') +
      '</span>';
  }
}
function beginTask(type, title) {
  task = { type, paused: false, cancelled: false };
  $('taskPanel').hidden = false;
  $('taskTitle').textContent = title;
  $('taskPause').hidden = false;
  $('taskCancel').hidden = false;
  $('taskDismiss').hidden = true;
  $('taskPause').textContent = '暂停';
  setProgress(0, '准备中…');
  return task;
}
function setProgress(value, detail) {
  $('taskProgress').value = value;
  $('taskPercent').textContent = Math.round(value) + '%';
  if (detail) $('taskDetail').textContent = detail;
}
function completeTask(detail, percent = 100) {
  setProgress(percent, detail);
  $('taskPause').hidden = true;
  $('taskCancel').hidden = true;
  $('taskDismiss').hidden = false;
  task = null;
}
let rejectAnalysis = null;
function cancelAnalysis() {
  if (worker) {
    worker.terminate();
    worker = null;
  }
  if (rejectAnalysis) {
    rejectAnalysis(Error('已取消音频分析'));
    rejectAnalysis = null;
  }
  analysisPromise = null;
  if (task?.type === 'analysis' || task?.type === 'timing') {
    completeTask('分析已取消；可点击“重新分析音频”继续', 0);
    $('analysisBadge').textContent = '已取消';
  }
}
async function runAnalysis(force = false) {
  if (!audioBuffer) throw Error('请先导入可播放的音频');
  if (analysis && !force) return analysis;
  if (analysisPromise && !force) return analysisPromise;
  if (task?.type === 'generation' || task?.type === 'timing') throw Error('请先完成或取消当前任务');
  if (force) cancelAnalysis();
  const ch = chart(),
    record = assetRecord(ch.audioName, ch),
    // (6.17.14: the music may be decoded while its file is no longer in memory — 谱面按需读取)
    key = ch.audioName + ':' + (DCMedia.meta(record)?.crc ?? 'decoded-' + audioBuffer.length) + ':' + ch.bpm;
  analysisCacheId = key;
  const capturedName = ch.audioName,
    capturedRevision = libraryRevision;
  beginTask('analysis', '⌁ 音频频谱与段落分析');
  $('analysisBadge').textContent = '正在分析';
  const buffer = audioBuffer,
    sr = Math.min(44100, buffer.sampleRate),
    length = Math.ceil(buffer.duration * sr),
    mono = new Float32Array(length),
    ratio = buffer.sampleRate / sr;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i++)
      mono[i] += (data[Math.min(data.length - 1, Math.floor(i * ratio))] || 0) / buffer.numberOfChannels;
  }
  worker = new Worker('js/chart/analysis-worker.js?v=6.17.15');
  const currentWorker = worker;
  analysisPromise = new Promise((resolve, reject) => {
    rejectAnalysis = reject;
    currentWorker.onmessage = async (e) => {
      if (currentWorker !== worker) return;
      const m = e.data;
      if (m.type === 'progress') setProgress(m.value, m.detail);
      if (m.type === 'error') {
        worker.terminate();
        worker = null;
        rejectAnalysis = null;
        analysisPromise = null;
        completeTask('分析失败：' + m.message, 0);
        $('analysisBadge').textContent = '分析失败';
        reject(Error(m.message));
      }
      if (m.type === 'done') {
        worker.terminate();
        worker = null;
        rejectAnalysis = null;
        analysisPromise = null;
        if (chart().audioName !== capturedName) {
          reject(Error('音乐已更换'));
          return;
        }
        analysis = m.analysis;
        refreshGridOnsets();
        try {
          await DCAnalysisCache.put(key, analysis);
        } catch (e) {
          toast('分析已完成；缓存写入失败，下次需重新分析');
        }
        if (capturedRevision !== libraryRevision) {
          resolve(null);
          return;
        }
        showAnalysisState();
        drawDirty = true;
        drawTimeline();
        completeTask(
          `完成 · ${analysis.gridOnsets?.length || 0} 个网格采音候选，${analysis.sections.length} 个段落（主副歌为推测）`,
        );
        resolve(analysis);
      }
    };
    currentWorker.onerror = (e) => {
      currentWorker.terminate();
      if (worker === currentWorker) worker = null;
      rejectAnalysis = null;
      analysisPromise = null;
      completeTask('分析中断：' + (e.message || 'Worker 无法启动'), 0);
      $('analysisBadge').textContent = '分析失败';
      reject(Error(e.message || '音频分析失败'));
    };
    currentWorker.postMessage({ type: 'analyze', samples: mono.buffer, sampleRate: sr, bpm: ch.bpm }, [
      mono.buffer,
    ]);
  });
  return analysisPromise;
}
$('taskPause').onclick = () => {
  if (!task) return;
  task.paused = !task.paused;
  task.autoPaused = false;
  $('taskPause').textContent = task.paused ? '继续' : '暂停';
  if (task.type === 'analysis' || task.type === 'timing')
    worker?.postMessage({ type: 'pause', value: task.paused });
  $('taskDetail').textContent = task.paused
    ? '已暂停，可继续或取消'
    : task.type === 'analysis'
      ? '继续分析音频…'
      : '继续逐批写入音符…';
};
$('taskCancel').onclick = () => {
  if (!task) return;
  const origin = task.type === 'timing' ? timingOrigin : null;
  if (task.type === 'analysis' || task.type === 'timing') cancelAnalysis();
  else task.cancelled = true;
  if (origin?.kind === 'create') creationWizard(origin.newAudio, true);
};
$('taskDismiss').onclick = () => ($('taskPanel').hidden = true);
$('analyzeBtn').onclick = () =>
  analyzeCurrent().catch((e) => {
    if (!e.message.includes('取消')) toast(e.message);
  });
$('autoAnalysis').checked = autoAnalysis();
$('autoAnalysis').onchange = () => {
  try {
    localStorage.setItem(AUTO_ANALYSIS_KEY, $('autoAnalysis').checked ? '1' : '0');
  } catch {}
  showAnalysisState();
  if ($('autoAnalysis').checked && audioBuffer && !analysis && !analysisPromise)
    analyzeCurrent().catch(() => {});
};
function segmentsModal() {
  if (!analysis) {
    toast('请先完成音频分析');
    return;
  }
  let draft = C.clone(analysis.sections);
  function paint() {
    openModal(
      header('段落标记与双轨修正') +
        `<div class="modal-content"><p class="modal-copy">能量、频谱相似度与节奏规律只能给出主副歌候选。可在此更改时间、轨道与颜色；重复字母表示相似片段，均可作为采音参考。</p><div class="segment-row"><span>开始 / 秒</span><span>结束 / 秒</span><span>标记轨道</span><span>颜色</span><span></span></div><div id="segmentRows">${draft.map((s, i) => `<div class="segment-row" data-segment="${i}"><input data-prop="start" type="number" min="0" step="0.01" value="${s.start.toFixed(2)}" aria-label="段落开始"><input data-prop="end" type="number" min="0" step="0.01" value="${s.end.toFixed(2)}" aria-label="段落结束"><select data-prop="kind" aria-label="主副歌分类"><option value="verse" ${s.kind === 'verse' ? 'selected' : ''}>主歌候选 ${s.repeat ? '· ' + s.repeat : ''}</option><option value="chorus" ${s.kind === 'chorus' ? 'selected' : ''}>副歌候选 ${s.repeat ? '· ' + s.repeat : ''}</option></select><input data-prop="color" type="color" value="${s.color}" aria-label="段落颜色"><button data-remove="${i}" title="删除段落">×</button></div>`).join('')}</div><div class="modal-actions"><button id="addSegment">当前位置加标记</button><button id="saveSegments" class="primary">保存修正</button></div><p class="modal-footnote">保存的手动标记会随浏览器项目保留；“重新分析”会重新生成自动结果。</p></div>`,
    );
    $$('[data-segment]').forEach((row) =>
      row.querySelectorAll('input,select').forEach(
        (el) =>
          (el.onchange = () => {
            const s = draft[+row.dataset.segment],
              prop = el.dataset.prop;
            s[prop] = ['start', 'end'].includes(prop) ? +el.value : el.value;
            s.manual = true;
          }),
      ),
    );
    $$('[data-remove]').forEach(
      (b) =>
        (b.onclick = () => {
          draft.splice(+b.dataset.remove, 1);
          paint();
        }),
    );
    $('addSegment').onclick = () => {
      draft.push({
        start: position,
        end: Math.min(analysis.duration, position + 8),
        kind: 'verse',
        repeat: '',
        color: '#77b7d9',
        manual: true,
      });
      paint();
    };
    $('saveSegments').onclick = async () => {
      if (
        draft.some(
          (s) =>
            !Number.isFinite(s.start) ||
            !Number.isFinite(s.end) ||
            s.start < 0 ||
            s.end <= s.start ||
            s.end > analysis.duration + 0.05,
        )
      ) {
        toast('请检查段落时间范围');
        return;
      }
      draft.sort((a, b) => a.start - b.start);
      analysis.sections = draft;
      await DCAnalysisCache.put(analysisCacheId, analysis).catch(() => toast('标记缓存失败'));
      showAnalysisState();
      drawDirty = true;
      drawTimeline();
      $('modal').close();
      toast('段落修正已保存');
    };
  }
  paint();
}
$('segmentsBtn').onclick = segmentsModal;
function normalizeFrequencyRange(changed) {
  if (!session) return;
  const bounds = analysis?.frequencyBounds || {
      min: 20,
      max: audioBuffer ? audioBuffer.sampleRate / 2 : 22050,
    },
    audioKey = activeSong().id + chart().audioName;
  if (analysis && frequencyAudioKey !== audioKey) {
    frequencyAudioKey = audioKey;
    settings().freqLow = activeSong().frequencyRange?.low ?? bounds.min;
    settings().freqHigh = activeSong().frequencyRange?.high ?? bounds.max;
  }
  const lo = Math.max(1, Math.floor(bounds.min)),
    hi = Math.ceil(bounds.max);
  for (const id of ['freqLow', 'freqHigh']) {
    $(id).min = lo;
    $(id).max = hi;
    settings()[id] = C.clamp(+settings()[id], lo, hi);
  }
  if (settings().freqLow > settings().freqHigh) {
    if (changed === 'freqLow') settings().freqHigh = settings().freqLow;
    else settings().freqLow = settings().freqHigh;
  }
  for (const id of ['freqLow', 'freqHigh']) $(id).value = settings()[id];
  $('frequencyRangeValue').textContent =
    Math.round(settings().freqLow) + '—' + Math.round(settings().freqHigh) + ' Hz';
  $('frequencyBounds').textContent = `本音频有效频谱边界 ${lo}—${hi} Hz`;
  if (changed) activeSong().frequencyRange = { low: settings().freqLow, high: settings().freqHigh };
}
function refreshGridOnsets() {
  if (!analysis || !session) return;
  normalizeFrequencyRange();
  const ch = chart(),
    s = settings(),
    key = JSON.stringify([
      ch.id,
      ch.bpm,
      ch.timings,
      ch.offset,
      ch.audioBeat,
      s.freqLow,
      s.freqHigh,
      s.sensitivity,
      analysis.duration,
    ]);
  if (gridSignature === key && analysis.gridOnsets) return;
  gridSignature = key;
  analysis.gridOnsets = DCRhythm.gridOnsets(ch, analysis, s);
  normalizeFrequencyRange();
}
function onsetListModal() {
  if (!analysis) {
    toast('请先分析音频');
    return;
  }
  refreshGridOnsets();
  const points = analysis.gridOnsets || [];
  openModal(
    header('自动采音候选 · 分拍定位') +
      `<div class="modal-content"><p class="modal-copy">优先 1/1、1/2、1/4 网格，其次 1/8 及更密细分；1/3、1/6 需要片段内多点支持。标记是候选，BPM / Offset 不准时应先校准。点击时间定位。</p><div class="node-scroll onset-table"><table><thead><tr><th>分拍 [大拍,分子,分母]</th><th>音频时间</th><th>误差</th><th>类型</th></tr></thead><tbody>${points
        .slice(0, 3000)
        .map(
          (o) =>
            `<tr><td>${o.label}</td><td><button data-onset-time="${o.time}">${fmt(o.time, true)}</button></td><td>${o.errorMs.toFixed(1)} ms</td><td>${o.kind}</td></tr>`,
        )
        .join(
          '',
        )}</tbody></table></div><p class="field-hint">${points.length} 个候选；分拍坐标例如 [128,3,8] 表示第 128 拍第 3 条 1/8 线。</p></div>`,
  );
  $$('[data-onset-time]').forEach(
    (b) =>
      (b.onclick = () => {
        seek(+b.dataset.onsetTime, true);
        $('modal').close();
      }),
  );
}
