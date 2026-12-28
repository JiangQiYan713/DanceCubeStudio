/* 评分与评论: what players say about a chart, and since 6.7.0 the current account's own rating and comment.
   The official rules, as the official app applies them: only after playing the chart on a machine
   (IsPlayed), never on one's own chart, one comment per player, a comment always carries 1–5 stars,
   and only the chart's author may reply. The official service stores comment HTML as it is sent and the
   official app shows it as HTML, so a few formats work there although its editor offers none: bold,
   italic, underline, strike-through, colour, size, line breaks and the official emoji. This page sends
   only those, built from a fixed list, and shows others' comments through the same list. */
'use strict';
(function (root) {
  const A = root.DCAccountCore,
    PAGE = 10,
    MAX_TEXT = 500,
    EMOJI = 140,
    number = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
  const emojiName = (n) => 'emotion_' + String(n).padStart(3, '0') + '.png',
    emojiLocal = (name) => 'assets/emoji/' + name,
    COLORS = [
      ['默认', ''],
      ['红', 'rgb(222, 55, 57)'],
      ['橙', 'rgb(240, 130, 40)'],
      ['金', 'rgb(214, 168, 30)'],
      ['绿', 'rgb(39, 170, 80)'],
      ['蓝', 'rgb(60, 120, 240)'],
      ['紫', 'rgb(150, 80, 220)'],
      ['粉', 'rgb(236, 90, 160)'],
      ['灰', 'rgb(140, 140, 150)'],
    ],
    SIZES = [
      ['小', '12px'],
      ['正常', ''],
      ['大', '18px'],
      ['特大', '24px'],
    ];
  const INLINE = { STRONG: 'strong', B: 'strong', EM: 'em', I: 'em', U: 'u', S: 's', DEL: 's', STRIKE: 's' };
  /** A colour the list allows, written the way the official editor writes it, or ''. */
  function cleanColor(value) {
    const v = String(value || '')
      .trim()
      .toLowerCase();
    let m = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(v);
    if (m && m.slice(1).every((x) => +x <= 255)) return `rgb(${+m[1]}, ${+m[2]}, ${+m[3]})`;
    m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(v);
    if (!m) return '';
    const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
    return `rgb(${parseInt(hex.slice(0, 2), 16)}, ${parseInt(hex.slice(2, 4), 16)}, ${parseInt(hex.slice(4), 16)})`;
  }
  function cleanSize(value) {
    const m = /^(\d{1,2})px$/.exec(String(value || '').trim());
    return m && +m[1] >= 10 && +m[1] <= 32 ? m[1] + 'px' : '';
  }
  /** Official emoji only: the file name is checked against the fixed list. */
  function emojiOf(src) {
    const m =
      /(?:^|\/)static\/emoji\/(emotion_(\d{3})\.png)$/.exec(String(src || '')) ||
      /(?:^|\/)assets\/emoji\/(emotion_(\d{3})\.png)$/.exec(String(src || ''));
    return m && +m[2] >= 1 && +m[2] <= EMOJI ? m[1] : '';
  }
  /**
   * Comment markup reduced to the allowed list, as a tree of plain objects:
   * { text } | { tag: 'p'|'br'|'strong'|'em'|'u'|'s'|'span'|'emoji', style?, name?, children? }.
   * The markup is parsed in a document of its own, so nothing in it can run or load.
   */
  function parse(html) {
    const doc = new DOMParser().parseFromString(String(html ?? ''), 'text/html');
    const walk = (node) => {
      const out = [];
      for (const n of node.childNodes) {
        if (n.nodeType === 3) {
          if (n.data) out.push({ text: n.data });
          continue;
        }
        if (n.nodeType !== 1) continue;
        const tag = n.tagName;
        if (/^(SCRIPT|STYLE|TEMPLATE|IFRAME|OBJECT|EMBED|SVG|MATH|NOSCRIPT|HEAD|TITLE)$/.test(tag)) continue;
        if (tag === 'BR') out.push({ tag: 'br' });
        else if (tag === 'IMG') {
          const name = emojiOf(n.getAttribute('src'));
          if (name) out.push({ tag: 'emoji', name });
        } else if (INLINE[tag]) out.push({ tag: INLINE[tag], children: walk(n) });
        else if (tag === 'SPAN' || tag === 'FONT') {
          const color = cleanColor(n.style?.color || n.getAttribute('color')),
            size = cleanSize(n.style?.fontSize),
            bold = /^(bold|[6-9]00)$/.test(n.style?.fontWeight || ''),
            italic = n.style?.fontStyle === 'italic',
            children = walk(n);
          let inner = children;
          if (bold) inner = [{ tag: 'strong', children: inner }];
          if (italic) inner = [{ tag: 'em', children: inner }];
          const style = [color && 'color: ' + color, size && 'font-size: ' + size].filter(Boolean).join('; ');
          if (style) out.push({ tag: 'span', style: style + ';', children: inner });
          else out.push(...inner);
        } else if (/^(P|DIV|LI|H[1-6]|BLOCKQUOTE|PRE)$/.test(tag)) out.push({ tag: 'p', children: walk(n) });
        else out.push(...walk(n));
      }
      return out;
    };
    return walk(doc.body);
  }
  /** The tree as HTML. `local` points emoji at this site's copies; otherwise at the official app's. */
  function write(tree, e, local) {
    return tree
      .map((n) => {
        if ('text' in n) return e(n.text);
        if (n.tag === 'br') return '<br>';
        if (n.tag === 'emoji')
          return local
            ? `<img class="comment-emoji" src="${emojiLocal(n.name)}" alt="[表情]">`
            : `<img src="/static/emoji/${n.name}">`;
        const inner = write(n.children || [], e, local);
        if (n.tag === 'span') return `<span style="${e(n.style)}">${inner}</span>`;
        return `<${n.tag}>${inner}</${n.tag}>`;
      })
      .join('');
  }
  function textOf(tree) {
    return tree
      .map((n) =>
        'text' in n
          ? n.text
          : n.tag === 'br'
            ? '\n'
            : n.tag === 'emoji'
              ? '[表情]'
              : textOf(n.children || []) + (n.tag === 'p' ? '\n' : ''),
      )
      .join('');
  }
  /** The text of a comment, with line breaks. */
  function plain(html) {
    return textOf(parse(html))
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  /** What is shown on this page. */
  function display(html, e) {
    const tree = parse(html);
    return tree.length ? write(tree, e, true) : '';
  }
  /** What is sent: top-level lines become paragraphs, like the official editor writes them. */
  function outgoing(html) {
    const e = (s) =>
        String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]),
      tree = parse(html),
      lines = [];
    let line = [];
    const flush = () => {
      lines.push(line);
      line = [];
    };
    for (const n of tree) {
      if (n.tag === 'p') {
        if (line.length) flush();
        lines.push(n.children || []);
      } else if (n.tag === 'br') flush();
      else line.push(n);
    }
    if (line.length) flush();
    while (lines.length && !textOf(lines.at(-1)).trim() && !lines.at(-1).some((n) => n.tag === 'emoji'))
      lines.pop();
    while (lines.length && !textOf(lines[0]).trim() && !lines[0].some((n) => n.tag === 'emoji'))
      lines.shift();
    return lines.map((l) => `<p>${l.length ? write(l, e, false) : '<br>'}</p>`).join('');
  }
  /** Why the current account may not comment or rate, or '' when it may. */
  function blocker({ info, userId, comments = [], signedIn = true }) {
    if (!signedIn) return '游客模式只能查看评分与评论；登录后才能评分、评论和点赞。';
    if (!info?.IsPlayed) return '在机台上玩过这张谱面后才能评分和评论（官方规则）。';
    if (userId && String(info.OwnerID) === String(userId)) return '不能评分或评论自己的谱面。';
    if (comments.some((c) => String(c.UserID) === String(userId))) return 'already';
    return '';
  }
  function stat(raw) {
    const share = Object.fromEntries(
      (Array.isArray(raw?.List) ? raw.List : []).map((x) => [Number(x.Score), number(x.Percent)]),
    );
    return {
      score: number(raw?.Score),
      count: number(raw?.Count),
      mine: number(raw?.MyScore),
      share: [5, 4, 3, 2, 1].map((stars) => [stars, Math.max(0, Math.min(1, share[stars] || 0))]),
    };
  }
  const stars = (value) =>
    `<span class="stars" role="img" aria-label="${value.toFixed(1)} 星"><i style="width:${Math.max(0, Math.min(100, value * 20)).toFixed(1)}%">★★★★★</i>★★★★★</span>`;
  function statView(raw) {
    const s = stat(raw);
    if (!s.count)
      return `<p class="field-hint">还没有玩家评分${s.mine ? ' · 我给了 ' + s.mine + ' 星' : ''}</p>`;
    return `<div class="rating"><div class="rating-score"><b>${s.score.toFixed(2)}</b>${stars(s.score)}<small>${s.count.toLocaleString('zh-CN')} 人评分${s.mine ? ' · 我给了 ' + s.mine + ' 星' : ''}</small></div><div class="rating-bars">${s.share.map(([n, p]) => `<div><span>${n} 星</span><i><em style="width:${(p * 100).toFixed(1)}%"></em></i><small>${(p * 100).toFixed(1)}%</small></div>`).join('')}</div></div>`;
  }
  function commentView(row, e, { userId, owner, guest = false } = {}) {
    const face = A.mediaURL(row.HeadimgURL),
      id = number(row.UserID),
      facts = [
        row.AddTimeText || String(row.AddTime || '').slice(0, 16),
        number(row.PlayCount) ? '玩过 ' + number(row.PlayCount) + ' 次' : '',
      ].filter(Boolean),
      replies = Array.isArray(row.ReplyList) ? row.ReplyList : [],
      mine = userId && String(id) === String(userId),
      body = display(row.Content, e);
    return `<article class="comment${mine ? ' mine' : ''}" data-topic="${e(row.TopicID)}"><span class="account-face">${face ? `<img src="${e(face)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<svg class="icon" aria-hidden="true"><use href="#i-user"></use></svg>'}</span><div><header><b>${e(row.UserName || '玩家')}</b>${id ? `<button type="button" class="comment-user" data-comment-user="${id}" ${guest ? 'disabled title="游客模式不支持：玩家主页需要登录"' : 'title="查看玩家主页"'}>ID ${id}</button>` : ''}${mine ? '<em class="tiny-tag">我</em>' : ''}${number(row.Score) ? stars(number(row.Score)) : ''}<small>${e(facts.join(' · '))}</small></header><div class="comment-body">${body || '<p>（没有文字）</p>'}</div>${replies.map((r) => `<div class="comment-reply"><b>谱师回复</b><div class="comment-body">${display(r.Content, e)}</div><small>${e(r.AddTimeText || '')}</small>${owner ? `<button type="button" class="comment-tool" data-comment-delete="${e(r.TopicID)}" data-comment-kind="回复">删除</button>` : ''}</div>`).join('')}<footer><button type="button" class="comment-tool${row.IsLiked === true || row.IsLiked === 'True' ? ' on' : ''}" data-comment-like="${e(row.TopicID)}" ${guest ? 'disabled title="游客模式不支持：点赞需要登录"' : ''} aria-pressed="${row.IsLiked === true || row.IsLiked === 'True'}">赞 ${number(row.LikeCount) || 0}</button>${owner && !mine ? `<button type="button" class="comment-tool" data-comment-reply="${e(row.TopicID)}">回复</button>` : ''}${mine ? `<button type="button" class="comment-tool" data-comment-delete="${e(row.TopicID)}" data-comment-kind="评论">删除我的评论</button>` : ''}</footer></div></article>`;
  }
  /** The formatting bar and the writing area. Emoji are added as pictures of this site's copies. */
  function editorView(
    e,
    {
      tips = '写下评论…',
      starsWanted = true,
      mine = 0,
      note = '评论以当前账号公开发表，每人每张谱面只能评论一次，删除后可以重写。',
      formats = '格式（加粗、斜体、颜色、字号、表情）在官方 App 里同样显示。',
      max = MAX_TEXT,
      send = '发表',
    } = {},
  ) {
    return `<form class="comment-editor" data-comment-form data-max="${max}">${starsWanted ? `<div class="star-pick" role="radiogroup" aria-label="评分">${[1, 2, 3, 4, 5].map((n) => `<button type="button" role="radio" data-star="${n}" aria-checked="${n === mine}" aria-label="${n} 星">★</button>`).join('')}<small data-star-text>${mine ? mine + ' 星' : '请选择评分（必选）'}</small></div>` : ''}<div class="comment-toolbar" role="toolbar" aria-label="文字格式"><button type="button" data-format="bold" title="加粗"><b>B</b></button><button type="button" data-format="italic" title="斜体"><i>I</i></button><button type="button" data-format="underline" title="下划线"><u>U</u></button><button type="button" data-format="strikeThrough" title="删除线"><s>S</s></button><select data-format-color aria-label="文字颜色">${COLORS.map(([n, v]) => `<option value="${v}">${v ? '● ' : ''}${n}</option>`).join('')}</select><select data-format-size aria-label="文字大小">${SIZES.map(([n, v]) => `<option value="${v}" ${v ? '' : 'selected'}>${n}</option>`).join('')}</select><button type="button" data-emoji-open aria-expanded="false" title="官方表情">☺ 表情</button></div><div class="emoji-grid" data-emoji-grid hidden></div><div class="comment-input" contenteditable="true" role="textbox" aria-multiline="true" aria-label="评论内容" data-placeholder="${e(tips)}"></div><div class="comment-preview-line"><small data-comment-count>0 / ${max}</small><span class="comment-actions"><button type="button" data-comment-cancel>取消</button><button type="submit" class="primary" data-comment-send>${e(send)}</button></span></div><p class="field-hint">${e(formats)}${e(note)}</p></form>`;
  }
  function bindEditor(form, { onSend, onCancel }) {
    const input = form.querySelector('.comment-input'),
      count = form.querySelector('[data-comment-count]'),
      max = number(form.dataset.max) || MAX_TEXT;
    let starValue = number(form.querySelector('[aria-checked="true"]')?.dataset.star);
    const exec = (command, value) => {
      input.focus();
      try {
        document.execCommand('styleWithCSS', false, command === 'foreColor' || command === 'fontSize');
        document.execCommand(command, false, value);
      } catch {
        /* Not supported here: the text stays plain. */
      }
      update();
    };
    const update = () => {
      const n = plain(input.innerHTML).length;
      count.textContent = n + ' / ' + max;
      count.classList.toggle('over', n > max);
    };
    input.addEventListener('input', update);
    // Pasted text arrives without its formatting, so only the list's own formats are ever in the box.
    input.addEventListener('paste', (event) => {
      const text = event.clipboardData?.getData('text/plain');
      if (text === undefined) return;
      event.preventDefault();
      document.execCommand('insertText', false, text);
    });
    form.querySelectorAll('[data-format]').forEach((b) => (b.onclick = () => exec(b.dataset.format)));
    form.querySelector('[data-format-color]').onchange = (event) => {
      exec('foreColor', event.target.value || 'inherit');
      event.target.value = '';
    };
    form.querySelector('[data-format-size]').onchange = (event) => {
      const size = event.target.value;
      // execCommand only knows sizes 1–7; mark the selection, then turn the mark into a pixel size.
      exec('fontSize', '7');
      input.querySelectorAll('font[size="7"]').forEach((font) => {
        const span = document.createElement('span');
        if (size) span.style.fontSize = size;
        span.append(...font.childNodes);
        font.replaceWith(span);
      });
      input.querySelectorAll('span').forEach((span) => {
        if (span.style.fontSize === 'xxx-large' || span.style.fontSize === '-webkit-xxx-large')
          span.style.fontSize = size || '';
      });
      event.target.value = '';
      update();
    };
    const grid = form.querySelector('[data-emoji-grid]'),
      opener = form.querySelector('[data-emoji-open]');
    opener.onclick = () => {
      if (!grid.childElementCount)
        grid.innerHTML = Array.from(
          { length: EMOJI },
          (_, i) =>
            `<button type="button" data-emoji="${emojiName(i + 1)}" aria-label="表情 ${i + 1}"><img src="${emojiLocal(emojiName(i + 1))}" alt="" loading="lazy"></button>`,
        ).join('');
      grid.hidden = !grid.hidden;
      opener.setAttribute('aria-expanded', String(!grid.hidden));
    };
    grid.onclick = (event) => {
      const b = event.target.closest('[data-emoji]');
      if (!b) return;
      exec('insertHTML', `<img class="comment-emoji" src="${emojiLocal(b.dataset.emoji)}" alt="[表情]">`);
    };
    form.querySelectorAll('[data-star]').forEach(
      (b) =>
        (b.onclick = () => {
          starValue = +b.dataset.star;
          form.querySelectorAll('[data-star]').forEach((x) => {
            x.setAttribute('aria-checked', String(x === b));
            x.classList.toggle('lit', +x.dataset.star <= starValue);
          });
          form.querySelector('[data-star-text]').textContent = starValue + ' 星';
        }),
    );
    form
      .querySelectorAll('[data-star]')
      .forEach((x) => x.classList.toggle('lit', +x.dataset.star <= starValue));
    form.querySelector('[data-comment-cancel]').onclick = onCancel;
    form.onsubmit = async (event) => {
      event.preventDefault();
      const html = outgoing(input.innerHTML),
        text = plain(html);
      if (!text && !/<img /.test(html)) return onSend.error('请先写下评论内容');
      if (text.length > max) return onSend.error(`最多 ${max} 字`);
      if (form.querySelector('[data-star]') && !starValue) return onSend.error('请选择评分');
      const send = form.querySelector('[data-comment-send]');
      send.disabled = true;
      try {
        await onSend(html, starValue);
      } finally {
        send.disabled = false;
      }
    };
    update();
    return input;
  }
  /* h: { box, musicId, info, userId, request, esc, isCurrent(), openPlayer(id), status(text) } */
  async function render(h) {
    const { box, musicId, request, esc: e } = h,
      live = () => h.isCurrent() && box.isConnected,
      signedIn = !!h.userId,
      owner = signedIn && String(h.info?.OwnerID) === String(h.userId),
      say = (text) => (h.status ? h.status(text) : 0);
    let page = 0,
      shown = 0,
      mine = 0;
    const comments = [];
    box.innerHTML =
      '<h4>评分与评论</h4><div data-rating><p class="field-hint">正在读取评分…</p></div><div data-own></div><div data-comments></div><button type="button" data-more hidden>更多评论</button>';
    const more = box.querySelector('[data-more]'),
      list = box.querySelector('[data-comments]'),
      own = box.querySelector('[data-own]');
    const reload = () => render(h);
    function ownArea() {
      const why = blocker({ info: h.info, userId: h.userId, comments, signedIn });
      if (why === 'already') {
        own.innerHTML = `<p class="field-hint">你已经评论过这张谱面（每人一次）。删除后可以重写。${mine ? ' 评分 ' + mine + ' 星，可在下方修改。' : ''}</p>${rateOnly()}`;
        bindRate();
        return;
      }
      if (why) {
        own.innerHTML = `<p class="field-hint comment-blocked">${e(why)}</p>`;
        return;
      }
      own.innerHTML = `<div class="button-row"><button type="button" class="primary" data-comment-write>写评论</button></div>${rateOnly()}`;
      bindRate();
      own.querySelector('[data-comment-write]').onclick = () => {
        own.innerHTML = editorView(e, { mine });
        const form = own.querySelector('form');
        const onSend = async (html, score) => {
          await post(html, score, 0);
        };
        onSend.error = (text) => say(text);
        bindEditor(form, { onSend, onCancel: ownArea }).focus();
      };
    }
    function rateOnly() {
      return `<div class="rate-only"><span>只评分：</span>${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="star-button${n <= mine ? ' lit' : ''}" data-rate="${n}" aria-label="评 ${n} 星">★</button>`).join('')}</div>`;
    }
    function bindRate() {
      own.querySelectorAll('[data-rate]').forEach(
        (b) =>
          (b.onclick = async () => {
            const n = +b.dataset.rate;
            if (!mine && !confirm(`确认给这张谱面评 ${n} 星？评分以当前账号公开记录。`)) return;
            try {
              await request('/api/MusicData/Score', { method: 'POST', params: { musicId, score: n } });
              say('评分成功：' + n + ' 星');
              reload();
            } catch (err) {
              say('评分失败：' + err.message);
            }
          }),
      );
    }
    async function post(html, score, parent) {
      try {
        await request('/api/MusicData/CommentScore', {
          method: 'POST',
          params: { musicId, score: parent ? 4 : score },
          body: { Content: html, ParentID: parent },
        });
        say(parent ? '已回复' : '评论已发表');
        reload();
      } catch (err) {
        say((parent ? '回复' : '评论') + '失败：' + err.message);
      }
    }
    list.onclick = async (event) => {
      const user = event.target.closest('[data-comment-user]');
      if (user) {
        h.openPlayer?.(+user.dataset.commentUser);
        return;
      }
      if (!signedIn) return;
      const like = event.target.closest('[data-comment-like]');
      if (like) {
        const on = like.getAttribute('aria-pressed') === 'true';
        like.disabled = true;
        try {
          await request('/api/MusicData/LikeComment', {
            method: 'POST',
            params: { topicId: like.dataset.commentLike, result: on ? 2 : 1 },
          });
          const n = number(like.textContent.replace(/\D/g, '')) + (on ? -1 : 1);
          like.setAttribute('aria-pressed', String(!on));
          like.classList.toggle('on', !on);
          like.textContent = '赞 ' + Math.max(0, n);
        } catch (err) {
          say('点赞失败：' + err.message);
        }
        like.disabled = false;
        return;
      }
      const del = event.target.closest('[data-comment-delete]');
      if (del) {
        if (!confirm(`确定删除这条${del.dataset.commentKind}吗？删除后不能恢复。`)) return;
        try {
          await request('/api/MusicData/DeleteComment', {
            method: 'POST',
            params: { topicId: del.dataset.commentDelete, musicId },
          });
          say('已删除');
          reload();
        } catch (err) {
          say('删除失败：' + err.message);
        }
        return;
      }
      const reply = event.target.closest('[data-comment-reply]');
      if (reply && owner) {
        const article = reply.closest('article');
        article.querySelector('.comment-editor')?.remove();
        article
          .querySelector(':scope > div')
          .insertAdjacentHTML('beforeend', editorView(e, { tips: '回复这条评论…', starsWanted: false }));
        const form = article.querySelector('.comment-editor');
        const onSend = (html) => post(html, 0, +reply.dataset.commentReply);
        onSend.error = (text) => say(text);
        bindEditor(form, { onSend, onCancel: () => form.remove() }).focus();
      }
    };
    async function next() {
      more.disabled = true;
      more.hidden = false;
      more.textContent = '正在读取评论…';
      try {
        const rows = A.list(
          await request('/api/MusicData/GetReplies', { params: { musicId, page: page + 1, pagesize: PAGE } }),
        );
        if (!live()) return;
        page++;
        shown += rows.length;
        comments.push(...rows);
        list.insertAdjacentHTML(
          'beforeend',
          rows.map((row) => commentView(row, e, { userId: h.userId, owner, guest: !signedIn })).join(''),
        );
        if (!shown) list.innerHTML = '<p class="field-hint">还没有评论</p>';
        more.hidden = rows.length < PAGE;
        more.textContent = '更多评论';
        if (page === 1) ownArea();
        else if (comments.some((c) => String(c.UserID) === String(h.userId))) ownArea();
      } catch (err) {
        if (!live()) return;
        more.textContent = '评论读取失败，点此重试';
        more.title = err.message;
      }
      more.disabled = false;
    }
    more.onclick = next;
    try {
      const raw = await request('/api/MusicData/GetScoreStat', { params: { musicId } });
      mine = stat(raw).mine;
      if (live()) box.querySelector('[data-rating]').innerHTML = statView(raw);
    } catch (err) {
      if (live())
        box.querySelector('[data-rating]').innerHTML =
          `<p class="field-hint">评分暂时无法读取：${e(err.message)}</p>`;
    }
    if (live()) await next();
  }
  root.DCAccountFeedback = {
    render,
    plain,
    stat,
    parse,
    display,
    outgoing,
    blocker,
    cleanColor,
    EMOJI,
    editorView,
    bindEditor,
  };
})(typeof window === 'undefined' ? globalThis : window);
