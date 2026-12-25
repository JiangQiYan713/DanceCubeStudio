/* Logs the current account in to an arcade machine: reads the QR code on the machine's screen with the
   camera or from a picture, asks for confirmation, then sends the code to the official service, as the
   official app does. Pictures are decoded on this device and never uploaded. */
'use strict';
(function (root) {
  const $ = (id) => document.getElementById(id),
    MAX_SIDE = 900,
    MAX_LENGTH = 2048;
  let library = null;
  function loadLibrary() {
    library =
      library ||
      new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'vendor/jsQR.js?v=6.17.13';
        script.onload = () => resolve(root.jsQR);
        script.onerror = () => {
          library = null;
          script.remove();
          reject(Error('二维码识别组件加载失败，请检查网络后重试'));
        };
        document.head.append(script);
      });
    return library;
  }
  /* source: video, image or bitmap. Returns the text of the QR code, or ''. */
  async function decode(source, width, height, canvas = document.createElement('canvas')) {
    const jsQR = await loadLibrary(),
      scale = Math.min(1, MAX_SIDE / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const c = canvas.getContext('2d', { willReadFrequently: true });
    c.drawImage(source, 0, 0, canvas.width, canvas.height);
    const picture = c.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(picture.data, picture.width, picture.height)?.data || '';
  }
  const loginPlan = (text) => {
    const code = String(text || '').trim();
    if (!code || code.length > MAX_LENGTH) throw Error('没有识别到有效的机台二维码');
    return { path: '/api/Machine/AppLogin', params: { qrCode: code } };
  };
  function cameraProblem(error) {
    if (!root.isSecureContext || !navigator.mediaDevices?.getUserMedia)
      return '当前页面不能使用相机。请拍下机台二维码，再点“从图片识别”。';
    if (error.name === 'NotFoundError') return '没有找到相机，请改用“从图片识别”。';
    if (error.name === 'NotAllowedError')
      return root.DC_ANDROID
        ? '没有相机权限。请在系统设置中允许；6.3 之前的安卓客户端不带相机权限，需要更新 APK，或先拍照再点“从图片识别”。'
        : '没有相机权限。请在浏览器中允许使用相机，或点“从图片识别”。';
    return '相机无法打开：' + error.message;
  }

  /* h: { esc, body(), request(path, options), user() } */
  function create(h) {
    let stream = null,
      run = 0;
    function stop() {
      run++;
      stream?.getTracks().forEach((track) => track.stop());
      stream = null;
    }
    const say = (text) => {
      if ($('scanStatus')) $('scanStatus').textContent = text;
    };
    function show() {
      stop();
      h.body().innerHTML = `<div class="account-scan"><p class="account-scan-user">将以 <b>${h.esc(h.user().name)}</b> 登录机台</p><div class="scan-view" id="scanView"><video id="scanVideo" playsinline muted></video><i></i></div><p id="scanStatus" role="status">正在打开相机…</p><div class="button-row"><button id="scanRetry" hidden>重新扫描</button><button id="scanPicture">从图片识别</button></div><input id="scanFile" type="file" accept="image/*" hidden><p class="field-hint">对准机台屏幕上的登录二维码。识别在本机完成，确认后才会把二维码内容发给官方服务。</p></div>`;
      $('scanRetry').onclick = show;
      $('scanPicture').onclick = () => $('scanFile').click();
      $('scanFile').onchange = fromPicture;
      camera(run);
    }
    async function camera(id) {
      try {
        const opened = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (id !== run || !$('scanVideo')) {
          opened.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = opened;
        const video = $('scanVideo'),
          canvas = document.createElement('canvas');
        video.srcObject = opened;
        await video.play();
        say('把二维码放进框内');
        while (id === run && $('scanVideo')) {
          const text = video.videoWidth
            ? await decode(video, video.videoWidth, video.videoHeight, canvas)
            : '';
          if (id !== run) return;
          if (text) {
            confirm(text);
            return;
          }
          await new Promise((resolve) => setTimeout(resolve, 120));
        }
      } catch (error) {
        if (id !== run || !$('scanView')) return;
        stop();
        $('scanView').hidden = true;
        $('scanRetry').hidden = false;
        say(cameraProblem(error));
      }
    }
    async function fromPicture(event) {
      const file = event.target.files[0];
      if (!file) return;
      stop();
      const id = run;
      say('正在识别图片…');
      try {
        const bitmap = await createImageBitmap(file),
          text = await decode(bitmap, bitmap.width, bitmap.height);
        bitmap.close();
        if (id !== run) return;
        if (!text) throw Error('图片里没有识别到二维码，请靠近一些、避免反光后重拍');
        confirm(text);
      } catch (error) {
        if (id !== run || !$('scanView')) return;
        $('scanView').hidden = true;
        $('scanRetry').hidden = false;
        say(error.message);
      }
    }
    function confirm(text) {
      stop();
      const e = h.esc;
      let plan;
      try {
        plan = loginPlan(text);
      } catch (error) {
        say(error.message);
        return;
      }
      h.body().innerHTML = `<div class="account-scan"><div class="scan-confirm"><small>已识别机台二维码</small><h4>以 ${e(h.user().name)} 登录这台机器？</h4><p>ID ${e(h.user().id || '—')}</p><code>${e(text.length > 90 ? text.slice(0, 90) + '…' : text)}</code></div><p id="scanStatus" role="status"></p><div class="button-row"><button id="scanAgain">重新扫描</button><button id="scanConfirm" class="primary">确认登录机台</button></div></div>`;
      $('scanAgain').onclick = show;
      $('scanConfirm').onclick = async () => {
        $('scanConfirm').disabled = true;
        say('正在登录机台…');
        try {
          await h.request(plan.path, { params: plan.params });
          if (!$('scanConfirm')) return;
          $('scanConfirm').hidden = true;
          say('登录成功，请看机台屏幕');
        } catch (error) {
          if (!$('scanConfirm')) return;
          $('scanConfirm').disabled = false;
          say('登录未成功：' + error.message + '。二维码可能已过期，请刷新机台二维码后重新扫描。');
        }
      };
    }
    return { show, stop };
  }
  root.DCAccountScan = { create, decode, loginPlan, loadLibrary };
})(typeof window === 'undefined' ? globalThis : window);
