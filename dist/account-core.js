'use strict';
(function (root) {
  const C = root.DCCore,
    BASE = 'https://dancedemo.shenghuayule.com/Dance',
    KEY = 'dc-studio-account-v1',
    WEEK = 7 * 86400000;
  function dateValue(value) {
    if (typeof value === 'number') return value;
    if (typeof value !== 'string') return NaN;
    return Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d/.test(value) ? value.replace(' ', 'T') + '+08:00' : value);
  }
  function mediaURL(value, { qr = false } = {}) {
    try {
      const url = new URL(
        String(value).startsWith('/dance/')
          ? 'https://dancewebdemo.shenghuayule.com' + value
          : String(value).startsWith('static/')
            ? 'https://dancewebdemo.shenghuayule.com/dance/' + value
            : String(value),
      );
      if (url.username || url.password) return null;
      const host = url.hostname.toLowerCase(),
        allowed = qr
          ? host === 'mp.weixin.qq.com'
          : host === 'shenghuayule.com' ||
            host.endsWith('.shenghuayule.com') ||
            host.endsWith('.shenghuayule.net') ||
            host.endsWith('.aliyuncs.com') ||
            host.endsWith('.qlogo.cn') ||
            host.endsWith('.qpic.cn');
      if (!allowed || !['https:', 'http:'].includes(url.protocol)) return null;
      url.protocol = 'https:';
      return url.href;
    } catch {
      return null;
    }
  }
  class Vault {
    constructor(storage, now = () => Date.now()) {
      this.storage = storage;
      this.now = now;
      this.memory = null;
      this.memoryOnly = false;
      this.expired = false;
    }
    read() {
      let item = this.memory;
      try {
        if (!this.memoryOnly) {
          const raw = this.storage.getItem(KEY);
          if (raw) item = JSON.parse(raw);
        }
      } catch {
        if (!this.memoryOnly) {
          this.clear();
          return null;
        }
      }
      if (!item) return null;
      if (
        typeof item.token !== 'string' ||
        !item.token ||
        item.token.length > 16384 ||
        /[\r\n]/.test(item.token) ||
        !Number.isFinite(item.createdAt) ||
        !Number.isFinite(item.expiresAt) ||
        item.createdAt > this.now() + 300000 ||
        !item.user ||
        typeof item.user !== 'object'
      ) {
        this.clear();
        return null;
      }
      if (Math.min(item.expiresAt, item.createdAt + WEEK) <= this.now()) {
        this.clear();
        this.expired = true;
        return null;
      }
      item.expiresAt = Math.min(item.expiresAt, item.createdAt + WEEK);
      item.user = {
        id: String(item.user.id || '').slice(0, 100),
        name: String(item.user.name || '舞立方用户').slice(0, 100),
        avatar: mediaURL(item.user.avatar) || '',
      };
      this.memory = item;
      return item;
    }
    save(response, user = {}) {
      if (
        typeof response.access_token !== 'string' ||
        !response.access_token ||
        response.access_token.length > 16384 ||
        /[\r\n]/.test(response.access_token)
      )
        throw Error('登录接口没有返回有效令牌');
      const now = this.now(),
        duration = Number(response.expires_in),
        absolute = dateValue(response['.expires']),
        expiresAt = Math.min(
          now + WEEK,
          Number.isFinite(duration) && duration > 0 ? now + duration * 1000 : now + WEEK,
          Number.isFinite(absolute) ? absolute : now + WEEK,
        );
      if (expiresAt <= now) throw Error('登录接口返回的令牌已过期');
      const item = {
        token: response.access_token,
        createdAt: now,
        expiresAt,
        user: {
          id: String(user.id || response.user_id || response.userId || ''),
          name: String(user.name || '舞立方用户').slice(0, 100),
          avatar: mediaURL(user.avatar) || '',
        },
      };
      this.memory = item;
      this.memoryOnly = false;
      this.expired = false;
      let persisted = true;
      try {
        this.storage.setItem(KEY, JSON.stringify(item));
      } catch {
        persisted = false;
        this.memoryOnly = true;
      }
      return { ...item, persisted };
    }
    updateUser(user) {
      const item = this.read();
      if (!item) return;
      item.user = {
        id: String(user.UserID || item.user.id || ''),
        name: String(user.UserName || user.Nickname || user.Name || item.user.name).slice(0, 100),
        avatar:
          mediaURL(
            user.HeadimgURL ||
              user.HeadImgUrl ||
              user.HeadImg ||
              user.Avatar ||
              user.Icon ||
              item.user.avatar,
          ) || '',
      };
      this.memory = item;
      try {
        this.storage.setItem(KEY, JSON.stringify(item));
      } catch {}
      return item.user;
    }
    clear() {
      this.memory = null;
      this.memoryOnly = false;
      try {
        this.storage.removeItem(KEY);
      } catch {}
    }
  }
  function list(value) {
    if (Array.isArray(value)) return value;
    for (const key of ['List', 'list', 'Data', 'Items']) if (Array.isArray(value?.[key])) return value[key];
    return [];
  }
  function positiveId(value, label) {
    if (
      !/^\d+$/.test(String(value)) ||
      !Number.isSafeInteger(Number(value)) ||
      Number(value) < 1 ||
      Number(value) > 2147483647
    )
      throw Error(label + '需要是正整数');
    return Number(value);
  }
  function searchText(value) {
    return String(value || '')
      .normalize('NFKC')
      .toLocaleLowerCase()
      .trim()
      .replace(/\s+/g, ' ');
  }
  function shopQueryPlan(filter = {}) {
    const songName = String(filter.songName ?? filter.keyword ?? '').trim(),
      songId = String(filter.songId || '').trim(),
      creatorText = String(filter.creatorId || '').trim(),
      creatorId = creatorText ? positiveId(creatorText, '谱师 ID') : 0,
      params = {
        page: Math.max(1, Number(filter.page) || 1),
        pagesize: 12,
        isGood: filter.good || '-1',
        tag: filter.tag || '',
        language: '',
        orderby: filter.order || '1',
        ordertype: filter.direction || '2',
        hasShow: filter.show === 'show',
        keyword: songName,
      };
    if (songId) {
      const id = positiveId(songId, '歌曲 ID');
      return {
        kind: 'id',
        id,
        songName,
        creatorId,
        path: '/api/MusicData/GetGoodsInfo',
        params: { musicId: id },
      };
    }
    const full = creatorId || filter.full || /^\d+$|\s|[^\x00-\x7f\u3400-\u9fff]/u.test(songName);
    if (full) {
      params.keyword = '';
      params.pagesize = 100;
    }
    return {
      kind: full ? 'catalogue' : 'keyword',
      songName,
      creatorId,
      path: '/api/Goods/GetGoodsMusic',
      params,
    };
  }
  function shopMatches(item, plan) {
    return (
      (!plan.songName || searchText(name(item)).includes(searchText(plan.songName))) &&
      (!plan.creatorId || Number(item.OwnerID) === plan.creatorId)
    );
  }
  class CatalogueSearch {
    constructor(load, { maxEntries = 30000, maxPages = 50, ttl = 600000, now = () => Date.now() } = {}) {
      Object.assign(this, { load, maxEntries, maxPages, ttl, now });
      this.clear();
    }
    clear() {
      this.key = '';
      this.entries = new Map();
      this.page = 1;
      this.total = Infinity;
      this.complete = false;
      this.time = 0;
    }
    async search(plan, { signal, progress = () => {} } = {}) {
      const key = JSON.stringify({ ...plan.params, page: 0, pagesize: 100, keyword: '' });
      if (this.key !== key || this.now() - this.time > this.ttl) {
        this.clear();
        this.key = key;
        this.time = this.now();
      }
      let pages = 0;
      while (!this.complete && pages++ < this.maxPages) {
        if (signal?.aborted) throw Error('检索已取消');
        const data = await this.load({ ...plan.params, page: this.page, pagesize: 100, keyword: '' }, signal);
        if (signal?.aborted) throw Error('检索已取消');
        const rows = list(data),
          count = Number(data?.RecordCount);
        if (Number.isFinite(count) && count >= 0) this.total = count;
        const before = this.entries.size;
        for (const row of rows) {
          const id = musicId(row);
          if (id && (this.entries.has(id) || this.entries.size < this.maxEntries)) this.entries.set(id, row);
        }
        if (rows.length && this.entries.size === before && this.page > 1)
          throw Error('官方分页没有推进，已停止重复请求；请稍后刷新重试');
        this.page++;
        this.complete = !rows.length || this.entries.size >= this.total;
        progress({
          loaded: this.entries.size,
          total: this.total,
          matched: [...this.entries.values()].filter((row) => shopMatches(row, plan)).length,
          complete: this.complete,
        });
        if (this.entries.size >= this.maxEntries && !this.complete) break;
      }
      return {
        items: [...this.entries.values()].filter((row) => shopMatches(row, plan)),
        loaded: this.entries.size,
        total: this.total,
        complete: this.complete,
        atLimit: this.entries.size >= this.maxEntries && !this.complete,
      };
    }
  }
  function musicId(item) {
    return (
      [item.MusicID, item.musicId, item.LocalID, item.ID, item.id]
        .map(Number)
        .find((n) => Number.isSafeInteger(n) && n > 0) || 0
    );
  }
  function cursorSpeed(value) {
    const n = Number(value);
    return Number.isFinite(n) ? (n >= 1000 ? n / 1000 : n > 10 ? n / 10 : n) : null;
  }
  function name(item) {
    return String(item.GoodsName || item.ResourceName || item.MusicName || item.Name || '未命名谱面');
  }
  const SLOT_NAMES = {
    11: '基础',
    12: '进阶',
    13: '专家',
    14: '大师',
    15: '传奇',
    101: '基础秀',
    102: '进阶秀',
    103: '专家秀',
    104: '大师秀',
    105: '传奇秀',
  };
  function difficulties(item) {
    const rows = item.LevelList || item.MusicDataItemList || (item.MusicLevel !== undefined ? [item] : []);
    return rows
      .flatMap((row) => {
        const slot = Number(row.MusicLevNew),
          actual = C.levelValue(row.MusicLevel),
          legacy = Number(row.MusicLev);
        if (Number(row.MusicLevel) === -1 && row.MusicLevel !== null) return [];
        const level = actual;
        const label = SLOT_NAMES[slot] || (slot > 100 ? '秀谱' : '经典');
        if (level === null && !SLOT_NAMES[slot]) return [];
        return [
          {
            slot,
            level,
            mode: slot > 100 ? 'show' : 'classic',
            label,
            text: label + (level === null ? ' · 等级待确认' : level),
            legacy,
          },
        ];
      })
      .sort((a, b) => a.slot - b.slot);
  }
  function levels(item) {
    return difficulties(item)
      .map((x) => x.level)
      .filter((n) => Number.isFinite(n) && n >= 0);
  }
  function packageSupport(info) {
    const files = Array.isArray(info.ListFile) ? info.ListFile : [],
      classic = files.filter((f) => +f.FileType === 1 && +f.MusicLev > 0 && +f.MusicLev < 100),
      show = files.filter((f) => +f.FileType === 1 && +f.MusicLev >= 100);
    return {
      classic,
      show,
      reason: classic.length
        ? ''
        : show.length
          ? '此谱包包含秀谱；统一加载入口会保留外圈、内圈与滑条。'
          : '官方未返回可读取的谱面文件，可能尚未公开、已过期或受权限限制；本站不会猜测或绕过下载地址。',
    };
  }
  function mediaInfo(item) {
    const files = Array.isArray(item.ListFile) ? item.ListFile : [];
    return {
      cover:
        mediaURL(files.find((f) => +f.FileType === 3)?.Url) ||
        mediaURL(item.PicPath) ||
        mediaURL(item.ResourcePath),
      title: mediaURL(files.find((f) => +f.FileType === 4)?.Url),
      audio:
        mediaURL(item.AudioUrl) ||
        mediaURL(files.find((f) => +f.FileType === 2)?.PreviewUrl) ||
        mediaURL(files.find((f) => +f.FileType === 2)?.Url),
    };
  }
  function priceText(item) {
    const amount = Number(item.PriceSale);
    if (item.PriceSale === undefined || !Number.isFinite(amount)) return '价格待确认';
    const unit = String(item.ExpireUnitTypeText || '').replace(/^1(?=[天月年])/, ''),
      currency = item.AccountItemTypeText || '金币';
    return amount + currency + (unit ? '/' + unit : '');
  }
  function mergeMetadata(item, info) {
    const result = { ...item };
    for (const key of [
      'IsEnabled',
      'GoodsName',
      'MusicName',
      'OwnerName',
      'Creator',
      'PicPath',
      'ListFile',
      'LevelList',
      'AudioUrl',
      'PriceSale',
      'AccountItemTypeText',
      'ExpireUnitTypeText',
      'BPM',
      'BeginSeconds',
      'IsGood',
    ])
      if (info[key] !== undefined) result[key] = info[key];
    return result;
  }
  function durationText(item) {
    const value = item.__duration ?? item.DurationSeconds ?? item.MusicSeconds ?? item.AudioSeconds;
    const n = Number(value);
    if (value === undefined || !Number.isFinite(n) || n < 0) return '时长待加载';
    return Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0');
  }
  class DetailQueue {
    constructor(
      load,
      {
        interval = 400,
        ttl = 60000,
        capacity = 160,
        now = () => Date.now(),
        wait = (ms) => new Promise((r) => setTimeout(r, ms)),
      } = {},
    ) {
      Object.assign(this, { load, interval, ttl, capacity, now, wait });
      this.cache = new Map();
      this.pending = new Map();
      this.tail = Promise.resolve();
      this.next = 0;
      this.generation = 0;
    }
    clear() {
      this.generation++;
      this.cache.clear();
      this.pending.clear();
    }
    get(id, { force = false, signal } = {}) {
      const hit = this.cache.get(id);
      if (!force && hit && hit.expires > this.now()) return Promise.resolve(hit.value);
      let entry = this.pending.get(id);
      if (!entry || force || entry.controller.signal.aborted) entry = this.start(id);
      return this.follow(entry, signal);
    }
    /* One request per id. It stops only when every caller that wanted it has given up. */
    start(id) {
      const controller = new AbortController(),
        gen = this.generation,
        check = () => {
          if (gen !== this.generation || controller.signal.aborted) throw Error('加载已取消');
        },
        entry = { controller, waiting: 0, job: null };
      entry.job = this.tail
        .catch(() => {})
        .then(async () => {
          check();
          await this.wait(Math.max(0, this.next - this.now()));
          check();
          this.next = this.now() + this.interval;
          const value = await this.load(id, controller.signal);
          check();
          this.cache.delete(id);
          this.cache.set(id, { value, expires: this.now() + this.ttl });
          while (this.cache.size > this.capacity) this.cache.delete(this.cache.keys().next().value);
          return value;
        });
      this.tail = entry.job;
      this.pending.set(id, entry);
      entry.job
        .finally(() => {
          if (this.pending.get(id) === entry) this.pending.delete(id);
        })
        .catch(() => {});
      return entry;
    }
    follow(entry, signal) {
      entry.waiting++;
      return new Promise((resolve, reject) => {
        const leave = () => {
          signal?.removeEventListener('abort', cancel);
          entry.waiting--;
        };
        function cancel() {
          leave();
          if (!entry.waiting) entry.controller.abort();
          reject(Error('加载已取消'));
        }
        if (signal?.aborted) {
          cancel();
          return;
        }
        signal?.addEventListener('abort', cancel, { once: true });
        entry.job.then(
          (value) => {
            leave();
            resolve(value);
          },
          (error) => {
            leave();
            reject(error);
          },
        );
      });
    }
  }
  function expiry(item, now = Date.now()) {
    const raw = Object.prototype.hasOwnProperty.call(item, 'ExpireTime') ? item.ExpireTime : item.EndTime;
    if (raw === null || raw === '' || raw === 'null') return { text: '永久', time: Infinity, expired: false };
    const time = dateValue(raw);
    if (!Number.isFinite(time))
      return { text: item.RemainDaysText || '有效期待确认', time: Infinity, expired: false };
    return {
      text:
        time <= now
          ? '已过期'
          : new Date(time).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' }) + ' 到期',
      time,
      expired: time <= now,
      soon: time > now && time - now <= 7 * 86400000,
    };
  }
  function sortItems(items, primary = 'expiry', secondary = 'id', directions = {}) {
    const collator = new Intl.Collator('zh-CN-u-co-pinyin', { numeric: true, sensitivity: 'base' });
    const compare = (a, b, key, direction) => {
      let result = 0;
      if (key === 'name') result = collator.compare(name(a), name(b));
      else if (key === 'expiry') {
        const x = expiry(a).time,
          y = expiry(b).time;
        result = x === y ? 0 : x < y ? -1 : 1;
      } else if (key === 'level') result = Math.max(0, ...levels(a)) - Math.max(0, ...levels(b));
      else if (key === 'selected') result = Number(b.Selected === true) - Number(a.Selected === true);
      else result = musicId(a) - musicId(b);
      return result * (direction === 'desc' ? -1 : 1);
    };
    return items
      .map((item, index) => ({ item, index }))
      .sort(
        (a, b) =>
          compare(a.item, b.item, primary, directions.primary ?? directions[primary]) ||
          compare(a.item, b.item, secondary, directions.secondary ?? directions[secondary]) ||
          a.index - b.index,
      )
      .map((x) => x.item);
  }
  function availability(item) {
    const raw = item.IsEnable !== undefined ? item.IsEnable : item.IsEnabled;
    if ([false, 0, 'false', '0'].includes(raw)) return 'unlisted';
    if ([true, 1, 'true', '1'].includes(raw)) return 'listed';
    return 'unknown';
  }
  function mergeSelection(items, selection) {
    const map = new Map(selection.map((i) => [musicId(i), i])),
      result = items.map((i) => {
        const row = map.get(musicId(i));
        return {
          ...i,
          Selected: row ? row.Selected !== false : undefined,
          ...(i.IsEnable === undefined && row?.IsEnable !== undefined ? { IsEnable: row.IsEnable } : {}),
        };
      }),
      present = new Set(result.map(musicId));
    for (const i of selection)
      if (!present.has(musicId(i))) {
        result.push({ ...i, Selected: i.Selected !== false });
        present.add(musicId(i));
      }
    return result;
  }
  function selectMusic(selection, id, selected) {
    if (!selection.some((i) => musicId(i) === id)) throw Error('官方机台显示列表没有该谱面，请先刷新');
    const ids = selection.filter((i) => musicId(i) !== id && i.Selected !== false).map(musicId);
    if (selected) ids.push(id);
    const unique = [...new Set(ids.filter((n) => n > 0))];
    if (unique.length > 100) throw Error('机台最多显示 100 首，请先隐藏一些谱面');
    return unique;
  }
  async function readBytes(response, max) {
    if (!response.ok) throw Error('资源读取失败（' + response.status + '）');
    const claimed = Number(response.headers.get('Content-Length'));
    if (claimed > max) throw Error('资源超过单文件限制');
    if (!response.body) {
      const result = new Uint8Array(await response.arrayBuffer());
      if (result.length > max) throw Error('资源超过单文件限制');
      return result;
    }
    const reader = response.body.getReader(),
      chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > max) throw Error('资源超过单文件限制');
        chunks.push(value);
      }
    } catch (e) {
      await reader.cancel().catch(() => {});
      throw e;
    }
    const data = new Uint8Array(total);
    let at = 0;
    for (const c of chunks) {
      data.set(c, at);
      at += c.length;
    }
    return data;
  }
  async function remoteFile(entry, getResource, { label = '资源', max = 100 * 1024 * 1024, fallback } = {}) {
    const urls = [
      ...new Set(
        [entry?.Url, entry?.PreviewUrl, ...(Array.isArray(fallback) ? fallback : [fallback])]
          .map((v) => mediaURL(v))
          .filter(Boolean),
      ),
    ];
    if (!urls.length) throw Error(label + '缺少可读取的官方地址');
    let last;
    for (const url of urls) {
      try {
        const loaded = await getResource(url, { label, max }),
          data = loaded?.data instanceof Uint8Array ? loaded.data : await readBytes(loaded, max);
        if (data.length > max) throw Error('资源超过单文件限制');
        return { url, data };
      } catch (error) {
        if (error.name === 'AbortError') throw error;
        last = error;
      }
    }
    const detail = last?.name === 'TypeError' ? '网络或跨域读取失败' : last?.message || '资源读取失败';
    const error = Error(label + '：' + detail + '。可重试或从官方原地址下载后本地导入');
    error.name = 'ResourceReadError';
    error.resource = { label, host: new URL(urls[0]).hostname };
    throw error;
  }
  function isGoods(info) {
    return !!info && Number(info.GoodsID) > 0 && musicId(info) > 0 && !!(info.GoodsName || info.MusicName);
  }
  function directPackage(info, id) {
    if (!info || typeof info !== 'object' || !Number.isSafeInteger(id) || id <= 0 || musicId(info) !== id)
      return null;
    if (isGoods(info)) return info;
    const support = packageSupport(info),
      files = [...support.classic, ...support.show];
    if (
      !files.some((f) => mediaURL(f.Url)) ||
      !(Number(info.BPM) > 0 && Number(info.BPM) <= 2000) ||
      info.BeginSeconds === null ||
      info.BeginSeconds === undefined ||
      info.BeginSeconds === '' ||
      !Number.isFinite(Number(info.BeginSeconds))
    )
      return null;
    return {
      ...info,
      MusicID: id,
      MusicName: info.MusicName || info.GoodsName || '歌曲 ID ' + id,
      __directLoad: true,
    };
  }
  function packageDiagnosis(info, id) {
    if (!info || typeof info !== 'object' || Array.isArray(info)) return '官方未返回歌曲对象';
    if (musicId(info) !== id)
      return '返回 MusicID 与输入不一致（返回 ' + (musicId(info) || '未提供') + '，输入 ' + id + '）';
    const support = packageSupport(info);
    if (!support.classic.length && !support.show.length) return '未返回可识别的 TXT 谱面 ListFile';
    if (![...support.classic, ...support.show].some((f) => mediaURL(f.Url)))
      return '谱面文件没有可读取的官方地址';
    if (!(Number(info.BPM) > 0 && Number(info.BPM) <= 2000)) return '缺少有效 BPM';
    if (
      info.BeginSeconds === null ||
      info.BeginSeconds === undefined ||
      info.BeginSeconds === '' ||
      !Number.isFinite(Number(info.BeginSeconds))
    )
      return '缺少有效首音符时间 BeginSeconds';
    return '已取得匹配 ID 的谱面文件；实际下载仍需读取文件验证';
  }
  async function resolveShopId(info, id, { request, signal, loggedIn = false } = {}) {
    const report = ['最新详情：' + packageDiagnosis(info, id)];
    const product = info && musicId(info) === id && isGoods(info) ? info : null;
    let candidate = directPackage(info, id);
    if (candidate && packageDiagnosis(info, id).startsWith('已取得')) return { item: candidate, report };
    candidate = null;
    if (!loggedIn) return { item: product, report: [...report, '未登录，未查询账号背包记录'] };
    let found = null,
      complete = false;
    for (let page = 1; page <= 50; page++) {
      const data = await request('/api/User/GetMyBagMusic', { params: { page, pagesize: 100 }, signal }),
        rows = list(data);
      found = rows.find((row) => musicId(row) === id);
      if (found) {
        report.push('官方背包找到该 ID：' + expiry(found).text + '；记录不代表当前下载权限');
        break;
      }
      const total = data?.RecordCount;
      if (
        !rows.length ||
        (total !== null &&
          total !== undefined &&
          total !== '' &&
          Number.isFinite(Number(total)) &&
          page * 100 >= Number(total))
      ) {
        complete = true;
        break;
      }
    }
    if (!found) {
      report.push(complete ? '当前官方背包未返回该 ID（不代表从未拥有）' : '背包已查询 50 页，尚未确认完整');
      const selected = list(await request('/api/User/GetMyMusicForSelect', { signal }));
      found = selected.find((row) => musicId(row) === id);
      if (found) report.push('官方机台显示记录找到该 ID，不代表当前拥有或下载权限');
    }
    if (found) {
      candidate = directPackage(found, id);
      if (!candidate) {
        const fresh = await request('/api/MusicData/GetGoodsInfo', { params: { musicId: id }, signal });
        candidate = directPackage(fresh, id);
        report.push('核对记录后重新读取详情：' + packageDiagnosis(fresh, id));
      }
      if (candidate) candidate = { ...candidate, __directLoad: true, __recordSource: true };
      else report.push('记录存在，但未取得足够的官方谱面文件与时间参数');
    }
    return { item: candidate || product, report };
  }
  function recordMetadata(item, info) {
    if (!isGoods(info) || musicId(item) !== musicId(info))
      return { item: { ...item, __source: 'unknown' }, matched: false };
    const original = String(item.MusicName || item.Name || item.GoodsName || ''),
      remote = name(info);
    if (!original || searchText(original) !== searchText(remote))
      return { item: { ...item, __source: 'conflict' }, matched: false };
    const corroborated =
      (Number(item.GoodsID) > 0 && Number(item.GoodsID) === Number(info.GoodsID)) ||
      (Number(item.OwnerID) > 0 && Number(item.OwnerID) === Number(info.OwnerID));
    if (!corroborated) return { item: { ...item, __source: 'same-name' }, matched: false };
    return { item: { ...mergeMetadata(item, info), MusicName: original, __source: 'custom' }, matched: true };
  }
  async function makePackage(info, getResource, progress = () => {}) {
    if (!(Number(info.BPM) > 0 && Number(info.BPM) <= 2000) || !Number.isFinite(Number(info.BeginSeconds)))
      throw Error('官方数据缺少有效 BPM 或首音符时间，无法可靠转换');
    const source = Array.isArray(info.ListFile) ? info.ListFile : [],
      normal = source.filter(
        (f) => Number(f.FileType) === 1 && Number(f.MusicLev) > 0 && Number(f.MusicLev) < 100,
      );
    if (!normal.length) throw Error('官方没有返回可读取的经典六键 TXT 谱面；秀模式或受限文件暂不支持');
    if (normal.length > 50) throw Error('此谱包的难度文件过多');
    if (
      normal.some(
        (f) =>
          !difficulties(info).some((d) => d.slot === Number(f.MusicLev) && d.level !== null && d.level >= 0),
      )
    )
      throw Error('官方没有提供对应槽位的实际等级，请刷新详情后重试；本站不会用槽位号冒充等级');
    const files = [],
      charts = [],
      cache = new Map(),
      warnings = [];
    let total = 0,
      completed = 0;
    const fetchFile = async (entry, fallback, label = '资源', optional = false) => {
      const key =
        mediaURL(entry?.Url) ||
        (Array.isArray(fallback) ? fallback.map((v) => mediaURL(v)).find(Boolean) : mediaURL(fallback));
      if (key && cache.has(key)) return cache.get(key);
      try {
        const result = await remoteFile(entry, getResource, {
            label,
            fallback,
            max: [1, 5].includes(Number(entry?.FileType)) ? 8 * 1024 * 1024 : 100 * 1024 * 1024,
          }),
          data = result.data;
        total += data.length;
        if (total > 150 * 1024 * 1024) throw Error('在线谱包超过 150 MB，请使用本地文件导入');
        const extension = new URL(result.url).pathname.match(/\.([a-z0-9]{1,8})$/i)?.[1] || 'bin',
          name = 'resource-' + (cache.size + 1) + '.' + extension,
          record = { name, data };
        cache.set(key || result.url, record);
        files.push(record);
        return record;
      } catch (err) {
        if (!optional || err.name === 'AbortError') throw err;
        warnings.push(err.message);
        if (key) cache.set(key, null);
        return null;
      }
    };
    for (const [i, item] of normal.entries()) {
      const slot = Number(item.MusicLev),
        difficulty = difficulties(info).find((d) => d.slot === slot),
        level = difficulty?.level ?? slot,
        txt = await fetchFile(item, null, '槽位 ' + slot + ' 谱面 TXT');
      let noteCount = 0;
      for (const row of new TextDecoder().decode(txt.data).split(/\r?\n/)) {
        noteCount += row.match(/^([1-6]+)-/)?.[1].length || 0;
        if (noteCount > 200000) throw Error('在线谱面超过 200000 音符限制');
      }
      const svRecord = source.find((f) => Number(f.FileType) === 5 && Number(f.MusicLev) === slot),
        sv = svRecord ? await fetchFile(svRecord, null, '槽位 ' + slot + ' 变速 SV') : null;
      const audioRecord =
          source.find((f) => Number(f.FileType) === 2 && Number(f.MusicLev) === slot) ||
          source.find((f) => Number(f.FileType) === 2),
        bgRecord =
          source.find((f) => Number(f.FileType) === 3 && Number(f.MusicLev) === slot) ||
          source.find((f) => Number(f.FileType) === 3);
      const audio = audioRecord ? await fetchFile(audioRecord, null, '歌曲音频', true) : null,
        bg =
          bgRecord || info.PicPath || info.ResourcePath
            ? await fetchFile(bgRecord, [info.PicPath, info.ResourcePath], '歌曲曲绘（背景图）', true)
            : null,
        dec = (data) => new TextDecoder().decode(data),
        rows = root.DCFormats.parseTXT(dec(txt.data)),
        svRows = sv ? root.DCFormats.parseSV(dec(sv.data)) : [],
        shift = Math.max(0, -Math.min(0, ...rows.map((n) => n.relative), ...svRows.map((n) => n.relative))),
        bpm = Number(info.BPM),
        startTime = Number(info.BeginSeconds),
        ch = root.DCFormats.fromTXT(dec(txt.data), sv ? dec(sv.data) : '', {
          bpm,
          startTime,
          level,
          name: nameOf(info) + ' · ' + (difficulty?.text || 'Lv.' + level),
          creator: String(info.OwnerName || ''),
          source: {
            bpm,
            timings: [],
            offset: ((shift * 60) / bpm - startTime) * 1000,
            audioBeat: 0,
            firstBeat: shift,
            audioName: audio?.name || '',
            backgroundName: bg?.name || '',
          },
        });
      ch.tier = Math.max(0, Math.min(4, slot - 11));
      ch.filename = 'chart-' + slot + '-' + i + '.mc';
      ch.onlineSource = {
        musicId: musicId(info),
        owner: String(info.OwnerName || ''),
        importedAt: Date.now(),
      };
      const mc = C.toMC(ch, { title: nameOf(info), artist: String(info.OwnerName || '') });
      mc.extra.dc_online = {
        musicId: musicId(info),
        owner: ch.onlineSource.owner,
        slot,
        level: difficulty?.level ?? null,
      };
      files.push({ name: ch.filename, data: new TextEncoder().encode(JSON.stringify(mc, null, 2)) });
      charts.push(ch);
      progress(++completed / normal.length);
    }
    // Preserve source TXT / SV and supplied media in the native ZIP without account data.
    const blob = C.zipStore(files);
    return {
      blob,
      warnings,
      song: { title: nameOf(info), artist: String(info.OwnerName || '') },
      charts,
      files,
    };
  }
  function nameOf(info) {
    return name(info);
  }
  root.DCAccountCore = {
    BASE,
    KEY,
    WEEK,
    Vault,
    dateValue,
    mediaURL,
    list,
    shopQueryPlan,
    shopMatches,
    searchText,
    positiveId,
    CatalogueSearch,
    isGoods,
    recordMetadata,
    packageDiagnosis,
    resolveShopId,
    directPackage,
    remoteFile,
    musicId,
    cursorSpeed,
    name,
    levels,
    difficulties,
    packageSupport,
    mediaInfo,
    priceText,
    mergeMetadata,
    durationText,
    DetailQueue,
    expiry,
    sortItems,
    availability,
    mergeSelection,
    selectMusic,
    readBytes,
    makePackage,
  };
})(typeof window === 'undefined' ? globalThis : window);
