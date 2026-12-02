// 从 node_modules/onnxruntime-web/dist 复制 ORT 运行时到 vendor/ort。
// 仓库里只存小体积的 .js/.mjs，70MB 的 .wasm 由这个脚本按需复制，
// 这样 clone 快、又能在 npm i 之后立刻跑 AI 抠图。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const src = path.join(root, 'node_modules', 'onnxruntime-web', 'dist');
const dst = path.join(root, 'vendor', 'ort');

const NEEDED = [
  'ort-wasm-simd-threaded.wasm',
  'ort-wasm-simd-threaded.mjs',
  'ort-wasm-simd-threaded.jsep.wasm',
  'ort-wasm-simd-threaded.jsep.mjs',
  'ort-wasm-simd-threaded.asyncify.wasm',
  'ort-wasm-simd-threaded.asyncify.mjs'
];

if (!fs.existsSync(src)) {
  console.error('找不到 ' + src);
  console.error('先执行 npm install（onnxruntime-web 是 dependencies）');
  process.exit(1);
}

fs.mkdirSync(dst, { recursive: true });
let copied = 0;
let bytes = 0;
for (const name of NEEDED) {
  const from = path.join(src, name);
  if (!fs.existsSync(from)) {
    console.warn('缺文件（可忽略，对应后端会不可用）: ' + name);
    continue;
  }
  fs.copyFileSync(from, path.join(dst, name));
  bytes += fs.statSync(from).size;
  copied++;
}

const opt = ['ort.min.js', 'ort.wasm.min.js', 'ort.webgpu.min.js'];
for (const name of opt) {
  const from = path.join(src, name);
  if (!fs.existsSync(from)) { console.warn('缺文件: ' + name); continue; }
  fs.copyFileSync(from, path.join(dst, name));
  copied++;
}

console.log('copied ' + copied + ' files / ' + (bytes / 1024 / 1024).toFixed(1) + ' MB -> vendor/ort');
