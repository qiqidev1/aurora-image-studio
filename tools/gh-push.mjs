// 在没有 github.com:443（HTTPS push 被重置）只有 api.github.com 可用的网络下，
// 用 Git Data API 把当前 HEAD 的文件树"推送"上去。
// 用法：node tools/gh-push.mjs <owner/repo> [branch] [--message "…"]
// 凭据从 git credential（GCM）读取，不落盘、不打印。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const args = process.argv.slice(2);
const repoSlug = args[0];
const branch = args[1] && !args[1].startsWith('--') ? args[1] : 'main';
const msgIdx = args.indexOf('--message');
const message = msgIdx >= 0 ? args[msgIdx + 1] : 'Update from gh-push';

if (!repoSlug || !/^[^/]+\/[^/]+$/.test(repoSlug)) {
  console.error('用法: node tools/gh-push.mjs owner/repo [branch] --message "..."');
  process.exit(1);
}

function token() {
  const out = execFileSync('git', ['credential', 'fill'], {
    input: 'protocol=https\nhost=github.com\n\n',
    cwd: root,
    encoding: 'utf8'
  });
  const line = out.split(/\r?\n/).find(l => l.startsWith('password='));
  if (!line) throw new Error('git credential 没返回 password');
  return line.slice('password='.length);
}

const TOKEN = token();
const API = 'https://api.github.com';

async function gh(method, p, body) {
  const res = await fetch(API + p, {
    method,
    headers: {
      Authorization: 'token ' + TOKEN,
      'User-Agent': 'aurora-gh-push',
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json'
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const hint = res.status === 403 ? '（rate limit 或权限不足）' : '';
    throw new Error(method + ' ' + p + ' -> ' + res.status + ' ' + hint + '\n' + text.slice(0, 800));
  }
  return data;
}

const files = execFileSync('git', ['-c', 'core.quotepath=false', 'ls-files', '-z'], { cwd: root, encoding: 'utf8' })
  .split('\0').filter(Boolean);

console.log('files: ' + files.length);

const tree = [];
let done = 0;
for (const rel of files) {
  const abs = path.join(root, rel);
  const buf = fs.readFileSync(abs);
  const isBin = buf.includes(0);
  let sha;
  if (isBin) {
    const blob = await gh('POST', `/repos/${repoSlug}/git/blobs`, {
      content: buf.toString('base64'),
      encoding: 'base64'
    });
    sha = blob.sha;
  } else {
    const blob = await gh('POST', `/repos/${repoSlug}/git/blobs`, {
      content: buf.toString('utf8'),
      encoding: 'utf-8'
    });
    sha = blob.sha;
  }
  tree.push({ path: rel, mode: '100644', type: 'blob', sha });
  done++;
  if (done % 20 === 0) console.log('  blobs ' + done);
}

const treeRes = await gh('POST', `/repos/${repoSlug}/git/trees`, { tree });
console.log('tree: ' + treeRes.sha);

let parents = [];
try {
  const ref = await gh('GET', `/repos/${repoSlug}/git/ref/heads/${branch}`);
  parents = [ref.object.sha];
  console.log('parent: ' + ref.object.sha);
} catch {
  console.log('parent: none (first commit)');
}

const commit = await gh('POST', `/repos/${repoSlug}/git/commits`, {
  message,
  tree: treeRes.sha,
  parents
});
console.log('commit: ' + commit.sha);

if (parents.length) {
  await gh('PATCH', `/repos/${repoSlug}/git/refs/heads/${branch}`, { sha: commit.sha, force: false });
} else {
  await gh('POST', `/repos/${repoSlug}/git/refs`, { ref: `refs/heads/${branch}`, sha: commit.sha });
}
console.log('pushed: https://github.com/' + repoSlug + '/tree/' + branch);
