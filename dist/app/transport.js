/* Audio graph, play / pause / seek and the song timeline. */
'use strict';
function totalSeconds() {
  if (!session) return 1;
  const last = noteCache.reduce((m, n) => Math.max(m, n.end ?? n.time), 0);
  return Math.max(1, audioBuffer?.duration || 0, last + 0.7);
}
function bpmAt(b) {
  let bpm = chart().bpm;
  for (const t of chart().timings)
    if (t.beat <= b) bpm = t.bpm;
    else break;
  return bpm;
}
function getAudio() {
  if (!audioContext) {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioContext.createGain();
    masterGain.gain.value = (session?.settings.volume ?? 65) / 100;
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.75;
    analyser.connect(masterGain);
    masterGain.connect(audioContext.destination);
    // 6.21.1: the sounds (节拍音, 正解音) have their own volumes, not the music's
    sfxGain = audioContext.createGain();
    sfxGain.connect(audioContext.destination);
  }
  return audioContext;
}
let sfxGain = null;
/* 6.21.1: the sound settings of one kind, with the delays and the uploaded sound's lead of 节拍音. */
function soundPrefs(key) {
  const b = settings().beatSound,
    p = settings()[key] || b;
  return { ...p, delay1Ms: b.delay1Ms, delay2Ms: b.delay2Ms, customName: b.customName };
}
function stopSource() {
  if (source) {
    try {
      source.stop();
    } catch (e) {}
    source.disconnect();
    source = null;
  }
}
function pause() {
  playGeneration++;
  playPreparing = false;
  if (playing)
    position = Math.min(
      totalSeconds(),
      startPosition + Math.max(0, audioContext.currentTime - startClock) * settings().rate,
    );
  playing = false;
  stopSource();
  beatPlayer.stop();
  answerPlayer.stop();
  $('playBtn').textContent = '▶';
  $('playBtn').setAttribute('aria-label', '播放');
  drawDirty = true;
  if (ready) {
    updateTransport();
    save();
  }
}
async function play() {
  if (!ready) return;
  if (task?.type === 'generation') {
    toast('生成期间可直接观察音符，完成或暂停取消后试听');
    return;
  }
  if (playing || playPreparing) {
    pause();
    return;
  }
  const request = ++playGeneration;
  playPreparing = true;
  try {
    const ctx = getAudio();
    await ctx.resume();
    if (request !== playGeneration) return;
    if (isShow()) await DCHoldEffects.prepare(skin?.webConfig);
    if (request !== playGeneration) return;
    await preparePreview();
    if (request !== playGeneration) return;
    if (position >= totalSeconds() - 0.03) position = minTime();
    stopSource();
    // 6.21.1: 节拍音 (count-in, or every beat) and 正解音 (note heads, optionally hold tails), each its own
    const p = soundPrefs('beatSound'),
      q = soundPrefs('answerSound'),
      on = (x) => x.enabled && x.volume > 0;
    let click = null,
      answer = null;
    try {
      if (on(p)) click = await beatPlayer.prepare(p);
      if (on(q)) {
        answerPlayer.setRecord(beatPlayer.record);
        answer = await answerPlayer.prepare(q);
      }
    } catch (error) {
      if (request === playGeneration && !beatSoundWarning) {
        toast('节拍音暂不可用：' + error.message);
        beatSoundWarning = true;
      }
    }
    if (request !== playGeneration) return;
    const lead = Math.max(click ? DCBeatSound.delay(p) : 0, answer ? DCBeatSound.delay(q) : 0),
      epoch = ctx.currentTime + Math.max(0.04, lead / 1000 + 0.04);
    if (audioBuffer && position < audioBuffer.duration) {
      source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.playbackRate.value = settings().rate;
      source.connect(analyser);
      source.start(epoch + Math.max(0, -position) / settings().rate, Math.max(0, position));
    } else if (!audioBuffer) toast('当前没有音乐，正在无声预览');
    startClock = epoch;
    startPosition = position;
    playing = true;
    const at = { epoch, position, rate: settings().rate };
    if (click)
      beatPlayer.start(chart(), p, {
        ...at,
        buffer: click,
        times: DCBeatSound.metronome(chart(), { everyBeat: p.everyBeat }),
      });
    if (answer)
      answerPlayer.start(chart(), q, {
        ...at,
        buffer: answer,
        times: DCBeatSound.answers(chart(), { holdTails: q.holdTails }),
      });
    $('playBtn').textContent = 'Ⅱ';
    $('playBtn').setAttribute('aria-label', '暂停');
  } catch (e) {
    if (request === playGeneration) {
      stopSource();
      beatPlayer.stop();
      answerPlayer.stop();
      playing = false;
      toast('音频播放失败：' + e.message);
    }
  } finally {
    if (request === playGeneration) playPreparing = false;
  }
}

function seek(time, scroll = false) {
  const was = playing;
  pause();
  position = C.clamp(time, minTime(), totalSeconds());
  if (scroll) {
    const g = geometry();
    session.view.bottomBeat = C.timeToBeat(chart(), position) - (g.h - g.h * settings().lineRatio) / g.px;
  }
  updateTransport();
  drawDirty = true;
  save();
  if (was) play();
}
async function restart() {
  pause();
  seek(minTime(), true);
  await play();
}

const beatPlayer = new DCBeatSound.Player({ audio: getAudio, output: () => (getAudio(), sfxGain) }),
  answerPlayer = new DCBeatSound.Player({ audio: getAudio, output: () => (getAudio(), sfxGain) });
function timelineView() {
  const duration = totalSeconds(),
    span = duration / (settings().timelineZoom / 100),
    start = C.clamp(settings().timelinePan / 1000, 0, 1) * (duration - span);
  return { duration, span, start, end: start + span };
}
function drawTimeline() {
  if (!ready) return;
  const { c, w, h } = setupCanvas($('timelineCanvas')),
    s = settings(),
    v = timelineView(),
    x = (t) => ((t - v.start) / v.span) * w,
    rows = s.sections ? 20 : s.repeats ? 9 : 0,
    cy = rows + (h - rows - 8) / 2;
  c.clearRect(0, 0, w, h);
  if (analysis) {
    if (s.sections || s.repeats)
      for (const sec of analysis.sections) {
        if (sec.end < v.start || sec.start > v.end) continue;
        const a = Math.max(0, x(sec.start)),
          b = Math.min(w, x(sec.end)),
          top = s.sections && sec.kind === 'chorus' ? 10 : 0;
        c.fillStyle = sec.color;
        c.globalAlpha = 0.45;
        c.fillRect(a, top, b - a - 1, 8);
        c.globalAlpha = 1;
        c.fillStyle = palette.text;
        c.font = '7px sans-serif';
        if (b - a > 26)
          c.fillText(s.sections ? (sec.kind === 'chorus' ? '副歌' : '主歌') : '', a + 2, top + 7);
        if (s.repeats && sec.repeat) {
          c.fillStyle = '#e8c87b';
          c.fillText(sec.repeat, Math.max(a, b - 10), top + 7);
        }
      }
    if (s.waveform || s.frequency)
      for (let px = 0; px < w; px += 2) {
        const t = v.start + (px / w) * v.span,
          f = analysis.frames[Math.min(analysis.frames.length - 1, Math.floor(t / analysis.hop))];
        if (!f) continue;
        const value = C.clamp(
            (s.frequency ? bandAmplitude(f) * 3.2 : f.rms * 2.4) * 10 ** (s.waveGain / 20),
            0.01,
            1,
          ),
          hh = value * (h - rows - 10);
        c.fillStyle = t < position ? palette.accent : palette.strongline;
        c.fillRect(px, cy - hh / 2, 1, hh);
      }
    if (s.onsets) {
      c.fillStyle = '#d0b874';
      for (const o of analysis.gridOnsets || [])
        if (o.time >= v.start && o.time <= v.end) {
          c.globalAlpha = o.strength;
          c.fillRect(x(o.time), h - 4, 1, 4);
        }
      c.globalAlpha = 1;
    }
  }
  const pos = x(position);
  if (pos >= 0 && pos <= w) {
    c.fillStyle = palette.accent;
    c.fillRect(pos, 0, 1, h);
  }
  const ticks = setupCanvas($('timeTicksCanvas'));
  ticks.c.clearRect(0, 0, ticks.w, ticks.h);
  const ideal = v.span / Math.max(2, w / 75),
    steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800],
    step = steps.find((n) => n >= ideal) || 3600;
  ticks.c.font = '8px monospace';
  ticks.c.fillStyle = palette.muted;
  ticks.c.strokeStyle = palette.gridline;
  for (let t = Math.ceil(v.start / step) * step; t <= v.end + 0.0001; t += step) {
    const px = ((t - v.start) / v.span) * ticks.w;
    ticks.c.beginPath();
    ticks.c.moveTo(px, 0);
    ticks.c.lineTo(px, 4);
    ticks.c.stroke();
    ticks.c.fillText(fmt(t, step < 1), Math.min(ticks.w - 42, Math.max(0, px + 2)), 14);
  }
}
