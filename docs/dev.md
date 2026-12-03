# 开发者指南（Aurora 极光图像）

给"接手代码的人"（包括三个月后的你自己）准备的：环境、目录、命令、发布流程、常见坑。
产品功能与用户文档看 [../README.md](../README.md)，这里只讲怎么改、怎么验、怎么发。

## 1. 环境

| 需要 | 版本 | 说明 |
| --- | --- | --- |
| Node.js | 20+ | `node --check`、`tools/*.mjs`、electron-packager 都靠它 |
| npm | 10+ | 依赖见 `package.json` |
| Electron | 45.x | `npm i` 后由 devDependency 提供 |
| PowerShell | 5.1 或 7 | 只有签名脚本用它（`tools/sign.ps1`） |
| Python | 3.x（可选） | 只有生成测试 PSD（`tools/make_test_psd.py`）用 |
| IExpress | Windows 自带 | 打安装包（`installer/aurora.sed`） |

首次安装：

```powershell
cd aurora
npm install
```

## 2. 目录

```
aurora/
  index.html          主界面（严格按顺序加载 js/*）
  test.html           引擎自检（88 项，纯浏览器跑）
  uismoke.html        UI 冒烟（同源 iframe 驱动 index.html）
  uicheck.html        全量点击检查（113 条菜单命令 + 22 工具 + 16 面板 + 4 组对话框 + 引导/调整/压力/快捷键，共 148 项）
  gpu-probe.html      WebGPU/WASM 推理探针
  js/core.js          Doc / Layer / 画布工具 / PNG16 / TIFF / ICC 等底层
  js/adjust.js        15 类调整（含 Camera Raw、曲线、色阶）
  js/paint.js         22 种工具的输入状态机（画笔、钢笔、文字、选区…）
  js/psd.js           PSD 解析（合成图 / 分层 / 调整层 / 智能对象 / 图层样式）
  js/actions.js       动作录制回放、批量、条件过滤、预检
  js/ai.js            u2netp 抠图（WebGPU 优先，失败回落 WASM）
  js/plugin.js        A.Plugin / A.Script 扩展点
  js/extras.js        功能中心、面板、关于页
  js/prefs.js         首选项 localStorage
  js/ui.js            菜单、快捷键、对话框、图层与历史面板
  electron/main.js    主进程（app:// 协议、单实例、窗口状态、日志）
  electron/preload.js 预加载（只暴露平台信息）
  tools/              audit / lint / bump / sync-dist / patch-exe / sign / 测试 PSD 生成
  installer/          aurora.sed + install.cmd + uninstall.cmd + 成品安装包
  docs/               README 用截图
  test-assets/        自检用 PSD / PNG
```

约定：**`index.html` 与 `test.html` 的脚本顺序必须一致**（`core → adjust → paint → psd → actions → ai → plugin → extras`，`index.html` 再加 `ui.js`；`test.html` 到 `extras.js` 为止，因为自检不碰 UI 层，UI 由 `uismoke.html` 覆盖）。

## 3. 日常开发

```powershell
npm run web        # http://127.0.0.1:8765 （静态服务器，改完按 F5）
npm start          # Electron 桌面版（app:// 协议，PSD/AI 全功能）
npm run verify     # audit + lint，提交前跑
npm run scan       # 静态扫描：重复 id / 未知 id / 挂载前取节点 / 代码气味
```

- 改 JS 后刷新页面即可，没有构建步骤（纯 script 标签 + 全局 `A` 命名空间）。
- **不要**在浏览器里用 `file://` 打开：`fetch` 与 `DecompressionStream` 会受限，PSD/AI 自检会误报。
- 桌面版调试：`set AURORA_DEV=1` 再 `npm start` 会打开独立 DevTools。

### 加一个功能的典型改动面

1. 底层能力 → `js/core.js`（提供 `A.*` 或 `U.*` 方法）
2. 算法/滤镜 → `js/adjust.js` 的 `defs`（记得同步 `test.html` 的「调整项 = N」）
3. 交互 → `js/paint.js`（工具状态机）+ `js/ui.js`（选项栏 / 菜单 / 快捷键）
4. 面板或对话框 → `js/extras.js`、`js/ui.js`
5. 自检断言 → `test.html` 末尾追加一项，并更新顶部 `<!-- tests: N -->`
6. 功能说明书 → `README.md` 的「2.x 新增」表

## 4. 自检与冒烟

| 入口 | 覆盖 | 跑法 |
| --- | --- | --- |
| `test.html` | 引擎层 88 项：像素、调整、PSD、AI、浮点、批量、动作、首选项、CSP 下的脚本执行 | 打开页面，等 AI 项跑完（约 5–15 秒），页面底部显示 `N / N 通过` |
| `uicheck.html` | 全量点击：112 条菜单命令 + 22 工具 + 16 功能面板 + 4 组对话框，逐条点开/关闭，报告「点不开 / 抛异常 / 关不掉 / 超时」 | 打开页面，等顶部出现「通过 N · 失败 N」 |
| `uismoke.html` | UI 层：启动、工具栏 22 键、菜单 9 项、首选项对话框、B/E/T 工具栏、历史面板、导出对话框 | 打开页面，等 iframe 里应用初始化完 |
| `gpu-probe.html` | 本机 WebGPU 可用性与 ORT 两个后端 | 打开即跑，看两行 `session OK` |
| `node tools/audit.js` | 版本一致性、语法、导出符号、DOM id、存储键、脚本顺序 | CLI |
| `node tools/lint.js` | 编码、行尾、调试残留、重复函数、README 与 `<!-- tests: N -->` 对齐 | CLI |

自检的黄金规则：**失败时先看差在哪一层的数值**，不要急着改断言。历史上多次是"断言写死了某个环境相关的数值"（如 `scale<0.6`、`pixels<148`）而不是实现错。

## 5. 版本与发布

版本号只有一处可写：`package.json.version`，其余全部由脚本同步。

```powershell
node tools/bump.mjs 2.40.0 --tests 88/88   # 改 6 处：package.json / patch-exe / extras / install.cmd / aurora.sed / README
npm run verify                              # 必须 OK
npm run sync                                # 源码 → dist/Aurora-win32-x64/resources/app
npm run dist                                # electron-packager 出绿色版
npm run patch                               # 写入图标与 2.40.0.0 版本资源
npm run sign -- -Exe "dist\Aurora-win32-x64\Aurora.exe"
```

打安装包（顺序不能变，否则安装目录里的 exe 是 NotSigned）：

```powershell
# 0) 关掉所有 Aurora 进程，否则 zh-CN.pak 被占用
Get-Process Aurora -ErrorAction SilentlyContinue | Stop-Process -Force
# 1) 打包 payload（不压缩，快）
Compress-Archive -Path dist\Aurora-win32-x64\* -DestinationPath installer\payload.zip -CompressionLevel NoCompression
# 2) 生成自解压安装器（约 10–15 分钟，命令会立刻返回，必须等 makecab 退出）
& "$env:WINDIR\System32\iexpress.exe" /N /Q "installer\aurora.sed"
while (Get-Process makecab -ErrorAction SilentlyContinue) { Start-Sleep -Seconds 10 }
# 3) 给安装包写图标与版本信息（否则下载页里显示的是「Win32 Cabinet Self-Extractor」）
node tools\patch-exe.mjs "installer\Aurora-Setup-2.40.0.exe" assets/icon.ico installer
# 4) 签安装包
npm run sign -- -Exe "installer\Aurora-Setup-2.40.0.exe"
# 5) 打开下载页确认（体积 / SHA-256 / 下载按钮）
npm run web
#    → http://127.0.0.1:8765/download
# 4) 装机验收：版本 / 签名 / 注册表
Start-Process "installer\Aurora-Setup-2.40.0.exe" -Wait
$exe = "$env:LOCALAPPDATA\Programs\Aurora\Aurora.exe"
(Get-Item $exe).VersionInfo.FileVersion
(Get-AuthenticodeSignature $exe).Status
(Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Aurora").DisplayVersion
```

签名证书：`tools/sign.ps1` 首次运行生成自签证书 `CN=ArcDream Aurora`（PFX 在 `tools/certs/`，密码 `aurora-dev`，仅本机开发用）。自签证书**不会**消除 SmartScreen 警告，要消除需要商用代码签名证书（EV/OV），把 PFX 换掉、脚本不用改。

### 发布到 GitHub

仓库：<https://github.com/qiqidev1/aurora-image-studio>（MIT，公开）。

```powershell
git add -A; git commit -m "feat: …"
git push            # 网络能直连 github.com:443 时用这个
```

若 `git push` 报 `Recv failure: Connection was reset`（国内网络常见，只有 `api.github.com` 可达），用 Git Data API 推送，凭据从 GCM 读、不落盘：

```powershell
node tools/gh-push.mjs qiqidev1/aurora-image-studio main --message "feat: …"
```

发包（Release）：

```powershell
# 1) 建 release（body 用文件传，避免 PowerShell 把中文编坏）
#    POST https://api.github.com/repos/qiqidev1/aurora-image-studio/releases
#    { "tag_name": "v2.40.0", "target_commitish": "main", "name": "Aurora 2.40.0", "body": "…" }
# 2) 上传资产（145MB 约 50 秒；uploads.github.com 与 api 不同域，需单独确认可达）
curl.exe -X POST -H "Authorization: token <token>" -H "Content-Type: application/octet-stream" `
  --data-binary "@installer/Aurora-Setup-2.40.0.exe" `
  "https://uploads.github.com/repos/qiqidev1/aurora-image-studio/releases/<id>/assets?name=Aurora-Setup-2.40.0.exe"
```

仓库里**不放**大文件：`vendor/ort/*.wasm`（70MB）由 `npm install` 的 `postinstall` 跑 `tools/fetch-ort.mjs` 复制；`dist/`、`installer/*.exe`、`tools/certs/` 都在 `.gitignore` 里。

## 6. 常见坑（都是踩过的）

1. **改文件不要用 PowerShell 的 `Get-Content | Set-Content`**：UTF-8 无 BOM 会被当 GBK 读，中文变乱码、正则被写坏、报 `SyntaxError`。用编辑器或 `write` 工具。
2. **`Copy-Item dir dst\dir` 会套娃**：目标已存在时生成 `js\js`。用 `npm run sync`（`tools/sync-dist.mjs`）代替。
3. **签名必须在 patch 之后**：`patch-exe.mjs` 会重写 exe 文件，先签后 patch 等于没签。
4. **打 payload 前必须关掉 Aurora**：`Compress-Archive` 会因 `zh-CN.pak` 被占用而失败。
5. **IExpress 是异步的**：`iexpress /N /Q` 立刻返回，等 `makecab` 退出才有产物；用 `/Q` 跑安装包会报「创建进程 <<None>> 时出错」，要普通双击。
6. **CSP 与内联脚本**：`index.html`/`test.html` 的 CSP 必须保留 `'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'`（页面是内联脚本 + 脚本插件用 `new Function` + ONNX 用 wasm）。
7. **桌面版必须走 `app://`**：`fetch('models/u2netp.onnx')` 在 `file://` 下不可用；`electron/main.js` 的 `protocol.handle('app')` 同时负责 MIME（`.onnx`/`.wasm`/`.mjs`）。
8. **WebGPU 推理失败要能回落**：`js/ai.js` 的 `runGuarded` 会在 `E_OUTOFMEMORY` 之类的错误后禁用 GPU、重建 WASM session。
9. **测试断言不要写死环境数值**：容量、缩放、像素数都从 `A.Prefs` 推导。
10. **`node --check` 对 `.mjs` 也有效**，`audit.js` 已用它代替手写语法检查。

## 7. 日志与排错

- 桌面版把渲染进程的 warn/error、`preload-error`、`render-process-gone`、`did-fail-load`、未捕获异常写进
  `%APPDATA%\Aurora 极光图像\logs\aurora-YYYY-MM-DD.log`（`electron/main.js` 的 `logLine`）。
- 用户报"打不开/白屏"时，先要这个日志文件；`[load-fail]` 多半是 `app://` 路径或 MIME 问题。
- 浏览器版没有日志文件，看 DevTools Console。

## 8. 目录之外的注意事项

- `dist/`、`installer/*.exe`、`installer/payload.zip` 都是产物，别提交到版本库（体积 1GB+）。
- `vendor/ort/` 里的 ORT 运行时是从 `node_modules/onnxruntime-web/dist/` 复制来的（`ort.wasm.min.js`、`ort.webgpu.min.js`、以及 asyncify/jsep 两套 `.mjs`+`.wasm`），升级 ORT 时四类文件要一起换。
- `models/u2netp.onnx` 是 4.36MB 的 u2netp 权重（本地推理，不联网）。
- `tools/make_test_psd.py` 生成 `test-assets/layers.psd`（分组/混合/调整层/图层样式）与 `smart.psd`（智能对象），改动解析器后重跑它再跑自检。
