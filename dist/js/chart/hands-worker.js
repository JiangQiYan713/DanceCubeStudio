/* 6.17.0: 手序分析 outside the UI thread. Our DCHands with 大枫树·枫律 V26 (梅普露) for the hands. */
'use strict';
// 6.18.7: as an optional component (app/optional.js) the worker is one blob with these files before it.
if (typeof DCHands === 'undefined')
  importScripts(
    '../core/core.js?v=6.18.21',
    'fenglv-hands.js?v=6.18.21',
    'hands-config.js?v=6.18.21',
    'hands-patterns.js?v=6.18.21',
    'hands.js?v=6.18.21',
  );
onmessage = (e) => {
  const { id, chart } = e.data;
  try {
    const beatToTime = DCCore.beatToTime,
      started = Date.now(),
      report = DCHands.analyze(chart, { beatToTime }),
      took = Date.now() - started;
    // V26 alone, unchanged, for the comparison in the window (and HANDS.md).
    let v26 = null;
    try {
      const v = FenglvHands.analyzeStudio(chart, { profile: 'smart', learn: 'off', beatToTime });
      v26 = { ...v.stats, skipped: v.skipped.length };
    } catch (err) {
      v26 = { error: err.message };
    }
    postMessage({ id, report, took, v26 });
  } catch (err) {
    postMessage({ id, error: err.message });
  }
};
