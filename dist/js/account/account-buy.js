/* Buying a chart in the shop with the signed-in account, the way the official app does it:
   GetGoodsInfoByMusicId gives the price list (day / month / year …), GetAccountInfo the purses, and
   BuyGoods takes goodsId, payType, amount, priceItemId and itemType. Nothing is bought without a confirmation. */
'use strict';
(function (root) {
  const UNITS = { 0: '永久', 2: '天', 3: '周', 4: '月', 5: '季', 6: '年' };
  const YEAR = 6;

  function duration(row) {
    const unit = Number(row.ExpireUnitType);
    return unit === 0 ? '永久' : `${Number(row.ExpireDuration) || 1} ${UNITS[unit] || '期'}`;
  }
  function price(row) {
    const gold = Number(row.ValueGold) || 0,
      star = Number(row.ValueStarCoin) || 0;
    return (
      [gold > 0 ? gold + ' 金币' : '', star > 0 ? star + ' 星券' : ''].filter(Boolean).join(' / ') || '免费'
    );
  }
  /* Price rows the shop offers; the default is one year (as the user asked), otherwise the first one. */
  function options(goods) {
    const rows = (Array.isArray(goods?.ListPrice) ? goods.ListPrice : [])
      .filter((row) => row && row.IsEnabled !== false)
      .map((row) => ({
        id: row.GoodsPriceID,
        unit: Number(row.ExpireUnitType),
        length: Number(row.ExpireDuration) || 1,
        gold: Number(row.ValueGold) || 0,
        star: Number(row.ValueStarCoin) || 0,
        label: duration(row),
        price: price(row),
      }));
    const year = rows.findIndex((row) => row.unit === YEAR && row.length === 1);
    return { rows, selected: year >= 0 ? year : 0 };
  }
  /* Purses in the official order: personal gold, team gold (team members), personal star coins. */
  function purses(account, option) {
    if (!account || !option) return [];
    const out = [];
    if (option.gold > 0 || !option.star)
      out.push({ value: 0, name: '个人账户 · 金币', have: Number(account.Gold) || 0, cost: option.gold });
    if (Number(account.MemberType) === 1 && option.gold > 0)
      out.push({ value: 1, name: '战队账户 · 金币', have: Number(account.TeamGold) || 0, cost: option.gold });
    if (option.star > 0)
      out.push({ value: 2, name: '个人账户 · 星券', have: Number(account.StarCoin) || 0, cost: option.star });
    return out;
  }
  /* The official request: payType 5 for the team purse, otherwise 3; itemType 21 for star coins, otherwise 2. */
  function plan(goods, option, purse) {
    if (!goods?.GoodsID) throw Error('官方没有返回商品编号，暂不能购买');
    if (!option) throw Error('请选择购买时长');
    if (!purse) throw Error('请选择付款账户');
    if (purse.cost > purse.have)
      throw Error(`${purse.name}余额不足（需要 ${purse.cost}，现有 ${purse.have}）`);
    return {
      goodsId: goods.GoodsID,
      payType: purse.value === 1 ? 5 : 3,
      amount: 1,
      priceItemId: option.id,
      itemType: purse.value === 2 ? 21 : 2,
    };
  }

  function confirm({ title, text, yes = '确认', esc }) {
    return new Promise((resolve) => {
      document.getElementById('buyConfirm')?.remove();
      const layer = document.createElement('div');
      layer.id = 'buyConfirm';
      layer.className = 'account-picker account-confirm';
      layer.innerHTML = `<div class="account-picker-panel" role="alertdialog" aria-modal="true" aria-labelledby="buyConfirmTitle"><h3 id="buyConfirmTitle">${esc(title)}</h3><p class="field-hint">${esc(text)}</p><div class="modal-actions"><button id="buyConfirmNo" type="button">取消</button><button id="buyConfirmYes" type="button" class="primary">${esc(yes)}</button></div></div>`;
      document.body.append(layer);
      const done = (value) => {
        layer.remove();
        resolve(value);
      };
      layer.onclick = (event) => {
        if (event.target === layer) done(false);
      };
      layer.querySelector('#buyConfirmNo').onclick = () => done(false);
      layer.querySelector('#buyConfirmYes').onclick = () => done(true);
      layer.querySelector('#buyConfirmNo').focus();
    });
  }

  /* h = {box, musicId, name, userId, request, esc, status, isCurrent} */
  async function render(h) {
    const { box, musicId, request, esc: e } = h,
      say = (text) => {
        const line = box.querySelector('.buy-status');
        if (line) line.textContent = text;
      };
    box.innerHTML = '<h4>用 DanceCube Studio 购买</h4><p class="field-hint">正在读取官方价格…</p>';
    let goods, account;
    try {
      [goods, account] = await Promise.all([
        request('/api/Goods/GetGoodsInfoByMusicId', { params: { musicId } }),
        request('/api/User/GetAccountInfo', { params: { userId: h.userId } }),
      ]);
    } catch (err) {
      if (h.isCurrent())
        box.innerHTML = `<h4>用 DanceCube Studio 购买</h4><p class="field-hint">价格暂未载入：${e(err.message)}</p>`;
      return;
    }
    if (!h.isCurrent()) return;
    const { rows, selected } = options(goods);
    if (!goods?.GoodsID || !rows.length) {
      box.innerHTML =
        '<h4>用 DanceCube Studio 购买</h4><p class="field-hint">官方没有为这首歌提供可购买的时长。</p>';
      return;
    }
    let pick = selected;
    const draw = () => {
      const option = rows[pick],
        list = purses(account, option);
      box.innerHTML = `<h4>用 DanceCube Studio 购买 <small>${e(goods.GoodsName || h.name || '')}</small></h4><div class="buy-durations" role="radiogroup" aria-label="购买时长">${rows
        .map(
          (row, i) =>
            `<label class="buy-duration${i === pick ? ' on' : ''}"><input type="radio" name="buyDuration" value="${i}" ${i === pick ? 'checked' : ''}><b>${e(row.label)}</b><span>${e(row.price)}</span></label>`,
        )
        .join('')}</div><div class="buy-row"><label class="field">付款账户<select id="buyPurse">${list
        .map(
          (p, i) =>
            `<option value="${i}" ${p.cost > p.have ? 'data-short="1"' : ''}>${e(p.name)}（现有 ${p.have}）</option>`,
        )
        .join(
          '',
        )}</select></label><button id="buyGo" type="button" class="primary">购买 · ${e(option.price)}</button></div><p class="field-hint buy-status">购买前会再确认一次；扣款和有效期以官方结果为准，可在“背包”和“订单”里查看。</p>`;
      box.querySelectorAll('input[name="buyDuration"]').forEach((input) => {
        input.onchange = () => {
          pick = Number(input.value);
          draw();
        };
      });
      box.querySelector('#buyGo').onclick = async () => {
        const purse = list[Number(box.querySelector('#buyPurse').value) || 0];
        let params;
        try {
          params = plan(goods, option, purse);
        } catch (err) {
          say(err.message);
          return;
        }
        const ok = await confirm({
          title: '确认购买？',
          text: `用${purse.name}支付 ${purse.cost} ${purse.value === 2 ? '星券' : '金币'}，购买《${goods.GoodsName || h.name || musicId}》${option.label}。购买后不能退回。`,
          yes: '确认购买',
          esc: e,
        });
        if (!ok || !h.isCurrent()) return;
        const button = box.querySelector('#buyGo');
        if (button) button.disabled = true;
        say('正在提交购买…');
        try {
          await request('/api/Goods/BuyGoods', { method: 'POST', params });
          account = await request('/api/User/GetAccountInfo', { params: { userId: h.userId } }).catch(
            () => account,
          );
          if (!h.isCurrent()) return;
          draw();
          say(`购买成功：${option.label}。`);
          h.status?.('购买成功');
        } catch (err) {
          if (!h.isCurrent()) return;
          if (box.querySelector('#buyGo')) box.querySelector('#buyGo').disabled = false;
          say('购买失败：' + err.message);
        }
      };
    };
    draw();
  }

  root.DCAccountBuy = { render, options, purses, plan, duration, price };
})(typeof window === 'undefined' ? globalThis : window);
