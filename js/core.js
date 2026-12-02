/* Aurora Image Studio — 核心模型：文档 / 图层 / 选区 / 混合 / 历史 */
(function (global) {
  'use strict';
  const A = global.Aurora = global.Aurora || {};

  /* ============================ 工具函数 ============================ */
  const util = A.util = {
    uid() { return 'i' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4); },
    clamp(v, a, b) { return v < a ? a : (v > b ? b : v); },
    canvas(w, h) {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w));
      c.height = Math.max(1, Math.round(h));
      return c;
    },
    ctx(c) { return c.getContext('2d'); },
    copyCanvas(src) {
      const c = util.canvas(src.width, src.height);
      c.getContext('2d').drawImage(src, 0, 0);
      return c;
    },
    copyRect(src, r) {
      const c = util.canvas(r.w, r.h);
      c.getContext('2d').drawImage(src, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
      return c;
    },
    loadImage(src) {
      return new Promise((res, rej) => {
        const img = new Image();
        img.onload = () => res(img);
        img.onerror = () => rej(new Error('图片解码失败'));
        img.src = src;
      });
    },
    fileToDataURL(file) {
      return new Promise((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => res(fr.result);
        fr.onerror = () => rej(fr.error || new Error('读取失败'));
        fr.readAsDataURL(file);
      });
    },
    dataURLToBlob(durl) {
      const [head, body] = String(durl).split(',');
      const mime = (head.match(/data:([^;]+)/) || [])[1] || 'image/png';
      const bin = atob(body);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return new Blob([arr], { type: mime });
    },
    download(name, blob) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    },
    downloadCanvas(name, canvas, type, quality) {
      canvas.toBlob((b) => { if (b) util.download(name, b); }, type || 'image/png', quality);
    },
    /* CMYK TIFF（无压缩、8 位、4 通道，Photometric=5）—— 印刷交付用 */
    tiffCMYK(canvas, dpi) {
      const w = canvas.width, h = canvas.height;
      const src = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
      const px = w * h * 4;
      const ifdEntries = 13;
      const ifdLen = 2 + ifdEntries * 12 + 4;
      const offBits = 8 + ifdLen;
      const offXRes = offBits + 8;
      const offYRes = offXRes + 8;
      const offData = offYRes + 8;
      const total = offData + px;
      const buf = new ArrayBuffer(total);
      const dv = new DataView(buf);
      const u8 = new Uint8Array(buf);
      dv.setUint16(0, 0x4949, true);   // II
      dv.setUint16(2, 42, true);
      dv.setUint32(4, 8, true);
      let p = 8;
      dv.setUint16(p, ifdEntries, true); p += 2;
      const entry = (tag, type, count, value) => {
        dv.setUint16(p, tag, true); dv.setUint16(p + 2, type, true); dv.setUint32(p + 4, count, true); dv.setUint32(p + 8, value, true); p += 12;
      };
      // type: 3=SHORT 4=LONG 5=RATIONAL
      entry(256, 4, 1, w);
      entry(257, 4, 1, h);
      entry(258, 3, 4, offBits);
      entry(259, 3, 1, 1);
      entry(262, 3, 1, 5);          // Separated (CMYK)
      entry(273, 4, 1, offData);
      entry(277, 3, 1, 4);
      entry(278, 4, 1, h);
      entry(279, 4, 1, px);
      entry(282, 5, 1, offXRes);
      entry(283, 5, 1, offYRes);
      entry(296, 3, 1, 2);          // inch
      entry(284, 3, 1, 1);          // chunky
      dv.setUint32(p, 0, true); p += 4;
      for (let i = 0; i < 4; i++) dv.setUint16(offBits + i * 2, 8, true);
      dv.setUint32(offXRes, dpi || 300, true); dv.setUint32(offXRes + 4, 1, true);
      dv.setUint32(offYRes, dpi || 300, true); dv.setUint32(offYRes + 4, 1, true);
      let q = offData;
      for (let i = 0; i < src.length; i += 4) {
        const r = src[i] / 255, g = src[i + 1] / 255, b = src[i + 2] / 255;
        const k = 1 - Math.max(r, g, b);
        const inv = k >= 0.999999 ? 1 : 1 - k;
        u8[q++] = Math.round(((1 - r - k) / inv) * 255);
        u8[q++] = Math.round(((1 - g - k) / inv) * 255);
        u8[q++] = Math.round(((1 - b - k) / inv) * 255);
        u8[q++] = Math.round(k * 255);
      }
      return new Blob([buf], { type: 'image/tiff' });
    },
    /* AVIF 编码能力探测（异步；内核不支持时返回 false） */
    canAvif() {
      if (util._avif != null) return Promise.resolve(util._avif);
      const c = util.canvas(2, 2);
      c.getContext('2d').fillRect(0, 0, 2, 2);
      return new Promise((resolve) => {
        c.toBlob((b) => { util._avif = !!(b && b.type === 'image/avif'); resolve(util._avif); }, 'image/avif');
      });
    },
    /* 4×4 有序抖动：把 8 位量化误差摊开，抑制渐变条带 */
    dither(img) {
      const B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
      const d = img.data, w = img.width, h = img.height;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const t = (B[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * 0.9;
          d[i] = Math.max(0, Math.min(255, d[i] + t));
          d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + t));
          d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + t));
        }
      }
      return img;
    },
    /* 16 位/通道 PNG 编码（RGBA16，用于印刷交付流程） */
    async png16(canvas) {
      const w = canvas.width, h = canvas.height;
      const src = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
      const rowLen = w * 8;
      const raw = new Uint8Array((rowLen + 1) * h);
      let p = 0;
      for (let y = 0; y < h; y++) {
        raw[p++] = 0;
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          raw[p++] = src[i]; raw[p++] = src[i];
          raw[p++] = src[i + 1]; raw[p++] = src[i + 1];
          raw[p++] = src[i + 2]; raw[p++] = src[i + 2];
          raw[p++] = src[i + 3]; raw[p++] = src[i + 3];
        }
      }
      if (typeof CompressionStream === 'undefined') throw new Error('当前环境不支持压缩流');
      const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'));
      const idat = new Uint8Array(await new Response(stream).arrayBuffer());
      const table = new Uint32Array(256);
      for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); table[n] = c >>> 0; }
      const crc = (buf) => { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
      const putAscii = (arr, off, s) => { for (let i = 0; i < s.length; i++) arr[off + i] = s.charCodeAt(i); };
      const chunk = (type, body) => {
        const out = new Uint8Array(12 + body.length);
        const dv = new DataView(out.buffer);
        dv.setUint32(0, body.length);
        putAscii(out, 4, type);
        out.set(body, 8);
        const crcBuf = new Uint8Array(4 + body.length);
        putAscii(crcBuf, 0, type);
        crcBuf.set(body, 4);
        dv.setUint32(8 + body.length, crc(crcBuf));
        return out;
      };
      const ihdr = new Uint8Array(13);
      const iv = new DataView(ihdr.buffer);
      iv.setUint32(0, w); iv.setUint32(4, h);
      ihdr[8] = 16; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
      const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', new Uint8Array(0))];
      return new Blob(parts, { type: 'image/png' });
    },
    /* 只读文件头拿宽高（不解码像素）：PNG / JPEG / GIF / WebP，识别不了返回 null */
    readImageSize(buffer) {
      const b = new Uint8Array(buffer), dv = new DataView(buffer);
      if (b.length < 24) return null;
      if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) {
        return { w: dv.getUint32(16), h: dv.getUint32(20), type: 'png' };
      }
      if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) {
        return { w: dv.getUint16(6, true), h: dv.getUint16(8, true), type: 'gif' };
      }
      if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) {
        const kind = String.fromCharCode(b[12], b[13], b[14], b[15]);
        if (kind === 'VP8X') return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)), type: 'webp' };
        if (kind === 'VP8L') {
          const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
          return { w: 1 + (bits & 0x3FFF), h: 1 + ((bits >> 14) & 0x3FFF), type: 'webp' };
        }
        if (kind === 'VP8 ') return { w: dv.getUint16(26, true) & 0x3FFF, h: dv.getUint16(28, true) & 0x3FFF, type: 'webp' };
        return null;
      }
      if (b[0] === 0xFF && b[1] === 0xD8) {
        let p = 2;
        while (p + 9 < b.length) {
          if (b[p] !== 0xFF) { p++; continue; }
          const m = b[p + 1];
          if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
            return { w: dv.getUint16(p + 7), h: dv.getUint16(p + 5), type: 'jpg' };
          }
          const len = dv.getUint16(p + 2);
          if (len < 2) break;
          p += 2 + len;
        }
      }
      return null;
    },
    /* 16 位 PNG 解码：8/16 位、灰度/RGB/RGBA、逐行滤波 0-4；隔行扫描不支持 */
    async decodePNG16(buffer) {
      const b = new Uint8Array(buffer), dv = new DataView(buffer);
      let p = 8, w = 0, h = 0, depth = 8, ct = 6, interlace = 0;
      const idat = [];
      while (p + 8 <= b.length) {
        const len = dv.getUint32(p);
        const type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
        const data = b.subarray(p + 8, p + 8 + len);
        if (type === 'IHDR') {
          w = dv.getUint32(p + 8); h = dv.getUint32(p + 12);
          depth = b[p + 16]; ct = b[p + 17]; interlace = b[p + 20];
        } else if (type === 'IDAT') idat.push(data);
        else if (type === 'IEND') break;
        p += 12 + len;
      }
      if (!w || !h) throw new Error('不是有效 PNG');
      if (interlace) throw new Error('暂不支持隔行扫描 PNG');
      const channels = ct === 0 ? 1 : ct === 2 ? 3 : ct === 4 ? 2 : ct === 6 ? 4 : 0;
      if (!channels) throw new Error('不支持的 PNG 颜色类型 ' + ct);
      const sample = depth === 16 ? 2 : 1;
      const bpp = channels * sample, stride = w * bpp;
      let total = 0;
      idat.forEach((x) => { total += x.length; });
      const z = new Uint8Array(total);
      let zo = 0;
      idat.forEach((x) => { z.set(x, zo); zo += x.length; });
      if (typeof DecompressionStream === 'undefined') throw new Error('当前环境不支持解压流');
      const stream = new Blob([z]).stream().pipeThrough(new DecompressionStream('deflate'));
      const raw = new Uint8Array(await new Response(stream).arrayBuffer());
      const out = new Uint8Array(stride * h);
      let ri = 0;
      for (let y = 0; y < h; y++) {
        const ft = raw[ri++], row = y * stride;
        for (let x = 0; x < stride; x++) {
          const v = raw[ri++];
          const a = x >= bpp ? out[row + x - bpp] : 0;
          const up = y > 0 ? out[row - stride + x] : 0;
          const c = (x >= bpp && y > 0) ? out[row - stride + x - bpp] : 0;
          let val;
          if (ft === 0) val = v;
          else if (ft === 1) val = v + a;
          else if (ft === 2) val = v + up;
          else if (ft === 3) val = v + ((a + up) >> 1);
          else {
            const pp = a + up - c;
            const pa = Math.abs(pp - a), pb = Math.abs(pp - up), pc = Math.abs(pp - c);
            val = v + (pa <= pb && pa <= pc ? a : (pb <= pc ? up : c));
          }
          out[row + x] = val & 255;
        }
      }
      const canvas = util.canvas(w, h);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const img = ctx.createImageData(w, h), d = img.data;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * bpp, j = (y * w + x) * 4;
          const get = (k) => (depth === 16 ? out[i + k * 2] : out[i + k]);
          let r, g, bl, al;
          if (ct === 0 || ct === 4) { r = g = bl = get(0); al = ct === 4 ? get(1) : 255; }
          else { r = get(0); g = get(1); bl = get(2); al = ct === 6 ? get(3) : 255; }
          d[j] = r; d[j + 1] = g; d[j + 2] = bl; d[j + 3] = al;
        }
      }
      ctx.putImageData(img, 0, 0);
      return { canvas, width: w, height: h, depth, colorType: ct };
    },
    hexToRgb(hex) {
      let s = String(hex || '#000').replace('#', '').trim();
      if (s.length === 3) s = s.split('').map((c) => c + c).join('');
      const n = parseInt(s, 16);
      if (isNaN(n)) return { r: 0, g: 0, b: 0 };
      return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
    },
    rgbToHex(r, g, b) {
      const h = (v) => util.clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
      return '#' + h(r) + h(g) + h(b);
    },
    rgba(hex, a) {
      const c = util.hexToRgb(hex);
      return 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + a + ')';
    },
    rgbToHsl(r, g, b) {
      r /= 255; g /= 255; b /= 255;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      let h = 0, s = 0; const l = (mx + mn) / 2;
      if (mx !== mn) {
        const d = mx - mn;
        s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
        if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
        else if (mx === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h /= 6;
      }
      return { h: h * 360, s: s * 100, l: l * 100 };
    },
    hslToRgb(h, s, l) {
      h = ((h % 360) + 360) % 360 / 360; s /= 100; l /= 100;
      if (s === 0) { const v = l * 255; return { r: v, g: v, b: v }; }
      const hue2rgb = (p, q, t) => {
        if (t < 0) t += 1; if (t > 1) t -= 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
      };
      const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      const p = 2 * l - q;
      return { r: hue2rgb(p, q, h + 1 / 3) * 255, g: hue2rgb(p, q, h) * 255, b: hue2rgb(p, q, h - 1 / 3) * 255 };
    },
    lum(r, g, b) { return 0.299 * r + 0.587 * g + 0.114 * b; },
    /* 扫描透明画布的内容边界 */
    contentBounds(canvas, step) {
      const w = canvas.width, h = canvas.height, st = step || 1;
      const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
      let x0 = w, y0 = h, x1 = -1, y1 = -1;
      for (let y = 0; y < h; y += st) {
        for (let x = 0; x < w; x += st) {
          if (d[(y * w + x) * 4 + 3] > 4) {
            if (x < x0) x0 = x; if (x > x1) x1 = x;
            if (y < y0) y0 = y; if (y > y1) y1 = y;
          }
        }
      }
      if (x1 < 0) return null;
      return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
    },
    alphaBounds(canvas) { return util.contentBounds(canvas, 1); },
    clampRect(r, w, h) {
      const x = util.clamp(Math.floor(r.x), 0, w);
      const y = util.clamp(Math.floor(r.y), 0, h);
      return {
        x, y,
        w: util.clamp(Math.ceil(r.w), 0, w - x),
        h: util.clamp(Math.ceil(r.h), 0, h - y)
      };
    },
    unionRect(a, b) {
      if (!a) return b ? { ...b } : null;
      if (!b) return { ...a };
      const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
      return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
    },
    pointInRect(p, r) { return p.x >= r.x && p.y >= r.y && p.x <= r.x + r.w && p.y <= r.y + r.h; },
    formatBytes(n) {
      if (n < 1024) return n + ' B';
      if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
      return (n / 1048576).toFixed(1) + ' MB';
    },
    debounce(fn, ms) {
      let t = null;
      return function () { clearTimeout(t); const a = arguments, self = this; t = setTimeout(() => fn.apply(self, a), ms); };
    },
    clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); },
    sanitize(name) { return String(name).replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80) || 'untitled'; }
  };

  /* 事件总线 */
  const bus = A.bus = {
    _m: {},
    on(k, fn) { (this._m[k] = this._m[k] || []).push(fn); return () => this.off(k, fn); },
    off(k, fn) { const a = this._m[k]; if (a) this._m[k] = a.filter((f) => f !== fn); },
    emit(k) {
      const a = this._m[k];
      if (a) a.slice().forEach((f) => { try { f.apply(null, [].slice.call(arguments, 1)); } catch (e) { console.error(e); } });
    }
  };

  /* ============================ 混合模式 ============================ */
  const nativeMap = {
    normal: 'source-over', multiply: 'multiply', screen: 'screen', overlay: 'overlay',
    darken: 'darken', lighten: 'lighten', 'color-dodge': 'color-dodge', 'color-burn': 'color-burn',
    'hard-light': 'hard-light', 'soft-light': 'soft-light', difference: 'difference', exclusion: 'exclusion'
  };
  const lum01 = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
  const sat01 = (c) => Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);
  function setLum(c, l) { const d = l - lum01(c); return [c[0] + d, c[1] + d, c[2] + d]; }
  function clipColor(c) {
    const l = lum01(c);
    let mn = Math.min(c[0], c[1], c[2]), mx = Math.max(c[0], c[1], c[2]);
    if (mn < 0) { const d = l - mn; c = c.map((v) => l + ((v - l) * l) / (d || 1e-6)); }
    if (mx > 1) { const d = mx - l; c = c.map((v) => l + ((v - l) * (1 - l)) / (d || 1e-6)); }
    return c.map((v) => util.clamp(v, 0, 1));
  }
  function setSat(c, s) {
    const mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]);
    if (mx - mn < 1e-6) return [0, 0, 0];
    return c.map((v) => ((v - mn) * s) / (mx - mn));
  }
  A.Blend = {
    map: nativeMap,
    labels: {
      normal: '正常', multiply: '正片叠底', screen: '滤色', overlay: '叠加', darken: '变暗', lighten: '变亮',
      'color-dodge': '颜色减淡', 'color-burn': '颜色加深', 'hard-light': '强光', 'soft-light': '柔光',
      difference: '差值', exclusion: '排除', hue: '色相', saturation: '饱和度', color: '颜色', luminosity: '明度'
    },
    isNative(m) { return !!nativeMap[m]; },
    gco(m) { return nativeMap[m] || 'source-over'; },
    pixel(dst, src, mode, alpha) {
      const d = dst.data, s = src.data;
      for (let i = 0; i < d.length; i += 4) {
        const sa = s[i + 3] / 255;
        if (sa === 0) continue;
        const a = sa * alpha;
        if (a <= 0) continue;
        const b = [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255];
        const f = [s[i] / 255, s[i + 1] / 255, s[i + 2] / 255];
        let out;
        switch (mode) {
          case 'hue': out = clipColor(setLum(setSat(f, sat01(b)), lum01(b))); break;
          case 'saturation': out = clipColor(setLum(setSat(b, sat01(f)), lum01(b))); break;
          case 'color': out = clipColor(setLum(f, lum01(b))); break;
          case 'luminosity': out = clipColor(setLum(b, lum01(f))); break;
          default: continue;
        }
        d[i] = Math.round((b[0] * (1 - a) + out[0] * a) * 255);
        d[i + 1] = Math.round((b[1] * (1 - a) + out[1] * a) * 255);
        d[i + 2] = Math.round((b[2] * (1 - a) + out[2] * a) * 255);
      }
    }
  };

  /* ======================== 路径（折线 + 贝塞尔） ======================== */
  /* 路径点：{x,y, c1?:{x,y} 入控制柄, c2?:{x,y} 出控制柄}
     任何一段只要两端之一有控制柄，就按三次贝塞尔采样；否则走直线。 */
  A.Path = {
    hasCurve(points) {
      return (points || []).some((p) => p && (p.c1 || p.c2));
    },
    flatten(points, step) {
      const pts = (points || []).filter((p) => p && isFinite(p.x) && isFinite(p.y));
      if (pts.length < 2) return pts.map((p) => ({ x: p.x, y: p.y }));
      const out = [{ x: pts[0].x, y: pts[0].y }];
      const tol = step || 3;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const c1 = a.c2, c2 = b.c1;
        if (!c1 && !c2) {
          out.push({ x: b.x, y: b.y });
          continue;
        }
        const p1 = c1 || a, p2 = c2 || b;
        const approx = Math.hypot(p1.x - a.x, p1.y - a.y) + Math.hypot(p2.x - p1.x, p2.y - p1.y) + Math.hypot(b.x - p2.x, b.y - p2.y);
        const n = Math.max(4, Math.min(96, Math.ceil(approx / tol)));
        for (let k = 1; k <= n; k++) {
          const t = k / n, u = 1 - t;
          const x = u * u * u * a.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * b.x;
          const y = u * u * u * a.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * b.y;
          out.push({ x, y });
        }
      }
      return out;
    },
    /* 采样成等距点后按累计长度取点（给文字排版用） */
    measure(points, step) {
      const pts = this.flatten(points, step);
      const segs = [];
      let total = 0;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len < 0.01) continue;
        segs.push({ a, b, len, at: total });
        total += len;
      }
      const pointAt = (d) => {
        if (!segs.length) return { x: pts[0].x, y: pts[0].y, angle: 0 };
        const dd = Math.max(0, Math.min(total, d));
        let s = segs[segs.length - 1];
        for (const q of segs) { if (dd <= q.at + q.len) { s = q; break; } }
        const k = s.len ? (dd - s.at) / s.len : 0;
        return {
          x: s.a.x + (s.b.x - s.a.x) * k,
          y: s.a.y + (s.b.y - s.a.y) * k,
          angle: Math.atan2(s.b.y - s.a.y, s.b.x - s.a.x)
        };
      };
      return { points: pts, total, pointAt };
    }
  };

  /* ============================ 图层 ============================ */
  class Layer {
    constructor(o) {
      o = o || {};
      this.id = o.id || util.uid();
      this.name = o.name || '图层';
      this.type = o.type || 'raster';           // raster | text | adjust
      this.visible = o.visible !== false;
      this.opacity = o.opacity == null ? 100 : o.opacity;
      this.blend = o.blend || 'normal';
      this.locked = !!o.locked;
      this.canvas = o.canvas || util.canvas(o.width || 1, o.height || 1);
      this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
      this.mask = o.mask || null;               // 灰度画布（alpha 即遮罩）
      this.maskEnabled = o.maskEnabled !== false;
      this.maskEdit = false;
      this.text = o.text || null;
      this.adjust = o.adjust || null;
      this.effects = o.effects || null;          // 图层样式：投影/外发光/描边
      this.dirty = true;
      this._cache = null;
      this._cacheW = 0; this._cacheH = 0;
    }
    markDirty() { this.dirty = true; this._cache = null; this._pvFx = null; this._rev = (this._rev || 0) + 1; }
    /* 预览用：在缩放后的副本上渲染图层样式，避免为预览持有全分辨率样式缓存 */
    previewBitmap(s) {
      if (!this.effectsActive() || s >= 1) return this.canvas;
      const cw = this.canvas.width, ch = this.canvas.height;
      const pw = Math.max(1, Math.round(cw * s)), ph = Math.max(1, Math.round(ch * s));
      const key = pw + 'x' + ph + ':' + (this._rev || 0);
      if (this._pvFx && this._pvFx.key === key) return this._pvFx.canvas;
      const tmp = util.canvas(pw, ph);
      const tc = tmp.getContext('2d');
      tc.imageSmoothingEnabled = true;
      tc.drawImage(this.canvas, 0, 0, pw, ph);
      const e = this.effects || {};
      const scaled = {};
      Object.keys(e).forEach((k) => {
        const v = e[k];
        if (!v || typeof v !== 'object') return;
        const n = Object.assign({}, v);
        ['blur', 'dist', 'size', 'width'].forEach((f) => {
          if (typeof n[f] === 'number') n[f] = Math.max(1, Math.round(n[f] * s));
        });
        scaled[k] = n;
      });
      const clone = new Layer({ canvas: tmp, width: pw, height: ph, effects: scaled });
      const out = clone.bitmap({ width: pw, height: ph });
      this._pvFx = { key: key, canvas: out };
      return out;
    }
    clone() {
      const l = new Layer({
        name: this.name + ' 副本', type: this.type, visible: this.visible, opacity: this.opacity,
        blend: this.blend, locked: this.locked, canvas: util.copyCanvas(this.canvas),
        mask: this.mask ? util.copyCanvas(this.mask) : null, maskEnabled: this.maskEnabled,
        text: this.text ? util.clone(this.text) : null, adjust: this.adjust ? util.clone(this.adjust) : null,
        effects: this.effects ? util.clone(this.effects) : null
      });
      return l;
    }
    effectsActive() {
      const e = this.effects;
      if (!e) return false;
      return ['shadow', 'glow', 'stroke', 'innerShadow', 'bevel', 'colorOverlay', 'patternOverlay', 'gradientOverlay'].some((k) => e[k] && e[k].on);
    }
    /* 把非透明像素整体染成指定颜色（保留 alpha），用于描边/发光 */
    tinted(base, color) {
      const t = util.canvas(base.width, base.height);
      const c = t.getContext('2d');
      c.drawImage(base, 0, 0);
      c.globalCompositeOperation = 'source-in';
      c.fillStyle = color;
      c.fillRect(0, 0, t.width, t.height);
      return t;
    }
    /* 返回应用蒙版与图层样式后的位图（带缓存）：蒙版按亮度乘到 alpha 上，黑色隐藏、白色保留 */
    bitmap(doc) {
      const hasMask = !!(this.mask && this.maskEnabled);
      if (!hasMask && !this.effectsActive()) return this.canvas;
      if (this._cache && this._cacheW === doc.width && this._cacheH === doc.height && !this.dirty) return this._cache;
      let base = this.canvas;
      if (hasMask) {
        const t0 = util.canvas(doc.width, doc.height);
        const c0 = t0.getContext('2d', { willReadFrequently: true });
        c0.drawImage(this.canvas, 0, 0);
        const img = c0.getImageData(0, 0, doc.width, doc.height);
        const data = img.data;
        const mw = Math.min(this.mask.width, doc.width), mh = Math.min(this.mask.height, doc.height);
        const md = this.mask.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, Math.max(1, mw), Math.max(1, mh)).data;
        for (let y = 0; y < doc.height; y++) {
          const inRow = y < mh;
          for (let x = 0; x < doc.width; x++) {
            const i = (y * doc.width + x) * 4;
            let lum = 255;
            if (inRow && x < mw) {
              const j = (y * mw + x) * 4;
              lum = (md[j] * 0.299 + md[j + 1] * 0.587 + md[j + 2] * 0.114) * (md[j + 3] / 255);
            }
            data[i + 3] = data[i + 3] * lum / 255;
          }
        }
        c0.putImageData(img, 0, 0);
        base = t0;
      }
      const e = this.effects || {};
      const t = util.canvas(doc.width, doc.height);
      const c = t.getContext('2d', { willReadFrequently: true });
      const atop = (draw, alpha) => {
        c.save();
        c.globalAlpha = alpha;
        c.globalCompositeOperation = 'source-atop';
        draw(c);
        c.restore();
      };
      const rim = (dx, dy, blur) => {
        const r = util.canvas(doc.width, doc.height);
        const rc = r.getContext('2d');
        rc.drawImage(base, 0, 0);
        rc.globalCompositeOperation = 'destination-out';
        rc.drawImage(base, dx, dy);
        if (blur > 0) {
          const s = util.canvas(doc.width, doc.height);
          const sc = s.getContext('2d');
          sc.filter = 'blur(' + blur + 'px)';
          sc.drawImage(r, 0, 0);
          return s;
        }
        return r;
      };
      const fx = {
        shadow: {
          stage: 'back',
          draw() {
            const sh = e.shadow;
            const a = Math.PI * (sh.angle == null ? 120 : sh.angle) / 180;
            c.save();
            c.shadowColor = util.rgba(sh.color || '#000000', (sh.opacity == null ? 45 : sh.opacity) / 100);
            c.shadowBlur = sh.blur == null ? 24 : sh.blur;
            c.shadowOffsetX = Math.cos(a) * (sh.dist || 0);
            c.shadowOffsetY = Math.sin(a) * (sh.dist || 0);
            c.drawImage(base, 0, 0);
            c.restore();
          }
        },
        glow: {
          stage: 'back',
          draw: function () {
            const g = this.tinted(base, e.glow.color || '#7c5cff');
            c.save();
            c.globalAlpha = (e.glow.opacity == null ? 60 : e.glow.opacity) / 100;
            c.filter = 'blur(' + Math.max(0, e.glow.size == null ? 18 : e.glow.size) + 'px)';
            c.drawImage(g, 0, 0);
            c.restore();
          }.bind(this)
        },
        stroke: {
          stage: 'back',
          draw: function () {
            const s = this.tinted(base, e.stroke.color || '#ffffff');
            const r = Math.max(1, e.stroke.width || 3);
            c.save();
            c.globalAlpha = (e.stroke.opacity == null ? 100 : e.stroke.opacity) / 100;
            for (let i = 0; i < 24; i++) {
              const a = (i / 24) * Math.PI * 2;
              c.drawImage(s, Math.cos(a) * r, Math.sin(a) * r);
            }
            c.restore();
          }.bind(this)
        },
        innerShadow: {
          stage: 'front',
          draw: function () {
            const is = e.innerShadow;
            const ang = Math.PI * (is.angle == null ? 120 : is.angle) / 180;
            const dx = Math.cos(ang) * (is.dist || 0), dy = Math.sin(ang) * (is.dist || 0);
            const edge = rim(dx, dy, Math.max(0, is.blur == null ? 8 : is.blur));
            const tint = this.tinted(edge, is.color || '#000000');
            atop((cc) => cc.drawImage(tint, 0, 0), (is.opacity == null ? 60 : is.opacity) / 100);
          }.bind(this)
        },
        bevel: {
          stage: 'front',
          draw: function () {
            const bv = e.bevel || {};
            const size = Math.max(1, bv.size || 6);
            const hi = this.tinted(rim(size, size, Math.max(1, size / 2)), bv.highlight || '#ffffff');
            const lo = this.tinted(rim(-size, -size, Math.max(1, size / 2)), bv.shadowColor || '#000000');
            atop((cc) => cc.drawImage(lo, 0, 0), (bv.opacity == null ? 60 : bv.opacity) / 100);
            atop((cc) => cc.drawImage(hi, 0, 0), (bv.opacity == null ? 60 : bv.opacity) / 100);
          }.bind(this)
        },
        colorOverlay: {
          stage: 'front',
          draw: function () {
            const co = e.colorOverlay;
            const tint = this.tinted(base, co.color || '#ffcc00');
            atop((cc) => cc.drawImage(tint, 0, 0), (co.opacity == null ? 100 : co.opacity) / 100);
          }.bind(this)
        },
        patternOverlay: {
          stage: 'front',
          draw() {
            const po = e.patternOverlay || {};
            const tile = util.canvas(16, 16);
            const tc = tile.getContext('2d');
            tc.fillStyle = po.color || '#ffffff';
            tc.strokeStyle = po.color || '#ffffff';
            const kind = po.kind || 'stripe';
            if (kind === 'dot') {
              tc.beginPath(); tc.arc(4, 4, 2.4, 0, Math.PI * 2); tc.fill();
              tc.beginPath(); tc.arc(12, 12, 2.4, 0, Math.PI * 2); tc.fill();
            } else if (kind === 'checker') {
              tc.fillRect(0, 0, 8, 8); tc.fillRect(8, 8, 8, 8);
            } else if (kind === 'grid') {
              tc.lineWidth = 2; tc.beginPath(); tc.moveTo(0, 0); tc.lineTo(0, 16);
              tc.moveTo(8, 0); tc.lineTo(8, 16); tc.moveTo(0, 0); tc.lineTo(16, 0); tc.moveTo(0, 8); tc.lineTo(16, 8); tc.stroke();
            } else {
              tc.lineWidth = 4;
              tc.beginPath(); tc.moveTo(-4, 20); tc.lineTo(20, -4); tc.stroke();
            }
            const pc = util.canvas(doc.width, doc.height);
            const pctx = pc.getContext('2d');
            const pat = pctx.createPattern(tile, 'repeat');
            pctx.fillStyle = pat;
            pctx.fillRect(0, 0, doc.width, doc.height);
            pctx.globalCompositeOperation = 'destination-in';
            pctx.drawImage(base, 0, 0);
            atop((cc) => cc.drawImage(pc, 0, 0), (po.opacity == null ? 45 : po.opacity) / 100);
          }
        },
        gradientOverlay: {
          stage: 'front',
          draw() {
            const go = e.gradientOverlay;
            const gcan = util.canvas(doc.width, doc.height);
            const gc = gcan.getContext('2d');
            const cx = doc.width / 2, cy = doc.height / 2;
            let grad;
            if ((go.style || 'linear') === 'radial') {
              const rad = Math.max(doc.width, doc.height) * 0.62;
              grad = gc.createRadialGradient(cx, cy, 0, cx, cy, rad);
            } else {
              const a = Math.PI * (go.angle == null ? 90 : go.angle) / 180;
              const len = Math.abs(doc.width * Math.cos(a)) + Math.abs(doc.height * Math.sin(a));
              const gx = Math.cos(a) * len / 2, gy = Math.sin(a) * len / 2;
              grad = gc.createLinearGradient(cx - gx, cy - gy, cx + gx, cy + gy);
            }
            grad.addColorStop(0, go.color1 || '#ff5f6d');
            grad.addColorStop(1, go.color2 || '#7c5cff');
            gc.fillStyle = grad;
            gc.fillRect(0, 0, doc.width, doc.height);
            gc.globalCompositeOperation = 'destination-in';
            gc.drawImage(base, 0, 0);
            atop((cc) => cc.drawImage(gcan, 0, 0), (go.opacity == null ? 100 : go.opacity) / 100);
          }
        }
      };
      const DEFAULT_FX = ['shadow', 'glow', 'stroke', 'innerShadow', 'bevel', 'colorOverlay', 'patternOverlay', 'gradientOverlay'];
      const order = DEFAULT_FX.filter((k) => !Array.isArray(e.order) || e.order.indexOf(k) < 0 ? false : true)
        .concat(DEFAULT_FX.filter((k) => !Array.isArray(e.order) || e.order.indexOf(k) < 0));
      for (const k of order) {
        if (fx[k] && fx[k].stage === 'back' && e[k] && e[k].on) fx[k].draw();
      }
      c.drawImage(base, 0, 0);
      for (const k of order) {
        if (fx[k] && fx[k].stage === 'front' && e[k] && e[k].on) fx[k].draw();
      }
      this._cache = t; this._cacheW = doc.width; this._cacheH = doc.height; this.dirty = false;
      return t;
    }
    renderText() {
      const t = this.text;
      if (!t) return;
      const c = this.canvas, x = c.getContext('2d');
      x.clearRect(0, 0, c.width, c.height);
      const size = t.size || 48;
      const font = (t.italic ? 'italic ' : '') + (t.weight || 400) + ' ' + size + 'px ' + (t.family || '"Microsoft YaHei",sans-serif');
      x.font = font;
      x.fillStyle = t.color || '#ffffff';
      x.strokeStyle = t.color || '#ffffff';
      if ('letterSpacing' in x) x.letterSpacing = ((t.letterSpacing || 0)) + 'px';
      const lh = size * (t.lineHeight || 1.25);
      if (t.mode === 'path' && Array.isArray(t.path) && t.path.length > 1) {
        this._renderPathText(x, t);
      } else if (t.mode === 'paragraph') {
        this._renderParagraph(x, t, size, lh);
      } else {
        x.textBaseline = 'top';
        x.textAlign = t.align === 'center' ? 'center' : (t.align === 'right' ? 'right' : 'left');
        const lines = String(t.value == null ? '' : t.value).split('\n');
        lines.forEach((line, i) => {
          const yy = (t.y || 0) + i * lh;
          x.fillText(line, t.x || 0, yy);
          if (t.underline) {
            const w = x.measureText(line).width;
            const ww = t.align === 'center' ? w / 2 : (t.align === 'right' ? w : 0);
            x.lineWidth = Math.max(1, size / 22);
            x.beginPath();
            x.moveTo((t.x || 0) - ww, yy + size * 1.04);
            x.lineTo((t.x || 0) - ww + w, yy + size * 1.04);
            x.stroke();
          }
        });
      }
      this.markDirty();
    }
    /* 段落文字：在 boxW × boxH 的文本框内自动换行，超出裁切 */
    _renderParagraph(x, t, size, lh) {
      const boxW = Math.max(24, t.boxW || 320);
      const boxH = Math.max(size, t.boxH || 200);
      const spacing = t.letterSpacing || 0;
      const align = t.align === 'center' ? 'center' : (t.align === 'right' ? 'right' : 'left');
      const anchor = align === 'center' ? (t.x || 0) + boxW / 2 : (align === 'right' ? (t.x || 0) + boxW : (t.x || 0));
      x.save();
      x.beginPath();
      x.rect(t.x || 0, t.y || 0, boxW, boxH);
      x.clip();
      x.textBaseline = 'top';
      x.textAlign = align;
      const measured = (s) => x.measureText(s).width + spacing * Array.from(s).length;
      const rows = [];
      String(t.value == null ? '' : t.value).split('\n').forEach((src) => {
        let line = '';
        Array.from(src).forEach((ch) => {
          const test = line + ch;
          if (line && measured(test) > boxW) { rows.push(line); line = ch === ' ' ? '' : ch; }
          else line = test;
        });
        rows.push(line);
      });
      let yy = (t.y || 0);
      let first = true;
      for (const row of rows) {
        if (!first && yy + lh > (t.y || 0) + boxH + 0.5) break;
        first = false;
        x.fillText(row, anchor, yy);
        if (t.underline) {
          const w = x.measureText(row).width + spacing * Math.max(0, Array.from(row).length - 1);
          const ww = align === 'center' ? w / 2 : (align === 'right' ? w : 0);
          x.lineWidth = Math.max(1, size / 22);
          x.beginPath();
          x.moveTo(anchor - ww, yy + size * 1.04);
          x.lineTo(anchor - ww + w, yy + size * 1.04);
          x.stroke();
        }
        yy += lh;
      }
      x.restore();
    }
    /* 路径文字：沿 path（折线或贝塞尔）逐字排布并旋转 */
    _renderPathText(x, t) {
      const raw = (t.path || []).filter((p) => p && isFinite(p.x) && isFinite(p.y));
      if (raw.length < 2) return;
      const measured = A.Path.measure(raw, Math.max(2, (t.size || 48) / 26));
      const total = measured.total;
      if (!total) return;
      const pointAt = measured.pointAt;
      const size = t.size || 48;
      x.textBaseline = 'alphabetic';
      x.textAlign = 'center';
      const chars = Array.from(String(t.value == null ? '' : t.value).replace(/\n/g, ' '));
      const spacing = t.letterSpacing || 0;
      const widths = chars.map((ch) => x.measureText(ch).width + spacing);
      const textW = widths.reduce((a, b) => a + b, 0);
      let d = t.pathOffset || 0;
      if (t.align === 'center') d += (total - textW) / 2;
      else if (t.align === 'right') d += total - textW;
      const shift = t.pathShift || 0;
      for (let i = 0; i < chars.length; i++) {
        const w = widths[i];
        const p = pointAt(d + w / 2);
        x.save();
        x.translate(p.x, p.y + shift);
        x.rotate(p.angle);
        x.fillText(chars[i], 0, 0);
        if (t.underline) {
          x.lineWidth = Math.max(1, size / 22);
          x.beginPath();
          x.moveTo(-w / 2, size * 0.14);
          x.lineTo(w / 2, size * 0.14);
          x.stroke();
        }
        x.restore();
        d += w;
      }
    }
    serialize() {
      return {
        id: this.id, name: this.name, type: this.type, visible: this.visible, opacity: this.opacity,
        blend: this.blend, locked: this.locked, maskEnabled: this.maskEnabled,
        text: util.clone(this.text), adjust: util.clone(this.adjust), effects: util.clone(this.effects),
        bmp: this.canvas.toDataURL('image/png'),
        mask: this.mask ? this.mask.toDataURL('image/png') : null
      };
    }
  }
  A.Layer = Layer;

  /* ============================ 历史 ============================ */
  class History {
    constructor(doc) { this.doc = doc; this.stack = []; this.idx = -1; this.limit = 50; }
    get label() { return this.idx >= 0 ? this.stack[this.idx].label : '打开'; }
    push(label, undo, redo) {
      this.stack.length = this.idx + 1;
      this.stack.push({ label, undo, redo });
      if (this.stack.length > this.limit) this.stack.shift();
      const lim = (A.Prefs && A.Prefs.get('undoLimit')) || this.limit;
      while (this.stack.length > lim) this.stack.shift();
      this.idx = this.stack.length - 1;
      this.doc.dirty = true;
      A.bus.emit('history', this.doc);
    }
    undo() {
      if (this.idx < 0) return false;
      const e = this.stack[this.idx];
      try { e.undo(); } catch (err) { console.error(err); }
      this.idx--;
      this.doc.invalidate();
      A.bus.emit('history', this.doc);
      return true;
    }
    redo() {
      if (this.idx + 1 >= this.stack.length) return false;
      this.idx++;
      const e = this.stack[this.idx];
      try { e.redo(); } catch (err) { console.error(err); }
      this.doc.invalidate();
      A.bus.emit('history', this.doc);
      return true;
    }
    jump(i) {
      i = util.clamp(i, -1, this.stack.length - 1);
      while (this.idx > i) this.undo();
      while (this.idx < i) this.redo();
    }
    clear() { this.stack = []; this.idx = -1; A.bus.emit('history', this.doc); }
  }
  A.History = History;

  /* ============================ 文档 ============================ */
  class Doc {
    constructor(w, h, name) {
      this.id = util.uid();
      this.name = name || '未命名';
      this.width = Math.max(1, Math.round(w));
      this.height = Math.max(1, Math.round(h));
      this.layers = [];
      this.activeId = null;
      this.sel = null;
      this.comp = util.canvas(this.width, this.height);
      this.compCtx = this.comp.getContext('2d', { willReadFrequently: true });
      this.history = new History(this);
      this.zoom = 1; this.ox = 0; this.oy = 0;
      this.dirty = true;
      this._needs = true;
      this._dirtyRect = null;
      this.fileName = null;
      this.precision = '8';   // '8' | '16'：16 表示调整按高精度计算并抖动回写
      this.dpi = 72;
    }
    active() { return this.layerById(this.activeId); }
    layerById(id) { return this.layers.find((l) => l.id === id) || null; }
    indexOfLayer(id) { return this.layers.findIndex((l) => l.id === id); }
    addLayer(layer, index) {
      if (layer.canvas.width !== this.width || layer.canvas.height !== this.height) {
        const c = util.canvas(this.width, this.height);
        c.getContext('2d').drawImage(layer.canvas, 0, 0);
        layer.canvas = c;
        layer.ctx = c.getContext('2d');
      }
      if (index == null || index < 0 || index > this.layers.length) this.layers.push(layer);
      else this.layers.splice(index, 0, layer);
      if (!this.activeId) this.activeId = layer.id;
      this.dirty = true;
      this.invalidate();
      return layer;
    }
    removeLayer(id) {
      const i = this.indexOfLayer(id);
      if (i < 0) return null;
      const [l] = this.layers.splice(i, 1);
      if (this.activeId === id) this.activeId = this.layers.length ? this.layers[Math.min(i, this.layers.length - 1)].id : null;
      this.invalidate();
      return l;
    }
    setActive(id) { if (this.layerById(id)) { this.activeId = id; A.bus.emit('layers', this); } }
    invalidate(rect) {
      if (rect) this._dirtyRect = util.unionRect(this._dirtyRect, rect);
      else this._dirtyRect = { x: 0, y: 0, w: this.width, h: this.height };
      this._needs = true;
      this._pvDirty = true;
      A.bus.emit('invalidate', this);
    }
    /* 合成：可只重绘一个矩形 */
    render(rect) {
      const r = rect ? util.clampRect(rect, this.width, this.height) : { x: 0, y: 0, w: this.width, h: this.height };
      if (r.w <= 0 || r.h <= 0) return;
      const cx = this.compCtx;
      cx.save();
      cx.globalAlpha = 1;
      cx.globalCompositeOperation = 'source-over';
      cx.clearRect(r.x, r.y, r.w, r.h);

      for (const layer of this.layers) {
        if (!layer.visible || layer.opacity <= 0) continue;
        if (layer.type === 'adjust') {
          if (!layer.adjust || !A.Adjust) continue;
          const tmp = util.canvas(r.w, r.h);
          const tc = tmp.getContext('2d');
          tc.drawImage(this.comp, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
          try { A.Adjust.applyCanvas(tmp, layer.adjust.kind, layer.adjust.params, { x: 0, y: 0, w: r.w, h: r.h }); } catch (e) { console.error(e); }
          this._blit(cx, tmp, layer, r, true);
          continue;
        }
        const src = layer.bitmap(this);
        if (A.Blend.isNative(layer.blend)) {
          cx.globalAlpha = layer.opacity / 100;
          cx.globalCompositeOperation = A.Blend.map[layer.blend];
          cx.drawImage(src, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
        } else {
          cx.globalAlpha = 1;
          cx.globalCompositeOperation = 'source-over';
          const dd = cx.getImageData(r.x, r.y, r.w, r.h);
          const sd = src.getContext('2d', { willReadFrequently: true }).getImageData(r.x, r.y, r.w, r.h);
          A.Blend.pixel(dd, sd, layer.blend, layer.opacity / 100);
          cx.putImageData(dd, r.x, r.y);
        }
      }
      cx.restore();
      this._needs = false;
      this._dirtyRect = null;
      A.bus.emit('rendered', this);
    }
    /* 把 src（尺寸为 r.w×r.h 或整幅）按蒙版与不透明度画到目标 */
    _blit(cx, src, layer, r, offsetSrc) {
      const t = util.canvas(r.w, r.h);
      const tc = t.getContext('2d');
      if (offsetSrc) tc.drawImage(src, 0, 0);
      else tc.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
      if (layer.mask && layer.maskEnabled) {
        tc.globalCompositeOperation = 'destination-in';
        tc.drawImage(layer.mask, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
      }
      cx.save();
      cx.globalAlpha = layer.opacity / 100;
      cx.globalCompositeOperation = 'source-over';
      cx.drawImage(t, r.x, r.y);
      cx.restore();
    }
    ensureRender() {
      if (this._needs) {
        const r = this._dirtyRect;
        this.render(r);
      }
      return this.comp;
    }
    /* 新建文档时的容量预估：像素、内存量级、预览缩放 */
    static estimate(w, h) {
      const mp = Math.max(0, (w * h) / 1e6);
      const limitMP = (A.Prefs && A.Prefs.get('previewMaxMP')) || 40;
      const max = Math.max(1e6, limitMP * 1e6);
      const scale = w * h <= max ? 1 : Math.sqrt(max / (w * h));
      const bytes = Math.round(w * h * 4 * 2.2); // 画布 + 浮点副本 + 余量
      return {
        mp: Math.round(mp * 100) / 100, scale: scale, bytes: bytes,
        level: mp > 120 ? 'huge' : (scale < 1 ? 'large' : 'ok')
      };
    }
    /* 大文档保护：超过上限时预览按比例缩小，导出仍走全分辨率 */
    previewMaxPixels() {
      const mp = (A.Prefs && A.Prefs.get('previewMaxMP')) || 40;
      return Math.max(1e6, mp * 1e6);
    }
    previewScale() {
      const max = this.previewMaxPixels();
      const area = this.width * this.height;
      return area <= max ? 1 : Math.sqrt(max / area);
    }
    previewCanvas() {
      const s = this.previewScale();
      if (s >= 1) return this.ensureRender();
      if (this._pvCache && !this._pvDirty) return this._pvCache;
      const w = Math.max(1, Math.round(this.width * s));
      const h = Math.max(1, Math.round(this.height * s));
      const c = util.canvas(w, h);
      const x = c.getContext('2d');
      x.imageSmoothingEnabled = true;
      for (const l of this.layers) {
        if (!l.visible) continue;
        /* 调整图层：在已合成的预览上就地套一次近似调整（低分辨率算，快） */
        if (l.type === 'adjust' && l.adjust && A.Adjust && A.Adjust.applyCanvas) {
          try {
            const tmp = util.copyCanvas(c);
            A.Adjust.applyCanvas(tmp, l.adjust.kind, l.adjust.params || {});
            const a = Math.max(0, Math.min(1, (l.opacity == null ? 100 : l.opacity) / 100));
            x.globalAlpha = a;
            x.globalCompositeOperation = 'source-over';
            x.drawImage(tmp, 0, 0);
            x.globalAlpha = 1;
          } catch (e) { /* 预览里跳过无法应用的调整 */ }
          continue;
        }
        let src = l.canvas || (l.bitmap ? l.bitmap(this) : null);
        /* 图层样式：在缩放副本上渲染，预览不再为样式持有全分辨率位图 */
        if (l.previewBitmap) {
          try { src = l.previewBitmap(s) || src; } catch (e) { /* 样式失败就退回原图 */ }
        }
        if (!src) continue;
        x.globalAlpha = Math.max(0, Math.min(1, (l.opacity == null ? 100 : l.opacity) / 100));
        x.globalCompositeOperation = A.Blend && A.Blend.gco ? A.Blend.gco(l.blend) : 'source-over';
        x.drawImage(src, 0, 0, w, h);
      }
      x.globalAlpha = 1;
      x.globalCompositeOperation = 'source-over';
      this._pvCache = c;
      this._pvDirty = false;
      this._pvScale = s;
      return c;
    }
    compositeCanvas() {
      this.ensureRender();
      return util.copyCanvas(this.comp);
    }
    /* ---------- 选区 ---------- */
    setSelection(maskCanvas) {
      if (!maskCanvas) { this.sel = null; }
      else {
        const b = util.alphaBounds(maskCanvas);
        this.sel = b ? { canvas: maskCanvas, bounds: b, paths: null } : null;
      }
      this.invalidate();
      A.bus.emit('selection', this);
      return this.sel;
    }
    selectAll() {
      const c = util.canvas(this.width, this.height);
      const x = c.getContext('2d');
      x.fillStyle = '#fff';
      x.fillRect(0, 0, this.width, this.height);
      return this.setSelection(c);
    }
    deselect() { this.setSelection(null); }
    invertSelection() {
      const c = util.canvas(this.width, this.height);
      const x = c.getContext('2d');
      x.fillStyle = '#fff';
      x.fillRect(0, 0, this.width, this.height);
      if (this.sel) {
        x.globalCompositeOperation = 'destination-out';
        x.drawImage(this.sel.canvas, 0, 0);
      }
      return this.setSelection(c);
    }
    featherSelection(px) {
      if (!this.sel || !px) return;
      const c = util.canvas(this.width, this.height);
      const x = c.getContext('2d');
      x.filter = 'blur(' + px + 'px)';
      x.drawImage(this.sel.canvas, 0, 0);
      this.setSelection(c);
    }
    growSelection(px) {
      if (!this.sel) return;
      const d = Math.abs(px);
      const c = util.canvas(this.width, this.height);
      const x = c.getContext('2d');
      x.drawImage(this.sel.canvas, 0, 0);
      if (px > 0) {
        x.globalCompositeOperation = 'lighter';
        for (let a = 0; a < 360; a += 45) {
          const rad = (a * Math.PI) / 180;
          x.drawImage(this.sel.canvas, Math.cos(rad) * d, Math.sin(rad) * d);
        }
      } else {
        x.globalCompositeOperation = 'destination-out';
        for (let a = 0; a < 360; a += 45) {
          const rad = (a * Math.PI) / 180;
          x.drawImage(this.sel.canvas, Math.cos(rad) * d, Math.sin(rad) * d);
        }
      }
      this.setSelection(c);
    }
    /* ---------- 结构操作 ---------- */
    mergeDown() {
      const i = this.indexOfLayer(this.activeId);
      if (i <= 0) return false;
      const top = this.layers[i], bottom = this.layers[i - 1];
      const c = util.canvas(this.width, this.height);
      const x = c.getContext('2d');
      const draw = (l) => {
        x.globalAlpha = l.opacity / 100;
        x.globalCompositeOperation = A.Blend.isNative(l.blend) ? A.Blend.map[l.blend] : 'source-over';
        x.drawImage(l.bitmap(this), 0, 0);
      };
      draw(bottom); draw(top);
      bottom.canvas = c; bottom.ctx = x; bottom.mask = null; bottom.maskEnabled = true;
      bottom.opacity = 100; bottom.blend = 'normal'; bottom.type = 'raster'; bottom.text = null; bottom.adjust = null;
      bottom.markDirty();
      this.layers.splice(i, 1);
      this.activeId = bottom.id;
      this.invalidate();
      return true;
    }
    flatten() {
      const c = util.copyCanvas(this.ensureRender());
      const l = new Layer({ name: '背景', width: this.width, height: this.height, canvas: c });
      this.layers = [l];
      this.activeId = l.id;
      this.sel = null;
      this.invalidate();
      return l;
    }
    crop(rect) {
      const r = util.clampRect(rect, this.width, this.height);
      if (r.w < 1 || r.h < 1) return false;
      for (const l of this.layers) {
        const c = util.canvas(r.w, r.h);
        c.getContext('2d').drawImage(l.canvas, -r.x, -r.y);
        l.canvas = c; l.ctx = c.getContext('2d');
        if (l.mask) {
          const m = util.canvas(r.w, r.h);
          m.getContext('2d').drawImage(l.mask, -r.x, -r.y);
          l.mask = m;
        }
        if (l.text) { l.text.x -= r.x; l.text.y -= r.y; }
        l.markDirty();
      }
      this.width = r.w; this.height = r.h;
      this.comp = util.canvas(r.w, r.h);
      this.compCtx = this.comp.getContext('2d');
      this.sel = null;
      this.invalidate();
      return true;
    }
    resizeImage(w, h, smooth) {
      w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
      const sx = w / this.width, sy = h / this.height;
      for (const l of this.layers) {
        const c = util.canvas(w, h);
        const x = c.getContext('2d');
        x.imageSmoothingEnabled = smooth !== false;
        x.drawImage(l.canvas, 0, 0, w, h);
        l.canvas = c; l.ctx = x;
        if (l.mask) {
          const m = util.canvas(w, h);
          m.getContext('2d').drawImage(l.mask, 0, 0, w, h);
          l.mask = m;
        }
        if (l.text) {
          l.text.x *= sx; l.text.y *= sy; l.text.size *= Math.min(sx, sy);
        }
        l.markDirty();
      }
      this.width = w; this.height = h;
      this.comp = util.canvas(w, h);
      this.compCtx = this.comp.getContext('2d');
      this.sel = null;
      this.invalidate();
    }
    rotateCanvas(deg) {
      const rad = (deg * Math.PI) / 180;
      const swap = Math.abs(deg) % 180 === 90;
      const w = swap ? this.height : this.width, h = swap ? this.width : this.height;
      for (const l of this.layers) {
        const c = util.canvas(w, h);
        const x = c.getContext('2d');
        x.translate(w / 2, h / 2);
        x.rotate(rad);
        x.drawImage(l.canvas, -this.width / 2, -this.height / 2);
        l.canvas = c; l.ctx = x;
        if (l.mask) {
          const m = util.canvas(w, h);
          const mx = m.getContext('2d');
          mx.translate(w / 2, h / 2); mx.rotate(rad);
          mx.drawImage(l.mask, -this.width / 2, -this.height / 2);
          l.mask = m;
        }
        l.markDirty();
      }
      this.width = w; this.height = h;
      this.comp = util.canvas(w, h);
      this.compCtx = this.comp.getContext('2d');
      this.sel = null;
      this.invalidate();
    }
    /* 整份快照（用于裁剪/缩放等结构撤销） */
    snapshot() {
      return {
        w: this.width, h: this.height, active: this.activeId,
        layers: this.layers.map((l) => ({
          ref: l, canvas: util.copyCanvas(l.canvas), mask: l.mask ? util.copyCanvas(l.mask) : null,
          text: util.clone(l.text), adjust: util.clone(l.adjust), effects: util.clone(l.effects), opacity: l.opacity,
          blend: l.blend, visible: l.visible, name: l.name, type: l.type, maskEnabled: l.maskEnabled
        }))
      };
    }
    restoreSnapshot(s) {
      this.width = s.w; this.height = s.h;
      this.comp = util.canvas(s.w, s.h);
      this.compCtx = this.comp.getContext('2d');
      this.layers = s.layers.map((it) => {
        const l = it.ref;
        l.canvas = util.copyCanvas(it.canvas);
        l.ctx = l.canvas.getContext('2d');
        l.mask = it.mask ? util.copyCanvas(it.mask) : null;
        l.text = util.clone(it.text); l.adjust = util.clone(it.adjust);
        l.effects = util.clone(it.effects);
        l.opacity = it.opacity; l.blend = it.blend; l.visible = it.visible;
        l.name = it.name; l.type = it.type; l.maskEnabled = it.maskEnabled;
        l.markDirty();
        return l;
      });
      this.activeId = s.active;
      this.sel = null;
      this.invalidate();
    }
    toProject() {
      return {
        app: 'AuroraImageStudio', version: 2, name: this.name,
        width: this.width, height: this.height, activeId: this.activeId,
        dpi: this.dpi || 72, precision: this.precision || '8',
        layers: this.layers.map((l) => l.serialize())
      };
    }
    static async fromProject(o) {
      const d = new Doc(o.width, o.height, o.name || '未命名');
      d.dpi = o.dpi || 72;
      d.precision = o.precision === '16' || o.precision === '32' ? o.precision : '8';
      for (const item of o.layers) {
        const img = await util.loadImage(item.bmp);
        const c = util.canvas(d.width, d.height);
        c.getContext('2d').drawImage(img, 0, 0);
        let mask = null;
        if (item.mask) {
          const mi = await util.loadImage(item.mask);
          mask = util.canvas(d.width, d.height);
          mask.getContext('2d').drawImage(mi, 0, 0);
        }
        const l = new Layer({
          id: item.id, name: item.name, type: item.type, visible: item.visible, opacity: item.opacity,
          blend: item.blend, locked: item.locked, canvas: c, mask, maskEnabled: item.maskEnabled !== false,
          text: item.text, adjust: item.adjust, effects: item.effects
        });
        d.layers.push(l);
      }
      d.activeId = o.activeId || (d.layers.length ? d.layers[0].id : null);
      d.history.clear();
      d.invalidate();
      return d;
    }
  }
  A.Doc = Doc;

  /* ============================ 工厂 ============================ */
  A.newRaster = function (doc, name, fill) {
    const c = util.canvas(doc.width, doc.height);
    if (fill) { const x = c.getContext('2d'); x.fillStyle = fill; x.fillRect(0, 0, doc.width, doc.height); }
    return new Layer({ name: name || '图层', canvas: c, width: doc.width, height: doc.height });
  };
  A.newAdjust = function (doc, kind, params, name) {
    return new Layer({
      name: name || ((A.Adjust && A.Adjust.defs[kind] && A.Adjust.defs[kind].name) || '调整图层'),
      type: 'adjust', adjust: { kind, params: params || {} }, width: doc.width, height: doc.height
    });
  };
  A.newText = function (doc, text, x, y, size, extra) {
    const t = {
      value: text == null ? '双击编辑文字' : text, x: x || 40, y: y || 40,
      size: size || 64, family: '"Microsoft YaHei","PingFang SC",sans-serif',
      weight: 700, italic: false, underline: false, color: '#ffffff',
      align: 'left', lineHeight: 1.25, letterSpacing: 0,
      mode: 'point', boxW: 360, boxH: 220, pathOffset: 0, pathShift: 0
    };
    if (extra) Object.assign(t, extra);
    if (t.mode === 'paragraph') { t.align = t.align || 'left'; }
    const l = new Layer({ name: '文字：' + String(t.value).slice(0, 8), type: 'text', text: t, width: doc.width, height: doc.height });
    l.renderText();
    return l;
  };

  /* ============================ 全局状态 ============================ */
  A.State = {
    docs: [], activeId: null, tool: 'brush',
    fg: '#ffffff', bg: '#000000',
    clipboard: null,
    lastColor: '#ffffff',
    recent: [],
    activeDoc() { return this.docs.find((d) => d.id === this.activeId) || null; },
    addDoc(doc, activate) {
      this.docs.push(doc);
      if (activate !== false || !this.activeId) this.activeId = doc.id;
      A.bus.emit('docs', this.docs);
      return doc;
    },
    removeDoc(id) {
      const i = this.docs.findIndex((d) => d.id === id);
      if (i < 0) return;
      this.docs.splice(i, 1);
      if (this.activeId === id) this.activeId = this.docs.length ? this.docs[Math.max(0, i - 1)].id : null;
      A.bus.emit('docs', this.docs);
    },
    setActive(id) { if (this.docs.some((d) => d.id === id)) { this.activeId = id; A.bus.emit('docs', this.docs); } },
    setColor(which, hex) {
      this[which] = hex;
      this.lastColor = hex;
      const i = this.recent.indexOf(hex);
      if (i >= 0) this.recent.splice(i, 1);
      this.recent.unshift(hex);
      this.recent = this.recent.slice(0, 18);
      A.bus.emit('color', this);
    }
  };
})(window);
