/* 6.14.0 制谱须知: before the editor opens for the first time the user agrees, item by item, that this is a
   third-party tool and that its charts cannot be uploaded to the official service or machines as they are.
   Those who want to publish officially read the official upload notice (scrolled to the end). Kept on
   this device; read again and withdrawn in 关于 → 制谱须知 (6.17.10; was 设置), after which it is asked again. Not agreeing
   leaves the editor (back to the library) and asks again next time. */
'use strict';
(function (root) {
  const KEY = 'dc-studio-chart-consent',
    VERSION = 1,
    UPLOAD_LINK = 'https://danceweb.shenghuayule.com/MusicMaker/#/';
  const ITEMS = [
    '我理解本客户端属于第三方工具，服务对象涵盖全球范围，与“舞立方”官方无任何关系。',
    '我理解使用本客户端制作的谱面仅能在本客户端或其它工具上游玩和导出，无法直接上传至官方服务器和机台。',
  ];
  /* The official notices, shortened and put plainly (the official wording governs). */
  const NOTICES = [
    {
      title: '官方自制谱上传须知（试行）',
      date: '2025-09-29',
      by: 'Kanami',
      body: [
        ['审核试行中', '审核相关问题请联系 Kanami 或 镜花水月。'],
        ['新创作者认证', '首次上传前需认证：提交至少一份自己设计的谱面文件。已认证的创作者免于此步。'],
        ['谱面上架审核', '申请上架时需同时提交谱面压缩包。'],
        ['谱面规范', '不得上传“整活”谱面；秀谱中不能有过多的长直线滑键。'],
        [
          '曲目授权',
          '需以书面形式正式向版权方申请授权，并明确说明舞立方是商业产品。协议类授权（如 CC BY 4.0）必须明确允许商业使用。',
        ],
        [
          '曲目类型',
          '遵守原作者对二次创作的规定；Remix 需取得原作者的 Remix 授权，否则视为 Bootleg，不允许上传。',
        ],
        [
          '不允许上传',
          '① 其它游戏的原创或独占曲目及其 Remix；② 未经授权的翻唱、国语 DJ 曲；③ 有争议的曲目（鬼畜、违反公序良俗、作者有争议）；④ 首发于《舞立方EVO》的原创曲目（在游戏内上架后可以）。',
        ],
        ['歌曲封面', '不得违反公序良俗，不得使用其它游戏的原创封面。'],
        ['备注', '平台可下架不合规内容，并可暂停或取消上传资格。'],
      ],
    },
    {
      title: '上传须知补充说明',
      date: '2025-10-16',
      by: 'Kanami',
      body: [
        ['审核时间', '工作日 9:00–12:00、13:30–18:00；其它时间不一定能处理。'],
        ['怎么联系', '不要只发“在不在”，请直接把事情说清楚留言；长时间没有回复可以再提醒。'],
        ['写明内容', '说明是“新创作者认证”还是“谱面上架审核”，附上谱面 / 创作者 ID 和授权截图。'],
        ['提交文件', '官方编辑器导出文件夹的 ZIP 压缩包，或 Malody 导出的 mcz。'],
        ['一律不受理', '没有授权图；曲目超过 4 分钟；“共享授权”；无法追溯作者或来源的曲目。'],
      ],
    },
  ];
  const LEGAL = [
    '本客户端不是官方产品，不提供、也不能代替官方的上传、审核与上架。',
    '导入、制作和导出的音乐、图片与谱面，版权与授权由你自己负责；本客户端只在本机处理这些文件。',
    '需要发布或上传时，以官方当时的规则为准；上面的内容是转述，可能过时。',
    '更完整的说明见 关于 → 法律声明与数据说明（LEGAL）。',
  ];
  const e = (v) =>
    String(v ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  function read() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || 'null');
      return v && v.v === VERSION && v.agreed === true ? v : null;
    } catch {
      return null;
    }
  }
  const agreed = () => !!read();
  function save(upload) {
    try {
      localStorage.setItem(
        KEY,
        JSON.stringify({ v: VERSION, agreed: true, upload: !!upload, at: Date.now() }),
      );
    } catch {}
  }
  function withdraw() {
    try {
      localStorage.removeItem(KEY);
    } catch {}
  }
  function noticeHTML() {
    return `${NOTICES.map(
      (n, i) =>
        `<details class="consent-notice" ${i === 0 ? 'open' : ''}><summary><b>${e(n.title)}</b><small>${e(n.date)} · 发布者 ${e(n.by)}</small></summary><dl>${n.body.map(([k, v]) => `<dt>${e(k)}</dt><dd>${e(v)}</dd>`).join('')}</dl></details>`,
    ).join(
      '',
    )}<details class="consent-notice" open><summary><b>你需要留意的法律要点</b><small>DanceCube Studio</small></summary><ul>${LEGAL.map((t) => `<li>${e(t)}</li>`).join('')}</ul></details><p class="consent-link">官方自制谱上传链接：<a href="${UPLOAD_LINK}" target="_blank" rel="noopener noreferrer">${UPLOAD_LINK}</a></p><p class="consent-end">— 已到底部 —</p>`;
  }
  let pending = null;
  /** Resolves true once the user has agreed (at once if already agreed), false if they did not. */
  function ensure() {
    if (agreed()) return Promise.resolve(true);
    if (pending) return pending;
    pending = new Promise((resolve) => {
      const d = document.createElement('dialog');
      d.id = 'consentDialog';
      d.className = 'consent-dialog';
      d.setAttribute('aria-labelledby', 'consentTitle');
      document.body.append(d);
      const $ = (id) => d.querySelector('#' + id);
      const finish = (ok) => {
        d.close();
        d.remove();
        pending = null;
        resolve(ok);
      };
      d.addEventListener('cancel', (event) => {
        event.preventDefault();
        refuse();
      });
      const refuse = () => {
        d.innerHTML = `<h3 id="consentTitle">未同意制谱须知</h3><p class="modal-copy">不同意就不能进入谱面编辑器，将返回歌曲库。下次进入编辑器时会再询问。</p><div class="modal-actions"><button type="button" id="consentBack">再看一次</button><button type="button" class="primary" id="consentLeave">返回歌曲库</button></div>`;
        $('consentBack').onclick = step1;
        $('consentLeave').onclick = () => finish(false);
      };
      const step1 = () => {
        d.innerHTML = `<h3 id="consentTitle">制谱须知 <small>1 / 2</small></h3><p class="modal-copy">进入谱面编辑器前，请逐条确认：</p>${ITEMS.map((t, i) => `<label class="consent-item"><input type="checkbox" data-consent-item="${i}"> <span>${e(t)}</span></label>`).join('')}<div class="modal-actions"><button type="button" id="consentRefuse">不同意</button><button type="button" class="primary" id="consentNext" disabled>同意，下一步</button></div>`;
        const boxes = [...d.querySelectorAll('[data-consent-item]')];
        boxes.forEach(
          (b) => (b.onchange = () => ($('consentNext').disabled = !boxes.every((x) => x.checked))),
        );
        $('consentRefuse').onclick = refuse;
        $('consentNext').onclick = step2;
      };
      const step2 = () => {
        d.innerHTML = `<h3 id="consentTitle">制谱须知 <small>2 / 2</small></h3><p class="modal-copy">请问您有上传官方机台的需求吗？</p><div class="modal-actions consent-choice"><button type="button" id="consentNoUpload">没有</button><button type="button" id="consentUpload">有</button></div>`;
        $('consentUpload').onclick = upload;
        $('consentNoUpload').onclick = noUpload;
      };
      const noUpload = () => {
        d.innerHTML = `<h3 id="consentTitle">已记录：暂无上传官方的需求</h3><p class="modal-copy">如果以后需要上传官方机台，请到 关于 → 制谱须知 撤回同意，再次进入编辑器时即可查看官方上传须知。</p><div class="modal-actions"><button type="button" id="consentBack">返回上一步</button><button type="button" class="primary" id="consentAgree">我知道了，进入编辑器</button></div>`;
        $('consentBack').onclick = step2;
        $('consentAgree').onclick = () => {
          save(false);
          finish(true);
        };
      };
      const upload = () => {
        d.innerHTML = `<h3 id="consentTitle">官方上传须知</h3><p class="modal-copy">本客户端制作的谱面不能直接上传。需要上架时请按官方规则准备并提交。请读到底部后继续。</p><div class="consent-scroll" id="consentScroll" tabindex="0">${noticeHTML()}</div><div class="modal-actions"><button type="button" id="consentBack">返回上一步</button><button type="button" class="primary" id="consentAgree" disabled>请先读到底部</button></div>`;
        const box = $('consentScroll'),
          check = () => {
            if (box.scrollTop + box.clientHeight >= box.scrollHeight - 4) {
              $('consentAgree').disabled = false;
              $('consentAgree').textContent = '我已阅读，进入编辑器';
            }
          };
        box.onscroll = check;
        // Opening or closing a section changes the length; a short list may already be at its end.
        box.addEventListener('toggle', check, true);
        requestAnimationFrame(check);
        $('consentBack').onclick = step2;
        $('consentAgree').onclick = () => {
          save(true);
          finish(true);
        };
      };
      step1();
      d.showModal();
    });
    return pending;
  }
  /** 关于 → 制谱须知 (full: the items and notices too, to read again). */
  function renderSettings(box, { toast = () => {}, full = false } = {}) {
    if (!box) return;
    const draw = () => {
      const v = read();
      // 6.18.7: the state and 撤回同意 first, the items to read below.
      box.innerHTML = `<div class="consent-state"><p class="modal-copy">${v ? `已于 ${e(new Date(v.at).toLocaleString('zh-CN'))} 同意。上传官方的需求：${v.upload ? '有（已阅读官方上传须知）' : '没有'}。` : '尚未同意：下次进入谱面编辑器时会逐条询问。'}</p>${v ? '<button type="button" id="consentWithdraw" class="danger-text">撤回同意</button>' : ''}</div><p class="field-hint">撤回后，进入编辑器前会重新确认，并可以重新选择是否查看官方上传须知。歌曲和谱面不受影响。</p>${full ? `<ol class="consent-items">${ITEMS.map((t) => `<li>${e(t)}</li>`).join('')}</ol>${noticeHTML()}` : ''}`;
      const b = box.querySelector('#consentWithdraw');
      if (b)
        b.onclick = () => {
          withdraw();
          toast('已撤回制谱须知的同意');
          draw();
          if (root.DCPages?.current === 'editor') root.DCPages.show('library');
        };
    };
    draw();
  }
  root.DCChartConsent = { agreed, ensure, withdraw, renderSettings, KEY, ITEMS, NOTICES, UPLOAD_LINK };
})(window);
