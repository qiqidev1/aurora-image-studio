# 构建、打包与发布

> 面向「要把 Aurora 变成 exe / 安装包 / Release」的人。日常开发只需要 `npm run web`。

---

## 0. 环境

| 用途 | 需要 |
| --- | --- |
| 开发（Web） | Node.js ≥ 20，任意现代浏览器 |
| 桌面开发 | 同上 + `npm install`（含 `electron`） |
| 打包 exe | Windows 10/11 x64、`@electron/packager`、`resedit`（装依赖自带） |
| 安装包 | Windows 自带 `iexpress.exe`（`C:\Windows\System32\iexpress.exe`） |
| 签名 | 自签证书（`tools/sign.ps1` 会自动建）或商用证书 |

依赖很少，全部是构建期：

```json
"dependencies":    { "onnxruntime-web": "^1.31.1" }
"devDependencies": { "@electron/packager", "electron", "resedit" }
```

`npm install` 的 `postinstall` 会把 `onnxruntime-web/dist` 里的 3 个 wasm + 3 个 mjs + 3 个 min.js 复制到 `vendor/ort/`（仓库里不存 70MB 的 wasm）。

---

## 1. 常用命令

```powershell
npm run web        # 静态服务器 → http://127.0.0.1:8765（零构建，改完刷新）
npm start          # Electron 桌面版（读仓库里的源码，不打包）
npm run audit      # 静态审计：版本一致性 / 语法 / 导出对照 / 断言数
npm run lint       # 代码规范：U+FFFD、BOM、CRLF、行尾空白、TODO、长行…
npm run verify     # audit + lint（提交前必跑）
npm run deps       # 手工补 vendor/ort（等价于 postinstall）
npm run sync       # 把源码同步进 dist/Aurora-win32-x64/resources/app
npm run dist       # electron-packager 打包 → dist/Aurora-win32-x64/
npm run patch      # 给 exe 写入图标与版本信息（resedit）
npm run sign       # 用自签证书签名（tools/sign.ps1）
npm run bump -- 2.38.0 --tests 88/88   # 一处改号，同步 6 个文件
```

---

## 2. 改版本号

**不要手改**，用脚本：

```powershell
node tools/bump.mjs 2.38.0 --tests 88/88
```

它同时改：

| 文件 | 改什么 |
| --- | --- |
| `package.json` | `version`、`dist` 脚本里的 `--app-version` |
| `tools/patch-exe.mjs` | 注释里的版本（实际版本从 package.json 读） |
| `js/extras.js` | 关于页的 `v2.38.0` |
| `installer/install.cmd` | 标题与 `DisplayVersion` |
| `installer/aurora.sed` | 目标安装包文件名 |
| `README.md` | 版本行、安装包名、自检数 |

`tools/audit.js` 会核对这 6 处是否一致，不一致直接失败。

---

## 3. 打桌面版

```powershell
npm run dist
```

产物：`dist\Aurora-win32-x64\`（约 433MB，含 Electron 运行时 + 模型 + wasm）。

**如果 `electron-packager` 没产物**（网络/权限问题），手动兜底：

```powershell
# 1) 造一个最小骨架
Copy-Item -Recurse node_modules\electron\dist dist\Aurora-win32-x64
Rename-Item dist\Aurora-win32-x64\electron.exe Aurora.exe
# 2) 把 app 放进去
New-Item -ItemType Directory dist\Aurora-win32-x64\resources\app -Force
Copy-Item package.json,index.html,test.html,uismoke.html,serve.mjs dist\Aurora-win32-x64\resources\app
Copy-Item -Recurse js,css,electron,assets,models,vendor,docs,test-assets dist\Aurora-win32-x64\resources\app
# 3) 写图标与版本
node tools\patch-exe.mjs dist\Aurora-win32-x64\Aurora.exe assets\icon.ico
```

**同步源码到已有 dist**（改完代码只更新 app 目录，不必重新打包）：

```powershell
npm run sync
node tools\patch-exe.mjs dist\Aurora-win32-x64\Aurora.exe assets\icon.ico
```

> 注意：`sync` 会清理历史遗留的 `resources\app\js\js` 套娃目录（早期用 `Copy-Item .\js\* "$dst\js"` 反复同步留下的）。

---

## 4. 写图标与版本信息

```powershell
node tools\patch-exe.mjs <exe路径> [icon.ico] [app|installer]
```

- 第三参 `installer`：把 `FileDescription` 设为「Aurora 极光图像 安装程序」、`OriginalFilename` 设为 `Aurora-Setup.exe`、`InternalName` 设为 `Aurora-Setup`——这样资源管理器里看起来像个正经安装器，而不是「electron.exe」。
- 版本号从 `package.json` 读，写成 `x.y.z.0`。
- 图标：优先替换 `IconGroupEntry` 的资源 id 1；不存在时新建。

---

## 5. 签名

```powershell
npm run sign -- dist\Aurora-win32-x64\Aurora.exe
# 或
powershell -NoProfile -ExecutionPolicy Bypass -File tools\sign.ps1 -Exe dist\Aurora-win32-x64\Aurora.exe
```

首次运行会自建一张自签证书（存在 `tools/certs/`，**已在 .gitignore 里**），之后复用同一张。输出 `status=Valid signer=CN=ArcDream Aurora` 即成功。

要点：

- **先 patch 再签名**：签名之后改 exe 任何字节都会让签名失效。
- 自签证书不消除 SmartScreen「未知发布者」，这是预期；要消掉得买商用代码签名证书（或 SignPath / Azure Trusted Signing 的免费额度）。
- dist 里的 exe 与安装包**要分别签**——漏签 dist 会导致安装目录里的 exe 变成 `NotSigned`。

---

## 6. 打安装包（IExpress）

安装包是 Windows 自带的 IExpress 自解压包：里面装的是「绿色版 + 安装脚本」。

前置：`installer/payload.zip`（**不压缩存储**，压缩会让 IExpress 二次压缩极慢）。

```powershell
# 1) 杀干净 Aurora，否则 zh-CN.pak 被占用
Get-Process Aurora -ErrorAction SilentlyContinue | Stop-Process -Force

# 2) 造 payload（约 433MB，必须 NoCompression）
Compress-Archive -Path dist\Aurora-win32-x64 -DestinationPath installer\payload.zip -CompressionLevel NoCompression -Force

# 3) 构建（10–15 分钟，makecab 在跑）
Start-Process "$env:WINDIR\System32\iexpress.exe" -ArgumentList '/N','/Q',"$PWD\installer\aurora.sed" -Wait

# 4) 产物 → installer\Aurora-Setup-2.38.0.exe
Get-ChildItem installer\Aurora-Setup-*.exe

# 5) patch 图标 + 签名
node tools\patch-exe.mjs installer\Aurora-Setup-2.38.0.exe assets\icon.ico installer
npm run sign -- installer\Aurora-Setup-2.38.0.exe
```

**顺序不能乱**：patch → 签 dist exe → 杀进程 → payload → iexpress → patch 安装包 → 签安装包。漏任何一步都会得到「版本号不对」或「签名无效」的安装包。

安装行为（`installer/install.cmd`）：

- 解到 `%LOCALAPPDATA%\Programs\Aurora`（**无需管理员**）
- 建桌面与开始菜单快捷方式（名字是 `Aurora.lnk`）
- 写 HKCU 卸载项（`Aurora Image Studio`，`DisplayVersion` 与 package.json 一致）
- `uninstall.cmd` 反操作

> `/Q` 静默参数在某些机器上会报「创建进程 <<None>> 时出错」，改用普通双击（不带 `/Q`）即可。

---

## 7. 发版到 GitHub

```powershell
# 1) 校验
npm run verify

# 2) 提交（本机 github.com:443 若被干扰，gh-push 走 API 推送）
git add -A
node tools\gh-push.mjs qiqidev1/aurora-image-studio main --message "release: 2.39.0 — 一句话说明"

# 3) 生成发布说明（从 CHANGELOG 抽当前版本段 + 安装四步 + sha256）
npm run notes

# 4) 建 Release 并上传安装包（一条命令搞定：建/查 release、删旧同名资产、上传、补 sha256）
node tools\publish-release.mjs
node tools\publish-release.mjs --ver 2.39.0 --asset installer\Aurora-Setup-2.39.0.exe   # 显式指定
node tools\publish-release.mjs --dry                                                    # 只打印不发送
```

`tools/gh-push.mjs` 做的事：从系统凭据管理器取 token（不落盘）→ 用 Git Data API 逐文件建 blob/tree/commit → 更新 `refs/heads/main`。适合 `github.com:443` 连不上、但 `api.github.com` 可用的环境。

`tools/publish-release.mjs` 做的事：同样取 token → `GET /releases/tags/<tag>`（有就复用，没有就 `POST /releases`）→ 删掉同名旧资产（避免 422 duplicate）→ `POST uploads.github.com/.../assets` 流式上传 → 正文里没写 sha256 就补上。**不需要 curl、不需要 gh。**

Release 说明模板由 `tools/release-notes.mjs` 生成（`RELEASE_NOTES.md`，已在 `.gitignore` 里）；上传完成后回到 `releases/latest` 确认资产大小与 SHA-256。

---

## 8. 发布前检查清单

- [ ] `npm run verify` 全绿
- [ ] `npm run scan`（改过 DOM 结构就顺手跑，防「挂载前取节点」这类静默 bug）
- [ ] `test.html` 88/88（改动过引擎则必须亲眼看一遍）
- [ ] `uicheck.html` 148/148（改动过菜单/面板/对话框则必须跑，含 4 条端到端链路）
- [ ] `uismoke.html` 10/10（改动过 UI 则必须）
- [ ] `package.json` / 关于页 / 安装脚本 / README 版本一致（audit 已核对）
- [ ] `CHANGELOG.md` 写了这一版
- [ ] `README.md` 的功能明细补了这一段
- [ ] 安装包 patch 过图标、签过名
- [ ] 安装到干净目录，确认 `FileVersion` / `AuthenticodeSignature` / 注册表三件套
- [ ] Release 里有资产、有 SHA-256、说明完整
- [ ] 桌面快捷方式只有一个（历史上出现过两个重名快捷方式）

---

## 9. 常见故障

| 现象 | 原因 / 处理 |
| --- | --- |
| `Compress-Archive` 报文件被占用 | Aurora 还在跑，先 `Stop-Process` |
| IExpress 卡在 0% 很久 | 正常，makecab 在压 433MB；`Get-Process makecab` 有输出就还在跑 |
| 安装后 exe 是 `NotSigned` | dist 里的 exe 没签，或签完又 patch 了 |
| 安装后版本号是旧的 | patch 在签名之后执行，或 `--app-version` 没同步（用 bump.mjs） |
| 桌面出现两个 Aurora 快捷方式 | 旧版安装脚本用中文名建的孤儿，删掉旧的即可 |
| 日志出现乱码目录 `Aurora 鏋佸厜…` | `app.setPath('userData', …)` 没生效（见 electron/main.js 顶部） |
| `iexpress /Q` 报「创建进程 <<None>> 时出错」 | 去掉 `/Q`，普通双击运行安装包 |
| `npm run audit` 报 `version mismatch: exe` | patch-exe 改成从 package.json 读版本后，audit 已兼容；仍旧报错说明 patch-exe 被手改坏 |

更多踩坑记录见 [dev.md](dev.md)。
