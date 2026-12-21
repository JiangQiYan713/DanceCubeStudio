/* 评分与评论: what players say about a chart, read from the official service. Reading only: rating and
   commenting stay on the official page. */
'use strict';
(function (root) {
  const A = root.DCAccountCore,
    PAGE = 10,
    number = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
  /** The text of a comment. The markup is parsed in a document of its own, so nothing in it can run or load. */
  function plain(html) {
    const doc = new DOMParser().parseFromString(String(html ?? ''), 'text/html');
    for (const el of doc.querySelectorAll('script,style')) el.remove();
    for (const el of doc.querySelectorAll('br,p,div,li')) el.append('\n');
    return doc.body.textContent.replace(/\n{3,}/g, '\n\n').trim();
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
    if (!s.count) return '<p class="field-hint">还没有玩家评分</p>';
    return `<div class="rating"><div class="rating-score"><b>${s.score.toFixed(2)}</b>${stars(s.score)}<small>${s.count.toLocaleString('zh-CN')} 人评分${s.mine ? ' · 我给了 ' + s.mine + ' 星' : ''}</small></div><div class="rating-bars">${s.share.map(([n, p]) => `<div><span>${n} 星</span><i><em style="width:${(p * 100).toFixed(1)}%"></em></i><small>${(p * 100).toFixed(1)}%</small></div>`).join('')}</div></div>`;
  }
  function commentView(row, e) {
    const face = A.mediaURL(row.HeadimgURL),
      facts = [
        row.AddTimeText || String(row.AddTime || '').slice(0, 16),
        number(row.PlayCount) ? '玩过 ' + number(row.PlayCount) + ' 次' : '',
        number(row.LikeCount) ? '赞 ' + number(row.LikeCount) : '',
      ].filter(Boolean),
      replies = Array.isArray(row.ReplyList) ? row.ReplyList : [];
    return `<article class="comment"><span class="account-face">${face ? `<img src="${e(face)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<svg class="icon" aria-hidden="true"><use href="#i-user"></use></svg>'}</span><div><header><b>${e(row.UserName || '玩家')}</b>${number(row.Score) ? stars(number(row.Score)) : ''}<small>${e(facts.join(' · '))}</small></header><p>${e(plain(row.Content)) || '（没有文字）'}</p>${replies.map((r) => `<p class="comment-reply"><b>回复</b> ${e(plain(r.Content))} <small>${e(r.AddTimeText || '')}</small></p>`).join('')}</div></article>`;
  }
  /* h: { box, musicId, request, esc, isCurrent() } */
  async function render(h) {
    const { box, musicId, request, esc: e } = h,
      live = () => h.isCurrent() && box.isConnected;
    let page = 0,
      shown = 0;
    box.innerHTML =
      '<h4>评分与评论</h4><div data-rating><p class="field-hint">正在读取评分…</p></div><div data-comments></div><button type="button" data-more hidden>更多评论</button>';
    const more = box.querySelector('[data-more]'),
      list = box.querySelector('[data-comments]');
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
        list.insertAdjacentHTML('beforeend', rows.map((row) => commentView(row, e)).join(''));
        if (!shown) list.innerHTML = '<p class="field-hint">还没有评论</p>';
        more.hidden = rows.length < PAGE;
        more.textContent = '更多评论';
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
      if (live()) box.querySelector('[data-rating]').innerHTML = statView(raw);
    } catch (err) {
      if (live())
        box.querySelector('[data-rating]').innerHTML =
          `<p class="field-hint">评分暂时无法读取：${e(err.message)}</p>`;
    }
    if (live()) await next();
  }
  root.DCAccountFeedback = { render, plain, stat };
})(typeof window === 'undefined' ? globalThis : window);
