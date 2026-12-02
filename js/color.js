/* Aurora · color.js — ICC 配置、CMYK 软打样、高位深 TIFF、图层样式预设
 * 依赖 core.js（A.util / A.Blend / A.State）
 */
(function () {
  'use strict';
  const A = window.Aurora;
  const U = A.util;

  /* ---------- 最小 sRGB ICC（ICC v4 matrix/TRC，可直接嵌入 TIFF tag 34675） ---------- */
  function be32(v) { return [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]; }
  function be16(v) { return [(v >>> 8) & 255, v & 255]; }
  function s15(v) { // s15Fixed16
    const n = Math.round(v * 65536);
    return be32(n < 0 ? n + 0x100000000 : n);
  }
  function ascii(s, len) {
    const out = new Array(len).fill(0);
    for (let i = 0; i < Math.min(s.length, len); i++) out[i] = s.charCodeAt(i);
    return out;
  }
  function xyzTag(x, y, z) {
    const b = [];
    b.push.apply(b, ascii('XYZ ', 4));
    b.push(0, 0, 0, 0);
    b.push.apply(b, s15(x)); b.push.apply(b, s15(y)); b.push.apply(b, s15(z));
    return b;
  }
  function curvTag(gamma) {
    const b = [];
    b.push.apply(b, ascii('curv', 4));
    b.push(0, 0, 0, 0);
    b.push.apply(b, be32(1));           // count = 1 → u8Fixed8 gamma
    b.push.apply(b, be16(Math.round(gamma * 256)));
    return b;
  }
  /** 生成一张可用的 sRGB v4 profile（约 500 字节），返回 Uint8Array */
  function srgbProfile() {
    const tags = [
      ['desc', [].concat(ascii('desc', 4), [0, 0, 0, 0], be32(5), ascii('sRGB', 5), [0, 0, 0], be32(0), be32(0), be32(0), be32(0))],
      ['wtpt', xyzTag(0.9642, 1.0, 0.8249)],
      ['rXYZ', xyzTag(0.4360, 0.2225, 0.0139)],
      ['gXYZ', xyzTag(0.3851, 0.7169, 0.0971)],
      ['bXYZ', xyzTag(0.1431, 0.0606, 0.7141)],
      ['rTRC', curvTag(2.2)],
      ['gTRC', curvTag(2.2)],
      ['bTRC', curvTag(2.2)]
    ];
    const header = 128;
    const table = 4 + tags.length * 12;
    let off = header + table;
    const data = [];
    const tableBytes = [];
    tags.forEach(function (t) {
      tableBytes.push.apply(tableBytes, ascii(t[0], 4));
      tableBytes.push.apply(tableBytes, be32(off));
      tableBytes.push.apply(tableBytes, be32(t[1].length));
      for (let i = 0; i < t[1].length; i++) data.push(t[1][i]);
      while (data.length % 4) data.push(0);
      off = header + table + data.length;
    });
    const size = header + table + data.length;
    const b = [];
    b.push.apply(b, be32(size));
    b.push.apply(b, ascii('aurora', 4));   // preferred CMM
    b.push(0x04, 0x30, 0x00, 0x00);        // ICC v4.3
    b.push.apply(b, ascii('mntr', 4));
    b.push.apply(b, ascii('RGB ', 4));
    b.push.apply(b, ascii('XYZ ', 4));
    b.push.apply(b, [0x07, 0xE4, 0, 2, 0, 12, 0, 0, 0, 0, 0, 0]); // 2020-02-12 00:00:00
    b.push.apply(b, ascii('acsp', 4));
    b.push.apply(b, ascii('APPL', 4));
    b.push.apply(b, be32(0));              // flags
    b.push.apply(b, ascii('ARCD', 4));     // manufacturer
    b.push.apply(b, ascii('AUR1', 4));     // model
    b.push.apply(b, be32(0)); b.push.apply(b, be32(0)); // attributes
    b.push.apply(b, be32(0));              // perceptual
    b.push.apply(b, s15(0.9642)); b.push.apply(b, s15(1.0)); b.push.apply(b, s15(0.8249));
    b.push.apply(b, ascii('ARCD', 4));
    while (b.length < header) b.push(0);
    b.push.apply(b, be32(tags.length));
    b.push.apply(b, tableBytes);
    b.push.apply(b, data);
    return new Uint8Array(b);
  }

  /* ---------- CMYK ---------- */
  function srgbToCmyk(r, g, b) {
    const k = 1 - Math.max(r, g, b) / 255;
    if (k >= 0.9999) return [0, 0, 0, 255];
    const c = (1 - r / 255 - k) / (1 - k);
    const m = (1 - g / 255 - k) / (1 - k);
    const y = (1 - b / 255 - k) / (1 - k);
    return [c * 255, m * 255, y * 255, k * 255];
  }
  function cmykToSrgb(c, m, y, k) {
    return [
      (1 - c / 255) * (1 - k / 255) * 255,
      (1 - m / 255) * (1 - k / 255) * 255,
      (1 - y / 255) * (1 - k / 255) * 255
    ];
  }
  /** 软打样：模拟 CMYK 色域压缩（去饱和 + 黑场抬升 + 轻微 Y 偏），仅用于屏幕预览 */
  function softProofCanvas(src, opts) {
    const o = typeof opts === 'number' ? { strength: opts } : (opts || {});
    const s = o.strength === undefined ? 1 : o.strength;
    const cap = o.inkLimit === undefined ? 235 : o.inkLimit;
    const blackAdd = o.blackBoost === undefined ? 6 : o.blackBoost;
    const c = U.canvas(src.width, src.height);
    const x = c.getContext('2d');
    x.drawImage(src, 0, 0);
    const img = x.getImageData(0, 0, c.width, c.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      const cm = srgbToCmyk(d[i], d[i + 1], d[i + 2]);
      const mx = Math.max(cm[0], cm[1], cm[2]);
      if (mx > cap) { const k = cap / mx; cm[0] *= k; cm[1] *= k; cm[2] *= k; }
      const back = cmykToSrgb(cm[0], cm[1], cm[2], cm[3] + blackAdd);
      d[i] = d[i] + (back[0] - d[i]) * s;
      d[i + 1] = d[i + 1] + (back[1] - d[i + 1]) * s;
      d[i + 2] = d[i + 2] + (back[2] - d[i + 2]) * s * 1.01;
    }
    x.putImageData(img, 0, 0);
    return c;
  }

  /** 纸张/印刷条件预设（用于软打样近似） */
  const PAPERS = {
    coated: { name: '铜版纸（涂布）', inkLimit: 240, blackBoost: 4 },
    uncoated: { name: '胶版纸（非涂布）', inkLimit: 225, blackBoost: 9 },
    news: { name: '新闻纸', inkLimit: 200, blackBoost: 18 }
  };
  function paperParams(kind) {
    const p = PAPERS[kind] || PAPERS.coated;
    return { paper: kind in PAPERS ? kind : 'coated', inkLimit: p.inkLimit, blackBoost: p.blackBoost, strength: 1 };
  }

  /* ---------- ICC 读取（只取显示所需信息，不做色彩变换） ---------- */
  function iccParse(buffer) {
    const b = new Uint8Array(buffer);
    if (b.length < 132) throw new Error('文件太短');
    const sig = String.fromCharCode(b[36], b[37], b[38], b[39]);
    if (sig !== 'acsp') throw new Error('不是 ICC 配置（缺少 acsp 签名）');
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const major = b[8], minor = b[9];
    const colorSpace = String.fromCharCode(b[16], b[17], b[18], b[19]).trim();
    const pcs = String.fromCharCode(b[20], b[21], b[22], b[23]).trim();
    const n = dv.getUint32(128);
    let desc = '', white = null, gamma = null;
    for (let i = 0; i < n && 132 + i * 12 + 12 <= b.length; i++) {
      const off = 132 + i * 12;
      const tag = String.fromCharCode(b[off], b[off + 1], b[off + 2], b[off + 3]).trim();
      const toff = dv.getUint32(off + 4);
      const tlen = dv.getUint32(off + 8);
      if (toff + tlen > b.length || tlen < 8) continue;
      if (tag === 'desc') {
        // v2: 'desc' + 4 reserved + u32 asciiCount + ascii
        const type = String.fromCharCode(b[toff], b[toff + 1], b[toff + 2], b[toff + 3]);
        if (type === 'desc') {
          const cnt = dv.getUint32(toff + 8);
          let s = '';
          for (let k = 0; k < Math.min(cnt, 128); k++) s += String.fromCharCode(b[toff + 12 + k] || 0);
          desc = s.replace(/\0+$/, '');
        } else if (type === 'mluc') {
          const recs = dv.getUint32(toff + 8);
          if (recs > 0) {
            const len = dv.getUint32(toff + 20), o2 = dv.getUint32(toff + 24);
            let s = '';
            for (let k = 0; k + 1 < len; k += 2) s += String.fromCharCode((b[toff + o2 + k] << 8) | b[toff + o2 + k + 1]);
            desc = s.replace(/\0+$/, '');
          }
        }
      } else if (tag === 'wtpt') {
        const type = String.fromCharCode(b[toff], b[toff + 1], b[toff + 2], b[toff + 3]);
        if (type === 'XYZ ') {
          const rd = (o3) => dv.getInt32(toff + o3) / 65536;
          white = { x: rd(8), y: rd(12), z: rd(16) };
        }
      } else if (tag === 'rTRC' || tag === 'gTRC' || tag === 'bTRC') {
        const type = String.fromCharCode(b[toff], b[toff + 1], b[toff + 2], b[toff + 3]);
        if (type === 'curv') {
          const cnt = dv.getUint32(toff + 8);
          if (cnt === 1) {
            const g = dv.getUint16(toff + 12) / 256;
            if (gamma === null) gamma = g;
          }
        }
      }
    }
    return { name: desc || 'ICC 配置', version: major + '.' + minor, colorSpace: colorSpace, pcs: pcs, white: white, gamma: gamma, bytes: b.length };
  }


  /* ---------- 16 位 TIFF（RGB，无压缩，带 ICC） ---------- */
  function writeIfdEntry(arr, tag, type, count, value) {
    arr.push.apply(arr, be16(tag));
    arr.push.apply(arr, be16(type));
    arr.push.apply(arr, be32(count));
    arr.push.apply(arr, value);
  }
  function tiffRGB16(canvas, dpi, icc) {
    const w = canvas.width, h = canvas.height;
    const px = canvas.getContext('2d').getImageData(0, 0, w, h).data;
    const dataLen = w * h * 6;
    const profile = icc || srgbProfile();
    const ifdOff = 8;
    const entryCount = 13;
    const dataOff = ifdOff + 2 + entryCount * 12 + 4;
    const bpsOff = dataOff;
    const iccOff = bpsOff + 6;
    const pixOff = iccOff + profile.length;
    const total = pixOff + dataLen;
    const out = new Uint8Array(total);
    let p = 0;
    out[p++] = 0x49; out[p++] = 0x49; out[p++] = 42; out[p++] = 0; // little-endian
    const dv = new DataView(out.buffer);
    dv.setUint32(4, ifdOff, true);
    dv.setUint16(ifdOff, entryCount, true);
    let e = ifdOff + 2;
    function ent(tag, type, count, value) {
      dv.setUint16(e, tag, true); dv.setUint16(e + 2, type, true);
      dv.setUint32(e + 4, count, true); dv.setUint32(e + 8, value, true);
      e += 12;
    }
    ent(256, 4, 1, w);            // ImageWidth
    ent(257, 4, 1, h);            // ImageLength
    ent(258, 3, 3, bpsOff);       // BitsPerSample → 16,16,16
    ent(259, 3, 1, 1);            // Compression none
    ent(262, 3, 1, 2);            // Photometric RGB
    ent(273, 4, 1, pixOff);       // StripOffsets
    ent(277, 3, 1, 3);            // SamplesPerPixel
    ent(278, 4, 1, h);            // RowsPerStrip
    ent(279, 4, 1, dataLen);      // StripByteCounts
    ent(282, 5, 1, 0);            // XResolution → 用 rational 偏移 0 表示下面单独写
    ent(283, 5, 1, 0);
    ent(296, 3, 1, 2);            // ResolutionUnit inch
    ent(34675, 7, profile.length, iccOff);
    dv.setUint32(e, 0, true);
    // BitsPerSample
    dv.setUint16(bpsOff, 16, true); dv.setUint16(bpsOff + 2, 16, true); dv.setUint16(bpsOff + 4, 16, true);
    out.set(profile, iccOff);
    // 像素：8 位 → 16 位（×257），大端序（TIFF 默认大端）
    let q = pixOff;
    for (let i = 0; i < px.length; i += 4) {
      for (let ch = 0; ch < 3; ch++) {
        const v = px[i + ch] * 257;
        out[q++] = (v >> 8) & 255;
        out[q++] = v & 255;
      }
    }
    return new Blob([out], { type: 'image/tiff' });
  }

  /* ---------- 图层样式预设 ---------- */
  const PKEY = 'aurora.fxpresets.v1';
  function readPresets() {
    try {
      const a = JSON.parse(localStorage.getItem(PKEY) || '[]');
      return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
  }
  function savePreset(name, effects) {
    const list = readPresets().filter(function (x) { return x.name !== name; });
    list.unshift({ name: name, effects: U.clone(effects), at: Date.now() });
    localStorage.setItem(PKEY, JSON.stringify(list.slice(0, 40)));
    return list.length;
  }
  function removePreset(name) {
    const list = readPresets().filter(function (x) { return x.name !== name; });
    localStorage.setItem(PKEY, JSON.stringify(list));
    return list.length;
  }
  function applyPreset(doc, layer, name) {
    const item = readPresets().filter(function (x) { return x.name === name; })[0];
    if (!item) return false;
    const before = layer.effects ? U.clone(layer.effects) : null;
    layer.effects = U.clone(item.effects);
    layer.markDirty();
    doc.history.push('应用样式预设「' + name + '」',
      function () { layer.effects = before ? U.clone(before) : null; layer.markDirty(); },
      function () { layer.effects = U.clone(item.effects); layer.markDirty(); });
    doc.invalidate();
    return true;
  }

  A.Color = {
    srgbProfile: srgbProfile,
    srgbToCmyk: srgbToCmyk,
    cmykToSrgb: cmykToSrgb,
    softProofCanvas: softProofCanvas,
    tiffRGB16: tiffRGB16,
    iccParse: iccParse,
    PAPERS: PAPERS,
    paperParams: paperParams
  };
  A.StylePresets = {
    list: readPresets,
    save: savePreset,
    remove: removePreset,
    apply: applyPreset,
    exportJSON: function () { return JSON.stringify(readPresets(), null, 2); },
    importText: function (text, merge) {
      let arr;
      try { arr = JSON.parse(text); } catch (e) { throw new Error('不是有效的 JSON'); }
      if (!Array.isArray(arr)) throw new Error('预设文件格式不对');
      let list = merge ? readPresets() : [];
      arr.forEach(function (x) {
        if (!x || !x.name || !x.effects) return;
        list = list.filter(function (y) { return y.name !== x.name; });
        list.unshift({ name: String(x.name).slice(0, 60), effects: x.effects, at: Date.now() });
      });
      localStorage.setItem(PKEY, JSON.stringify(list.slice(0, 60)));
      return list.length;
    }
  };
})();
