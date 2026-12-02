/* Aurora — 调整（亮度/色阶/曲线/HSL/…）与滤镜（模糊/锐化/噪点/…） */
(function (global) {
  'use strict';
  const A = global.Aurora, U = A.util;

  /* ---------------- 曲线 LUT（单调三次插值） ---------------- */
  function curveLUT(points) {
    let pts = (points && points.length ? points : [[0, 0], [255, 255]])
      .map((p) => [U.clamp(p[0], 0, 255), U.clamp(p[1], 0, 255)])
      .sort((a, b) => a[0] - b[0]);
    if (pts[0][0] > 0) pts.unshift([0, pts[0][1]]);
    if (pts[pts.length - 1][0] < 255) pts.push([255, pts[pts.length - 1][1]]);
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), n = pts.length;
    const dx = [], dy = [], m = [], t = [];
    for (let i = 0; i < n - 1; i++) { dx[i] = xs[i + 1] - xs[i] || 1; dy[i] = ys[i + 1] - ys[i]; m[i] = dy[i] / dx[i]; }
    t[0] = m[0]; t[n - 1] = m[n - 2];
    for (let i = 1; i < n - 1; i++) t[i] = (m[i - 1] + m[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; }
      else {
        const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
        if (s > 9) { const tau = 3 / Math.sqrt(s); t[i] = tau * a * m[i]; t[i + 1] = tau * b * m[i]; }
      }
    }
    const lut = new Uint8ClampedArray(256);
    let seg = 0;
    for (let x = 0; x < 256; x++) {
      while (seg < n - 2 && x > xs[seg + 1]) seg++;
      const h = dx[seg], u = (x - xs[seg]) / h, u2 = u * u, u3 = u2 * u;
      const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
      lut[x] = ys[seg] * h00 + h10 * h * t[seg] + ys[seg + 1] * h01 + h11 * h * t[seg + 1];
    }
    return lut;
  }

  /* ---------------- 调整定义 ---------------- */
  const range = (key, label, min, max, def, step) => ({ key, label, type: 'range', min, max, def, step: step || 1 });

  const defs = {
    brightness: {
      name: '亮度/对比度', params: [range('brightness', '亮度', -150, 150, 0), range('contrast', '对比度', -100, 100, 0)],
      apply(d, p) {
        const b = +p.brightness || 0, c = +p.contrast || 0;
        const f = (259 * (c + 255)) / (255 * (259 - c));
        const lut = new Uint8ClampedArray(256);
        for (let i = 0; i < 256; i++) lut[i] = f * (i - 128) + 128 + b;
        for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
      }
    },
    levels: {
      name: '色阶',
      params: [range('inB', '输入黑场', 0, 255, 0), range('inW', '输入白场', 0, 255, 255), range('gamma', '灰度系数', 0.1, 3, 1, 0.01), range('outB', '输出黑场', 0, 255, 0), range('outW', '输出白场', 0, 255, 255)],
      apply(d, p) {
        const ib = +p.inB, iw = Math.max(+p.inW, ib + 1), g = Math.max(0.05, +p.gamma);
        const ob = +p.outB, ow = +p.outW;
        const lut = new Uint8ClampedArray(256);
        for (let i = 0; i < 256; i++) {
          let v = (i - ib) / (iw - ib);
          v = U.clamp(v, 0, 1);
          v = Math.pow(v, 1 / g);
          lut[i] = ob + v * (ow - ob);
        }
        for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
      }
    },
    curves: {
      name: '曲线', custom: 'curves',
      params: [{ key: 'points', type: 'points', def: [[0, 0], [128, 128], [255, 255]] }, { key: 'chan', type: 'select', def: 'rgb', options: [['rgb', 'RGB'], ['r', '红'], ['g', '绿'], ['b', '蓝']] }],
      apply(d, p) {
        const base = curveLUT(p.points);
        const chan = p.chan || 'rgb';
        if (chan === 'rgb') {
          for (let i = 0; i < d.length; i += 4) { d[i] = base[d[i]]; d[i + 1] = base[d[i + 1]]; d[i + 2] = base[d[i + 2]]; }
          return;
        }
        const off = chan === 'r' ? 0 : chan === 'g' ? 1 : 2;
        for (let i = 0; i < d.length; i += 4) d[i + off] = base[d[i + off]];
      }
    },
    hue: {
      name: '色相/饱和度',
      params: [range('hue', '色相', -180, 180, 0), range('sat', '饱和度', -100, 100, 0), range('light', '明度', -100, 100, 0)],
      apply(d, p) {
        const dh = +p.hue || 0, ds = (+p.sat || 0) / 100, dl = (+p.light || 0) / 100;
        for (let i = 0; i < d.length; i += 4) {
          if (!d[i + 3]) continue;
          const hsl = U.rgbToHsl(d[i], d[i + 1], d[i + 2]);
          hsl.h += dh;
          hsl.s = U.clamp(hsl.s + hsl.s * ds + (ds > 0 ? ds * 14 : 0), 0, 100);
          hsl.l = U.clamp(hsl.l + hsl.l * dl + (dl > 0 ? dl * 12 : 0), 0, 100);
          const c = U.hslToRgb(hsl.h, hsl.s, hsl.l);
          d[i] = c.r; d[i + 1] = c.g; d[i + 2] = c.b;
        }
      }
    },
    colorBalance: {
      name: '色彩平衡',
      params: [range('cr', '青色 ← → 红色', -100, 100, 0), range('mg', '洋红 ← → 绿色', -100, 100, 0), range('yb', '黄色 ← → 蓝色', -100, 100, 0), { key: 'preserve', label: '保持明度', type: 'check', def: true }],
      apply(d, p) {
        const cr = +p.cr || 0, mg = +p.mg || 0, yb = +p.yb || 0;
        for (let i = 0; i < d.length; i += 4) {
          const l = U.lum(d[i], d[i + 1], d[i + 2]) / 255;
          const sh = (1 - l) * (1 - l), hi = l * l, mid = 1 - sh - hi;
          const wr = (sh * 0.55 + mid * 0.35 + hi * 0.1) * cr * 0.9;
          const wg = (sh * 0.55 + mid * 0.35 + hi * 0.1) * mg * 0.9;
          const wb = (sh * 0.55 + mid * 0.35 + hi * 0.1) * yb * 0.9;
          const nr = d[i] + wr, ng = d[i + 1] + wg, nb = d[i + 2] + wb;
          if (p.preserve) {
            const nl = U.lum(nr, ng, nb), ol = U.lum(d[i], d[i + 1], d[i + 2]);
            const k = ol > 0 ? nl / ol : 1;
            d[i] = nr / (k || 1); d[i + 1] = ng / (k || 1); d[i + 2] = nb / (k || 1);
          } else { d[i] = nr; d[i + 1] = ng; d[i + 2] = nb; }
        }
      }
    },
    vibrance: {
      name: '自然饱和度',
      params: [range('vibrance', '自然饱和度', -100, 100, 0), range('saturation', '饱和度', -100, 100, 0)],
      apply(d, p) {
        const vib = (+p.vibrance || 0) / 100, sat = (+p.saturation || 0) / 100;
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i], g = d[i + 1], b = d[i + 2];
          const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
          const s = mx === 0 ? 0 : (mx - mn) / mx;
          const amt = 1 + sat + vib * (1 - s);
          const gray = U.lum(r, g, b);
          d[i] = gray + (r - gray) * amt;
          d[i + 1] = gray + (g - gray) * amt;
          d[i + 2] = gray + (b - gray) * amt;
        }
      }
    },
    exposure: {
      name: '曝光度',
      params: [range('exposure', '曝光', -3, 3, 0, 0.01), range('offset', '位移', -0.5, 0.5, 0, 0.01), range('gamma', '灰度系数', 0.1, 3, 1, 0.01)],
      apply(d, p) {
        const k = Math.pow(2, +p.exposure || 0), off = (+p.offset || 0) * 255, g = Math.max(0.05, +p.gamma);
        const lut = new Uint8ClampedArray(256);
        for (let i = 0; i < 256; i++) {
          let v = U.clamp((i * k + off) / 255, 0, 1);
          lut[i] = Math.pow(v, 1 / g) * 255;
        }
        for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
      }
    },
    threshold: {
      name: '阈值', params: [range('level', '阈值色阶', 1, 254, 128)],
      apply(d, p) {
        const t = +p.level;
        for (let i = 0; i < d.length; i += 4) {
          const v = U.lum(d[i], d[i + 1], d[i + 2]) >= t ? 255 : 0;
          d[i] = d[i + 1] = d[i + 2] = v;
        }
      }
    },
    posterize: {
      name: '色调分离', params: [range('levels', '色阶数', 2, 32, 6)],
      apply(d, p) {
        const n = Math.max(2, +p.levels | 0), step = 255 / (n - 1);
        const lut = new Uint8ClampedArray(256);
        for (let i = 0; i < 256; i++) lut[i] = Math.round(Math.round(i / step) * step);
        for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
      }
    },
    invert: {
      name: '反相', params: [],
      apply(d) { for (let i = 0; i < d.length; i += 4) { d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2]; } }
    },
    desaturate: {
      name: '去色', params: [range('amount', '强度', 0, 100, 100)],
      apply(d, p) {
        const a = U.clamp((+p.amount == null ? 100 : +p.amount) / 100, 0, 1);
        for (let i = 0; i < d.length; i += 4) {
          const g = U.lum(d[i], d[i + 1], d[i + 2]);
          d[i] += (g - d[i]) * a; d[i + 1] += (g - d[i + 1]) * a; d[i + 2] += (g - d[i + 2]) * a;
        }
      }
    },
    gradientMap: {
      name: '渐变映射',
      params: [{ key: 'c1', label: '暗部颜色', type: 'color', def: '#101a3a' }, { key: 'c2', label: '亮部颜色', type: 'color', def: '#ffb36b' }],
      apply(d, p) {
        const a = U.hexToRgb(p.c1), b = U.hexToRgb(p.c2);
        for (let i = 0; i < d.length; i += 4) {
          const t = U.lum(d[i], d[i + 1], d[i + 2]) / 255;
          d[i] = a.r + (b.r - a.r) * t;
          d[i + 1] = a.g + (b.g - a.g) * t;
          d[i + 2] = a.b + (b.b - a.b) * t;
        }
      }
    },
    photoFilter: {
      name: '照片滤镜',
      params: [{ key: 'color', label: '滤镜颜色', type: 'color', def: '#ec8a00' }, range('density', '浓度', 0, 100, 40), { key: 'preserve', label: '保持明度', type: 'check', def: true }],
      apply(d, p) {
        const c = U.hexToRgb(p.color), k = (+p.density || 0) / 100;
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i] * (1 - k) + c.r * k, g = d[i + 1] * (1 - k) + c.g * k, b = d[i + 2] * (1 - k) + c.b * k;
          if (p.preserve) {
            const nl = U.lum(r, g, b), ol = U.lum(d[i], d[i + 1], d[i + 2]) || 1;
            const s = ol / (nl || 1);
            d[i] = r * s; d[i + 1] = g * s; d[i + 2] = b * s;
          } else { d[i] = r; d[i + 1] = g; d[i + 2] = b; }
        }
      }
    },
    blackWhite: {
      name: '黑白',
      params: [range('red', '红色', -100, 200, 40), range('green', '绿色', -100, 200, 60), range('blue', '蓝色', -100, 200, 20)],
      apply(d, p) {
        const r = (+p.red || 0) / 100, g = (+p.green || 0) / 100, b = (+p.blue || 0) / 100;
        for (let i = 0; i < d.length; i += 4) {
          const v = U.clamp(d[i] * (0.6 + r * 0.6) + d[i + 1] * (0.3 + g * 0.6) + d[i + 2] * (0.1 + b * 0.6), 0, 255);
          d[i] = d[i + 1] = d[i + 2] = v;
        }
      }
    },
    cameraRaw: {
      name: 'Camera Raw',
      params: [
        range('exposure', '曝光 (EV)', -3, 3, 0, 0.05),
        range('contrast', '对比度', -100, 100, 0),
        range('highlights', '高光', -100, 100, 0),
        range('shadows', '阴影', -100, 100, 0),
        range('whites', '白色', -100, 100, 0),
        range('blacks', '黑色', -100, 100, 0),
        range('temp', '色温', -100, 100, 0),
        range('tint', '色调', -100, 100, 0),
        range('vibrance', '自然饱和度', -100, 100, 0),
        range('saturation', '饱和度', -100, 100, 0),
        range('clarity', '清晰度', -100, 100, 0),
        range('dehaze', '去朦胧', -100, 100, 0),
        range('vignette', '晕影', -100, 100, 0),
        range('grain', '颗粒', 0, 100, 0)
      ],
      apply(d, p) {
        const ev = Math.pow(2, +p.exposure || 0);
        const con = (+p.contrast || 0) / 100;
        const hi = (+p.highlights || 0) / 100, sh = (+p.shadows || 0) / 100;
        const wh = (+p.whites || 0) / 100, bl = (+p.blacks || 0) / 100;
        const tw = (+p.temp || 0) / 100, tn = (+p.tint || 0) / 100;
        const vib = (+p.vibrance || 0) / 100, sat = (+p.saturation || 0) / 100;
        const cla = (+p.clarity || 0) / 100, deh = (+p.dehaze || 0) / 100;
        const vig = (+p.vignette || 0) / 100, gr = (+p.grain || 0) / 100;
        const w = +p._w || 0, h = +p._h || 0;
        const cx = w / 2, cy = h / 2, maxR = Math.sqrt(cx * cx + cy * cy) || 1;
        const conF = 1 + con * 1.2;
        let seed = 1337;
        for (let i = 0, px = 0; i < d.length; i += 4, px++) {
          if (!d[i + 3]) continue;
          let r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
          r *= ev; g *= ev; b *= ev;
          // 色温 / 色调
          if (tw) { r *= 1 + tw * 0.28; b *= 1 - tw * 0.28; }
          if (tn) { g *= 1 - tn * 0.22; r *= 1 + tn * 0.07; b *= 1 + tn * 0.07; }
          // 明暗分区
          let l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          const hiMask = U.clamp((l - 0.45) / 0.55, 0, 1);
          const shMask = U.clamp((0.55 - l) / 0.55, 0, 1);
          const whMask = U.clamp((l - 0.72) / 0.28, 0, 1);
          const blMask = U.clamp((0.28 - l) / 0.28, 0, 1);
          let add = hi * hiMask * 0.42 + sh * shMask * 0.42 + wh * whMask * 0.30 + bl * blMask * 0.30;
          if (deh) add += deh * (0.10 - l) * 0.35;
          r += add; g += add; b += add;
          // 对比（S 曲线，以 0.5 为中心）
          if (con) {
            r = (r - 0.5) * conF + 0.5; g = (g - 0.5) * conF + 0.5; b = (b - 0.5) * conF + 0.5;
          }
          // 清晰度：中间调微对比
          if (cla) {
            const m = U.clamp(1 - Math.abs(l - 0.5) * 2, 0, 1);
            const k = 1 + cla * 0.55 * m;
            r = (r - 0.5) * k + 0.5; g = (g - 0.5) * k + 0.5; b = (b - 0.5) * k + 0.5;
          }
          r = U.clamp(r, 0, 1); g = U.clamp(g, 0, 1); b = U.clamp(b, 0, 1);
          // 饱和度 / 自然饱和度
          if (sat || vib) {
            const hsl = U.rgbToHsl(r * 255, g * 255, b * 255);
            const lowSatBoost = 1 + vib * (1 - hsl.s / 100) * 1.15;
            const satBoost = 1 + sat;
            const boost = U.clamp(lowSatBoost * satBoost, 0, 3);
            hsl.s = U.clamp(hsl.s * boost, 0, 100);
            if (deh) hsl.s = U.clamp(hsl.s * (1 + deh * 0.35), 0, 100);
            const c = U.hslToRgb(hsl.h, hsl.s, hsl.l);
            r = c.r / 255; g = c.g / 255; b = c.b / 255;
          }
          // 晕影
          if (vig && w && h) {
            const dx = (px % w) - cx, dy = Math.floor(px / w) - cy;
            const dist = Math.sqrt(dx * dx + dy * dy) / maxR;
            const f = 1 + vig * Math.pow(dist, 2.2) * 0.85;
            r *= f; g *= f; b *= f;
          }
          if (gr) {
            seed = (seed * 1103515245 + 12345) & 0x7fffffff;
            const n = ((seed / 0x7fffffff) - 0.5) * gr * 26;
            r += n / 255; g += n / 255; b += n / 255;
          }
          d[i] = U.clamp(r, 0, 1) * 255;
          d[i + 1] = U.clamp(g, 0, 1) * 255;
          d[i + 2] = U.clamp(b, 0, 1) * 255;
        }
      }
    }
  };

  /* ---------------- 滤镜工具 ---------------- */
  function cloneData(d) { return new Uint8ClampedArray(d); }

  function boxBlur(data, w, h, r) {
    r = Math.max(1, Math.round(r));
    const tmp = new Uint8ClampedArray(data.length);
    const win = 2 * r + 1;
    for (let y = 0; y < h; y++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let k = -r; k <= r; k++) sum += data[((y * w + U.clamp(k, 0, w - 1)) * 4) + c];
        for (let x = 0; x < w; x++) {
          tmp[((y * w + x) * 4) + c] = sum / win;
          const xa = Math.min(w - 1, x + r + 1), xr = Math.max(0, x - r);
          sum += data[((y * w + xa) * 4) + c] - data[((y * w + xr) * 4) + c];
        }
      }
      for (let x = 0; x < w; x++) tmp[((y * w + x) * 4) + 3] = data[((y * w + x) * 4) + 3];
    }
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let k = -r; k <= r; k++) sum += tmp[((U.clamp(k, 0, h - 1) * w + x) * 4) + c];
        for (let y = 0; y < h; y++) {
          data[((y * w + x) * 4) + c] = sum / win;
          const ya = Math.min(h - 1, y + r + 1), yr = Math.max(0, y - r);
          sum += tmp[((ya * w + x) * 4) + c] - tmp[((yr * w + x) * 4) + c];
        }
      }
    }
    return data;
  }

  function boxesForGauss(sigma, n) {
    const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1);
    let wl = Math.floor(wIdeal); if (wl % 2 === 0) wl--;
    const wu = wl + 2;
    const mIdeal = (12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4);
    const m = Math.round(mIdeal), out = [];
    for (let i = 0; i < n; i++) out.push(i < m ? wl : wu);
    return out;
  }
  function gaussBlur(data, w, h, radius) {
    if (radius <= 0.3) return data;
    const boxes = boxesForGauss(radius, 3);
    boxes.forEach((b) => { if (b >= 1) boxBlur(data, w, h, (b - 1) / 2); });
    return data;
  }

  function sobelGray(data, w, h) {
    const out = new Uint8ClampedArray(w * h);
    const g = new Uint8ClampedArray(w * h);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) g[p] = U.lum(data[i], data[i + 1], data[i + 2]);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const at = (xx, yy) => g[U.clamp(yy, 0, h - 1) * w + U.clamp(xx, 0, w - 1)];
        const gx = -at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1) + at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1);
        const gy = -at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1) + at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1);
        out[y * w + x] = Math.min(255, Math.sqrt(gx * gx + gy * gy));
      }
    }
    return out;
  }

  const filterDefs = {
    gaussian: {
      name: '高斯模糊', params: [range('radius', '半径', 0.1, 80, 4, 0.1)],
      run(d, w, h, p) {
        const src = cloneData(d);
        gaussBlur(d, w, h, +p.radius);
        for (let i = 3; i < d.length; i += 4) d[i] = src[i];
      }
    },
    motion: {
      name: '动感模糊', params: [range('angle', '角度', -180, 180, 0), range('distance', '距离', 1, 120, 20)],
      run(d, w, h, p) {
        const src = cloneData(d), rad = (+p.angle * Math.PI) / 180;
        const dx = Math.cos(rad), dy = Math.sin(rad), n = Math.max(2, Math.round(+p.distance / 2));
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            let r = 0, g = 0, b = 0, cnt = 0;
            for (let k = -n; k <= n; k++) {
              const xx = Math.round(x + dx * k), yy = Math.round(y + dy * k);
              if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
              const i = (yy * w + xx) * 4;
              r += src[i]; g += src[i + 1]; b += src[i + 2]; cnt++;
            }
            const i = (y * w + x) * 4;
            d[i] = r / cnt; d[i + 1] = g / cnt; d[i + 2] = b / cnt;
          }
        }
      }
    },
    sharpen: {
      name: '锐化（USM）', params: [range('amount', '数量', 0, 300, 80), range('radius', '半径', 0.3, 20, 2, 0.1), range('threshold', '阈值', 0, 60, 0)],
      run(d, w, h, p) {
        const src = cloneData(d), blur = cloneData(d);
        gaussBlur(blur, w, h, +p.radius);
        const amt = (+p.amount || 0) / 100, th = +p.threshold || 0;
        for (let i = 0; i < d.length; i += 4) {
          for (let c = 0; c < 3; c++) {
            const diff = src[i + c] - blur[i + c];
            if (Math.abs(diff) >= th) d[i + c] = src[i + c] + diff * amt;
          }
        }
      }
    },
    noise: {
      name: '添加噪点', params: [range('amount', '数量', 1, 100, 12), { key: 'mono', label: '单色', type: 'check', def: true }],
      run(d, w, h, p) {
        const amt = (+p.amount / 100) * 90;
        for (let i = 0; i < d.length; i += 4) {
          if (p.mono) { const n = (Math.random() - 0.5) * amt; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
          else { d[i] += (Math.random() - 0.5) * amt; d[i + 1] += (Math.random() - 0.5) * amt; d[i + 2] += (Math.random() - 0.5) * amt; }
        }
      }
    },
    median: {
      name: '中间值（降噪）', params: [range('radius', '半径', 1, 3, 1)],
      run(d, w, h, p) {
        const r = Math.max(1, +p.radius | 0), src = cloneData(d);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const ri = [], gi = [], bi = [];
            for (let dy = -r; dy <= r; dy++) {
              for (let dx = -r; dx <= r; dx++) {
                const xx = U.clamp(x + dx, 0, w - 1), yy = U.clamp(y + dy, 0, h - 1);
                const i = (yy * w + xx) * 4;
                ri.push(src[i]); gi.push(src[i + 1]); bi.push(src[i + 2]);
              }
            }
            ri.sort((a, b) => a - b); gi.sort((a, b) => a - b); bi.sort((a, b) => a - b);
            const m = ri.length >> 1, i = (y * w + x) * 4;
            d[i] = ri[m]; d[i + 1] = gi[m]; d[i + 2] = bi[m];
          }
        }
      }
    },
    emboss: {
      name: '浮雕效果', params: [range('angle', '角度', -180, 180, 135), range('height', '高度', 1, 10, 3), range('amount', '数量', 1, 500, 120)],
      run(d, w, h, p) {
        const src = cloneData(d), rad = (+p.angle * Math.PI) / 180;
        const dx = Math.round(Math.cos(rad) * (+p.height || 1)), dy = Math.round(Math.sin(rad) * (+p.height || 1));
        const amt = +p.amount || 100;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4;
            const x2 = U.clamp(x + dx, 0, w - 1), y2 = U.clamp(y + dy, 0, h - 1);
            const j = (y2 * w + x2) * 4;
            const v = 128 + (U.lum(src[i], src[i + 1], src[i + 2]) - U.lum(src[j], src[j + 1], src[j + 2])) * (amt / 100);
            d[i] = d[i + 1] = d[i + 2] = v;
          }
        }
      }
    },
    findEdges: {
      name: '查找边缘', params: [range('strength', '强度', 20, 300, 100)],
      run(d, w, h, p) {
        const g = sobelGray(d, w, h), k = (+p.strength || 100) / 100;
        for (let i = 0, px = 0; i < d.length; i += 4, px++) {
          const v = U.clamp(255 - g[px] * k, 0, 255);
          d[i] = d[i + 1] = d[i + 2] = v;
        }
      }
    },
    highPass: {
      name: '高反差保留', params: [range('radius', '半径', 0.3, 30, 3, 0.1)],
      run(d, w, h, p) {
        const src = cloneData(d);
        gaussBlur(d, w, h, +p.radius);
        for (let i = 0; i < d.length; i += 4) {
          for (let c = 0; c < 3; c++) d[i + c] = 128 + (src[i + c] - d[i + c]);
        }
      }
    },
    mosaic: {
      name: '马赛克', params: [range('size', '单元格大小', 2, 80, 10)],
      run(d, w, h, p) {
        const s = Math.max(2, +p.size | 0);
        for (let by = 0; by < h; by += s) {
          for (let bx = 0; bx < w; bx += s) {
            let r = 0, g = 0, b = 0, n = 0;
            for (let y = by; y < Math.min(h, by + s); y++) {
              for (let x = bx; x < Math.min(w, bx + s); x++) {
                const i = (y * w + x) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
              }
            }
            r /= n; g /= n; b /= n;
            for (let y = by; y < Math.min(h, by + s); y++) {
              for (let x = bx; x < Math.min(w, bx + s); x++) {
                const i = (y * w + x) * 4; d[i] = r; d[i + 1] = g; d[i + 2] = b;
              }
            }
          }
        }
      }
    },
    vignette: {
      name: '暗角', params: [range('amount', '强度', 0, 100, 55), range('feather', '羽化', 10, 100, 55)],
      run(d, w, h, p) {
        const amt = (+p.amount || 0) / 100, feather = Math.max(0.05, (+p.feather || 50) / 100);
        const cx = w / 2, cy = h / 2, maxR = Math.sqrt(cx * cx + cy * cy);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const dist = Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy)) / maxR;
            const t = U.clamp((dist - (1 - feather)) / feather, 0, 1);
            const k = 1 - t * t * amt;
            const i = (y * w + x) * 4;
            d[i] *= k; d[i + 1] *= k; d[i + 2] *= k;
          }
        }
      }
    },
    chroma: {
      name: '色差（故障风）', params: [range('shift', '偏移', 1, 40, 6)],
      run(d, w, h, p) {
        const s = Math.round(+p.shift), src = cloneData(d);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4;
            const xr = U.clamp(x + s, 0, w - 1), xb = U.clamp(x - s, 0, w - 1);
            d[i] = src[(y * w + xr) * 4];
            d[i + 2] = src[(y * w + xb) * 4 + 2];
          }
        }
      }
    },
    glitch: {
      name: '故障切片', params: [range('amount', '强度', 1, 100, 30), range('slices', '切片数', 2, 40, 12)],
      run(d, w, h, p) {
        const amt = (+p.amount || 0) / 100, n = Math.max(1, +p.slices | 0), src = cloneData(d);
        for (let s = 0; s < n; s++) {
          const y0 = Math.floor(Math.random() * h), hh = 2 + Math.floor(Math.random() * (h / 8));
          const off = Math.round((Math.random() - 0.5) * w * 0.3 * amt);
          for (let y = y0; y < Math.min(h, y0 + hh); y++) {
            for (let x = 0; x < w; x++) {
              const i = (y * w + x) * 4, sx = U.clamp(x - off, 0, w - 1), j = (y * w + sx) * 4;
              d[i] = src[j]; d[i + 1] = src[j + 1]; d[i + 2] = src[j + 2];
            }
          }
        }
      }
    },
    bloom: {
      name: '柔光辉光', params: [range('threshold', '阈值', 100, 250, 190), range('radius', '半径', 1, 60, 16), range('intensity', '强度', 10, 150, 60)],
      run(d, w, h, p) {
        const th = +p.threshold, bright = new Uint8ClampedArray(d.length);
        for (let i = 0; i < d.length; i += 4) {
          const l = U.lum(d[i], d[i + 1], d[i + 2]);
          if (l > th) { bright[i] = d[i]; bright[i + 1] = d[i + 1]; bright[i + 2] = d[i + 2]; bright[i + 3] = 255; }
        }
        gaussBlur(bright, w, h, +p.radius);
        const k = (+p.intensity || 0) / 100;
        for (let i = 0; i < d.length; i += 4) {
          d[i] = 255 - (255 - d[i]) * (255 - bright[i] * k) / 255;
          d[i + 1] = 255 - (255 - d[i + 1]) * (255 - bright[i + 1] * k) / 255;
          d[i + 2] = 255 - (255 - d[i + 2]) * (255 - bright[i + 2] * k) / 255;
        }
      }
    },
    clarity: {
      name: '清晰度（局部对比）', params: [range('amount', '数量', 0, 150, 45), range('radius', '半径', 2, 60, 18)],
      run(d, w, h, p) {
        const src = cloneData(d), blur = cloneData(d);
        gaussBlur(blur, w, h, +p.radius);
        const amt = (+p.amount || 0) / 100;
        for (let i = 0; i < d.length; i += 4) {
          for (let c = 0; c < 3; c++) d[i + c] = src[i + c] + (src[i + c] - blur[i + c]) * amt;
        }
      }
    },
    oldPhoto: {
      name: '怀旧老照片（棕调 + 颗粒 + 暗角）',
      params: [range('intensity', '棕调强度', 0, 100, 62), range('grain', '胶片颗粒', 0, 100, 16), range('fade', '褪色', 0, 100, 18), range('vignette', '暗角', 0, 100, 28)],
      run(d, w, h, p) {
        const k = (+p.intensity || 0) / 100, g = (+p.grain || 0) / 100;
        const fade = (+p.fade || 0) / 100, vig = (+p.vignette || 0) / 100;
        const cx = w / 2, cy = h / 2, maxd = Math.hypot(cx, cy) || 1;
        for (let i = 0, px = 0; i < d.length; i += 4, px++) {
          const r = d[i], gg = d[i + 1], b = d[i + 2];
          const sr = 0.393 * r + 0.769 * gg + 0.189 * b;
          const sg = 0.349 * r + 0.686 * gg + 0.168 * b;
          const sb = 0.272 * r + 0.534 * gg + 0.131 * b;
          let nr = r * (1 - k) + sr * k, ng = gg * (1 - k) + sg * k, nb = b * (1 - k) + sb * k;
          if (fade > 0) {
            nr = nr * (1 - fade) + (nr * 0.55 + 118) * fade;
            ng = ng * (1 - fade) + (ng * 0.55 + 108) * fade;
            nb = nb * (1 - fade) + (nb * 0.55 + 92) * fade;
          }
          if (vig > 0) {
            const x = px % w, y = (px / w) | 0;
            const dist = Math.hypot(x - cx, y - cy) / maxd;
            const v = 1 - 0.62 * vig * Math.pow(dist, 2.2);
            nr *= v; ng *= v; nb *= v;
          }
          if (g > 0) {
            const n = (Math.sin((px * 12.9898 + (px % w) * 78.233) * 0.017) * 43758.5453) % 1;
            const nz = (n - Math.floor(n) - 0.5) * g * 46;
            nr += nz; ng += nz; nb += nz;
          }
          d[i] = nr; d[i + 1] = ng; d[i + 2] = nb;
        }
      }
    }
  };

  /* ---------------- 对外 API ---------------- */
  A.Adjust = {
    defs,
    filters: filterDefs,
    curveLUT,
    label(kind) { return (defs[kind] && defs[kind].name) || kind; },
    defaults(kind) {
      const def = defs[kind]; const p = {};
      if (def) def.params.forEach((it) => { p[it.key] = U.clone(it.def); });
      return p;
    },
    filterDefaults(kind) {
      const def = filterDefs[kind]; const p = {};
      if (def) def.params.forEach((it) => { p[it.key] = U.clone(it.def); });
      return p;
    },
    /* 供画笔/局部模糊使用：就地模糊 RGBA 的 RGB 通道，保留 alpha */
    blurData(data, w, h, radius) {
      const a = new Uint8ClampedArray(w * h);
      for (let i = 0, p = 0; i < data.length; i += 4, p++) a[p] = data[i + 3];
      gaussBlur(data, w, h, Math.max(0.1, radius));
      for (let i = 0, p = 0; i < data.length; i += 4, p++) data[i + 3] = a[p];
      return data;
    },
    applyCanvas(canvas, kind, params, rect) {
      const def = defs[kind];
      if (!def) return;
      const r = rect || { x: 0, y: 0, w: canvas.width, h: canvas.height };
      if (r.w <= 0 || r.h <= 0) return;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const img = ctx.getImageData(r.x, r.y, r.w, r.h);
      const pp = Object.assign({}, params || {}, { _w: r.w, _h: r.h });
      def.apply(img.data, pp);
      if (pp._hi) U.dither(img);
      ctx.putImageData(img, r.x, r.y);
    },
    /* 直接调整当前图层（破坏性），自动记录历史 */
    /* 32 位精度：整幅调整在 Float32 上算，结果同时留一份 layer.f32（0–255 直线值） */
    applyFloat32(doc, kind, params) {
      const layer = doc.active();
      if (!layer || layer.type === 'adjust' || doc.sel) return false;
      const def = defs[kind];
      if (!def) return false;
      const w = doc.width, h = doc.height;
      const before = U.copyCanvas(layer.canvas);
      layer.markDirty();
      const rev0 = layer._rev || 0;
      let f;
      if (layer.f32 && layer.f32.rev === rev0 && layer.f32.data && layer.f32.data.length === w * h * 4) {
        f = Float32Array.from(layer.f32.data);       // 复用上次的浮点缓冲，保留精度
      } else {
        const img0 = layer.ctx.getImageData(0, 0, w, h);
        f = new Float32Array(img0.data.length);
        for (let i = 0; i < img0.data.length; i++) f[i] = img0.data[i];
      }
      const img = layer.ctx.getImageData(0, 0, w, h);
      def.apply(f, Object.assign({}, params || {}, { _w: w, _h: h, _hi: true }));
      let frac = 0;
      for (let i = 0; i < f.length; i++) {
        if (f[i] !== Math.round(f[i])) frac++;
        img.data[i] = Math.max(0, Math.min(255, Math.round(f[i])));
      }
      layer.ctx.putImageData(img, 0, 0);
      layer.markDirty();
      layer.f32 = { w: w, h: h, data: f, rev: layer._rev };   // 供后续导出/再次调整复用
      const after = U.copyCanvas(layer.canvas);
      doc.history.push(def.name + '（32 位）',
        () => { layer.canvas = U.copyCanvas(before); layer.ctx = layer.canvas.getContext('2d'); layer.f32 = null; layer.markDirty(); doc.invalidate(); A.bus.emit('layers', doc); },
        () => { layer.canvas = U.copyCanvas(after); layer.ctx = layer.canvas.getContext('2d'); layer.f32 = null; layer.markDirty(); doc.invalidate(); A.bus.emit('layers', doc); });
      doc.invalidate();
      A.bus.emit('layers', doc);
      return { fractional: frac, total: f.length };
    },
    applyDestructive(doc, kind, params) {
      const layer = doc.active();
      if (!layer || layer.type === 'adjust') { A.bus.emit('toast', '请选择一个像素图层'); return false; }
      const before = U.copyCanvas(layer.canvas);
      const r = doc.sel ? doc.sel.bounds : { x: 0, y: 0, w: doc.width, h: doc.height };
      const ctx = layer.ctx;
      const img = ctx.getImageData(r.x, r.y, r.w, r.h);
      const orig = new ImageData(new Uint8ClampedArray(img.data), r.w, r.h);
      const pp = Object.assign({}, params || {}, { _w: r.w, _h: r.h, _hi: doc.precision === '16' });
      defs[kind].apply(img.data, pp);
      if (doc.sel) {
        const sm = doc.sel.canvas.getContext('2d', { willReadFrequently: true }).getImageData(r.x, r.y, r.w, r.h).data;
        for (let i = 0; i < img.data.length; i += 4) {
          const a = sm[i + 3] / 255;
          if (a >= 1) continue;
          img.data[i] = orig.data[i] * (1 - a) + img.data[i] * a;
          img.data[i + 1] = orig.data[i + 1] * (1 - a) + img.data[i + 1] * a;
          img.data[i + 2] = orig.data[i + 2] * (1 - a) + img.data[i + 2] * a;
        }
      }
      if (doc.precision === '16') U.dither(img);
      ctx.putImageData(img, r.x, r.y);
      layer.markDirty();
      const after = U.copyCanvas(layer.canvas);
      doc.history.push(defs[kind].name + '（调整）',
        () => { layer.canvas = U.copyCanvas(before); layer.ctx = layer.canvas.getContext('2d'); layer.markDirty(); doc.invalidate(); },
        () => { layer.canvas = U.copyCanvas(after); layer.ctx = layer.canvas.getContext('2d'); layer.markDirty(); doc.invalidate(); });
      doc.invalidate(r);
      A.bus.emit('layers', doc);
      return true;
    },
    /* 应用滤镜到当前图层（遵守选区） */
    applyFilter(doc, kind, params) {
      const layer = doc.active();
      if (!layer || layer.type === 'adjust') { A.bus.emit('toast', '请选择一个像素图层'); return false; }
      const def = filterDefs[kind];
      if (!def) return false;
      const before = U.copyCanvas(layer.canvas);
      const r = doc.sel ? doc.sel.bounds : { x: 0, y: 0, w: doc.width, h: doc.height };
      if (r.w < 1 || r.h < 1) return false;
      const img = layer.ctx.getImageData(r.x, r.y, r.w, r.h);
      const orig = new Uint8ClampedArray(img.data);
      def.run(img.data, r.w, r.h, params || {});
      if (doc.sel) {
        const sm = doc.sel.canvas.getContext('2d', { willReadFrequently: true }).getImageData(r.x, r.y, r.w, r.h).data;
        for (let i = 0; i < img.data.length; i += 4) {
          const a = sm[i + 3] / 255;
          if (a >= 1) continue;
          img.data[i] = orig[i] * (1 - a) + img.data[i] * a;
          img.data[i + 1] = orig[i + 1] * (1 - a) + img.data[i + 1] * a;
          img.data[i + 2] = orig[i + 2] * (1 - a) + img.data[i + 2] * a;
        }
      }
      if (doc.precision === '16') U.dither(img);
      layer.ctx.putImageData(img, r.x, r.y);
      layer.markDirty();
      const after = U.copyCanvas(layer.canvas);
      doc.history.push(def.name,
        () => { layer.canvas = U.copyCanvas(before); layer.ctx = layer.canvas.getContext('2d'); layer.markDirty(); doc.invalidate(); },
        () => { layer.canvas = U.copyCanvas(after); layer.ctx = layer.canvas.getContext('2d'); layer.markDirty(); doc.invalidate(); });
      doc.invalidate();
      A.bus.emit('layers', doc);
      return true;
    },
    /* 一键增强：自动色阶 + 轻微 S 曲线 + 自然饱和度 + 清晰度 */
    autoEnhance(doc) {
      const layer = doc.active();
      if (!layer || layer.type === 'adjust') { A.bus.emit('toast', '请选择一个像素图层'); return; }
      const before = U.copyCanvas(layer.canvas);
      const img = layer.ctx.getImageData(0, 0, doc.width, doc.height);
      const d = img.data;
      for (let c = 0; c < 3; c++) {
        const hist = new Uint32Array(256);
        for (let i = c; i < d.length; i += 4) hist[d[i]]++;
        const total = doc.width * doc.height, lo = total * 0.006, hi = total * 0.994;
        let acc = 0, ib = 0, iw = 255;
        for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= lo) { ib = v; break; } }
        acc = 0;
        for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= total - hi) { iw = v; break; } }
        if (iw <= ib) { ib = 0; iw = 255; }
        const lut = new Uint8ClampedArray(256);
        for (let v = 0; v < 256; v++) {
          let t = U.clamp((v - ib) / (iw - ib), 0, 1);
          t = t * t * (3 - 2 * t) * 0.25 + t * 0.75;
          lut[v] = t * 255;
        }
        for (let i = c; i < d.length; i += 4) d[i] = lut[d[i]];
      }
      defs.vibrance.apply(d, { vibrance: 18, saturation: 2 });
      if (doc.precision === '16') U.dither(img);
      layer.ctx.putImageData(img, 0, 0);
      layer.markDirty();
      const after = U.copyCanvas(layer.canvas);
      doc.history.push('一键增强',
        () => { layer.canvas = U.copyCanvas(before); layer.ctx = layer.canvas.getContext('2d'); layer.markDirty(); doc.invalidate(); },
        () => { layer.canvas = U.copyCanvas(after); layer.ctx = layer.canvas.getContext('2d'); layer.markDirty(); doc.invalidate(); });
      doc.invalidate();
      A.bus.emit('layers', doc);
    }
  };
})(window);
