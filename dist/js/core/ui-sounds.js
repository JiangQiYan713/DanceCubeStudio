/* 6.21.1 界面音效 (设置 › 声音 › 界面音效): a short sound on
     - 场景切换: buttons that switch scene (主页 entries, 编辑 / 试玩 / 玩法分析, 键位测试, 开始试玩 …);
     - 确认类按钮: buttons that carry something out (primary buttons, 应用 / 确认 / 保存 / 上传 / 发送 …);
     - 警告弹窗: a warning that asks for a decision appearing (alert dialogs, windows with a danger button,
       the browser's own confirm box).
   Each has its own sound, volume and switch (settings uiScene, uiConfirm, uiWarn). Nothing plays before the
   first tap (browsers allow sound only after one), and nothing is sent anywhere. */
'use strict';
(function (root) {
  const doc = root.document;
  if (!doc) return;
  const SCENE = [
      '[data-home]',
      '#playLabBtn',
      '#handsBtn',
      '#libOpenEditor',
      '#libOpenPlay',
      '#libAnalyze',
      '[data-settings-launch]',
      '#playStart',
      '#playKeyTest',
      '#playKeyLink',
      '[data-account-open]',
      '[data-scene]',
    ].join(','),
    CONFIRM_TEXT =
      /^\s*[✓✔↗▶]?\s*(应用|确认|确定|保存|上传|发送|发表|发布|购买|提交|继续|同意|导出|导入|下载|安装|更新|登录|添加|新建|创建|生成|插入|Apply|Confirm|Save|Upload|Send|Post|Buy|Submit|Continue|Agree)/,
    // a window or panel is a warning by its role, a mark, or what its heading says
    WARN_TEXT =
      /删除|重置|退出并移除|回滚|风险|警告|确认购买|覆盖|不能恢复|无法恢复|无法撤销|撤回|移除|精神病|Delete|Reset|Remove|Warning|Risk/,
    BOXES = 'dialog[open],[role="alertdialog"],[data-warn]';
  let ctx = null,
    player = null,
    lastWarn = 0,
    hooks = { prefs: () => null, record: () => null };
  const prefs = (key) => {
    try {
      return hooks.prefs()?.[key] || null;
    } catch {
      return null;
    }
  };
  async function play(key) {
    const p = prefs(key),
      Player = root.DCBeatSound?.Player;
    if (!p?.enabled || !(p.volume > 0) || !Player) return;
    try {
      ctx ||= new (root.AudioContext || root.webkitAudioContext)();
      player ||= new Player({ audio: () => ctx, output: () => ctx.destination });
      if (p.type === 'custom') player.setRecord(hooks.record() || null);
      if (ctx.state === 'suspended') await ctx.resume();
      const buffer = await player.prepare(p).catch(() => player.prepare({ type: 'pixel' }));
      player.voice(buffer, ctx.currentTime + 0.005, p.volume);
    } catch {}
  }
  function kindOf(button) {
    if (!button || button.disabled || button.closest('[data-ui-sound="off"]')) return null;
    if (button.matches(SCENE)) return 'uiScene';
    if (button.matches('.danger, .danger-text')) return null; // its warning plays when it appears
    if (button.matches('.primary, [type="submit"]') || CONFIRM_TEXT.test(button.textContent || ''))
      return 'uiConfirm';
    return null;
  }
  doc.addEventListener(
    'click',
    (e) => {
      const button = e.target.closest?.('button, [role="button"], a.button-link, .home-tile');
      const kind = kindOf(button);
      if (kind) play(kind);
    },
    true,
  );
  /* A warning that asks for a decision, when it appears or its heading changes. */
  const seen = new WeakMap();
  function check(box) {
    if (!box || box.closest('[data-ui-sound="off"]') || !box.getClientRects?.().length) return;
    const head = box.querySelector('h2, h3, .modal-heading, legend')?.textContent?.trim() || '',
      mark = box.matches('[role="alertdialog"],[data-warn]') ? 'mark' : '';
    const key = head + mark;
    if (seen.get(box) === key) return;
    seen.set(box, key);
    if (!mark && !WARN_TEXT.test(head)) return;
    const now = Date.now();
    if (now - lastWarn < 600) return;
    lastWarn = now;
    play('uiWarn');
  }
  new root.MutationObserver((list) => {
    const boxes = new Set();
    for (const m of list) {
      const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      const box = el?.closest?.(BOXES);
      if (box) boxes.add(box);
      if (m.type === 'childList')
        for (const n of m.addedNodes) if (n.nodeType === 1 && n.matches(BOXES)) boxes.add(n);
    }
    for (const box of boxes) check(box);
  }).observe(doc.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['open', 'hidden'],
  });
  for (const d of doc.querySelectorAll('dialog')) d.addEventListener('close', () => seen.delete(d));
  // the browser's own confirm box
  const nativeConfirm = root.confirm?.bind(root);
  if (nativeConfirm)
    root.confirm = (message) => {
      play('uiWarn');
      return nativeConfirm(message);
    };
  root.DCUiSounds = {
    play,
    kindOf,
    configure: (h) => (hooks = { ...hooks, ...h }),
  };
})(typeof window === 'undefined' ? globalThis : window);
