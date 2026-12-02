#!/usr/bin/env node
/* 一处改号，全项目同步。
   用法：node tools/bump.mjs 2.38.0 [--tests 88/88]
   改动：package.json / tools/patch-exe.mjs / js/extras.js 关于页 / installer/* / README.md */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const args = process.argv.slice(2);
const next = args.find((a) => /^\d+\.\d+\.\d+$/.test(a));
if (!next) {
  console.error('用法: node tools/bump.mjs 2.38.0 [--tests 88/88]');
  process.exit(2);
}
const testsIdx = args.indexOf('--tests');
const tests = testsIdx >= 0 ? args[testsIdx + 1] : '';
const [maj, min, patch] = next.split('.').map(Number);
const four = [maj, min, patch, 0].join(', ');
const changes = [];
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const write = (p, s) => { fs.writeFileSync(path.join(root, p), s, 'utf8'); changes.push(p); };
const readL = (p) => fs.readFileSync(path.join(root, p), 'latin1');
const writeL = (p, s) => { fs.writeFileSync(path.join(root, p), s, 'latin1'); changes.push(p); };

/* package.json */
const pkg = JSON.parse(read('package.json'));
const old = pkg.version;
pkg.version = next;
pkg.scripts.dist = pkg.scripts.dist.replace(/--app-version=[\d.]+/, '--app-version=' + next);
write('package.json', JSON.stringify(pkg, null, 2) + '\n');

/* patch-exe.mjs */
let pe = read('tools/patch-exe.mjs');
pe = pe.replace(/setFileVersion\([^)]*\)/, 'setFileVersion(' + four + ')');
pe = pe.replace(/setProductVersion\([^)]*\)/, 'setProductVersion(' + four + ')');
pe = pe.replace(/'(\d+\.\d+\.\d+\.\d+)'/g, "'" + next + '.0' + "'");
write('tools/patch-exe.mjs', pe);

/* 版本号单一来源 js/version.js */
let vf = read('js/version.js');
vf = vf.replace(/A\.VERSION = '[\d.]+';/, "A.VERSION = '" + next + "';");
write('js/version.js', vf);

/* 关于页（历史模板里可能仍是硬写的 vX.Y.Z；version.js 就位后此处只在兜底字符串上生效） */
let ex = read('js/extras.js');
ex = ex.replace(/v\d+\.\d+\.\d+(?= ·)/, 'v' + next);
write('js/extras.js', ex);

/* installer */
let ic = readL('installer/install.cmd');
ic = ic.replace(/Aurora Image Studio [\d.]+/, 'Aurora Image Studio ' + next.split('.').slice(0, 2).join('.'));
ic = ic.replace(/DisplayVersion '[\d.]+'/, "DisplayVersion '" + next + "'");
writeL('installer/install.cmd', ic);

let sed = readL('installer/aurora.sed');
sed = sed.replace(/Aurora-Setup-[\d.]+\.exe/g, 'Aurora-Setup-' + next + '.exe');
sed = sed.replace(/FriendlyName=Aurora Image Studio [\d.]+/, 'FriendlyName=Aurora Image Studio ' + next.split('.').slice(0, 2).join('.'));
writeL('installer/aurora.sed', sed);

/* README */
let rm = read('README.md');
rm = rm.replace(/(真正的桌面应用（Electron \d+，v)\d+\.\d+\.\d+/, '$1' + next);
rm = rm.replace(/Aurora-Setup-[\d.]+\.exe/g, 'Aurora-Setup-' + next + '.exe');
rm = rm.replace(/内含 [\d.]+ 绿色版/, '内含 ' + next + ' 绿色版');
if (tests) rm = rm.replace(/\*\*\d+ \/ \d+ 通过\*\*/, '**' + tests + ' 通过**');
write('README.md', rm);

/* 自检项数标记：test.html 顶部 <!-- tests: N --> 是 lint/audit 的单一来源 */
if (tests) {
  const n = String(tests).split('/')[0].trim();
  let th = read('test.html');
  th = th.replace(/<!--\s*tests:\s*\d+\s*-->/, '<!-- tests: ' + n + ' -->');
  write('test.html', th);
}

console.log('bump ' + old + ' -> ' + next + (tests ? '，自检 ' + tests : ''));
console.log('changed: ' + changes.join(', '));
console.log('下一步：node tools/audit.js && node tools/lint.js');
