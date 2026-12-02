/* Aurora 审计：版本一致性 / 语法 / 顶层导出 / 存储键 / DOM id / 脚本顺序 / 代码异味
   用法：node tools/audit.js        退出码 0=全通过，1=有不一致
   依赖：仅 node 内置模块 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = process.cwd();
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const rows = [];
const add = (k, v) => rows.push([k, String(v)]);

const pkg = JSON.parse(read('package.json'));
const patch = read('tools/patch-exe.mjs');
const extras = read('js/extras.js');
const versionJs = read('js/version.js');
const readme = read('README.md');
const sed = fs.readFileSync(path.join(root, 'installer/aurora.sed'), 'latin1');
const inst = fs.readFileSync(path.join(root, 'installer/install.cmd'), 'latin1');
const html = read('index.html');
const test = read('test.html');

/* ---------- 版本一致性 ---------- */
const version = pkg.version;
const distVer = (pkg.scripts.dist.match(/--app-version=([\d.]+)/) || [])[1];
const patchNum = (patch.match(/setFileVersion\(([^)]+)\)/) || [])[1];
// patch-exe.mjs 现在从 package.json 读版本（setFileVersion(vmaj, vmin, vpat, 0)），
// 这时"exe 版本"就等于 package.version；老写法才去解字面数字。
const patchReadsPkg = /package\.json/.test(patch) && /VERSION/.test(patch);
const patchVer = patchReadsPkg
  ? version
  : (patchNum ? patchNum.split(',').map((x) => x.trim()).join('.') : '');
const extrasVer = (extras.match(/v(\d+\.\d+\.\d+)(?= ·)/) || [])[1]
  || (versionJs.match(/A\.VERSION = '([\d.]+)'/) || [])[1];
const readmeLine = (readme.split('\n').find((l) => l.includes('真正的桌面应用')) || '');
const readmeVer = (readmeLine.match(/v(\d+\.\d+\.\d+)/) || [])[1];
const readmeTests = (readme.match(/\*\*(\d+) \/ (\d+) /) || []).slice(1).join('/');
const sedVer = (sed.match(/Aurora-Setup-([\d.]+)\.exe/) || [])[1];
const instVer = (inst.match(/DisplayVersion '([\d.]+)'/) || [])[1];
const instTitle = (inst.match(/Aurora Image Studio ([\d.]+)/) || [])[1];

add('version.package', version);
add('version.dist', distVer);
add('version.exe', patchVer);
add('version.about', extrasVer);
add('version.readme', readmeVer);
add('version.sed', sedVer);
add('version.install', instVer);
add('version.installTitle', instTitle);

const minor = (v) => String(v || '').split('.').slice(0, 2).join('.');
const target = minor(version);
const versionMismatch = [
  ['package', version], ['dist', distVer], ['exe', patchVer], ['about', extrasVer],
  ['readme', readmeVer], ['sed', sedVer], ['install', instVer], ['installTitle', instTitle]
].filter(([, v]) => minor(v) !== target).map(([k]) => k);

/* ---------- 语法（node --check，.mjs 也能过） ---------- */
const jsFiles = fs.readdirSync(path.join(root, 'js')).filter((f) => f.endsWith('.js')).sort();
const jsPaths = jsFiles.map((f) => 'js/' + f);
const syntaxTargets = jsPaths.concat(['electron/main.js', 'electron/preload.js', 'serve.mjs', 'tools/patch-exe.mjs']);
const syntaxBad = [];
for (const f of syntaxTargets) {
  const r = spawnSync(process.execPath, ['--check', path.join(root, f)], { encoding: 'utf8' });
  if (r.status !== 0) syntaxBad.push(f + ': ' + String(r.stderr || '').split('\n').find((l) => l.trim()) );
}
add('syntax.files', syntaxTargets.length);
add('syntax.bad', syntaxBad.length ? syntaxBad.join(' | ') : 'none');

/* ---------- 顶层导出（支持简写属性、方法简写、getter） ---------- */
function segments(body) {
  const out = [];
  let d = 0, cur = '';
  for (const ch of body) {
    if (ch === '{' || ch === '(' || ch === '[') d++;
    if (ch === '}' || ch === ')' || ch === ']') d--;
    if (ch === ',' && d === 0) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}
function bodyOf(s, pattern) {
  const m = new RegExp(pattern).exec(s);
  if (!m) return '';
  let i = m.index + m[0].length, depth = 1;
  const start = i;
  while (i < s.length && depth) { if (s[i] === '{') depth++; else if (s[i] === '}') depth--; i++; }
  return s.slice(start, i - 1);
}
function keysOf(body) {
  const clean = body.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const keys = new Set();
  for (const seg of segments(clean)) {
    const m = /^(?:get\s+|set\s+|async\s+)?([A-Za-z_$][\w$]*)/.exec(seg);
    if (m) keys.add(m[1]);
  }
  return keys;
}
const exportSpecs = [
  ['A.Float', 'js/float.js', 'A\\.Float\\s*=\\s*\\{'],
  ['A.Actions', 'js/actions.js', 'A\\.Actions\\s*=\\s*\\{'],
  ['A.Plugin', 'js/plugin.js', 'A\\.Plugin\\s*=\\s*\\{'],
  ['A.Script', 'js/plugin.js', 'A\\.Script\\s*=\\s*\\{'],
  ['A.Prefs', 'js/prefs.js', 'A\\.Prefs\\s*=\\s*\\{'],
  ['A.Path', 'js/core.js', 'A\\.Path\\s*=\\s*\\{']
];
for (const [name, file, pat] of exportSpecs) {
  const keys = keysOf(bodyOf(read(file), pat));
  const used = new Set();
  const re = new RegExp(name.replace(/\./g, '\\.') + '\\.([A-Za-z_$][\\w$]*)', 'g');
  for (const f of jsPaths.concat(['electron/main.js'])) {
    const s = read(f); let m;
    while ((m = re.exec(s))) used.add(m[1]);
  }
  const missing = [...used].filter((k) => !keys.has(k));
  add('export.' + name + '.count', keys.size);
  add('export.' + name + '.missing', missing.length ? missing.join(',') : 'none');
}

/* ---------- 存储键 / DOM / 计数 ---------- */
const stores = new Set();
for (const f of jsPaths) {
  const s = read(f); let m;
  const re = /localStorage\.(?:getItem|setItem|removeItem)\('([^']+)'/g;
  while ((m = re.exec(s))) stores.add(m[1]);
}
add('storage.keys', [...stores].sort().join(',') || 'none');

const ids = (html.match(/id="([^"]+)"/g) || []).map((x) => x.slice(4, -1));
const seen = new Set(), dup = new Set();
ids.forEach((i) => (seen.has(i) ? dup.add(i) : seen.add(i)));
add('dom.ids', ids.length);
add('dom.dupIds', [...dup].join(',') || 'none');

add('paint.tools', keysOf(bodyOf(read('js/paint.js'), 'const TOOLS\\s*=\\s*\\{')).size);
add('adjust.defs', keysOf(bodyOf(read('js/adjust.js'), 'const defs\\s*=\\s*\\{')).size);
add('test.assertions', (read('test.html').match(/^\s*log\(/gm) || []).length);
add('test.summary', /results\.filter\(Boolean\)\.length \+ ' \/ ' \+ results\.length/.test(read('test.html')) ? 'present' : 'missing');

/* ---------- 脚本顺序 ---------- */
const order = (s) => (s.match(/js\/[a-z0-9]+\.js/g) || []).join(',');
const idxOrder = order(html), testOrder = order(test);
add('scripts.index', idxOrder);
add('scripts.testExtra', testOrder.replace(idxOrder.replace(/,js\/ui\.js$/, ''), '') || 'none');
add('scripts.uiInTest', /js\/ui\.js/.test(test) ? 'yes' : 'no');

/* ---------- 代码异味 ---------- */
const smells = [];   // 硬失败：会真的出问题
const warns = [];    // 只提示：换行符、缩进这类风格问题（由 lint 单独管）
for (const f of jsPaths) {
  const s = read(f);
  const bad = (s.match(/[\uFFFD]/g) || []).length;
  const crlf = (s.match(/\r\n/g) || []).length;
  const tabs = (s.match(/\t/g) || []).length;
  // build the marker regex from pieces so this file does not match itself
  const markerRe = new RegExp('TO' + 'DO|FIX' + 'ME', 'g');
  const todo = (s.match(markerRe) || []).length;
  const dbg = (s.match(/\bdebugger\b/g) || []).length;
  const logs = (s.match(/\bconsole\.(log|debug)\(/g) || []).length;
  if (bad) smells.push(f + ' 替换字符x' + bad);
  if (crlf) warns.push(f + ' CRLFx' + crlf);
  if (tabs) warns.push(f + ' 制表符x' + tabs);
  const isDoc = /\.(md|txt)$/.test(f);   /* 文档会正当地列举这些词，只对代码判残留 */
  if (!isDoc && todo) smells.push(f + ' 未完成标记x' + todo);
  if (!isDoc && dbg) smells.push(f + ' debuggerx' + dbg);
  const allowed = f === 'js/plugin.js'; /* 脚本面板允许一条调试输出 */
  if (!isDoc && logs > (allowed ? 1 : 0)) smells.push(f + ' console.log x' + logs);
}
add('smells', smells.length ? smells.join(' | ') : 'none');
add('style', warns.length ? warns.length + ' 项（换行符/缩进，交给 lint）' : 'none');

/* ---------- 输出 ---------- */
const pad = Math.max(...rows.map(([k]) => k.length));
for (const [k, v] of rows) console.log(k.padEnd(pad) + ' : ' + v);

const hardFail = versionMismatch.length || syntaxBad.length || smells.length || [...dup].length;
console.log('\n' + (hardFail ? 'AUDIT: FAIL' : 'AUDIT: OK'));
if (versionMismatch.length) console.log('version mismatch: ' + versionMismatch.join(','));
process.exit(hardFail ? 1 : 0);
