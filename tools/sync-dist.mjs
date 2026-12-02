// Mirror the source tree into the packaged app directory.
// Replaces the former Copy-Item dance: copying a directory into an existing
// directory of the same name produced nested js/js, css/css, ... leftovers.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const dst = path.join(root, 'dist', 'Aurora-win32-x64', 'resources', 'app');

const DIRS = ['js', 'css', 'electron', 'assets', 'models', 'vendor'];
const FILES = ['index.html', 'test.html', 'uismoke.html', 'uicheck.html', 'gpu-probe.html', 'package.json'];

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const ent of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, ent.name);
    const out = path.join(to, ent.name);
    if (ent.isDirectory()) copyDir(src, out);
    else {
      fs.copyFileSync(src, out);
      const st = fs.statSync(src);
      fs.utimesSync(out, st.atime, st.mtime);
    }
  }
}

function pruneNested(dir) {
  // remove accidental a/a directories left by older copy commands
  let removed = 0;
  for (const name of DIRS) {
    const nested = path.join(dir, name, name);
    if (fs.existsSync(nested)) { fs.rmSync(nested, { recursive: true, force: true }); removed++; }
  }
  return removed;
}

if (!fs.existsSync(dst)) {
  console.error('missing packaged app directory: ' + dst);
  console.error('run `npm run dist` first (electron-packager)');
  process.exit(1);
}

let files = 0;
for (const d of DIRS) {
  const from = path.join(root, d);
  if (!fs.existsSync(from)) continue;
  copyDir(from, path.join(dst, d));
}
for (const f of FILES) {
  const from = path.join(root, f);
  if (!fs.existsSync(from)) continue;
  fs.copyFileSync(from, path.join(dst, f));
  files++;
}
const pruned = pruneNested(dst);
console.log('synced -> ' + dst);
console.log('files: ' + FILES.filter((f) => fs.existsSync(path.join(root, f))).length + ' root files, ' + DIRS.length + ' dirs, pruned nested: ' + pruned);
