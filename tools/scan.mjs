#!/usr/bin/env node
// 静态风险扫描（零依赖）。
// 目标是找出「在节点挂载前就用全局 $() 取它」这类已经踩过的真实 bug，
// 以及引用了从不存在的 id 的死查询（运行到那一步就是 null 崩溃）。
//
// 用法：node tools/scan.mjs [--verbose]

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const VERBOSE = process.argv.includes('--verbose');
const JS_DIR = 'js';

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (/\.(js|html)$/.test(name)) out.push(p.replace(/\\/g, '/'));
  }
  return out;
}

const files = ['index.html', 'test.html', 'uicheck.html', 'uismoke.html', ...walk(JS_DIR)];
const src = new Map();
for (const f of files) {
  try { src.set(f, readFileSync(f, 'utf8')); } catch { /* 忽略缺失 */ }
}

// ---- 1. 收集「存在的 id」 -------------------------------------------------
const defined = new Set();
const definedIn = new Map(); // id -> 第一次出现的位置

function define(id, where) {
  if (!id || id.length < 2) return;
  if (!defined.has(id)) definedIn.set(id, where);
  defined.add(id);
}

for (const [f, text] of src) {
  // HTML 里的 id="x"
  for (const m of text.matchAll(/\bid\s*=\s*["']([A-Za-z][\w:-]*)["']/g)) define(m[1], f);
  // 模板字符串里的 id="x" / id='x'
  for (const m of text.matchAll(/\.id\s*=\s*['"]([A-Za-z][\w:-]*)['"]/g)) define(m[1], f);
  // el.id = 'x' + n 这类（拼出来的，登记前缀，避免误报）
  for (const m of text.matchAll(/\.id\s*=\s*['"]([A-Za-z][\w:-]*?)['"]\s*\+/g)) define(m[1] + '*', f);
  // 由辅助函数生成的 id（如 fxColor('fxShadowColor', …) 内部拼 id="…"）：
  // 只要这个字符串字面量在文件里出现过，就当作「可能是生成出来的 id」，交给运行时验证
  for (const m of text.matchAll(/['"]([A-Za-z][\w:-]{2,})['"]/g)) define(m[1], f);
}

// ---- 2. 找出所有「按 id 查询」的地方 --------------------------------------
const problems = [];
const stats = { refs: 0, unknown: 0, preMount: 0, dupes: 0 };

function lineOf(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text[i] === '\n') line++;
  return line;
}

for (const [f, text] of src) {
  if (!f.startsWith('js/')) continue;
  const lines = text.split('\n');

  // 2a. 全局 $('#id') / document.getElementById('id')
  const re = /\$\(\s*['"]#([A-Za-z][\w:-]*)['"]\s*\)|getElementById\(\s*['"]([A-Za-z][\w:-]*)['"]\s*\)/g;
  let m;
  while ((m = re.exec(text))) {
    const id = m[1] || m[2];
    stats.refs++;
    const ln = lineOf(text, m.index);
    const known = defined.has(id) || [...defined].some((d) => d.endsWith('*') && id.startsWith(d.slice(0, -1)));
    if (!known) {
      stats.unknown++;
      problems.push({
        kind: 'UNKNOWN_ID',
        file: f,
        line: ln,
        detail: `引用了不存在的 id #${id}`,
        code: (lines[ln - 1] || '').trim(),
      });
    }
    // 2b. 在「刚 innerHTML 完、还没 askDialog」的窗口里用全局 $() 取本地对话框节点。
    //     只报「和 body.innerHTML 同一缩进层」的引用：嵌在 read()/collect() 这类回调里的是挂载后才跑的，属正常。
    let opened = -1;
    for (let i = ln - 1; i >= Math.max(0, ln - 60); i--) {
      if (/body\.innerHTML\s*=/.test(lines[i])) { opened = i; break; }
      if (/askDialog\(/.test(lines[i])) break;
    }
    if (opened >= 0) {
      const idHere = lines.slice(opened, ln).some((l) => l.includes(`id="${id}"`) || l.includes(`id='${id}'`) || l.includes(`'${id}'`));
      const indentOf = (s) => (s.match(/^\s*/) || [''])[0].replace(/\t/g, '  ').length;
      const sameLevel = indentOf(lines[ln - 1]) <= indentOf(lines[opened]) + 2;
      if (idHere && sameLevel && !/\$\(\s*['"]#/.test(lines[opened])) {
        stats.preMount++;
        problems.push({
          kind: 'PREMOUNT_SELECT',
          file: f,
          line: ln,
          detail: `#${id} 是本对话框刚 innerHTML 出来的节点，不能用全局 $() 取（此时还没挂到 document）`,
          code: (lines[ln - 1] || '').trim(),
        });
      }
    }
  }

  // 2c. 同一文件里 id="x" 重复定义（模板里复制粘贴的迹象）
  const seen = new Map();
  for (const mm of text.matchAll(/\bid\s*=\s*["']([A-Za-z][\w:-]*)["']/g)) {
    const key = mm[1];
    if (seen.has(key)) {
      // 同一 id 在同一文件出现两次：只有跨不同函数才是问题，这里只提示
      stats.dupes++;
      if (VERBOSE) problems.push({ kind: 'DUP_ID_IN_FILE', file: f, line: lineOf(text, mm.index), detail: `id="${key}" 在本文件出现多次`, code: '' });
    }
    seen.set(key, true);
  }
}

// ---- 3. 其它容易出事的写法 ------------------------------------------------
const smells = [];
for (const [f, text] of src) {
  if (!f.startsWith('js/') && !/\.html$/.test(f)) continue;
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    if (/\.onclick\s*=\s*[^;]*;?$/.test(line) && !/\?\?|\&\&|\|\|/.test(line) && /\)\s*\.onclick\s*=/.test(line)) {
      smells.push({ file: f, line: i + 1, what: '对查询结果直接赋 onclick（无判空）', code: line.trim() });
    }
    if (/\bfetch\(/.test(line) && !/catch|try/.test(line) && !/await /.test(text.slice(Math.max(0, text.indexOf(line) - 200), text.indexOf(line)))) {
      smells.push({ file: f, line: i + 1, what: 'fetch 未见 try/catch（未处理的 rejected promise）', code: line.trim() });
    }
    if (/localStorage\.(getItem|setItem)/.test(line) && !/try/.test(line)) {
      smells.push({ file: f, line: i + 1, what: 'localStorage 未包 try（隐私模式会抛）', code: line.trim() });
    }
  });
}

// ---- 4. 输出 --------------------------------------------------------------
const byKind = problems.reduce((a, p) => ((a[p.kind] = (a[p.kind] || 0) + 1), a), {});
console.log(`扫描文件 ${files.length} 个，按 id 查询 ${stats.refs} 处`);
console.log(`  未知 id      : ${stats.unknown}`);
console.log(`  挂载前取节点 : ${stats.preMount}`);
console.log(`  同文件重复 id: ${stats.dupes}${VERBOSE ? '' : '（加 --verbose 列出）'}`);
console.log(`  代码气味     : ${smells.length}`);

if (problems.length) {
  console.log('\n问题清单：');
  for (const p of problems) {
    console.log(`  [${p.kind}] ${p.file}:${p.line}  ${p.detail}`);
    if (p.code) console.log(`        ${p.code}`);
  }
}
if (smells.length) {
  console.log('\n代码气味（需要人工判断）：');
  for (const s of smells) console.log(`  ${s.file}:${s.line}  ${s.what}\n        ${s.code}`);
}

const fatal = stats.unknown + stats.preMount;
console.log(fatal ? `\nSCAN: ${fatal} 个需要修的点` : '\nSCAN: OK');
process.exit(fatal ? 1 : 0);
