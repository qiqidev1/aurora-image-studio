/* Aurora · prefs.js — 首选项与自动保存（IndexedDB 优先，localStorage 兜底）
 * A.Prefs：全局偏好；A.Session：文档自动保存快照（大工程走 IDB，无 IDB 时回落 localStorage）。
 */
(function () {
  'use strict';
  const A = window.Aurora;

  const KEY = 'aurora.prefs.v1';
  const SESS = 'aurora.session.v1';
  const DB_NAME = 'aurora';
  const DB_STORE = 'sessions';

  const DEFAULTS = {
    undoLimit: 80,
    autosaveSec: 120,
    defaultPrecision: '8',
    showRulers: true,
    confirmDelete: true,
    brushSmooth: 0.35,
    previewMaxMP: 40,
    batchMaxMP: 80,
    checkUpdateOnStart: true,
    onboarded: false
  };
  let cache = null;

  function read() {
    if (cache) return cache;
    let o = {};
    try { o = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { o = {}; }
    /* 只保留已知键，清掉历史脏数据（例如把对象当键写入留下的 "[object Object]"） */
    Object.keys(o).forEach((k) => { if (!(k in DEFAULTS)) delete o[k]; });
    cache = Object.assign({}, DEFAULTS, o);
    return cache;
  }
  function all() { return Object.assign({}, read()); }
  function get(k) { return read()[k]; }
  function set(k, v) {
    const o = read();
    if (k && typeof k === 'object') Object.assign(o, k); else o[k] = v;
    cache = o;
    localStorage.setItem(KEY, JSON.stringify(o));
    A.bus.emit('prefs', o);
    return o;
  }
  function reset() {
    cache = Object.assign({}, DEFAULTS);
    localStorage.setItem(KEY, JSON.stringify(cache));
    A.bus.emit('prefs', cache);
    return cache;
  }

  /* ---------- IndexedDB ---------- */
  let dbPromise = null;
  function idb() {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      let req;
      try { req = indexedDB.open(DB_NAME, 1); } catch (e) { resolve(null); return; }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    });
    return dbPromise;
  }
  function idbPut(db, rec) {
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put(rec);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }
  function idbGet(db, id) {
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(DB_STORE, 'readonly');
        const rq = tx.objectStore(DB_STORE).get(id);
        rq.onsuccess = () => resolve(rq.result || null);
        rq.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  }
  function idbDel(db, id) {
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).delete(id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }

  const Session = {
    /* 保存：优先 IDB（不受 5MB 限制），失败回落 localStorage；工程 >24MB 直接跳过 */
    async save(doc) {
      if (!doc) return { ok: false, reason: '没有文档' };
      let json;
      try { json = JSON.stringify(doc.toProject()); } catch (e) { return { ok: false, reason: '序列化失败：' + e.message }; }
      const mb = json.length / 1048576;
      if (mb > 24) return { ok: false, reason: '工程过大（' + mb.toFixed(1) + 'MB），跳过自动保存' };
      const rec = { id: 'auto', at: Date.now(), name: doc.name, json: json };
      const db = await idb();
      if (db) {
        const ok = await idbPut(db, rec);
        if (ok) {
          try { localStorage.removeItem(SESS); } catch (e) { /* 清掉旧的小快照 */ }
          return { ok: true, bytes: json.length, backend: 'idb' };
        }
      }
      if (json.length > 3.2 * 1048576) {
        return { ok: false, reason: '无 IndexedDB 且工程超过 3.2MB（' + mb.toFixed(1) + 'MB）' };
      }
      try {
        localStorage.setItem(SESS, JSON.stringify({ at: rec.at, name: rec.name, json: json }));
      } catch (e) {
        return { ok: false, reason: '写入失败（可能超出配额）' };
      }
      return { ok: true, bytes: json.length, backend: 'localStorage' };
    },

    async info() {
      const db = await idb();
      if (db) {
        const rec = await idbGet(db, 'auto');
        if (rec) return { at: rec.at, name: rec.name, bytes: (rec.json || '').length, backend: 'idb' };
      }
      try {
        const o = JSON.parse(localStorage.getItem(SESS) || 'null');
        if (!o) return null;
        return { at: o.at, name: o.name, bytes: (o.json || '').length, backend: 'localStorage' };
      } catch (e) { return null; }
    },

    async load() {
      const db = await idb();
      if (db) {
        const rec = await idbGet(db, 'auto');
        if (rec && rec.json) {
          try { return await A.Doc.fromProject(JSON.parse(rec.json)); } catch (e) { return null; }
        }
      }
      try {
        const o = JSON.parse(localStorage.getItem(SESS) || 'null');
        if (!o || !o.json) return null;
        return await A.Doc.fromProject(JSON.parse(o.json));
      } catch (e) { return null; }
    },

    async clear() {
      const db = await idb();
      if (db) await idbDel(db, 'auto');
      try { localStorage.removeItem(SESS); } catch (e) { /* ignore */ }
    }
  };

  A.Prefs = { get: get, set: set, all: all, reset: reset, defaults: DEFAULTS };
  A.Session = Session;
})();
