/* 6.16.0: features of one recording for DCAudioAlign (合并同一首歌的难度), outside the UI thread. */
'use strict';
importScripts('../core/audio-align.js?v=6.17.13');
onmessage = async (e) => {
  try {
    const fx = await DCAudioAlign.features(new Float32Array(e.data.samples), e.data.rate, async (p) => {
      postMessage({ type: 'progress', value: p });
      await new Promise((r) => setTimeout(r, 0));
    });
    postMessage({ type: 'done', fx }, [fx.shape.buffer, fx.loud.buffer, fx.onset.buffer]);
  } catch (err) {
    postMessage({ type: 'error', message: err.message });
  }
};
