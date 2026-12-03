/* Aurora — 功能中心：把 PS 要订阅/插件才能做的事，做成免费一键工具 */
(function (global) {
  'use strict';
  const A = global.Aurora, U = A.util;
  const E = A.Extras = {};
  const wait = (ms) => new Promise((r) => setTimeout(r, ms || 30));
  const toast = (m, k) => A.bus.emit('toast', m, k);

  function doc() { return A.State.activeDoc(); }
  function comp() { const d = doc(); return d ? d.compositeCanvas() : null; }
  function newDocFrom(canvas, name) {
    const d = new A.Doc(canvas.width, canvas.height, name || '未命名');
    const l = A.newRaster(d, '图片');
    l.ctx.drawImage(canvas, 0, 0);
    l.markDirty();
    d.addLayer(l);
    A.State.addDoc(d);
    return d;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function mount(title, html, setup) {
    const el = document.getElementById('extras');
    el.innerHTML = '<div class="drawer-head"><span>' + title + '</span><b class="x" data-x="close">✕</b></div>'
      + '<div class="drawer-body">' + html + '</div>';
    el.hidden = false;
    el.querySelector('[data-x="close"]').onclick = E.close;
    if (setup) requestAnimationFrame(() => {
      /* 面板可能在这一帧之前就被关掉了（用户点 ✕ 很快），此时 body 不存在，直接跳过 */
      const body = el.querySelector('.drawer-body');
      if (!body || el.hidden) return;
      try { setup(body); } catch (err) { console.warn('[extras] 面板初始化失败：' + title, err); }
    });
    return el;
  }
  E.close = function () {
    const el = document.getElementById('extras');
    if (!el) return;
    if (el._cleanup) { try { el._cleanup(); } catch (e) {} el._cleanup = null; }
    el.hidden = true;
    el.innerHTML = '';
  };
  A.Extras.zipStore = zipStore;

  /* ---------------- 文件与打包 ---------------- */
  function canvasBytes(canvas, type, q) {
    return new Promise((resolve) => {
      canvas.toBlob(async (b) => resolve(new Uint8Array(await b.arrayBuffer())), type || 'image/png', q);
    });
  }
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(buf) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function zipStore(files) {
    const enc = new TextEncoder();
    const parts = [], central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name);
      const crc = crc32(f.data);
      const lh = new Uint8Array(30 + name.length);
      const dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(6, 0x0800, true);
      dv.setUint16(8, 0, true);
      dv.setUint16(10, 0, true);
      dv.setUint16(12, 0x21, true);
      dv.setUint32(14, crc, true);
      dv.setUint32(18, f.data.length, true);
      dv.setUint32(22, f.data.length, true);
      dv.setUint16(26, name.length, true);
      dv.setUint16(28, 0, true);
      lh.set(name, 30);
      parts.push(lh, f.data);
      const ch = new Uint8Array(46 + name.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0x21, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, f.data.length, true);
      cv.setUint32(24, f.data.length, true);
      cv.setUint16(28, name.length, true);
      cv.setUint32(42, offset, true);
      ch.set(name, 46);
      central.push(ch);
      offset += lh.length + f.data.length;
    }
    const cdSize = central.reduce((n, c) => n + c.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    return new Blob([...parts, ...central, eocd], { type: 'application/zip' });
  }
  function pickFiles(multi, onFiles) {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.multiple = !!multi;
    inp.onchange = async () => {
      const list = Array.from(inp.files || []);
      const out = [];
      for (const f of list) {
        try {
          const img = await U.loadImage(URL.createObjectURL(f));
          out.push({ name: f.name.replace(/\.[^.]+$/, ''), img });
        } catch (e) { toast('无法读取：' + f.name, 'warn'); }
      }
      onFiles(out);
    };
    inp.click();
  }
  function imgCanvas(img, maxDim) {
    let w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    if (maxDim && Math.max(w, h) > maxDim) {
      const k = maxDim / Math.max(w, h);
      w = Math.round(w * k); h = Math.round(h * k);
    }
    const c = U.canvas(w, h);
    const x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(img, 0, 0, w, h);
    return c;
  }
  function fileListHtml(id) {
    return '<div class="filelist" id="' + id + '"><div class="hint">还没有选择图片</div></div>';
  }
  function renderFileList(el, files) {
    if (!files.length) { el.innerHTML = '<div class="hint">还没有选择图片</div>'; return; }
    el.innerHTML = files.map((f, i) => '<div class="f"><span>' + f.name + '</span><b class="rm" data-i="' + i + '">✕</b></div>').join('');
    el.querySelectorAll('.rm').forEach((b) => {
      b.onclick = () => { files.splice(+b.dataset.i, 1); renderFileList(el, files); };
    });
  }
  function checkerStyle(el) {
    el.style.backgroundImage = 'linear-gradient(45deg,#2a2a2a 25%,transparent 25%),linear-gradient(-45deg,#2a2a2a 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#2a2a2a 75%),linear-gradient(-45deg,transparent 75%,#2a2a2a 75%)';
    el.style.backgroundSize = '16px 16px';
    el.style.backgroundPosition = '0 0,0 8px,8px -8px,-8px 0';
    el.style.backgroundColor = '#1e1e1e';
  }

  /* ---------------- 抠图核心（纯色背景） ---------------- */
  function bgMask(canvas, tol, feather, shrink) {
    const w = canvas.width, h = canvas.height;
    const data = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    const keep = new Uint8Array(w * h).fill(1);
    const seen = new Uint8Array(w * h);
    const stack = new Int32Array(Math.min(w * h, 1 << 22));
    const seeds = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]];
    for (const [sx, sy] of seeds) {
      const p0 = sy * w + sx;
      if (seen[p0]) continue;
      const i0 = p0 * 4;
      const r = data[i0], g = data[i0 + 1], b = data[i0 + 2], a = data[i0 + 3];
      let sp = 0;
      stack[sp++] = p0; seen[p0] = 1;
      while (sp > 0) {
        const p = stack[--sp], i = p * 4;
        const dr = Math.abs(data[i] - r), dg = Math.abs(data[i + 1] - g), db = Math.abs(data[i + 2] - b), da = Math.abs(data[i + 3] - a);
        if (dr > tol || dg > tol || db > tol || da > tol + 8) continue;
        keep[p] = 0;
        const x = p % w, y = (p / w) | 0;
        if (x > 0 && !seen[p - 1]) { seen[p - 1] = 1; if (sp < stack.length) stack[sp++] = p - 1; }
        if (x < w - 1 && !seen[p + 1]) { seen[p + 1] = 1; if (sp < stack.length) stack[sp++] = p + 1; }
        if (y > 0 && !seen[p - w]) { seen[p - w] = 1; if (sp < stack.length) stack[sp++] = p - w; }
        if (y < h - 1 && !seen[p + w]) { seen[p + w] = 1; if (sp < stack.length) stack[sp++] = p + w; }
      }
    }
    for (let k = 0; k < (shrink || 0); k++) {
      const cp = keep.slice();
      for (let p = 0; p < cp.length; p++) {
        if (!cp[p]) continue;
        const x = p % w, y = (p / w) | 0;
        if ((x > 0 && !cp[p - 1]) || (x < w - 1 && !cp[p + 1]) || (y > 0 && !cp[p - w]) || (y < h - 1 && !cp[p + w])) keep[p] = 0;
      }
    }
    const out = new ImageData(w, h), od = out.data;
    for (let p = 0; p < keep.length; p++) {
      const i = p * 4;
      od[i] = od[i + 1] = od[i + 2] = 255;
      od[i + 3] = keep[p] ? 255 : 0;
    }
    const mc = U.canvas(w, h);
    mc.getContext('2d').putImageData(out, 0, 0);
    if (feather > 0) {
      const c2 = U.canvas(w, h), x2 = c2.getContext('2d');
      x2.filter = 'blur(' + feather + 'px)';
      x2.drawImage(mc, 0, 0);
      return c2;
    }
    return mc;
  }
  function applyMask(src, mask) {
    const c = U.copyCanvas(src);
    const x = c.getContext('2d');
    x.globalCompositeOperation = 'destination-in';
    x.drawImage(mask, 0, 0);
    return c;
  }
  function cutout(src, tol, feather, shrink) {
    return applyMask(src, bgMask(src, tol, feather, shrink));
  }

  /* ================= 动作录制与批处理 ================= */
  function actionsPanel() {
    let picked = [];
    const html = '<div class="drawer-note">录制会把「调整、滤镜、图像大小、旋转、一键增强」记成步骤。保存后可回放到当前图片，或对多张图片批量套用并打包下载；批量也支持 PSD 栅格。</div>'
      + '<div class="fx-block"><div class="fx-row"><b>录制</b><span data-rec>未开始</span></div>'
      + '<div class="row"><button class="primary" data-toggle>● 开始录制</button><input data-name placeholder="动作名称（如：商品图标准化）" style="flex:1"></div>'
      + '<div class="hint" data-steps style="margin-top:8px">还没有步骤。开始录制后，去菜单里做调整/滤镜/图像大小即可。</div></div>'
      + '<h4 class="sec">已保存的动作</h4><div data-lib class="hint">还没有保存的动作。</div>'
      + '<h4 class="sec">批量套用</h4>'
      + '<div class="fx-block"><div class="row"><select data-act style="flex:1"></select></div>'
      + '<div class="row"><select data-fmt><option value="image/jpeg">JPG</option><option value="image/png">PNG</option><option value="image/webp">WebP</option></select>'
      + '<input data-q type="number" min="1" max="100" value="92" title="JPG/WebP 质量" style="width:64px">'
      + '<button data-batch>选择图片批量处理</button></div>'
      + '<div class="hint">条件（可加多行，行间关系由右侧决定）</div><div data-rules></div>'      + '<div class="row"><button data-addrule>+ 条件</button><button data-addgroup>+ 组</button>'
      + '<select data-mode title="多个条件如何组合"><option value="all">同时满足</option><option value="any">任一满足</option></select></div>'
      + '<div class="row"><span class="hint">模板</span><select data-filters style="flex:1"><option value="">条件模板…</option></select>'
      + '<button data-saveflt>存为模板</button><button data-delflt>删除模板</button></div>'
      + '<div class="hint">任一满足时，任意一条成立就处理；都不填则全部处理。</div>'
      + '<div data-pre style="margin-top:6px"></div>'
      + '<div class="hint" data-progress></div><div data-log class="hint" style="margin-top:6px"></div>'
      + '<h4 class="sec">最近的跳过记录</h4><div data-skiplog class="hint"></div>'
      + '<div class="row"><button data-clearskip>清空跳过记录</button></div></div>';
    mount('动作与批处理', html, (body) => {
      const $ = (s) => body.querySelector(s);
      const recEl = $('[data-rec]'), stepsEl = $('[data-steps]'), libEl = $('[data-lib]'), actEl = $('[data-act]');
      const toggleBtn = $('[data-toggle]'), nameInput = $('[data-name]');
      const refresh = () => {
        const on = A.Actions.recording;
        recEl.textContent = on ? '录制中 · ' + A.Actions.steps.length + ' 步' : '未开始';
        recEl.style.color = on ? '#ff6b6b' : '';
        toggleBtn.textContent = on ? '■ 停止并保存' : '● 开始录制';
        toggleBtn.classList.toggle('accent', on);
        stepsEl.innerHTML = A.Actions.steps.length
          ? A.Actions.steps.map((s, i) => '<div>' + (i + 1) + '. ' + A.Actions.label(s) + '</div>').join('')
          : '还没有步骤。开始录制后，去菜单里做调整/滤镜/图像大小即可。';
        const lib = A.Actions.library();
        libEl.className = lib.length ? 'filelist' : 'hint';
        libEl.innerHTML = lib.length ? lib.map((a) =>
          '<div class="f" data-id="' + a.id + '"><b>' + a.name + '</b><small>' + a.steps.length + ' 步</small>'
          + '<button data-run="' + a.id + '">套用到当前图</button><button data-embed="' + a.id + '">加到当前动作</button><button class="rm" data-del="' + a.id + '">删除</button></div>'
        ).join('') : '还没有保存的动作。';
        const cur = actEl.value;
        actEl.innerHTML = '<option value="">选择动作…</option>' + lib.map((a) => '<option value="' + a.id + '">' + a.name + '（' + a.steps.length + ' 步）</option>').join('');
        if (lib.some((a) => a.id === cur)) actEl.value = cur;
        libEl.querySelectorAll('[data-run]').forEach((b) => { b.onclick = () => applyToCurrent(b.dataset.run); });
        libEl.querySelectorAll('[data-embed]').forEach((b) => {
          b.onclick = () => {
            const a = A.Actions.get(b.dataset.embed);
            if (!a) return;
            if (!A.Actions.recording) { toast('先开始录制，再把动作嵌进去', 'warn'); return; }
            A.Actions.record({ t: 'action', ref: a.id, name: a.name });
            refresh();
            A.bus.emit('toast', '已把「' + a.name + '」作为一步加入当前动作', 'ok');
          };
        });
        libEl.querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => { A.Actions.remove(b.dataset.del); refresh(); }; });
      };
      function applyToCurrent(id) {
        const a = A.Actions.get(id), d = doc();
        if (!a || !d) { toast('先打开一张图片', 'warn'); return; }
        const n = A.Actions.run(d, a.steps);
        A.bus.emit('toast', '已套用「' + a.name + '」' + n + ' 步' + (A.Actions.skips.length ? '，按条件跳过 ' + A.Actions.skips.length + ' 步' : ''), 'ok');
        d.invalidate();
      }
      toggleBtn.onclick = () => {
        if (A.Actions.recording) {
          const name = (nameInput.value || '').trim() || ('动作 ' + new Date().toLocaleTimeString());
          A.Actions.stop(name);
          nameInput.value = '';
          toast('已保存动作：' + name, 'ok');
        } else {
          A.Actions.start();
        }
        refresh();
      };
      const paintSkips = () => {
        const el = $('[data-skiplog]');
        const rows = A.Actions.skipLog ? A.Actions.skipLog() : [];
        el.innerHTML = rows.length
          ? rows.slice(0, 8).map((s) => '<div>' + new Date(s.at).toLocaleString() + ' · ' + esc(s.label) + '（' + esc(s.reason) + '）</div>').join('')
          : '还没有跳过记录。';
      };
      $('[data-clearskip]').onclick = () => { A.Actions.clearSkipLog(); paintSkips(); toast('已清空跳过记录', 'ok'); };
      paintSkips();
      $('[data-batch]').onclick = () => {
        const id = actEl.value;
        const a = A.Actions.get(id);
        if (!a) { toast('先选择一个动作', 'warn'); return; }
        const inp = document.createElement('input');
        inp.type = 'file'; inp.accept = 'image/*,.psd'; inp.multiple = true;
        inp.onchange = async () => {
          const files = Array.from(inp.files || []);
          if (!files.length) return;
          const prog = $('[data-progress]');
          const preEl = $('[data-pre]');
          prog.textContent = '预检中… ' + files.length + ' 个文件';
          const pre = await A.Actions.preflight(files, {});
          const mp = (pre.total / 1e6).toFixed(1);
          prog.textContent = '预检：' + pre.count + ' 个文件 · 合计 ' + mp + ' MP' +
            (pre.over ? ' · 超上限 ' + pre.over + ' 个' : '') +
            (pre.unknown ? ' · ' + pre.unknown + ' 个尺寸未知' : '') + '。勾选要处理的文件后点「开始」。';
          /* 预检表格：可排序、可批量勾选、超上限默认不勾 */
          let byMp = false;
          let showAll = false;
          let picks = A.Actions.pickRows(pre.rows, 'ok');
          const order = () => {
            const idx = pre.rows.map((r, i) => i);
            return byMp ? idx.sort((a, b) => pre.rows[b].px - pre.rows[a].px) : idx;
          };
          const countSel = () => picks.filter(Boolean).length;
          const renderPre = () => {
            const all = order();
            const rows = showAll ? all : all.slice(0, 200);
            preEl.innerHTML = '<div class="hint">共 ' + pre.count + ' 张，取消勾选可跳过（超上限默认不选）' +
              (all.length > rows.length ? '；只显示前 ' + rows.length + ' 张' : '') + '</div>' +
              '<div class="row"><button data-pick="all">全选</button><button data-pick="none">全不选</button>' +
              '<button data-pick="ok">只选未超限</button><button data-sort>' + (byMp ? '按原顺序' : '按像素排序') + '</button>' +
              (all.length > 200 ? '<button data-showall>' + (showAll ? '收起' : '显示全部') + '</button>' : '') +
              '<button data-csv>导出 CSV</button></div>' +
              rows.map((i) => {
                const r = pre.rows[i];
                return '<label style="display:flex;gap:6px;align-items:center;font-size:12px;color:#c8cede">' +
                  '<input type="checkbox" data-pre-i="' + i + '"' + (picks[i] ? ' checked' : '') + '>' +
                  '<span>' + esc(r.name) + '</span>' +
                  '<span style="margin-left:auto;color:' + (r.over ? '#ff8a80' : '#8a93a6') + '">' +
                  (r.px ? r.w + '×' + r.h + ' · ' + (r.px / 1e6).toFixed(1) + 'MP' : '尺寸未知') +
                  (r.over ? ' · 超上限' : '') + '</span></label>';
              }).join('') +
              '<div class="row"><button data-go>开始处理（' + countSel() + ' 张）</button>' +
              '<button data-clearpre>清空</button></div>';
            preEl.querySelectorAll('[data-pick]').forEach((b) => {
              b.onclick = () => { picks = A.Actions.pickRows(pre.rows, b.dataset.pick); renderPre(); };
            });
            preEl.querySelector('[data-sort]').onclick = () => { byMp = !byMp; renderPre(); };
            const showBtn = preEl.querySelector('[data-showall]');
            if (showBtn) showBtn.onclick = () => { showAll = !showAll; renderPre(); };
            preEl.querySelector('[data-csv]').onclick = () => {
              const csv = A.Actions.preflightCsv(pre.rows);
              U.download('Aurora_预检_' + Date.now() + '.csv', new Blob([csv], { type: 'text/csv;charset=utf-8' }));
              toast('预检结果已导出 CSV', 'ok');
            };
            preEl.querySelectorAll('[data-pre-i]').forEach((cb) => {
              cb.onchange = () => { picks[+cb.dataset.preI] = cb.checked; renderPre(); };
            });
            preEl.querySelector('[data-clearpre]').onclick = () => { preEl.innerHTML = ''; prog.textContent = ''; };
            preEl.querySelector('[data-go]').onclick = () => {
              const sel = pre.rows.map((r, i) => (picks[i] ? files[i] : null)).filter(Boolean);
              if (!sel.length) { toast('没有勾选任何文件', 'warn'); return; }
              preEl.innerHTML = '';
              runBatch(sel);
            };
          };
          renderPre();
        };
        const runBatch = async (files) => {
          const prog = $('[data-progress]');
          prog.textContent = '处理中… 0 / ' + files.length;
          try {
            const fmt = $('[data-fmt]').value;
            const q = Math.max(1, Math.min(100, parseInt($('[data-q]').value, 10) || 92)) / 100;
            const modeEl = $('[data-mode]');
            const filter = A.Actions.composeFilter(rules, modeEl ? modeEl.value : 'all');
            const res = await A.Actions.batch(files, a.steps, {
              format: fmt, quality: q, filter,
              onProgress: (done, total, name) => { prog.textContent = '处理中… ' + done + ' / ' + total + (name ? ' · ' + name : ''); }
            });
            const blobs = res.blobs && res.blobs.length ? res.blobs : [res.blob];
            blobs.forEach((b, i) => {
              const tail = blobs.length > 1 ? '_part' + (i + 1) : '';
              setTimeout(() => U.download('Aurora_批量_' + Date.now() + tail + '.zip', b), i * 400);
            });
            const skipped = (res.log || []).filter((x) => x.skipped).length;
            prog.textContent = '完成：' + res.count + ' 个文件' + (blobs.length > 1 ? '，分 ' + blobs.length + ' 个 ZIP 下载' : '已打包下载') + (skipped ? '，按条件跳过 ' + skipped + ' 个' : '') + '。';
            const logEl = $('[data-log]');
            if (logEl && res.log) {
              logEl.innerHTML = res.log.slice(0, 40).map((x) =>
                '<div>' + (x.skipped ? '⏭ ' : (x.ok ? '✅ ' : '❌ ')) + esc(x.name) +
                (x.skipped ? '（' + x.w + '×' + x.h + '，' + (x.reason || '不满足条件') + '）' : (x.error ? '（' + esc(x.error) + '）' : '（' + x.w + '×' + x.h + '）')) + '</div>').join('');
            }
            toast(blobs.length > 1 ? '批量完成，分 ' + blobs.length + ' 个 ZIP 下载' : '批量完成，已下载 ZIP', 'ok');
          } catch (e) {
            prog.textContent = '失败：' + (e && e.message ? e.message : e);
            toast('批量处理失败', 'err');
          }
        };
        inp.click();      };

      /* 条件规则行：一行一条，存模板时整体转成 matchDoc 结构 */
      const rulesEl = $('[data-rules]');
      let rules = [];
      const RULE_KINDS = [
        ['minW', '最小宽'], ['minH', '最小高'], ['maxW', '最大宽'], ['maxH', '最大高'],
        ['nameHas', '文件名包含'], ['nameNot', '文件名不含'], ['format', '格式'],
        ['minLayers', '最少图层'], ['maxLayers', '最多图层']
      ];
      const isTextKind = (k) => k === 'nameHas' || k === 'nameNot' || k === 'format';
      /* 行 = 叶条件 {kind,value} 或子组 {group:'all'|'any', rows:[...]}；子组可再嵌套 */
      const paintRows = (container, list) => {
        container.innerHTML = '';
        list.forEach((r, i) => {
          const row = document.createElement('div');
          row.className = 'row';
          if (r.group) {
            row.style.borderLeft = '2px solid #3a4258';
            row.style.paddingLeft = '6px';
            row.style.flexWrap = 'wrap';
            const tag = document.createElement('span');
            tag.className = 'hint';
            tag.textContent = '组内';
            const gm = document.createElement('select');
            gm.innerHTML = '<option value="all">全部满足</option><option value="any">任一满足</option>';
            gm.value = r.group;
            gm.onchange = () => { r.group = gm.value; };
            const sub = document.createElement('div');
            sub.style.flexBasis = '100%';
            sub.style.display = 'flex';
            sub.style.flexDirection = 'column';
            sub.style.gap = '6px';
            const addSub = document.createElement('button');
            addSub.textContent = '+ 组内条件';
            addSub.onclick = () => { r.rows.push({ kind: 'minW', value: '' }); paintRules(); };
            const del = document.createElement('button');
            del.textContent = '✕';
            del.onclick = () => { list.splice(i, 1); paintRules(); };
            row.appendChild(tag); row.appendChild(gm); row.appendChild(addSub); row.appendChild(del);
            row.appendChild(sub);
            container.appendChild(row);
            paintRows(sub, r.rows);
            return;
          }
          const sel = document.createElement('select');
          RULE_KINDS.forEach(([k, txt]) => {
            const o = document.createElement('option');
            o.value = k; o.textContent = txt;
            if (k === r.kind) o.selected = true;
            sel.appendChild(o);
          });
          const inp = document.createElement('input');
          inp.value = r.value === undefined ? '' : r.value;
          inp.placeholder = isTextKind(r.kind) ? (r.kind === 'format' ? 'png / jpg / webp' : '文本') : '数值';
          inp.style.flex = '1';
          inp.oninput = () => { r.value = inp.value; };
          sel.onchange = () => { list[i] = { kind: sel.value, value: '' }; paintRules(); };
          const del = document.createElement('button');
          del.textContent = '✕';
          del.onclick = () => { list.splice(i, 1); paintRules(); };
          row.appendChild(sel); row.appendChild(inp); row.appendChild(del);
          container.appendChild(row);
        });
        if (!list.length) container.innerHTML = '<div class="hint">（空）</div>';
      };
      const paintRules = () => {
        paintRows(rulesEl, rules);
        if (!rules.length) rulesEl.innerHTML = '<div class="hint">还没有条件，全部文件都会处理。</div>';
      };
      const whenToRows = (when) => {
        const push = (o) => {
          if (!o || typeof o !== 'object') return [];
          if (Array.isArray(o.all) || Array.isArray(o.any)) {
            const key = Array.isArray(o.any) ? 'any' : 'all';
            return [{ group: key, rows: (o[key] || []).reduce((acc, sub) => acc.concat(push(sub)), []) }];
          }
          const rows = [];
          Object.keys(o).forEach((k) => {
            if (k === 'mode') return;
            rows.push({ kind: k, value: o[k] });
          });
          return rows;
        };
        return push(when);
      };
      $('[data-addrule]').onclick = () => { rules.push({ kind: 'minW', value: '' }); paintRules(); };
      $('[data-addgroup]').onclick = () => { rules.push({ group: 'any', rows: [{ kind: 'minW', value: '' }] }); paintRules(); };
      $('[data-mode]').onchange = () => { if ($('[data-filters]')) $('[data-filters]').value = ''; };
      paintRules();

      /* 条件模板：把当前条件行存下来复用 */
      const fltSel = $('[data-filters]');
      const paintFilters = () => {
        const fs = A.Actions.filters();
        const cur = fltSel.value;
        fltSel.innerHTML = '<option value="">条件模板…</option>' + fs.map((f) => '<option value="' + f.id + '">' + esc(f.name) + '</option>').join('');
        if (fs.some((f) => f.id === cur)) fltSel.value = cur;
      };
      const readFilter = () => A.Actions.composeFilter(rules, ($('[data-mode]') || {}).value || 'all');
      fltSel.onchange = () => {
        const f = A.Actions.getFilter(fltSel.value);
        if (!f) return;
        const w = f.when || {};
        rules = whenToRows(w);
        if ($('[data-mode]')) $('[data-mode]').value = w.mode === 'any' ? 'any' : 'all';
        paintRules();
        toast('已载入条件模板「' + f.name + '」', 'ok');
      };
      $('[data-saveflt]').onclick = () => {
        const name = (prompt('条件模板名称', '小图批量') || '').trim() || '未命名条件';
        const f = A.Actions.saveFilter(name, readFilter());
        paintFilters();
        if (f) { fltSel.value = f.id; toast('已保存条件模板「' + f.name + '」', 'ok'); }
      };
      $('[data-delflt]').onclick = () => {
        if (!fltSel.value) { toast('先选一个模板', 'warn'); return; }
        A.Actions.removeFilter(fltSel.value);
        paintFilters();
      };
      paintFilters();
      refresh();
      const off = A.bus.on('actions', refresh);
      body.closest('#extras')._cleanup = () => { if (off) off(); };
    });
  }

  /* ================= 功能中心首页 ================= */
  E.open = function (kind) {
    switch (kind) {
      case 'center': return center();
      case 'idphoto': return idPhoto();
      case 'grid': return gridPanel();
      case 'long': return longPanel();
      case 'batch': return batchPanel();
      case 'cutout': return cutoutPanel();
      case 'white': return whitePanel();
      case 'compress': return compressPanel();
      case 'social': return socialPanel();
      case 'upscale': return upscalePanel();
      case 'round': return roundPanel();
      case 'shortcuts': return shortcutsPanel();
      case 'actions': return actionsPanel();
      case 'scripts': return scriptsPanel();
      case 'about': return aboutPanel();
      case 'enhance': return enhancePanel();
      default: return center();
    }
  };
  function center() {
    const cards = [
      ['idphoto', '📷', '证件照', '一键换底色 + 排版'],
      ['cutout', '✂️', '智能抠图', '纯色背景秒去'],
      ['grid', '🧩', '九宫格切图', '朋友圈/小红书'],
      ['long', '🧵', '长图拼接', '聊天记录/文章'],
      ['batch', '💧', '批量水印', '一次处理一批'],
      ['white', '🛍️', '电商白底图', '800×800 主图'],
      ['compress', '🗜️', '压缩到指定大小', '报名/上传限制'],
      ['social', '📱', '社交平台尺寸', '一张图全平台'],
      ['upscale', '🔍', '2× 放大', '本地重采样+锐化'],
      ['round', '🎯', '圆角图标', 'App/店铺头像'],
      ['enhance', '✨', '一键增强', '自动色阶+锐化'],
      ['actions', '🎬', '动作与批处理', '录一次，批量套用'],
      ['scripts', '🧩', '脚本与插件', '几行 JS 扩展它'],
      ['shortcuts', '⌨️', '快捷键', '像 PS 一样操作'],
      ['about', 'ℹ️', '关于 Aurora', '功能对照与路线图']
    ];
    mount('功能中心', '<div class="xgrid">' + cards.map((c) =>
      '<button type="button" class="xcard" data-open="' + c[0] + '"><i class="xi">' + c[1] + '</i><b>' + c[2] + '</b><small>' + c[3] + '</small></button>'
    ).join('') + '</div><div class="drawer-note">全部功能免费、无需登录、不联网。图片只在你自己的浏览器里处理，不会上传到任何服务器。</div>', (body) => {
      body.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => E.open(b.dataset.open); });
    });
  }

  /* ================= 证件照 ================= */
  const ID_SIZES = [
    { id: 'one', name: '一寸 25×35mm', w: 295, h: 413 },
    { id: 'one_s', name: '小一寸 22×32mm', w: 260, h: 378 },
    { id: 'two', name: '二寸 35×49mm', w: 413, h: 579 },
    { id: 'two_s', name: '小二寸 35×45mm', w: 413, h: 531 },
    { id: 'one_l', name: '大一寸 33×48mm', w: 390, h: 567 },
    { id: 'social', name: '社保/医保 26×32mm', w: 358, h: 441 },
    { id: 'visa', name: '签证 51×51mm', w: 600, h: 600 },
    { id: 'driver', name: '驾照 22×32mm', w: 260, h: 378 }
  ];
  function idPhoto() {
    const html = ''
      + '<div class="form">'
      + '<label>尺寸</label><select id="ipSize">' + ID_SIZES.map((s) => '<option value="' + s.id + '">' + s.name + '</option>').join('') + '</select>'
      + '<label>底色</label><div class="swatches" id="ipBg">'
      + '<b class="sw on" data-c="#ffffff" style="background:#fff" title="白"></b>'
      + '<b class="sw" data-c="#2f6bd8" style="background:#2f6bd8" title="蓝"></b>'
      + '<b class="sw" data-c="#d9001b" style="background:#d9001b" title="红"></b>'
      + '<b class="sw" data-c="grad" style="background:linear-gradient(#f4f6f9,#c3ccd8)" title="渐变灰"></b>'
      + '</div>'
      + '<label>抠图容差</label><input type="range" id="ipTol" min="6" max="120" value="42"><span class="hint" id="ipTolV">42</span>'
      + '<label>边缘收缩</label><input type="range" id="ipShrink" min="0" max="6" value="1"><span class="hint" id="ipShrinkV">1px</span>'
      + '<label>输出</label><label class="inline"><input type="checkbox" id="ipSheet"> 5 寸相纸排版（8 张）</label>'
      + '</div>'
      + '<div class="pv-wrap" id="ipPv" style="margin-top:10px;min-height:200px"><span class="hint">点“生成预览”</span></div>'
      + '<div class="row"><button type="button" class="primary" id="ipGo">生成预览</button><button type="button" id="ipDoc" disabled>在新文档打开</button><button type="button" id="ipDown" disabled>下载 JPG</button></div>'
      + '<div class="drawer-note">先用手机/相机拍一张纯色背景的半身照，抠图容差越小白边越少；边缘收缩 1–2px 可去掉背景色描边。</div>';
    mount('证件照制作', html, (body) => {
      let bg = '#ffffff';
      let out = null;
      body.querySelectorAll('#ipBg .sw').forEach((b) => {
        b.onclick = () => {
          body.querySelectorAll('#ipBg .sw').forEach((x) => x.classList.remove('on'));
          b.classList.add('on'); bg = b.dataset.c;
        };
      });
      const tol = body.querySelector('#ipTol'), tolV = body.querySelector('#ipTolV');
      tol.oninput = () => { tolV.textContent = tol.value; };
      const shrink = body.querySelector('#ipShrink'), shrinkV = body.querySelector('#ipShrinkV');
      shrink.oninput = () => { shrinkV.textContent = shrink.value + 'px'; };
      body.querySelector('#ipGo').onclick = async (ev) => {
        const src = comp();
        if (!src) { toast('先打开一张照片', 'warn'); return; }
        const btn = ev.target; btn.disabled = true; btn.textContent = '处理中…';
        await wait(20);
        const cfg = ID_SIZES.find((s) => s.id === body.querySelector('#ipSize').value) || ID_SIZES[0];
        const cut = cutout(src, +tol.value, 1.2, +shrink.value);
        const b = U.alphaBounds(cut);
        if (!b) { toast('没有识别到主体，试着调大容差', 'warn'); btn.disabled = false; btn.textContent = '生成预览'; return; }
        const W = cfg.w, H = cfg.h;
        const c = U.canvas(W, H), x = c.getContext('2d');
        if (bg === 'grad') {
          const g = x.createLinearGradient(0, 0, 0, H);
          g.addColorStop(0, '#f6f8fb'); g.addColorStop(1, '#bfc9d6');
          x.fillStyle = g;
        } else x.fillStyle = bg;
        x.fillRect(0, 0, W, H);
        const scale = Math.min((W * 0.92) / b.w, (H * 0.9) / b.h);
        const dw = b.w * scale, dh = b.h * scale;
        x.imageSmoothingQuality = 'high';
        x.drawImage(cut, b.x, b.y, b.w, b.h, (W - dw) / 2, H - dh - H * 0.02, dw, dh);
        out = c;
        const pv = body.querySelector('#ipPv');
        pv.innerHTML = '';
        const show = c;
        if (body.querySelector('#ipSheet').checked) {
          const sheet = U.canvas(1050, 1500), sx = sheet.getContext('2d');
          sx.fillStyle = '#fff'; sx.fillRect(0, 0, 1050, 1500);
          const cols = W > H * 0.9 ? 2 : 2, rows = 4;
          const gap = 18;
          for (let r = 0; r < rows; r++) for (let cc = 0; cc < cols; cc++) {
            const px = (cc + 1) * gap + cc * W + (1050 - cols * W - (cols + 1) * gap) / 2;
            const py = (r + 1) * gap + r * H;
            sx.drawImage(c, px, py);
            sx.strokeStyle = '#d8d8d8'; sx.lineWidth = 1;
            sx.strokeRect(px + .5, py + .5, W, H);
          }
          pv.appendChild(sheet);
          out = sheet;
        } else pv.appendChild(show);
        const cv = pv.querySelector('canvas');
        cv.style.maxHeight = '300px'; cv.style.maxWidth = '100%';
        btn.disabled = false; btn.textContent = '重新生成';
        body.querySelector('#ipDoc').disabled = false;
        body.querySelector('#ipDown').disabled = false;
        toast('已生成 ' + W + '×' + H + '（300dpi 像素尺寸）', 'ok');
      };
      body.querySelector('#ipDoc').onclick = () => { if (out) { newDocFrom(out, '证件照'); toast('已在新文档打开', 'ok'); } };
      body.querySelector('#ipDown').onclick = () => { if (out) U.downloadCanvas('证件照_' + Date.now() + '.jpg', out, 'image/jpeg', 0.95); };
    });
  }

  /* ================= 智能抠图 ================= */
  function cutoutPanel() {
    const html = ''
      + '<div class="form">'
      + '<label>容差</label><input type="range" id="coTol" min="6" max="140" value="46"><span class="hint" id="coTolV">46</span>'
      + '<label>羽化</label><input type="range" id="coFth" min="0" max="8" step="0.5" value="1"><span class="hint" id="coFthV">1px</span>'
      + '<label>收缩</label><input type="range" id="coShr" min="0" max="8" value="1"><span class="hint" id="coShrV">1px</span>'
      + '</div>'
      + '<div class="pv-wrap" id="coPv" style="margin-top:10px;min-height:200px"><span class="hint">点“预览抠图”</span></div>'
      + '<div class="row"><button type="button" class="primary" id="coGo">预览抠图</button><button type="button" id="coAI">AI 抠图（本地模型）</button><button type="button" id="coNew" disabled>生成新文档</button><button type="button" id="coMask" disabled>作为图层蒙版</button><button type="button" id="coDown" disabled>导出 PNG</button></div>'
      + '<div class="hint" id="coAIst" style="margin-top:6px">AI 模型：u2netp 4.4MB · 完全离线 · 首次约 1–3 秒</div>'
      + '<div class="drawer-note">纯色（白/蓝/绿/灰）背景用上面的快速算法即可；复杂背景（人像、宠物、商品）点 AI 抠图，本地模型在浏览器内推理，不上传图片。</div>';
    mount('智能抠图', html, (body) => {
      const tol = body.querySelector('#coTol'), tolV = body.querySelector('#coTolV');
      const fth = body.querySelector('#coFth'), fthV = body.querySelector('#coFthV');
      const shr = body.querySelector('#coShr'), shrV = body.querySelector('#coShrV');
      tol.oninput = () => tolV.textContent = tol.value;
      fth.oninput = () => fthV.textContent = fth.value + 'px';
      shr.oninput = () => shrV.textContent = shr.value + 'px';
      let out = null;
      body.querySelector('#coGo').onclick = async (ev) => {
        const src = comp();
        if (!src) { toast('先打开一张图片', 'warn'); return; }
        ev.target.disabled = true; ev.target.textContent = '处理中…';
        await wait(20);
        out = cutout(src, +tol.value, +fth.value, +shr.value);
        const pv = body.querySelector('#coPv');
        checkerStyle(pv);
        pv.innerHTML = '';
        const c = U.copyCanvas(out);
        const k = Math.min(1, 300 / Math.max(c.width, c.height));
        const show = U.canvas(Math.max(1, Math.round(c.width * k)), Math.max(1, Math.round(c.height * k)));
        show.getContext('2d').drawImage(c, 0, 0, show.width, show.height);
        pv.appendChild(show);
        ev.target.disabled = false; ev.target.textContent = '重新预览';
        ['#coNew', '#coMask', '#coDown'].forEach((s) => { body.querySelector(s).disabled = false; });
        toast('抠图完成，可继续修边或导出', 'ok');
      };
      body.querySelector('#coNew').onclick = () => { if (out) newDocFrom(out, '抠图结果'); };
      body.querySelector('#coAI').onclick = async (ev) => {
        const src = comp();
        if (!src) { toast('先打开一张图片', 'warn'); return; }
        if (!A.AI) { toast('AI 模块未加载', 'err'); return; }
        const st = body.querySelector('#coAIst');
        ev.target.disabled = true;
        st.textContent = '正在加载本地模型（首次约 14MB wasm + 4.4MB 模型）…';
        await wait(30);
        try {
          const { mask, ms } = await A.AI.cutout(src);
          out = U.canvas(src.width, src.height);
          const x = out.getContext('2d');
          x.drawImage(src, 0, 0);
          x.globalCompositeOperation = 'destination-in';
          x.drawImage(mask, 0, 0, src.width, src.height);
          const pv = body.querySelector('#coPv');
          checkerStyle(pv);
          pv.innerHTML = '';
          const k = Math.min(1, 300 / Math.max(out.width, out.height));
          const show = U.canvas(Math.max(1, Math.round(out.width * k)), Math.max(1, Math.round(out.height * k)));
          show.getContext('2d').drawImage(out, 0, 0, show.width, show.height);
          pv.appendChild(show);
          ['#coNew', '#coMask', '#coDown'].forEach((s) => { body.querySelector(s).disabled = false; });
          st.textContent = 'AI 抠图完成 · ' + ms + ' ms · ' + (A.AI.backend === 'webgpu' ? 'WebGPU' : 'WASM') + ' 320×320 推理 · 输出 ' + src.width + '×' + src.height;
          toast('AI 抠图完成（' + ms + ' ms · ' + (A.AI.backend === 'webgpu' ? 'GPU' : 'CPU') + '）', 'ok');
        } catch (e) {
          st.textContent = 'AI 抠图失败：' + (e && e.message ? e.message : e);
          toast('AI 抠图失败：' + (e && e.message ? e.message : e), 'err');
        } finally {
          ev.target.disabled = false;
        }
      };
      body.querySelector('#coMask').onclick = () => {
        const d = doc(); if (!d || !out) return;
        const layer = d.active();
        if (!layer) { toast('没有图层', 'warn'); return; }
        const m = U.canvas(d.width, d.height);
        m.getContext('2d').drawImage(out, 0, 0, d.width, d.height);
        // 用结果的不透明度做蒙版
        const src = m.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, d.width, d.height);
        const mc = U.canvas(d.width, d.height), mx = mc.getContext('2d');
        const mi = mx.createImageData(d.width, d.height);
        for (let i = 0; i < src.data.length; i += 4) {
          mi.data[i] = mi.data[i + 1] = mi.data[i + 2] = 255;
          mi.data[i + 3] = src.data[i + 3];
        }
        mx.putImageData(mi, 0, 0);
        layer.mask = mc; layer.maskEnabled = true; layer.maskEdit = true;
        layer.markDirty(); d.invalidate();
        A.bus.emit('layers', d);
        toast('已应用为图层蒙版（非破坏性）', 'ok');
      };
      body.querySelector('#coDown').onclick = () => { if (out) U.downloadCanvas('抠图_' + Date.now() + '.png', out, 'image/png'); };
    });
  }

  /* ================= 电商白底图 ================= */
  function whitePanel() {
    const html = ''
      + '<div class="form">'
      + '<label>画布</label><select id="wbSize"><option value="800">800×800</option><option value="1000">1000×1000</option><option value="1200">1200×1200</option><option value="750x1000">750×1000</option></select>'
      + '<label>留白</label><input type="range" id="wbPad" min="2" max="20" value="8"><span class="hint" id="wbPadV">8%</span>'
      + '<label>容差</label><input type="range" id="wbTol" min="6" max="140" value="48"><span class="hint" id="wbTolV">48</span>'
      + '</div>'
      + '<div class="pv-wrap" id="wbPv" style="margin-top:10px;min-height:200px"><span class="hint">点“生成白底图”</span></div>'
      + '<div class="row"><button type="button" class="primary" id="wbGo">生成白底图</button><button type="button" id="wbDoc" disabled>新文档</button><button type="button" id="wbDown" disabled>下载 PNG</button></div>'
      + '<div class="drawer-note">电商平台主图建议 800×800 白底、主体占比 80% 左右。</div>';
    mount('电商白底图', html, (body) => {
      const pad = body.querySelector('#wbPad'), padV = body.querySelector('#wbPadV');
      const tol = body.querySelector('#wbTol'), tolV = body.querySelector('#wbTolV');
      pad.oninput = () => padV.textContent = pad.value + '%';
      tol.oninput = () => tolV.textContent = tol.value;
      let out = null;
      body.querySelector('#wbGo').onclick = async (ev) => {
        const src = comp(); if (!src) { toast('先打开一张图片', 'warn'); return; }
        ev.target.disabled = true; ev.target.textContent = '处理中…';
        await wait(20);
        const size = body.querySelector('#wbSize').value.split('x').map(Number);
        const W = size[0], H = size[1] || size[0];
        const cut = cutout(src, +tol.value, 1.5, 1);
        const b = U.alphaBounds(cut);
        if (!b) { toast('没有识别到主体，调大容差试试', 'warn'); ev.target.disabled = false; ev.target.textContent = '生成白底图'; return; }
        const c = U.canvas(W, H), x = c.getContext('2d');
        x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
        const p = (+pad.value / 100) * Math.min(W, H);
        const scale = Math.min((W - p * 2) / b.w, (H - p * 2) / b.h);
        const dw = b.w * scale, dh = b.h * scale;
        x.imageSmoothingQuality = 'high';
        x.drawImage(cut, b.x, b.y, b.w, b.h, (W - dw) / 2, (H - dh) / 2, dw, dh);
        out = c;
        const pv = body.querySelector('#wbPv'); pv.innerHTML = '';
        const k = Math.min(1, 300 / Math.max(W, H));
        const show = U.canvas(Math.round(W * k), Math.round(H * k));
        show.getContext('2d').drawImage(c, 0, 0, show.width, show.height);
        pv.appendChild(show);
        ev.target.disabled = false; ev.target.textContent = '重新生成';
        body.querySelector('#wbDoc').disabled = false; body.querySelector('#wbDown').disabled = false;
        toast('白底图已生成', 'ok');
      };
      body.querySelector('#wbDoc').onclick = () => { if (out) newDocFrom(out, '白底主图'); };
      body.querySelector('#wbDown').onclick = () => { if (out) U.downloadCanvas('白底主图_' + Date.now() + '.png', out, 'image/png'); };
    });
  }

  /* ================= 九宫格 ================= */
  function gridPanel() {
    const html = ''
      + '<div class="form">'
      + '<label>图片</label><div><button type="button" id="gdPick">选择图片（可多选）</button></div>'
      + '<label>&nbsp;</label>' + fileListHtml('gdList')
      + '<label>切分</label><select id="gdMode"><option value="3x3">3×3 九宫格</option><option value="2x2">2×2 四宫格</option><option value="1x3">竖切 1×3</option><option value="3x1">横切 3×1</option><option value="1x2">上下 1×2</option></select>'
      + '<label>来源</label><label class="inline"><input type="checkbox" id="gdCur"> 同时处理当前文档</label>'
      + '</div>'
      + '<div class="row"><button type="button" class="primary" id="gdGo">切分并打包 ZIP</button></div>'
      + '<div class="drawer-note">每张图按相同规则切分，文件名带 r 行 c 列，直接传朋友圈/小红书。</div>';
    mount('九宫格切图', html, (body) => {
      const files = [];
      const list = body.querySelector('#gdList');
      body.querySelector('#gdPick').onclick = () => pickFiles(true, (fs) => { files.push(...fs); renderFileList(list, files); });
      body.querySelector('#gdGo').onclick = async (ev) => {
        const srcs = files.slice();
        if (body.querySelector('#gdCur').checked) {
          const d = doc();
          if (d) srcs.unshift({ name: d.name || '当前文档', img: null, canvas: d.compositeCanvas() });
        }
        if (!srcs.length) { toast('先选择图片', 'warn'); return; }
        ev.target.disabled = true; ev.target.textContent = '切分中…';
        const [cols, rows] = body.querySelector('#gdMode').value.split('x').map(Number);
        const out = [];
        for (const s of srcs) {
          const c = s.canvas || imgCanvas(s.img, 4000);
          const w = Math.floor(c.width / cols), h = Math.floor(c.height / rows);
          for (let r = 0; r < rows; r++) {
            for (let cc = 0; cc < cols; cc++) {
              const t = U.canvas(w, h);
              t.getContext('2d').drawImage(c, cc * w, r * h, w, h, 0, 0, w, h);
              out.push({ name: U.sanitize(s.name) + '_r' + (r + 1) + 'c' + (cc + 1) + '.png', data: await canvasBytes(t, 'image/png') });
            }
          }
          await wait(10);
        }
        U.download('九宫格_' + Date.now() + '.zip', zipStore(out));
        ev.target.disabled = false; ev.target.textContent = '切分并打包 ZIP';
        toast('已导出 ' + out.length + ' 张切片', 'ok');
      };
    });
  }

  /* ================= 长图拼接 ================= */
  function longPanel() {
    const html = ''
      + '<div class="form">'
      + '<label>图片</label><div><button type="button" id="lgPick">选择多张（按选择顺序）</button></div>'
      + '<label>&nbsp;</label>' + fileListHtml('lgList')
      + '<label>统一宽度</label><input type="number" id="lgW" value="1080" min="200" max="4000" step="10">'
      + '<label>间距</label><input type="number" id="lgGap" value="0" min="0" max="200" step="2">'
      + '<label>背景</label><input type="color" id="lgBg" value="#ffffff">'
      + '</div>'
      + '<div class="row"><button type="button" class="primary" id="lgGo">拼接并下载</button></div>'
      + '<div class="drawer-note">图片会等比缩放到统一宽度后纵向拼接，适合聊天记录、菜谱、文章长图。</div>';
    mount('长图拼接', html, (body) => {
      const files = [];
      const list = body.querySelector('#lgList');
      body.querySelector('#lgPick').onclick = () => pickFiles(true, (fs) => {
        files.push(...fs);
        renderFileList(list, files);
        if (files.length && !body.querySelector('#lgW').dataset.touched) {
          const img = files[0].img;
          body.querySelector('#lgW').value = Math.min(1600, img.naturalWidth || 1080);
        }
      });
      body.querySelector('#lgW').oninput = (e) => { e.target.dataset.touched = '1'; };
      body.querySelector('#lgGo').onclick = async (ev) => {
        if (!files.length) { toast('先选择图片', 'warn'); return; }
        ev.target.disabled = true; ev.target.textContent = '拼接中…';
        await wait(20);
        const W = Math.max(200, +body.querySelector('#lgW').value || 1080);
        const gap = Math.max(0, +body.querySelector('#lgGap').value || 0);
        const bg = body.querySelector('#lgBg').value;
        const items = files.map((f) => {
          const img = f.img;
          const h = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * W));
          return { img, h };
        });
        let H = items.reduce((n, it) => n + it.h, 0) + gap * (items.length - 1);
        if (H > 32000) { toast('总高度超过 32000px，先减少图片', 'err'); ev.target.disabled = false; ev.target.textContent = '拼接并下载'; return; }
        const c = U.canvas(W, H), x = c.getContext('2d');
        x.fillStyle = bg; x.fillRect(0, 0, W, H);
        let y = 0;
        for (const it of items) {
          x.drawImage(it.img, 0, y, W, it.h);
          y += it.h + gap;
        }
        U.downloadCanvas('长图_' + Date.now() + '.png', c, 'image/png');
        ev.target.disabled = false; ev.target.textContent = '拼接并下载';
        toast('已拼接 ' + items.length + ' 张，' + W + '×' + H, 'ok');
      };
    });
  }

  /* ================= 批量水印 ================= */
  function batchPanel() {
    const html = ''
      + '<div class="form">'
      + '<label>图片</label><div><button type="button" id="bwPick">选择多张图片</button></div>'
      + '<label>&nbsp;</label>' + fileListHtml('bwList')
      + '<label>文字</label><input type="text" id="bwText" value="© 我的作品">'
      + '<label>大小</label><input type="range" id="bwSize" min="10" max="200" value="46"><span class="hint" id="bwSizeV">46</span>'
      + '<label>透明度</label><input type="range" id="bwAlpha" min="5" max="100" value="55"><span class="hint" id="bwAlphaV">55%</span>'
      + '<label>颜色</label><input type="color" id="bwColor" value="#ffffff">'
      + '<label>角度</label><input type="range" id="bwAngle" min="-90" max="90" value="0"><span class="hint" id="bwAngleV">0°</span>'
      + '<label>位置</label><select id="bwPos"><option value="br">右下角</option><option value="bc">底部居中</option><option value="c">正中</option><option value="tl">左上角</option><option value="tile">平铺</option></select>'
      + '<label>边距</label><input type="range" id="bwMargin" min="0" max="120" value="24"><span class="hint" id="bwMarginV">24</span>'
      + '<label>输出</label><select id="bwFmt"><option value="image/jpeg">JPG（质量 92）</option><option value="image/png">PNG</option><option value="image/webp">WebP</option></select>'
      + '</div>'
      + '<div class="row"><button type="button" class="primary" id="bwGo">批量加水印并打包</button></div>'
      + '<div class="drawer-note">不上传服务器，全部在本机逐张处理；几十张图会有几秒等待。</div>';
    mount('批量水印', html, (body) => {
      const files = [];
      const list = body.querySelector('#bwList');
      body.querySelector('#bwPick').onclick = () => pickFiles(true, (fs) => { files.push(...fs); renderFileList(list, files); });
      body.querySelector('#bwSize').oninput = (e) => body.querySelector('#bwSizeV').textContent = e.target.value;
      body.querySelector('#bwAlpha').oninput = (e) => body.querySelector('#bwAlphaV').textContent = e.target.value + '%';
      body.querySelector('#bwAngle').oninput = (e) => body.querySelector('#bwAngleV').textContent = e.target.value + '°';
      body.querySelector('#bwMargin').oninput = (e) => body.querySelector('#bwMarginV').textContent = e.target.value;
      body.querySelector('#bwGo').onclick = async (ev) => {
        if (!files.length) { toast('先选择图片', 'warn'); return; }
        ev.target.disabled = true; ev.target.textContent = '处理中…';
        const fmt = body.querySelector('#bwFmt').value;
        const q = fmt === 'image/jpeg' ? 0.92 : 0.95;
        const out = [];
        for (let i = 0; i < files.length; i++) {
          ev.target.textContent = '处理中 ' + (i + 1) + '/' + files.length;
          await wait(10);
          const c = imgCanvas(files[i].img, 3600);
          stamp(c, body.querySelector('#bwText').value, {
            size: +body.querySelector('#bwSize').value,
            alpha: +body.querySelector('#bwAlpha').value / 100,
            color: body.querySelector('#bwColor').value,
            angle: +body.querySelector('#bwAngle').value,
            pos: body.querySelector('#bwPos').value,
            margin: +body.querySelector('#bwMargin').value
          });
          const ext = fmt === 'image/png' ? 'png' : (fmt === 'image/webp' ? 'webp' : 'jpg');
          out.push({ name: U.sanitize(files[i].name) + '_wm.' + ext, data: await canvasBytes(c, fmt, q) });
        }
        U.download('批量水印_' + Date.now() + '.zip', zipStore(out));
        ev.target.disabled = false; ev.target.textContent = '批量加水印并打包';
        toast('已处理 ' + out.length + ' 张', 'ok');
      };
    });
  }
  function stamp(c, text, o) {
    if (!text) return;
    const x = c.getContext('2d');
    const fs = Math.max(8, Math.round(o.size * (c.width / 1200)));
    x.save();
    x.globalAlpha = U.clamp(o.alpha, 0.02, 1);
    x.fillStyle = o.color;
    x.font = '600 ' + fs + 'px "Microsoft YaHei","PingFang SC",sans-serif';
    x.textBaseline = 'alphabetic';
    x.shadowColor = 'rgba(0,0,0,.45)';
    x.shadowBlur = Math.max(1, fs / 8);
    const w = c.width, h = c.height, m = o.margin;
    if (o.pos === 'tile') {
      x.translate(w / 2, h / 2);
      x.rotate((o.angle * Math.PI) / 180);
      x.translate(-w / 2, -h / 2);
      x.globalAlpha = U.clamp(o.alpha * 0.7, 0.02, 1);
      const tw = x.measureText(text).width + fs * 4;
      const gapX = Math.max(tw, w / 4), gapY = Math.max(fs * 5, h / 6);
      for (let y = -h; y < h * 2; y += gapY) for (let xx = -w; xx < w * 2; xx += gapX) x.fillText(text, xx, y);
    } else {
      let tx = m, ty = h - m;
      if (o.pos === 'br') { tx = w - m - x.measureText(text).width; ty = h - m; }
      else if (o.pos === 'bc') { tx = (w - x.measureText(text).width) / 2; ty = h - m; }
      else if (o.pos === 'c') { tx = (w - x.measureText(text).width) / 2; ty = h / 2 + fs / 3; }
      else if (o.pos === 'tl') { tx = m; ty = m + fs; }
      if (o.angle) {
        x.translate(tx + x.measureText(text).width / 2, ty - fs / 3);
        x.rotate((o.angle * Math.PI) / 180);
        x.translate(-(tx + x.measureText(text).width / 2), -(ty - fs / 3));
      }
      x.fillText(text, tx, ty);
    }
    x.restore();
  }

  /* ================= 压缩导出 ================= */
  function compressPanel() {
    const html = ''
      + '<div class="form">'
      + '<label>目标大小</label><input type="number" id="cpTarget" value="500" min="20" max="20000" step="10"> KB'
      + '<label>最长边</label><input type="number" id="cpMax" value="0" min="0" max="12000" step="100"><span class="hint">0 = 不缩放</span>'
      + '<label>格式</label><select id="cpFmt"><option value="image/jpeg">JPEG</option><option value="image/webp">WebP</option></select>'
      + '</div>'
      + '<div class="pv-wrap" id="cpPv" style="margin-top:10px;min-height:120px"><span class="hint">点“压缩”看结果</span></div>'
      + '<div class="row"><button type="button" class="primary" id="cpGo">压缩</button><button type="button" id="cpDown" disabled>下载</button></div>'
      + '<div class="drawer-note">二分搜索 JPEG/WebP 质量，尽量保留尺寸；实在压不到目标会提示可用的最小值。</div>';
    mount('压缩到指定大小', html, (body) => {
      let result = null;
      body.querySelector('#cpGo').onclick = async (ev) => {
        const d = doc(); if (!d) { toast('先打开一张图片', 'warn'); return; }
        ev.target.disabled = true; ev.target.textContent = '压缩中…';
        await wait(20);
        let src = d.compositeCanvas();
        const maxDim = +body.querySelector('#cpMax').value || 0;
        if (maxDim && Math.max(src.width, src.height) > maxDim) {
          const k = maxDim / Math.max(src.width, src.height);
          const c = U.canvas(Math.round(src.width * k), Math.round(src.height * k));
          c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
          src = c;
        }
        const target = Math.max(20, +body.querySelector('#cpTarget').value || 500) * 1024;
        const fmt = body.querySelector('#cpFmt').value;
        const blobOf = (canvas, q) => new Promise((r) => canvas.toBlob(r, fmt, q));
        let best = null, lo = 0.1, hi = 0.98;
        for (let i = 0; i < 8; i++) {
          const q = (lo + hi) / 2;
          const b = await blobOf(src, q);
          if (b.size <= target) { best = { blob: b, q, w: src.width, h: src.height }; lo = q; } else hi = q;
        }
        if (!best) {
          // 退回缩尺寸
          let scale = 0.85;
          for (let i = 0; i < 8 && !best; i++) {
            const c = U.canvas(Math.max(64, Math.round(src.width * scale)), Math.max(64, Math.round(src.height * scale)));
            c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
            const b = await blobOf(c, 0.9);
            if (b.size <= target) best = { blob: b, q: 0.9, w: c.width, h: c.height };
            scale *= 0.85;
          }
        }
        ev.target.disabled = false; ev.target.textContent = '重新压缩';
        if (!best) { toast('压不到目标大小，换 WebP 或缩小最长边', 'warn'); return; }
        result = best;
        const pv = body.querySelector('#cpPv');
        pv.innerHTML = '<div><b>' + best.w + '×' + best.h + '</b> · 质量 ' + (best.q * 100).toFixed(0) + '% · ' + U.formatBytes(best.blob.size) + '</div>';
        body.querySelector('#cpDown').disabled = false;
        toast('已压到 ' + U.formatBytes(best.blob.size), 'ok');
      };
      body.querySelector('#cpDown').onclick = () => {
        if (!result) return;
        const ext = body.querySelector('#cpFmt').value === 'image/webp' ? 'webp' : 'jpg';
        U.download('压缩_' + Date.now() + '.' + ext, result.blob);
      };
    });
  }

  /* ================= 社交尺寸 ================= */
  const SOCIAL = [
    { id: 'xhs', name: '小红书 3:4', w: 1242, h: 1656 },
    { id: 'xhs2', name: '小红书 1:1', w: 1080, h: 1080 },
    { id: 'dy', name: '抖音/快手 9:16', w: 1080, h: 1920 },
    { id: 'wxcover', name: '公众号封面 2.35:1', w: 900, h: 383 },
    { id: 'wxmsg', name: '公众号首图 1:1', w: 900, h: 900 },
    { id: 'bili', name: 'B 站封面 16:10', w: 1146, h: 717 },
    { id: 'weibo', name: '微博 1:1', w: 1080, h: 1080 },
    { id: 'yt', name: 'YouTube 16:9', w: 1280, h: 720 },
    { id: 'ig', name: 'Instagram 4:5', w: 1080, h: 1350 },
    { id: 'story', name: 'Story 9:16', w: 1080, h: 1920 },
    { id: 'avatar', name: '头像 1:1', w: 400, h: 400 },
    { id: 'xianyu', name: '闲鱼 1:1', w: 800, h: 800 }
  ];
  function socialPanel() {
    mount('社交平台尺寸', '<div class="preset-grid">' + SOCIAL.map((s) =>
      '<button type="button" class="preset" data-id="' + s.id + '"><b>' + s.name + '</b><small>' + s.w + '×' + s.h + '</small></button>'
    ).join('') + '</div><div class="drawer-note">点一个尺寸即生成新文档：原图等比放入，空白用模糊背景补满，不会裁掉主体。</div>', (body) => {
      body.querySelectorAll('[data-id]').forEach((b) => {
        b.onclick = () => {
          const d = doc(); if (!d) { toast('先打开一张图片', 'warn'); return; }
          const s = SOCIAL.find((x) => x.id === b.dataset.id);
          const src = d.compositeCanvas();
          const c = U.canvas(s.w, s.h), x = c.getContext('2d');
          // 模糊铺底
          const k = Math.max(s.w / src.width, s.h / src.height);
          x.save();
          x.filter = 'blur(36px) brightness(.72) saturate(1.1)';
          x.drawImage(src, (s.w - src.width * k) / 2, (s.h - src.height * k) / 2, src.width * k, src.height * k);
          x.restore();
          // 原图 contain
          const k2 = Math.min(s.w / src.width, s.h / src.height);
          const dw = src.width * k2, dh = src.height * k2;
          x.imageSmoothingQuality = 'high';
          x.drawImage(src, (s.w - dw) / 2, (s.h - dh) / 2, dw, dh);
          newDocFrom(c, s.name);
          toast('已生成 ' + s.w + '×' + s.h + ' 新文档', 'ok');
        };
      });
    });
  }

  /* ================= 2x 放大 ================= */
  function upscalePanel() {
    mount('2× 放大（本地）', '<div class="form"><label>倍数</label><select id="upK"><option value="2">2×</option><option value="3">3×</option><option value="1.5">1.5×</option></select><label>锐化</label><input type="range" id="upS" min="0" max="150" value="45"><span class="hint" id="upSV">45</span></div><div class="pv-wrap" id="upPv" style="margin-top:10px;min-height:100px"><span class="hint">处理会生成新文档</span></div><div class="row"><button type="button" class="primary" id="upGo">开始放大</button></div><div class="drawer-note">分步双三次重采样 + USM 锐化，适合小图放到大屏；不是 AI 生成，细节不会凭空长出来。</div>', (body) => {
      body.querySelector('#upS').oninput = (e) => body.querySelector('#upSV').textContent = e.target.value;
      body.querySelector('#upGo').onclick = async (ev) => {
        const d = doc(); if (!d) { toast('先打开一张图片', 'warn'); return; }
        ev.target.disabled = true; ev.target.textContent = '处理中…';
        await wait(20);
        const factor = +body.querySelector('#upK').value;
        let src = d.compositeCanvas();
        if (Math.max(src.width, src.height) * factor > 12000) { toast('结果太大（>12000px），先缩小原图', 'warn'); ev.target.disabled = false; ev.target.textContent = '开始放大'; return; }
        let cur = src, f = factor;
        while (f > 1.001) {
          const step = Math.min(2, f);
          const c = U.canvas(Math.round(cur.width * step), Math.round(cur.height * step));
          const x = c.getContext('2d');
          x.imageSmoothingEnabled = true;
          x.imageSmoothingQuality = 'high';
          x.drawImage(cur, 0, 0, c.width, c.height);
          cur = c; f /= step;
        }
        const amount = +body.querySelector('#upS').value;
        if (amount > 0) {
          const x = cur.getContext('2d', { willReadFrequently: true });
          const img = x.getImageData(0, 0, cur.width, cur.height);
          A.Adjust.filters.sharpen.run(img.data, cur.width, cur.height, { amount, radius: 1.1, threshold: 2 });
          x.putImageData(img, 0, 0);
        }
        newDocFrom(cur, '放大 ' + factor + 'x');
        ev.target.disabled = false; ev.target.textContent = '开始放大';
        toast('已生成 ' + cur.width + '×' + cur.height, 'ok');
      };
    });
  }

  /* ================= 圆角图标 ================= */
  function roundPanel() {
    mount('圆角图标 / 头像', '<div class="form"><label>圆角</label><input type="range" id="rdR" min="0" max="50" value="22"><span class="hint" id="rdRV">22%</span><label>描边</label><input type="range" id="rdW" min="0" max="40" value="0"><span class="hint" id="rdWV">0px</span><label>描边色</label><input type="color" id="rdC" value="#ffffff"><label>背景</label><select id="rdBg"><option value="transparent">透明</option><option value="#ffffff">白</option><option value="#111111">深灰</option><option value="#2f8cff">品牌蓝</option></select><label>处理</label><label class="inline"><input type="checkbox" id="rdSq" checked> 居中裁成正方形</label></div><div class="row"><button type="button" class="primary" id="rdGo">生成</button><button type="button" id="rdDown" disabled>下载 PNG</button></div><div class="drawer-note">输出 1024×1024（若原图更大则保持原尺寸）。</div>', (body) => {
      let out = null;
      const r = body.querySelector('#rdR'), w = body.querySelector('#rdW');
      r.oninput = () => body.querySelector('#rdRV').textContent = r.value + '%';
      w.oninput = () => body.querySelector('#rdWV').textContent = w.value + 'px';
      body.querySelector('#rdGo').onclick = () => {
        const d = doc(); if (!d) { toast('先打开一张图片', 'warn'); return; }
        let src = d.compositeCanvas();
        if (body.querySelector('#rdSq').checked) {
          const side = Math.min(src.width, src.height);
          const c = U.canvas(side, side);
          c.getContext('2d').drawImage(src, (src.width - side) / 2, (src.height - side) / 2, side, side, 0, 0, side, side);
          src = c;
        }
        const W = src.width, H = src.height;
        const outC = U.canvas(W, H), x = outC.getContext('2d');
        const rad = (Math.min(W, H) * +r.value) / 100;
        const path = (ox, oy, ww, hh, rr) => {
          const p = new Path2D();
          p.moveTo(ox + rr, oy);
          p.arcTo(ox + ww, oy, ox + ww, oy + hh, rr);
          p.arcTo(ox + ww, oy + hh, ox, oy + hh, rr);
          p.arcTo(ox, oy + hh, ox, oy, rr);
          p.arcTo(ox, oy, ox + ww, oy, rr);
          p.closePath();
          return p;
        };
        const bg = body.querySelector('#rdBg').value;
        if (bg !== 'transparent') { x.fillStyle = bg; x.fill(path(0, 0, W, H, rad)); }
        x.save();
        x.clip(path(0, 0, W, H, rad));
        x.drawImage(src, 0, 0);
        x.restore();
        const sw = +w.value;
        if (sw > 0) {
          x.lineWidth = sw;
          x.strokeStyle = body.querySelector('#rdC').value;
          x.stroke(path(sw / 2, sw / 2, W - sw, H - sw, Math.max(0, rad - sw / 2)));
        }
        out = outC;
        body.querySelector('#rdDown').disabled = false;
        toast('图标已生成 ' + W + '×' + H, 'ok');
      };
      body.querySelector('#rdDown').onclick = () => { if (out) U.downloadCanvas('icon_' + Date.now() + '.png', out, 'image/png'); };
    });
  }

  /* ================= 一键增强 ================= */
  function enhanceNow() {
    const d = doc();
    if (!d) { toast('先打开一张图片', 'warn'); return center(); }
    const ok = A.Adjust.autoEnhance(d);
    toast(ok ? '已自动增强（色阶 + 饱和度 + 锐化）' : '这张图已经很好，无需增强', ok ? 'ok' : 'warn');
    return null;
  }

  /* 一键增强面板：强度 + 清晰度 + USM 锐化，可先看效果再决定 */
  function enhancePanel() {
    const html = ''
      + '<div class="form">'
      + '<label>强度</label><select id="ehLevel">'
      + '<option value="light">轻微 · 只拉伸色阶</option>'
      + '<option value="mid" selected>适中 · 色阶 + 清晰度</option>'
      + '<option value="strong">强 · 色阶 + 清晰度 + 锐化</option>'
      + '</select>'
      + '<label>清晰度</label><div class="opt"><input id="ehClarity" type="range" min="0" max="150" value="45"><span class="val" id="ehClarityV">45</span></div>'
      + '<label>锐化</label><div class="opt"><input id="ehSharp" type="range" min="0" max="300" value="80"><span class="val" id="ehSharpV">80</span></div>'
      + '</div>'
      + '<div class="row"><button type="button" class="primary" id="ehGo">应用到当前图层</button></div>'
      + '<div class="drawer-note">自动拉伸色阶、提饱和，再按上面的量做局部对比与 USM 锐化。只作用于当前图层，撤销一次即可回到原样。</div>';
    mount('一键增强', html, (body) => {
      const lv = body.querySelector('#ehLevel');
      const cl = body.querySelector('#ehClarity'), clv = body.querySelector('#ehClarityV');
      const sh = body.querySelector('#ehSharp'), shv = body.querySelector('#ehSharpV');
      cl.addEventListener('input', () => { clv.textContent = cl.value; });
      sh.addEventListener('input', () => { shv.textContent = sh.value; });
      const sync = () => {
        const strong = lv.value === 'strong';
        cl.disabled = lv.value === 'light';
        sh.disabled = !strong;
        clv.textContent = cl.disabled ? '—' : cl.value;
        shv.textContent = sh.disabled ? '—' : sh.value;
      };
      lv.addEventListener('change', sync);
      sync();
      body.querySelector('#ehGo').onclick = () => {
        const d = doc();
        if (!d) { toast('先打开一张图片', 'warn'); return; }
        const layer = d.active();
        if (!layer || layer.type === 'adjust') { toast('请先选一个像素图层', 'warn'); return; }
        const ok = A.Adjust.autoEnhance(d);
        let extra = 0;
        if (lv.value !== 'light') {
          A.Adjust.applyCanvas(layer.canvas, 'clarity', { amount: +cl.value, radius: 18 });
          extra++;
        }
        if (lv.value === 'strong' && +sh.value > 0) {
          A.Adjust.applyCanvas(layer.canvas, 'sharpen', { amount: +sh.value, radius: 2, threshold: 0 });
          extra++;
        }
        if (extra) {
          layer.markDirty();
          d.invalidate();
          A.bus.emit('layers', d);
        }
        toast(ok || extra ? '已增强（' + (ok ? '色阶' : '色阶未变') + (extra ? ' + ' + extra + ' 步微调' : '') + '）' : '这张图已经很好，无需增强', ok || extra ? 'ok' : 'warn');
      };
    });
  }

  /* ================= 脚本与插件 ================= */
  function scriptsPanel() {
    const P = A.Script;
    const snippets = P.snippets();
    const html = ''
      + '<div class="drawer-note">用 JS 扩展 Aurora：脚本能通过 <code>doc()</code> / <code>api</code> 操作当前文档，全部本地执行。</div>'
      + '<div class="row"><select id="spPick" style="flex:1">' + snippets.map((s, i) => '<option value="' + i + '">' + esc(s.name) + (s.saved ? '（我的）' : '') + '</option>').join('') + '</select><button type="button" id="spLoad">载入</button></div>'
      + '<textarea id="spCode" spellcheck="false" style="width:100%;height:190px;font:12px/1.55 ui-monospace,Consolas,monospace;background:rgba(8,12,20,.72);color:#cfe0ff;border:1px solid var(--line);border-radius:8px;padding:10px;resize:vertical">' + esc(snippets[0] ? snippets[0].code : '') + '</textarea>'
      + '<div class="row"><button type="button" class="primary" id="spRun">运行 (Ctrl+Enter)</button><button type="button" id="spSave">保存片段</button><button type="button" id="spDel">删除片段</button><button type="button" id="spToAction">加入动作</button></div>'
      + '<pre id="spOut" class="hint" style="white-space:pre-wrap;margin:8px 0 0">就绪。</pre>'
      + '<h4 class="sec">内置插件</h4>'
      + '<div id="spPlugins"></div>';
    mount('脚本与插件', html, (body) => {
      const code = body.querySelector('#spCode');
      const out = body.querySelector('#spOut');
      const pick = body.querySelector('#spPick');
      const write = (s, kind) => { out.textContent = s; out.style.color = kind === 'err' ? '#ff8f8f' : ''; };
      const load = () => { const s = P.snippets()[+pick.value]; if (s) code.value = s.code; };
      body.querySelector('#spLoad').onclick = load;
      pick.onchange = load;
      const run = async () => {
        const btn = body.querySelector('#spRun');
        btn.disabled = true; write('运行中…');
        try {
          const r = await A.Script.run(code.value);
          write('完成' + (r === undefined ? '' : '：' + (typeof r === 'string' ? r : JSON.stringify(r))), 'ok');
          toast('脚本执行完成', 'ok');
        } catch (e) {
          write('出错：' + (e && e.message ? e.message : e), 'err');
          toast('脚本出错：' + (e && e.message ? e.message : e), 'err');
        } finally { btn.disabled = false; }
      };
      body.querySelector('#spRun').onclick = run;
      code.addEventListener('keydown', (e) => {
        if (e.ctrlKey && e.key === 'Enter') { e.preventDefault(); run(); }
      });
      body.querySelector('#spSave').onclick = () => {
        const s = P.snippets()[+pick.value];
        const name = prompt('片段名称', s ? s.name : '我的脚本');
        if (!name) return;
        try { P.save(name, code.value); toast('已保存「' + name + '」', 'ok'); scriptsPanel(); } catch (e) { toast(e.message, 'err'); }
      };
      body.querySelector('#spDel').onclick = () => {
        const s = P.snippets()[+pick.value];
        if (!s || !s.saved) return toast('内置片段不能删除', 'warn');
        P.remove(s.name); toast('已删除', 'ok'); scriptsPanel();
      };
      body.querySelector('#spToAction').onclick = () => {
        if (!A.Actions) return toast('动作模块没加载', 'err');
        const s = P.snippets()[+pick.value];
        A.Actions.record({ t: 'script', name: s ? s.name : '内联脚本', code: code.value });
        toast(A.Actions.recording ? '已把脚本记入正在录制的动作' : '已记录脚本步骤（未在录制时不会保存）', A.Actions.recording ? 'ok' : 'warn');
      };
      const pl = body.querySelector('#spPlugins');
      const draw = () => {
        pl.innerHTML = A.Plugin.list().map((p) =>
          '<div class="row" style="align-items:center;gap:8px;margin:6px 0"><div style="flex:1"><b>' + esc(p.name) + '</b><div class="hint">' + esc(p.desc) + '</div></div><button type="button" data-plug="' + esc(p.name) + '">运行</button><button type="button" data-plugact="' + esc(p.name) + '" title="把插件作为一步加进正在录制的动作">加入动作</button></div>'
        ).join('');
        pl.querySelectorAll('[data-plugact]').forEach((b) => {
          b.onclick = () => {
            if (!A.Actions) return;
            A.Actions.record({ t: 'plugin', name: b.dataset.plugact });
            toast(A.Actions.recording ? '已记入动作：插件「' + b.dataset.plugact + '」' : '动作未在录制中', A.Actions.recording ? 'ok' : 'warn');
          };
        });
        pl.querySelectorAll('[data-plug]').forEach((b) => {
          b.onclick = async () => {
            try {
              const r = await A.Plugin.run(b.dataset.plug);
              write('插件「' + r.name + '」完成，用时 ' + r.ms + 'ms' + (r.out === undefined ? '' : '：' + r.out), 'ok');
            } catch (e) { write('插件出错：' + e.message, 'err'); }
          };
        });
      };
      draw();
      const off = A.bus.on('plugins', draw);
      body.closest('#extras')._cleanup = () => { if (off) off(); };
    });
  }

  /* ================= 快捷键 ================= */
  function shortcutsPanel() {
    const rows = [
      ['V', '移动'], ['M', '矩形选框'], ['L', '套索'], ['W', '魔棒'], ['C', '裁剪'], ['I', '吸管'],
      ['B', '画笔'], ['N', '铅笔'], ['E', '橡皮'], ['S', '仿制图章'], ['R', '涂抹'], ['T', '文字'],
      ['P', '钢笔（贝塞尔）'], ['U', '形状'], ['G', '渐变 / 油漆桶'], ['H', '抓手'], ['Z', '缩放'],
      ['Ctrl+Z', '撤销'], ['Ctrl+Shift+Z / Ctrl+Y', '重做'], ['Ctrl+A', '全选'], ['Ctrl+D', '取消选区'],
      ['Ctrl+Shift+I', '反选'], ['Ctrl+J', '复制图层'], ['Ctrl+Shift+N', '新建图层'], ['Ctrl+E', '向下合并'],
      ['Ctrl+Shift+E', '合并可见'], ['Ctrl+Alt+Shift+E', '盖印图层'], ['Ctrl+T', '自由变换'], ['Ctrl+Shift+T', '再次变换'],
      ['Ctrl+S', '导出 PNG'], ['Ctrl+Shift+S', '另存为 JPG'], ['Ctrl+O', '打开图片'], ['Ctrl+N', '新建文档'],
      ['Ctrl+Shift+C', '复制合并'], ['Ctrl+Shift+V', '粘贴为新图层'], ['[ / ]', '笔刷变小 / 变大'],
      ['0–9', '不透明度 0–90%'], ['空格 + 拖动', '平移画布'], ['Alt + 滚轮', '缩放画布'], ['Ctrl+滚轮', '缩放画布'],
      ['Alt + 点击（仿制图章）', '取样'], ['Alt + 点击（蒙版）', '切换蒙版编辑'], ['Del', '填充背景色 / 清除选区内容'],
      ['Enter', '确认裁剪 / 变换 / 多边形套索 / 完成钢笔路径'], ['Esc', '取消当前操作 / 取消钢笔路径 / 取消选区']
    ];
    mount('快捷键', '<table class="keys">' + rows.map((r) => '<tr><td><kbd>' + r[0] + '</kbd></td><td>' + r[1] + '</td></tr>').join('') + '</table>', null);
  }

  /* ================= 关于 ================= */
  function aboutPanel() {
    const html = ''
      + '<div class="drawer-note" style="border-style:solid">'
      + '<b style="font-size:13px">Aurora Image Studio · 极光图像</b><br>'
      + 'v' + ((A.version && A.version()) || A.VERSION || '—') + ' · 纯本地运行 · 无账号 · 无订阅 · 无广告 · 无遥测'
      + '</div>'
      + '<h4 class="sec">Photoshop 订阅功能 → 这里全部免费</h4>'
      + '<ul class="ticks">'
      + '<li>图层 / 蒙版 / 12 种混合模式 / 图层样式（可读 PSD 投影、发光、描边；内阴影、颜色叠加、渐变叠加）</li>'
      + '<li>曲线、色阶、Camera Raw 等 15 类调整</li>'
      + '<li>15 种滤镜（高斯/动感/锐化/故障/辉光…）</li>'
      + '<li>钢笔（贝塞尔手柄、Alt 加点、双击删点）与多边形套索、魔棒、羽化</li>'
      + '<li>仿制图章、涂抹、减淡加深、模糊画笔</li>'
      + '<li>点文字 / 段落文字 / 文字沿路径排布（可拖节点编辑路径）</li>'
      + '<li>形状、渐变、剪贴蒙版式的图层蒙版</li>'
      + '<li>自由变换（缩放/旋转）、裁剪、旋转画布</li>'
      + '<li>PSD 导入：栅格合成图，或保留图层、分组、调整层与图层样式</li>'
      + '<li>PSD 智能对象：读取内嵌文件栅格化，可替换内容，失败回落合成图</li>'
      + '<li>16 位 PNG 导入（自写解码器）与 16 位/通道导出</li>'
      + '<li>开放工程格式（.aurora JSON）</li>'
      + '</ul>'
      + '<h4 class="sec">PS 没有 / 要装插件 / 要开会员的</h4>'
      + '<ul class="ticks">'
      + '<li>证件照换底色 + 相纸排版</li>'
      + '<li>九宫格切图、长图拼接、批量水印</li>'
      + '<li>电商白底图、社交平台 12 种尺寸</li>'
      + '<li>动作录制 + 批量套用（含 PSD），支持按尺寸/文件名条件跳过，逐条结果日志</li>'
      + '<li>19 个多领域模板 + px/cm/inch 与 DPI 换算</li>'
      + '<li>压缩到指定 KB（报名系统友好）</li>'
      + '<li>本地 2×/3× 放大 + USM</li>'
      + '<li>圆角图标 / 头像生成</li>'
      + '<li>一键增强（自动色阶）</li>'
      + '<li>本地 AI 抠图（u2netp，WebGPU 加速 / WASM 回退，完全离线）</li>'
      + '<li>脚本与插件：几行 JS 扩展软件，内置 4 个常用插件，可作为动作步骤批量跑</li>'
      + '<li>安装包 Authenticode 签名流程（自签证书，可换商用证书）</li>'
      + '<li>首选项（撤销上限/自动保存间隔/默认精度）与自动保存恢复（IndexedDB，24MB 内）</li>'
      + '<li>32 位浮点缓冲带版本戳：反复调整不丢精度，画笔改动后自动重新取样</li>'
      + '<li>32 位精度下油漆桶走 Float32 泛洪，撤销保留浮点快照</li>'
      + '<li>大文档保护：预览超过上限自动降采样，导出仍为全分辨率</li>'
      + '<li>32 位精度下画笔 / 铅笔 / 橡皮直接写 Float32 缓冲，按脏矩形回写画布</li>'
      + '<li>脏矩形按帧合并写入；新建文档显示像素量、内存与预览降采样比例</li>'
      + '<li>降采样预览也会套用调整图层（低分辨率近似，导出仍是全精度）</li>'
      + '<li>批量处理单张像素上限（默认 80MP），超限跳过并写明原因，逐张释放画布内存</li>'
      + '<li>批量输出分卷 ZIP：边处理边分卷（默认每卷 150MB），多卷依次下载</li>'
      + '<li>降采样预览也会画图层样式（投影/发光/描边按比例缩放）</li>'
      + '<li>检查更新：读 GitHub Releases 比对版本，有新版给出下载页入口（可关，离线静默）</li>'
      + '<li>全量点击检查：113 条菜单命令 + 22 工具 + 16 个功能面板逐条点开验证，防「点不开」（148 项）</li>'
      + '<li>端到端链路：导出真实字节 / 批量 2 张 / 工程往返 / 旋转撤销 / 画笔描边 / 选区删除（6 条）</li>'
      + '<li>新手引导：首次打开四块速览讲完日常用法，F1 或「帮助 → 新手引导」随时再看</li>'
      + '</ul>'
      + '<div class="drawer-note">路线图：CMYK 导出、插件市场、HEIF/AVIF 导出、浮点 16 位编辑管线。'
      + '<br><br>说明：Aurora 是独立实现，不包含也不修改 Adobe 的任何代码；"解锁 PS 会员功能"指的是在本软件里不设付费墙，而不是破解 Adobe 账号。</div>'
      + '<div class="row" style="display:flex;gap:8px;margin-top:10px">'
      + '<button class="btn" data-checkupd type="button">检查更新</button>'
      + '<button class="btn ghost" data-openrepo type="button">打开 GitHub 仓库</button>'
      + '</div>'
      + '<div class="hint" data-updline style="font-size:11px;margin-top:8px">当前 v' + ((A.version && A.version()) || A.VERSION || '—') + '；检查更新只读版本号，不会自动下载或安装。</div>';
    mount('关于 Aurora', html, null);
    const b = document.querySelector('#extras [data-checkupd]');
    if (b) b.onclick = () => {
      if (!A.Update) { A.bus.emit('toast', '更新模块未加载', 'err'); return; }
      A.Update.checkAndReport({ force: true });
    };
    const r = document.querySelector('#extras [data-openrepo]');
    if (r) r.onclick = () => {
      const url = 'https://github.com/' + ((A.Update && A.Update.repo) || 'qiqidev1/aurora-image-studio');
      try { window.open(url, '_blank', 'noopener'); } catch (e) { /* 允许被拦 */ }
    };
  }
})(window);
