# 引擎 API 速查

> 所有模块挂在全局 `Aurora` 命名空间（源码里 `const A = global.Aurora`）。这份文档只列**跨模块稳定可用**的接口；内部辅助函数请看对应文件的实现。签名以源码为准，括号里的默认值是常见配置。

---

## `A.U` — 工具函数（`js/core.js`）

| 方法 | 说明 |
| --- | --- |
| `U.uid()` | 生成短 id（图层 / 文档 / 历史用） |
| `U.clamp(v, a, b)` | 数值夹取 |
| `U.canvas(w, h)` | 建离屏 canvas（返回 `{canvas, ctx}` 或 canvas，见实现） |
| `U.copyCanvas(src)` | 复制 canvas（同步，尺寸一致） |
| `U.copyRect(src, r)` | 复制 canvas 的某个矩形 |
| `U.loadImage(src)` | `Promise<HTMLImageElement>`，支持 URL / dataURL / Blob URL |
| `U.fileToDataURL(file)` / `U.dataURLToBlob(url)` | File ↔ dataURL |
| `U.download(blob, name)` / `U.downloadCanvas(canvas, name, type, quality)` | 触发下载（Web 版；桌面版由 `auroraDesktop.saveAs` 接管） |
| `U.tiffCMYK(canvas, dpi)` | 生成 4 通道小端 TIFF（Photometric=5），返回 `Uint8Array` |
| `U.canAvif()` | 探测 `canvas.toBlob('image/avif')` 能力 |
| `U.dither(img)` | 4×4 Bayer 抖动，16 位精度回写 8 位画布时用 |
| `U.readImageSize(buffer)` | 只读文件头 4KB 取尺寸：PNG / JPEG / GIF / WebP，返回 `{w,h,type}` 或 `null` |
| `U.decodePNG16(buffer)` | 解 8/16 位 PNG（colorType 0/2/4/6，滤波 0–4，隔行报错），返回 `{canvas,width,height,depth}` |
| `U.hexToRgb` / `U.rgbToHex` / `U.rgbToHsl` / `U.hslToRgb` / `U.lum(r,g,b)` | 颜色换算 |
| `U.contentBounds(canvas)` / `U.alphaBounds(canvas)` | 非透明像素包围盒 |
| `U.clampRect(r, w, h)` / `U.unionRect(a,b)` / `U.pointInRect(r,x,y)` | 矩形工具 |
| `U.formatBytes(n)` | `1.4 MB` 之类 |
| `U.debounce(fn, ms)` | 防抖 |
| `U.clone(v)` / `U.sanitize(name)` | 深拷贝 / 文件名净化 |
| `U.bus.on/off/emit` | 事件总线（`A.bus` 同体）：`doc`、`layers`、`history`、`plugins`、`colors` 等频道 |

---

## `A.Blend` — 混合模式（`js/core.js`）

```js
A.Blend.map          // { normal:'source-over', multiply:'multiply', ... }
A.Blend.labels       // 中文名 → key
A.Blend.isNative(mode)
A.Blend.gco(mode)    // 得到可用于 ctx.globalCompositeOperation 的值
A.Blend.pixel(d, s, mode, alpha)   // 单像素合成（d/s 为 [r,g,b,a]，返回 [r,g,b,a]）
```

16 种模式：normal / multiply / screen / overlay / darken / lighten / color-dodge / color-burn / hard-light / soft-light / difference / exclusion / hue / saturation / color / luminosity。浮点版见 `A.Float`。

---

## `A.Path` — 路径（`js/core.js`）

```js
A.Path.hasCurve(nodes)        // 是否存在贝塞尔句柄
A.Path.flatten(nodes, step)   // 折线化 → [{x,y}...]
A.Path.measure(nodes, step)   // 总长
A.Path.pointAt(nodes, t)      // {x, y, angle}，t ∈ [0,1]，文字沿路径逐字定位用
```

`nodes` 结构：`[{x, y, inX?, inY?, outX?, outY?}]`，闭合路径另有 `closed: true`。

---

## `A.Layer` — 图层（`js/core.js`）

```js
const l = new A.Layer({ canvas, x, y, width, height, name, type, opacity, blend, visible, locked });

l.markDirty()             // 清缓存（_cache / _pvFx）并 _rev++
l.bitmap(doc)             // 带图层样式的全分辨率位图（有缓存）
l.previewBitmap(s)        // 按比例 s 渲染样式（预览用，缩放 blur/dist/size/width）
l.clone()                 // 深拷贝（含 canvas 与 mask）
l.effectsActive()         // 是否有启用的样式
l.tinted(color)           // 颜色叠加用
l.serialize()             // 转可 JSON 的对象
```

样式表 `l.effects`：`shadow` / `glow` / `stroke` / `innerShadow` / `bevel` / `colorOverlay` / `patternOverlay` / `gradientOverlay`，`l.effects.order` 控制顺序，每个条目有 `stage:'back'|'front'`。

---

## `A.Doc` — 文档（`js/core.js`）

```js
const doc = new A.Doc({ width, height, name, dpi, precision });

// 图层
doc.layers / doc.active / doc.activeId
doc.layerById(id) / doc.indexOfLayer(layer)
doc.addLayer(layer, index?) / doc.removeLayer(index) / doc.setActive(index)

// 选区
doc.setSelection(rectOrMask) / doc.selectAll() / doc.deselect()
doc.invertSelection() / doc.featherSelection(px) / doc.growSelection(px)

// 合成
doc.ensureRender() / doc.render() / doc.invalidate(rect?)
doc.previewMaxPixels() / doc.previewScale()
doc.previewCanvas()        // 低分辨率合成（含调整层与样式）
doc.compositeCanvas()      // 全分辨率合成（导出用）

// 结构
doc.mergeDown() / doc.flatten() / doc.crop(rect) / doc.resizeImage(w, h, smooth)
doc.rotateCanvas(deg)

// 历史
doc.snapshot() / doc.restoreSnapshot(s)

// 工程
doc.toProject()                       // → JSON（version 2，含 precision/dpi）
A.Doc.fromProject(obj)                // async → Doc

// 估算（新建文档时提示容量）
A.Doc.estimate(w, h)   // → { mp, scale, bytes, level: 'ok'|'large'|'huge' }
```

---

## `A.History` — 撤销栈（`js/core.js`）

```js
const h = new A.History(doc, limit);
h.push(label)     // 记录快照
h.undo() / h.redo()
h.jump(i)         // 跳到第 i 步
h.clear()
```

---

## `A.Float` — 浮点合成（`js/float.js`）

```js
A.Float.modes              // 16 种混合名
A.Float.fromCanvas(c)      // canvas → { data: Float32Array, w, h }
A.Float.toCanvas(f32, canvas)
A.Float.composite(dst, src, mode, alpha)   // 预乘公式；未知模式返回 null
A.Float.blendPixel(d, s, mode, alpha)
A.Float.ensureF32(layer) / A.Float.writeF32(layer)
A.Float.fillLayer(layer, color)
A.Float.stroke(doc, layer, from, to, o)    // o: {size,hardness,flow,opacity,spacing,color,erase,defer}
A.Float.queueFlush(layer, rect)            // 按帧合并脏矩形
A.Float.flushPending(layer)                // 立即写回
A.Float.flushRect(layer, rect)
```

---

## `A.Adjust` — 调整与滤镜（`js/adjust.js`）

```js
A.Adjust.defs            // 15 类调整的定义表
A.Adjust.filters         // 15 个滤镜的定义表
A.Adjust.label(kind)     // 中文名
A.Adjust.defaults(kind) / A.Adjust.filterDefaults(kind)
A.Adjust.curveLUT(points)          // 曲线采样 → 256 项 LUT
A.Adjust.applyCanvas(canvas, kind, params)   // 直接改传入的 canvas（预览/导出同一条路）
```

定义结构：`{ name, params:[{key,label,type,min,max,def}], apply(data,w,h,p) }`，`data` 是 RGBA8 的 `Uint8ClampedArray`。

---

## `A.Paint` — 工具与画笔（`js/paint.js`）

```js
A.Paint.TOOLS       // 22 个工具的 key → 中文名
A.Paint.tool        // 当前工具
A.Paint.setTool(key)
A.Paint.stroke(...)          // 内部笔画状态机（由指针事件驱动）
A.Paint.dab(pt, from?)       // 画一个笔尖
```

---

## `A.PSD` — PSD 导入（`js/psd.js`）

```js
A.PSD.parse(buffer)          // 合成图 → canvas
A.PSD.parseLayers(buffer)    // 保留图层：分组 / 混合 / 不透明度 / 调整层 / 图层样式 / 智能对象（栅格化）
A.PSD.blendMap               // PSD 混合模式 → Aurora 模式
```

---

## `A.AI` — 本地抠图（`js/ai.js`）

```js
await A.AI.ensure()          // 加载 ORT + 模型（WebGPU 优先，失败自动降级 WASM）
await A.AI.cutout(canvas, opts)   // → { canvas, ms, backend }
A.AI.ready / A.AI.loading / A.AI.backend / A.AI.gpu / A.AI.gpuError / A.AI.lastMs
A.AI.modelUrl                // models/u2netp.onnx
```

WebGPU 建管线失败（`E_OUTOFMEMORY` 等）会被内部捕获：切到 wasm、`backend='wasm'`、`forceWasm=true` 后重试一次，调用方无感。

---

## `A.Actions` — 动作与批量（`js/actions.js`）

```js
// 录制
A.Actions.start() / stop(name) / cancel() / record(step)
A.Actions.library()          // 已保存动作
A.Actions.get(id) / rename(id, name) / remove(id)
A.Actions.exportStep(step)   // 转可存 JSON

// 条件
A.Actions.composeFilter(rows, mode)     // 规则行 → 条件树（支持 group 嵌套）
A.Actions.matchDoc(doc, when)           // 布尔
A.Actions.explainFilter(doc, when)      // { ok, failed:[{kind,label,want}] }
A.Actions.sourceTypeOf(file, name)      // 先 MIME 后扩展名

// 执行
A.Actions.run(doc, steps)               // 返回应用步数；跳过项在 A.Actions.skips
A.Actions.label(step)                   // 中文描述

// 批量
await A.Actions.preflight(files, { maxPixels })   // { count,total,over,unknown,cap,rows }
A.Actions.pickRows(rows, 'all'|'none'|'fit')      // 勾选结果（fit=只选未超限）
A.Actions.preflightCsv(rows)                      // 带 BOM 的 CSV 文本
A.Actions.maxBatchPixels()                        // 内存闸门（prefs.batchMaxMP）
await A.Actions.batch(files, {
  steps, filter, concurrency, maxVolumeBytes, onProgress
})   // → { blob, blobs, parts, count, log }
```

---

## `A.Extras` — 功能中心（`js/extras.js`）

`A.Extras.open(id)` 打开对应功能卡（证件照 / 抠图换底 / 九宫格切图 / 批量水印 / 压缩 / 社交尺寸 / 圆角图标 / 一键增强 / 批量动作…）。卡片清单在 `A.Extras.CARDS`。

---

## `A.Plugin` / `A.Script` — 扩展（`js/plugin.js`）

```js
A.Plugin.register({ name, desc, author, run(ctx) })   // ctx = { doc, A, api, U }
A.Plugin.list() / A.Plugin.get(name) / await A.Plugin.run(name, doc) / A.Plugin.unregister(name)

A.Script.run(code, doc)      // 在受限作用域里跑一段 JS（new Function）
A.Script.examples
```

---

## `A.Prefs` / `A.Session` — 存储（`js/prefs.js`）

```js
A.Prefs.get(key) / A.Prefs.set(key, value)   // set 也接受对象（批量）
A.Prefs.all() / A.Prefs.reset() / A.Prefs.defaults

await A.Session.save(doc)    // → { ok, bytes, backend:'idb'|'localStorage', reason? }
await A.Session.info()       // → { bytes, at, backend } | null
await A.Session.load()       // → Doc | null
await A.Session.clear()
```

---

## `A.version` / `A.Update` — 版本与更新（`js/version.js`、`js/update.js`）

```js
A.VERSION              // 构建期写死的版本号（'2.38.0'）
A.version()            // 桌面版优先返回 exe 真实版本（preload 注入），网页版回落 A.VERSION

A.Update.repo          // 'qiqidev1/aurora-image-studio'
A.Update.page          // 仓库地址
A.Update.current()     // 当前版本（同 A.version()）
A.Update.isNewer(a, b) // a 是否比 b 新（逐段数值比较，缺段补 0）
await A.Update.check({ force })   // → { ok, current, latest, hasUpdate, body, url, cached?, error? }
A.Update.report(r)                // 把结果渲染成对话框（打开下载页 / 关闭）
await A.Update.checkAndReport({ force })
A.Update.silent()                 // 启动时静默检查：只在新版本时 toast
A.Update.clearCache()             // 清掉 aurora.update.v1 缓存
```

检查逻辑：`GET https://api.github.com/repos/<repo>/releases/latest` → `tag_name` 去掉前缀 `v` 与本地版本比较；`AbortController` 8 秒超时；结果写 `localStorage['aurora.update.v1']`（TTL 6 小时）；离线、限流、404 都返回 `{ ok:false, error }` 而不抛异常，调用方按需决定是否提示。

---

## `A.UI` — 界面驱动出口（`js/ui.js`）

```js
A.UI.run(cmd)            // 执行任意菜单命令（'file.new' / 'adjust.brightness' …）
A.UI.menus               // 菜单表（MENUS），含每条命令的 cmd 与快捷键
A.UI.dialog(title, node|html, buttons, opts)   // 同 askDialog
A.UI.closeModals()
A.UI.openFeatures(kind)  // 打开功能中心某个卡片
A.UI.welcome()           // 打开新手引导（与 F1 / 帮助 → 新手引导 同源）
```

给自动化测试与插件用：`uicheck.html` 就是靠它逐条点开全部命令的。

---

## 事件总线频道

| 频道 | 何时触发 | 典型订阅方 |
| --- | --- | --- |
| `doc` | 新建 / 关闭 / 切换文档 | 标题栏、文档标签 |
| `layers` | 图层增删改、排序、属性变化 | 图层面板、状态栏 |
| `history` | push / undo / redo | 历史面板 |
| `colors` | 前景/背景色变化 | 颜色面板、选项栏 |
| `plugins` | 注册 / 注销插件 | 插件列表 |
| `prefs` | 首选项变更 | 主题、自动保存定时器 |
