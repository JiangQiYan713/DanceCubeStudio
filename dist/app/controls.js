/* Bindings for chart fields, display options and transport controls. */
'use strict';
for (const id of ['title', 'artist'])
  $(id).oninput = (e) => {
    if (!ready) return;
    session.song[id] = e.target.value;
    activeSong().song = session.song;
    updateSongTitles();
    for (const key of ['songHeading', 'stageTitle', 'waveTitle', 'crumbSong'])
      if (id === 'title') $(key).textContent = e.target.value;
    if (id === 'artist') $('artistHeading').textContent = e.target.value;
    save();
  };
for (const [id, key] of [
  ['creator', 'creator'],
  ['chartName', 'name'],
])
  $(id).onchange = (e) => {
    if (!mutationAllowed() || !editableChart()) {
      syncUI();
      return;
    }
    beforeChange();
    chart()[key] = e.target.value;
    changed();
  };
for (const id of ['level', 'tier', 'bpm', 'offset', 'audioBeat'])
  $(id).onchange = (e) => {
    if (!mutationAllowed() || !editableChart()) {
      syncUI();
      return;
    }
    let value;
    try {
      value = id === 'audioBeat' ? C.parseBeat(e.target.value) : +e.target.value;
    } catch (err) {
      toast(err.message);
      syncUI();
      return;
    }
    if (
      (id === 'level' && C.levelValue(e.target.value) === null) ||
      !Number.isFinite(value) ||
      (id === 'bpm' && (value <= 0 || value > 2000)) ||
      (id === 'level' && (value < 0 || value > 100)) ||
      (id === 'audioBeat' && value < 0)
    ) {
      toast('请输入有效数值');
      syncUI();
      return;
    }
    pause();
    beforeChange();
    const ch = chart();
    if (id === 'level' && /^Dance Cube Lv\.[\d.]+(?: · AUTO)?$/.test(ch.name))
      ch.name = ch.name.replace(/Lv\.[\d.]+/, 'Lv.' + value);
    ch[id] = value;
    if (id === 'level') ch.showLevelUnknown = false;
    if (id === 'tier' && isShow()) ch.showSlot = 101 + value;
    changed();
  };
document.querySelector('.theme-group').innerHTML = DCSettings.THEMES.map(
  ([id, name, colors]) =>
    `<button data-theme="${id}" title="${name}"><i style="background:linear-gradient(135deg,${colors ? `${colors[0]} 50%,${colors[2]} 50%` : '#e8839e,#c0a0ff,#7cc4ff'})"></i><span>${id === 'claude' ? '纸页' : id === 'ember' ? '炉火' : name.split(' · ')[0].replace('色号', '')}</span></button>`,
).join('');
$$('.theme-group button').forEach(
  (b) =>
    (b.onclick = () => {
      settings().theme = b.dataset.theme;
      // 6.18.24: the old look fades into the new one where the browser can (View Transitions)
      if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches)
        document.startViewTransition(() => applyTheme());
      else applyTheme();
      save();
      drawTimeline();
    }),
);
for (const id of [
  'snap',
  'layout',
  'noteSpeed',
  'brightness',
  'freqLow',
  'freqHigh',
  'waveGain',
  'sensitivity',
])
  $(id).oninput = (e) => {
    const field = e.target;
    // While a number is being typed it may be empty or out of range for a moment.
    if (field.type === 'number' && (!field.value.trim() || !field.checkValidity())) return;
    settings()[id] = id === 'layout' ? field.value : +field.value;
    if (id === 'waveGain') $('gainValue').textContent = e.target.value + ' dB';
    if (id === 'sensitivity') $('sensitivityValue').textContent = e.target.value + '%';
    if (['freqLow', 'freqHigh', 'sensitivity'].includes(id)) {
      normalizeFrequencyRange(id);
      refreshGridOnsets();
    }
    if (id === 'noteSpeed') {
      rebuildCaches();
      updateTransport();
    }
    drawDirty = true;
    drawTimeline();
    save();
  };
for (const id of ['noteSpeed', 'brightness'])
  $(id).onblur = (e) => {
    const field = e.target,
      value = Number(field.value);
    if (field.value.trim() && Number.isFinite(value) && !field.checkValidity()) {
      field.value = C.clamp(Math.round(value / field.step) * field.step, +field.min, +field.max).toFixed(
        id === 'noteSpeed' ? 1 : 0,
      );
      field.dispatchEvent(new Event('input'));
    } else field.value = settings()[id];
  };
$('zoom').oninput = (e) => {
  const g = geometry(),
    lineY = noteY(C.timeToBeat(chart(), position), g),
    at = screenBeat(C.clamp(lineY, 0, g.h), g);
  settings().zoom = +e.target.value;
  const ng = geometry();
  session.view.bottomBeat = at - (ng.h - C.clamp(lineY, 0, g.h)) / ng.px;
  $('zoomValue').textContent = e.target.value + '%';
  drawDirty = true;
  save();
};
$('lineHeight').oninput = (e) => {
  if (playing) pause();
  const ratio = +e.target.value / 100,
    g = geometry();
  settings().lineRatio = ratio;
  position = C.clamp(
    C.beatToTime(chart(), Math.max(-16, screenBeat(g.h * ratio, g))),
    minTime(),
    totalSeconds(),
  );
  $('lineValue').textContent = e.target.value + '%';
  drawDirty = true;
  updateTransport();
  save();
};
for (const id of [
  'follow',
  'auto',
  'useBackground',
  'waveform',
  'frequency',
  'sections',
  'repeats',
  'spectrum',
  'onsets',
])
  $(id).onchange = (e) => {
    settings()[id] = e.target.checked;
    drawDirty = true;
    drawTimeline();
    save();
  };
$('rate').onchange = (e) => {
  const was = playing;
  pause();
  settings().rate = +e.target.value;
  save();
  if (was) play();
};
$('volume').oninput = (e) => {
  settings().volume = +e.target.value;
  if (masterGain) masterGain.gain.value = +e.target.value / 100;
  save();
};
$('beatDelay').onchange = () => {
  const value = Number($('beatDelay').value);
  if ($('beatDelay').value.trim() && Number.isFinite(value))
    settings().beatSound.delay2Ms = C.clamp(value, -10000, 10000);
  $('beatDelay').value = settings().beatSound.delay2Ms;
  save();
  // While playing, the change is heard at once.
  if (playing) {
    pause();
    play();
  }
};
$('metronomeBtn').onclick = () => {
  const was = playing;
  pause();
  // 6.21.1: the editor's ♩ button turns 节拍音 (count-in) and 正解音 (note heads) on or off together
  const on = !(settings().beatSound.enabled || settings().answerSound.enabled);
  settings().beatSound.enabled = on;
  settings().answerSound.enabled = on;
  settings().metronome = on;
  syncUI();
  save();
  if (was) play();
};
$('playBtn').onclick = play;
$('stopBtn').onclick = () => {
  pause();
  seek(minTime(), true);
};
$('restartBtn').onclick = restart;
$('timelineCanvas').onclick = (e) => {
  if (task?.type === 'generation') return;
  const r = e.target.getBoundingClientRect(),
    v = timelineView();
  seek(v.start + ((e.clientX - r.left) / r.width) * v.span, true);
};
$('fullscreenBtn').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await $('stage').requestFullscreen();
  } catch (e) {
    toast('当前浏览器不支持全屏');
  }
};
$('showBackground').onchange = (event) => {
  settings().showUseBackground = event.target.checked;
  drawDirty = true;
  save();
};
$('timelineZoom').oninput = (e) => {
  const old = timelineView(),
    anchor = old.start + old.span / 2;
  settings().timelineZoom = +e.target.value;
  const next = timelineView();
  settings().timelinePan =
    next.duration > next.span
      ? C.clamp(((anchor - next.span / 2) / (next.duration - next.span)) * 1000, 0, 1000)
      : 0;
  syncExtraUI();
  drawTimeline();
  save();
};
$('timelinePan').oninput = (e) => {
  settings().timelinePan = +e.target.value;
  drawTimeline();
  save();
};
