// 生成 GitHub Release 正文：从 CHANGELOG.md 抽当前版本段 + 固定模板（安装、校验、更新说明）。
// 用法：node tools/release-notes.mjs            → 打到 stdout
//       node tools/release-notes.mjs --write    → 写 RELEASE_NOTES.md
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const ver = pkg.version;

function section(md, version) {
  const lines = md.split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith('## ' + version));
  if (start < 0) return '';
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^## /.test(lines[i])) { end = i; break; }
  }
  return lines.slice(start + 1, end).join('\n').trim();
}

const exe = path.join('installer', 'Aurora-Setup-' + ver + '.exe');
let sha = '(安装包未在本地构建，本版仅含源码压缩包)';
let size = '';
if (fs.existsSync(exe)) {
  const buf = fs.readFileSync(exe);
  sha = crypto.createHash('sha256').update(buf).digest('hex');
  size = (buf.length / 1048576).toFixed(1) + ' MB';
}

const notes = section(fs.readFileSync('CHANGELOG.md', 'utf8'), ver);

const body = [
  '**Aurora 极光图像 ' + ver + '** —— 完全免费、离线可用的图像编辑器（Windows 10/11 x64）。',
  '',
  '## 安装',
  '',
  '1. 下载下面的 `Aurora-Setup-' + ver + '.exe`' + (size ? '（' + size + '）' : ''),
  '2. 双击运行。首次会弹 SmartScreen「Windows 已保护你的电脑」→「更多信息 → 仍要运行」（个人项目自签证书，属预期行为）',
  '3. 安装到 `%LOCALAPPDATA%\\Programs\\Aurora`，自动建桌面/开始菜单快捷方式，不需要管理员权限',
  '4. 卸载：设置 → 应用 → Aurora 极光图像',
  '',
  '不想装就用 Web 版：`npm install && npm run web` → http://127.0.0.1:8765',
  '',
  '## 这一版做了什么',
  '',
  notes || '（见 CHANGELOG.md）',
  '',
  '## 校验',
  '',
  '```',
  'sha256  ' + sha,
  '```',
  '',
  '## 检查更新',
  '',
  '「帮助 → 检查更新…」读本仓库 Releases 的最新版本号与本地比较：8 秒超时、结果缓存 6 小时、离线静默失败；发现新版本时按钮直接给安装包直链。',
  '',
  '源码：本仓库根目录即项目根（零构建）；`npm run verify` 跑静态审计与规范检查。'
].join('\n');

if (process.argv.includes('--write')) {
  fs.writeFileSync('RELEASE_NOTES.md', body, 'utf8');
  console.log('wrote RELEASE_NOTES.md (' + body.length + ' chars, sha ' + sha.slice(0, 12) + '…)');
} else {
  process.stdout.write(body + '\n');
}
