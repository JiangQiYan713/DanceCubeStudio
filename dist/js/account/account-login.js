/* Login forms: official WeChat QR code, or phone number with an SMS code. */
'use strict';
(function (root) {
  const A = root.DCAccountCore,
    $ = (id) => document.getElementById(id);
  /* h: { esc, body(), request(path, options), status(text), success(tokenResponse) } */
  function create(h) {
    let qrRun = 0,
      qrTimer,
      qrId = '',
      qrDeadline = 0,
      qrPollingRun = null,
      smsUntil = 0,
      smsTimer;
    function stopQR() {
      qrRun++;
      clearTimeout(qrTimer);
      qrId = '';
      qrDeadline = 0;
    }
    function stop() {
      stopQR();
      clearInterval(smsTimer);
    }
    /* Called when the page becomes visible again, e.g. after confirming in WeChat. */
    function resume() {
      if (!qrId) return;
      clearTimeout(qrTimer);
      pollQR(qrRun);
    }
    function show(expired) {
      stop();
      const e = h.esc;
      h.body().innerHTML = `<div class="account-login"><div class="account-login-heading"><h4>${expired ? '登录已过期，请重新登录' : '连接你的舞立方账号'}</h4><p>扫码或验证码直接提交到官方服务，登录信息在本机最多保存 7 天。</p></div><label class="check-line login-agree login-agree-first"><input id="dcLoginAgree" type="checkbox"><span>我已阅读<a href="LEGAL.md" target="_blank" rel="noopener">法律与数据说明</a>，了解本站为第三方玩家工具，并同意所选流程直接连接官方服务。</span></label><div class="login-methods" role="tablist"><button id="dcQrTab" class="active">微信扫码</button><button id="dcPhoneTab">手机验证码</button></div><div id="dcQrForm"><div class="account-qr" id="dcQrFrame"><span>点击下方按钮生成二维码</span></div><div class="button-row"><button id="dcQrGenerate" class="primary">生成 / 刷新二维码</button><a id="dcWeChatOpen" class="button-link" hidden target="_blank" rel="noopener noreferrer">在微信中打开</a></div><p id="dcQrStatus" class="field-hint">用微信扫一扫并确认，本页会自动完成登录。只有一台手机时，可长按二维码保存图片，再在微信扫一扫里从相册选择。</p></div><form id="dcPhoneForm" hidden><label class="field">手机号<input id="dcPhone" type="tel" inputmode="tel" autocomplete="tel" maxlength="11" placeholder="请输入本人手机号" required pattern="1[3-9][0-9]{9}"></label><div class="captcha-row"><label class="field">图形验证码<input id="dcGraphCode" autocomplete="off" maxlength="12"></label><img id="dcCaptchaImg" alt="官方图形验证码" hidden><button type="button" id="dcCaptcha">读取验证码</button></div><div class="captcha-row"><label class="field">短信验证码<input id="dcSmsCode" inputmode="numeric" autocomplete="one-time-code" maxlength="8" required></label><button id="dcSendSms" type="button">发送短信验证码</button></div><button type="submit" class="primary wide" id="dcPhoneSubmit">登录账号</button></form></div>`;
      const allowed = () => {
        if (!$('dcLoginAgree').checked) throw Error('请先阅读并勾选法律与数据说明');
      };
      $('dcQrTab').onclick = () => {
        clearInterval(smsTimer);
        $('dcPhoneForm').hidden = true;
        $('dcQrForm').hidden = false;
        $('dcQrTab').classList.add('active');
        $('dcPhoneTab').classList.remove('active');
      };
      $('dcPhoneTab').onclick = () => {
        stopQR();
        $('dcQrForm').hidden = true;
        $('dcPhoneForm').hidden = false;
        $('dcPhoneTab').classList.add('active');
        $('dcQrTab').classList.remove('active');
      };
      $('dcQrGenerate').onclick = async () => {
        try {
          allowed();
          stopQR();
          const run = qrRun,
            btn = $('dcQrGenerate');
          btn.disabled = true;
          h.status('正在请求官方二维码…');
          try {
            const data = await h.request('/api/Common/GetQrCode', { auth: false });
            if (run !== qrRun || !$('dcQrForm')) return;
            const url = A.mediaURL(data?.QrcodeUrl, { qr: true });
            if (!url || !data.ID) throw Error('官方没有返回可识别的二维码');
            qrId = String(data.ID);
            qrDeadline = Math.min(Date.now() + 180000, A.dateValue(data.ExpireTime) || Infinity);
            $('dcQrFrame').innerHTML =
              `<img id="dcQrImage" src="${e(url)}" referrerpolicy="no-referrer" alt="舞立方官方登录二维码">`;
            h.status('请使用微信扫描并确认登录');
            $('dcQrStatus').textContent = '二维码最多等待 3 分钟。微信确认后回到此页，登录状态将自动更新。';
            pollQR(run);
            decodeWeChatLink(url, run);
          } finally {
            if ($('dcQrGenerate')) $('dcQrGenerate').disabled = false;
          }
        } catch (err) {
          h.status(err.message);
        }
      };
      $('dcCaptcha').onclick = async () => {
        try {
          allowed();
          const phone = phoneValue();
          $('dcCaptcha').disabled = true;
          const data = await h.request('/api/Common/GetGraphCode', { auth: false, params: { phone } });
          if (!$('dcPhoneForm')) return;
          const value = String(data || '').replace(/^data:image\/[a-z]+;base64,/, '');
          if (!/^[A-Za-z0-9+/=\r\n]+$/.test(value) || value.length > 200000)
            throw Error('验证码图片格式无效');
          $('dcCaptchaImg').src = 'data:image/gif;base64,' + value;
          $('dcCaptchaImg').hidden = false;
          h.status('请填写图片中的验证码');
        } catch (err) {
          h.status(err.message);
        } finally {
          if ($('dcCaptcha')) $('dcCaptcha').disabled = false;
        }
      };
      $('dcSendSms').onclick = async () => {
        try {
          allowed();
          const phone = phoneValue(),
            graphCode = $('dcGraphCode').value.trim();
          if (!graphCode) throw Error('请先读取并填写图形验证码');
          if (Date.now() < smsUntil) throw Error('请等待短信倒计时结束');
          $('dcSendSms').disabled = true;
          await h.request('/api/Common/GetSMSCode', { auth: false, params: { phone, graphCode } });
          smsUntil = Date.now() + 60000;
          startSmsCountdown();
          h.status('短信请求已提交，请在手机查看验证码');
        } catch (err) {
          h.status(err.message);
          if ($('dcSendSms')) $('dcSendSms').disabled = false;
        }
      };
      $('dcPhoneForm').onsubmit = async (event) => {
        event.preventDefault();
        try {
          allowed();
          const phone = phoneValue(),
            code = $('dcSmsCode').value.trim();
          if (!/^\d{4,8}$/.test(code)) throw Error('请输入 4—8 位短信验证码');
          $('dcPhoneSubmit').disabled = true;
          h.status('正在登录…');
          const data = await h.request('/token', {
            method: 'POST',
            auth: false,
            body: new URLSearchParams({
              client_type: 'phone',
              grant_type: 'client_credentials',
              client_id: phone,
              client_secret: code,
            }),
          });
          await h.success(data);
        } catch (err) {
          h.status(err.message);
        } finally {
          if ($('dcPhoneSubmit')) $('dcPhoneSubmit').disabled = false;
        }
      };
      startSmsCountdown();
    }
    function phoneValue() {
      const value = $('dcPhone').value.trim();
      if (!/^1[3-9]\d{9}$/.test(value)) throw Error('请输入正确的本人手机号');
      return value;
    }
    function startSmsCountdown() {
      clearInterval(smsTimer);
      function tick() {
        if (!$('dcSendSms')) {
          clearInterval(smsTimer);
          return;
        }
        const remaining = Math.max(0, Math.ceil((smsUntil - Date.now()) / 1000));
        $('dcSendSms').disabled = remaining > 0;
        $('dcSendSms').textContent = remaining ? remaining + ' 秒后可重试' : '发送短信验证码';
        if (!remaining) clearInterval(smsTimer);
      }
      tick();
      if (Date.now() < smsUntil) smsTimer = setInterval(tick, 1000);
    }
    async function decodeWeChatLink(url, run) {
      if (!('BarcodeDetector' in root)) return;
      try {
        const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' }),
          blob = await response.blob(),
          bitmap = await createImageBitmap(blob),
          detector = new BarcodeDetector({ formats: ['qr_code'] }),
          codes = await detector.detect(bitmap);
        bitmap.close();
        const candidate = new URL(codes[0]?.rawValue);
        if (
          !['weixin.qq.com', 'open.weixin.qq.com'].includes(candidate.hostname) ||
          !['http:', 'https:'].includes(candidate.protocol)
        )
          return;
        if (run !== qrRun || !$('dcWeChatOpen')) return;
        $('dcWeChatOpen').href = candidate.href;
        $('dcWeChatOpen').hidden = false;
      } catch {}
    }
    async function pollQR(run) {
      if (qrPollingRun === run || run !== qrRun || !qrId || !$('dcQrForm') || $('dcQrForm').hidden) return;
      if (Date.now() >= qrDeadline) {
        stopQR();
        h.status('二维码已到期，请刷新后扫码');
        return;
      }
      qrPollingRun = run;
      try {
        const data = await h.request('/token', {
          method: 'POST',
          auth: false,
          pending: true,
          body: new URLSearchParams({
            client_type: 'qrcode',
            grant_type: 'client_credentials',
            client_id: qrId,
          }),
        });
        if (run !== qrRun) return;
        if (data?.access_token) {
          await h.success(data);
          return;
        }
      } catch (err) {
        if (run === qrRun) h.status(err.message + '；仍可刷新二维码重试');
      } finally {
        if (qrPollingRun === run) qrPollingRun = null;
      }
      if (run === qrRun) qrTimer = setTimeout(() => pollQR(run), 2500);
    }
    return { show, stop, resume };
  }
  root.DCAccountLogin = { create };
})(typeof window === 'undefined' ? globalThis : window);
