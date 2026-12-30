/* 6.21.0 界面语言 (DCLang): the interface is written in Chinese; other wordings are map files in dist/lang/,
   applied to the page as it is shown. Two layers, in this order:
     1. the language (zh as written, or en: lang/en.js, loaded when chosen; the globe button on 主页);
     2. 精神病模式, a joke wording of the current language (lang/silly-zh.js, lang/silly-en.js), not saved.
   What the user or other players wrote is never touched: typed text (inputs, text areas, editable areas),
   private messages, topics and replies, comments, names, song titles, team texts and the documents. Text that
   appears later, or that the page changes, is reworded too; everything is put back when a layer goes off. */
'use strict';
(function (root) {
  const MAPS = (root.DCLangMaps = root.DCLangMaps || {}),
    KEY = 'dc-studio-lang',
    ATTRS = ['title', 'placeholder', 'aria-label'],
    // Typed text, code, and what people wrote (players, the official service's posts, the documents).
    SKIP = [
      'script,style,textarea,input,select,option,code,pre,svg,[contenteditable],[data-lang-skip],[data-silly-skip]',
      '.markdown-body,.msg-text,.chat-text,.chat-bubble,.chat-name,.topic-text,.topic-preview,.topic-author',
      '.topic-who,.comment-body,.comment-user,.comment-reply,.comment-preview-line,.team-intro',
      '.team-card-name h4,.team-member-name>b,.pub-who>b,.pub-song-text>b,.song-row-text,.storage-song-text>b',
      '.song-title-art,.merge-bar-name,.player-name,.account-name,.id-title',
    ].join(',');
  const CJK = /[\u3400-\u9fff\u3000-\u303f\uff01-\uff5e“”‘’…—·]+/g,
    HAN = /[\u3400-\u9fff]/,
    PUNCT = {
      '，': ', ',
      '。': '. ',
      '、': ', ',
      '：': ': ',
      '；': '; ',
      '！': '! ',
      '？': '? ',
      '（': ' (',
      '）': ') ',
      '“': '"',
      '”': '"',
      '‘': "'",
      '’': "'",
      '《': '"',
      '》': '"',
      '【': '[',
      '】': ']',
      '「': '"',
      '」': '"',
      '…': '...',
      '—': '-',
      '·': ' · ',
      '～': '~',
      '\u3000': ' ',
    };

  function load() {
    try {
      const v = root.localStorage?.getItem(KEY);
      return v === 'en' ? 'en' : 'zh';
    } catch {
      return 'zh';
    }
  }
  let lang = load(),
    silly = false;

  /* ---- the language layer */
  let dict = null,
    longest = 1;
  function useMap() {
    const m = MAPS[lang];
    dict = m ? new Map(Object.entries(m.phrases || {})) : null;
    longest = 1;
    if (dict) for (const k of dict.keys()) longest = Math.max(longest, Math.min(64, k.length));
  }
  const punct = (s) => s.replace(/[，。、：；！？（）“”‘’《》【】「」…—·～\u3000]/g, (c) => PUNCT[c] ?? c);
  /** One run of Chinese: as a phrase, else in pieces when the map knows nearly all of it (else as it is). */
  function run(text) {
    const whole = dict.get(text);
    if (whole !== undefined) return whole;
    const core = text.replace(/^[^\u3400-\u9fff]+|[^\u3400-\u9fff]+$/g, '');
    if (core !== text && dict.has(core)) {
      const [head, tail] = text.split(core);
      return punct(head) + dict.get(core) + punct(tail);
    }
    const out = [];
    let covered = 0,
      han = 0;
    for (let i = 0; i < text.length;) {
      let hit = '';
      for (let n = Math.min(longest, text.length - i); n > 0; n--) {
        const piece = text.slice(i, i + n);
        if (dict.has(piece)) {
          hit = piece;
          break;
        }
      }
      if (hit) {
        out.push(dict.get(hit));
        covered += (hit.match(/[\u3400-\u9fff]/g) || []).length;
        han += (hit.match(/[\u3400-\u9fff]/g) || []).length;
        i += hit.length;
      } else {
        const c = text[i];
        if (HAN.test(c)) han++;
        out.push(PUNCT[c] ?? c);
        i++;
      }
    }
    // (what a player wrote rarely consists of interface words only: such text stays as it is)
    if (!han || covered / han < 0.8) return text;
    return out.join(' ');
  }
  // sentences first, then clauses; a piece the map does not know stays as it is
  const SPLITS = [/([。；！？])/, /([，：、])/];
  function pieces(text, level) {
    if (level >= SPLITS.length || !SPLITS[level].test(text)) return text;
    const parts = text.split(SPLITS[level]);
    let any = false;
    const done = parts.map((x) => {
      if (!HAN.test(x)) return punct(x);
      let y = run(x);
      if (y === x) y = pieces(x, level + 1);
      if (y !== x) any = true;
      return y;
    });
    return any ? done.join(' ') : text;
  }
  function translate(text) {
    if (!dict || !HAN.test(text)) return text;
    const trimmed = text.trim(),
      whole = dict.get(trimmed);
    if (whole !== undefined) return text.replace(trimmed, whole);
    let out = text.replace(CJK, (r) => {
      if (!HAN.test(r)) return punct(r);
      let t = run(r);
      // a paragraph of several sentences: sentence by sentence (each one as above)
      if (t === r) t = pieces(r, 0);
      return t === r ? r : ' ' + t + ' ';
    });
    if (out === text) return text;
    // one space between words, none before punctuation or inside brackets; the text's own edges kept
    out = out
      .replace(/\s{2,}/g, ' ')
      .replace(/ ([,.;:!?)\]])/g, '$1')
      .replace(/([(\[]) /g, '$1')
      .trim();
    return text.match(/^\s*/)[0] + out + text.match(/\s*$/)[0];
  }

  /* ---- the joke layer */
  let jokes = null;
  function useJokes() {
    const words = MAPS['silly-' + lang]?.words || [];
    if (!words.length) {
      jokes = null;
      return;
    }
    const table = new Map(words),
      ascii = (s) => /^[\x20-\x7e]+$/.test(s),
      esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(
      words
        .map(([from]) => from)
        .sort((a, b) => b.length - a.length)
        .map((s) => (ascii(s) ? `\\b${esc(s)}\\b` : esc(s)))
        .join('|'),
      'g',
    );
    jokes = (text) => text.replace(pattern, (w) => table.get(w) ?? w);
  }

  /** What the page shows for a written text: the language, then the jokes. */
  function word(text) {
    let out = translate(text);
    if (silly && jokes) out = jokes(out);
    return out;
  }

  /* ---- the page */
  let observer = null;
  // node -> { original, shown } for text; element -> { attr: { original, shown } } for attributes.
  let texts = new Map(),
    attrs = new Map();
  const active = () => (lang !== 'zh' && dict) || (silly && jokes);
  const skipped = (el) => !el || !!el.closest?.(SKIP);
  function text(node) {
    if (skipped(node.parentElement)) return;
    const seen = texts.get(node);
    // The page changed the text since: that is the new original.
    const original = seen && node.data === seen.shown ? seen.original : node.data,
      shown = word(original);
    if (shown === original) {
      if (seen && node.data !== original) node.data = original;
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
        shown = word(original);
      if (shown === original) {
        if (seen && value !== original) el.setAttribute(name, original);
        continue;
      }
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
      else if (!skipped(node)) attributes(node);
  }
  function flush(records) {
    for (const r of records) {
      if (r.type === 'characterData') text(r.target);
      else if (r.type === 'attributes') attributes(r.target);
      else r.addedNodes.forEach(walk);
    }
  }
  function restore() {
    for (const [node, { original, shown }] of texts) if (node.data === shown) node.data = original;
    for (const [el, map] of attrs)
      for (const [name, { original, shown }] of Object.entries(map))
        if (el.getAttribute(name) === shown) el.setAttribute(name, original);
    texts = new Map();
    attrs = new Map();
  }
  /** Rewords the whole page for the current layers (or puts it back when none is on). */
  function refresh() {
    if (!root.document?.body) return;
    restore();
    document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
    document.documentElement.dataset.lang = lang;
    document.documentElement.classList.toggle('silly', silly);
    if (!active()) {
      observer?.disconnect();
      observer = null;
      return;
    }
    walk(document.body);
    if (document.title) {
      const t = word(document.title);
      if (t !== document.title) document.title = t;
    }
    if (!observer) {
      // Our own writes come back here too; they change nothing the second time.
      observer = new MutationObserver(flush);
      observer.observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ATTRS,
      });
    }
  }

  /* ---- loading the maps */
  const loading = {};
  function script(name) {
    if (MAPS[name]) return Promise.resolve(true);
    if (!root.document) return Promise.resolve(false);
    return (loading[name] ||= new Promise((resolve) => {
      const s = document.createElement('script'),
        v = document.querySelector('script[src*="js/core/lang.js"]')?.src.split('?v=')[1];
      s.src = 'lang/' + name + '.js' + (v ? '?v=' + v : '');
      s.onload = () => resolve(!!MAPS[name]);
      s.onerror = () => {
        delete loading[name];
        resolve(false);
      };
      document.head.append(s);
    }));
  }
  async function setLang(next) {
    next = next === 'en' ? 'en' : 'zh';
    if (next !== 'zh' && !(await script(next))) throw Error('语言文件读取失败，请检查网络后重试');
    if (next !== 'zh' && silly) await script('silly-' + next);
    lang = next;
    try {
      root.localStorage?.setItem(KEY, lang);
    } catch {}
    useMap();
    useJokes();
    refresh();
    root.dispatchEvent?.(new CustomEvent('dc-lang', { detail: { lang } }));
  }
  async function setSilly(on) {
    if (on) await script('silly-' + lang);
    silly = !!on;
    useJokes();
    refresh();
    root.dispatchEvent?.(new CustomEvent('dc-silly-mode', { detail: { on: silly } }));
  }
  /* 主页's globe button: 中文 / English. */
  function globe(button) {
    if (!button || button.dataset.langReady) return;
    button.dataset.langReady = '1';
    button.onclick = (event) => {
      event.stopPropagation();
      document.querySelector('.lang-menu')?.remove();
      const menu = document.createElement('div');
      menu.className = 'lang-menu';
      menu.setAttribute('role', 'menu');
      menu.dataset.langSkip = '';
      menu.innerHTML = [
        ['zh', '中文'],
        ['en', 'English'],
      ]
        .map(
          ([id, name]) =>
            `<button type="button" role="menuitemradio" aria-checked="${lang === id}" data-lang-pick="${id}">${name}</button>`,
        )
        .join('');
      button.after(menu);
      const close = () => {
        menu.remove();
        document.removeEventListener('click', close);
      };
      setTimeout(() => document.addEventListener('click', close), 0);
      menu.querySelectorAll('[data-lang-pick]').forEach(
        (b) =>
          (b.onclick = async () => {
            close();
            try {
              await setLang(b.dataset.langPick);
            } catch (err) {
              root.toast?.(err.message);
            }
          }),
      );
    };
  }

  useMap();
  useJokes();
  if (root.document) {
    const start = async () => {
      globe(document.getElementById('langButton'));
      if (lang !== 'zh') {
        const want = lang;
        lang = 'zh';
        await setLang(want).catch(() => setLang('zh'));
      }
    };
    if (document.readyState === 'loading')
      document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
  }
  root.DCLang = {
    translate,
    word,
    setLang,
    setSilly,
    refresh,
    globe,
    get lang() {
      return lang;
    },
    get silly() {
      return silly;
    },
    jokes: () => MAPS['silly-' + lang]?.words || [],
    SKIP,
  };
})(typeof window === 'undefined' ? globalThis : window);
