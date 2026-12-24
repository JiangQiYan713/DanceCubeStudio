/*
 * 6.17.0 手序分析 window (实验室). The analysis itself runs in js/chart/hands-worker.js: DCHands
 * (our forearm, body and head model, fakes and chart errors) with 大枫树·枫律 V26 by 梅普露 for
 * the two hands. Nothing is written into the chart.
 */
(function (root) {
  'use strict';
  const LIMB = { L: '左手', R: '右手', LE: '左肘', RE: '右肘', B: '身体', H: '头' };
  let worker = null,
    asked = 0;
  function run(chart) {
    if (typeof Worker === 'undefined') return Promise.reject(Error('当前浏览器不支持后台计算'));
    worker ||= new Worker('js/chart/hands-worker.js?v=6.17.0');
    const id = ++asked,
      { bpm, timings, audioBeat, offset, mode } = chart,
      notes = chart.notes.map(({ id, lane, beat, end }) => ({ id, lane, beat, end: end ?? null }));
    return new Promise((resolve, reject) => {
      const done = (e) => {
        if (e.data?.id !== id) return;
        worker.removeEventListener('message', done);
        if (e.data.error) reject(Error(e.data.error));
        else resolve(e.data);
      };
      worker.addEventListener('message', done);
      worker.onerror = (e) => {
        worker?.terminate();
        worker = null;
        reject(Error(e.message || '手序分析未能运行'));
      };
      worker.postMessage({ id, chart: { bpm, timings, audioBeat, offset, mode, notes } });
    });
  }
  const beatText = (b) => (Math.round(b * 1000) / 1000).toString();
  function view(h, data) {
    const { report, v26, took } = data,
      s = report.stats,
      e = h.esc,
      pct = (a, b) => (b ? ((100 * a) / b).toFixed(1) + '%' : '—'),
      list = report.notes.filter(
        (n) => n.conflict || n.hard || n.limb.length > 1 || n.limb === 'B' || n.limb === 'H',
      ),
      rows = list
        .slice(0, 300)
        .map(
          (n) =>
            `<tr class="${n.conflict ? 'hands-bad' : n.hard ? 'hands-hard' : ''}"><td><button type="button" class="link-button" data-hand-jump="${e(n.id ?? '')}">${beatText(n.beat)}</button></td><td>${n.key}</td><td>${LIMB[n.limb] || n.limb}</td><td>${e(n.reason)}</td></tr>`,
        )
        .join(''),
      cells = [
        ['参与分析', s.total + ' 个音符'],
        ['跳过', `${s.skipped} 个（假键 ${s.fake}）`],
        ['左手 / 右手', `${s.L} / ${s.R}`],
        ['左肘 / 右肘', `${s.LE} / ${s.RE}`],
        ['身体 / 头', `${s.B} / ${s.H}`],
        ['最多同时按下', s.maxTogether + ' 键'],
        ['难点组', `${s.hardGroups}（每百音符 ${s.hardPer100.toFixed(1)} 个难点）`],
        ['无法按到', s.conflictGroups + ' 组'],
      ]
        .map(([a, b]) => `<div><small>${a}</small><b>${e(b)}</b></div>`)
        .join(''),
      compare = v26?.error
        ? `<p class="field-hint">枫律 V26 单独分析未能运行：${e(v26.error)}</p>`
        : v26
          ? `<p class="field-hint">对照：大枫树·枫律 V26 原版只用双手，难点组 ${v26.hardGroups}、无法按到 ${v26.conflictGroups} 组；本窗口把超出双手的部分交给肘、身体和头之后，无法按到 ${s.conflictGroups} 组。</p>`
          : '';
    return `<div class="modal-content hands-modal"><p class="notice">实验室功能，结果只作参考，不写入谱面。双手的手序来自<b>大枫树·枫律 V26</b>（原算法设计 · 梅普露），肘、身体与头部、假键和谱面错误由 DanceCube Studio 补充。<button type="button" class="link-button" id="handsThanks">致谢与改动说明</button></p><div class="hands-stats">${cells}</div>${compare}${
      report.problems.length
        ? `<p class="notice">谱面本身的问题 ${report.problems.length} 处：${report.problems
            .slice(0, 8)
            .map((p) => `第 ${beatText(p.beat)} 拍 ${p.key} 键 ${e(p.why)}`)
            .join('；')}</p>`
        : ''
    }<h4>需要注意的音符 <small>${list.length} 个${list.length > 300 ? '，只列出前 300 个' : ''}，占 ${pct(list.length, s.total)}</small></h4>${
      rows
        ? `<div class="table-scroll"><table class="hands-table"><thead><tr><th>拍</th><th>键</th><th>由</th><th>说明</th></tr></thead><tbody>${rows}</tbody></table></div>`
        : '<p class="field-hint">没有难点，双手都能从容按到。</p>'
    }<p class="field-hint">键号与机台相同：1 左上、2 左、3 左下、4 右上、5 右、6 右下。肘可以按自己一侧的一个键或相邻两个键（例如手按 1、肘压 2），反应慢，只在双手不够时使用；五押、六押时身体按 3 或 6、头部按 1 或 4。分析用时 ${took} ms · ${e(report.engine)}</p><div class="modal-actions"><button data-close>关闭</button></div></div>`;
  }
  async function open(h) {
    const chart = h.chart();
    h.open(
      h.header('手序分析 · 实验室') +
        '<div class="modal-content"><progress></progress><p class="field-hint">正在分析手序…</p></div>',
    );
    try {
      const data = await run(chart);
      if (h.chart() !== chart) return;
      h.open(h.header('手序分析 · 实验室') + view(h, data));
      document.getElementById('handsThanks').onclick = h.thanks;
      for (const b of document.querySelectorAll('[data-hand-jump]'))
        b.onclick = () => b.dataset.handJump && h.jump(b.dataset.handJump);
    } catch (err) {
      h.open(
        h.header('手序分析 · 实验室') +
          `<div class="modal-content"><p class="notice">${h.esc(err.message)}</p><div class="modal-actions"><button data-close>关闭</button></div></div>`,
      );
    }
  }
  root.DCHandsView = { open, run };
})(typeof window === 'undefined' ? globalThis : window);
