# 架构说明

> 目标读者：想改代码的人。读完这份文档，应该能回答「一个像素从鼠标移动到屏幕经历了什么」「加功能该动哪个文件」。

---

## 一句话架构

**一个单页应用（无构建、无后端、无框架）+ 一层极薄的 Electron 壳**。所有像素处理在渲染进程里用 Canvas 2D 完成，桌面端只负责窗口、菜单、原生对话框与协议分发。

```
index.html  ──  DOM 契约（工具条 / 选项栏 / 画布 / 右侧面板 / 状态栏）
   │
   ├─ js/core.js      数据结构：U 工具函数 · Blend 混合 · Path 路径 · Layer · History · Doc
   ├─ js/version.js   版本号单一来源：A.VERSION + A.version()（桌面版读 exe 真实版本）
   ├─ js/color.js     颜色：sRGB/HSL/CMYK 转换、ICC 解析、软打样、色板
   ├─ js/float.js     浮点合成：F32 缓冲、16 种混合、脏矩形写回、笔画光栅化
   ├─ js/prefs.js     首选项（localStorage）与会话（IndexedDB 优先）
   ├─ js/adjust.js    像素算法：15 类调整 + 15 个滤镜（纯函数 + applyCanvas）
   ├─ js/paint.js     交互：22 种工具的状态机、画笔引擎、选区、变换、裁剪
   ├─ js/psd.js       PSD 解析：合成图与保留图层（8BPS / RLE / ZIP / 16 位）
   ├─ js/actions.js   自动化：动作录制回放、条件匹配、批量处理、分卷 ZIP
   ├─ js/ai.js        本地 AI：onnxruntime-web + u2netp，WebGPU→WASM 降级
   ├─ js/plugin.js    扩展：插件注册表 + 脚本引擎（new Function）
   ├─ js/extras.js    功能中心：证件照 / 切图 / 水印 / 压缩 / 社交尺寸…
   ├─ js/update.js    更新检查：读 GitHub Releases 最新 tag、6 小时缓存、离线静默
   └─ js/ui.js        应用层：菜单、面板、对话框、快捷键、渲染循环、命令分发
```

加载顺序写在 `index.html` 底部（16 个 `<script>`），`test.html` 复用前 14 个（不含 `ui.js`）——**这是刻意的**：引擎必须能在没有 UI 的情况下被断言；UI 层由 `uismoke.html`（主结构）与 `uicheck.html`（逐项点击 136 项）覆盖。

---

## 关键概念

### 1. 文档、图层、画布

```js
Doc {
  width, height,          // 文档尺寸（像素）
  layers: Layer[],        // 从下到上，layers[0] 是最底层
  active,                 // 当前图层索引
  selection,              // 选区（null 或 {mask: canvas}）
  precision: '8'|'16'|'32',
  dpi, zoom, ...
}
Layer {
  canvas,                 // 像素载体（HTMLCanvasElement，尺寸 = 图层自身 w×h）
  x, y, width, height,    // 图层在文档坐标系里的位置与尺寸
  opacity, blend, visible, locked,
  type: 'pixel'|'text'|'adjust'|'shape'|'group',
  text, adjust, effects, mask, path, ...
}
```

**坐标系**：所有交互坐标先由 `viewToDoc()` 换算到文档坐标，再减图层 `x/y` 得到图层局部坐标。缩放只影响显示，不改变数据。

**为什么图层有独立尺寸**：文字、形状、调整层只需要覆盖自己的包围盒，避免每层都占满整幅画布（40MP 文档下这是唯一的活路）。

### 2. 渲染循环

```
requestAnimationFrame → draw()
  ├─ 取 doc.previewCanvas()        // 低分辨率合成（受 prefs.previewMaxMP 限制，最小 1MP）
  │    └─ 逐层：visible? → previewBitmap(s)（带样式则按 s 缩放后渲染样式）
  │         → 调整层用当前合成副本跑 A.Adjust.applyCanvas
  │         → 用 Blend.gco(blend) + globalAlpha 画上去
  ├─ 叠 UI 覆盖层：选区蚂蚁线、变换框、文字框、路径节点、参考线
  └─ 状态栏数字（尺寸/缩放/精度/图层数）
```

`previewCanvas()` 里有缓存（`_pvCache`），`doc.invalidate(rect)` 才会失效。**大文档靠降采样预览活着**：144MP 文档按 `sqrt(40/144)=0.53` 缩放，导出仍走全分辨率。

### 3. 编辑与撤销

- 每次破坏性操作前 `history.push(label)`，快照是**图层的 canvas 拷贝**（不是像素数组），`prefs.undoLimit` 控制深度（默认 33）。
- `Layer.markDirty()` 清缓存（`_cache` / `_pvFx`）并置 `_rev + 1`。
- 32 位文档额外维护 F32 缓冲（`Float.ensureF32`），撤销时整层回填。

### 4. 浮点合成（`js/float.js`）

- `MODES` 列 16 种混合：可分离的走 `sep(d,s,mode)` 逐通道算，非可分离（hue/saturation/color/luminosity）走 W3C 的 `setLum/setSat/clipColor`。
- 合成用**预乘公式**：`Co = (1−αb)·αs·Cs + αb·αs·B(Cb,Cs) + (1−αs)·αb·Cb`，`αo = αs + αb(1−αs)`。未知混合名返回 `null`，调用方回退到 `source-over`。
- 画笔在 32 位文档下走 `Float.stroke()`：逐笔尖算覆盖率、在 F32 上做 over/反混合，再用 `queueFlush()` 按帧合并脏矩形（`requestAnimationFrame` 一次写回），笔画结束 `flushPending()` 强制落盘。

### 5. 图层样式

`Layer.effects` 是一张表，`e.order` 决定顺序；分两阶段：`stage:'back'`（投影 / 外发光 / 描边）画在内容之下，`stage:'front'`（内阴影 / 斜面 / 颜色叠加 / 图案叠加 / 渐变叠加）画在内容之上。每阶段都在**离屏 canvas** 上合成后一次性 `drawImage`，避免多次 `globalCompositeOperation` 切换。

预览降采样时用 `Layer.previewBitmap(s)`：把画布缩到 `pw×ph`，按 `s` 缩放 `blur/dist/size/width`（最小 1）后渲染样式，避免大半径模糊把帧率拖死。

### 6. 调整层与预览的一致性

`Doc.previewCanvas()` 遇到 `type:'adjust'` 时，用**当前低分辨率合成**的副本跑 `A.Adjust.applyCanvas`，再按不透明度叠回。这样「预览里看到的」与「导出时算的」是同一条代码路径，不会出现「预览对、导出错」。

### 7. 自动化（`js/actions.js`）

```
record() → steps[]（每步 {t, ...}）
run(doc, steps) → state{ depth, skips[] }
  ├─ step.when → explainFilter(doc, when)（不短路收集失败项）→ 不满足则记 skips 并跳过
  ├─ step.t==='action' → 递归运行动作（depth ≥ 5 直接失败，防自环）
  └─ 每步返回是否命中
batch(files, opts)
  ├─ preflight()：只读文件头 4KB 拿尺寸（PNG/JPEG/GIF/WebP），算 MP 与是否超限
  ├─ pickRows()：全选 / 全不选 / 只选未超限
  ├─ processOne() × 小并发池（默认 2，上限 4），结果按原索引落位
  └─ 合并阶段分卷 ZIP（默认 150MB/卷），onProgress 逐张回报
```

### 8. 存储

| 用途 | 载体 | 上限 |
| --- | --- | --- |
| 首选项 `A.Prefs` | `localStorage['aurora.prefs.v1']` | 很小，纯 JSON |
| 跳过记录 | `localStorage['aurora.skips.v1']` | 保留最近若干条 |
| 自动保存会话 `A.Session` | **IndexedDB**（库 `aurora`，表 `sessions`） | 24MB，超限跳过 |
| 自动保存回落 | `localStorage['aurora.session.v1']` | 3.2MB（超出拒绝并提示） |

IndexedDB 优先是因为 `localStorage` 5MB 配额装不下 40MP 文档工程；桌面端 `app://` 协议注册为 `standard: true, secure: true`，IDB 可用。

### 9. 桌面端（`electron/main.js`）

- `app.setPath('userData', …\AuroraImageStudio)`：`productName` 是中文时 Electron 派生的目录名会乱码，必须显式指定。
- `registerSchemesAsPrivileged([{scheme:'app', privileges:{standard, secure, supportFetchAPI, stream, corsEnabled}}])` + `protocol.handle('app', …)`：带路径穿越防护与 MIME 表。
- `contextIsolation: true`、`nodeIntegration: false`、`sandbox: false`（见 SECURITY.md 的取舍说明）。
- 日志：`console-message`(level≥2)、`render-process-gone`、`child-process-gone`、`did-fail-load`、`uncaughtException` 全落 `%APPDATA%\AuroraImageStudio\logs\aurora-YYYY-MM-DD.log`。
- 原生导出走 preload 暴露的 `window.auroraDesktop`（保存对话框 + 写文件），Web 版回落 `<a download>`。

---

## 不变量（改代码时别破坏）

1. `global.Aurora` 是唯一命名空间；每个模块用 `const A = global.Aurora = global.Aurora || {}` 取用。
2. `index.html` 与 `test.html` 的 `<script>` 顺序必须保持依赖顺序（core → color → float → prefs → adjust → paint → psd → actions → ai → plugin → extras → ui）。
3. 任何写到画布上的操作都要经过 `history.push()` 与 `Layer.markDirty()`，否则撤销或缓存会错。
4. 预览路径不能改变文档数据：`previewCanvas()` 只读。
5. 用户数据只在三种地方落盘：`Prefs`、`Session`、用户主动导出。
6. 新功能必须有断言；`test.html` 的 `<!-- tests: N -->` 与 README 数字与 `tools/audit.js` 的核对三者一致。

---

## 性能笔记

| 场景 | 手法 |
| --- | --- |
| 大文档 | 预览降采样（`previewMaxMP`，最小 1MP）+ 图层样式按比例渲染 |
| 连续笔画 | F32 脏矩形按帧合并，笔画结束才 push 历史 |
| 批量处理 | 并发 2（上限 4）+ 单张处理完立刻释放（`layers.length=0`、`comp=null`、`_pvCache=null`）+ `setTimeout(0)` 让 GC 喘口气 |
| 批量输出 | 边处理边分卷，避免一次性把几百 MB 打进一个 ZIP |
| 预览缓存 | `_pvCache`（合成）/ `_cache`（图层位图）/ `_pvFx`（样式位图），`markDirty()` 统一失效 |
