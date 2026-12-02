/* Aurora 极光图像 · 插件与脚本 API
   让用户用几行 JS 扩展 Aurora：批量改图层、导出套图、做重复劳动。
   全部本地执行，不联网；脚本只能通过 api 暴露的能力动文档。 */
(function () {
  const A = window.Aurora = window.Aurora || {};
  const U = A.util;
  const KEY = 'aurora.scripts.v1';
  const registry = new Map();

  function activeDoc(d) { return d || (A.State && A.State.activeDoc ? A.State.activeDoc() : null); }
  function need(d) {
    const doc = activeDoc(d);
    if (!doc) throw new Error('没有打开的文档');
    return doc;
  }

  const api = {
    toast(msg, kind) { A.bus.emit('toast', String(msg), kind || 'ok'); },
    log() { try { console.log.apply(console, ['[Aurora 脚本]'].concat([].slice.call(arguments))); } catch (e) {} },
    active: activeDoc,
    doc: need,
    layers(doc) { return need(doc).layers.slice(); },
    addCanvasLayer(canvas, name, doc) {
      const d = need(doc);
      const l = A.newRaster(d, name || '脚本图层');
      l.ctx.drawImage(canvas, 0, 0);
      l.markDirty();
      d.addLayer(l);
      d.activeId = l.id;
      A.bus.emit('layers', d);
      return l;
    },
    textLayer(text, x, y, size, extra, doc) {
      const d = need(doc);
      const l = A.newText(d, String(text), x || 20, y || 20, size || 64, extra || {});
      d.addLayer(l);
      d.activeId = l.id;
      A.bus.emit('layers', d);
      return l;
    },
    eachDoc(fn) { (A.State.docs || []).slice().forEach((d, i) => fn(d, i)); },
    exportCanvas(canvas, name, type, quality) { U.downloadCanvas(name || 'export.png', canvas, type || 'image/png', quality); },
    flatten(doc) { return need(doc).compositeCanvas(); },
    selection(doc) { return need(doc).sel || null; },
    selectAll(doc) { need(doc).selectAll(); },
    deselect(doc) { need(doc).deselect(); },
    undo(doc) { need(doc).history.undo(); },
    redo(doc) { need(doc).history.redo(); },
    invalidate(doc) { need(doc).invalidate(); },
    fit(doc) { const d = need(doc); d.zoom = 1; A.bus.emit('invalidate', d); },
    sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
  };

  /* ---------------- 插件注册 ---------------- */
  A.Plugin = {
    register(def) {
      if (!def || !def.name || typeof def.run !== 'function') throw new Error('插件需要 name 与 run(ctx)');
      registry.set(def.name, { name: def.name, desc: def.desc || '', author: def.author || '内置', run: def.run });
      A.bus.emit('plugins');
      return def.name;
    },
    list() { return Array.from(registry.values()).map((p) => ({ name: p.name, desc: p.desc, author: p.author })); },
    get(name) { return registry.get(name) || null; },
    async run(name, doc) {
      const p = registry.get(name);
      if (!p) throw new Error('插件不存在：' + name);
      const d = need(doc);
      const t0 = performance.now();
      const out = await p.run({ doc: d, A, api, U });
      const ms = Math.round(performance.now() - t0);
      A.bus.emit('plugins', { name, ms });
      return { name, ms, out };
    },
    unregister(name) { registry.delete(name); A.bus.emit('plugins'); }
  };

  /* ---------------- 脚本执行 ---------------- */
  const DEFAULTS = [
    {
      name: '批量重命名图层',
      code: "const d = doc();\nlet i = 1;\nd.layers.forEach((l) => {\n  if (l.type === 'text') l.name = '文字 ' + (i++);\n});\napi.toast('已重命名 ' + d.layers.length + ' 个图层');\nA.bus.emit('layers', d);"
    },
    {
      name: '当前图层加白边',
      code: "const d = doc();\nconst l = d.active();\nif (!l) throw new Error('先选一个图层');\nconst c = U.copyCanvas(l.canvas);\nconst x = l.ctx;\nx.globalCompositeOperation = 'source-over';\nfor (let a = 0; a < 24; a++) {\n  const rad = a / 24 * Math.PI * 2;\n  x.drawImage(c, Math.cos(rad) * 3, Math.sin(rad) * 3);\n}\nl.markDirty(); d.invalidate(); api.toast('已加 3px 白边');"
    },
    {
      name: '导出 1080 与 1920 两份',
      code: "const d = doc();\nfor (const h of [1080, 1920]) {\n  const w = Math.round(d.width * h / d.height);\n  const c = U.canvas(w, h);\n  c.getContext('2d').drawImage(d.compositeCanvas(), 0, 0, w, h);\n  api.exportCanvas(c, 'export-' + h + '.png');\n}\napi.toast('已导出两份');"
    },
    {
      name: '把所有文字层合并成一层',
      code: "const d = doc();\nconst texts = d.layers.filter((l) => l.type === 'text');\nif (!texts.length) return api.toast('没有文字层');\nconst c = U.canvas(d.width, d.height);\nconst x = c.getContext('2d');\ntexts.forEach((l) => { if (l.visible) x.drawImage(l.bitmap(d), 0, 0); });\ntexts.forEach((l) => d.removeLayer(l.id));\napi.addCanvasLayer(c, '文字合并');\napi.toast('合并了 ' + texts.length + ' 个文字层');"
    }
  ];

  function loadSaved() {
    try {
      const raw = localStorage.getItem(KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.filter((s) => s && s.name && s.code) : [];
    } catch (e) { return []; }
  }
  function saveSaved(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 40))); } catch (e) {}
  }

  A.Script = {
    async run(code, doc) {
      if (!code || !String(code).trim()) throw new Error('脚本是空的');
      const d = need(doc);
      /* 用 async 包装，允许脚本里 await api.sleep 等 */
      const fn = new Function('A', 'doc', 'api', 'U', '"use strict"; return (async () => {\n' + code + '\n})();');
      const out = await fn(A, d, api, U);
      A.bus.emit('layers', d);
      d.invalidate();
      return out;
    },
    snippets() {
      const saved = loadSaved();
      return DEFAULTS.concat(saved.map((s) => ({ name: s.name, code: s.code, saved: true })));
    },
    save(name, code) {
      name = String(name || '').trim();
      if (!name) throw new Error('给片段起个名字');
      if (!code || !String(code).trim()) throw new Error('脚本是空的');
      const list = loadSaved().filter((s) => s.name !== name);
      list.unshift({ name, code });
      saveSaved(list);
      return name;
    },
    remove(name) {
      saveSaved(loadSaved().filter((s) => s.name !== name));
    },
    defaults: DEFAULTS
  };

  /* ---------------- 内置插件 ---------------- */
  A.Plugin.register({
    name: '图层体检',
    desc: '统计图层数量、类型与像素占用',
    run({ doc: d, api }) {
      let px = 0, hidden = 0, text = 0, adjust = 0, smart = 0;
      d.layers.forEach((l) => {
        if (!l.visible) hidden++;
        if (l.type === 'text') text++;
        if (l.type === 'adjust') adjust++;
        if (l.smartObject) smart++;
        if (l.canvas) px += l.canvas.width * l.canvas.height;
      });
      const msg = d.layers.length + ' 层（隐藏 ' + hidden + ' · 文字 ' + text + ' · 调整 ' + adjust + ' · 智能对象 ' + smart + '），画布 ' + px.toLocaleString() + ' 像素';
      api.toast(msg, 'ok');
      return msg;
    }
  });
  A.Plugin.register({
    name: '图层名加前缀',
    desc: '给所有图层名加统一前缀，便于归档',
    run({ doc: d, api }) {
      d.layers.forEach((l, i) => { if (!l.name.startsWith('#')) l.name = '#' + String(i + 1).padStart(2, '0') + ' ' + l.name; });
      A.bus.emit('layers', d);
      api.toast('已加前缀');
      return d.layers.length;
    }
  });
  A.Plugin.register({
    name: '画布加 40px 白边',
    desc: '四周留白，适合打印与社交发布',
    run({ doc: d, api, U }) {
      const pad = 40;
      const c = U.canvas(d.width + pad * 2, d.height + pad * 2);
      const x = c.getContext('2d');
      x.fillStyle = '#ffffff';
      x.fillRect(0, 0, c.width, c.height);
      x.drawImage(d.compositeCanvas(), pad, pad);
      api.exportCanvas(c, 'framed.png');
      api.toast('已导出带白边的 framed.png');
      return c.width + '×' + c.height;
    }
  });
  A.Plugin.register({
    name: '导出全部文档',
    desc: '把每个打开的文档各导出一张 PNG',
    run({ api }) {
      let n = 0;
      api.eachDoc((d) => { api.exportCanvas(d.compositeCanvas(), (d.name || 'doc') + '.png'); n++; });
      api.toast('导出了 ' + n + ' 个文档');
      return n;
    }
  });
})();
