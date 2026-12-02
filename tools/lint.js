#!/usr/bin/env node
/* Aurora 轻量 lint：不引依赖，只查那些会真出事的地方。
   用法：node tools/lint.js        退出码 0=无错误（可能有警告），1=有错误 */
const fs = require('fs');
const path = require('path');

const root = process.cwd();
const targets = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue;
    const rel = dir ? dir + '/' + e.name : e.name;
    if (e.isDirectory()) walk(rel);
    else if (/\.(js|mjs|cjs|html|css|json|md|cmd|sed|ps1)$/.test(e.name)) targets.push(rel);
  }
};
walk('js'); walk('electron'); walk('tools'); walk('installer');
['index.html', 'test.html', 'gpu-probe.html', 'uismoke.html', 'serve.mjs', 'package.json', 'README.md']
  .filter((f) => fs.existsSync(path.join(root, f))).forEach((f) => targets.push(f));

const errors = [], warns = [];
const err = (f, msg) => errors.push(f + ': ' + msg);
const warn = (f, msg) => warns.push(f + ': ' + msg);

const allowConsole = new Set(['js/plugin.js']);      /* 脚本面板的一条调试输出 */
const cliDir = /^(tools\/|serve\.mjs|electron\/)/;   /* CLI 脚本打印日志是本职 */
const selfFile = 'tools/lint.js';
const codeExt = /\.(js|mjs|cjs|ps1)$/;
const docFile = /\.(md|txt)$/;                        /* 文档只查编码与排版，不查代码残留 */
const crlfOk = /^installer\//;                        /* IExpress 生成的脚本保留 CRLF */

for (const file of targets) {
  const buf = fs.readFileSync(path.join(root, file));
  const text = buf.toString('utf8');

  if (text.includes('\uFFFD')) err(file, '包含 U+FFFD 替换字符（编码被写坏）');
  if (text.charCodeAt(0) === 0xFEFF) warn(file, '文件带 BOM');
  if (buf.includes(0x0d) && !crlfOk.test(file)) warn(file, '含 CRLF 换行（项目统一 LF）');

  const lines = text.split('\n');
  lines.forEach((line, i) => {
    const n = i + 1;
    if (line.length > 240) warn(file + ':' + n, '行过长 ' + line.length + ' 字符');
    if (/[ \t]+$/.test(line)) warn(file + ':' + n, '行尾空白');
    if (/\t/.test(line)) warn(file + ':' + n, '含制表符');
    /* 文档里会正当地列举这些词（如质量门表格），只对代码检查 */
    if (!docFile.test(file)) {
      if (file !== selfFile && /\bdebugger\b/.test(line)) err(file + ':' + n, '残留 debugger');
      if (/console\.(log|debug)\(/.test(line) && !allowConsole.has(file) && !cliDir.test(file)) err(file + ':' + n, '残留 console.log');
      if (/\bTODO\b|\bFIXME\b/.test(line)) warn(file + ':' + n, '未完成标记');
    }
    if (/[^\x00-\x7F]/.test(line) && /\\u[0-9a-fA-F]{4}/.test(line) && file !== selfFile) warn(file + ':' + n, '中文里混了 \\u 转义');
  });

  if (codeExt.test(file)) {
    if (!text.endsWith('\n')) warn(file, '文件末尾缺换行');
    const fns = new Set();
    const re = /^(?: {0,2})function ([A-Za-z_$][\w$]*)\s*\(/gm;
    let m;
    while ((m = re.exec(text))) {
      if (fns.has(m[1])) err(file, '同作用域重复定义函数 ' + m[1]);
      fns.add(m[1]);
    }
  }
}

/* 跨文件一致性：test.html 顶部的 <!-- tests: N --> 与 README 声称的项数必须一致 */
const testPath = path.join(root, 'test.html');
const readmePath = path.join(root, 'README.md');
if (fs.existsSync(testPath) && fs.existsSync(readmePath)) {
  const test = fs.readFileSync(testPath, 'utf8');
  const readme = fs.readFileSync(readmePath, 'utf8');
  const declared = (readme.match(/\*\*(\d+) \/ \d+ 通过\*\*/) || [])[1];
  const marker = (test.match(/<!--\s*tests:\s*(\d+)\s*-->/) || [])[1];
  if (!marker) warn('test.html', '缺少 <!-- tests: N --> 标记，README 的自检数无法核对');
  else if (declared && Number(declared) !== Number(marker)) {
    warn('README.md', '声称自检 ' + declared + ' 项，test.html 标记为 ' + marker + ' 项（数量对不上）');
  }
}

const show = (arr, title) => {
  if (!arr.length) return;
  console.log('\n' + title + ' (' + arr.length + ')');
  arr.slice(0, 60).forEach((x) => console.log('  - ' + x));
  if (arr.length > 60) console.log('  ... 还有 ' + (arr.length - 60) + ' 条');
};
show(errors, 'ERROR');
show(warns, 'WARN');
console.log('\nLINT: ' + (errors.length ? 'FAIL' : 'OK') + '（错误 ' + errors.length + '，警告 ' + warns.length + '）');
process.exit(errors.length ? 1 : 0);
