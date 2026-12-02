/* Aurora · PSD 导入
 * ① 合成图：只读像素，兼容 8/16 位、RGB/灰度、raw / RLE / ZIP。
 * ② 保留图层：解析图层记录（含分组 lsct、混合模式、不透明度、蒙版通道忽略），
 *    生成栅格图层；暂不支持文字/智能对象/调整图层（会按栅格或跳过处理）。
 */
(function () {
  const A = window.Aurora;
  const U = A.util;

  const SIG = '8BPS';
  const MAX_LAYERS = 240;

  function readSig(dv) {
    return String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  }
  function sigAt(dv, off) {
    return String.fromCharCode(dv.getUint8(off), dv.getUint8(off + 1), dv.getUint8(off + 2), dv.getUint8(off + 3));
  }

  function packbits(src, start, end, out, outOff, rowLen) {
    let i = start, o = outOff, rowEnd = outOff + rowLen;
    while (i < end && o < rowEnd) {
      const n = (src[i++] << 24) >> 24;
      if (n >= 0) {
        const count = n + 1;
        for (let k = 0; k < count && i < end && o < rowEnd; k++) out[o++] = src[i++];
      } else if (n !== -128) {
        const count = 1 - n;
        const v = src[i++];
        for (let k = 0; k < count && o < rowEnd; k++) out[o++] = v;
      }
    }
    while (o < rowEnd) out[o++] = out[o - 1] || 0;
  }

  async function inflate(bytes) {
    if (typeof DecompressionStream === 'function') {
      const ds = new DecompressionStream('deflate');
      const stream = new Blob([bytes]).stream().pipeThrough(ds);
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    throw new Error('当前环境不支持 ZIP 压缩的 PSD');
  }

  function undoPredict(data, w, h, ch, depth) {
    const bps = depth / 8;
    const rowBytes = w * bps;
    if (bps === 1) {
      for (let c = 0; c < ch; c++) {
        const base = c * rowBytes * h;
        for (let y = 0; y < h; y++) {
          const o = base + y * rowBytes;
          for (let x = 1; x < rowBytes; x++) data[o + x] = (data[o + x] + data[o + x - 1]) & 255;
        }
      }
    } else {
      const total = w * h * ch;
      for (let i = ch; i < total; i++) {
        const cur = data[i * 2] * 256 + data[i * 2 + 1];
        const prev = data[(i - ch) * 2] * 256 + data[(i - ch) * 2 + 1];
        const v = (cur + prev) & 65535;
        data[i * 2] = v >> 8;
        data[i * 2 + 1] = v & 255;
      }
    }
  }

  function header(buffer) {
    const dv = new DataView(buffer);
    if (buffer.byteLength < 40 || readSig(dv) !== SIG) throw new Error('不是有效的 PSD 文件（缺少 8BPS 标记）');
    const version = dv.getUint16(4);
    if (version !== 1) throw new Error('仅支持 PSD 1.0（PSB 大文档暂不支持）');
    const channels = dv.getUint16(12);
    const height = dv.getUint32(14);
    const width = dv.getUint32(18);
    const depth = dv.getUint16(22);
    const mode = dv.getUint16(24);
    if (!width || !height) throw new Error('PSD 尺寸无效');
    if (width * height > 80e6) throw new Error('PSD 尺寸过大（超过 8000 万像素）');
    if (depth !== 8 && depth !== 16) throw new Error('仅支持 8 / 16 位深（当前 ' + depth + ' 位）');
    if (mode !== 3 && mode !== 1) throw new Error('仅支持 RGB 或灰度 PSD（当前颜色模式 ' + mode + '）');
    if (channels < 1) throw new Error('PSD 通道数无效');
    return { dv, channels, width, height, depth, mode };
  }

  /* ---------- 合成图 ---------- */
  async function parse(buffer) {
    const h = header(buffer);
    const { dv, channels, width, height, depth, mode } = h;
    let off = 26;
    const cmLen = dv.getUint32(off); off += 4 + cmLen;
    if (off + 4 > buffer.byteLength) throw new Error('PSD 数据不完整');
    const resLen = dv.getUint32(off); off += 4 + resLen;
    if (off + 4 > buffer.byteLength) throw new Error('PSD 数据不完整');
    const layerLen = dv.getUint32(off); off += 4 + layerLen;
    if (off + 2 > buffer.byteLength) throw new Error('PSD 数据不完整');
    const compression = dv.getUint16(off); off += 2;

    const useCh = mode === 1 ? 1 : Math.min(3, channels);
    const pixelCount = width * height;
    const bps = depth / 8;
    const planes = [];
    for (let c = 0; c < useCh; c++) planes.push(new Uint8Array(pixelCount));

    if (compression === 0) {
      const need = width * height * bps;
      for (let c = 0; c < useCh; c++) {
        const start = off + c * need;
        if (start + need > buffer.byteLength) throw new Error('PSD 像素数据被截断');
        const src = new Uint8Array(buffer, start, need);
        if (bps === 1) planes[c].set(src);
        else for (let i = 0; i < pixelCount; i++) planes[c][i] = src[i * 2];
      }
    } else if (compression === 1) {
      let p = off;
      const rows = [];
      for (let c = 0; c < useCh; c++) {
        const counts = new Uint16Array(height);
        for (let y = 0; y < height; y++) { counts[y] = dv.getUint16(p); p += 2; }
        rows.push(counts);
      }
      for (let c = 0; c < useCh; c++) {
        for (let y = 0; y < height; y++) {
          const len = rows[c][y];
          const rowLen = width * bps;
          const out = new Uint8Array(rowLen);
          packbits(new Uint8Array(buffer), p, Math.min(p + len, buffer.byteLength), out, 0, rowLen);
          p += len;
          if (bps === 1) planes[c].set(out, y * width);
          else for (let x = 0; x < width; x++) planes[c][y * width + x] = out[x * 2];
        }
      }
    } else if (compression === 2 || compression === 3) {
      const raw = await inflate(new Uint8Array(buffer, off));
      const need = pixelCount * bps * useCh;
      if (raw.length < need) throw new Error('ZIP 压缩的 PSD 数据不完整');
      const data = raw.slice(0, need);
      if (compression === 3) undoPredict(data, width, height, useCh, depth);
      for (let c = 0; c < useCh; c++) {
        const base = c * pixelCount * bps;
        if (bps === 1) planes[c].set(data.subarray(base, base + pixelCount));
        else for (let i = 0; i < pixelCount; i++) planes[c][i] = data[base + i * 2];
      }
    } else {
      throw new Error('不支持的 PSD 压缩方式：' + compression);
    }

    const canvas = U.canvas(width, height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const img = ctx.createImageData(width, height);
    const d = img.data;
    if (useCh === 1) {
      const g = planes[0];
      for (let i = 0, j = 0; i < pixelCount; i++, j += 4) { d[j] = d[j + 1] = d[j + 2] = g[i]; d[j + 3] = 255; }
    } else {
      const [r, g, b] = planes;
      for (let i = 0, j = 0; i < pixelCount; i++, j += 4) {
        d[j] = r[i]; d[j + 1] = g[i]; d[j + 2] = b[i]; d[j + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return { width, height, canvas, depth, colorMode: mode, channels, compression };
  }

  /* ---------- 图层 ---------- */
  const BLEND = {
    norm: 'normal', mul: 'multiply', scrn: 'screen', over: 'overlay', dark: 'darken', lite: 'lighten',
    hue: 'hue', sat: 'saturation', colr: 'color', lum: 'luminosity', diff: 'difference', excl: 'exclusion',
    smud: 'soft-light', hLit: 'hard-light', div: 'color-dodge', idiv: 'color-burn'
  };

  function readPascalName(dv, off, end) {
    const len = dv.getUint8(off);
    let name = '';
    for (let i = 0; i < len && off + 1 + i < end; i++) name += String.fromCharCode(dv.getUint8(off + 1 + i));
    let next = off + 1 + len;
    while ((next - off) % 4 !== 0) next++;
    return { name, next };
  }

  function readUnicodeName(dv, off, end) {
    if (off + 4 > end) return '';
    const n = dv.getUint32(off);
    let s = '';
    for (let i = 0; i < n && off + 4 + (i + 1) * 2 <= end; i++) s += String.fromCharCode(dv.getUint16(off + 4 + i * 2));
    return s;
  }

  async function readChannel(buf, dv, off, len, w, h, depth, comp) {
    const bps = depth / 8;
    const count = w * h;
    const out = new Uint8Array(count);
    if (!w || !h) return { data: out, next: off };
    if (comp === 0) {
      const need = count * bps;
      if (off + need > buf.byteLength) throw new Error('图层像素被截断');
      const src = new Uint8Array(buf, off, need);
      if (bps === 1) out.set(src);
      else for (let i = 0; i < count; i++) out[i] = src[i * 2];
      return { data: out, next: off + need };
    }
    if (comp === 1) {
      let p = off;
      const counts = new Uint16Array(h);
      for (let y = 0; y < h; y++) { counts[y] = dv.getUint16(p); p += 2; }
      for (let y = 0; y < h; y++) {
        const rowLen = w * bps;
        const row = new Uint8Array(rowLen);
        const n = counts[y];
        packbits(new Uint8Array(buf), p, Math.min(p + n, buf.byteLength), row, 0, rowLen);
        p += n;
        if (bps === 1) out.set(row, y * w);
        else for (let x = 0; x < w; x++) out[y * w + x] = row[x * 2];
      }
      return { data: out, next: p };
    }
    if (comp === 2 || comp === 3) {
      const end = Math.min(buf.byteLength, off + len);
      const raw = await inflate(new Uint8Array(buf, off, Math.max(0, end - off)));
      const need = count * bps;
      if (raw.length < need) throw new Error('图层 ZIP 数据不完整');
      const data = raw.slice(0, need);
      if (comp === 3) undoPredict(data, w, h, 1, depth);
      if (bps === 1) out.set(data);
      else for (let i = 0; i < count; i++) out[i] = data[i * 2];
      return { data: out, next: end };
    }
    throw new Error('不支持的图层压缩方式：' + comp);
  }

  const ADJUST_KEYS = ['brit', 'levl', 'curv', 'hue2', 'expA', 'blnc', 'vibr', 'blwh', 'CgEd'];

  function clampInt(v, lo, hi) {
    v = Math.round(+v || 0);
    return Math.max(lo, Math.min(hi, v));
  }

  function readUniStr(dv, off, end) {
    if (off + 4 > end) return { s: '', next: off };
    const n = dv.getUint32(off);
    let s = '';
    for (let i = 0; i < n && off + 4 + (i + 1) * 2 <= end; i++) s += String.fromCharCode(dv.getUint16(off + 4 + i * 2));
    return { s, next: off + 4 + n * 2 };
  }

  /* 最小描述符解析器：够覆盖 CgEd 里的 vibrance / black&white / 新版 brightness */
  function readDescValue(dv, off, end, type) {
    if (type === 'long') return { v: dv.getInt32(off), next: off + 4 };
    if (type === 'doub') return { v: dv.getFloat64(off), next: off + 8 };
    if (type === 'bool') return { v: !!dv.getUint8(off), next: off + 1 };
    if (type === 'TEXT') { const r = readUniStr(dv, off, end); return { v: r.s, next: r.next }; }
    if (type === 'enum') {
      const a = readUniStr(dv, off, end);
      const b = readUniStr(dv, a.next, end);
      return { v: b.s, next: b.next };
    }
    if (type === 'UntF' || type === 'UnFl') return { v: dv.getFloat64(off + 4), next: off + 12 };
    if (type === 'VlLs') {
      const n = dv.getUint32(off);
      let p = off + 4; const arr = [];
      for (let i = 0; i < n && p + 8 <= end; i++) {
        const t = sigAt(dv, p);
        const r = readDescValue(dv, p + 4, end, t);
        arr.push(r.v); p = r.next;
      }
      return { v: arr, next: p };
    }
    if (type === 'obj ') {
      const map = readObjDescriptor(dv, off, end);
      return { v: map.map, next: map.next };
    }
    return { v: null, next: end };
  }

  /* 描述符值里的 obj：可能是「classID + descriptor」，也可能直接是 descriptor */
  function readObjDescriptor(dv, off, end) {
    if (off + 4 <= end && sigAt(dv, off) === 'null') {
      const r = readDescriptor(dv, off + 4, end);
      if (Object.keys(r.map).length) return r;
    }
    return readDescriptor(dv, off, end);
  }

  function readDescriptor(dv, off, end) {
    const map = {};
    let p = off;
    if (p + 4 > end) return { map, next: end };
    const ver = dv.getUint32(p); p += 4;
    if (ver !== 16) return { map, next: end };
    const name = readUniStr(dv, p, end); p = name.next;
    p += 4;                                  // classID
    if (p + 4 > end) return { map, next: end };
    const count = dv.getUint32(p); p += 4;
    for (let i = 0; i < count && p + 8 <= end; i++) {
      const key = sigAt(dv, p).trim();
      const type = sigAt(dv, p + 4);
      const r = readDescValue(dv, p + 8, end, type);
      map[key] = r.v;
      p = r.next;
    }
    return { map, next: p };
  }

  /* 图层样式（lfx2）：投影 / 外发光 / 描边 → Aurora 的 effects */
  function readEffects(blocks, dv) {
    if (!blocks || !blocks.lfx2) return null;
    let map = null;
    try { map = readObjDescriptor(dv, blocks.lfx2.off, blocks.lfx2.end).map; } catch (e) { return null; }
    if (!map || !Object.keys(map).length) return null;
    const num = (m, k, d) => (m && typeof m[k] === 'number' ? m[k] : d);
    const colorOf = (c, d) => {
      if (!c || typeof c !== 'object') return d;
      const r = Math.round(num(c, 'Rd', 0)), g = Math.round(num(c, 'Grn', 0)), b = Math.round(num(c, 'Bl', 0));
      return U.rgbToHex(r, g, b);
    };
    const on = (m) => !!(m && m.enab);
    const fx = {};
    const sh = map.DrSh;
    if (sh) {
      fx.shadow = {
        on: on(sh),
        color: colorOf(sh.Clr, '#000000'),
        opacity: clampInt(num(sh, 'Opct', 75), 0, 100),
        blur: Math.max(0, Math.round(num(sh, 'blur', 8))),
        dist: Math.max(0, Math.round(num(sh, 'Dstn', 5))),        angle: Math.round(num(sh, 'lagl', num(sh, 'angl', 120)))
      };
    }
    const og = map.OrGl;
    if (og) {
      fx.glow = {
        on: on(og),
        color: colorOf(og.Clr, '#fff6a0'),
        opacity: clampInt(num(og, 'Opct', 70), 0, 100),
        size: Math.max(0, Math.round(num(og, 'blur', 6)))
      };
    }
    const st = map.FrFX;
    if (st) {
      fx.stroke = {
        on: on(st),
        color: colorOf(st.Clr, '#ffffff'),
        opacity: clampInt(num(st, 'Opct', 100), 0, 100),
        width: Math.max(1, Math.round(num(st, 'Sz', 3)))
      };
    }
    const any = Object.keys(fx).some((k) => fx[k].on);
    return any ? fx : (Object.keys(fx).length ? fx : null);
  }

  /* 把一个图层 extra 段里的调整块翻译成本地调整图层参数 */
  function readAdjust(blocks, dv) {
    const num = (m, k, d) => (m && typeof m[k] === 'number' ? m[k] : d);
    let desc = null;
    if (blocks.CgEd) {
      try { desc = readDescriptor(dv, blocks.CgEd.off + 4, blocks.CgEd.end).map; } catch (e) { desc = null; }
    }
    const has = (k) => !!(blocks[k] && blocks[k].len >= 4);

    if (desc && (typeof desc.vibrance === 'number' || typeof desc.Vibrance === 'number' || typeof desc.Strt === 'number')) {
      return { kind: 'vibrance', params: { vibrance: clampInt(num(desc, 'vibrance', num(desc, 'Vibrance', 0)), -100, 100), saturation: clampInt(num(desc, 'Strt', 0), -100, 100) } };
    }
    if (desc && (typeof desc.Rd === 'number' || typeof desc['Rd  '] === 'number' || typeof desc.Grn === 'number' || typeof desc['Grn '] === 'number')) {
      return {
        kind: 'blackWhite', params: {
          red: clampInt(num(desc, 'Rd', num(desc, 'Rd  ', 40)), -100, 200),
          green: clampInt(num(desc, 'Grn', num(desc, 'Grn ', 60)), -100, 200),
          blue: clampInt(num(desc, 'Bl', num(desc, 'Bl  ', 20)), -100, 200)
        }
      };
    }

    if (has('brit') || (desc && (typeof desc.brightness === 'number' || typeof desc.contrast === 'number'))) {
      const o = has('brit') ? blocks.brit.off : 0;
      let b = has('brit') ? dv.getInt16(o) : 0;
      let c = has('brit') ? dv.getInt16(o + 2) : 0;
      b = num(desc, 'brightness', b);
      c = num(desc, 'contrast', c);
      return { kind: 'brightness', params: { brightness: clampInt(b * 1.2, -150, 150), contrast: clampInt(c, -100, 100) } };
    }
    if (has('levl')) {
      const o = blocks.levl.off;
      if (dv.getUint16(o) === 2 && o + 12 <= blocks.levl.end) {
        const inB = dv.getUint16(o + 2), inW = dv.getUint16(o + 4);
        const outB = dv.getUint16(o + 6), outW = dv.getUint16(o + 8);
        const gm = dv.getUint16(o + 10);
        return { kind: 'levels', params: { inB, inW, gamma: gm ? Math.max(0.1, Math.min(3, gm / 100)) : 1, outB, outW } };
      }
    }
    if (has('curv')) {
      const o = blocks.curv.off;
      const isMap = dv.getUint8(o), ver = dv.getUint16(o + 1), cm = dv.getUint32(o + 3);
      let p = o + 7;
      let count = ver === 1 ? (function (n) { let c = 0; while (n) { c += n & 1; n >>>= 1; } return c; })(cm) : cm;
      count = Math.min(count, 8);
      if (isMap) {
        let pts = null;
        for (let c = 0; c < count && p + 256 <= blocks.curv.end; c++) {
          const lut = [];
          for (let i = 0; i < 256; i++) lut.push(dv.getUint8(p + i));
          if (c === 0) {
            pts = [];
            for (let i = 0; i < 256; i += 32) pts.push([i, lut[i]]);
            if (pts[pts.length - 1][0] !== 255) pts.push([255, lut[255]]);
          }
          p += 256;
        }
        if (pts && pts.length >= 2) return { kind: 'curves', params: { points: pts, chan: 'rgb' } };
      } else {
        const chans = [];
        for (let c = 0; c < count && p + 2 <= blocks.curv.end; c++) {
          const n = dv.getUint16(p); p += 2;
          const pts = [];
          for (let i = 0; i < n && p + 4 <= blocks.curv.end; i++) { pts.push([dv.getUint16(p), dv.getUint16(p + 2)]); p += 4; }
          chans.push(pts);
        }
        if (chans[0] && chans[0].length >= 2) return { kind: 'curves', params: { points: chans[0], chan: 'rgb' } };
      }
    }
    if (has('hue2')) {
      const o = blocks.hue2.off;
      const m = o + 9;                        // version H + enable B + colorization 3h
      return { kind: 'hue', params: { hue: clampInt(dv.getInt16(m), -180, 180), sat: clampInt(dv.getInt16(m + 2), -100, 100), light: clampInt(dv.getInt16(m + 4), -100, 100) } };
    }
    if (has('expA')) {
      const o = blocks.expA.off;
      return { kind: 'exposure', params: { exposure: clampInt(dv.getFloat32(o + 2) * 100, -300, 300) / 100, offset: clampInt(dv.getFloat32(o + 6) * 100, -50, 50) / 100, gamma: Math.max(0.1, Math.min(3, dv.getFloat32(o + 10))) } };
    }
    if (has('blnc')) {
      const o = blocks.blnc.off;
      const sh = [dv.getInt16(o), dv.getInt16(o + 2), dv.getInt16(o + 4)];
      const mid = [dv.getInt16(o + 6), dv.getInt16(o + 8), dv.getInt16(o + 10)];
      const hi = [dv.getInt16(o + 12), dv.getInt16(o + 14), dv.getInt16(o + 16)];
      const lum = dv.getUint8(o + 18);
      return { kind: 'colorBalance', params: { cr: clampInt((sh[0] * 0.5 + mid[0] + hi[0] * 0.5) / 2, -100, 100), mg: clampInt((sh[1] * 0.5 + mid[1] + hi[1] * 0.5) / 2, -100, 100), yb: clampInt((sh[2] * 0.5 + mid[2] + hi[2] * 0.5) / 2, -100, 100), preserve: !!lum } };
    }
    return null;
  }

  /* ---------- 智能对象：内嵌链接文件 ---------- */
  function readPascal(dv, off, end) {
    if (off >= end) return { s: '', next: off };
    const n = dv.getUint8(off);
    let s = '';
    for (let i = 0; i < n && off + 1 + i < end; i++) s += String.fromCharCode(dv.getUint8(off + 1 + i));
    return { s, next: off + 1 + n };
  }

  function readLinkedItem(dv, off, end) {
    if (off + 8 > end) return null;
    const kind = sigAt(dv, off);
    const version = dv.getUint32(off + 4);
    let p = off + 8;
    const uuid = readPascal(dv, p, end); p = uuid.next;
    const fn = readUniStr(dv, p, end); p = fn.next;
    const filetype = sigAt(dv, p); p += 4;
    const creator = sigAt(dv, p); p += 4;
    if (p + 9 > end) return null;
    const datasize = Number(dv.getBigUint64(p)); p += 8;
    const hasOpen = dv.getUint8(p); p += 1;
    if (hasOpen) { const d = readDescriptor(dv, p, end); p = d.next; }
    let data = null;
    if (kind === 'liFD') {
      const n = Math.min(datasize, end - p);
      data = new Uint8Array(dv.buffer, dv.byteOffset + p, n);
      p += n;
    } else if (kind === 'liFE') {
      const d = readDescriptor(dv, p, end); p = d.next;
      if (version > 3) p += 16;
      if (p + 8 <= end) p += 8;                 // 外部文件大小
    } else if (kind === 'liFA') {
      p += 8;
    }
    if (version >= 5) { const c = readUniStr(dv, p, end); p = c.next; }
    if (version >= 6 && p + 8 <= end) p += 8;
    if (version >= 7 && p + 1 <= end) p += 1;
    if (version >= 8) { const d = readDescriptor(dv, p, end); p = d.next; }
    return { kind, version, uuid: uuid.s, filename: fn.s, filetype, creator, size: datasize, data };
  }

  function readLinked(dv, start, end, map) {
    let p = start;
    let guard = 0;
    while (p + 8 <= end && guard++ < 200) {
      const len = Number(dv.getBigUint64(p));
      p += 8;
      if (!len || p + len > end) break;
      const bodyEnd = p + len;
      try {
        const item = readLinkedItem(dv, p, bodyEnd);
        if (item && item.uuid) map.set(item.uuid, item);
      } catch (e) { /* 单个链接文件坏了不影响整份 PSD */ }
      p = bodyEnd + ((4 - (len % 4)) % 4);
    }
  }

  async function rasterizeLinked(lf, width, height, rec) {
    if (!lf || !lf.data || !lf.data.length) return null;
    const bytes = lf.data;
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    let src = null;
    if (bytes[0] === 0x38 && bytes[1] === 0x42 && bytes[2] === 0x50 && bytes[3] === 0x53) {
      try { src = (await parse(ab)).canvas; } catch (e) { src = null; }
    }
    if (!src && typeof createImageBitmap === 'function') {
      try {
        const bmp = await createImageBitmap(new Blob([bytes]));
        const cc = U.canvas(bmp.width, bmp.height);
        cc.getContext('2d').drawImage(bmp, 0, 0);
        src = cc;
      } catch (e) { src = null; }
    }
    if (!src) return null;
    const w = Math.max(1, rec.right - rec.left), h = Math.max(1, rec.bottom - rec.top);
    const c = U.canvas(width, height);
    c.getContext('2d').drawImage(src, 0, 0, src.width, src.height, rec.left, rec.top, w, h);
    return c;
  }

  async function parseLayers(buffer) {
    const base = await parse(buffer);
    const h = header(buffer);
    const { dv, width, height, depth, mode } = h;
    const bps = depth / 8;
    let off = 26;
    off += 4 + dv.getUint32(off);          // 颜色模式
    off += 4 + dv.getUint32(off);          // 图像资源
    const lmLen = dv.getUint32(off); off += 4;
    const lmEnd = off + lmLen;
    if (off + 4 > buffer.byteLength) throw new Error('PSD 图层信息缺失');
    const liLen = dv.getUint32(off); off += 4;
    const liEnd = Math.min(buffer.byteLength, off + liLen);
    let count = dv.getInt16(off); off += 2;
    if (count < 0) count = -count;         // 负值表示第一个通道是透明
    if (!count) return { ...base, layers: [], width, height };
    if (count > MAX_LAYERS) throw new Error('图层过多（' + count + ' 层，上限 ' + MAX_LAYERS + '）');

    const records = [];
    for (let i = 0; i < count; i++) {
      if (off + 34 > liEnd) break;
      const top = dv.getInt32(off), left = dv.getInt32(off + 4);
      const bottom = dv.getInt32(off + 8), right = dv.getInt32(off + 12);
      off += 16;
      const nch = dv.getUint16(off); off += 2;
      const chans = [];
      for (let c = 0; c < nch; c++) {
        chans.push({ id: dv.getInt16(off), len: dv.getUint32(off + 2) });
        off += 6;
      }
      off += 4;                            // '8BIM'
      const blendKey = sigAt(dv, off).trim(); off += 4;
      const opacity = dv.getUint8(off);
      const clipping = dv.getUint8(off + 1);
      const flags = dv.getUint8(off + 2);
      off += 4;
      const extraLen = dv.getUint32(off); off += 4;
      const extraEnd = Math.min(liEnd, off + extraLen);
      let name = '图层 ' + (i + 1), group = '', divider = 0;
      const blocks = {};
      let q = off;
      if (q + 4 <= extraEnd) { const maskLen = dv.getUint32(q); q += 4 + maskLen; }
      if (q + 4 <= extraEnd) { const rLen = dv.getUint32(q); q += 4 + rLen; }
      if (q < extraEnd) { const ps = readPascalName(dv, q, extraEnd); name = ps.name || name; q = ps.next; }
      while (q + 12 <= extraEnd) {
        const sig = sigAt(dv, q);
        if (sig !== '8BIM' && sig !== '8B64') { q++; continue; }
        const key = sigAt(dv, q + 4);
        const len = dv.getUint32(q + 8);
        const dataOff = q + 12, dataEnd = Math.min(extraEnd, dataOff + len);
        if (key === 'luni') { const u = readUnicodeName(dv, dataOff, dataEnd); if (u) name = u; }
        if (key === 'lsct') divider = dv.getUint32(dataOff);
        if (ADJUST_KEYS.indexOf(key) >= 0 || key === 'SoLd' || key === 'SoLE' || key === 'plLd' || key === 'lfx2' || key === 'lmfx') blocks[key] = { off: dataOff, end: dataEnd, len: dataEnd - dataOff };
        q = dataEnd + (len % 2);
      }
      records.push({ top, left, bottom, right, chans, blend: BLEND[blendKey] || 'normal', opacity, flags, name, divider, blocks });
      off = extraEnd;
    }

    // 通道像素
    for (const rec of records) {
      const w = Math.max(0, rec.right - rec.left), hh = Math.max(0, rec.bottom - rec.top);
      rec.planes = {};
      if (!w || !hh) { off += rec.chans.reduce((a, c) => a + c.len, 0); continue; }
      const want = mode === 1 ? [0, -1] : [0, 1, 2, -1];
      for (const ch of rec.chans) {
        if (off + 2 > liEnd) break;
        const comp = dv.getUint16(off); off += 2;
        const start = off;
        if (ch.id >= -1 && ch.id <= 3) {
          if (want.includes(ch.id)) {
            const r = await readChannel(buffer, dv, off, ch.len, w, hh, depth, comp);
            rec.planes[ch.id] = r.data;
          }
        }
        off = start + ch.len;              // 严格按记录长度前进，避免解压差异错位
      }
    }

    // 全局附加信息：链接图层（智能对象的内嵌文件）
    const linked = new Map();
    let gp = off;
    if (gp + 4 <= lmEnd) { const gl = dv.getUint32(gp); gp += 4 + gl; }   // 全局图层蒙版
    let gGuard = 0;
    while (gp + 12 <= lmEnd && gGuard++ < 600) {
      const sig = sigAt(dv, gp);
      if (sig !== '8BIM' && sig !== '8B64') { gp++; continue; }
      const gkey = sigAt(dv, gp + 4);
      const glen = dv.getUint32(gp + 8);
      const d0 = gp + 12, d1 = Math.min(lmEnd, d0 + glen);
      if (gkey === 'lnkD' || gkey === 'lnk2' || gkey === 'lnk3') {
        try { readLinked(dv, d0, d1, linked); } catch (e) { /* 忽略 */ }
      }
      gp = d1 + (glen & 1);
    }

    const layers = [];
    const stack = [];
    for (const rec of records) {
      if (rec.divider === 1 || rec.divider === 2) { stack.push(rec.name || '组'); continue; }
      if (rec.divider === 3) { stack.pop(); continue; }
      const w = Math.max(0, rec.right - rec.left), hh = Math.max(0, rec.bottom - rec.top);

      /* 调整层：没有像素通道，参数在 extra 段的 brit/levl/curv/... 里 */
      let adj = null;
      try { adj = readAdjust(rec.blocks || {}, dv); } catch (e) { adj = null; }
      if (adj) {
        const al = A.newAdjust({ width, height }, adj.kind, adj.params, rec.name || '调整图层');
        al.blend = rec.blend || 'normal';
        al.opacity = Math.max(0, Math.min(100, (rec.opacity == null ? 255 : rec.opacity) / 2.55));
        al.visible = !(rec.flags & 2);
        al.group = stack.length ? stack.join(' / ') : '';
        al.psdAdjust = true;
        layers.push(al);
        continue;
      }

      /* 智能对象：没有像素通道，内容在内嵌链接文件里；取不到就从合成图裁切 */
      const soBlock = rec.blocks && (rec.blocks.SoLd || rec.blocks.SoLE);
      if (!w || !hh || !Object.keys(rec.planes).length) {
        if (!soBlock) continue;
        let idnt = '';
        try {
          const b = soBlock;
          let d = readDescriptor(dv, b.off, b.end);
          if (!d.map || !Object.keys(d.map).length) d = readDescriptor(dv, b.off + 4, b.end);
          idnt = d.map && (d.map.Idnt || d.map['Idnt'] || '') || '';
        } catch (e) { idnt = ''; }
        const lf = idnt ? linked.get(String(idnt).trim()) : null;
        let c = null;
        try { c = await rasterizeLinked(lf, width, height, rec); } catch (e) { c = null; }
        let how = 'linked';
        if (!c) {
          how = 'composite';
          c = U.canvas(width, height);
          const cc = c.getContext('2d');
          if (w && hh) cc.drawImage(base.canvas, rec.left, rec.top, w, hh, rec.left, rec.top, w, hh);
        }
        const so = new A.Layer({
          name: rec.name || '智能对象', canvas: c, width, height,
          blend: rec.blend || 'normal', opacity: rec.opacity == null ? 100 : Math.max(0, Math.min(100, rec.opacity / 2.55))
        });
        so.visible = !(rec.flags & 2);
        so.group = stack.length ? stack.join(' / ') : '';
        so.smartObject = how;
        so.smartSource = lf ? (lf.filename || lf.filetype || '') : '';
        const soFx = readEffects(rec.blocks, dv);
        if (soFx) so.effects = soFx;
        layers.push(so);
        continue;
      }

      const c = U.canvas(width, height);
      const ctx = c.getContext('2d', { willReadFrequently: true });
      const img = ctx.createImageData(w, hh);
      const d = img.data;
      const R = rec.planes[0], G = rec.planes[1], B = rec.planes[2], Al = rec.planes[-1];
      const isGray = mode === 1;
      for (let i = 0, j = 0; i < w * hh; i++, j += 4) {
        const a = Al ? Al[i] : 255;
        if (isGray) { const g = R ? R[i] : 0; d[j] = d[j + 1] = d[j + 2] = g; }
        else { d[j] = R ? R[i] : 0; d[j + 1] = G ? G[i] : (R ? R[i] : 0); d[j + 2] = B ? B[i] : (R ? R[i] : 0); }
        d[j + 3] = a;
      }
      ctx.putImageData(img, rec.left, rec.top);
      const layer = new A.Layer({
        name: rec.name || '图层', canvas: c, width, height,
        blend: rec.blend || 'normal', opacity: rec.opacity == null ? 100 : Math.max(0, Math.min(100, rec.opacity / 2.55))
      });
      layer.visible = !(rec.flags & 2);
      layer.group = stack.length ? stack.join(' / ') : '';
      layer.psdChannelCount = rec.chans.length;
      const fx = readEffects(rec.blocks, dv);
      if (fx) layer.effects = fx;
      layers.push(layer);
    }

    return {
      width, height, depth, colorMode: mode, compression: base.compression,
      canvas: base.canvas, layers: layers.reverse(), layerCount: layers.length, psdBytes: buffer.byteLength
    };
  }

  A.PSD = { parse, parseLayers, supported: true, blendMap: BLEND };
})();
