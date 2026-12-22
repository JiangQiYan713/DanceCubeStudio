/* 精神病模式（不要点） in 设置 › 外观 › 其它 (6.9.0): swaps words of the interface for jokes. Kept in memory only,
   never saved: a reload, or the app being cleared from the background, turns it off. Text typed by the user
   (inputs, text areas, editable areas) is never touched; everything else, including what appears later, is
   swapped while it is on and put back when it is turned off. */
'use strict';
(function (root) {
  // [original, replacement]; longer words are matched first, so 自动写谱 wins over 写谱.
  const LIST = [
    ['写谱', '拉屎'],
    ['自动写谱', '疯狂拉屎'],
    ['采音分析', '盲人摸象'],
    ['谱面试玩', '品鉴厨艺（悲）'],
    ['评论', '指点江山'],
    ['谱师', '铲屎官'],
    ['制谱', '憋大招'],
    ['手谱转换', '看图说话'],
    ['配方模板库', '祖传秘方'],
    ['撤销', '吃后悔药'],
    ['重做', '吐出后悔药'],
    ['导出谱包', '打包外卖'],
    ['导入', '进货'],
    ['物量', '工作量'],
    ['难度', '血压'],
    ['全连', '一口气没喘'],
    ['满分', '天选之人'],
    ['战力', '功德'],
    ['节拍音', '电子木鱼'],
    ['点赞', '磕头'],
    ['举报', '告状'],
    ['拉黑', '绝交'],
    ['私信', '传小纸条'],
    ['购买', '氪金'],
    ['收藏', '吃灰'],
    ['检查更新', '看看又改了啥'],
    ['已是最新版本', '已经卷到头了'],
    ['键位测试', '手指体操'],
    ['实时预览', '偷看'],
    ['扫码登录机台', '刷脸进厂'],
    ['长按', '按住别松'],
    ['单点', '戳一下'],
    ['假键', '假动作'],
    ['秀谱', '整活谱'],
    ['官谱', '祖宗之法'],
    ['自制谱', '民间偏方'],
    ['最佳成绩', '高光时刻'],
    ['最近游玩', '案底'],
    ['金币', '血汗钱'],
    ['订单', '账单（心痛）'],
    ['背包', '百宝袋'],
    ['自动保存', '偷偷存档'],
    ['备份', '留后路'],
    ['判定', '审判'],
    ['连击', '连招'],
    ['失败', '寄'],
    ['登录', '报到'],
    ['退出', '润'],
    ['设置', '瞎调'],
  ];
  const ATTRS = ['title', 'placeholder'],
    SKIP = 'script,style,textarea,input,select,option,code,pre,[contenteditable],[data-silly-skip]';
  const pattern = new RegExp(
      LIST.map(([from]) => from)
        .sort((a, b) => b.length - a.length)
        .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('|'),
      'g',
    ),
    table = new Map(LIST);
  const swap = (text) => text.replace(pattern, (word) => table.get(word));

  let on = false,
    observer = null;
  // node -> { original, shown } for text; element -> { attr: { original, shown } } for attributes.
  let texts = new Map(),
    attrs = new Map();

  const skipped = (el) => !el || !!el.closest?.(SKIP);
  function text(node) {
    if (skipped(node.parentElement)) return;
    const seen = texts.get(node);
    // The page changed the text since: that is the new original.
    const original = seen && node.data === seen.shown ? seen.original : node.data,
      shown = swap(original);
    if (shown === original) {
      texts.delete(node);
      return;
    }
    texts.set(node, { original, shown });
    if (node.data !== shown) node.data = shown;
  }
  function attributes(el) {
    if (skipped(el)) return;
    for (const name of ATTRS) {
      if (!el.hasAttribute(name)) continue;
      const value = el.getAttribute(name),
        seen = attrs.get(el)?.[name],
        original = seen && value === seen.shown ? seen.original : value,
        shown = swap(original);
      if (shown === original) continue;
      attrs.set(el, { ...attrs.get(el), [name]: { original, shown } });
      if (value !== shown) el.setAttribute(name, shown);
    }
  }
  function walk(start) {
    if (!start) return;
    if (start.nodeType === 3) return text(start);
    if (start.nodeType !== 1 && start.nodeType !== 9) return;
    if (start.nodeType === 1) {
      if (skipped(start)) return;
      attributes(start);
    }
    const walker = document.createTreeWalker(start, 5 /* elements and text */);
    for (let node = walker.nextNode(); node; node = walker.nextNode())
      if (node.nodeType === 3) text(node);
      else attributes(node);
  }
  function flush(records) {
    for (const r of records) {
      if (r.type === 'characterData') text(r.target);
      else if (r.type === 'attributes') attributes(r.target);
      else r.addedNodes.forEach(walk);
    }
  }
  function enable() {
    if (on) return;
    on = true;
    walk(document.body);
    // Our own writes come back here too; they change nothing the second time.
    observer = new MutationObserver(flush);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTRS,
    });
    root.dispatchEvent?.(new CustomEvent('dc-silly-mode', { detail: { on } }));
  }
  function disable() {
    if (!on) return;
    on = false;
    observer?.disconnect();
    observer = null;
    for (const [node, { original, shown }] of texts) if (node.data === shown) node.data = original;
    for (const [el, map] of attrs)
      for (const [name, { original, shown }] of Object.entries(map))
        if (el.getAttribute(name) === shown) el.setAttribute(name, original);
    texts = new Map();
    attrs = new Map();
    root.dispatchEvent?.(new CustomEvent('dc-silly-mode', { detail: { on } }));
  }

  /* The explanation, with the list folded: it is only built when opened. */
  function ask(e, done) {
    const dialog = document.createElement('dialog');
    dialog.className = 'silly-dialog';
    dialog.dataset.sillySkip = '';
    dialog.innerHTML = `<h3>精神病模式</h3><p>打开后，网站上的很多词会被换成无厘头的说法，例如“写谱”变成“拉屎”、“谱面试玩”变成“品鉴厨艺（悲）”。只是换个说法，功能完全不变；你输入的内容不会被替换。</p><p class="field-hint">这个开关不会保存：重新加载网页，或应用被从后台清理后再打开，都会自动关闭，需要重新打开。</p><details class="silly-list"><summary>替换列表（${LIST.length} 条，点击展开）</summary><div class="silly-rows"></div></details><div class="button-row"><button type="button" data-silly="no">取消</button><button type="button" class="primary" data-silly="yes">继续</button></div>`;
    document.body.append(dialog);
    const list = dialog.querySelector('details');
    list.addEventListener('toggle', () => {
      const rows = dialog.querySelector('.silly-rows');
      if (list.open && !rows.childElementCount)
        rows.innerHTML = `<table><thead><tr><th>原文</th><th>替换为</th></tr></thead><tbody>${LIST.map(([from, to]) => `<tr><td>${e(from)}</td><td>${e(to)}</td></tr>`).join('')}</tbody></table>`;
    });
    const finish = (yes) => {
      dialog.close();
      dialog.remove();
      done(yes);
    };
    dialog.querySelector('[data-silly="no"]').onclick = () => finish(false);
    dialog.querySelector('[data-silly="yes"]').onclick = () => finish(true);
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      finish(false);
    });
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute('open', '');
    return dialog;
  }

  /* The row in 设置 › 外观 › 其它. */
  function renderSetting(box, { esc: e }) {
    if (!box) return;
    box.innerHTML = `<div class="silly-setting"><span><b>精神病模式（不要点）</b><small>重新加载后自动关闭</small></span><button type="button" class="switch" role="switch" id="sillySwitch" aria-checked="${on}"><span></span></button></div>`;
    const button = box.querySelector('#sillySwitch'),
      show = () => button.setAttribute('aria-checked', String(on));
    button.onclick = () => {
      if (on) {
        disable();
        show();
        return;
      }
      ask(e, (yes) => {
        if (yes) enable();
        show();
      });
    };
  }

  root.DCSillyMode = { LIST, swap, enable, disable, ask, renderSetting, isOn: () => on };
})(typeof window === 'undefined' ? globalThis : window);
