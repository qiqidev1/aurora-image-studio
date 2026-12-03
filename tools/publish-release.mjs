#!/usr/bin/env node
// 用 GitHub API 发布一个 Release 并上传安装包。
// 为什么需要它：本机 github.com:443 经常被重置，git push / gh release 都走不通，
// 但 api.github.com 与 uploads.github.com 可达；token 从 git 凭据管理器取，不落盘。
//
// 用法：
//   node tools/publish-release.mjs                       # 版本取 package.json，资产取 installer/Aurora-Setup-<ver>.exe
//   node tools/publish-release.mjs --ver 2.39.0
//   node tools/publish-release.mjs --asset installer/Aurora-Setup-2.39.0.exe --notes-file RELEASE_NOTES.md
//   node tools/publish-release.mjs --dry                 # 只打印将要发送的内容
//
// 依赖：PATH 里有 git（用来读凭据）。Node 18+ 自带 fetch。

import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, statSync, createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, resolve } from 'node:path';

const REPO = 'qiqidev1/aurora-image-studio';
const API = 'https://api.github.com';

function arg(name, fallback = '') {
  const i = process.argv.indexOf('--' + name);
  if (i < 0) return fallback;
  const next = process.argv[i + 1];
  return next && !next.startsWith('--') ? next : true;
}

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const ver = String(arg('ver', pkg.version));
const tag = 'v' + ver;
const asset = resolve(String(arg('asset', `installer/Aurora-Setup-${ver}.exe`)));
const dry = Boolean(arg('dry', false));
const notesFile = String(arg('notes-file', 'RELEASE_NOTES.md'));

function token() {
  const env = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (env) return env.trim();
  const out = execFileSync('git', ['credential', 'fill'], {
    input: 'protocol=https\nhost=github.com\n\n',
    encoding: 'utf8',
  });
  const line = out.split(/\r?\n/).find((l) => l.startsWith('password='));
  if (!line) throw new Error('git 凭据里没有 password（先登录一次 GitHub）');
  return line.slice('password='.length).trim();
}

const TOKEN = dry ? 'dry-run' : token();

async function api(path, init = {}) {
  const res = await fetch(API + path, {
    ...init,
    headers: {
      Authorization: `token ${TOKEN}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'aurora-release-script',
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (!res.ok) throw new Error(`${init.method || 'GET'} ${path} -> ${res.status} ${text.slice(0, 400)}`);
  return body;
}

function sha256(file) {
  return new Promise((ok, bad) => {
    const h = createHash('sha256');
    createReadStream(file).on('data', (c) => h.update(c)).on('end', () => ok(h.digest('hex'))).on('error', bad);
  });
}

function notes() {
  if (existsSync(notesFile)) return readFileSync(notesFile, 'utf8');
  return `Aurora 极光图像 ${ver}`;
}

const size = existsSync(asset) ? statSync(asset).size : 0;
const hash = size ? await sha256(asset) : '(缺资产)';
console.log(`repo   ${REPO}`);
console.log(`tag    ${tag}`);
console.log(`asset  ${asset}`);
console.log(`size   ${size} bytes`);
console.log(`sha256 ${hash}`);
if (dry) {
  console.log('--- notes ---');
  console.log(notes().slice(0, 400));
  process.exit(0);
}

let rel = null;
try {
  rel = await api(`/repos/${REPO}/releases/tags/${tag}`);
  console.log(`release 已存在：${rel.id} ${rel.html_url}`);
} catch {
  rel = await api(`/repos/${REPO}/releases`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tag_name: tag,
      target_commitish: 'main',
      name: `Aurora ${ver}`,
      body: notes(),
      draft: false,
      prerelease: false,
    }),
  });
  console.log(`release 已创建：${rel.id} ${rel.html_url}`);
}

// 同版本重发：先把同名资产删掉，避免 422 duplicate
if (size) {
  for (const a of rel.assets || []) {
    if (a.name === basename(asset)) {
      await api(`/repos/${REPO}/releases/assets/${a.id}`, { method: 'DELETE' });
      console.log(`已删除旧资产 ${a.name}`);
    }
  }
  const upload = `https://uploads.github.com/repos/${REPO}/releases/${rel.id}/assets?name=${encodeURIComponent(basename(asset))}`;
  const res = await fetch(upload, {
    method: 'POST',
    headers: {
      Authorization: `token ${TOKEN}`,
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(size),
      'User-Agent': 'aurora-release-script',
    },
    body: createReadStream(asset),
    duplex: 'half',
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`上传失败 ${res.status} ${JSON.stringify(json).slice(0, 300)}`);
  console.log(`资产已上传：${json.name} state=${json.state} size=${json.size}`);
}

// 正文里带上 sha256（工具生成过一次，这里兜底更新）
const body = notes();
if (!body.includes(hash) && size) {
  await api(`/repos/${REPO}/releases/${rel.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: body + `\n\nSHA-256：\`${hash}\`\n` }),
  });
  console.log('已把 sha256 补进发布说明');
}

console.log(`完成：${rel.html_url}`);
