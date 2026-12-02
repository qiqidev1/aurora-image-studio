/* Aurora · 本地 AI 抠图（u2netp，ONNX Runtime Web / WASM）
 * 完全离线：模型在 models/u2netp.onnx，运行时在 vendor/ort/。
 * 首次调用会加载 ~14MB wasm 与 4.4MB 模型，之后复用同一个 session。
 */
(function () {
  const A = window.Aurora;
  const U = A.util;

  const MODEL = 'models/u2netp.onnx';
  const ORT_DIR = 'vendor/ort/';
  const SIZE = 320;

  let session = null;
  let loading = null;
  let loadError = null;
  let lastMs = 0;
  let backend = null;
  let gpuProbe = null;
  let forceWasm = false;
  let lastGpuError = '';

  function gpuAvailable() {
    if (!navigator.gpu) return Promise.resolve(false);
    if (!gpuProbe) {
      gpuProbe = navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
        .then((ad) => !!ad).catch(() => false);
    }
    return gpuProbe;
  }

  function inject(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => (window.ort ? resolve(window.ort) : reject(new Error('onnxruntime-web 初始化失败')));
      s.onerror = () => reject(new Error('无法加载 ' + src));
      document.head.appendChild(s);
    });
  }

  function loadOrt(gpu) {
    if (window.ort) return Promise.resolve(window.ort);
    return inject(ORT_DIR + (gpu ? 'ort.webgpu.min.js' : 'ort.wasm.min.js'));
  }

  async function fetchBuf(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error('读取 ' + url + ' 失败（HTTP ' + res.status + '）');
    return res.arrayBuffer();
  }

  async function ensure() {
    if (session) return session;
    if (loading) return loading;
    loading = (async () => {
      const wantGpu = !forceWasm && await gpuAvailable();
      const ort = await loadOrt(wantGpu);
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.simd = true;
      ort.env.wasm.wasmPaths = new URL(ORT_DIR, location.href).href;
      if (ort.env.webgpu) ort.env.webgpu.powerPreference = 'high-performance';
      const model = await fetchBuf(new URL(MODEL, location.href).href);
      let s = null;
      if (wantGpu) {
        try {
          s = await ort.InferenceSession.create(model, {
            executionProviders: ['webgpu', 'wasm'],
            graphOptimizationLevel: 'all'
          });
          backend = 'webgpu';
        } catch (e) {
          s = null;                       // WebGPU 初始化失败就退回 WASM
        }
      }
      if (!s) {
        s = await ort.InferenceSession.create(model, {
          executionProviders: ['wasm'],
          graphOptimizationLevel: 'all'
        });
        backend = 'wasm';
      }
      session = s;
      loadError = null;
      return session;
    })().catch((e) => {
      loading = null;
      loadError = e && e.message ? e.message : String(e);
      throw e;
    });
    return loading;
  }

  /* 推理执行：WebGPU 在显存吃紧或驱动拒绝建管线时会抛错，这里就地降级到 WASM 重试一次 */
  async function runGuarded(s, feeds) {
    try {
      return await s.run(feeds);
    } catch (err) {
      if (backend !== 'webgpu') throw err;
      lastGpuError = String((err && err.message) || err).slice(0, 240);
      session = null; s = null; loading = null; backend = 'wasm'; forceWasm = true;
      const s2 = await ensure();
      const f2 = {};
      Object.keys(feeds).forEach((k) => { f2[s2.inputNames[0]] = feeds[k]; });
      return await s2.run(f2);
    }
  }

  /* 返回与原图同尺寸的「白色 + alpha」蒙版画布 */
  async function cutout(canvas) {
    const t0 = performance.now();
    const s = await ensure();
    const ort = window.ort;
    const c = U.canvas(SIZE, SIZE);
    const x = c.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high';
    x.drawImage(canvas, 0, 0, SIZE, SIZE);
    const px = x.getImageData(0, 0, SIZE, SIZE).data;
    const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
    const plane = SIZE * SIZE;
    const input = new Float32Array(3 * plane);
    for (let i = 0; i < plane; i++) {
      const o = i * 4;
      input[i] = (px[o] / 255 - mean[0]) / std[0];
      input[plane + i] = (px[o + 1] / 255 - mean[1]) / std[1];
      input[2 * plane + i] = (px[o + 2] / 255 - mean[2]) / std[2];
    }
    const feeds = {};
    feeds[s.inputNames[0]] = new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]);
    const out = await runGuarded(s, feeds);
    const t = out[s.outputNames[0]];
    const m = t.data;
    const mask = U.canvas(SIZE, SIZE);
    const mx = mask.getContext('2d');
    const img = mx.createImageData(SIZE, SIZE);
    for (let i = 0; i < plane; i++) {
      const v = Math.max(0, Math.min(1, m[i]));
      img.data[i * 4] = 255; img.data[i * 4 + 1] = 255; img.data[i * 4 + 2] = 255;
      img.data[i * 4 + 3] = Math.round(v * 255);
    }
    mx.putImageData(img, 0, 0);
    const full = U.canvas(canvas.width, canvas.height);
    const fx = full.getContext('2d');
    fx.imageSmoothingQuality = 'high';
    fx.drawImage(mask, 0, 0, canvas.width, canvas.height);
    lastMs = Math.round(performance.now() - t0);
    return { mask: full, ms: lastMs, input: SIZE };
  }

  A.AI = {
    ensure,
    cutout,
    modelUrl: MODEL,
    get ready() { return !!session; },
    get loading() { return !!loading && !session; },
    get error() { return loadError; },
    get lastMs() { return lastMs; },
    get backend() { return backend; },
    get gpu() { return backend === 'webgpu'; },
    get gpuError() { return lastGpuError; }
  };
})();
