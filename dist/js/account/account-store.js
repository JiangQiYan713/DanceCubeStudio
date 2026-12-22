/* Logged-in accounts kept on this device. Several can be stored side by side; one is current.
   Only the token, its expiry and the id / name / avatar needed for the account list are saved. */
'use strict';
(function (root) {
  const A = root.DCAccountCore,
    KEY = 'dc-studio-accounts-v2',
    LIMIT = 20;
  const validToken = (token) =>
    typeof token === 'string' && !!token && token.length <= 16384 && !/[\r\n]/.test(token);
  function cleanUser(user = {}) {
    return {
      id: String(user.id || '').slice(0, 100),
      name: String(user.name || '舞立方用户').slice(0, 100),
      avatar: A.mediaURL(user.avatar) || '',
    };
  }
  class Accounts {
    constructor(storage, now = () => Date.now()) {
      this.storage = storage;
      this.now = now;
      this.memoryOnly = false;
      this.state = { active: '', list: [] };
      this.reload();
    }
    /* Reads the saved list again, e.g. after another tab changed it. */
    reload() {
      if (this.memoryOnly) return;
      let saved = null,
        old = null;
      try {
        saved = JSON.parse(this.storage.getItem(KEY));
      } catch {}
      if (!saved) {
        // Up to 6.2 there was one account, stored alone.
        try {
          old = JSON.parse(this.storage.getItem(A.KEY));
        } catch {}
      }
      const rows = Array.isArray(saved?.list) ? saved.list : old ? [{ ...old, key: 'first' }] : [];
      this.state = {
        list: rows.map((row) => this.clean(row)).filter(Boolean),
        active: String(saved?.active ?? (old ? 'first' : '')),
      };
      if (!this.find(this.state.active)) this.state.active = '';
      this.dropExpired();
      if (old) this.write();
      try {
        this.storage.removeItem(A.KEY);
      } catch {}
    }
    clean(row) {
      if (!row || typeof row !== 'object' || !row.key || !row.user || typeof row.user !== 'object')
        return null;
      const item = { key: String(row.key).slice(0, 60), user: cleanUser(row.user), token: '' };
      if (!validToken(row.token)) return row.token ? null : item;
      if (
        !Number.isFinite(row.createdAt) ||
        !Number.isFinite(row.expiresAt) ||
        row.createdAt > this.now() + 300000
      )
        return null;
      return {
        ...item,
        token: row.token,
        createdAt: row.createdAt,
        expiresAt: Math.min(row.expiresAt, row.createdAt + A.WEEK),
      };
    }
    /* An expired account loses its token but stays in the list, ready to log in again. */
    dropExpired() {
      let changed = false;
      for (const item of this.state.list)
        if (item.token && item.expiresAt <= this.now()) {
          item.token = '';
          delete item.createdAt;
          delete item.expiresAt;
          changed = true;
        }
      if (changed) this.write();
    }
    write() {
      try {
        if (this.state.list.length) this.storage.setItem(KEY, JSON.stringify(this.state));
        else this.storage.removeItem(KEY);
        this.memoryOnly = false;
      } catch {
        this.memoryOnly = true;
      }
      return !this.memoryOnly;
    }
    find(key) {
      return this.state.list.find((item) => item.key === key) || null;
    }
    /* Everything the account list shows. Never includes a token. */
    list() {
      this.dropExpired();
      return this.state.list.map((item) => ({
        key: item.key,
        user: { ...item.user },
        expiresAt: item.expiresAt || 0,
        expired: !item.token,
        active: item.key === this.state.active,
      }));
    }
    get activeKey() {
      return this.state.active;
    }
    /* The current account when it can be used, otherwise null. */
    read() {
      this.dropExpired();
      const item = this.find(this.state.active);
      return item?.token ? item : null;
    }
    get expired() {
      return !!this.find(this.state.active) && !this.read();
    }
    switchTo(key) {
      if (key && !this.find(key)) throw Error('该账号已不在本机');
      this.state.active = key;
      this.write();
      return this.read();
    }
    /* Adds a login and makes it current. A login of an account already listed replaces that entry. */
    save(response) {
      if (!validToken(response?.access_token)) throw Error('登录接口没有返回有效令牌');
      const now = this.now(),
        seconds = Number(response.expires_in),
        absolute = A.dateValue(response['.expires']),
        expiresAt = Math.min(
          now + A.WEEK,
          seconds > 0 ? now + seconds * 1000 : Infinity,
          Number.isFinite(absolute) ? absolute : Infinity,
        );
      if (expiresAt <= now) throw Error('登录接口返回的令牌已过期');
      const id = String(response.user_id || response.userId || ''),
        known = id && this.state.list.find((item) => item.user.id === id);
      if (!known && this.state.list.length >= LIMIT)
        throw Error(`本机最多保存 ${LIMIT} 个账号，请先移除一个`);
      const item = {
        key: known?.key || now.toString(36) + '-' + Math.random().toString(36).slice(2, 8),
        user: known?.user || cleanUser({ id }),
        token: response.access_token,
        createdAt: now,
        expiresAt,
      };
      if (known) this.state.list[this.state.list.indexOf(known)] = item;
      else this.state.list.push(item);
      this.state.active = item.key;
      return { ...item, persisted: this.write() };
    }
    updateUser(info, key = this.state.active) {
      const item = this.find(key);
      if (!item) return null;
      item.user = cleanUser({
        id: info.UserID || item.user.id,
        name: info.UserName || info.Nickname || info.Name || item.user.name,
        avatar:
          info.HeadimgURL || info.HeadImgUrl || info.HeadImg || info.Avatar || info.Icon || item.user.avatar,
      });
      // The id may only be known now: keep a single entry per person, the newest login.
      if (item.user.id)
        this.state.list = this.state.list.filter((x) => x === item || x.user.id !== item.user.id);
      this.write();
      return item.user;
    }
    /* The official service refused this token. */
    expire(key) {
      const item = this.find(key);
      if (!item) return;
      item.token = '';
      delete item.createdAt;
      delete item.expiresAt;
      this.write();
    }
    remove(key = this.state.active) {
      this.state.list = this.state.list.filter((item) => item.key !== key);
      if (this.state.active === key) this.state.active = '';
      this.write();
    }
    clear() {
      this.state = { active: '', list: [] };
      this.write();
      try {
        this.storage.removeItem(KEY);
        this.storage.removeItem(A.KEY);
      } catch {}
    }
  }
  root.DCAccountStore = { KEY, Accounts };
})(typeof window === 'undefined' ? globalThis : window);
