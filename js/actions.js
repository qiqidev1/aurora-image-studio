/* Aurora · 动作录制与批量处理
 * 记录的是「声明式步骤」而不是函数，所以可以持久化、命名、跨图片复用。
 * 步骤类型：adjust / filter / resize / rotate / enhance / export
 */
(function () {
  const A = window.Aurora;
  const U = A.util;
  const KEY = 'aurora.actions.v1';

  const state = { recording: false, steps: [], library: [], depth: 0, filters: [], skips: [] };

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      const o = raw ? JSON.parse(raw) : null;
      state.library = Array.isArray(o) ? o : (o && Array.isArray(o.actions) ? o.actions : []);
      state.filters = o && Array.isArray(o.filters) ? o.filters : [];
    } catch (e) { state.library = []; state.filters = []; }
    return state.library;
  }
  function persist() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ actions: state.library, filters: state.filters }));
    } catch (e) {}
    A.bus.emit('actions');
  }

  function saveFilter(name, when) {
    if (!name || !when) return null;
    const f = { id: U.uid('flt'), name, when, at: Date.now() };
    state.filters.unshift(f);
    if (state.filters.length > 20) state.filters.length = 20;
    persist();
    return f;
  }
  function removeFilter(id) {
    state.filters = state.filters.filter((f) => f.id !== id);
    persist();
  }
  function getFilter(id) {
    return state.filters.filter((f) => f.id === id)[0] || null;
  }

  /* 把面板上的「一行一条」条件组成 matchDoc 认识的结构。
   * 行可以是叶条件 {kind,value}，也可以是子组 {group:'all'|'any', rows:[...]}（可嵌套）。 */
  const TEXT_KINDS = { nameHas: 1, nameNot: 1, format: 1 };
  function composeFilter(rows, mode) {
    const list = (rows || []).filter((r) => r && (r.kind || r.group));
    if (!list.length) return null;
    const objs = list.map((r) => {
      if (r.group) {
        const sub = composeFilter(r.rows, r.group === 'any' ? 'any' : 'all');
        return sub || {};
      }
      const o = {};
      o[r.kind] = TEXT_KINDS[r.kind] ? String(r.value || '') : (+r.value || 0);
      return o;
    });
    const when = objs.length === 1 ? Object.assign({}, objs[0]) : (mode === 'any' ? { any: objs } : { all: objs });
    when.mode = mode === 'any' ? 'any' : 'all';
    return when;
  }

  function label(step) {
    if (step.label) return step.label;
    if (step.t === 'adjust') return '调整：' + A.Adjust.label(step.kind);
    if (step.t === 'filter') return '滤镜：' + A.Adjust.label(step.kind);
    if (step.t === 'resize') return '图像大小 ' + step.w + '×' + step.h;
    if (step.t === 'rotate') return '旋转 ' + step.deg + '°';
    if (step.t === 'enhance') return '一键增强';
    if (step.t === 'export') return '导出 ' + String(step.format || 'image/png').replace('image/', '').toUpperCase();
    if (step.t === 'script') return '脚本：' + (step.name || '内联脚本');
    if (step.t === 'plugin') return '插件：' + (step.name || '未命名');
    if (step.t === 'action') return '运行动作：' + (step.name || step.ref || '未指定');
    return '步骤';
  }

  function start() {
    state.recording = true;
    state.steps = [];
    A.bus.emit('actions');
  }
  function cancel() {
    state.recording = false;
    state.steps = [];
    A.bus.emit('actions');
  }
  function stop(name) {
    state.recording = false;
    const steps = state.steps.slice();
    state.steps = [];
    if (steps.length && name) {
      state.library.unshift({ id: U.uid('act'), name, steps, at: Date.now() });
      if (state.library.length > 40) state.library.length = 40;
      persist();
    } else {
      A.bus.emit('actions');
    }
    return steps;
  }
  function record(step) {
    if (!state.recording) return false;
    state.steps.push(step);
    A.bus.emit('actions');
    return true;
  }
  function save(name, steps) {
    state.library.unshift({ id: U.uid('act'), name, steps: steps.slice(), at: Date.now() });
    persist();
  }
  function remove(id) {
    state.library = state.library.filter((a) => a.id !== id);
    persist();
  }
  function get(id) {
    return state.library.filter((a) => a.id === id)[0] || null;
  }
  function rename(id, name) {
    const a = get(id);
    if (!a || !name) return false;
    a.name = name;
    persist();
    return true;
  }

  function applyStep(doc, step) {
    if (!doc || !step) return false;
    if (step.when) {
      const diag = explainFilter(doc, step.when);
      if (!diag.ok) {
        state.skips.push({ label: label(step), reason: diag.failed.map((f) => f.label + ' ' + f.want).join('、') || '条件未命中' });
        return false;
      }
    }
    switch (step.t) {
      case 'adjust':
        A.Adjust.applyDestructive(doc, step.kind, step.params || {});
        return true;
      case 'filter':
        A.Adjust.applyFilter(doc, step.kind, step.params || {});
        return true;
      case 'resize':
        doc.resizeImage(Math.max(1, step.w | 0), Math.max(1, step.h | 0), true);
        return true;
      case 'rotate':
        doc.rotateCanvas(step.deg | 0);
        return true;
      case 'enhance':
        A.Adjust.autoEnhance(doc);
        return true;
      case 'script':
        if (!A.Script || !step.code) return false;
        A.Script.run(step.code, doc);
        return true;
      case 'plugin':
        if (!A.Plugin || !step.name) return false;
        A.Plugin.run(step.name, doc);
        return true;
      case 'action': {
        if (!step.ref && !step.name) return false;
        let lib = step.ref ? state.library.filter((a) => a.id === step.ref)[0] : null;
        if (!lib && step.name) lib = state.library.filter((a) => a.name === step.name)[0];
        if (!lib || !Array.isArray(lib.steps) || !lib.steps.length) return false;
        if (state.depth >= 5) return false;             /* 防自引用/互相调用死循环 */
        state.depth++;
        let n0 = 0;
        try {
          lib.steps.forEach((s) => { if (applyStep(doc, s)) n0++; });
        } finally {
          state.depth--;
        }
        return n0 > 0;
      }
      default:
        return false;
    }
  }

  function run(doc, steps) {
    let n = 0;
    state.skips.length = 0;
    (steps || []).forEach((s) => { if (applyStep(doc, s)) n++; });
    rememberSkips();
    return n;
  }

  function exportStep(steps) {
    for (let i = (steps || []).length - 1; i >= 0; i--) if (steps[i].t === 'export') return steps[i];
    return null;
  }

  function sourceTypeOf(file, name) {
    const t = String((file && file.type) || '').toLowerCase();
    if (t.indexOf('jpeg') >= 0) return 'jpg';
    if (t.indexOf('/png') >= 0) return 'png';
    if (t.indexOf('webp') >= 0) return 'webp';
    if (t.indexOf('gif') >= 0) return 'gif';
    if (t.indexOf('avif') >= 0) return 'avif';
    if (t.indexOf('tiff') >= 0) return 'tiff';
    if (t.indexOf('svg') >= 0) return 'svg';
    const m = /\.([a-z0-9]+)$/i.exec(String(name || (file && file.name) || ''));
    return m ? m[1].toLowerCase() : '';
  }

  function loadImageDoc(img, name) {
    const doc = new A.Doc(img.naturalWidth || img.width, img.naturalHeight || img.height, name);
    const layer = A.newRaster(doc, '图像', null);
    layer.ctx.drawImage(img, 0, 0);
    doc.addLayer(layer);
    doc.invalidate();
    return doc;
  }

  /* 批量处理的内存闸门：单张超过这个像素数就直接跳过，避免一张巨图吃满内存 */
  function maxBatchPixels() {
    const mp = (A.Prefs && A.Prefs.get('batchMaxMP')) || 80;
    return Math.max(1e6, mp * 1e6);
  }

  async function batch(files, steps, opts) {
    opts = opts || {};
    const out = [];
    const log = [];
    const fmt = opts.format || 'image/png';
    const q = typeof opts.quality === 'number' ? opts.quality : 0.92;
    const onlyImageSteps = (steps || []).filter((s) => s.t !== 'export');
    const flt = opts.filter || null;
    const cap = maxBatchPixels();
    const partCap = opts.maxVolumeBytes ? Math.max(1024, opts.maxVolumeBytes) : 150 * 1024 * 1024;
    const parts = [];
    let partBytes = 0;
    let okCount = 0;
    const flushPart = () => {
      if (!out.length) return;
      parts.push(A.Extras.zipStore(out));
      out.length = 0;
      partBytes = 0;
    };
    const list = Array.prototype.slice.call(files || []);
    /* 单张处理：返回结果对象，不直接改 out/log，便于并发后按原顺序合并 */
    const processOne = async (file) => {
      const url = URL.createObjectURL(file);
      let doc = null;
      try {
        const img = await U.loadImage(url);
        const base = (file.name || 'image').replace(/\.[^.]+$/, '');
        if (/\.psd$/i.test(file.name || '') && A.PSD) {
          const parsed = await A.PSD.parse(await file.arrayBuffer());
          if (parsed.width * parsed.height > cap) {
            return { skip: true, reason: '超出批量上限', name: file.name || base, w: parsed.width, h: parsed.height };
          }
          doc = new A.Doc(parsed.width, parsed.height, base);
          const layer = A.newRaster(doc, '图像', null);
          layer.ctx.drawImage(parsed.canvas, 0, 0);
          doc.addLayer(layer);
          doc.invalidate();
        } else {
          const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
          if (iw * ih > cap) {
            return { skip: true, reason: '超出批量上限', name: file.name || base, w: iw, h: ih };
          }
          doc = loadImageDoc(img, base);
        }
        doc.sourceType = sourceTypeOf(file, base);
        const diag = explainFilter(doc, flt);
        if (!diag.ok) {
          return {
            skip: true, name: file.name || base, w: doc.width, h: doc.height, failed: diag.failed,
            reason: diag.failed.map((f) => f.label + ' ' + f.want).join('、')
          };
        }
        run(doc, onlyImageSteps);
        const canvas = doc.compositeCanvas();
        const blob = await new Promise((res) => canvas.toBlob(res, fmt, q));
        const outName = base + '.' + ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[fmt] || 'png');
        return { ok: true, name: file.name || base, w: doc.width, h: doc.height, outName, data: new Uint8Array(await blob.arrayBuffer()) };
      } catch (e) {
        const msg = e && e.message ? e.message : String(e);
        return { err: true, name: (file.name || 'image'), error: msg, data: new TextEncoder().encode('处理失败：' + msg) };
      } finally {
        URL.revokeObjectURL(url);
        /* 及时放掉这一张的图层与合成缓存，再让出主线程给进度刷新和 GC */
        if (doc) {
          doc.layers.length = 0;
          doc.comp = null;
          doc._pvCache = null;
        }
        await new Promise((res) => setTimeout(res, 0));
      }
    };
    /* 小并发：默认 2 张同时处理，上限 4，结果按原索引落位后再顺序合并 */
    const conc = Math.max(1, Math.min(4, (opts && opts.concurrency) || 2));
    const results = new Array(list.length);
    let cursor = 0;
    const worker = async () => {
      while (cursor < list.length) {
        const i = cursor++;
        results[i] = await processOne(list[i]);
        if (opts && typeof opts.onProgress === 'function') {
          try { opts.onProgress(results.filter(Boolean).length, list.length, (list[i] && list[i].name) || ''); } catch (e) {}
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(conc, list.length || 1) }, worker));
    for (const r of results) {
      if (!r) continue;
      if (r.skip) {
        log.push({ name: r.name, ok: false, skipped: true, w: r.w, h: r.h, failed: r.failed, reason: r.reason });
        continue;
      }
      if (r.err) {
        out.push({ name: r.name + '.错误.txt', data: r.data });
        log.push({ name: r.name, ok: false, error: r.error });
        continue;
      }
      out.push({ name: r.outName, data: r.data });
      okCount++;
      partBytes += r.data.length + 512;
      if (partBytes >= partCap) flushPart();
      log.push({ name: r.name, ok: true, w: r.w, h: r.h, out: r.outName });
    }
    flushPart();
    state.lastBatch = log;
    return {
      blob: parts[0] || new Blob([], { type: 'application/zip' }),
      blobs: parts,
      parts: parts.length,
      count: okCount,
      log: log
    };
  }
  /* 批量预检：只读文件头估总量，避免跑到一半才发现全是巨图 */
  async function preflight(files, opts) {
    const list = Array.from(files || []);
    const cap = (opts && opts.maxPixels) || maxBatchPixels();
    let total = 0, unknown = 0, over = 0;
    const rows = [];
    for (const f of list) {
      let size = null;
      try {
        const head = await f.slice(0, 4096).arrayBuffer();
        size = U.readImageSize(head);
      } catch (e) {
        size = null;
      }
      const px = size ? size.w * size.h : 0;
      if (!size) unknown++;
      if (px > cap) over++;
      total += px;
      rows.push({ name: f.name, w: size ? size.w : 0, h: size ? size.h : 0, px, over: px > cap, type: size ? size.type : '' });
    }
    return { count: list.length, total, over, unknown, cap, rows };
  }

  /* 预检表格的批量勾选：all 全选、none 全不选、ok 只选未超限 */
  function pickRows(rows, mode) {
    return (rows || []).map((r) => (mode === 'all' ? true : mode === 'none' ? false : !r.over));
  }

  const SKIP_KEY = 'aurora.skips.v1';
  function rememberSkips() {
    if (!state.skips.length) return;
    try {
      const old = JSON.parse(localStorage.getItem(SKIP_KEY) || '[]');
      const add = state.skips.map((s) => ({ at: Date.now(), label: s.label, reason: s.reason }));
      localStorage.setItem(SKIP_KEY, JSON.stringify(add.concat(old).slice(0, 30)));
    } catch (e) {}
  }
  function skipLog() {
    try { return JSON.parse(localStorage.getItem(SKIP_KEY) || '[]'); } catch (e) { return []; }
  }
  function clearSkipLog() {
    try { localStorage.removeItem(SKIP_KEY); } catch (e) {}
  }

  /* 预检结果导出 CSV：逗号/引号/换行都按 RFC4180 转义 */
  function preflightCsv(rows) {
    const esc = (v) => {
      const s = String(v == null ? '' : v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const head = ['文件名', '宽', '高', '像素', 'MP', '类型', '超上限'];
    const body = (rows || []).map((r) => [r.name, r.w, r.h, r.px, (r.px / 1e6).toFixed(2), r.type || '', r.over ? '是' : '否'].map(esc).join(','));
    return '\ufeff' + [head.join(','), ...body].join('\r\n');
  }

  /* 条件：按尺寸 / 文件名筛选是否套用（动作与批量共用）
   * 支持组合：when.all = [...]（全部满足）、when.any = [...]（任一满足）、
   * 以及同层的 mode:'any'（同层叶条件取「或」）。留空的条件视为恒真。 */
  const LEAF_LABELS = {
    minW: '最小宽', minH: '最小高', maxW: '最大宽', maxH: '最大高',
    nameHas: '文件名包含', nameNot: '文件名不含', format: '格式',
    minLayers: '最少图层', maxLayers: '最多图层'
  };

  /* failed 收集时按「条件种类 + 期望值」记录，便于日志说清是哪条筛掉的 */
  function matchLeaf(doc, when, failed) {
    const leaf = [];
    const add = (ok, kind) => {
      leaf.push(ok);
      if (!ok && failed) failed.push({ kind, label: LEAF_LABELS[kind] || kind, want: when[kind] });
    };
    if (when.minW) add(doc.width >= +when.minW, 'minW');
    if (when.minH) add(doc.height >= +when.minH, 'minH');
    if (when.maxW) add(doc.width <= +when.maxW, 'maxW');
    if (when.maxH) add(doc.height <= +when.maxH, 'maxH');
    if (when.nameHas) add(String(doc.name || '').indexOf(when.nameHas) >= 0, 'nameHas');
    if (when.nameNot) add(String(doc.name || '').indexOf(when.nameNot) < 0, 'nameNot');
    if (when.format) {
      const m = /\.([a-z0-9]+)$/i.exec(String(doc.name || ''));
      const ext = m ? m[1].toLowerCase() : '';
      const sniff = String(doc.sourceType || '').toLowerCase();
      const got = sniff || ext;
      const want = String(when.format).toLowerCase().replace(/^\./, '');
      add(want === 'jpg' ? (got === 'jpg' || got === 'jpeg') : got === want, 'format');
    }
    if (when.minLayers) add((doc.layers || []).length >= +when.minLayers, 'minLayers');
    if (when.maxLayers) add((doc.layers || []).length <= +when.maxLayers, 'maxLayers');
    if (!leaf.length) return true;
    return when.mode === 'any' ? leaf.some(Boolean) : leaf.every(Boolean);
  }
  function matchDoc(doc, when, failed) {
    if (!doc || !when) return true;
    if (Array.isArray(when)) return when.every((w) => matchDoc(doc, w, failed));
    if (Array.isArray(when.all) && !when.all.every((w) => matchDoc(doc, w, failed))) return false;
    if (Array.isArray(when.any) && when.any.length && !when.any.some((w) => matchDoc(doc, w, failed))) return false;
    return matchLeaf(doc, when, failed);
  }
  /* 诊断用：返回是否放行 + 没通过的那些条件（不做短路，把所有不满足的都列出来） */
  function explainFilter(doc, when) {
    const failed = [];
    const walk = (w) => {
      if (!w || typeof w !== 'object') return;
      if (Array.isArray(w)) { w.forEach(walk); return; }
      if (Array.isArray(w.all)) w.all.forEach(walk);
      if (Array.isArray(w.any)) w.any.forEach(walk);
      matchLeaf(doc, w, failed);
    };
    walk(when);
    return { ok: matchDoc(doc, when), failed };
  }

  load();
  A.Actions = {
    get recording() { return state.recording; },
    get steps() { return state.steps; },
    start, stop, cancel, record, save, remove, get, rename,
    saveFilter, removeFilter, getFilter, composeFilter,
    filters: () => state.filters.slice(),
    sourceTypeOf,
    library: () => state.library.slice(),
    applyStep, run, label, batch, exportStep, matchDoc, explainFilter, maxBatchPixels, preflight, pickRows, preflightCsv, skipLog, clearSkipLog,
    get skips() { return state.skips.slice(); },
  };
})();
