/*
 * 头像: look at the current picture, choose and crop a new one, preview it as the game shows it, and save.
 * By Claude (Anthropic), 6.6.0.
 *
 * Saving follows the official app: it asks for short-lived upload rights (GetOSSCredentials, type 5),
 * signs a POST policy here, puts the picture in four sizes (0 = the crop itself, 96, 256, 132) on the
 * official file storage, then saves the 132 one as the profile picture (ChangeInfo). If saving fails after
 * an upload, the uploaded files are deleted again (DeleteAliyunFileList), as the official app does.
 */
'use strict';
(function (root) {
  const SIZES = [0, 96, 256, 132],
    CROP = 512,
    $ = (id) => document.getElementById(id);

  /** The same picture in another stored size: …/headimg/502/132/x.jpg → …/256/x.jpg */
  function sized(url, size) {
    return String(url || '').replace(/\/(0|96|132|256)\/([^/]+)$/, `/${size}/$2`);
  }
  const toBase64 = (bytes) => {
    let text = '';
    for (const b of new Uint8Array(bytes)) text += String.fromCharCode(b);
    return btoa(text);
  };
  /** The POST policy of the official app: valid until the rights expire, at most 3.2 MB. */
  function policy(expiration) {
    return btoa(JSON.stringify({ expiration, conditions: [['content-length-range', 0, 3200000]] }));
  }
  async function signature(policyText, secret) {
    const subtle = root.crypto?.subtle;
    if (!subtle) throw Error('此浏览器不支持签名（需要 HTTPS 或本机地址）');
    const key = await subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-1' },
      false,
      ['sign'],
    );
    return toBase64(await subtle.sign('HMAC', key, new TextEncoder().encode(policyText)));
  }
  /** Where each size goes, and the address saved as the profile picture. */
  function plan(rights, userId, now = Date.now()) {
    const bucket = String(rights?.BucketName || ''),
      prefix = String(rights?.Prefix || ''),
      c = rights?.Credentials || {};
    if (!/^[a-z0-9-]+$/.test(bucket) || !/^[\w/-]*\/$/.test(prefix) || !c.AccessKeyId || !c.AccessKeySecret)
      throw Error('官方未返回可用的上传凭据');
    const name = userId + '_' + now + '.jpg',
      host = 'https://' + bucket + '.oss-cn-shanghai.aliyuncs.com';
    return {
      host,
      name,
      files: SIZES.map((size) => ({
        size,
        key: prefix + size + '/' + name,
        url: host + '/' + prefix + size + '/' + name,
      })),
      saved: host + '/' + prefix + '132/' + name,
    };
  }

  /* ---- The cropper ---- */

  function loadImage(file) {
    const url = URL.createObjectURL(file);
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(Error('图片无法解码'));
      image.src = url;
    }).finally(() => setTimeout(() => URL.revokeObjectURL(url), 1000));
  }
  /** view: { image, zoom (1 = the short side fills), x, y (centre, in picture pixels) } */
  function drawView(canvas, view, size = canvas.width) {
    const c = canvas.getContext('2d'),
      { image } = view,
      w = image.naturalWidth,
      h = image.naturalHeight,
      side = Math.min(w, h) / view.zoom;
    c.fillStyle = '#fff';
    c.fillRect(0, 0, size, size);
    c.imageSmoothingQuality = 'high';
    c.drawImage(image, view.x - side / 2, view.y - side / 2, side, side, 0, 0, size, size);
  }
  function clamp(view) {
    const w = view.image.naturalWidth,
      h = view.image.naturalHeight,
      half = Math.min(w, h) / view.zoom / 2;
    view.x = Math.max(half, Math.min(w - half, view.x));
    view.y = Math.max(half, Math.min(h - half, view.y));
  }
  function jpeg(view, size) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    drawView(canvas, view, size);
    return new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(Error('图片编码失败'))), 'image/jpeg', 0.92),
    );
  }

  /* ---- Upload ---- */

  async function upload(h, view, userId, info, progress = () => {}) {
    const rights = await h.request('/api/Common/GetOSSCredentials', { params: { type: 5 } }),
      target = plan(rights, userId),
      text = policy(rights.Credentials.Expiration),
      signed = await signature(text, rights.Credentials.AccessKeySecret),
      done = [];
    try {
      for (const [i, file] of target.files.entries()) {
        progress(`正在上传 ${i + 1} / ${target.files.length}（${file.size ? file.size + ' px' : '原图'}）`);
        const form = new FormData();
        form.append('key', file.key);
        form.append('policy', text);
        form.append('OSSAccessKeyId', rights.Credentials.AccessKeyId);
        form.append('success_action_status', '200');
        form.append('signature', signed);
        form.append('x-oss-security-token', rights.Credentials.SecurityToken || '');
        form.append('file', await jpeg(view, file.size || CROP), target.name);
        const response = await fetch(target.host, {
          method: 'POST',
          body: form,
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          signal: AbortSignal.timeout?.(30000),
        });
        if (!response.ok) throw Error('上传失败 · HTTP ' + response.status);
        done.push(file.url);
      }
      progress('正在保存为头像');
      await h.request('/api/User/ChangeInfo', {
        method: 'PUT',
        params: { userId },
        body: {
          UserName: info.UserName || '',
          Sex: Number(info.Sex) || 0,
          HeadimgURL: target.saved,
          CityName: info.CityName || '',
        },
      });
      return target.saved;
    } catch (err) {
      if (done.length)
        h.request('/api/Common/DeleteAliyunFileList', { method: 'POST', body: done }).catch(() => {});
      throw err;
    }
  }

  /* ---- The section in 个人信息 ---- */

  /* h: { request, esc, status, isCurrent, refresh, cache } */
  function section(face, e) {
    return `<section class="account-group avatar-editor"><h4>头像</h4><div id="avatarBox" class="avatar-box"><div class="avatar-current">${face ? `<img src="${e(face)}" alt="当前头像" referrerpolicy="no-referrer">` : '<span>♙</span>'}</div><div class="avatar-actions"><label class="button-link primary">选择新头像<input id="avatarFile" type="file" accept="image/*" hidden></label>${face ? '<button type="button" id="avatarView">查看大图</button>' : ''}<p class="field-hint">选择图片后可拖动、缩放裁切，预览机台与列表中的样子，确认后才上传。</p></div></div></section>`;
  }
  function viewer(url, e) {
    const layer = document.createElement('div');
    layer.className = 'account-picker account-confirm picture-viewer';
    layer.innerHTML = `<div class="account-picker-panel" role="dialog" aria-modal="true" aria-label="头像大图"><img src="${e(url)}" alt="头像大图" referrerpolicy="no-referrer"><div class="modal-actions"><a class="button-link" href="${e(url)}" target="_blank" rel="noopener noreferrer">原图 ↗</a><button type="button" data-close>关闭</button></div></div>`;
    document.body.append(layer);
    layer.onclick = (event) => {
      if (event.target === layer || event.target.closest('[data-close]')) layer.remove();
    };
    // The large copy may be missing for pictures set long ago: fall back to the one shown in the list.
    layer.querySelector('img').onerror = function () {
      if (this.dataset.tried) return;
      this.dataset.tried = '1';
      this.src = sized(url, 132);
    };
  }
  function bind(h, info, userId) {
    const e = h.esc,
      face = root.DCAccountCore.mediaURL(info.HeadimgURL || info.HeadImgUrl);
    if ($('avatarView')) $('avatarView').onclick = () => viewer(sized(face, 0), e);
    $('avatarFile').onchange = async () => {
      const file = $('avatarFile').files[0];
      $('avatarFile').value = '';
      if (!file) return;
      if (!/^image\//.test(file.type)) return h.status('请选择图片文件');
      if (file.size > 30 * 1024 * 1024) return h.status('图片不能超过 30 MB');
      let image;
      try {
        image = await loadImage(file);
      } catch (err) {
        return h.status(err.message);
      }
      const view = { image, zoom: 1, x: image.naturalWidth / 2, y: image.naturalHeight / 2 };
      $('avatarBox').innerHTML =
        `<div class="avatar-crop"><canvas id="avatarCanvas" width="320" height="320" aria-label="拖动调整位置"></canvas><label class="range-setting">缩放<input id="avatarZoom" type="range" min="1" max="5" step="0.01" value="1"></label></div><div class="avatar-previews"><figure><canvas id="avatarRound" width="132" height="132"></canvas><figcaption>圆形 · 列表与机台</figcaption></figure><figure><canvas id="avatarSmall" width="96" height="96"></canvas><figcaption>96 px</figcaption></figure><figure><canvas id="avatarSquare" width="256" height="256"></canvas><figcaption>方形 · 256 px</figcaption></figure></div><p id="avatarState" class="field-hint">拖动图片调整位置。上传后官方可能需要片刻才更新各处显示。</p><div class="modal-actions"><button type="button" id="avatarCancel">取消</button><button type="button" id="avatarSave" class="primary">上传并设为头像</button></div>`;
      const canvas = $('avatarCanvas'),
        redraw = () => {
          clamp(view);
          drawView(canvas, view);
          for (const id of ['avatarRound', 'avatarSmall', 'avatarSquare']) drawView($(id), view);
        };
      let drag = null;
      canvas.onpointerdown = (event) => {
        drag = { x: event.clientX, y: event.clientY, vx: view.x, vy: view.y };
        canvas.setPointerCapture?.(event.pointerId);
      };
      canvas.onpointermove = (event) => {
        if (!drag) return;
        const scale = Math.min(image.naturalWidth, image.naturalHeight) / view.zoom / canvas.clientWidth;
        view.x = drag.vx - (event.clientX - drag.x) * scale;
        view.y = drag.vy - (event.clientY - drag.y) * scale;
        redraw();
      };
      canvas.onpointerup = canvas.onpointercancel = () => (drag = null);
      canvas.onwheel = (event) => {
        event.preventDefault();
        view.zoom = Math.max(1, Math.min(5, view.zoom * (event.deltaY < 0 ? 1.08 : 1 / 1.08)));
        $('avatarZoom').value = view.zoom;
        redraw();
      };
      $('avatarZoom').oninput = () => {
        view.zoom = Number($('avatarZoom').value);
        redraw();
      };
      $('avatarCancel').onclick = () => h.refresh();
      $('avatarSave').onclick = async () => {
        const button = $('avatarSave');
        button.disabled = true;
        $('avatarCancel').disabled = true;
        try {
          await upload(h, view, userId, info, (text) => ($('avatarState').textContent = text));
          if (!h.isCurrent()) return;
          delete h.cache.profile;
          h.status('头像已更新');
          h.refresh();
        } catch (err) {
          if (!$('avatarState')) return;
          $('avatarState').textContent = '没有更换：' + err.message;
          button.disabled = false;
          $('avatarCancel').disabled = false;
        }
      };
      redraw();
    };
  }
  root.DCAccountAvatar = { section, bind, sized, policy, signature, plan, upload, SIZES };
})(typeof window === 'undefined' ? globalThis : window);
