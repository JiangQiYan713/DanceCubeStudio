/* 6.12.0 设置 → 保存与同步: how often the library is saved, a notice after each automatic save, and (Android
   only) the copy of the library in a folder of the user's choice, set up in three steps: switch it on,
   grant and check the access, choose where. On Android the system folder dialog is the grant: the app
   gets that one folder and no wider storage permission. */
'use strict';
(function (root) {
  const two = (n) => String(n).padStart(2, '0'),
    when = (t) => {
      const d = new Date(t);
      return two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds());
    };
  function render(box, { esc: e, toast = () => {} }) {
    if (!box) return;
    const A = root.DCAutosave,
      S = root.DCLibrarySync;
    const draw = () => {
      const seconds = A ? A.seconds() : 60,
        s = S ? S.status() : { available: false },
        last = S?.last || {};
      box.innerHTML = `<fieldset class="settings-group"><legend>自动保存</legend><div class="settings-grid"><label class="field">保存间隔<select id="autosaveSeconds">${(
        A?.CHOICES || [0, 10, 30, 60, 120, 300]
      )
        .map(
          (v) =>
            `<option value="${v}" ${v === seconds ? 'selected' : ''}>${v === 0 ? '每次修改后立即保存' : v < 60 ? v + ' 秒' : v / 60 + ' 分钟'}${v === 60 ? '（默认）' : ''}</option>`,
        )
        .join(
          '',
        )}</select></label><label class="field check-field">保存完成后提示<input id="autosaveNotice" type="checkbox" ${A?.notice() ? 'checked' : ''}></label></div><p class="field-hint">离开制谱页、切换歌曲、应用切到后台或关闭页面时会立即保存，不用等到间隔结束。正在使用的歌曲另有一份副本，保存中途退出也能恢复。</p></fieldset>
<fieldset class="settings-group sync-steps"><legend>曲库同步到外部存储</legend>${
        !s.available
          ? '<p class="field-hint">仅安卓客户端可用：浏览器不能长期写入你选定的文件夹。网页版请用“导出”保存歌曲包。</p>'
          : `<ol class="sync-list"><li class="${s.enabled ? 'done' : ''}"><b>1 开启同步</b><label class="check-line"><input id="syncEnabled" type="checkbox" ${s.enabled ? 'checked' : ''}> 把曲库按“分组 / 歌曲”文件夹复制到手机存储</label></li><li class="${s.granted ? 'done' : ''} ${s.enabled ? '' : 'off'}"><b>2 存储权限</b><span>${s.granted ? '已授权，' + (s.writable === false ? '<em class="bad">但无法写入</em>' : '可以写入') : s.chosen ? '<em class="bad">授权已失效，请重新授权</em>' : '尚未授权'}</span><div class="button-row"><button type="button" id="syncGrant" ${s.enabled ? '' : 'disabled'}>${s.granted ? '重新授权' : '申请权限'}</button><button type="button" id="syncCheck" ${s.granted ? '' : 'disabled'}>检查权限</button></div><small>安卓会打开系统的文件夹选择界面，只授予选中的那一个文件夹，不需要“所有文件访问权限”。</small></li><li class="${s.granted && s.name ? 'done' : ''} ${s.enabled ? '' : 'off'}"><b>3 目录位置</b><span>${s.name ? e(s.name) : '未选择'}</span><div class="button-row"><button type="button" id="syncChoose" ${s.enabled ? '' : 'disabled'}>${s.name ? '更改目录' : '选择目录'}</button><button type="button" id="syncNow" ${s.enabled && s.granted ? '' : 'disabled'}>立即同步全部</button></div><small>建议新建一个空文件夹，例如 Documents/DanceCube。只会写入和删除本应用复制过去的文件。</small></li></ol><p class="field-hint" id="syncState">${S.running ? '正在同步…' : last.at ? '上次同步 ' + when(last.at) + ' · ' + last.songs + ' 首歌曲 · ' + last.files + ' 个文件' + (last.error ? ' · <em class="bad">' + e(last.error) + '</em>' : '') : s.enabled && s.granted ? '保存后几秒内自动同步有变化的歌曲。' : ''}</p>`
      }</fieldset>${coverBox()}<fieldset class="settings-group"><legend>可选组件</legend><div id="optionalParts"><p class="field-hint">正在读取…</p></div><label class="check-line"><input id="optionalKeep" type="checkbox" ${root.DCOptional?.keep() ? 'checked' : ''}> 网站更新后保留已下载的组件</label><p class="field-hint">不随网站更新下载的代码，第一次使用时才下载并保存在本机。默认在网站更新后删除，用到时再下载。</p></fieldset>`;
      bind(s);
      bindCovers();
      bindOptional();
    };
    // 6.14.0: covers of official songs found by song number (account page, 官方公开数据).
    const bindOptional = () => {
      const O = root.DCOptional;
      if (!O || !$('optionalParts')) return;
      $('optionalKeep').onchange = (event) => O.setKeep(event.target.checked);
      O.list().then((parts) => {
        if (!$('optionalParts')) return;
        $('optionalParts').innerHTML = parts
          .map(
            (p) =>
              `<div class="optional-row"><span><b>${e(p.name)}</b><small>${p.stored ? '已保存 · ' + Math.max(1, Math.round(p.size / 1024)) + ' KB · ' + e(p.version) : '未下载'}</small></span>${p.stored ? `<button type="button" data-optional-remove="${e(p.id)}">删除</button>` : ''}</div>`,
          )
          .join('');
        box.querySelectorAll('[data-optional-remove]').forEach(
          (b) =>
            (b.onclick = async () => {
              await O.remove(b.dataset.optionalRemove);
              toast('已删除，下次使用时重新下载');
              bindOptional();
            }),
        );
      });
    };
    const coverBox = () => {
      const O = root.DCOfficialCovers;
      if (!O) return '';
      const h = O.hours();
      return `<fieldset class="settings-group"><legend>官方曲绘缓存</legend><div class="settings-grid"><label class="field">保留时长<select id="officialCoverHours">${O.CHOICES.map((v) => `<option value="${v}" ${v === h ? 'selected' : ''}>${O.label(v)}${v === 24 ? '（默认）' : ''}</option>`).join('')}</select></label><button type="button" id="officialCoverClear">清除已缓存的曲绘</button></div><p class="field-hint" id="officialCoverStats">按歌曲编号向官方查到的曲绘，保留期间直接从本机读取，不再请求和下载。选“不保留”则每次都向官方读取。</p></fieldset>`;
    };
    const bindCovers = () => {
      const O = root.DCOfficialCovers;
      if (!O || !$('officialCoverHours')) return;
      const stats = () =>
        O.stats().then((x) => {
          if ($('officialCoverStats'))
            $('officialCoverStats').textContent =
              '本机已保存 ' +
              x.count +
              ' 张官方曲绘，约 ' +
              (x.bytes / 1048576).toFixed(1) +
              ' MB。保留期间直接从本机读取，不再请求和下载；选“不保留”则每次都向官方读取。';
        });
      stats();
      $('officialCoverHours').onchange = (event) => {
        O.setHours(+event.target.value);
        toast('官方曲绘缓存：' + O.label(+event.target.value));
        setTimeout(stats, 300);
      };
      $('officialCoverClear').onclick = async () => {
        await O.clear();
        toast('已清除缓存的官方曲绘');
        stats();
      };
    };
    const $ = (id) => box.querySelector('#' + id);
    const bind = (s) => {
      $('autosaveSeconds').onchange = (event) => {
        A.set(+event.target.value);
        toast(
          +event.target.value
            ? '自动保存间隔已改为 ' + event.target.selectedOptions[0].textContent
            : '每次修改后立即保存',
        );
      };
      $('autosaveNotice').onchange = (event) => A.set(A.seconds(), event.target.checked);
      if (!s.available) return;
      const bridge = root.DCSync;
      $('syncEnabled').onchange = (event) => {
        bridge.setEnabled(event.target.checked);
        draw();
        if (event.target.checked && s.granted) S.schedule(1000);
      };
      const choose = () => bridge.choose();
      $('syncGrant').onclick = choose;
      $('syncChoose').onclick = choose;
      $('syncCheck').onclick = () => {
        const ok = bridge.check();
        toast(ok ? '权限正常：可以写入所选文件夹' : '无法写入所选文件夹，请重新授权');
        draw();
      };
      $('syncNow').onclick = () => {
        $('syncState').textContent = '正在同步…';
        S.run(true, (done, total, title) => {
          if ($('syncState'))
            $('syncState').textContent = '正在同步 ' + done + ' / ' + total + (title ? ' · ' + title : '');
        }).then(() => box.isConnected && draw());
      };
    };
    root.DCSyncResult = (text) => {
      let s = {};
      try {
        s = JSON.parse(text);
      } catch {}
      if (s.granted) {
        // A folder (maybe another one): everything is written there anew.
        S.forget();
        const ok = root.DCSync.check();
        toast(ok ? '已授权：' + (s.name || '所选文件夹') + '，开始同步' : '已选择文件夹，但无法写入');
        if (ok) S.run(true).then(() => box.isConnected && draw());
      } else toast('没有授予文件夹权限');
      if (box.isConnected) draw();
    };
    S?.onChange(() => box.isConnected && draw());
    draw();
  }
  root.DCSaveCenter = { render };
})(typeof window === 'undefined' ? globalThis : window);
