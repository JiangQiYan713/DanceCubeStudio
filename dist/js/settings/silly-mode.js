/* 精神病模式（不要点） in 设置 › 外观 › 趣味 (6.9.0): swaps words of the interface for jokes. Kept in memory only,
   never saved: a reload, or the app being cleared from the background, turns it off.
   6.21.0: the words are a language map of their own (lang/silly-zh.js, lang/silly-en.js), applied by DCLang on
   top of the interface language; what players wrote (private messages, topics, comments, names, song titles)
   is no longer touched. With it come a few harmless effects (html.silly, css/motion.css): rainbow headings,
   wobbling buttons, emoji where you tap, a toast that adds its own remark, and now and then a small quake. */
'use strict';
(function (root) {
  const L = () => root.DCLang,
    words = () => L()?.jokes() || [];
  const REMARKS = [
      '（确信）',
      '（悲）',
      '（喜）',
      '（大雾）',
      '（战术后仰）',
      '（狗头）',
      '（无慈悲）',
      '（迫真）',
    ],
    REMARKS_EN = [
      ' (trust me)',
      ' (sad)',
      ' (yay)',
      ' (allegedly)',
      ' (*leans back*)',
      ' (no cap)',
      ' (sus)',
    ],
    EMOJI = ['🤡', '💩', '✨', '🐔', '🦆', '🥚', '🔥', '🫠', '🐟', '🍉', '👻', '🎉', '🧠', '🌚'];

  /* ---- effects */
  let quake = null,
    toastWatch = null;
  const calm = () => root.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  function pop(event) {
    if (calm() || !root.document) return;
    const e = document.createElement('i');
    e.className = 'silly-pop';
    e.dataset.langSkip = '';
    e.textContent = EMOJI[Math.floor(Math.random() * EMOJI.length)];
    e.style.left = event.clientX + 'px';
    e.style.top = event.clientY + 'px';
    e.style.setProperty('--drift', Math.round(Math.random() * 80 - 40) + 'px');
    document.body.append(e);
    setTimeout(() => e.remove(), 1200);
  }
  function remark() {
    const t = document.getElementById('toast');
    if (!t || t.dataset.sillyRemark === t.textContent) return;
    const en = L()?.lang === 'en',
      list = en ? REMARKS_EN : REMARKS,
      text = t.textContent;
    if (!text || list.some((r) => text.endsWith(r))) return;
    t.textContent = text + list[Math.floor(Math.random() * list.length)];
    t.dataset.sillyRemark = t.textContent;
  }
  function effects(on) {
    if (!root.document) return;
    if (on) {
      document.addEventListener('pointerdown', pop, true);
      const t = document.getElementById('toast');
      if (t && root.MutationObserver) {
        toastWatch = new MutationObserver(() => setTimeout(remark, 0));
        toastWatch.observe(t, { childList: true, characterData: true, subtree: true });
      }
      quake = setInterval(() => {
        if (calm() || document.hidden) return;
        document.documentElement.classList.add('silly-quake');
        setTimeout(() => document.documentElement.classList.remove('silly-quake'), 600);
      }, 45000);
    } else {
      document.removeEventListener('pointerdown', pop, true);
      toastWatch?.disconnect();
      toastWatch = null;
      clearInterval(quake);
      quake = null;
      document.documentElement.classList.remove('silly-quake');
    }
  }

  let on = false;
  async function enable() {
    if (on) return;
    on = true;
    await L()?.setSilly(true);
    effects(true);
  }
  async function disable() {
    if (!on) return;
    on = false;
    effects(false);
    await L()?.setSilly(false);
  }
  /** The joke wording of a text in the current language (for tests and previews). */
  const swap = (text) => {
    const list = [...words()].sort((a, b) => b[0].length - a[0].length);
    if (!list.length) return text;
    const table = new Map(list),
      re = new RegExp(list.map(([w]) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
    return text.replace(re, (w) => table.get(w));
  };

  /* The explanation, with the list folded: it is only built when opened. */
  function ask(e, done) {
    const dialog = document.createElement('dialog');
    dialog.className = 'silly-dialog';
    dialog.dataset.sillySkip = '';
    dialog.innerHTML = `<h3>精神病模式</h3><p>打开后，网站上的很多词会被换成无厘头的说法，例如“写谱”变成“拉屎”、“谱面试玩”变成“品鉴厨艺（悲）”，还会有一些小特效（彩虹标题、按钮乱晃、点哪里冒表情、偶尔地震一下）。只是换个说法，功能完全不变；你输入的内容和私信、话题圈、评论里别人写的内容都不会被替换。</p><p class="field-hint">这个开关不会保存：重新加载网页，或应用被从后台清理后再打开，都会自动关闭，需要重新打开。系统开启“减少动态效果”时不播放特效。</p><details class="silly-list"><summary>替换列表（${words().length} 条，点击展开）</summary><div class="silly-rows"></div></details><div class="button-row"><button type="button" data-silly="no">取消</button><button type="button" class="primary" data-silly="yes">继续</button></div>`;
    document.body.append(dialog);
    const list = dialog.querySelector('details');
    list.addEventListener('toggle', () => {
      const rows = dialog.querySelector('.silly-rows');
      if (list.open && !rows.childElementCount)
        rows.innerHTML = `<table><thead><tr><th>原文</th><th>替换为</th></tr></thead><tbody>${words()
          .map(([from, to]) => `<tr><td>${e(from)}</td><td>${e(to)}</td></tr>`)
          .join('')}</tbody></table>`;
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

  /* The row in 设置 › 外观 › 趣味. */
  function renderSetting(box, { esc: e }) {
    if (!box) return;
    box.innerHTML = `<div class="silly-setting"><span><b>精神病模式（不要点）</b><small>重新加载后自动关闭</small></span><button type="button" class="switch" role="switch" id="sillySwitch" aria-checked="${on}"><span></span></button></div>`;
    const button = box.querySelector('#sillySwitch'),
      show = () => button.setAttribute('aria-checked', String(on));
    button.onclick = async () => {
      if (on) {
        await disable();
        show();
        return;
      }
      ask(e, async (yes) => {
        if (yes) await enable();
        show();
      });
    };
  }

  root.DCSillyMode = {
    get LIST() {
      return words();
    },
    swap,
    enable,
    disable,
    ask,
    renderSetting,
    isOn: () => on,
  };
})(typeof window === 'undefined' ? globalThis : window);
