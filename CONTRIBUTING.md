# 参与开发

Aurora 是**单人维护的个人项目**，但欢迎任何形式的参与：报 bug、提需求、改文档、交代码、做翻译、给截图。这份文档说明「怎样参与最省时间」。

---

## 先看这里

| 我想… | 去哪儿 |
| --- | --- |
| 报一个能复现的 bug | [新建 Bug 报告](https://github.com/qiqidev1/aurora-image-studio/issues/new?template=bug_report.yml) |
| 提一个新功能 / 改进 | [新建功能建议](https://github.com/qiqidev1/aurora-image-studio/issues/new?template=feature_request.yml) |
| 问「怎么用」「为什么不支持 X」 | [Discussions](https://github.com/qiqidev1/aurora-image-studio/discussions) 或 FAQ |
| 交代码 | 先开 Issue 对齐设计，再提 PR（见下方流程） |
| 报告安全问题 | 不要开公开 Issue，见 [SECURITY.md](../SECURITY.md) |

**请不要**在 Issue 里贴整张 PSD、身份证照片、客户素材。需要复现材料时，用「最小可复现」的合成图（例如 200×200 纯色 + 一个图层）。

---

## 开发环境

```powershell
git clone https://github.com/qiqidev1/aurora-image-studio.git
cd aurora-image-studio
npm install          # postinstall 会自动把 ORT 运行时复制到 vendor/ort
npm run web          # http://127.0.0.1:8765  ——  零构建，改完刷新即可
npm start            # Electron 桌面版
npm run verify       # 静态审计 + 代码规范，提交前必须全绿
```

环境要求：Node.js ≥ 20、Windows 10/11 x64（Web 版在 Chrome / Edge 上工作，Firefox 部分特性缺失）。**不需要** Webpack/Vite，`js/` 里的文件就是浏览器直接执行的原文件。

细节见 [docs/build.md](docs/build.md)（构建、打包、签名、发版）与 [docs/dev.md](docs/dev.md)（10 条踩坑记录）。

---

## 代码约定

这个项目刻意保持「零第三方运行时依赖、零构建步骤」，所以：

1. **不要引入构建工具**。要加代码就加一个 `<script src="js/xxx.js">`，并在 `index.html` 与 `test.html` 里按依赖顺序登记。
2. **不要引入前端框架**。DOM 由 `js/ui.js` 手工管理，样式在 `css/`。
3. **像素处理保持纯 JS**，不新增 wasm 之外的二进制依赖。
4. **所有用户可见文案用简体中文**，标点用全角，代码标识符与注释可以英文。
5. **新增能力必须配一条自检断言**（`test.html`），并同步 `<!-- tests: N -->` 计数与 README 里的数字。
6. **改动 UI 层要跑 `uicheck.html`**：它会把 112 条菜单命令、22 个工具、16 个功能面板、4 组对话框交互逐条点开，任何「点不开 / 抛异常 / 关不掉」都会列出来；`uismoke.html` 只覆盖启动与主结构，两者都要绿。

命名与风格：

- 全局命名空间是 `global.Aurora`（源码里写 `const A = global.Aurora = global.Aurora || {}`），工具函数挂 `A.U`。
- 文件名小写短横线；一个文件一个职责（`core` 数据结构、`paint` 交互、`adjust` 像素算法……）。
- 不写 `console.log`（`tools/` 下的 CLI 除外）；调试用 `A.bus.emit` 或临时断点。
- 不改用户数据：任何覆盖式操作都要先 `confirmDialog`。

---

## 加一个功能的完整动作面

以「加一个滤镜」为例，通常要动 6 处：

| 位置 | 改什么 |
| --- | --- |
| `js/adjust.js` | 在 `filterDefs`（或 `defs`）里加定义：`name / params / apply(data,w,h,p)` |
| `js/ui.js` | 菜单里登记入口（`filter.xxx`），`run()` 里加分发分支 |
| `test.html` | 加一条断言，验证输入输出像素值 |
| `README.md` | 「版本功能明细」加一行；`<!-- tests: N -->` 计数 +1 |
| `CHANGELOG.md` | `[Unreleased]` 下加一行 |
| `docs/api.md` | 若暴露了新 API，补签名 |

然后：

```powershell
node tools/bump.mjs 2.38.0 --tests 88/88   # 同步 6 处版本号与自检数
npm run verify                              # 必须 OK
```

---

## 提 PR 的流程

1. **先开 Issue**（哪怕只有三句话）：说明要解决什么、打算怎么改。避免白做。
2. Fork → 新建分支 `feat/xxx` 或 `fix/xxx`。
3. 改完跑：`npm run verify`、打开 `test.html` 确认全通过、改 UI 的话再开 `uismoke.html` 与 `uicheck.html`（后者逐项点开所有命令）。
4. 提交信息用中文或英文都行，但要能看出做了什么：

   ```
   feat: 批量面板支持按修改时间排序
   fix: 32 位文档撤销后浮点缓冲未失效
   docs: 补充 CMYK TIFF 的已知边界
   ```

5. PR 描述里写：**改了什么 / 为什么 / 怎么验证的**（贴断言输出或截图），并勾选自查清单。
6. CI 会跑 `audit` + `lint` + 断言数校验，绿了才会合并。

---

## 提交内容的边界

- 不接受把 Adobe 的代码、字体、插件、序列号放进仓库。
- 不接受需要联网的模型 / API（隐私与离线是硬约束）。
- 不接受引入 GPL 代码（本项目是 MIT）。
- 素材：截图请用自己生成的内容；测试 PSD 请用 `tools/make_test_psd.py` 生成。

---

## 报告问题的正确姿势

一条好的 bug 报告长这样：

```
版本：2.37.0（安装版 / Web 版 / 源码运行）
系统：Windows 11 23H2，Edge 131，独显/核显
步骤：新建 800×600 → 加文字图层 → 选「文字沿路径」→ 拖一个节点
期望：节点跟随鼠标
实际：节点跳到画布左上角，控制台报 TypeError: ...
附件：屏幕录制 5 秒 / 截图
```

版本号在「帮助 → 关于」里；桌面版日志在 `%APPDATA%\AuroraImageStudio\logs\`（贴最后 40 行就够）。

---

## 许可

提交即表示你同意以 [MIT License](../LICENSE) 授权你的贡献。
