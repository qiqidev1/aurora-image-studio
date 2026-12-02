/* Aurora · float.js — 浮点合成（里程碑 1+：全部 16 种混合在 Float32 上计算）
 * 输入仍是 8 位图层画布（Layer.bitmap），输出 Float32 缓冲；合成完按需抖动回 8 位。
 * 未识别的混合名 → composite 返回 null，由调用方回退 Canvas。
 */
(function () {
  'use strict';
  const A = window.Aurora;
  const U = A.util;

  const MODES = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn',
    'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];
  const SET = {};
  MODES.forEach((m) => { SET[m] = 1; });

  const lum = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;
  function clipColor(c) {
    const l = lum(c[0], c[1], c[2]);
    const n = Math.min(c[0], c[1], c[2]);
    const x = Math.max(c[0], c[1], c[2]);
    if (n < 0) for (let i = 0; i < 3; i++) c[i] = l + (c[i] - l) * l / (l - n || 1);
    if (x > 1) for (let i = 0; i < 3; i++) c[i] = l + (c[i] - l) * (1 - l) / (x - l || 1);
    return c;
  }
  function setLum(c, l) {
    const d = l - lum(c[0], c[1], c[2]);
    return clipColor([c[0] + d, c[1] + d, c[2] + d]);
  }
  function sat(c) { return Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]); }
  function setSat(c, s) {
    const idx = [0, 1, 2].sort((a, b) => c[a] - c[b]);
    const [mn, md, mx] = idx;
    if (c[mx] > c[mn]) {
      c[md] = (c[md] - c[mn]) * s / (c[mx] - c[mn]);
      c[mx] = s;
    } else { c[md] = 0; c[mx] = 0; }
    c[mn] = 0;
    return c;
  }
  function sep(d, s, mode) {
    switch (mode) {
      case 'multiply': return d * s;
      case 'screen': return d + s - d * s;
      case 'overlay': return d <= 0.5 ? 2 * d * s : 1 - 2 * (1 - d) * (1 - s);
      case 'darken': return Math.min(d, s);
      case 'lighten': return Math.max(d, s);
      case 'color-dodge': return d <= 0 ? 0 : (s >= 1 ? 1 : Math.min(1, d / (1 - s)));
      case 'color-burn': return d >= 1 ? 1 : (s <= 0 ? 0 : 1 - Math.min(1, (1 - d) / s));
      case 'hard-light': return s <= 0.5 ? 2 * s * d : 1 - 2 * (1 - s) * (1 - d);
      case 'soft-light': {
        if (s <= 0.5) return d - (1 - 2 * s) * d * (1 - d);
        const dd = d <= 0.25 ? ((16 * d - 12) * d + 4) * d : Math.sqrt(d);
        return d + (2 * s - 1) * (dd - d);
      }
      case 'difference': return Math.abs(d - s);
      case 'exclusion': return d + s - 2 * d * s;
      default: return s;
    }
  }
  function blendRGB(dr, dg, db, sr, sg, sb, mode) {
    if (mode === 'hue') {
      return setLum(setSat([sr, sg, sb], sat([dr, dg, db])), lum(dr, dg, db));
    }
    if (mode === 'saturation') {
      return setLum(setSat([dr, dg, db], sat([sr, sg, sb])), lum(dr, dg, db));
    }
    if (mode === 'color') {
      return setLum([sr, sg, sb], lum(dr, dg, db));
    }
    if (mode === 'luminosity') {
      return setLum([dr, dg, db], lum(sr, sg, sb));
    }
    return [sep(dr, sr, mode), sep(dg, sg, mode), sep(db, sb, mode)];
  }

  function blendPixel(dst, s, mode, alpha) {
    const sa = s[3] * alpha;
    if (sa <= 0) return;
    const da = dst[3];
    const sr = s[3] ? s[0] / s[3] : 0, sg = s[3] ? s[1] / s[3] : 0, sb = s[3] ? s[2] / s[3] : 0;
    const dr = da ? dst[0] / da : 0, dg = da ? dst[1] / da : 0, db = da ? dst[2] / da : 0;
    const b = blendRGB(dr, dg, db, sr, sg, sb, mode);
    // W3C 预乘合成：Co = (1-αb)·αs·Cs + αb·αs·B + (1-αs)·αb·Cb
    dst[0] = (1 - da) * sa * sr + da * sa * b[0] + (1 - sa) * da * dr;
    dst[1] = (1 - da) * sa * sg + da * sa * b[1] + (1 - sa) * da * dg;
    dst[2] = (1 - da) * sa * sb + da * sa * b[2] + (1 - sa) * da * db;
    dst[3] = sa + da * (1 - sa);
  }

  function fromCanvas(canvas) {
    const w = canvas.width, h = canvas.height;
    const src = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    const out = new Float32Array(w * h * 4);
    for (let i = 0; i < src.length; i++) out[i] = src[i] / 255;
    return { w: w, h: h, data: out };
  }

  function toCanvas(f, dither) {
    const c = U.canvas(f.w, f.h);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    const img = ctx.createImageData(f.w, f.h);
    const d = img.data;
    const B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    for (let i = 0; i < f.data.length; i += 4) {
      const a = f.data[i + 3];
      if (a <= 0) { d[i + 3] = 0; continue; }
      let r = f.data[i] / a, g = f.data[i + 1] / a, b = f.data[i + 2] / a;
      if (dither) {
        const p = i / 4;
        const t = (B[(((p / f.w) | 0) % 4) * 4 + (p % f.w) % 4] / 16 - 0.5) / 255;
        r += t; g += t; b += t;
      }
      d[i] = Math.round(Math.min(1, Math.max(0, r)) * 255);
      d[i + 1] = Math.round(Math.min(1, Math.max(0, g)) * 255);
      d[i + 2] = Math.round(Math.min(1, Math.max(0, b)) * 255);
      d[i + 3] = Math.round(Math.min(1, Math.max(0, a)) * 255);
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  /** 合成；含未知混合模式时返回 null（调用方回退 Canvas） */
  function composite(doc) {
    for (let i = 0; i < doc.layers.length; i++) {
      const l = doc.layers[i];
      if (!l.visible) continue;
      if (!SET[l.blend || 'normal']) return null;
    }
    const out = { w: doc.width, h: doc.height, data: new Float32Array(doc.width * doc.height * 4) };
    for (let i = 0; i < doc.layers.length; i++) {
      const l = doc.layers[i];
      if (!l.visible) continue;
      const cv = typeof l.bitmap === 'function' ? l.bitmap(doc) : l.canvas;
      const src = cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, doc.width, doc.height).data;
      const alpha = (l.opacity == null ? 100 : l.opacity) / 100;
      const mode = l.blend || 'normal';
      for (let p = 0; p < src.length; p += 4) {
        const a = src[p + 3] / 255;
        if (!a) continue;
        const s = [src[p] / 255 * a, src[p + 1] / 255 * a, src[p + 2] / 255 * a, a];
        const d = [out.data[p], out.data[p + 1], out.data[p + 2], out.data[p + 3]];
        blendPixel(d, s, mode, alpha);
        out.data[p] = d[0]; out.data[p + 1] = d[1]; out.data[p + 2] = d[2]; out.data[p + 3] = d[3];
      }
    }
    return out;
  }

  function render(doc, dither) {
    const f = composite(doc);
    if (!f) return doc.ensureRender();
    return toCanvas(f, dither !== false);
  }

  /* 取/建图层的 Float32 缓冲（0-255 直线值）；画布变过就重新取样 */
  function ensureF32(layer, w, h) {
    if (layer.f32 && layer.f32.rev === layer._rev && layer.f32.data && layer.f32.data.length === w * h * 4) {
      return layer.f32.data;
    }
    const img = layer.ctx.getImageData(0, 0, w, h);
    const d = new Float32Array(img.data.length);
    for (let i = 0; i < d.length; i++) d[i] = img.data[i];
    layer.f32 = { w: w, h: h, data: d, rev: layer._rev };
    return d;
  }

  function writeF32(layer, f) {
    const img = new ImageData(f.w, f.h);
    for (let i = 0; i < f.data.length; i++) {
      img.data[i] = Math.max(0, Math.min(255, Math.round(f.data[i])));
    }
    layer.ctx.putImageData(img, 0, 0);
    layer.markDirty();
    f.rev = layer._rev;
    layer.f32 = f;
  }

  /* 32 位精度下的油漆桶：泛洪在 Float32 上判定与写入，撤销保留浮点快照 */
  function fillLayer(doc, layer, pt, hex, tol, contiguous) {
    if (!doc || !layer || !layer.ctx || doc.sel) return null;   // 有选区时交给 8 位老路
    const w = doc.width, h = doc.height;
    const x0 = Math.round(pt.x), y0 = Math.round(pt.y);
    if (x0 < 0 || y0 < 0 || x0 >= w || y0 >= h) return null;
    const d = ensureF32(layer, w, h);
    const before = { w: w, h: h, data: Float32Array.from(d) };
    const i0 = (y0 * w + x0) * 4;
    const tr = d[i0], tg = d[i0 + 1], tb = d[i0 + 2], ta = d[i0 + 3];
    const T = Math.max(0, +tol || 0);
    const c = A.util.hexToRgb(hex);
    const ok = (i) => Math.max(Math.abs(d[i] - tr), Math.abs(d[i + 1] - tg),
      Math.abs(d[i + 2] - tb), Math.abs(d[i + 3] - ta)) <= T;
    const mask = new Uint8Array(w * h);
    let n = 0;
    if (!contiguous) {
      for (let p = 0; p < mask.length; p++) {
        if (ok(p * 4)) { mask[p] = 1; n++; }
      }
    } else {
      const stack = new Int32Array(Math.min(w * h, 1 << 22));
      let sp = 0;
      stack[sp++] = y0 * w + x0; mask[y0 * w + x0] = 1;
      let guard = 0;
      while (sp > 0 && guard++ < 12000000) {
        const p = stack[--sp];
        if (!ok(p * 4)) { mask[p] = 0; continue; }
        n++;
        const x = p % w, y = (p / w) | 0;
        if (x > 0 && !mask[p - 1]) { mask[p - 1] = 1; if (sp < stack.length) stack[sp++] = p - 1; }
        if (x < w - 1 && !mask[p + 1]) { mask[p + 1] = 1; if (sp < stack.length) stack[sp++] = p + 1; }
        if (y > 0 && !mask[p - w]) { mask[p - w] = 1; if (sp < stack.length) stack[sp++] = p - w; }
        if (y < h - 1 && !mask[p + w]) { mask[p + w] = 1; if (sp < stack.length) stack[sp++] = p + w; }
      }
    }
    if (!n) return null;
    for (let p = 0; p < mask.length; p++) {
      if (!mask[p]) continue;
      const i = p * 4;
      d[i] = c.r; d[i + 1] = c.g; d[i + 2] = c.b; d[i + 3] = 255;
    }
    const after = { w: w, h: h, data: Float32Array.from(d) };
    writeF32(layer, { w: w, h: h, data: d, rev: 0 });
    doc.history.push('油漆桶填充（32 位）',
      () => { writeF32(layer, { w: w, h: h, data: Float32Array.from(before.data), rev: 0 }); doc.invalidate(); A.bus.emit('layers', doc); },
      () => { writeF32(layer, { w: w, h: h, data: Float32Array.from(after.data), rev: 0 }); doc.invalidate(); A.bus.emit('layers', doc); });
    doc.invalidate();
    A.bus.emit('layers', doc);
    return { pixels: n };
  }

  /* 把 F32 缓冲里的某块矩形写回图层画布（笔刷每段只回写脏矩形） */
  function flushRect(layer, rect) {
    const f = layer.f32;
    if (!f) return;
    const w = Math.max(1, Math.min(f.w - rect.x, rect.w));
    const h = Math.max(1, Math.min(f.h - rect.y, rect.h));
    if (w <= 0 || h <= 0) return;
    const img = new ImageData(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const si = ((rect.y + y) * f.w + (rect.x + x)) * 4;
        const di = (y * w + x) * 4;
        img.data[di] = Math.max(0, Math.min(255, Math.round(f.data[si])));
        img.data[di + 1] = Math.max(0, Math.min(255, Math.round(f.data[si + 1])));
        img.data[di + 2] = Math.max(0, Math.min(255, Math.round(f.data[si + 2])));
        img.data[di + 3] = Math.max(0, Math.min(255, Math.round(f.data[si + 3])));
      }
    }
    layer.ctx.putImageData(img, rect.x, rect.y);
    layer.markDirty();
  }

  /* 脏矩形合并：一段笔画可能触发很多次写回，按帧合并成一次 putImageData */
  function queueFlush(layer, rect) {
    if (!layer._flushRect) layer._flushRect = { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
    else {
      const a = layer._flushRect;
      const x0 = Math.min(a.x, rect.x), y0 = Math.min(a.y, rect.y);
      const x1 = Math.max(a.x + a.w, rect.x + rect.w), y1 = Math.max(a.y + a.h, rect.y + rect.h);
      layer._flushRect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    if (layer._flushRAF) return;
    layer._flushRAF = requestAnimationFrame(() => {
      layer._flushRAF = 0;
      flushPending(layer);
    });
  }

  function flushPending(layer) {
    if (layer._flushRAF) { cancelAnimationFrame(layer._flushRAF); layer._flushRAF = 0; }
    const r = layer._flushRect;
    layer._flushRect = null;
    if (r) flushRect(layer, r);
    return r;
  }

  /* 32 位精度下的画笔/橡皮：按间距在 Float32 上叠加圆形笔尖，再回写脏矩形 */
  function stroke(doc, layer, from, to, o) {
    if (!doc || !layer || !layer.ctx) return null;
    const size = Math.max(1, +o.size || 1);
    const r = size / 2;
    const hard = Math.max(0, Math.min(1, +o.hardness == null ? 0.7 : +o.hardness));
    const flow = Math.max(0.02, Math.min(1, +o.flow == null ? 1 : +o.flow));
    const alpha = Math.max(0.01, Math.min(1, +o.opacity == null ? 1 : +o.opacity)) * flow;
    const spacing = Math.max(0.03, Math.min(1, +o.spacing == null ? 0.18 : +o.spacing));
    const w = doc.width, h = doc.height;
    const f = ensureF32(layer, w, h);
    const x0 = Math.round(Math.min(from.x, to.x) - r - 2), x1 = Math.round(Math.max(from.x, to.x) + r + 2);
    const y0 = Math.round(Math.min(from.y, to.y) - r - 2), y1 = Math.round(Math.max(from.y, to.y) + r + 2);
    const rx = Math.max(0, x0), ry = Math.max(0, y0);
    const rw = Math.min(w, x1) - rx, rh = Math.min(h, y1) - ry;
    if (rw <= 0 || rh <= 0) return null;
    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    const step = Math.max(0.5, size * spacing);
    const n = Math.max(1, Math.ceil(dist / step));
    const pts = [];
    for (let i = 0; i <= n; i++) {
      pts.push({ x: from.x + (to.x - from.x) * (i / n), y: from.y + (to.y - from.y) * (i / n) });
    }
    const col = o.color || { r: 0, g: 0, b: 0 };
    const inner = r * hard;
    const cov = new Float32Array(rw * rh);
    for (const p of pts) {
      const px0 = Math.max(rx, Math.floor(p.x - r)), px1 = Math.min(rx + rw - 1, Math.ceil(p.x + r));
      const py0 = Math.max(ry, Math.floor(p.y - r)), py1 = Math.min(ry + rh - 1, Math.ceil(p.y + r));
      for (let y = py0; y <= py1; y++) {
        const dy = y + 0.5 - p.y;
        for (let x = px0; x <= px1; x++) {
          const dx = x + 0.5 - p.x;
          const d = Math.hypot(dx, dy);
          if (d > r) continue;
          const a = d <= inner ? 1 : 1 - (d - inner) / Math.max(0.001, r - inner);
          const i = (y - ry) * rw + (x - rx);
          if (a > cov[i]) cov[i] = a;
        }
      }
    }
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        const c = cov[y * rw + x];
        if (c <= 0) continue;
        const i = ((ry + y) * w + (rx + x)) * 4;
        const a = Math.min(1, c * alpha);
        if (o.erase) {
          f[i + 3] *= (1 - a);
          f[i] *= (1 - a); f[i + 1] *= (1 - a); f[i + 2] *= (1 - a);
        } else {
          const da = f[i + 3] / 255;
          const oa = a + da * (1 - a);
          if (oa <= 0) continue;
          f[i] = (col.r * a + f[i] * da * (1 - a)) / oa;
          f[i + 1] = (col.g * a + f[i + 1] * da * (1 - a)) / oa;
          f[i + 2] = (col.b * a + f[i + 2] * da * (1 - a)) / oa;
          f[i + 3] = oa * 255;
        }
      }
    }
    layer.f32 = { w: w, h: h, data: f, rev: layer._rev };
    const dirty = { x: rx, y: ry, w: rw, h: rh };
    if (o.defer) queueFlush(layer, dirty);
    else flushRect(layer, dirty);
    doc.invalidate(dirty);
    return { rect: dirty };
  }

  A.Float = {
    fromCanvas: fromCanvas, toCanvas: toCanvas, composite: composite, render: render,
    modes: MODES, supported: SET, blendPixel: blendPixel,
    ensureF32: ensureF32, writeF32: writeF32, fillLayer: fillLayer,
    flushRect: flushRect, stroke: stroke, queueFlush: queueFlush, flushPending: flushPending
  };
})();
