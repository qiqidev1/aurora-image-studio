// 临时调试：在 Node 里跑 psd.js 的 parseLayers，检查图层元数据
const fs = require('fs');
const vm = require('vm');

function fakeCanvas(w, h) {
  const c = { width: w || 1, height: h || 1, data: new Uint8ClampedArray((w || 1) * (h || 1) * 4) };
  c.getContext = () => ({
    createImageData: (cw, ch) => ({ width: cw, height: ch, data: new Uint8ClampedArray(cw * ch * 4) }),
    putImageData: (img, x, y) => {
      const cw = c.width;
      for (let row = 0; row < img.height; row++) {
        for (let col = 0; col < img.width; col++) {
          const di = ((y + row) * cw + (x + col)) * 4, si = (row * img.width + col) * 4;
          for (let k = 0; k < 4; k++) c.data[di + k] = img.data[si + k];
        }
      }
    },
    getImageData: (x, y, gw, gh) => ({ width: gw, height: gh, data: c.data })
  });
  return c;
}

const win = {};
const ctx = {
  window: win, console, Blob, DecompressionStream, TextDecoder, TextEncoder, fetch: global.fetch,
  document: { createElement: () => fakeCanvas(1, 1) },
  performance
};
win.Aurora = {
  util: { canvas: fakeCanvas },
  Layer: class {
    constructor(o) { Object.assign(this, o); this.visible = true; this.mask = null; this.maskEnabled = false; this.group = ''; }
    markDirty() {}
  }
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('js/psd.js', 'utf8'), ctx);

(async () => {
  const buf = fs.readFileSync('test-assets/layers.psd');
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const r = await win.Aurora.PSD.parseLayers(ab);
  console.log('doc', r.width, r.height, r.depth, 'layers', r.layers.length);
  for (const l of r.layers) {
    console.log(JSON.stringify({
      name: l.name, group: l.group, blend: l.blend, opacity: +l.opacity.toFixed(3),
      visible: l.visible, rect: l.rect, canvas: [l.canvas.width, l.canvas.height],
      px: Array.from(l.canvas.data.slice(0, 4))
    }));
  }
})().catch((e) => { console.error(e); process.exit(1); });
