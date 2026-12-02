/* Aurora 本地静态服务器：node serve.mjs [端口]
 * 除了静态文件，还提供：
 *   /download            安装包下载页（版本、体积、SHA-256、安装说明）
 *   /download/aurora.exe 直接下载最新安装包（Content-Disposition: attachment）
 */
import { createServer } from 'node:http';
import { readFile, stat, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { extname, join, resolve, normalize, sep, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)));
const port = Number(process.argv[2] || process.env.PORT || 8765);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
  '.aurora': 'application/json; charset=utf-8'
};

const EXE_DIR = join(root, 'installer');
let pkgCache = null;

async function readPkg() {
  if (pkgCache) return pkgCache;
  try { pkgCache = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')); }
  catch (e) { pkgCache = { version: '0.0.0', productName: 'Aurora' }; }
  return pkgCache;
}

/** 最新安装包：installer/Aurora-Setup-<version>.exe，按文件 mtime 取最新 */
async function latestInstaller() {
  let names = [];
  try { names = await readdir(EXE_DIR); } catch (e) { return null; }
  const exes = names.filter((n) => /^Aurora-Setup-.*\.exe$/i.test(n));
  if (!exes.length) return null;
  const rows = [];
  for (const name of exes) {
    const info = await stat(join(EXE_DIR, name));
    rows.push({ name, size: info.size, mtime: info.mtimeMs });
  }
  rows.sort((a, b) => b.mtime - a.mtime);
  return rows[0];
}

const hashCache = new Map();
function sha256File(file, size) {
  const key = file + ':' + size;
  if (hashCache.has(key)) return hashCache.get(key);
  const p = new Promise((resolveHash, rejectHash) => {
    const h = createHash('sha256');
    createReadStream(file)
      .on('data', (c) => h.update(c))
      .on('end', () => resolveHash(h.digest('hex')))
      .on('error', rejectHash);
  });
  hashCache.set(key, p);
  return p;
}

function human(bytes) {
  if (bytes >= 1024 * 1024 * 1024) return (bytes / 1024 / 1024 / 1024).toFixed(2) + ' GB';
  if (bytes >= 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' MB';
  return Math.round(bytes / 1024) + ' KB';
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function downloadPage(req, res) {
  const pkg = await readPkg();
  const exe = await latestInstaller();
  const rows = [];
  if (exe) {
    const sum = await sha256File(join(EXE_DIR, exe.name), exe.size);
    rows.push(`<tr><td>Windows 安装包</td><td>${esc(exe.name)}</td><td>${human(exe.size)}</td><td><code>${sum}</code></td></tr>`);
  }
  const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; script-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; form-action 'none'">
<title>Aurora 极光图像 · 下载</title>
<style>
  :root{color-scheme:dark}
  *{box-sizing:border-box}
  body{margin:0;font:15px/1.6 "Segoe UI","Microsoft YaHei",system-ui,sans-serif;background:#0d0f14;color:#dfe6f3}
  .wrap{max-width:820px;margin:0 auto;padding:48px 24px 72px}
  .brand{display:flex;align-items:center;gap:12px;font-size:26px;font-weight:700;letter-spacing:.14em}
  .brand em{font-style:normal;font-size:13px;letter-spacing:.3em;color:#7f8aa3;font-weight:500}
  h1{font-size:20px;margin:28px 0 8px}
  p{color:#a9b4c9;margin:8px 0}
  .cta{display:inline-flex;align-items:center;gap:10px;margin:20px 0 6px;padding:14px 26px;border-radius:12px;
       background:linear-gradient(135deg,#5b6cff,#8a5cff);color:#fff;text-decoration:none;font-weight:600;font-size:16px}
  .cta:hover{filter:brightness(1.08)}
  .meta{font-size:13px;color:#7f8aa3}
  table{width:100%;border-collapse:collapse;margin:18px 0;font-size:13px}
  th,td{text-align:left;padding:10px 12px;border-bottom:1px solid #1e2433;vertical-align:top}
  th{color:#8f9ab0;font-weight:600}
  code{font:12px/1.5 Consolas,monospace;color:#8fd0ff;word-break:break-all}
  ol{padding-left:20px;color:#a9b4c9}
  .card{background:#12161f;border:1px solid #1e2433;border-radius:14px;padding:18px 20px;margin:16px 0}
  .warn{border-color:#4a3a12;background:#1b1710;color:#e8c98a}
  a{color:#8ab4ff}
  footer{margin-top:36px;font-size:12px;color:#5d6779}
</style></head>
<body><div class="wrap">
  <div class="brand">◈ AURORA <em>极光图像</em></div>
  <h1>下载并安装（Windows 10 / 11 · 64 位）</h1>
  <p>当前版本 <b>v${esc(pkg.version)}</b>${exe ? ' · 安装包 ' + human(exe.size) : ''} · 离线可用 · 无需登录</p>
  ${exe
    ? `<a class="cta" href="/download/aurora.exe" download>⤓ 下载安装包</a>
       <div class="meta">文件名 ${esc(exe.name)} · SHA-256 见下表，下载后可自行核对</div>`
    : `<div class="card warn">installer/ 下还没有安装包。先在项目里构建：<code>npm run dist</code> → <code>npm run patch</code> → 打 payload → <code>iexpress /N /Q installer\\aurora.sed</code>。</div>`}
  ${exe ? `<table><thead><tr><th>类型</th><th>文件</th><th>体积</th><th>SHA-256</th></tr></thead><tbody>${rows.join('')}</tbody></table>` : ''}

  <div class="card">
    <b>安装步骤</b>
    <ol>
      <li>点上面的「下载安装包」，浏览器会保存 <code>${exe ? esc(exe.name) : 'Aurora-Setup-x.y.z.exe'}</code>。</li>
      <li>双击运行。首次会弹 SmartScreen「Windows 已保护你的电脑」——点「更多信息 → 仍要运行」（本项目用自签证书，未购买商业证书，这是预期行为）。</li>
      <li>安装到 <code>%LOCALAPPDATA%\\Programs\\Aurora</code>，自动建桌面与开始菜单快捷方式，无需管理员权限。</li>
      <li>想卸载：设置 → 应用 → Aurora 极光图像 → 卸载，或运行安装目录里的 <code>uninstall.cmd</code>。</li>
    </ol>
  </div>

  <div class="card">
    <b>不想装？直接在浏览器用</b>
    <p>同一台机器打开 <a href="/">http://127.0.0.1:${port}/</a> 就是完整编辑器（PSD 分层、AI 抠图需要桌面版或 Chrome/Edge 新版）。</p>
  </div>

  <div class="card">
    <b>从 GitHub 下载</b>
    <p>已发布到开源仓库：<a href="https://github.com/qiqidev1/aurora-image-studio/releases/latest" target="_blank" rel="noreferrer">github.com/qiqidev1/aurora-image-studio/releases</a>（同一份安装包，附带 SHA-256 与版本说明；源码 MIT）。</p>
  </div>

  <div class="card warn">
    <b>关于安全提示</b>
    <p>安装包用自签证书（<code>CN=ArcDream Aurora</code>）签名，因此 SmartScreen 仍会提示"未知发布者"。核对上表 SHA-256 与下载文件一致即可确认未被篡改。</p>
  </div>

  <footer>Aurora 极光图像 · MIT · 本地处理，不上传任何图片</footer>
</div></body></html>`;
  const body = Buffer.from(html, 'utf8');
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store'
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

async function sendInstaller(req, res) {
  const exe = await latestInstaller();
  if (!exe) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('还没有构建安装包'); return; }
  const file = join(EXE_DIR, exe.name);
  const info = await stat(file);
  res.writeHead(200, {
    'Content-Type': 'application/vnd.microsoft.portable-executable',
    'Content-Length': info.size,
    'Content-Disposition': 'attachment; filename="' + basename(exe.name) + '"',
    'Cache-Control': 'no-store'
  });
  if (req.method === 'HEAD') { res.end(); return; }
  const stream = createReadStream(file);
  stream.on('error', () => { try { res.destroy(); } catch (e) { /* ignore */ } });
  stream.pipe(res);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let rel = decodeURIComponent(url.pathname);

    if (rel === '/download' || rel === '/download/' || rel === '/download/index.html') return await downloadPage(req, res);
    if (rel === '/download/aurora.exe' || rel === '/download/latest') return await sendInstaller(req, res);

    if (rel === '/' || rel === '') rel = '/index.html';
    const file = normalize(join(root, rel));
    if (!file.startsWith(root.endsWith(sep) ? root : root + sep)) {
      res.writeHead(403); res.end('forbidden'); return;
    }
    const info = await stat(file).catch(() => null);
    if (!info || !info.isFile()) { res.writeHead(404); res.end('not found: ' + rel); return; }
    const data = await readFile(file);
    res.writeHead(200, {
      'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'Content-Length': data.length
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch (e) {
    res.writeHead(500); res.end('server error: ' + e.message);
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log('Aurora 已启动：http://127.0.0.1:' + port + '/');
  console.log('下载安装包：http://127.0.0.1:' + port + '/download');
  console.log('按 Ctrl+C 停止。所有处理都在浏览器本地完成。');
});
