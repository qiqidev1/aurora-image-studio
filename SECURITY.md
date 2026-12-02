# 安全策略

## 支持范围

只有**最新发布版**接受安全修复。旧版本请先升级。

| 版本 | 安全修复 |
| --- | --- |
| 2.37.x | ✅ 接受 |
| < 2.37 | ❌ 不再维护 |

## 报告漏洞

**不要开公开 Issue。** 用下面任一方式：

1. GitHub 私密漏洞报告：<https://github.com/qiqidev1/aurora-image-studio/security/advisories/new>
2. 邮件：`qiqidev1@users.noreply.github.com`

请提供：影响版本、复现步骤、影响面（能否读本地文件 / 能否执行代码 / 能否绕过同源）、以及你希望的署名方式。**不要**附带真实用户素材。

首次响应目标：**7 天内**确认或说明情况；修复版本发布后在 Release 里致谢（除非你要求匿名）。

## 已知边界（不算漏洞）

这些是设计上的取舍，报告时请跳过：

- **自签代码签名证书**：安装包与 exe 用自签证书签名，Windows 会显示「未知发布者」并弹 SmartScreen。这是预期行为，不是签名绕过。
- **`sandbox: false`**：Electron 渲染进程未开 Chromium sandbox，但 `contextIsolation: true` + `nodeIntegration: false` + `app://` 协议白名单 + 无远程内容加载。攻击前提是「已经能往本地写文件」，此时攻击者本机权限已足够。
- **本地文件读取**：桌面版通过系统对话框读用户选择的文件；Web 版只能读 `<input type=file>` 提供的 File 对象，不主动访问路径。
- **AI 模型本地推理**：`models/u2netp.onnx` 与 `vendor/ort` 的 wasm 随包分发，运行时不联网；模型来源为 U²-Net 论文作者的公开权重。
- **PSD 解析器的解析失败**：畸形 PSD 可能导致导入失败或界面卡顿，属于健壮性问题；若**能读越界内存 / 执行代码**则算漏洞，请报告。

## 依赖安全

运行期只有 `onnxruntime-web` 一个依赖（不参与网络传输）；`electron` / `@electron/packager` / `resedit` 只在构建期使用。Dependabot 每周检查，安全更新会尽快合并。

## 加固清单（发布前）

- [x] `contextIsolation: true`、`nodeIntegration: false`
- [x] `app://` 协议带路径穿越防护与 MIME 白名单
- [x] `index.html` / `test.html` / 下载页带 CSP meta（`object-src 'none'`、`base-uri 'self'`）
- [x] 不加载任何远程脚本、字体、统计
- [x] 崩溃日志只落本地 `%APPDATA%\AuroraImageStudio\logs\`
- [ ] Chromium sandbox 评估（`sandbox: true` 与 preload 的兼容性待验证）
- [ ] 商用代码签名证书（消除 SmartScreen 未知发布者）
