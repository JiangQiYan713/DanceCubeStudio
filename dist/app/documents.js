/* Settings entry and the Markdown documents. */
'use strict';
function settingsModal() {
  DCWebSettings.open();
}
/* 6.15.0: the editor's own settings (编辑区设置), from its side rail and bottom bar. */
function editorSettingsModal() {
  DCWebSettings.open({ scope: 'editor' });
}
$$('[data-editor-settings]').forEach((b) => (b.onclick = editorSettingsModal));
const DOC_TITLES = {
  'README.md': '用户指南',
  'DEVELOPMENT.md': '开发文档',
  'plan.md': '计划',
  'LEGAL.md': '法律声明与数据说明',
  'THANKS.md': '致谢',
  'HANDS.md': '手序分析改动说明',
};
function renderMarkdown(text) {
  return DCDocs.render(text);
}
async function docsModal(file, title) {
  openModal(
    header(title) +
      `<div class="modal-content markdown-body" id="docsBody" data-file="${esc(file)}">正在读取 ${esc(file)}…</div>`,
  );
  try {
    const response = await fetch(file, { cache: 'no-cache' });
    if (!response.ok) throw Error('文档读取失败，请重试');
    const text = await response.text();
    if ($('docsBody')?.dataset.file !== file) return;
    $('docsBody').innerHTML =
      renderMarkdown(text) +
      `<p><a href="${esc(file)}" target="_blank" rel="noopener" data-raw>打开原始 Markdown 文件 ↗</a></p>`;
    // 6.17.0: links between the documents open here, not as raw Markdown in a new tab.
    for (const a of $('docsBody').querySelectorAll('a[href]')) {
      const name = a.getAttribute('href').split('#')[0];
      if (a.hasAttribute('data-raw') || !DOC_TITLES[name]) continue;
      a.removeAttribute('target');
      a.onclick = (e) => {
        e.preventDefault();
        docsModal(name, DOC_TITLES[name]);
      };
    }
    // 6.18.7: the comparison with 大枫树·枫律 V26 at the end of the 手序 notes opens on a tap.
    if (file === 'HANDS.md') {
      const h = [...$('docsBody').querySelectorAll('h2')].find((x) => x.textContent.trim() === '对照');
      if (h) {
        const box = document.createElement('details'),
          sum = document.createElement('summary');
        box.className = 'docs-fold';
        sum.textContent = '与大枫树·枫律 V26 的对照（点击展开）';
        box.append(sum);
        for (let x = h.nextElementSibling; x && x.tagName !== 'H2' && !x.hasAttribute('data-raw');) {
          const next = x.nextElementSibling;
          if (x.querySelector('[data-raw]')) break;
          box.append(x);
          x = next;
        }
        h.replaceWith(box);
      }
    }
    if (file === 'LEGAL.md') {
      const box = document.createElement('div');
      box.className = 'storage-estimate';
      box.textContent = '正在查询当前来源的浏览器存储用量…';
      $('docsBody').prepend(box);
      try {
        const value = await navigator.storage?.estimate();
        if (!box.isConnected) return;
        box.textContent = value
          ? `当前来源已用约 ${((value.usage || 0) / 1048576).toFixed(1)} MB / 浏览器配额约 ${((value.quota || 0) / 1048576).toFixed(0)} MB。配额会变化，不表示已使用的内容都能永久保留。`
          : '当前浏览器不提供来源存储用量统计。';
      } catch {
        box.textContent = '浏览器暂无法查询存储用量；请在浏览器网站设置中查看。';
      }
    }
  } catch (e) {
    if ($('docsBody')?.dataset.file === file) $('docsBody').textContent = e.message;
  }
}
$('settingsBtn').onclick = settingsModal;
$('userGuideBtn').onclick = () => docsModal('README.md', '用户指南');
$('devGuideBtn').onclick = () => docsModal('DEVELOPMENT.md', '开发文档');
$('planBtn').onclick = () => docsModal('plan.md', '计划');
$('legalBtn').onclick = () => docsModal('LEGAL.md', '法律声明与数据说明');
$('thanksBtn').onclick = () => docsModal('THANKS.md', '致谢');
$('onsetListBtn').onclick = onsetListModal;
