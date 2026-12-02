/* Aurora — 工具引擎：画笔 / 选区 / 裁剪 / 变换 / 形状 / 文字 */
(function (global) {
  'use strict';
  const A = global.Aurora, U = A.util;
  const TAU = Math.PI * 2;

  /* ---------------- 画笔印章 ---------------- */
  function makeStamp(size, hardness, color) {
    const r = Math.max(0.8, size / 2);
    const s = Math.ceil(size) + 4;
    const c = U.canvas(s, s), x = c.getContext('2d');
    const cx = s / 2, cy = s / 2;
    const rgb = U.hexToRgb(color);
    if (hardness >= 0.97) {
      x.fillStyle = 'rgba(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ',1)';
      x.beginPath(); x.arc(cx, cy, r, 0, TAU); x.fill();
    } else {
      const inner = Math.max(0, r * hardness);
      const g = x.createRadialGradient(cx, cy, inner, cx, cy, r);
      g.addColorStop(0, 'rgba(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ',1)');
      g.addColorStop(0.55, 'rgba(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ',0.72)');
      g.addColorStop(1, 'rgba(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ',0)');
      x.fillStyle = g;
      x.fillRect(0, 0, s, s);
    }
    return c;
  }

  /* ---------------- 选区蒙版 ---------------- */
  function maskFromRect(doc, r, ellipse) {
    const c = U.canvas(doc.width, doc.height), x = c.getContext('2d');
    x.fillStyle = '#fff';
    if (ellipse) {
      x.beginPath();
      x.ellipse(r.x + r.w / 2, r.y + r.h / 2, Math.max(0.5, r.w / 2), Math.max(0.5, r.h / 2), 0, 0, TAU);
      x.fill();
    } else x.fillRect(r.x, r.y, r.w, r.h);
    return c;
  }
  function maskFromPath(doc, pts) {
    const c = U.canvas(doc.width, doc.height), x = c.getContext('2d');
    x.fillStyle = '#fff';
    x.beginPath();
    pts.forEach((p, i) => { if (i) x.lineTo(p.x, p.y); else x.moveTo(p.x, p.y); });
    x.closePath(); x.fill();
    return c;
  }
  function floodMask(srcCanvas, px, py, tol, contiguous) {
    const w = srcCanvas.width, h = srcCanvas.height;
    const data = srcCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    const x0 = Math.round(px), y0 = Math.round(py);
    if (x0 < 0 || y0 < 0 || x0 >= w || y0 >= h) return null;
    const i0 = (y0 * w + x0) * 4;
    const tr = data[i0], tg = data[i0 + 1], tb = data[i0 + 2], ta = data[i0 + 3];
    const out = new ImageData(w, h);
    const od = out.data;
    const ok = (i) => Math.max(Math.abs(data[i] - tr), Math.abs(data[i + 1] - tg), Math.abs(data[i + 2] - tb), Math.abs(data[i + 3] - ta)) <= tol;
    if (!contiguous) {
      for (let i = 0; i < data.length; i += 4) {
        if (ok(i)) { od[i] = 255; od[i + 1] = 255; od[i + 2] = 255; od[i + 3] = 255; }
      }
    } else {
      const seen = new Uint8Array(w * h);
      const stack = new Int32Array(Math.min(w * h, 1 << 22));
      let sp = 0;
      stack[sp++] = y0 * w + x0;
      seen[y0 * w + x0] = 1;
      let guard = 0;
      while (sp > 0 && guard++ < 12000000) {
        const p = stack[--sp];
        const i = p * 4;
        if (!ok(i)) continue;
        od[i] = od[i + 1] = od[i + 2] = 255; od[i + 3] = 255;
        const x = p % w, y = (p / w) | 0;
        if (x > 0 && !seen[p - 1]) { seen[p - 1] = 1; if (sp < stack.length) stack[sp++] = p - 1; }
        if (x < w - 1 && !seen[p + 1]) { seen[p + 1] = 1; if (sp < stack.length) stack[sp++] = p + 1; }
        if (y > 0 && !seen[p - w]) { seen[p - w] = 1; if (sp < stack.length) stack[sp++] = p - w; }
        if (y < h - 1 && !seen[p + w]) { seen[p + w] = 1; if (sp < stack.length) stack[sp++] = p + w; }
      }
    }
    const c = U.canvas(w, h);
    c.getContext('2d').putImageData(out, 0, 0);
    return c;
  }
  function combineSelection(doc, mask, mode) {
    if (!mask) return;
    if (!mode || mode === 'new' || !doc.sel) { doc.setSelection(mask); return; }
    const c = U.copyCanvas(doc.sel.canvas), x = c.getContext('2d');
    x.globalCompositeOperation = mode === 'add' ? 'lighter' : (mode === 'subtract' ? 'destination-out' : 'destination-in');
    x.drawImage(mask, 0, 0);
    doc.setSelection(c);
  }

  /* ---------------- 选区轮廓（蚂蚁线） ---------------- */
  function traceMask(canvas, maxSegs) {
    const w = canvas.width, h = canvas.height;
    const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    const on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 3] > 127;
    const segs = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!on(x, y)) continue;
        if (!on(x, y - 1)) segs.push([x, y, x + 1, y]);
        if (!on(x, y + 1)) segs.push([x, y + 1, x + 1, y + 1]);
        if (!on(x - 1, y)) segs.push([x, y, x, y + 1]);
        if (!on(x + 1, y)) segs.push([x + 1, y, x + 1, y + 1]);
        if (segs.length > (maxSegs || 16000)) return [];
      }
    }
    const key = (x, y) => x + ',' + y;
    const map = new Map();
    segs.forEach((s, idx) => {
      [[s[0], s[1]], [s[2], s[3]]].forEach(([x, y]) => {
        const k = key(x, y);
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(idx);
      });
    });
    const used = new Uint8Array(segs.length), paths = [];
    for (let i = 0; i < segs.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      const s = segs[i];
      const pts = [[s[0], s[1]], [s[2], s[3]]];
      let guard = 0;
      while (guard++ < 20000) {
        const end = pts[pts.length - 1], list = map.get(key(end[0], end[1])) || [];
        const nx = list.find((idx) => !used[idx]);
        if (nx == null) break;
        used[nx] = 1;
        const ns = segs[nx];
        pts.push(ns[0] === end[0] && ns[1] === end[1] ? [ns[2], ns[3]] : [ns[0], ns[1]]);
      }
      guard = 0;
      while (guard++ < 20000) {
        const start = pts[0], list = map.get(key(start[0], start[1])) || [];
        const nx = list.find((idx) => !used[idx]);
        if (nx == null) break;
        used[nx] = 1;
        const ns = segs[nx];
        pts.unshift(ns[0] === start[0] && ns[1] === start[1] ? [ns[2], ns[3]] : [ns[0], ns[1]]);
      }
      paths.push(pts);
    }
    return paths;
  }

  /* ---------------- 历史辅助 ---------------- */
  function pushTargetHistory(doc, layer, isMask, before, label) {
    const key = isMask ? 'mask' : 'canvas';
    const after = U.copyCanvas(layer[key]);
    doc.history.push(label,
      () => {
        layer[key] = U.copyCanvas(before);
        if (!isMask) layer.ctx = layer.canvas.getContext('2d');
        layer.markDirty(); doc.invalidate();
      },
      () => {
        layer[key] = U.copyCanvas(after);
        if (!isMask) layer.ctx = layer.canvas.getContext('2d');
        layer.markDirty(); doc.invalidate();
      });
  }

  function starPath(cx, cy, r, inner, points) {
    const p = new Path2D();
    for (let i = 0; i < points * 2; i++) {
      const rr = i % 2 ? inner : r;
      const a = (i * Math.PI) / points - Math.PI / 2;
      const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
      if (i) p.lineTo(x, y); else p.moveTo(x, y);
    }
    p.closePath();
    return p;
  }

  const TOOLS = {
    move: '移动', marquee: '矩形选框', lasso: '套索', poly: '多边形套索', pen: '钢笔', wand: '魔棒',
    crop: '裁剪', picker: '吸管', brush: '画笔', pencil: '铅笔', eraser: '橡皮',
    clone: '仿制图章', smudge: '涂抹', blur: '模糊', dodge: '减淡', burn: '加深',
    gradient: '渐变', bucket: '油漆桶', text: '文字', shape: '形状', hand: '抓手', zoom: '缩放'
  };

  const Paint = A.Paint = {
    TOOLS,
    tool: 'brush',
    opts: {
      size: 30, hardness: 70, opacity: 100, flow: 100, spacing: 18,
      tolerance: 32, contiguous: true, sampleAll: false, feather: 0,
      selMode: 'new', shape: 'rect', fill: true, stroke: false, strokeWidth: 3,
      gradientType: 'linear', gradientStyle: 'fg', reverse: false, ratio: 'free',
      textMode: 'point', pathLayer: null,
      font: { family: '"Microsoft YaHei","PingFang SC",sans-serif', size: 64, weight: 700, color: '#ffffff', align: 'left', italic: false, lineHeight: 1.25, letterSpacing: 0 }
    },
    stroke: null, poly: null, crop: null, tf: null, source: null, shapePreview: null, marquee: null,
    pen: null,
    cursorState: { x: 0, y: 0, inside: false },

    setTool(t) {
      if (this.stroke) this.cancelStroke();
      if (this.poly) this.poly = null;
      if (this.pen && t !== 'pen') this.cancelPen();
      this.tool = t;
      A.State.tool = t;
      A.bus.emit('tool', t);
    },
    cancel() {
      if (this.stroke) this.cancelStroke();
      if (this.tf) this.cancelTransform();
      if (this.pen) this.cancelPen();
      this.poly = null; this.crop = null; this.marquee = null; this.shapePreview = null;
      A.bus.emit('overlay');
    },
    cancelStroke() {
      const st = this.stroke;
      if (!st) return;
      if (st.before) {
        const target = st.target === 'mask' ? 'mask' : 'canvas';
        st.layer[target] = st.before;
        if (target === 'canvas') st.layer.ctx = st.layer.canvas.getContext('2d');
      }
      if (st.tool === 'move' && st.before) {
        st.layer.canvas = U.copyCanvas(st.baseCanvas);
        st.layer.ctx = st.layer.canvas.getContext('2d');
        if (st.baseMask) { st.layer.mask = U.copyCanvas(st.baseMask); }
      }
      st.layer.markDirty(); st.doc.invalidate();
      this.stroke = null;
      A.bus.emit('overlay');
    },

    /* ================= 指针入口 ================= */
    begin(doc, pt, ev) {
      if (!doc) return;
      const tool = this.tool;
      this.cursorState.x = pt.x; this.cursorState.y = pt.y; this.cursorState.inside = true;
      if (this.tf && this.tf.doc === doc) return this.tfBegin(pt, ev);
      if (this.crop && this.crop.doc === doc) { this.crop.dragStart = pt; return; }

      if (tool === 'hand' || tool === 'zoom') return;

      if (tool === 'poly') {
        if (!this.poly || this.poly.doc !== doc) this.poly = { doc, pts: [pt] };
        else this.poly.pts.push(pt);
        A.bus.emit('overlay');
        return;
      }
      if (tool === 'pen') { this.penBegin(doc, pt, ev); return; }
      if (tool === 'text') {
        const mode = this.opts.textMode || 'point';
        if (!this.opts.pathLayer && ev !== null) {
          const act = doc.active();
          const nodes = this.pathNodesOf(act);
          if (nodes) {
            const hit = this.pathNodeAt(act, pt);
            if (hit >= 0) {
              /* 拖节点：直接改路径，松手才写历史 */
              this.stroke = { doc, tool: 'pathnode', layer: act, index: hit, before: U.clone(nodes), moved: false };
              A.bus.emit('overlay');
              return;
            }
            if (ev && ev.altKey) {
              const seg = this.pathSegAt(act, pt);
              if (seg) {
                const a = nodes[seg.index], b = nodes[seg.index + 1];
                const np = { x: a.x + (b.x - a.x) * seg.t, y: a.y + (b.y - a.y) * seg.t };
                const before = U.clone(nodes);
                nodes.splice(seg.index + 1, 0, np);
                act.renderText(); act.markDirty(); doc.invalidate();
                this.stroke = { doc, tool: 'pathnode', layer: act, index: seg.index + 1, before, moved: true };
                A.bus.emit('overlay');
                return;
              }
            }
          }
        }
        if (this.opts.pathLayer) {
          const target = doc.layerById(this.opts.pathLayer);
          if (target) { this.stroke = { doc, tool: 'repath', layer: target, start: pt, last: pt, points: [pt] }; A.bus.emit('overlay'); return; }
          this.opts.pathLayer = null;
        }
        if (mode === 'point') {
          const l = A.newText(doc, '双击编辑文字', pt.x, pt.y, Math.max(24, Math.round(doc.width / 14)), { mode: 'point' });
          doc.addLayer(l);
          doc.history.push('新建文字图层',
            () => { doc.removeLayer(l.id); doc.invalidate(); },
            () => { doc.layers.push(l); doc.activeId = l.id; doc.invalidate(); });
          A.bus.emit('layers', doc);
          A.bus.emit('text:new', l);
          return;
        }
        this.stroke = { doc, tool: 'textbox', mode, start: pt, last: pt, points: [pt] };
        A.bus.emit('overlay');
        return;
      }
      if (tool === 'shape') {
        this.shapePreview = { doc, start: pt, end: pt };
        A.bus.emit('overlay');
        return;
      }
      if (tool === 'gradient') {
        this.stroke = { doc, tool, start: pt, last: pt, layer: doc.active(), gradient: true };
        this.stroke.before = null;
        A.bus.emit('overlay');
        return;
      }
      if (tool === 'wand') {
        const layer = doc.active();
        if (!layer) return;
        const src = this.opts.sampleAll ? doc.ensureRender() : layer.canvas;
        const mask = floodMask(src, pt.x, pt.y, +this.opts.tolerance, !!this.opts.contiguous);
        if (mask) {
          if (+this.opts.feather > 0) {
            const c = U.canvas(mask.width, mask.height), x = c.getContext('2d');
            x.filter = 'blur(' + (+this.opts.feather) + 'px)';
            x.drawImage(mask, 0, 0);
            combineSelection(doc, c, this.opts.selMode);
          } else combineSelection(doc, mask, this.opts.selMode);
        }
        return;
      }
      if (tool === 'bucket') return this.bucket(doc, pt);
      if (tool === 'picker') {
        const c = doc.ensureRender().getContext('2d', { willReadFrequently: true });
        const d = c.getImageData(Math.round(pt.x), Math.round(pt.y), 1, 1).data;
        const hex = U.rgbToHex(d[0], d[1], d[2]);
        A.State.setColor(d[3] === 0 ? A.State.bg : 'fg', hex);
        if (d[3] === 0) A.State.setColor('fg', hex);
        A.bus.emit('color');
        return;
      }
      if (tool === 'marquee' || tool === 'lasso' || tool === 'crop') {
        this.stroke = { doc, tool, start: pt, last: pt, points: [pt] };
        if (tool === 'crop') this.crop = { doc, rect: null, dragStart: pt, dragEnd: null };
        A.bus.emit('overlay');
        return;
      }
      if (tool === 'move') {
        const layer = doc.active();
        if (!layer) return;
        this.stroke = {
          doc, tool, layer, start: pt, last: pt,
          baseCanvas: U.copyCanvas(layer.canvas),
          baseMask: layer.mask ? U.copyCanvas(layer.mask) : null,
          moved: false
        };
        return;
      }
      if (tool === 'transform') return this.startTransform(doc);

      // 画笔类
      const layer = doc.active();
      if (!layer) return;
      if (layer.locked) { A.bus.emit('toast', '图层已锁定'); return; }
      if (layer.type === 'adjust') { A.bus.emit('toast', '调整图层不能直接绘制'); return; }
      const isMask = !!(layer.mask && layer.maskEdit);
      const isClone = tool === 'clone';
      if (isClone && !this.source) { A.bus.emit('toast', '先按住 Alt 点击取样点'); return; }
      if (tool === 'clone' && ev && ev.altKey) {
        this.source = { x: pt.x, y: pt.y };
        A.bus.emit('toast', '已取样：' + Math.round(pt.x) + ', ' + Math.round(pt.y));
        return;
      }
      const color = isMask ? '#ffffff' : A.State.fg;
      this.stroke = {
        doc, tool, layer, start: pt, last: pt, target: isMask ? 'mask' : 'layer',
        erase: tool === 'eraser',
        color,
        stamp: makeStamp(Math.max(1, +this.opts.size), U.clamp(+this.opts.hardness / 100, 0, 1), color),
        snap: U.copyCanvas(isMask ? layer.mask : layer.canvas),
        rect: null,
        before: U.copyCanvas(isMask ? layer.mask : layer.canvas)
      };
      if (isClone) this.stroke.cloneOffset = { x: this.source.x - pt.x, y: this.source.y - pt.y };
      this.dab(pt);
    },

    move(doc, pt, ev) {
      if (!doc) return;
      this.cursorState.x = pt.x; this.cursorState.y = pt.y; this.cursorState.inside = true;
      const shift = ev ? ev.shiftKey : false;
      if (this.tf && this.tf.doc === doc) return this.tfMove(pt, shift);
      if (this.pen && this.pen.doc === doc) { this.penMove(pt, ev); return; }
      if (this.crop && this.crop.doc === doc && this.crop.dragStart) {
        this.crop.dragEnd = pt;
        this.crop.rect = this.ratioRect(this.crop.dragStart, pt);
        A.bus.emit('overlay');
        return;
      }
      const st = this.stroke;
      if (!st || st.doc !== doc) return;
      if (st.tool === 'gradient') { st.last = pt; A.bus.emit('overlay'); return; }
      if (st.tool === 'pathnode') {
        const path = st.layer.text && st.layer.text.path;
        if (path && path[st.index]) {
          /* 保留贝塞尔控制柄，只改锚点位置 */
          path[st.index] = Object.assign({}, path[st.index], { x: pt.x, y: pt.y });
          st.layer.renderText();
          st.layer.markDirty();
          doc.invalidate();
          st.moved = true;
        }
        A.bus.emit('overlay');
        return;
      }
      if (st.tool === 'textbox' || st.tool === 'repath') {
        st.last = pt;
        st.points.push(pt);
        A.bus.emit('overlay');
        return;
      }
      if (st.tool === 'marquee' || st.tool === 'lasso' || st.tool === 'crop') {
        st.last = pt;
        st.points.push(pt);
        A.bus.emit('overlay');
        return;
      }
      if (st.tool === 'move') {
        const dx = pt.x - st.start.x, dy = pt.y - st.start.y;
        if (Math.abs(dx) + Math.abs(dy) < 1) return;
        st.moved = true;
        const c = st.layer.ctx;
        c.clearRect(0, 0, doc.width, doc.height);
        c.drawImage(st.baseCanvas, dx, dy);
        if (st.layer.mask) {
          const m = st.layer.mask.getContext('2d');
          m.clearRect(0, 0, doc.width, doc.height);
          m.drawImage(st.baseMask, dx, dy);
        }
        st.layer.markDirty();
        doc.invalidate();
        return;
      }
      /* 笔迹防抖：按首选项 brushSmooth（0–0.9）把上一个采样点向当前点靠拢，越小越跟手 */
      const smooth = (this.stroke && this.stroke.tool === 'brush' && A.Prefs) ? (A.Prefs.get('brushSmooth') || 0) : 0;
      if (smooth > 0 && st.last) {
        const k = Math.max(0, Math.min(0.9, smooth));
        pt = { x: st.last.x + (pt.x - st.last.x) * (1 - k), y: st.last.y + (pt.y - st.last.y) * (1 - k) };
      }
      this.dab(pt, st.last);
      st.last = pt;
    },

    end(doc, pt) {
      if (!doc) return;
      const st = this.stroke;
      if (this.tf && this.tf.doc === doc) return this.tfEnd();
      if (this.pen && this.pen.doc === doc) { this.penEnd(); return; }
      if (this.crop && this.crop.doc === doc) { this.crop.dragStart = null; A.bus.emit('overlay'); return; }
      if (!st || st.doc !== doc) return;
      this.stroke = null;

      if (st.tool === 'gradient') { this.drawGradient(st, st.start, pt); return; }
      if (st.tool === 'textbox') { this.finishTextBox(doc, st, pt); A.bus.emit('overlay'); return; }
      if (st.tool === 'repath') { this.finishRepath(doc, st, pt); A.bus.emit('overlay'); return; }
      if (st.tool === 'pathnode') {
        if (st.moved) {
          this.pushPathHistory(doc, st.layer, st.before, U.clone(st.layer.text.path), '编辑文字路径节点');
          A.bus.emit('toast', '路径节点已更新', 'ok');
        }
        A.bus.emit('overlay');
        return;
      }
      if (st.tool === 'marquee' || st.tool === 'lasso' || st.tool === 'crop') {
        if (st.tool === 'crop') { A.bus.emit('overlay'); return; }
        const pts = st.points;
        const r = U.clampRect({
          x: Math.min(st.start.x, pt.x), y: Math.min(st.start.y, pt.y),
          w: Math.abs(pt.x - st.start.x), h: Math.abs(pt.y - st.start.y)
        }, doc.width, doc.height);
        let mask = null;
        if (st.tool === 'marquee' && r.w > 1 && r.h > 1) mask = maskFromRect(doc, r, false);
        if (st.tool === 'lasso' && pts.length > 3) {
          let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
          pts.forEach((p) => { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); });
          if (maxX - minX > 2 && maxY - minY > 2) mask = maskFromPath(doc, pts);
        }
        if (mask) {
          if (+this.opts.feather > 0) {
            const c = U.canvas(mask.width, mask.height), x = c.getContext('2d');
            x.filter = 'blur(' + (+this.opts.feather) + 'px)';
            x.drawImage(mask, 0, 0);
            mask = c;
          }
          combineSelection(doc, mask, this.opts.selMode);
        } else if (!pt || (Math.abs(pt.x - st.start.x) < 2 && Math.abs(pt.y - st.start.y) < 2)) {
          if (this.opts.selMode === 'new') doc.deselect();
        }
        A.bus.emit('overlay');
        return;
      }
      if (st.tool === 'shape') {
        const prev = this.shapePreview;
        this.shapePreview = null;
        if (prev) this.drawShape(doc, prev.start, pt);
        A.bus.emit('overlay');
        return;
      }
      if (st.tool === 'move') {
        if (st.moved) {
          const beforeC = U.copyCanvas(st.baseCanvas), afterC = U.copyCanvas(st.layer.canvas);
          const beforeM = st.baseMask, afterM = st.layer.mask ? U.copyCanvas(st.layer.mask) : null;
          doc.history.push('移动图层',
            () => {
              st.layer.canvas = U.copyCanvas(beforeC); st.layer.ctx = st.layer.canvas.getContext('2d');
              st.layer.mask = beforeM ? U.copyCanvas(beforeM) : null;
              st.layer.markDirty(); doc.invalidate();
            },
            () => {
              st.layer.canvas = U.copyCanvas(afterC); st.layer.ctx = st.layer.canvas.getContext('2d');
              st.layer.mask = afterM ? U.copyCanvas(afterM) : null;
              st.layer.markDirty(); doc.invalidate();
            });
          A.bus.emit('layers', doc);
        }
        return;
      }
      if (st.tool === 'marquee' || st.tool === 'lasso') return;
      if (['brush', 'pencil', 'eraser', 'clone', 'smudge', 'dodge', 'burn', 'blur'].includes(st.tool)) {
        if (A.Float && A.Float.flushPending && st.target !== 'mask') A.Float.flushPending(st.layer);
        if (st.rect) {
          pushTargetHistory(doc, st.layer, st.target === 'mask', st.before,
            ({ brush: '画笔', pencil: '铅笔', eraser: '橡皮', clone: '仿制图章', smudge: '涂抹', dodge: '减淡', burn: '加深', blur: '模糊' })[st.tool]);
          doc.invalidate();
        }
      }
    },

    dblclick(doc, pt) {
      if (this.tool === 'pen' && this.pen) { this.finishPen(doc); return; }
      if (this.tool === 'text') {
        const al = doc.active();
        const path = this.pathNodesOf(al);
        if (path) {
          const i = this.pathNodeAt(al, pt);
          if (i >= 0 && path.length > 2) {
            const before = U.clone(path);
            path.splice(i, 1);
            al.renderText(); al.markDirty(); doc.invalidate();
            this.pushPathHistory(doc, al, before, U.clone(path), '删除路径节点');
            A.bus.emit('overlay');
            return;
          }
        }
      }
      if (this.poly && this.poly.doc === doc && this.poly.pts.length > 2) {
        const mask = maskFromPath(doc, this.poly.pts);
        this.poly = null;
        combineSelection(doc, mask, this.opts.selMode);
        A.bus.emit('overlay');
      }
    },

    /* 段落文字框 / 路径文字：拖拽结束后创建 */
    finishTextBox(doc, st, pt) {
      const mode = st.mode;
      let l = null;
      if (mode === 'paragraph') {
        let x = Math.min(st.start.x, pt.x), y = Math.min(st.start.y, pt.y);
        let w = Math.abs(pt.x - st.start.x), h = Math.abs(pt.y - st.start.y);
        if (w < 16 || h < 16) {
          w = Math.max(240, Math.min(doc.width - x, doc.width * 0.44));
          h = Math.max(150, Math.min(doc.height - y, doc.height * 0.34));
          x = Math.min(x, Math.max(0, doc.width - w));
          y = Math.min(y, Math.max(0, doc.height - h));
        }
        l = A.newText(doc, '双击编辑段落文字', x, y, Math.max(20, Math.round(Math.min(96, h / 6))),
          { mode: 'paragraph', boxW: w, boxH: h, _boxSet: true });
        l.name = '段落文字';
      } else {
        const path = this.simplifyPath(st.points);
        if (path.length < 2) return;
        l = A.newText(doc, '沿路径排版文字', path[0].x, path[0].y, Math.max(22, Math.round(doc.width / 20)),
          { mode: 'path', path });
        l.name = '路径文字';
      }
      doc.addLayer(l);
      doc.activeId = l.id;
      doc.history.push('新建文字图层',
        () => { doc.removeLayer(l.id); doc.invalidate(); },
        () => { doc.layers.push(l); doc.activeId = l.id; doc.invalidate(); });
      A.bus.emit('layers', doc);
      A.bus.emit('text:new', l);
    },

    finishRepath(doc, st, pt) {
      const layer = st.layer;
      if (!layer || !layer.text) return;
      const path = this.simplifyPath(st.points);
      if (path.length < 2) { this.opts.pathLayer = null; return; }
      const before = U.clone(layer.text.path);
      const after = path.map((p) => ({ x: p.x, y: p.y }));
      layer.text.path = after;
      layer.text.mode = 'path';
      layer.text.x = after[0].x;
      layer.text.y = after[0].y;
      layer.renderText();
      layer.markDirty();
      doc.invalidate();
      doc.history.push('重绘文字路径',
        () => { layer.text.path = U.clone(before); layer.renderText(); layer.markDirty(); doc.invalidate(); },
        () => { layer.text.path = U.clone(after); layer.renderText(); layer.markDirty(); doc.invalidate(); });
      this.opts.pathLayer = null;
      A.bus.emit('layers', doc);
      A.bus.emit('toast', '路径已更新', 'ok');
    },

    simplifyPath(points) {
      const out = [];
      (points || []).forEach((p) => {
        if (!p || !isFinite(p.x) || !isFinite(p.y)) return;
        const last = out[out.length - 1];
        if (!last || Math.hypot(p.x - last.x, p.y - last.y) >= 3) out.push({ x: p.x, y: p.y });
      });
      if (out.length === 1) out.push({ x: out[0].x + 1, y: out[0].y });
      return out;
    },

    /* ================= 路径文字节点编辑 ================= */
    nodeRadius() { return 7 / (this._zoom || 1); },
    pathNodesOf(layer) {
      if (!layer || !layer.text || layer.text.mode !== 'path') return null;
      const p = layer.text.path;
      return (Array.isArray(p) && p.length > 1) ? p : null;
    },
    pathNodeAt(layer, pt) {
      const path = this.pathNodesOf(layer);
      if (!path || !pt) return -1;
      const r = this.nodeRadius() * 1.7;
      for (let i = 0; i < path.length; i++) {
        if (Math.hypot(pt.x - path[i].x, pt.y - path[i].y) <= r) return i;
      }
      return -1;
    },
    pathSegAt(layer, pt) {
      const path = this.pathNodesOf(layer);
      if (!path || !pt) return null;
      let best = null, bd = this.nodeRadius() * 1.7;
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i], b = path[i + 1];
        const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1;
        let tt = ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / L2;
        tt = Math.max(0, Math.min(1, tt));
        const d = Math.hypot(pt.x - (a.x + dx * tt), pt.y - (a.y + dy * tt));
        if (d < bd) { bd = d; best = { index: i, t: tt }; }
      }
      return best;
    },
    pushPathHistory(doc, layer, before, after, label) {
      doc.history.push(label || '编辑文字路径',
        () => { layer.text.path = U.clone(before); layer.renderText(); layer.markDirty(); doc.invalidate(); },
        () => { layer.text.path = U.clone(after); layer.renderText(); layer.markDirty(); doc.invalidate(); });
      A.bus.emit('layers', doc);
    },

    /* ================= 钢笔：贝塞尔路径 ================= */
    penRadius() { return 7 / (this._zoom || 1); },
    penHit(doc, pt) {
      const pen = this.pen;
      if (!pen || !pt) return null;
      const r = this.penRadius() * 1.6;
      for (let i = pen.points.length - 1; i >= 0; i--) {
        const p = pen.points[i];
        for (const which of ['c1', 'c2']) {
          const h = p[which];
          if (h && Math.hypot(pt.x - h.x, pt.y - h.y) <= r) return { kind: 'handle', index: i, which };
        }
        if (Math.hypot(pt.x - p.x, pt.y - p.y) <= r) return { kind: 'point', index: i };
      }
      return null;
    },
    penBegin(doc, pt, ev) {
      if (!this.pen || this.pen.doc !== doc) this.pen = { doc, points: [], drag: null, hover: null, fromLayer: null };
      const pen = this.pen;
      const hit = this.penHit(doc, pt);
      if (hit) {
        /* 点第一个锚点 = 闭合路径并结束 */
        if (hit.kind === 'point' && hit.index === 0 && pen.points.length > 2) {
          this.finishPen(doc);
          return;
        }
        if (hit.kind === 'point') {
          const p = pen.points[hit.index];
          pen.drag = { kind: 'point', index: hit.index, start: pt, orig: U.clone(p), moved: false };
        } else {
          pen.drag = { kind: 'handle', index: hit.index, which: hit.which, moved: false };
        }
        A.bus.emit('overlay');
        return;
      }
      const p = { x: pt.x, y: pt.y };
      pen.points.push(p);
      pen.drag = { kind: 'new', index: pen.points.length - 1, start: pt, moved: false };
      A.bus.emit('overlay');
    },
    penMove(pt, ev) {
      const pen = this.pen;
      if (!pen) return;
      pen.hover = { x: pt.x, y: pt.y };
      const d = pen.drag;
      if (!d) { A.bus.emit('overlay'); return; }
      const arr = pen.points;
      const p = arr[d.index];
      if (!p) { pen.drag = null; return; }
      if (d.kind === 'point') {
        const dx = pt.x - d.orig.x, dy = pt.y - d.orig.y;
        p.x = d.orig.x + dx; p.y = d.orig.y + dy;
        if (d.orig.c1) p.c1 = { x: d.orig.c1.x + dx, y: d.orig.c1.y + dy };
        if (d.orig.c2) p.c2 = { x: d.orig.c2.x + dx, y: d.orig.c2.y + dy };
        d.moved = Math.hypot(dx, dy) > 0.5;
      } else if (d.kind === 'handle') {
        p[d.which] = { x: pt.x, y: pt.y };
        if (!(ev && ev.altKey)) {
          const other = d.which === 'c1' ? 'c2' : 'c1';
          p[other] = { x: p.x * 2 - pt.x, y: p.y * 2 - pt.y };
        }
        d.moved = true;
      } else {
        const dx = pt.x - d.start.x, dy = pt.y - d.start.y;
        if (Math.hypot(dx, dy) > 2) {
          p.c2 = { x: pt.x, y: pt.y };
          p.c1 = { x: p.x * 2 - pt.x, y: p.y * 2 - pt.y };
          d.moved = true;
        }
      }
      A.bus.emit('overlay');
    },
    penEnd() {
      const pen = this.pen;
      if (pen && pen.drag && pen.drag.kind === 'new' && !pen.drag.moved) {
        /* 只是点了一个新锚点，保持吸附状态 */
      }
      if (pen) pen.drag = null;
      A.bus.emit('overlay');
    },
    cancelPen() {
      this.pen = null;
      A.bus.emit('overlay');
    },
    finishPen(doc) {
      const pen = this.pen;
      if (!pen || pen.points.length < 2) { this.pen = null; A.bus.emit('overlay'); return; }
      const path = U.clone(pen.points);
      const act = doc ? doc.active() : null;
      this.pen = null;
      if (act && act.text && act.text.mode === 'path') {
        const before = U.clone(act.text.path);
        act.text.path = path;
        act.text.x = path[0].x; act.text.y = path[0].y;
        act.renderText(); act.markDirty(); doc.invalidate();
        doc.history.push('重绘文字路径',
          () => { act.text.path = U.clone(before); act.renderText(); act.markDirty(); doc.invalidate(); },
          () => { act.text.path = U.clone(path); act.renderText(); act.markDirty(); doc.invalidate(); });
        A.bus.emit('layers', doc);
        A.bus.emit('toast', '路径已套用到文字层', 'ok');
      } else if (doc) {
        const size = Math.max(22, Math.round(doc.width / 20));
        const l = A.newText(doc, '沿路径排版文字', path[0].x, path[0].y, size, { mode: 'path', path });
        l.name = '路径文字';
        doc.addLayer(l);
        doc.activeId = l.id;
        doc.history.push('新建路径文字',
          () => { doc.removeLayer(l.id); doc.invalidate(); },
          () => { doc.layers.push(l); doc.activeId = l.id; doc.invalidate(); });
        A.bus.emit('layers', doc);
        A.bus.emit('text:new', l);
        A.bus.emit('toast', '已按钢笔路径创建文字层', 'ok');
      }
      A.bus.emit('overlay');
    },

    /* ================= 绘制 ================= */
    dab(pt, from) {
      const st = this.stroke;
      if (!st) return;
      const tool = st.tool;
      if (tool === 'smudge') return this.smudge(st, pt, from || pt);
      if (tool === 'dodge' || tool === 'burn' || tool === 'blur') return this.pixelBrush(st, pt, from || pt);
      this.strokeSegment(st, from || pt, pt);
    },

    rectFor(st, from, to) {
      const size = Math.max(1, +this.opts.size);
      const pad = 3;
      return U.clampRect({
        x: Math.min(from.x, to.x) - size / 2 - pad,
        y: Math.min(from.y, to.y) - size / 2 - pad,
        w: Math.abs(to.x - from.x) + size + pad * 2,
        h: Math.abs(to.y - from.y) + size + pad * 2
      }, st.doc.width, st.doc.height);
    },

    strokeSegment(st, from, to) {
      const doc = st.doc;
      /* 32 位精度：画笔/铅笔/橡皮直接写 Float32 缓冲 */
      if (doc.precision === '32' && A.Float && A.Float.stroke && st.target !== 'mask'
          && (st.tool === 'brush' || st.tool === 'pencil' || st.tool === 'eraser')) {
        const c = U.hexToRgb(st.color);
        const r = A.Float.stroke(doc, st.layer, from, to, {
          size: +this.opts.size,
          hardness: U.clamp(+this.opts.hardness / 100, 0, 1),
          flow: U.clamp(+this.opts.flow / 100, 0.02, 1),
          opacity: U.clamp(+this.opts.opacity / 100, 0.01, 1),
          spacing: U.clamp(+this.opts.spacing / 100, 0.03, 1),
          color: c,
          erase: !!st.erase,
          defer: true
        });
        if (r) { st.rect = U.unionRect(st.rect, r.rect); return; }
      }
      const rect = this.rectFor(st, from, to);
      if (rect.w < 1 || rect.h < 1) return;
      const tile = U.canvas(rect.w, rect.h), tc = tile.getContext('2d');
      const ox = -rect.x, oy = -rect.y;
      const size = Math.max(1, +this.opts.size);
      const stamp = st.stamp, ss = stamp.width;

      if (st.tool === 'pencil') {
        tc.strokeStyle = st.color;
        tc.lineWidth = size;
        tc.lineCap = 'round'; tc.lineJoin = 'round';
        tc.beginPath();
        tc.moveTo(from.x + ox, from.y + oy);
        tc.lineTo(to.x + ox, to.y + oy);
        tc.stroke();
      } else {
        const dist = Math.hypot(to.x - from.x, to.y - from.y);
        const step = Math.max(1, size * U.clamp(+this.opts.spacing / 100, 0.03, 1));
        const n = Math.max(1, Math.ceil(dist / step));
        tc.globalAlpha = U.clamp(+this.opts.flow / 100, 0.02, 1);
        for (let i = 1; i <= n; i++) {
          const t = i / n;
          const dx = from.x + (to.x - from.x) * t, dy = from.y + (to.y - from.y) * t;
          if (st.tool === 'clone' && st.snap) {
            const sx = dx + st.cloneOffset.x - ss / 2, sy = dy + st.cloneOffset.y - ss / 2;
            const tmp = U.canvas(ss, ss), tcx = tmp.getContext('2d');
            tcx.drawImage(st.snap, sx, sy, ss, ss, 0, 0, ss, ss);
            tcx.globalCompositeOperation = 'destination-in';
            tcx.drawImage(stamp, 0, 0);
            tc.drawImage(tmp, dx + ox - ss / 2, dy + oy - ss / 2);
          } else {
            tc.drawImage(stamp, dx + ox - ss / 2, dy + oy - ss / 2);
          }
        }
        tc.globalAlpha = 1;
      }
      if (doc.sel) {
        tc.globalCompositeOperation = 'destination-in';
        tc.drawImage(doc.sel.canvas, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
        tc.globalCompositeOperation = 'source-over';
      }
      const target = st.target === 'mask' ? st.layer.mask : st.layer.canvas;
      const tcx = target.getContext('2d');
      tcx.save();
      tcx.globalAlpha = U.clamp(+this.opts.opacity / 100, 0.01, 1);
      tcx.globalCompositeOperation = st.erase ? 'destination-out' : 'source-over';
      tcx.drawImage(tile, rect.x, rect.y);
      tcx.restore();
      st.layer.markDirty();
      doc.invalidate(rect);
      st.rect = U.unionRect(st.rect, rect);
    },

    smudge(st, pt, from) {
      const doc = st.doc, rect = this.rectFor(st, from, pt);
      if (rect.w < 1 || rect.h < 1) return;
      const tile = U.canvas(rect.w, rect.h), tc = tile.getContext('2d');
      const ox = -rect.x, oy = -rect.y;
      const size = Math.max(1, +this.opts.size);
      const dx = (pt.x - from.x) * 0.9, dy = (pt.y - from.y) * 0.9;
      tc.save();
      tc.beginPath();
      tc.arc(pt.x + ox, pt.y + oy, size / 2, 0, TAU);
      tc.clip();
      tc.globalAlpha = 0.5;
      tc.drawImage(st.snap, pt.x - dx - size / 2, pt.y - dy - size / 2, size, size, pt.x + ox - size / 2, pt.y + oy - size / 2, size, size);
      tc.restore();
      if (doc.sel) {
        tc.globalCompositeOperation = 'destination-in';
        tc.drawImage(doc.sel.canvas, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
      }
      st.layer.ctx.drawImage(tile, rect.x, rect.y);
      st.layer.markDirty();
      doc.invalidate(rect);
      st.rect = U.unionRect(st.rect, rect);
    },

    pixelBrush(st, pt, from) {
      const doc = st.doc, rect = this.rectFor(st, from, pt);
      if (rect.w < 1 || rect.h < 1) return;
      const tile = U.canvas(rect.w, rect.h), tc = tile.getContext('2d');
      const size = Math.max(1, +this.opts.size);
      tc.drawImage(st.stamp, pt.x - rect.x - size / 2, pt.y - rect.y - size / 2);
      const mask = tc.getImageData(0, 0, rect.w, rect.h).data;
      const layerCtx = st.layer.ctx;
      const img = layerCtx.getImageData(rect.x, rect.y, rect.w, rect.h);
      const src = new Uint8ClampedArray(img.data);
      let blur = null;
      if (st.tool === 'blur') {
        blur = new Uint8ClampedArray(img.data);
        A.Adjust.blurData(blur, rect.w, rect.h, Math.max(1, size / 12));
      }
      const strength = (st.tool === 'blur' ? 0.55 : 0.09);
      for (let i = 0; i < img.data.length; i += 4) {
        const a = (mask[i + 3] / 255) * U.clamp(+this.opts.flow / 100, 0, 1);
        if (a <= 0.002) continue;
        if (st.tool === 'blur') {
          for (let c = 0; c < 3; c++) img.data[i + c] = src[i + c] + (blur[i + c] - src[i + c]) * a * strength * 2;
        } else {
          const f = st.tool === 'dodge' ? 1 + strength * a * 2.2 : 1 - strength * a * 2.2;
          for (let c = 0; c < 3; c++) img.data[i + c] = src[i + c] * f;
        }
      }
      layerCtx.putImageData(img, rect.x, rect.y);
      st.layer.markDirty();
      doc.invalidate(rect);
      st.rect = U.unionRect(st.rect, rect);
    },

    drawGradient(st, start, end) {
      const doc = st.doc, layer = st.layer;
      if (!layer) return;
      const before = U.copyCanvas(layer.canvas);
      const r = U.clampRect({
        x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
        w: Math.abs(end.x - start.x), h: Math.abs(end.y - start.y)
      }, doc.width, doc.height);
      if (r.w < 1 || r.h < 1) return;
      const c = U.canvas(doc.width, doc.height), x = c.getContext('2d');
      let g;
      if (this.opts.gradientType === 'radial') {
        const rad = Math.max(2, Math.hypot(end.x - start.x, end.y - start.y));
        g = x.createRadialGradient(start.x, start.y, 0, start.x, start.y, rad);
      } else {
        g = x.createLinearGradient(start.x, start.y, end.x, end.y);
      }
      const fg = A.State.fg, bg = A.State.bg;
      if (this.opts.gradientStyle === 'fg') { g.addColorStop(0, fg); g.addColorStop(1, U.rgba(fg, 0)); }
      else if (this.opts.gradientStyle === 'fg-bg') { g.addColorStop(0, fg); g.addColorStop(1, bg); }
      else { g.addColorStop(0, '#ff4d4d'); g.addColorStop(0.2, '#ffd24d'); g.addColorStop(0.4, '#5dff8a'); g.addColorStop(0.6, '#4dc9ff'); g.addColorStop(0.8, '#8a5dff'); g.addColorStop(1, '#ff4dd2'); }
      if (this.opts.reverse) { /* 保持简单：反向通过交换端点实现 */ }
      x.fillStyle = g;
      x.fillRect(r.x, r.y, r.w, r.h);
      if (doc.sel) {
        x.globalCompositeOperation = 'destination-in';
        x.drawImage(doc.sel.canvas, 0, 0);
      }
      layer.ctx.drawImage(c, 0, 0);
      layer.markDirty();
      const after = U.copyCanvas(layer.canvas);
      doc.history.push('渐变填充',
        () => { layer.canvas = U.copyCanvas(before); layer.ctx = layer.canvas.getContext('2d'); layer.markDirty(); doc.invalidate(); },
        () => { layer.canvas = U.copyCanvas(after); layer.ctx = layer.canvas.getContext('2d'); layer.markDirty(); doc.invalidate(); });
      doc.invalidate();
      A.bus.emit('layers', doc);
    },

    bucket(doc, pt) {
      const layer = doc.active();
      if (!layer || layer.type === 'adjust') { A.bus.emit('toast', '请选择像素图层'); return; }
      if (doc.precision === '32' && A.Float && A.Float.fillLayer) {
        const r = A.Float.fillLayer(doc, layer, pt, A.State.fg, +this.opts.tolerance, !!this.opts.contiguous);
        if (r) { A.bus.emit('toast', '填充 ' + r.pixels + ' 像素（32 位浮点）', 'ok'); return; }
      }
      const before = U.copyCanvas(layer.canvas);
      const mask = floodMask(layer.canvas, pt.x, pt.y, +this.opts.tolerance, !!this.opts.contiguous);
      if (!mask) return;
      const c = U.canvas(doc.width, doc.height), x = c.getContext('2d');
      x.fillStyle = A.State.fg;
      x.fillRect(0, 0, doc.width, doc.height);
      x.globalCompositeOperation = 'destination-in';
      x.drawImage(mask, 0, 0);
      if (doc.sel) x.drawImage(doc.sel.canvas, 0, 0);
      layer.ctx.drawImage(c, 0, 0);
      layer.markDirty();
      const after = U.copyCanvas(layer.canvas);
      doc.history.push('油漆桶填充',
        () => { layer.canvas = U.copyCanvas(before); layer.ctx = layer.canvas.getContext('2d'); layer.markDirty(); doc.invalidate(); },
        () => { layer.canvas = U.copyCanvas(after); layer.ctx = layer.canvas.getContext('2d'); layer.markDirty(); doc.invalidate(); });
      doc.invalidate();
      A.bus.emit('layers', doc);
    },

    drawShape(doc, start, end) {
      const layer = doc.active();
      if (!layer || layer.type === 'adjust') return;
      const before = U.copyCanvas(layer.canvas);
      const r = U.clampRect({
        x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
        w: Math.abs(end.x - start.x), h: Math.abs(end.y - start.y)
      }, doc.width, doc.height);
      if (r.w < 2 || r.h < 2) return;
      const c = U.canvas(doc.width, doc.height), x = c.getContext('2d');
      x.fillStyle = A.State.fg;
      x.strokeStyle = A.State.bg;
      x.lineWidth = Math.max(1, +this.opts.strokeWidth);
      const k = this.opts.shape;
      x.beginPath();
      if (k === 'ellipse') x.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, TAU);
      else if (k === 'line') { x.moveTo(start.x, start.y); x.lineTo(end.x, end.y); }
      else if (k === 'star') {
        const p = starPath(r.x + r.w / 2, r.y + r.h / 2, Math.min(r.w, r.h) / 2, Math.min(r.w, r.h) / 4.6, 5);
        x.fill(p);
      } else if (k === 'triangle') {
        x.moveTo(r.x + r.w / 2, r.y);
        x.lineTo(r.x + r.w, r.y + r.h);
        x.lineTo(r.x, r.y + r.h);
        x.closePath();
      } else x.rect(r.x, r.y, r.w, r.h);
      if (k !== 'line' && k !== 'star' && this.opts.fill) x.fill();
      if (k === 'star' && !this.opts.fill) x.stroke();
      if (this.opts.stroke || k === 'line') x.stroke();
      if (doc.sel) {
        x.globalCompositeOperation = 'destination-in';
        x.drawImage(doc.sel.canvas, 0, 0);
      }
      layer.ctx.drawImage(c, 0, 0);
      layer.markDirty();
      const after = U.copyCanvas(layer.canvas);
      doc.history.push('绘制形状',
        () => { layer.canvas = U.copyCanvas(before); layer.ctx = layer.canvas.getContext('2d'); layer.markDirty(); doc.invalidate(); },
        () => { layer.canvas = U.copyCanvas(after); layer.ctx = layer.canvas.getContext('2d'); layer.markDirty(); doc.invalidate(); });
      doc.invalidate();
      A.bus.emit('layers', doc);
    },

    /* ================= 裁剪 ================= */
    ratioRect(a, b) {
      let r = {
        x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
        w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y)
      };
      const ratio = this.opts.ratio;
      if (ratio && ratio !== 'free') {
        const [rw, rh] = ratio.split(':').map(Number);
        const target = rw / rh;
        if (r.w / r.h > target) r.w = r.h * target; else r.h = r.w / target;
      }
      return r;
    },
    commitCrop(doc) {
      const c = this.crop;
      if (!c || !c.rect || c.rect.w < 4 || c.rect.h < 4) { this.crop = null; return false; }
      const snap = doc.snapshot();
      const rect = c.rect;
      doc.crop(rect);
      const afterSnap = doc.snapshot();
      doc.history.push('裁剪',
        () => doc.restoreSnapshot(snap),
        () => doc.restoreSnapshot(afterSnap));
      this.crop = null;
      A.bus.emit('layers', doc);
      return true;
    },

    /* ================= 自由变换 ================= */
    startTransform(doc) {
      const layer = doc.active();
      if (!layer || layer.type === 'adjust') { A.bus.emit('toast', '请选择像素或文字图层'); return; }
      const b = U.contentBounds(layer.canvas, 2);
      if (!b) { A.bus.emit('toast', '图层是空的'); return; }
      this.tf = {
        doc, layer, box: b, angle: 0, sx: 1, sy: 1, tx: 0, ty: 0,
        before: U.copyCanvas(layer.canvas), mode: null,
        cx: b.x + b.w / 2, cy: b.y + b.h / 2
      };
      layer.visible = false;
      doc.invalidate();
      A.bus.emit('overlay');
    },
    tfCorners() {
      const t = this.tf; if (!t) return [];
      const cx = t.cx + t.tx, cy = t.cy + t.ty;
      const hw = (t.box.w * t.sx) / 2, hh = (t.box.h * t.sy) / 2;
      const cs = Math.cos(t.angle), sn = Math.sin(t.angle);
      const pts = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
      return pts.map(([x, y]) => ({ x: cx + x * cs - y * sn, y: cy + x * sn + y * cs }));
    },
    tfHit(pt) {
      const t = this.tf; if (!t) return null;
      const cs = this.tfCorners();
      const inside = (p) => {
        const cx = t.cx + t.tx, cy = t.cy + t.ty;
        const dx = p.x - cx, dy = p.y - cy;
        const lx = dx * Math.cos(-t.angle) - dy * Math.sin(-t.angle);
        const ly = dx * Math.sin(-t.angle) + dy * Math.cos(-t.angle);
        return Math.abs(lx) <= (t.box.w * t.sx) / 2 && Math.abs(ly) <= (t.box.h * t.sy) / 2;
      };
      const tol = 10;
      for (let i = 0; i < 4; i++) if (Math.hypot(cs[i].x - pt.x, cs[i].y - pt.y) < tol) return 'c' + i;
      const rp = this.tfRotHandle();
      if (Math.hypot(rp.x - pt.x, rp.y - pt.y) < tol + 4) return 'rot';
      if (inside(pt)) return 'move';
      return null;
    },
    tfRotHandle() {
      const t = this.tf; if (!t) return { x: 0, y: 0 };
      const cx = t.cx + t.tx, cy = t.cy + t.ty;
      const hh = (t.box.h * t.sy) / 2 + 26;
      return { x: cx + Math.sin(t.angle) * hh, y: cy - Math.cos(t.angle) * hh };
    },
    tfBegin(pt) {
      const hit = this.tfHit(pt);
      if (!hit) return;
      this.tf.mode = hit;
      this.tf.dragStart = pt;
      this.tf.startState = { tx: this.tf.tx, ty: this.tf.ty, sx: this.tf.sx, sy: this.tf.sy, angle: this.tf.angle };
    },
    tfMove(pt, shift) {
      const t = this.tf;
      if (!t.mode) return;
      const s = t.startState;
      if (t.mode === 'move') {
        t.tx = s.tx + (pt.x - t.dragStart.x);
        t.ty = s.ty + (pt.y - t.dragStart.y);
      } else if (t.mode === 'rot') {
        const cx = t.cx + t.tx, cy = t.cy + t.ty;
        t.angle = Math.atan2(pt.y - cy, pt.x - cx) + Math.PI / 2;
        if (shift) t.angle = Math.round(t.angle / (Math.PI / 12)) * (Math.PI / 12);
      } else {
        const cx = t.cx + t.tx, cy = t.cy + t.ty;
        const dx = pt.x - cx, dy = pt.y - cy;
        const lx = dx * Math.cos(-t.angle) - dy * Math.sin(-t.angle);
        const ly = dx * Math.sin(-t.angle) + dy * Math.cos(-t.angle);
        t.sx = Math.max(0.02, Math.abs(lx) * 2 / t.box.w);
        t.sy = Math.max(0.02, Math.abs(ly) * 2 / t.box.h);
        if (shift) { const k = Math.max(t.sx, t.sy); t.sx = t.sy = k; }
      }
      A.bus.emit('overlay');
    },
    tfEnd() { },
    commitTransform(doc) {
      const t = this.tf;
      if (!t || t.doc !== doc) return false;
      const layer = t.layer;
      const c = U.canvas(doc.width, doc.height), x = c.getContext('2d');
      x.translate(t.cx + t.tx, t.cy + t.ty);
      x.rotate(t.angle);
      x.scale(t.sx, t.sy);
      x.translate(-t.cx, -t.cy);
      x.drawImage(t.before, 0, 0);
      layer.canvas = c; layer.ctx = x;
      layer.visible = true;
      layer.markDirty();
      const after = U.copyCanvas(c);
      doc.history.push('自由变换',
        () => { layer.canvas = U.copyCanvas(t.before); layer.ctx = layer.canvas.getContext('2d'); layer.visible = true; layer.markDirty(); doc.invalidate(); },
        () => { layer.canvas = U.copyCanvas(after); layer.ctx = layer.canvas.getContext('2d'); layer.visible = true; layer.markDirty(); doc.invalidate(); });
      this.tf = null;
      doc.invalidate();
      A.bus.emit('layers', doc);
      return true;
    },
    cancelTransform() {
      const t = this.tf;
      if (!t) return;
      t.layer.visible = true;
      t.layer.markDirty();
      this.tf = null;
      t.doc.invalidate();
      A.bus.emit('overlay');
    },
    nudge(dx, dy) {
      const doc = A.State.activeDoc();
      if (!doc) return;
      const layer = doc.active();
      if (!layer) return;
      const before = U.copyCanvas(layer.canvas);
      const c = U.copyCanvas(layer.canvas);
      layer.ctx.clearRect(0, 0, doc.width, doc.height);
      layer.ctx.drawImage(c, dx, dy);
      layer.markDirty(); doc.invalidate();
      pushTargetHistory(doc, layer, false, before, '轻移图层');
    },

    /* ================= 遮罩 ================= */
    addMask(doc, layer) {
      if (!layer || layer.mask) return;
      const m = U.canvas(doc.width, doc.height);
      const x = m.getContext('2d');
      x.fillStyle = '#fff';
      x.fillRect(0, 0, doc.width, doc.height);
      layer.mask = m; layer.maskEnabled = true; layer.maskEdit = true;
      layer.markDirty(); doc.invalidate();
      A.bus.emit('layers', doc);
    },

    /* ================= 覆盖层 ================= */
    drawOverlay(ctx, view, doc, cursor, phase) {
      if (!doc) return;
      const toS = view.toScreen;
      const zoom = view.zoom;
      this._zoom = zoom;

      // 选区蚂蚁线
      if (doc.sel) {
        if (!doc.sel.paths) {
          try { doc.sel.paths = traceMask(doc.sel.canvas, 14000); } catch (e) { doc.sel.paths = []; }
        }
        ctx.save();
        ctx.lineWidth = 1;
        for (const path of doc.sel.paths) {
          if (!path.length) continue;
          ctx.beginPath();
          for (let i = 0; i < path.length; i++) {
            const s = toS({ x: path[i][0], y: path[i][1] });
            if (i) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y);
          }
          ctx.strokeStyle = '#000';
          ctx.setLineDash([4, 4]);
          ctx.lineDashOffset = -phase;
          ctx.stroke();
          ctx.strokeStyle = '#fff';
          ctx.lineDashOffset = -phase + 4;
          ctx.stroke();
        }
        ctx.restore();
      }

      // 裁剪
      if (this.crop && this.crop.rect) {
        const r = this.crop.rect;
        const a = toS({ x: r.x, y: r.y }), b = toS({ x: r.x + r.w, y: r.y + r.h });
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,.55)';
        ctx.fillRect(0, 0, view.width, view.height);
        ctx.clearRect(a.x, a.y, b.x - a.x, b.y - a.y);
        /* 取消遮罩的区域要重新画出画面，否则裁剪框内是空的 */
        if (doc.comp) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y);
          ctx.clip();
          try { ctx.drawImage(doc.comp, view.ox, view.oy, doc.width * zoom, doc.height * zoom); } catch (e) { /* 尺寸不一致时忽略 */ }
          ctx.restore();
        }
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1;
        ctx.strokeRect(a.x + .5, a.y + .5, b.x - a.x, b.y - a.y);
        ctx.strokeStyle = 'rgba(255,255,255,.4)';
        for (let i = 1; i < 3; i++) {
          const x = a.x + ((b.x - a.x) * i) / 3, y = a.y + ((b.y - a.y) * i) / 3;
          ctx.beginPath(); ctx.moveTo(x, a.y); ctx.lineTo(x, b.y); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(a.x, y); ctx.lineTo(b.x, y); ctx.stroke();
        }
        ctx.restore();
      }

      // 矩形/套索预览
      if (this.stroke && (this.stroke.tool === 'marquee' || this.stroke.tool === 'lasso')) {
        const st = this.stroke;
        ctx.save();
        ctx.strokeStyle = '#fff';
        ctx.setLineDash([4, 3]);
        if (st.tool === 'marquee') {
          const a = toS(st.start), b = toS(st.last);
          ctx.strokeRect(Math.min(a.x, b.x) + .5, Math.min(a.y, b.y) + .5, Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        } else {
          ctx.beginPath();
          st.points.forEach((p, i) => { const s = toS(p); if (i) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y); });
          ctx.stroke();
        }
        ctx.restore();
      }

      // 多边形套索
      if (this.poly && this.poly.doc === doc) {
        const pts = this.poly.pts;
        ctx.save();
        ctx.strokeStyle = '#fff'; ctx.setLineDash([4, 3]);
        ctx.beginPath();
        pts.forEach((p, i) => { const s = toS(p); if (i) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y); });
        if (cursor.inside) { const s = toS(cursor); ctx.lineTo(s.x, s.y); }
        ctx.stroke();
        ctx.fillStyle = '#fff';
        pts.forEach((p) => { const s = toS(p); ctx.fillRect(s.x - 2, s.y - 2, 4, 4); });
        ctx.restore();
      }

      // 形状预览
      if (this.shapePreview) {
        const a = toS(this.shapePreview.start), b = toS(this.shapePreview.end);
        ctx.save();
        ctx.strokeStyle = A.State.fg; ctx.lineWidth = 1.5; ctx.setLineDash([5, 3]);
        const k = this.opts.shape;
        if (k === 'ellipse') {
          ctx.beginPath();
          ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, TAU);
          ctx.stroke();
        } else if (k === 'line') {
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        } else {
          ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        }
        ctx.restore();
      }

      // 段落文字框 / 路径文字预览
      if (this.stroke && (this.stroke.tool === 'textbox' || this.stroke.tool === 'repath')) {
        const st = this.stroke;
        ctx.save();
        ctx.strokeStyle = '#9d8bff';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        if (st.tool === 'textbox' && st.mode === 'paragraph') {
          const a = toS(st.start), b = toS(st.last || st.start);
          const rx = Math.min(a.x, b.x), ry = Math.min(a.y, b.y);
          ctx.fillStyle = 'rgba(124,92,255,.08)';
          ctx.fillRect(rx, ry, Math.abs(b.x - a.x), Math.abs(b.y - a.y));
          ctx.strokeRect(rx + .5, ry + .5, Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        } else {
          ctx.beginPath();
          st.points.forEach((p, i) => { const s = toS(p); if (i) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y); });
          ctx.stroke();
        }
        ctx.restore();
      }

      // 渐变拖拽线
      if (this.stroke && this.stroke.tool === 'gradient') {
        const a = toS(this.stroke.start), b = toS(this.stroke.last);
        ctx.save();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.setLineDash([6, 4]);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(a.x, a.y, 3, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.arc(b.x, b.y, 3, 0, TAU); ctx.fill();
        ctx.restore();
      }

      // 钢笔路径：曲线 + 锚点 + 控制柄 + 橡皮筋
      if (this.pen && this.pen.doc === doc) {
        const pen = this.pen;
        const pts = pen.points;
        ctx.save();
        const sp = pts.map(toS);
        if (sp.length > 1) {
          ctx.beginPath();
          ctx.moveTo(sp[0].x, sp[0].y);
          for (let i = 1; i < pts.length; i++) {
            const a = pts[i - 1], b = pts[i];
            const c1 = a.c2 ? toS(a.c2) : sp[i - 1];
            const c2 = b.c1 ? toS(b.c1) : sp[i];
            ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, sp[i].x, sp[i].y);
          }
          ctx.strokeStyle = '#4f8cff';
          ctx.lineWidth = 1.6;
          ctx.stroke();
          // 橡皮筋到光标
          if (pen.hover && !pen.drag) {
            const lastP = pts[pts.length - 1];
            const h = toS(pen.hover);
            ctx.beginPath(); ctx.moveTo(sp[sp.length - 1].x, sp[sp.length - 1].y);
            const c1 = lastP.c2 ? toS(lastP.c2) : sp[sp.length - 1];
            ctx.quadraticCurveTo(c1.x, c1.y, h.x, h.y);
            ctx.strokeStyle = 'rgba(79,140,255,.5)';
            ctx.setLineDash([4, 4]); ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([]);
          }
        }
        // 控制柄
        pts.forEach((p) => {
          if (!p.c1 && !p.c2) return;
          const a = toS(p);
          [p.c1, p.c2].forEach((h) => {
            if (!h) return;
            const sh = toS(h);
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(sh.x, sh.y);
            ctx.strokeStyle = 'rgba(46,230,197,.8)'; ctx.lineWidth = 1; ctx.stroke();
            ctx.beginPath(); ctx.arc(sh.x, sh.y, 3, 0, TAU);
            ctx.fillStyle = '#2ee6c5'; ctx.fill();
          });
        });
        // 锚点
        sp.forEach((s, i) => {
          const dragging = pen.drag && pen.drag.index === i;
          ctx.beginPath(); ctx.rect(s.x - 4, s.y - 4, 8, 8);
          ctx.fillStyle = dragging ? '#4f8cff' : (i === 0 ? '#2ee6c5' : '#ffffff');
          ctx.strokeStyle = '#1f6fd0'; ctx.lineWidth = 1;
          ctx.fill(); ctx.stroke();
        });
        ctx.restore();
      }

      // 路径文字节点（选中路径层时一直显示，可直接拖）
      if (this.tool === 'text' && doc.active()) {
        const al = doc.active();
        const nodes = this.pathNodesOf(al);
        if (nodes && (!this.stroke || this.stroke.tool === 'pathnode' || this.stroke.tool === 'repath')) {
          ctx.save();
          nodes.forEach((p, i) => {
            const s = toS(p);
            const on = this.stroke && this.stroke.tool === 'pathnode' && this.stroke.index === i;
            ctx.beginPath();
            ctx.rect(s.x - 4, s.y - 4, 8, 8);
            ctx.fillStyle = on ? '#4f8cff' : '#ffffff';
            ctx.strokeStyle = '#1f6fd0';
            ctx.lineWidth = 1;
            ctx.fill(); ctx.stroke();
          });
          /* 端点加个圆点，方便看出路径方向 */
          const first = toS(nodes[0]), last = toS(nodes[nodes.length - 1]);
          ctx.fillStyle = '#2ee6c5';
          ctx.beginPath(); ctx.arc(first.x, first.y, 2.5, 0, TAU); ctx.fill();
          ctx.fillStyle = '#ff6b9d';
          ctx.beginPath(); ctx.arc(last.x, last.y, 2.5, 0, TAU); ctx.fill();
          ctx.restore();
        }
      }

      // 自由变换
      if (this.tf && this.tf.doc === doc) {
        const t = this.tf;
        const cs = this.tfCorners().map(toS);
        ctx.save();
        ctx.translate(view.ox, view.oy);
        ctx.scale(zoom, zoom);
        ctx.translate(t.cx + t.tx, t.cy + t.ty);
        ctx.rotate(t.angle);
        ctx.scale(t.sx, t.sy);
        ctx.translate(-t.cx, -t.cy);
        ctx.globalAlpha = 0.95;
        ctx.drawImage(t.before, 0, 0);
        ctx.globalAlpha = 1;
        ctx.restore();

        ctx.save();
        ctx.strokeStyle = '#2f8cff'; ctx.lineWidth = 1.5;
        ctx.beginPath();
        cs.forEach((p, i) => { if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); });
        ctx.closePath(); ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.strokeStyle = '#1f6fd0';
        cs.forEach((p) => { ctx.beginPath(); ctx.rect(p.x - 4, p.y - 4, 8, 8); ctx.fill(); ctx.stroke(); });
        const rp = toS(this.tfRotHandle());
        const top = toS({ x: (cs[0].x + cs[1].x) / 2 / zoom, y: 0 });
        ctx.beginPath();
        ctx.moveTo((cs[0].x + cs[1].x) / 2, (cs[0].y + cs[1].y) / 2);
        ctx.lineTo(rp.x, rp.y);
        ctx.stroke();
        ctx.beginPath(); ctx.arc(rp.x, rp.y, 4, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.restore();
      }

      // 画笔光标
      if (cursor.inside && ['brush', 'pencil', 'eraser', 'clone', 'smudge', 'dodge', 'burn', 'blur'].includes(this.tool)) {
        const s = toS(cursor);
        const r = Math.max(2, (+this.opts.size / 2) * zoom);
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,.9)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, TAU); ctx.stroke();
        ctx.strokeStyle = 'rgba(0,0,0,.55)';
        ctx.beginPath(); ctx.arc(s.x, s.y, r + 1, 0, TAU); ctx.stroke();
        ctx.restore();
      }
      if (cursor.inside && this.tool === 'clone' && this.source) {
        const s = toS(this.source);
        ctx.save();
        ctx.strokeStyle = '#ffd479';
        ctx.beginPath(); ctx.arc(s.x, s.y, 7, 0, TAU); ctx.moveTo(s.x - 10, s.y); ctx.lineTo(s.x + 10, s.y); ctx.moveTo(s.x, s.y - 10); ctx.lineTo(s.x, s.y + 10); ctx.stroke();
        ctx.restore();
      }
    }
  };
})(window);
