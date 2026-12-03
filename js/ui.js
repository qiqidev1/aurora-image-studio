/* ============================================================
   Aurora Image Studio — 界面与交互层
   把 core / adjust / paint / extras 接到 DOM 上
   ============================================================ */
(function () {
  'use strict';
  const A = window.Aurora;
  if (!A) return;
  const U = A.util, P = A.Paint, S = A.State, AD = A.Adjust;
  const E = A.Extras || { open() { A.bus.emit('toast', '功能中心未加载', 'err'); }, close() {} };

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const mk = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
  const D = () => S.activeDoc();
  const fmt = (v) => (Math.abs(v - Math.round(v)) < 0.001 ? String(Math.round(v)) : String(Math.round(v * 10) / 10));
  const toast = (m, k) => A.bus.emit('toast', m, k);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  function done(d) {
    d = d || D();
    if (!d) return;
    d.invalidate();
    A.bus.emit('layers', d);
    updateStatus();
  }

  /* ============================ 图标 / 工具 ============================ */
  const ICON = {
    move: '<path d="M9 2v14M2 9h14M9 2l-2.2 2.2M9 2l2.2 2.2M9 16l-2.2-2.2M9 16l2.2-2.2M2 9l2.2-2.2M2 9l2.2 2.2M16 9l-2.2-2.2M16 9l-2.2 2.2"/>',
    marquee: '<rect x="2.5" y="2.5" width="13" height="13" stroke-dasharray="2.6 2.2"/>',
    lasso: '<path d="M9 2.6c3.5 0 6.2 1.9 6.2 4.3 0 2.4-2.7 4.3-6.2 4.3S2.8 9.3 2.8 6.9 5.5 2.6 9 2.6z"/><path d="M7.6 11.2c-1 1.5-.3 2.5 1.1 2.7 1.3.2 2.1-.4 2.1-1.3"/>',
    poly: '<path d="M3.2 5.6 8 2l5.4 3.8-1 6.3-5.6 2.6-3.4-4z"/><circle cx="3.2" cy="5.6" r="1"/>',
    pen: '<path d="M3.4 15.4 5.2 10 12.6 2.6a2 2 0 0 1 2.8 2.8L8 12.8l-4.6 2.6z"/><path d="M5.2 10 8 12.8"/><circle cx="4.4" cy="14.4" r="1.1"/>',
    wand: '<path d="M3.6 15 12.8 5.8"/><path d="M13 2.4l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"/><path d="M4.8 3.2v2M3.8 4.2h2"/>',
    crop: '<path d="M5.2 2v10.8H16"/><path d="M2 5.2h10.8V16"/>',
    picker: '<path d="M3 15l.9-3 7.2-7.2 3 3-7.2 7.2L3 15z"/><path d="M10.4 3.6l3 3"/>',
    brush: '<path d="M14.4 2.6c-2.1 0-6.1 4.2-7.7 6.7l2.1 2.1c2.5-1.6 6.7-5.6 6.7-7.7 0-.6-.5-1.1-1.1-1.1z"/><path d="M6.2 10.2c-1.9.4-3.1 2.1-3.1 4.2 1.7.4 3.7.1 5.1-1.4"/>',
    pencil: '<path d="M12.2 2.2 15.8 5.8 6.6 15H3v-3.6z"/><path d="M10.4 4 14 7.6"/>',
    eraser: '<path d="M7.8 15.2 2.6 10 9.8 2.8 15 8l-7.2 7.2z"/><path d="M2.8 15.2h11"/>',
    clone: '<path d="M10.4 2.6h3.2v3.2h-3.2z"/><path d="M9.2 5.8h5.6v6.2H9.2z"/><path d="M3.2 9.2h5.6v6.2H3.2z"/>',
    smudge: '<path d="M2.8 13.2c2-2 4 0 6-2s4 0 6-2"/><path d="M2.8 8.4c2-2 4 0 6-2s4 0 6-2"/>',
    blur: '<path d="M9 2.2c2.8 3.8 4.8 5.8 4.8 8A4.8 4.8 0 0 1 9 15a4.8 4.8 0 0 1-4.8-4.8c0-2.2 2-4.2 4.8-8z"/>',
    dodge: '<circle cx="9" cy="9" r="3.8"/><path d="M9 1.4v2M9 14.6v2M1.4 9h2M14.6 9h2M3.6 3.6l1.4 1.4M13 13l1.4 1.4M3.6 14.4 5 13M13 5l1.4-1.4"/>',
    burn: '<path d="M9 2.4c1 3 4.1 4.2 4.1 8.2A4.1 4.1 0 0 1 9 14.7a4.1 4.1 0 0 1-4.1-4.1c0-2 1.8-3.2 2.1-5.1"/>',
    gradient: '<rect x="2.4" y="2.4" width="13.2" height="13.2"/><path d="M2.4 12.4h13.2M2.4 9.4h13.2M2.4 6.4h13.2" opacity=".45"/>',
    bucket: '<path d="M7 2.2 14 9.2l-6 6L1 8.2z"/><path d="M3 9.2h8.4"/><path d="M14.2 11.4c.9 1.3 1.5 2.2 1.5 2.8a1.5 1.5 0 0 1-3 0c0-.6.6-1.5 1.5-2.8z"/>',
    text: '<path d="M3 4h12M9 4v11M6 15h6"/>',
    shape: '<rect x="2.4" y="5.4" width="9" height="9"/><circle cx="12.2" cy="6" r="2.9"/>',
    hand: '<path d="M6 9.2V4.6a1.2 1.2 0 0 1 2.4 0v4.2"/><path d="M8.4 8.8V3.9a1.2 1.2 0 0 1 2.4 0v4.9"/><path d="M10.8 8.8V5a1.2 1.2 0 0 1 2.4 0v5"/><path d="M13.2 9.8V8a1.2 1.2 0 0 1 2.4 0v4a4 4 0 0 1-4 4H9a5 5 0 0 1-4-2L3 11.2"/>',
    zoom: '<circle cx="8" cy="8" r="5"/><path d="M12 12l4.2 4.2M6 8h4M8 6v4"/>'
  };
  const KEYS = { move: 'V', marquee: 'M', lasso: 'L', poly: 'L', pen: 'P', wand: 'W', crop: 'C', picker: 'I', brush: 'B', pencil: 'N', eraser: 'E', clone: 'S', smudge: 'R', blur: 'J', dodge: 'O', burn: 'O', gradient: 'G', bucket: 'K', text: 'T', shape: 'U', hand: 'H', zoom: 'Z' };
  const TOOL_ORDER = ['move', 'marquee', 'lasso', 'poly', 'pen', 'wand', 'crop', 'picker', 'brush', 'pencil', 'eraser', 'clone', 'smudge', 'blur', 'dodge', 'burn', 'gradient', 'bucket', 'text', 'shape', 'hand', 'zoom'];
  const SEP_AFTER = { crop: 1, burn: 1, text: 1 };
  const HINTS = {
    move: '拖动移动当前图层内容',
    marquee: '拖出矩形选区 · Shift 加选 / Alt 减选',
    lasso: '按住拖动自由套索',
    poly: '逐点点击围出多边形，双击或 Enter 闭合',
    pen: '点击加点 · 拖动拉出曲线手柄 · Enter 完成路径',
    wand: '点击相似颜色区域生成选区',
    crop: '拖出裁剪框，Enter 应用',
    picker: '点击画布吸取颜色到前景色',
    brush: '按住拖动绘制 · [ ] 调笔刷大小',
    pencil: '硬边绘制',
    eraser: '擦除为透明',
    clone: 'Alt + 点击取样，再拖动仿制',
    smudge: '拖动涂抹像素',
    blur: '拖动局部模糊',
    dodge: '拖动提亮',
    burn: '拖动压暗',
    gradient: '从起点拖到终点填充渐变',
    bucket: '点击填充相近颜色',
    text: '在画布上点击放置文字',
    shape: '拖动绘制形状',
    hand: '拖动平移画布 · 空格临时抓手',
    zoom: '点击放大 · Alt 点击缩小'
  };

  let spaceDown = false, pan = null, openMenu = null, dragId = null;
  let W = 0, H = 0, DPR = 1, dirtyThumbs = false, textSnap = null, tfPrevTool = 'brush';

  /* ============================ 工具栏 ============================ */
  function buildTools() {
    const rail = $('#toolrail');
    rail.innerHTML = '';
    TOOL_ORDER.forEach((k) => {
      const b = mk('button', 'tool');
      b.type = 'button';
      b.dataset.tool = k;
      b.title = (P.TOOLS[k] || k) + (KEYS[k] ? ' (' + KEYS[k] + ')' : '');
      b.innerHTML = '<svg viewBox="0 0 18 18">' + (ICON[k] || '') + '</svg>' + (KEYS[k] && k !== 'burn' ? '<span class="key">' + KEYS[k] + '</span>' : '');
      b.addEventListener('click', () => useTool(k));
      rail.appendChild(b);
      if (SEP_AFTER[k]) rail.appendChild(mk('div', 'tool-sep'));
    });
  }
  function useTool(k) {
    if (P.tf) endTransform(false);
    P.setTool(k);
  }
  function setActiveToolUI() {
    $$('#toolrail .tool').forEach((b) => b.classList.toggle('active', b.dataset.tool === S.tool));
  }
  function setCursor() {
    let c = 'default';
    if (pan || spaceDown || S.tool === 'hand') c = 'hand';
    else if (S.tool === 'zoom') c = 'zoom';
    else if (S.tool === 'transform' || S.tool === 'move') c = 'move';
    else if (['brush', 'pencil', 'eraser', 'clone', 'smudge', 'blur', 'dodge', 'burn'].indexOf(S.tool) >= 0) c = 'none';
    else if (['marquee', 'lasso', 'poly', 'wand', 'crop', 'pen'].indexOf(S.tool) >= 0) c = 'cross';
    else if (S.tool === 'text') c = 'text';
    $('#view').dataset.cursor = c;
  }

  /* ============================ 工具选项栏 ============================ */
  let optsKey = '';
  function maybeRefreshOptions() {
    const d = D(), a = d && d.active();
    const key = [P.tf ? 'tf' : S.tool, d ? d.id : '', a ? a.id : '', a ? a.type : ''].join('|');
    if (key !== optsKey) buildOptions();
  }
  function rangeOpt(label, key, min, max, step) {
    const w = mk('span', 'opt');
    w.innerHTML = '<label>' + label + '</label><input type="range" min="' + min + '" max="' + max + '" step="' + (step || 1) + '" data-opt="' + key + '"><span class="val" data-val="' + key + '"></span>';
    const inp = w.querySelector('input'), val = w.querySelector('.val');
    inp.value = P.opts[key];
    val.textContent = fmt(P.opts[key]);
    inp.addEventListener('input', () => { const v = +inp.value; P.opts[key] = v; val.textContent = fmt(v); syncQuick(key, v); });
    return w;
  }
  function checkOpt(label, key) {
    const w = mk('label', 'opt inline');
    w.innerHTML = '<input type="checkbox" data-opt="' + key + '"> ' + label;
    const inp = w.querySelector('input');
    inp.checked = !!P.opts[key];
    inp.addEventListener('change', () => { P.opts[key] = inp.checked; });
    return w;
  }
  function selOpt(label, key, options) {
    const w = mk('span', 'opt');
    w.innerHTML = '<label>' + label + '</label><select></select>';
    const sel = w.querySelector('select');
    options.forEach((o) => { const op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; sel.appendChild(op); });
    sel.value = P.opts[key];
    sel.addEventListener('change', () => { P.opts[key] = sel.value; });
    return w;
  }
  function btnOpt(label, fn, cls) {
    const b = mk('button', cls || 'ghost', label);
    b.type = 'button';
    b.addEventListener('click', (e) => { e.preventDefault(); fn(); });
    return b;
  }
  function hintOpt(t) {
    const s = mk('span', 'opt');
    s.innerHTML = '<span class="hint">' + t + '</span>';
    return s;
  }
  function selModeGroup() {
    const g = mk('span', 'opt');
    g.innerHTML = '<label>选区</label>';
    const box = mk('span', 'opt');
    box.style.gap = '3px';
    [['new', '新建'], ['add', '加选'], ['subtract', '减选'], ['intersect', '交集']].forEach(([v, t]) => {
      const b = mk('button', 'ghost', t);
      b.type = 'button';
      b.style.padding = '2px 5px';
      b.dataset.mode = v;
      b.addEventListener('click', () => {
        P.opts.selMode = v;
        $$('#optionsbar [data-mode]').forEach((x) => x.classList.toggle('primary', x.dataset.mode === v));
      });
      if (P.opts.selMode === v) b.classList.add('primary');
      box.appendChild(b);
    });
    g.appendChild(box);
    return g;
  }
  function fontOptions() {
    return [
      ['"Microsoft YaHei","PingFang SC",sans-serif', '微软雅黑'],
      ['"SimHei","Heiti SC",sans-serif', '黑体'],
      ['"SimSun","Songti SC",serif', '宋体'],
      ['"KaiTi","Kaiti SC",serif', '楷体'],
      ['"Source Han Sans SC","Noto Sans SC",sans-serif', '思源黑体'],
      ['Arial,Helvetica,sans-serif', 'Arial'],
      ['"Times New Roman",Times,serif', 'Times'],
      ['Impact,Charcoal,sans-serif', 'Impact'],
      ['Georgia,serif', 'Georgia'],
      ['monospace', '等宽']
    ];
  }
  function buildOptions() {
    const bar = $('#optionsbar');
    bar.innerHTML = '';
    const d = D();
    const t = P.tf ? 'transform' : S.tool;
    const name = t === 'transform' ? '自由变换' : (P.TOOLS[t] || t);
    const add = (n) => { if (n) bar.appendChild(n); };
    const sep = () => bar.appendChild(mk('div', 'opt-sep'));
    add(mk('span', 'tname', name));
    sep();
    optsKey = [P.tf ? 'tf' : S.tool, d ? d.id : '', d && d.active() ? d.active().id : '', d && d.active() ? d.active().type : ''].join('|');

    switch (t) {
      case 'move':
        add(hintOpt('拖动移动当前图层内容'));
        add(btnOpt('自由变换', () => startTransform()));
        break;
      case 'marquee':
      case 'lasso':
      case 'poly':
        add(selModeGroup());
        add(rangeOpt('羽化', 'feather', 0, 100, 1));
        if (t === 'poly') add(hintOpt('双击 / Enter 闭合'));
        break;
      case 'wand':
        add(selModeGroup());
        add(rangeOpt('容差', 'tolerance', 0, 255, 1));
        add(checkOpt('连续', 'contiguous'));
        add(checkOpt('所有图层', 'sampleAll'));
        add(rangeOpt('羽化', 'feather', 0, 100, 1));
        break;
      case 'crop':
        add(selOpt('比例', 'ratio', [['free', '自由'], ['1:1', '1:1'], ['4:3', '4:3'], ['3:4', '3:4'], ['16:9', '16:9'], ['9:16', '9:16'], ['3:2', '3:2'], ['2:3', '2:3'], ['5:4', '5:4']]));
        add(btnOpt('应用裁剪', () => { const dd = D(); if (dd && P.commitCrop(dd)) { done(dd); } }, 'primary'));
        add(btnOpt('取消', () => { P.crop = null; P.cancel(); }));
        add(hintOpt('拖出裁剪框，Enter 应用'));
        break;
      case 'picker':
        add(hintOpt('点击画布吸取颜色到前景色'));
        break;
      case 'brush':
      case 'pencil':
      case 'eraser':
      case 'clone':
        add(rangeOpt('大小', 'size', 1, 500, 1));
        if (t !== 'eraser') add(rangeOpt('硬度', 'hardness', 0, 100, 1));
        add(rangeOpt('不透明度', 'opacity', 1, 100, 1));
        add(rangeOpt('流量', 'flow', 1, 100, 1));
        add(rangeOpt('间距', 'spacing', 1, 100, 1));
        if (t === 'clone') {
          sep();
          add(hintOpt(P.source ? '已取样 ' + Math.round(P.source.x) + ',' + Math.round(P.source.y) : 'Alt + 点击取样'));
          add(btnOpt('清除取样', () => { P.source = null; toast('已清除克隆取样'); }));
        }
        break;
      case 'smudge':
      case 'blur':
      case 'dodge':
      case 'burn':
        add(rangeOpt('大小', 'size', 1, 500, 1));
        add(rangeOpt('强度', 'flow', 1, 100, 1));
        add(rangeOpt('间距', 'spacing', 1, 100, 1));
        break;
      case 'gradient':
        add(selOpt('类型', 'gradientType', [['linear', '线性'], ['radial', '径向']]));
        add(selOpt('颜色', 'gradientStyle', [['fg', '前景 → 透明'], ['fg-bg', '前景 → 背景'], ['rainbow', '彩虹']]));
        add(hintOpt('从起点拖到终点'));
        break;
      case 'bucket':
        add(rangeOpt('容差', 'tolerance', 0, 255, 1));
        add(checkOpt('连续', 'contiguous'));
        add(checkOpt('所有图层', 'sampleAll'));
        break;
      case 'pen':
        add(hintOpt(P.pen ? '拖锚点/手柄调整 · 点首点闭合 · Enter 完成 · Esc 取消' : '点击加点 · 按住拖动拉出贝塞尔手柄 · Enter 完成'));
        add(btnOpt('完成路径', () => { const dd = D(); if (dd) P.finishPen(dd); }, 'primary'));
        add(btnOpt('取消', () => { P.cancelPen(); buildOptions(); }));
        break;
      case 'text':
        textOptions(bar, add, sep, d);
        break;
      case 'shape':
        add(selOpt('形状', 'shape', [['rect', '矩形'], ['ellipse', '椭圆'], ['line', '直线'], ['triangle', '三角形'], ['star', '星形']]));
        add(checkOpt('填充', 'fill'));
        add(checkOpt('描边', 'stroke'));
        add(rangeOpt('描边宽', 'strokeWidth', 1, 40, 1));
        break;
      case 'hand':
        add(hintOpt('拖动平移画布'));
        add(btnOpt('适合窗口', () => { const dd = D(); if (dd) { fitDoc(dd); dd._fitted = true; } }));
        break;
      case 'zoom':
        add(hintOpt('点击放大 · Alt 点击缩小'));
        add(btnOpt('适合窗口', () => { const dd = D(); if (dd) { fitDoc(dd); dd._fitted = true; } }));
        add(btnOpt('100%', () => { const dd = D(); if (dd) { dd.zoom = 1; centerDoc(dd); updateStatus(); } }));
        break;
      case 'transform':
        add(hintOpt('拖动移动 · 拖角缩放 · 上方圆点旋转'));
        add(btnOpt('应用', () => endTransform(true), 'primary'));
        add(btnOpt('取消', () => endTransform(false)));
        break;
      default:
        add(hintOpt('选择左侧工具开始'));
    }
    $('#stageHint').textContent = HINTS[S.tool] || '';
    setActiveToolUI();
    setCursor();
  }

  function textOptions(bar, add, sep, d) {
    const l = d && d.active() && d.active().type === 'text' ? d.active() : null;
    const f = l ? l.text : P.opts.font;
    const setF = (k, v) => { applyText(l, () => { f[k] = v; }); };
    const fam = mk('span', 'opt');
    fam.innerHTML = '<label>字体</label><select></select>';
    const sel = fam.querySelector('select');
    const list = fontOptions();
    if (!list.some((x) => x[0] === f.family)) list.unshift([f.family, '当前字体']);
    list.forEach((x) => { const o = document.createElement('option'); o.value = x[0]; o.textContent = x[1]; sel.appendChild(o); });
    sel.value = f.family;
    sel.addEventListener('change', () => setF('family', sel.value));
    add(fam);
    add(textRange('字号', f.size, (v) => setF('size', v), 8, 400));
    const col = mk('span', 'opt');
    col.innerHTML = '<label>颜色</label><input type="color">';
    const ci = col.querySelector('input');
    ci.value = hexOnly(f.color);
    ci.addEventListener('input', () => setF('color', ci.value));
    add(col);
    const style = mk('span', 'opt');
    style.style.gap = '3px';
    [['B', 'weight', 700, 400], ['I', 'italic', true, false], ['U', 'underline', true, false]].forEach(([lb, key, on, off]) => {
      const cur = key === 'weight' ? f.weight >= 700 : !!f[key];
      const b = mk('button', 'ghost', lb);
      b.type = 'button';
      b.style.cssText = 'width:22px;padding:0;font-weight:700' + (key !== 'weight' ? ';font-style:italic' : '');
      if (cur) b.classList.add('primary');
      b.addEventListener('click', () => { setF(key, cur ? off : on); b.classList.toggle('primary', !cur); });
      style.appendChild(b);
    });
    add(style);
    const al = mk('span', 'opt');
    al.innerHTML = '<label>对齐</label><select><option value="left">左</option><option value="center">中</option><option value="right">右</option></select>';
    al.querySelector('select').value = f.align || 'left';
    al.querySelector('select').addEventListener('change', (e) => setF('align', e.target.value));
    add(al);
    const mode = l ? (l.text.mode || 'point') : (P.opts.textMode || 'point');
    const md = mk('span', 'opt');
    md.innerHTML = '<label>类型</label><select><option value="point">点文字</option><option value="paragraph">段落文字</option><option value="path">路径文字</option></select>';
    const msel = md.querySelector('select');
    msel.value = mode;
    msel.addEventListener('change', () => {
      const v = msel.value;
      P.opts.textMode = v;
      if (!l) { A.bus.emit('tool', 'text'); return; }
      applyText(l, () => {
        l.text.mode = v;
        if (v === 'paragraph' && !l.text._boxSet) fitParagraphBox(l);
        if (v === 'path' && (!Array.isArray(l.text.path) || l.text.path.length < 2)) ensureTextPath(l);
      });
      commitText(l);
      A.bus.emit('layers', D());
      A.bus.emit('tool', 'text');
    });
    add(md);
    if (mode === 'paragraph') {
      const dim = mk('span', 'opt');
      dim.innerHTML = '<label>文本框</label><input type="number" style="width:56px" title="宽"><span style="color:#6d7f96">×</span><input type="number" style="width:56px" title="高">';
      const [wi, hi] = dim.querySelectorAll('input');
      wi.value = Math.round((l ? l.text.boxW : 360) || 360);
      hi.value = Math.round((l ? l.text.boxH : 220) || 220);
      const applyBox = () => {
        if (!l) return;
        applyText(l, () => { l.text.boxW = Math.max(24, +wi.value || 360); l.text.boxH = Math.max(20, +hi.value || 220); l.text._boxSet = true; });
        commitText(l);
      };
      wi.addEventListener('change', applyBox);
      hi.addEventListener('change', applyBox);
      add(dim);
    }
    if (mode === 'path') {
      const po = mk('span', 'opt');
      po.innerHTML = '<label>起点</label><input type="number" style="width:56px"><label style="margin-left:6px">基线</label><input type="number" style="width:52px">';
      const [oi, si] = po.querySelectorAll('input');
      oi.value = Math.round((l ? l.text.pathOffset : 0) || 0);
      si.value = Math.round((l ? l.text.pathShift : 0) || 0);
      const applyPath = () => {
        if (!l) return;
        applyText(l, () => { l.text.pathOffset = +oi.value || 0; l.text.pathShift = +si.value || 0; });
        commitText(l);
      };
      oi.addEventListener('change', applyPath);
      si.addEventListener('change', applyPath);
      add(po);
      const repathBtn = btnOpt('重绘路径', () => {
        if (!l) return;
        P.opts.pathLayer = l.id;
        A.bus.emit('toast', '在画布上拖出新的路径，松手即更新', 'ok');
      });
      repathBtn.title = '拖节点移动 · Alt 点击线段加点 · 双击节点删点';
      add(repathBtn);
    }
    if (l) {
      sep();
      const ti = mk('span', 'opt');
      ti.innerHTML = '<label>内容</label><input type="text" id="textValue" style="width:220px">';
      const inp = ti.querySelector('input');
      inp.value = l.text.value || '';
      inp.addEventListener('focus', () => { if (!textSnap) textSnap = U.clone(l.text); });
      inp.addEventListener('input', () => applyText(l, () => { l.text.value = inp.value; }));
      inp.addEventListener('change', () => commitText(l));
      ti.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commitText(l); inp.blur(); } });
      add(ti);
      add(btnOpt('多行…', () => multilineText(l)));
      add(btnOpt('提交', () => commitText(l)));
    } else {
      sep();
      add(hintOpt('在画布上点击放置文字'));
    }
  }
  /* 把点文字/路径文字转成段落文字时，按当前渲染结果量出文本框，避免被默认框裁掉 */
  function fitParagraphBox(l) {
    const t = l.text;
    t.mode = 'point';
    l.renderText();
    const ctx = l.ctx;
    const inline = String(t.value == null ? '' : t.value).split('\n');
    const spacing = +t.letterSpacing || 0;
    let wide = 0;
    inline.forEach((s) => { wide = Math.max(wide, ctx.measureText(s).width + spacing * Math.max(0, Array.from(s).length - 1)); });
    t.mode = 'paragraph';
    t._boxSet = true;
    const b = U.alphaBounds(l.canvas);
    const size = t.size || 48;
    const pad = Math.max(8, Math.round(size * 0.16));
    const lh = size * (t.lineHeight || 1.25);
    const lines = inline.length || 1;
    t.boxW = Math.max(24, Math.ceil(wide + pad * 2 + 2));
    t.boxH = Math.max(Math.ceil(lh * lines + pad), Math.ceil(((b && b.h) || size) + pad));
    const align = t.align === 'center' ? 'center' : (t.align === 'right' ? 'right' : 'left');
    const cx = b ? b.x + b.w / 2 : (t.x || 0);
    const left = b ? b.x : (t.x || 0);
    const right = b ? b.x + b.w : (t.x || 0);
    t.y = (b ? b.y : (t.y || 0)) - pad * 0.42;
    if (align === 'center') t.x = cx - t.boxW / 2;
    else if (align === 'right') t.x = right - t.boxW;
    else t.x = left - pad;
  }
  /* 转成路径文字但还没有路径时，先给一条与当前文字基线等长的水平路径 */
  function ensureTextPath(l) {
    const t = l.text;
    const mode = t.mode;
    t.mode = 'point';
    l.renderText();
    const b = U.alphaBounds(l.canvas);
    t.mode = 'path';
    const size = t.size || 48;
    const x0 = b ? b.x : (t.x || 0);
    const y0 = (b ? b.y + b.h : (t.y || 0) + size) - size * 0.06;
    const w = b ? Math.max(24, b.w) : Math.max(120, String(t.value || '').length * size * 0.6);
    t.path = [{ x: x0, y: y0 }, { x: x0 + w, y: y0 }];
    t.x = t.path[0].x; t.y = t.path[0].y;
    if (t.pathOffset == null) t.pathOffset = 0;
    if (t.pathShift == null) t.pathShift = 0;
    if (!t.align) t.align = 'left';
    void mode;
  }
  function textRange(label, value, onChange, min, max) {
    const w = mk('span', 'opt');
    w.innerHTML = '<label>' + label + '</label><input type="range" min="' + min + '" max="' + max + '" step="1"><span class="val"></span>';
    const inp = w.querySelector('input'), val = w.querySelector('.val');
    inp.value = Math.round(value || 64);
    val.textContent = inp.value;
    inp.addEventListener('input', () => { val.textContent = inp.value; onChange(+inp.value); });
    return w;
  }
  function hexOnly(c) {
    const m = /^#([0-9a-f]{6})$/i.exec(String(c || ''));
    return m ? '#' + m[1] : '#ffffff';
  }
  function applyText(l, fn) {
    if (!l) { fn(); return; }
    if (!textSnap) textSnap = U.clone(l.text);
    fn();
    l.renderText();
    l.name = '文字：' + String(l.text.value || '').slice(0, 10);
    l.markDirty();
    const d = D();
    if (d) d.invalidate();
    dirtyThumbs = true;
  }
  function commitText(l) {
    if (!l || !textSnap) return;
    const before = textSnap, after = U.clone(l.text);
    textSnap = null;
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    const d = D();
    if (!d) return;
    d.history.push('编辑文字', () => { Object.assign(l.text, before); l.renderText(); l.markDirty(); d.invalidate(); A.bus.emit('layers', d); },
      () => { Object.assign(l.text, after); l.renderText(); l.markDirty(); d.invalidate(); A.bus.emit('layers', d); });
    A.bus.emit('layers', d);
  }
  function multilineText(l) {
    const body = mk('div', 'form');
    const ta = mk('textarea');
    ta.value = l.text.value || '';
    ta.style.cssText = 'grid-column:1/-1;width:100%;height:140px;resize:vertical';
    body.appendChild(ta);
    askDialog('编辑文字', body, [{ label: '取消' }, { label: '确定', primary: true, onClick: () => { applyText(l, () => { l.text.value = ta.value; }); commitText(l); } }]);
  }
  function syncQuick(key, val) {
    const map = { size: ['#qSize', '#qSizeV'], hardness: ['#qHard', '#qHardV'] };
    if (map[key]) {
      const inp = $(map[key][0]), out = $(map[key][1]);
      if (inp) inp.value = val;
      if (out) out.textContent = fmt(val);
    }
    $$('#optionsbar [data-opt="' + key + '"]').forEach((inp) => { if (inp.type === 'range') inp.value = val; });
    $$('#optionsbar .val[data-val="' + key + '"]').forEach((e) => { e.textContent = fmt(val); });
  }

  /* ============================ 菜单 ============================ */
  const MENUS = [
    {
      name: '文件', items: [
        { t: '新建…', sc: 'Ctrl+N', cmd: 'file.new' },
        { t: '打开图片…', sc: 'Ctrl+O', cmd: 'file.open' },
        { t: '导入 PSD（栅格合成图）…', cmd: 'file.importPsd' },
        { t: '导入 PSD（保留图层）…', cmd: 'file.importPsdLayers' },
        { t: '载入示例作品', cmd: 'file.sample' },
        { sep: 1 },
        { t: '打开工程…', cmd: 'file.openProj' },
        { t: '保存工程', cmd: 'file.saveProj' },
        { sep: 1 },
        { t: '导出 PNG', sc: 'Ctrl+S', cmd: 'file.export' },
        { t: '导出 JPG / WebP…', sc: 'Ctrl+Shift+S', cmd: 'file.exportAs' },
        { sep: 1 },
        { t: '关闭当前文档', sc: 'Ctrl+W', cmd: 'file.close' },
        { sep: 1 },
        { t: '恢复上次自动保存…', cmd: 'file.restoreAuto' }
      ]
    },
    {
      name: '编辑', items: [
        { t: '撤销', sc: 'Ctrl+Z', cmd: 'edit.undo' },
        { t: '重做', sc: 'Ctrl+Y', cmd: 'edit.redo' },
        { sep: 1 },
        { t: '剪切', sc: 'Ctrl+X', cmd: 'edit.cut' },
        { t: '复制', sc: 'Ctrl+C', cmd: 'edit.copy' },
        { t: '合并复制', sc: 'Ctrl+Shift+C', cmd: 'edit.copyMerged' },
        { t: '粘贴', sc: 'Ctrl+V', cmd: 'edit.paste' },
        { t: '清除', sc: 'Delete', cmd: 'edit.clear' },
        { sep: 1 },
        { t: '填充前景色', sc: 'Alt+Del', cmd: 'edit.fillFg' },
        { t: '填充背景色', sc: 'Ctrl+Del', cmd: 'edit.fillBg' },
        { sep: 1 },
        { t: '自由变换', sc: 'Ctrl+T', cmd: 'edit.transform' },
        { sep: 1 },
        { t: '首选项…', sc: 'Ctrl+,', cmd: 'edit.prefs' }
      ]
    },
    {
      name: '图像', items: [
        { t: '图像大小…', cmd: 'image.size' },
        { t: '画布大小…', cmd: 'image.canvasSize' },
        { sep: 1 },
        { t: '顺时针旋转 90°', cmd: 'image.rotate90' },
        { t: '逆时针旋转 90°', cmd: 'image.rotate-90' },
        { t: '旋转 180°', cmd: 'image.rotate180' },
        { sep: 1 },
        { t: '水平翻转图层', cmd: 'image.flipH' },
        { t: '垂直翻转图层', cmd: 'image.flipV' },
        { sep: 1 },
        { t: '裁剪到选区', cmd: 'image.cropSel' },
        { t: '裁掉透明边', cmd: 'image.trim' },
        { sep: 1 },
        { t: '精度模式：8 / 16 / 32 位', cmd: 'image.precision' },
        { t: '浮点合成（16 种混合）', cmd: 'image.float' }
      ]
    },
    {
      name: '图层', items: [
        { t: '新建图层', sc: 'Ctrl+Shift+N', cmd: 'layer.new' },
        { t: '复制图层', sc: 'Ctrl+J', cmd: 'layer.dup' },
        { t: '删除图层', cmd: 'layer.del' },
        { sep: 1 },
        { t: '添加 / 编辑蒙版', cmd: 'layer.mask' },
        { t: '图层样式（投影 / 发光 / 描边）…', cmd: 'layer.style' },
        { t: '拷贝图层样式', cmd: 'layer.copyStyle' },
        { t: '粘贴图层样式', cmd: 'layer.pasteStyle' },
        { t: '替换智能对象内容…', cmd: 'layer.replaceSmart' },
        { t: '新建调整图层…', cmd: 'layer.adjust' },
        { t: '亮度/对比度调整图层', cmd: 'adjust.brightness' },
        { t: '曲线调整图层', cmd: 'adjust.curves' },
        { t: '色相/饱和度调整图层', cmd: 'adjust.hue' },
        { sep: 1 },
        { t: '向下合并', sc: 'Ctrl+E', cmd: 'layer.merge' },
        { t: '合并可见图层', sc: 'Ctrl+Shift+E', cmd: 'layer.mergeVisible' },
        { t: '盖印可见图层', sc: 'Ctrl+Alt+Shift+E', cmd: 'layer.stamp' },
        { t: '拼合图像', cmd: 'layer.flatten' },
        { sep: 1 },
        { t: '栅格化文字', cmd: 'layer.rasterize' }
      ]
    },
    {
      name: '选择', items: [
        { t: '全选', sc: 'Ctrl+A', cmd: 'select.all' },
        { t: '取消选择', sc: 'Ctrl+D', cmd: 'select.none' },
        { t: '反选', sc: 'Ctrl+Shift+I', cmd: 'select.invert' },
        { sep: 1 },
        { t: '羽化…', sc: 'Shift+F6', cmd: 'select.feather' },
        { t: '扩展…', cmd: 'select.grow' },
        { t: '收缩…', cmd: 'select.shrink' }
      ]
    },
    {
      name: '滤镜', items: (function () {
        const items = [{ grp: '调整' }];
        Object.keys(AD.defs).forEach((k) => items.push({ t: AD.defs[k].name, cmd: 'adjust.' + k }));
        items.push({ sep: 1 }, { grp: '滤镜' });
        Object.keys(AD.filters).forEach((k) => items.push({ t: AD.filters[k].name, cmd: 'filter.' + k }));
        items.push({ sep: 1 }, { t: '一键增强（自动色阶 + 自然饱和）', cmd: 'filter.auto' });
        return items;
      })()
    },
    {
      name: '功能', items: [
        { t: '功能中心', cmd: 'extras.center' },
        { sep: 1 },
        { t: '证件照制作', cmd: 'extras.idphoto' },
        { t: '九宫格切图', cmd: 'extras.grid' },
        { t: '长图拼接', cmd: 'extras.long' },
        { t: '批量水印', cmd: 'extras.batch' },
        { t: '智能抠图', cmd: 'extras.cutout' },
        { t: '电商白底图', cmd: 'extras.white' },
        { t: '压缩到指定大小', cmd: 'extras.compress' },
        { t: '社交尺寸模板', cmd: 'extras.social' },
        { t: '2× 无损放大', cmd: 'extras.upscale' },
        { t: '圆角图标', cmd: 'extras.round' },
        { t: '动作与批处理', cmd: 'extras.actions' },
        { t: '脚本与插件', cmd: 'extras.scripts' },
        { sep: 1 },
        { t: '一键增强', cmd: 'extras.enhance' }
      ]
    },
    {
      name: '视图', items: [
        { t: '放大', sc: 'Ctrl++', cmd: 'view.zoomIn' },
        { t: '缩小', sc: 'Ctrl+-', cmd: 'view.zoomOut' },
        { t: '适合窗口', sc: 'Ctrl+0', cmd: 'view.fit' },
        { t: '实际像素', sc: 'Ctrl+1', cmd: 'view.100' },
        { sep: 1 },
        { t: '居中显示', cmd: 'view.center' },
        { sep: 1 },
        { t: '网格', sc: "Ctrl+'", cmd: 'view.grid' },
        { t: 'CMYK 软打样（预览）', cmd: 'view.softProof' },
        { t: 'ICC 配置与打样纸张…', cmd: 'view.proof' },
        { t: '标尺', sc: 'Ctrl+R', cmd: 'view.rulers' },
        { t: '命令面板…', sc: 'Ctrl+K', cmd: 'view.palette' },
        { t: '切换外观（深色 / 浅色 / 自动）', cmd: 'view.theme' }
      ]
    },
    {
      name: '帮助', items: [
        { t: '新手引导（三分钟上手）', cmd: 'help.welcome' },
        { t: '功能中心', cmd: 'extras.center' },
        { t: '快捷键一览', cmd: 'help.shortcuts' },
        { t: '检查更新…', cmd: 'help.update' },
        { t: '关于 Aurora', cmd: 'help.about' },
        { t: '载入示例作品', cmd: 'file.sample' }
      ]
    }
  ];
  function buildMenus() {
    const nav = $('#menus');
    nav.innerHTML = '';
    MENUS.forEach((m, i) => {
      const menu = mk('div', 'menu');
      const btn = mk('button', null, m.name);
      btn.type = 'button';
      const dd = mk('div', 'dropdown');
      m.items.forEach((it) => {
        if (it.sep) { dd.appendChild(mk('div', 'sep')); return; }
        if (it.grp) { dd.appendChild(mk('div', 'grp', it.grp)); return; }
        const mi = mk('div', 'mi');
        mi.innerHTML = '<span>' + esc(it.t) + '</span>' + (it.sc ? '<span class="sc">' + it.sc + '</span>' : '');
        mi.dataset.cmd = it.cmd || '';
        dd.appendChild(mi);
      });
      dd.addEventListener('click', (e) => {
        e.stopPropagation();
        const mi = e.target.closest('.mi');
        if (!mi) return;
        closeMenu();
        if (mi.dataset.cmd) run(mi.dataset.cmd);
      });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        // 悬停切换到本菜单后再点击，不应把刚打开的菜单又关掉
        if (openMenu === i && menu.dataset.hoverOpen === '1') { delete menu.dataset.hoverOpen; return; }
        openMenu === i ? closeMenu() : openMenuAt(i);
      });
      btn.addEventListener('mouseenter', () => {
        if (openMenu !== null && openMenu !== i) { menu.dataset.hoverOpen = '1'; openMenuAt(i); }
      });
      menu.append(btn, dd);
      nav.appendChild(menu);
    });
  }
  function openMenuAt(i) {
    closeMenu();
    const menu = $$('#menus .menu')[i];
    if (!menu) return;
    const btn = menu.querySelector('button'), dd = menu.querySelector('.dropdown');
    const r = btn.getBoundingClientRect();
    menu.classList.add('open');
    openMenu = i;
    const w = dd.offsetWidth || 224;
    dd.style.left = Math.min(r.left, Math.max(4, window.innerWidth - w - 8)) + 'px';
    dd.style.top = r.bottom + 'px';
  }
  function closeMenu() {
    $$('#menus .menu.open').forEach((m) => m.classList.remove('open'));
    openMenu = null;
  }

  /* ============================ 弹窗 ============================ */
  function askDialog(title, body, buttons, opts) {
    opts = opts || {};
    const m = mk('div', 'modal');
    const dlg = mk('div', 'dialog');
    const head = mk('div', 'dlg-head');
    head.innerHTML = '<span>' + esc(title) + '</span><span class="x">✕</span>';
    const bodyEl = mk('div', 'dlg-body');
    if (body) bodyEl.appendChild(typeof body === 'string' ? mk('div', null, body) : body);
    const foot = mk('div', 'dlg-foot');
    const api = {};
    const close = () => { m.remove(); if (opts.onClose) opts.onClose(); };
    api.close = close;
    api.body = bodyEl;
    api.foot = foot;
    head.querySelector('.x').addEventListener('click', close);
    if (!opts.sticky) m.addEventListener('click', (e) => { if (e.target === m) close(); });
    (buttons || [{ label: '关闭' }]).forEach((b) => {
      const btn = mk('button', b.primary ? 'primary' : (b.ghost ? 'ghost' : ''), b.label);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        if (b.onClick) { const r = b.onClick(api); if (r === false) return; }
        close();
      });
      foot.appendChild(btn);
    });
    dlg.append(head, bodyEl, foot);
    m.appendChild(dlg);
    $('#modals').appendChild(m);
    return api;
  }
  function numberDialog(title, label, def, min, max, onOk) {
    const body = mk('div', 'form');
    body.innerHTML = '<label>' + esc(label) + '</label><input type="number" id="numInput" value="' + def + '" min="' + min + '" max="' + max + '">';
    askDialog(title, body, [{ label: '取消' }, {
      label: '确定', primary: true, onClick: () => {
        const v = +$('#numInput').value;
        if (!isFinite(v)) return false;
        onOk(clamp(v, min, max));
      }
    }]);
    setTimeout(() => { const i = $('#numInput'); if (i) { i.focus(); i.select(); } }, 30);
  }
  function confirmDialog(title, msg, onOk) {
    const body = mk('div', 'hint', msg);
    body.style.fontSize = '12px';
    body.style.lineHeight = '1.7';
    askDialog(title, body, [{ label: '取消' }, { label: '确定', primary: true, onClick: onOk }]);
  }

  const PRESETS = [
    { g: '印刷 / 办公', n: 'A4 印刷 300dpi', w: 2480, h: 3508, dpi: 300 },
    { g: '印刷 / 办公', n: 'A5 印刷 300dpi', w: 1748, h: 2480, dpi: 300 },
    { g: '印刷 / 办公', n: '名片 90×54mm', w: 1063, h: 638, dpi: 300 },
    { g: '印刷 / 办公', n: 'A2 海报', w: 4961, h: 7016, dpi: 150 },
    { g: '印刷 / 办公', n: '简历 A4', w: 2480, h: 3508, dpi: 300 },
    { g: '电商', n: '淘宝主图 800', w: 800, h: 800, dpi: 72 },
    { g: '电商', n: '京东主图 800', w: 800, h: 800, dpi: 72 },
    { g: '电商', n: '亚马逊 2000', w: 2000, h: 2000, dpi: 72 },
    { g: '电商', n: '详情页 750 宽', w: 750, h: 1000, dpi: 72 },
    { g: '社交', n: '朋友圈 3:4', w: 1080, h: 1440, dpi: 72 },
    { g: '社交', n: '小红书 3:4', w: 1080, h: 1440, dpi: 72 },
    { g: '社交', n: '公众号封面', w: 900, h: 383, dpi: 72 },
    { g: '社交', n: '视频号竖屏', w: 1080, h: 1920, dpi: 72 },
    { g: '社交', n: 'YouTube 封面', w: 1280, h: 720, dpi: 72 },
    { g: '社交', n: 'B 站 16:9', w: 1920, h: 1080, dpi: 72 },
    { g: '基础', n: '社交 1:1', w: 1080, h: 1080, dpi: 72 },
    { g: '基础', n: '竖屏 9:16', w: 1080, h: 1920, dpi: 72 },
    { g: '基础', n: '桌面壁纸', w: 2560, h: 1440, dpi: 72 },
    { g: '基础', n: '头像 800', w: 800, h: 800, dpi: 72 }
  ];
  const QUICK = ['A4 印刷 300dpi', '淘宝主图 800', '朋友圈 3:4', '公众号封面', '视频号竖屏', 'B 站 16:9', '名片 90×54mm', 'YouTube 封面'];
  function unitFactor(unit, dpi) { return unit === 'cm' ? dpi / 2.54 : (unit === 'in' ? dpi : 1); }
  function toPx(v, unit, dpi) { return v * unitFactor(unit, dpi); }
  function fromPx(px, unit, dpi) { return px / unitFactor(unit, dpi); }
  function fmtLen(px, unit, dpi) { const v = fromPx(px, unit, dpi); return unit === 'px' ? String(Math.round(v)) : v.toFixed(2); }

  function createDoc(w, h, name, bg, dpi) {
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    const d = new A.Doc(w, h, name || '未命名');
    if (A.Prefs) d.precision = A.Prefs.get('defaultPrecision') || '8';
    d.dpi = Math.round(dpi || 72);
    if (bg && bg !== 'transparent') d.addLayer(A.newRaster(d, '背景', bg));
    else d.addLayer(A.newRaster(d, '图层 1'));
    d.activeId = d.layers[d.layers.length - 1].id;
    d.history.clear();
    d._fitted = true;
    S.addDoc(d);
    fitDoc(d);
    refreshAll();
    return d;
  }
  function prefsDialog() {
    const p = A.Prefs.all();
    const body = document.createElement('div');
    body.className = 'form';
    body.innerHTML = ''
      + '<div class="full" style="display:grid;gap:8px">'
      + '<label style="display:flex;align-items:center;justify-content:space-between;gap:10px"><span>撤销步数上限</span><input id="prefUndo" type="number" min="10" max="400" value="' + p.undoLimit + '" style="width:110px"></label>'
      + '<label style="display:flex;align-items:center;justify-content:space-between;gap:10px"><span>自动保存间隔（秒，0=关闭）</span><input id="prefAuto" type="number" min="0" max="3600" value="' + p.autosaveSec + '" style="width:110px"></label>'
      + '<label style="display:flex;align-items:center;justify-content:space-between;gap:10px"><span>新文档默认精度</span><select id="prefPrec" style="width:110px">'
      + '<option value="8"' + (p.defaultPrecision === '8' ? ' selected' : '') + '>8 位</option>'
      + '<option value="16"' + (p.defaultPrecision === '16' ? ' selected' : '') + '>16 位精度</option>'
      + '<option value="32"' + (p.defaultPrecision === '32' ? ' selected' : '') + '>32 位浮点</option>'
      + '</select></label>'
      + '<label style="display:flex;align-items:center;justify-content:space-between;gap:10px"><span>预览像素上限（百万，超过则降采样）</span><input id="prefMP" type="number" min="4" max="400" value="' + p.previewMaxMP + '" style="width:110px"></label>'
      + '<label style="display:flex;align-items:center;justify-content:space-between;gap:10px"><span>笔迹防抖（0=跟手，0.9=最平滑）</span><input id="prefSmooth" type="number" min="0" max="0.9" step="0.05" value="' + p.brushSmooth + '" style="width:110px"></label>'
      + '<label style="display:flex;align-items:center;justify-content:space-between;gap:10px"><span>删除图层前确认</span><input id="prefConfirm" type="checkbox"' + (p.confirmDelete ? ' checked' : '') + ' style="width:auto"></label>'
      + '<label style="display:flex;align-items:center;justify-content:space-between;gap:10px"><span>启动时检查更新（只读版本号，失败静默）</span><input id="prefUpd" type="checkbox"' + (p.checkUpdateOnStart ? ' checked' : '') + ' style="width:auto"></label>'
      + '</div>'
      + '<div class="hint full">首选项保存在本机；自动保存走 IndexedDB（单文档 24MB 以内），没有 IndexedDB 时回落 localStorage（3.2MB 以内）。可在「文件 → 恢复上次自动保存」找回。</div>';
    askDialog('首选项', body, [
      { label: '恢复默认', onClick: () => { A.Prefs.reset(); toast('已恢复默认设置', 'ok'); } },
      { label: '取消' },
      {
        label: '保存', primary: true, onClick: () => {
          A.Prefs.set('undoLimit', Math.max(10, Math.min(400, parseInt(body.querySelector('#prefUndo').value, 10) || 80)));
          A.Prefs.set('autosaveSec', Math.max(0, Math.min(3600, parseInt(body.querySelector('#prefAuto').value, 10) || 0)));
          A.Prefs.set('defaultPrecision', body.querySelector('#prefPrec').value);
          A.Prefs.set('previewMaxMP', Math.max(4, Math.min(400, parseInt(body.querySelector('#prefMP').value, 10) || 40)));
          A.Prefs.set('brushSmooth', Math.max(0, Math.min(0.9, parseFloat(body.querySelector('#prefSmooth').value) || 0)));
          A.Prefs.set('confirmDelete', !!body.querySelector('#prefConfirm').checked);
          A.Prefs.set('checkUpdateOnStart', !!body.querySelector('#prefUpd').checked);
          if (D()) D().invalidate();
          toast('首选项已保存', 'ok');
        }
      }
    ]);
  }

  async function restoreAutoDialog() {
    const info = await A.Session.info();
    if (!info) { toast('没有可恢复的自动保存', 'warn'); return; }
    const when = new Date(info.at).toLocaleString();
    confirmDialog('恢复自动保存', '找到 ' + when + ' 的自动保存（' + info.name + '，约 ' + Math.round(info.bytes / 1024) + 'KB），要恢复吗？', async () => {
      const doc = await A.Session.load();
      if (!doc) { toast('自动保存损坏，无法恢复', 'err'); return; }
      S.addDoc(doc);
      fitDoc(doc);
      refreshAll();
      toast('已恢复自动保存', 'ok');
    });
  }

  function newDocDialog() {
    const wrap = mk('div');
    wrap.style.width = '560px';
    const groups = [];
    PRESETS.forEach((p) => { if (groups.indexOf(p.g) < 0) groups.push(p.g); });
    const quick = QUICK.map((n) => PRESETS.filter((p) => p.n === n)[0]).filter(Boolean);
    wrap.innerHTML = '<div class="preset-grid">' + quick.map((p, i) =>
      '<div class="preset" data-i="' + i + '"><b>' + p.n + '</b><small>' + p.w + ' × ' + p.h + '</small></div>').join('') + '</div>' +
      '<div class="form" style="margin-top:10px">' +
      '<label>更多模板</label><select id="ndPreset"><option value="">自定义…</option>' +
      groups.map((g) => '<optgroup label="' + g + '">' + PRESETS.filter((p) => p.g === g).map((p, i) =>
        '<option value="' + PRESETS.indexOf(p) + '">' + p.n + '（' + p.w + '×' + p.h + '）</option>').join('') + '</optgroup>').join('') + '</select>' +
      '<label>名称</label><input type="text" id="ndName" value="未命名">' +
      '<label>单位</label><select id="ndUnit"><option value="px">像素 px</option><option value="cm">厘米 cm</option><option value="in">英寸 in</option></select>' +
      '<label>分辨率</label><select id="ndDpi"><option value="72">72 dpi（屏幕）</option><option value="150">150 dpi</option><option value="300" selected>300 dpi（印刷）</option></select>' +
      '<label>宽度</label><input type="number" id="ndW" value="1080" min="0.01" step="0.01">' +
      '<label>高度</label><input type="number" id="ndH" value="1080" min="0.01" step="0.01">' +
      '<label>背景</label><select id="ndBg"><option value="#ffffff">白色</option><option value="transparent">透明</option><option value="#000000">黑色</option><option value="#101418">深灰</option><option value="custom">自定义…</option></select>' +
      '<label></label><input type="color" id="ndColor" value="#ffffff" disabled>' +
      '<div class="hint full" id="ndInfo"></div>' +
      '</div>';
    const wIn = wrap.querySelector('#ndW'), hIn = wrap.querySelector('#ndH'), nameIn = wrap.querySelector('#ndName');
    const unitSel = wrap.querySelector('#ndUnit'), dpiSel = wrap.querySelector('#ndDpi'), presetSel = wrap.querySelector('#ndPreset');
    const bgSel = wrap.querySelector('#ndBg'), bgCol = wrap.querySelector('#ndColor'), info = wrap.querySelector('#ndInfo');
    let unit = 'px', dpi = 300, wPx = 1080, hPx = 1080;

    function show() {
      wIn.value = fmtLen(wPx, unit, dpi);
      hIn.value = fmtLen(hPx, unit, dpi);
      showInfo();
    }
    function showInfo() {
      let txt = '输出尺寸：' + Math.round(wPx) + ' × ' + Math.round(hPx) + ' px' +
        (unit === 'px' ? '' : '（' + fromPx(wPx, 'cm', dpi).toFixed(1) + ' × ' + fromPx(hPx, 'cm', dpi).toFixed(1) + ' cm @ ' + dpi + ' dpi）');
      if (A.Doc && A.Doc.estimate) {
        const e = A.Doc.estimate(Math.round(wPx), Math.round(hPx));
        const mem = e.bytes > 1073741824 ? (e.bytes / 1073741824).toFixed(1) + ' GB'
          : Math.round(e.bytes / 1048576) + ' MB';
        txt += ' · ' + e.mp.toFixed(2) + ' MP · 约 ' + mem;
        if (e.scale < 1) {
          txt += ' · 预览将降采样到 ' + Math.round(e.scale * 100) + '%（导出仍是全分辨率）';
          info.style.color = e.level === 'huge' ? '#ff7b72' : '#e3b341';
        } else {
          info.style.color = '';
        }
      }
      info.textContent = txt;
    }
    function setPreset(p) {
      if (!p) return;
      wPx = p.w; hPx = p.h; dpi = p.dpi || 72; dpiSel.value = String(dpi);
      nameIn.value = p.n; show();
    }
    quick.forEach((p, i) => {
      const el = wrap.querySelectorAll('.preset')[i];
      el.addEventListener('click', () => { presetSel.value = String(PRESETS.indexOf(p)); setPreset(p); });
    });
    presetSel.addEventListener('change', () => { if (presetSel.value !== '') setPreset(PRESETS[+presetSel.value]); });
    unitSel.addEventListener('change', () => { unit = unitSel.value; show(); });
    dpiSel.addEventListener('change', () => { dpi = +dpiSel.value; show(); });
    wIn.addEventListener('input', () => {
      const v = parseFloat(wIn.value);
      if (!(v > 0)) return;
      wPx = toPx(v, unit, dpi);
      showInfo();
    });
    hIn.addEventListener('input', () => {
      const v = parseFloat(hIn.value);
      if (!(v > 0)) return;
      hPx = toPx(v, unit, dpi);
      showInfo();
    });
    bgSel.addEventListener('change', () => { bgCol.disabled = bgSel.value !== 'custom'; });
    show();
    askDialog('新建文档', wrap, [{ label: '取消' }, {
      label: '创建', primary: true, onClick: () => {
        const vw = parseFloat(wIn.value), vh = parseFloat(hIn.value);
        if (!(vw > 0) || !(vh > 0)) { toast('宽高必须大于 0', 'warn'); return false; }
        const w = Math.round(toPx(vw, unit, dpi)), h = Math.round(toPx(vh, unit, dpi));
        if (w > 20000 || h > 20000) { toast('尺寸过大（上限 20000 px）', 'warn'); return false; }
        const bg = bgSel.value === 'custom' ? bgCol.value : bgSel.value;
        createDoc(w, h, nameIn.value.trim() || '未命名', bg, dpi);
        toast('已新建 ' + w + ' × ' + h + ' px（' + dpi + ' dpi）', 'ok');
      }
    }]);
  }

  function exportDialog() {
    const d = D();
    if (!d) return toast('先新建或打开一张图', 'warn');
    const wrap = mk('div', 'form');
    wrap.style.width = '440px';
    wrap.innerHTML = '<label>格式</label><select id="exFmt"><option value="image/png">PNG（无损 / 透明）</option><option value="png16">PNG · 16 位/通道（印刷交付）</option><option value="tiff">TIFF · CMYK（印前交付）</option><option value="tiff16">TIFF · 16 位 RGB（带 sRGB ICC）</option><option value="image/jpeg">JPG（体积小）</option><option value="image/webp">WebP（现代格式）</option><option value="image/avif">AVIF（体积最小，受内核支持限制）</option></select>' +
      '<label>质量</label><div class="opt"><input id="exQ" type="range" min="40" max="100" value="92"><span class="val" id="exQv">92</span></div>' +
      '<label>文件名</label><input type="text" id="exName" value="' + esc(d.name || '未命名') + '">' +
      '<div class="hint full" id="exFinal">—</div>' +
      '<div class="hint full">导出当前合成结果（含图层、蒙版、调整图层）；JPG 会用白底填充透明区域。</div>';
    const fmtSel = wrap.querySelector('#exFmt'), q = wrap.querySelector('#exQ'), qv = wrap.querySelector('#exQv');
    const nameInput = wrap.querySelector('#exName'), finalHint = wrap.querySelector('#exFinal');
    const extOf = (type) => (type === 'image/png' || type === 'png16' ? '.png'
      : (type === 'tiff' || type === 'tiff16' ? '.tif'
        : (type === 'image/jpeg' ? '.jpg' : (type === 'image/avif' ? '.avif' : '.webp'))));
    const baseName = () => (nameInput.value || '未命名').replace(/[\\/:*?"<>|]+/g, '_');
    const paintFinal = () => {
      if (!finalHint) return;
      finalHint.textContent = '将保存为 ' + baseName() + extOf(fmtSel.value);
    };
    q.addEventListener('input', () => { qv.textContent = q.value; });
    nameInput.addEventListener('input', paintFinal);
    fmtSel.addEventListener('change', () => {
      const v = fmtSel.value;
      const lossy = v === 'image/jpeg' || v === 'image/webp' || v === 'image/avif';
      q.disabled = !lossy;
      qv.textContent = lossy ? q.value : '—';
      paintFinal();
    });
    paintFinal();
    askDialog('导出图像', wrap, [{ label: '取消' }, {
      label: '导出', primary: true, onClick: () => {
        const type = fmtSel.value;
        const ext = extOf(type);
        const name = baseName();
        let c = U.copyCanvas((d.floatRender && A.Float) ? A.Float.render(d, true) : d.ensureRender());
        if (type === 'image/jpeg') {
          const t = U.canvas(c.width, c.height), x = t.getContext('2d');
          x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(c, 0, 0);
          c = t;
        }
        if (type === 'tiff') {
          const b = U.tiffCMYK(c, d.dpi || 300, A.Color ? A.Color.srgbProfile() : null);
          U.download(name + ext, b);
          toast('已导出 ' + name + ext + '（CMYK TIFF，' + U.formatBytes(b.size) + '）', 'ok');
          return;
        }
        if (type === 'tiff16') {
          const b = A.Color.tiffRGB16(c, d.dpi || 300);
          U.download(name + ext, b);
          toast('已导出 ' + name + ext + '（16 位 RGB TIFF + sRGB ICC）', 'ok');
          return;
        }
        if (type === 'image/avif') {
          c.toBlob((b) => {
            if (!b || b.type !== 'image/avif') {
              toast('当前内核不支持 AVIF 编码，已改为 PNG 导出', 'warn');
              c.toBlob((p) => { if (p) U.download(name + '.png', p); }, 'image/png');
              return;
            }
            U.download(name + ext, b);
            toast('已导出 ' + name + ext + '（' + U.formatBytes(b.size) + '）', 'ok');
          }, 'image/avif', clamp(+q.value, 40, 100) / 100);
          return;
        }
        if (type === 'png16') {
          U.png16(c).then((b) => {
            U.download(name + ext, b);
            toast('已导出 ' + name + ext + '（16 位/通道，' + U.formatBytes(b.size) + '）', 'ok');
          }).catch((e) => toast('16 位导出失败：' + e.message, 'err'));
          return;
        }
        c.toBlob((b) => {
          if (!b) { toast('导出失败', 'err'); return; }
          U.download(name + ext, b);
          toast('已导出 ' + name + ext + '（' + U.formatBytes(b.size) + '）', 'ok');
        }, type, clamp(+q.value, 40, 100) / 100);
      }
    }]);
  }
  function quickExport() {
    const d = D();
    if (!d) return toast('先新建或打开一张图', 'warn');
    const c = d.compositeCanvas();
    U.downloadCanvas((d.name || '未命名') + '.png', c, 'image/png');
    toast('已导出 PNG', 'ok');
  }

  function imageSizeDialog() {
    const d = D();
    if (!d) return;
    const ratio = d.width / d.height;
    const body = mk('div', 'form');
    body.style.width = '420px';
    body.innerHTML = '<label>单位</label><select id="isUnit"><option value="px">像素 px</option><option value="cm">厘米 cm</option><option value="in">英寸 in</option></select>' +
      '<label>分辨率</label><select id="isDpi"><option value="72">72 dpi（屏幕）</option><option value="150">150 dpi</option><option value="300">300 dpi（印刷）</option></select>' +
      '<label>宽度</label><input type="number" id="isW" value="' + d.width + '" min="0.01" step="0.01">' +
      '<label>高度</label><input type="number" id="isH" value="' + d.height + '" min="0.01" step="0.01">' +
      '<label></label><label class="inline"><input type="checkbox" id="isLink" checked> 保持长宽比</label>' +
      '<div class="hint full" id="isInfo"></div>' +
      '<div class="hint full">放大建议用「功能 → 2× 无损放大」，插值更细腻。</div>';
    const wI = body.querySelector('#isW'), hI = body.querySelector('#isH'), link = body.querySelector('#isLink');
    const unitSel = body.querySelector('#isUnit'), dpiSel = body.querySelector('#isDpi'), info = body.querySelector('#isInfo');
    let unit = 'px', dpi = d.dpi || 72, wPx = d.width, hPx = d.height;
    function show() {
      wI.value = fmtLen(wPx, unit, dpi);
      hI.value = fmtLen(hPx, unit, dpi);
      info.textContent = Math.round(wPx) + ' × ' + Math.round(hPx) + ' px' + (unit === 'px' ? '' : '（' + fromPx(wPx, 'cm', dpi).toFixed(1) + ' × ' + fromPx(hPx, 'cm', dpi).toFixed(1) + ' cm @ ' + dpi + ' dpi）');
    }
    wI.addEventListener('input', () => {
      const v = parseFloat(wI.value);
      if (!(v > 0)) return;
      wPx = toPx(v, unit, dpi);
      if (link.checked) { hPx = wPx / ratio; hI.value = fmtLen(hPx, unit, dpi); }
      info.textContent = Math.round(wPx) + ' × ' + Math.round(hPx) + ' px';
    });
    hI.addEventListener('input', () => {
      const v = parseFloat(hI.value);
      if (!(v > 0)) return;
      hPx = toPx(v, unit, dpi);
      if (link.checked) { wPx = hPx * ratio; wI.value = fmtLen(wPx, unit, dpi); }
      info.textContent = Math.round(wPx) + ' × ' + Math.round(hPx) + ' px';
    });
    unitSel.addEventListener('change', () => { unit = unitSel.value; show(); });
    dpiSel.addEventListener('change', () => { dpi = +dpiSel.value; show(); });
    show();
    askDialog('图像大小', body, [{ label: '取消' }, {
      label: '确定', primary: true, onClick: () => {
        const w = Math.round(wPx), h = Math.round(hPx);
        if (!(w > 0) || !(h > 0)) { toast('宽高必须大于 0', 'warn'); return false; }
        if (w === d.width && h === d.height) { d.dpi = dpi; updateStatus(); return; }
        structural(d, '图像大小', () => { d.dpi = dpi; d.resizeImage(w, h); });
        A.Actions.record({ t: 'resize', w: w, h: h, label: '图像大小 ' + w + '×' + h });
      }
    }]);
  }
  function canvasSizeDialog() {
    const d = D();
    if (!d) return;
    const body = mk('div', 'form');
    body.style.width = '400px';
    body.innerHTML = '<label>宽度 (px)</label><input type="number" id="csW" value="' + d.width + '" min="1" max="20000">' +
      '<label>高度 (px)</label><input type="number" id="csH" value="' + d.height + '" min="1" max="20000">' +
      '<label>锚点</label><select id="csAnchor"><option value="center">居中</option><option value="top">顶部居中</option><option value="bottom">底部居中</option><option value="left">左侧居中</option><option value="right">右侧居中</option><option value="tl">左上</option><option value="tr">右上</option><option value="bl">左下</option><option value="br">右下</option></select>' +
      '<div class="hint full">只改变画布大小，不缩放内容。</div>';
    askDialog('画布大小', body, [{ label: '取消' }, {
      label: '确定', primary: true, onClick: () => {
        const nw = +body.querySelector('#csW').value, nh = +body.querySelector('#csH').value;
        if (!(nw > 0) || !(nh > 0)) { toast('宽高必须大于 0', 'warn'); return false; }
        if (nw === d.width && nh === d.height) return;
        const anchor = body.querySelector('#csAnchor').value;
        const dx = /l$/.test(anchor) ? 0 : (/r$/.test(anchor) ? nw - d.width : Math.round((nw - d.width) / 2));
        const dy = /^t/.test(anchor) || anchor === 'tl' || anchor === 'tr' ? 0 : (/^b/.test(anchor) || anchor === 'bl' || anchor === 'br' ? nh - d.height : Math.round((nh - d.height) / 2));
        structural(d, '画布大小', () => {
          d.layers.forEach((l) => {
            const c = U.canvas(nw, nh), x = c.getContext('2d');
            x.drawImage(l.canvas, dx, dy);
            l.canvas = c; l.ctx = x;
            if (l.mask) { const m = U.canvas(nw, nh); m.getContext('2d').drawImage(l.mask, dx, dy); l.mask = m; }
            if (l.text) { l.text.x += dx; l.text.y += dy; }
            l.markDirty();
          });
          d.width = nw; d.height = nh;
          d.comp = U.canvas(nw, nh);
          d.compCtx = d.comp.getContext('2d');
          d.sel = null;
          d.invalidate();
        });
      }
    }]);
  }
  function adjustPicker() {
    const body = mk('div', 'preset-grid');
    body.style.width = '480px';
    let api = null;
    Object.keys(AD.defs).forEach((k) => {
      const b = mk('div', 'preset');
      b.innerHTML = '<b>' + AD.defs[k].name + '</b><small>调整图层</small>';
      b.addEventListener('click', () => { if (api) api.close(); openAdjustDialog(k, 'adjust'); });
      body.appendChild(b);
    });
    api = askDialog('新建调整图层', body, [{ label: '取消' }], { sticky: true });
  }

  function openAdjustDialog(kind, mode, editLayer) {
    const d = D();
    if (!d) return toast('先新建或打开一张图', 'warn');
    const isFilter = mode === 'filter';
    const def = isFilter ? AD.filters[kind] : AD.defs[kind];
    if (!def) return;
    if (isFilter) {
      const a = d.active();
      if (!a || a.type === 'adjust') return toast('请选择一个像素图层再应用滤镜', 'warn');
    }
    const params = editLayer ? U.clone(editLayer.adjust.params) : (isFilter ? AD.filterDefaults(kind) : AD.defaults(kind));
    const wrap = mk('div');
    wrap.style.width = '520px';
    const form = mk('div', 'form');
    wrap.appendChild(form);
    const pvWrap = mk('div', 'pv-wrap');
    pvWrap.style.marginTop = '10px';
    const pv = document.createElement('canvas');
    pvWrap.appendChild(pv);
    wrap.appendChild(pvWrap);
    const note = mk('div', 'hint', isFilter ? '预览基于当前图层；应用时遵循选区。' : '预览基于合成结果；「新建调整图层」可随时再修改。');
    note.style.marginTop = '8px';
    wrap.appendChild(note);

    function row(label, control) {
      const lab = mk('label', null, label);
      form.appendChild(lab);
      form.appendChild(control);
    }
    def.params.forEach((p) => {
      if (p.type === 'points') {
        form.appendChild(mk('label', null, '曲线'));
        const ce = curvesEditor(params, schedule);
        form.appendChild(ce);
        return;
      }
      if (p.type === 'range') {
        row(p.label, (function () {
          const box = mk('span', 'opt');
          box.style.width = '100%';
          box.innerHTML = '<input type="range" min="' + p.min + '" max="' + p.max + '" step="' + (p.step || 1) + '" style="flex:1"><span class="val"></span>';
          const inp = box.querySelector('input'), val = box.querySelector('.val');
          inp.value = params[p.key];
          val.textContent = fmt(params[p.key]);
          inp.addEventListener('input', () => { params[p.key] = +inp.value; val.textContent = fmt(inp.value); schedule(); });
          return box;
        })());
      } else if (p.type === 'color') {
        const box = mk('span', 'opt');
        box.innerHTML = '<input type="color">';
        const inp = box.querySelector('input');
        inp.value = hexOnly(params[p.key]);
        inp.addEventListener('input', () => { params[p.key] = inp.value; schedule(); });
        row(p.label, box);
      } else if (p.type === 'check') {
        const box = mk('label', 'opt inline');
        box.innerHTML = '<input type="checkbox"> ' + esc(p.label);
        const inp = box.querySelector('input');
        inp.checked = !!params[p.key];
        inp.addEventListener('change', () => { params[p.key] = inp.checked; schedule(); });
        form.appendChild(mk('label', null, ''));
        form.appendChild(box);
      } else if (p.type === 'select') {
        const box = mk('select');
        (p.options || []).forEach((o) => { const op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; box.appendChild(op); });
        box.value = params[p.key];
        box.addEventListener('change', () => { params[p.key] = box.value; schedule(); });
        row(p.label || '通道', box);
      }
    });

    let scale = Math.min(1, 400 / d.width, 300 / d.height);
    const sw = Math.max(1, Math.round(d.width * scale)), sh = Math.max(1, Math.round(d.height * scale));
    const src = isFilter ? d.active().bitmap(d) : d.ensureRender();
    const base = U.canvas(sw, sh);
    base.getContext('2d').drawImage(src, 0, 0, sw, sh);

    let queued = false;
    function schedule() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; render(); });
    }
    function render() {
      const c = U.copyCanvas(base);
      try {
        if (isFilter) {
          const x = c.getContext('2d', { willReadFrequently: true });
          const img = x.getImageData(0, 0, sw, sh);
          def.run(img.data, sw, sh, params);
          x.putImageData(img, 0, 0);
        } else {
          AD.applyCanvas(c, kind, params, { x: 0, y: 0, w: sw, h: sh });
        }
      } catch (e) { console.error(e); }
      pv.width = sw; pv.height = sh;
      pv.getContext('2d').drawImage(c, 0, 0);
    }
    render();

    const buttons = [{ label: '取消' }];
    if (!editLayer) {
      if (!isFilter) {
        buttons.push({
          label: '直接应用到图层', onClick: () => {
            let ok = false;
            if (d.precision === '32' && AD.applyFloat32) ok = !!AD.applyFloat32(d, kind, params);
            if (!ok) ok = AD.applyDestructive(d, kind, params);
            if (ok) {
              A.Actions.record({ t: 'adjust', kind: kind, params: U.clone(params), label: '调整：' + def.name });
              toast('已应用 ' + def.name + (d.precision === '32' ? '（32 位浮点）' : ''), 'ok'); done(d);
            }
          }
        });
      }
      buttons.push({
        label: isFilter ? '应用滤镜' : '新建调整图层', primary: true, onClick: () => {
          if (isFilter) {
            if (AD.applyFilter(d, kind, params)) {
              A.Actions.record({ t: 'filter', kind: kind, params: U.clone(params), label: '滤镜：' + def.name });
              toast('已应用 ' + def.name, 'ok'); done(d);
            }
          } else {
            addAdjustLayer(d, kind, params);
            toast('已新建「' + def.name + '」调整图层', 'ok');
          }
        }
      });
    } else {
      buttons.push({
        label: '保存', primary: true, onClick: () => {
          const before = U.clone(editLayer.adjust.params);
          editLayer.adjust.params = U.clone(params);
          const after = U.clone(params);
          d.history.push('修改调整图层', () => { editLayer.adjust.params = U.clone(before); d.invalidate(); },
            () => { editLayer.adjust.params = U.clone(after); d.invalidate(); });
          done(d);
          toast('调整图层已更新', 'ok');
        }
      });
    }
    askDialog((isFilter ? '滤镜：' : '调整：') + def.name, wrap, buttons);
  }

  function curvesEditor(params, onChange) {
    const wrap = mk('div');
    wrap.style.cssText = 'display:flex;gap:10px;align-items:center';
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 256;
    cv.style.cssText = 'width:220px;height:220px;background:#1b1b1b;border:1px solid #3a3a3a;border-radius:4px;cursor:crosshair;flex:0 0 auto';
    const info = mk('div', 'hint', '拖动圆点调整曲线<br>空白处点击加点<br>右键删除节点<br>双击重置');
    info.style.flex = '1';
    wrap.append(cv, info);
    const pts = params.points && params.points.length ? params.points : [[0, 0], [128, 128], [255, 255]];
    params.points = pts;
    const x = cv.getContext('2d');
    function draw() {
      x.clearRect(0, 0, 256, 256);
      x.strokeStyle = '#343434'; x.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        x.beginPath(); x.moveTo(i * 64, 0); x.lineTo(i * 64, 256); x.stroke();
        x.beginPath(); x.moveTo(0, i * 64); x.lineTo(256, i * 64); x.stroke();
      }
      x.strokeStyle = '#444'; x.setLineDash([3, 3]);
      x.beginPath(); x.moveTo(0, 256); x.lineTo(256, 0); x.stroke();
      x.setLineDash([]);
      const lut = AD.curveLUT(pts);
      x.strokeStyle = '#5aa6ff'; x.lineWidth = 1.8;
      x.beginPath();
      for (let i = 0; i < 256; i++) { const yy = 255 - lut[i]; if (i) x.lineTo(i, yy); else x.moveTo(i, yy); }
      x.stroke();
      x.fillStyle = '#fff';
      pts.forEach((p) => { x.beginPath(); x.arc(p[0], 255 - p[1], 3.4, 0, 7); x.fill(); });
    }
    const pos = (e) => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) * (256 / r.width), y: (e.clientY - r.top) * (256 / r.height) }; };
    const hit = (mx, my) => { for (let i = 0; i < pts.length; i++) if (Math.hypot(pts[i][0] - mx, (255 - pts[i][1]) - my) < 11) return i; return -1; };
    let drag = -1;
    cv.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const p = pos(e), i = hit(p.x, p.y);
      if (i > 0 && i < pts.length - 1) { pts.splice(i, 1); draw(); onChange(); }
    });
    cv.addEventListener('dblclick', () => { pts.length = 0; pts.push([0, 0], [128, 128], [255, 255]); draw(); onChange(); });
    cv.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const p = pos(e);
      let i = hit(p.x, p.y);
      if (i < 0) {
        pts.push([clamp(Math.round(p.x), 0, 255), clamp(Math.round(255 - p.y), 0, 255)]);
        pts.sort((a, b) => a[0] - b[0]);
        i = hit(p.x, p.y);
        onChange();
      }
      drag = i;
      cv.setPointerCapture(e.pointerId);
      draw();
    });
    cv.addEventListener('pointermove', (e) => {
      if (drag < 0) return;
      const p = pos(e), i = drag;
      const lo = i > 0 ? pts[i - 1][0] + 1 : 0;
      const hi = i < pts.length - 1 ? pts[i + 1][0] - 1 : 255;
      pts[i][0] = clamp(Math.round(p.x), lo, hi);
      pts[i][1] = clamp(Math.round(255 - p.y), 0, 255);
      draw(); onChange();
    });
    cv.addEventListener('pointerup', () => { drag = -1; });
    draw();
    return wrap;
  }
  function addAdjustLayer(d, kind, params) {
    const l = A.newAdjust(d, kind, params);
    const i = d.indexOfLayer(d.activeId);
    d.addLayer(l, i >= 0 ? i + 1 : undefined);
    d.activeId = l.id;
    d.history.push('新建调整图层', () => { d.removeLayer(l.id); d.invalidate(); },
      () => { d.layers.push(l); d.activeId = l.id; d.invalidate(); });
    done(d);
  }

  /* ============================ 文档 / 标签 ============================ */
  function refreshTabs() {
    const tabs = $('#docTabs');
    tabs.innerHTML = '';
    S.docs.forEach((d) => {
      const t = mk('div', 'tab' + (d.id === S.activeId ? ' active' : ''));
      t.appendChild(mk('span', null, esc(d.name)));
      const x = mk('span', 'x', '✕');
      t.appendChild(x);
      t.addEventListener('click', () => switchDoc(d.id));
      x.addEventListener('click', (e) => { e.stopPropagation(); closeDoc(d); });
      t.addEventListener('dblclick', (e) => { e.stopPropagation(); renameDoc(d); });
      tabs.appendChild(t);
    });
    $('#empty').hidden = S.docs.length > 0;
    const cur = D();
    document.title = (cur ? cur.name + ' — ' : '') + 'Aurora 极光图像';
  }
  function switchDoc(id) {
    if (S.activeId === id) return;
    S.setActive(id);
    const d = D();
    if (d && !d._fitted) { fitDoc(d); d._fitted = true; }
    refreshAll();
  }
  function renameDoc(d) {
    const body = mk('div', 'form');
    body.innerHTML = '<label>名称</label><input type="text" id="docName" value="' + esc(d.name) + '">';
    askDialog('重命名文档', body, [{ label: '取消' }, {
      label: '确定', primary: true, onClick: () => {
        const v = $('#docName').value.trim();
        if (v) { d.name = v; refreshTabs(); toast('已重命名', 'ok'); }
      }
    }]);
  }
  function closeDoc(d) {
    const doClose = () => {
      S.removeDoc(d.id);
      const cur = D();
      if (cur && !cur._fitted) { fitDoc(cur); cur._fitted = true; }
      refreshAll();
    };
    if (d.dirty) confirmDialog('关闭文档', '「' + esc(d.name) + '」有未保存的修改，仍然关闭？', doClose);
    else doClose();
  }
  function refreshAll() {
    refreshTabs();
    refreshLayers();
    refreshHistory();
    updateStatus();
    buildOptions();
    setActiveToolUI();
    setCursor();
  }

  /* ============================ 舞台渲染 ============================ */
  const view = $('#view'), vctx = view.getContext('2d');
  const checker = (function () {
    const c = U.canvas(16, 16), x = c.getContext('2d');
    x.fillStyle = '#3b3b3b'; x.fillRect(0, 0, 16, 16);
    x.fillStyle = '#2b2b2b'; x.fillRect(0, 0, 8, 8); x.fillRect(8, 8, 8, 8);
    return c;
  })();
  let checkerPat = null;

  function resizeView() {
    const r = $('#stage').getBoundingClientRect();
    W = Math.max(1, Math.round(r.width));
    H = Math.max(1, Math.round(r.height));
    DPR = Math.min(2, window.devicePixelRatio || 1);
    view.width = Math.max(1, Math.round(W * DPR));
    view.height = Math.max(1, Math.round(H * DPR));
    updateStatus();
  }
  function fitDoc(d) {
    if (!d || !W || !H) return;
    const pad = 64;
    const z = Math.min((W - pad) / d.width, (H - pad) / d.height);
    d.zoom = clamp(z || 1, 0.02, 8);
    centerDoc(d);
    updateStatus();
  }
  function centerDoc(d) {
    d.ox = Math.round((W - d.width * d.zoom) / 2);
    d.oy = Math.round((H - d.height * d.zoom) / 2);
  }
  function zoomAt(d, factor, sx, sy) {
    if (!d) return;
    const z2 = clamp(d.zoom * factor, 0.02, 32);
    if (Math.abs(z2 - d.zoom) < 1e-6) return;
    sx = sx == null ? W / 2 : sx;
    sy = sy == null ? H / 2 : sy;
    d.ox = sx - (sx - d.ox) * (z2 / d.zoom);
    d.oy = sy - (sy - d.oy) * (z2 / d.zoom);
    d.zoom = z2;
    updateStatus();
  }
  function docPoint(e) {
    const d = D(), r = view.getBoundingClientRect();
    return { x: ((e.clientX - r.left) - d.ox) / d.zoom, y: ((e.clientY - r.top) - d.oy) / d.zoom };
  }
  function frame() {
    const d = D();
    vctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    vctx.clearRect(0, 0, W, H);
    vctx.fillStyle = stageBg;
    vctx.fillRect(0, 0, W, H);
    if (d) {
      const pvScale = d.previewScale ? d.previewScale() : 1;
      if (pvScale >= 1) d.ensureRender();
      const w = d.width * d.zoom, h = d.height * d.zoom;
      if (!checkerPat) checkerPat = vctx.createPattern(checker, 'repeat');
      vctx.save();
      vctx.shadowColor = 'rgba(0,0,0,.6)';
      vctx.shadowBlur = 26;
      vctx.shadowOffsetY = 7;
      vctx.fillStyle = '#1b1b1b';
      vctx.fillRect(d.ox, d.oy, w, h);
      vctx.restore();
      vctx.save();
      vctx.beginPath();
      vctx.rect(d.ox, d.oy, w, h);
      vctx.clip();
      vctx.fillStyle = checkerPat;
      vctx.fillRect(d.ox, d.oy, w, h);
      vctx.imageSmoothingEnabled = d.zoom < 4;
      let drawSrc = d.comp;
      if (pvScale < 1) {
        drawSrc = d.previewCanvas();
      } else if (d.softProof && A.Color) {
        if (!d._softCache) {
          const pp = A.Color.paperParams(d.proofPaper || 'coated');
          if (d.proofInk) pp.inkLimit = d.proofInk;
          d._softCache = A.Color.softProofCanvas(d.comp, pp);
        }
        drawSrc = d._softCache;
      }
      if (d.floatRender && A.Float && pvScale >= 1) {
        if (!d._floatCache) d._floatCache = A.Float.render(d, true);
        drawSrc = d._floatCache;
      }
      vctx.drawImage(drawSrc, d.ox, d.oy, w, h);
      vctx.imageSmoothingEnabled = true;
      vctx.restore();
      vctx.strokeStyle = 'rgba(0,0,0,.8)';
      vctx.lineWidth = 1;
      vctx.strokeRect(d.ox - 0.5, d.oy - 0.5, w + 1, h + 1);
      const vw = {
        zoom: d.zoom, ox: d.ox, oy: d.oy, width: W, height: H,
        toScreen: (p) => ({ x: d.ox + p.x * d.zoom, y: d.oy + p.y * d.zoom })
      };
      P.drawOverlay(vctx, vw, d, P.cursorState, (performance.now() / 70) % 8);
      drawGuides(vctx, d);
    }
    if (dirtyThumbs) { dirtyThumbs = false; refreshLayerThumbs(); }
    requestAnimationFrame(frame);
  }
  function setInside(e) {
    const d = D();
    if (!d) return null;
    const p = docPoint(e);
    P.cursorState.x = p.x; P.cursorState.y = p.y;
    P.cursorState.inside = p.x >= 0 && p.y >= 0 && p.x <= d.width && p.y <= d.height;
    return p;
  }
  $('#stage').addEventListener('pointerdown', (e) => {
    const d = D();
    if (!d) return;
    $('#stage').focus();
    if (e.button === 1 || spaceDown || S.tool === 'hand') {
      e.preventDefault();
      pan = { x: e.clientX, y: e.clientY, ox: d.ox, oy: d.oy };
      view.setPointerCapture(e.pointerId);
      setCursor();
      return;
    }
    if (S.tool === 'zoom') {
      e.preventDefault();
      const r = view.getBoundingClientRect();
      zoomAt(d, e.altKey ? 1 / 1.4 : 1.4, e.clientX - r.left, e.clientY - r.top);
      return;
    }
    const p = setInside(e);
    view.setPointerCapture(e.pointerId);
    P.begin(d, p, e);
    e.preventDefault();
  });
  view.addEventListener('pointermove', (e) => {
    const d = D();
    if (!d) return;
    const p = setInside(e);
    if (pan) { d.ox = pan.ox + (e.clientX - pan.x); d.oy = pan.oy + (e.clientY - pan.y); return; }
    P.move(d, p, e);
    updatePos(p);
  });
  view.addEventListener('pointerup', (e) => {
    const d = D();
    if (!d) return;
    if (pan) { pan = null; setCursor(); return; }
    P.end(d, setInside(e));
    done(d);
  });
  view.addEventListener('pointercancel', () => { const d = D(); if (d) { P.end(d, P.cursorState); done(d); } pan = null; setCursor(); });
  view.addEventListener('pointerleave', () => { P.cursorState.inside = false; });
  view.addEventListener('dblclick', (e) => { const d = D(); if (d) P.dblclick(d, setInside(e)); });
  view.addEventListener('contextmenu', (e) => e.preventDefault());
  view.addEventListener('wheel', (e) => {
    const d = D();
    if (!d) return;
    e.preventDefault();
    const r = view.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey || e.altKey) {
      zoomAt(d, Math.exp(-e.deltaY * 0.0018), e.clientX - r.left, e.clientY - r.top);
    } else if (e.shiftKey) {
      d.ox -= e.deltaY;
    } else {
      d.ox -= e.deltaX;
      d.oy -= e.deltaY;
    }
  }, { passive: false });

  /* ============================ 颜色面板 ============================ */
  const PALETTE = ['#000000', '#3f3f3f', '#7f7f7f', '#bfbfbf', '#ffffff', '#ff4d4d', '#ff8a3d', '#ffd24d', '#b6ff4d', '#4dff8a', '#4dffd2', '#4dc9ff', '#4d6bff', '#8a4dff', '#d24dff', '#ff4dc9', '#7a2e2e', '#7a522e', '#6b7a2e', '#2e7a4a', '#2e6b7a', '#2e3f7a', '#5a2e7a', '#7a2e5a', '#f2d9c0', '#c0d9f2', '#f2c0d9', '#c0f2d9', '#1f1f1f', '#0d1b2a', '#102a43', '#2b1a3a'];
  let pickTarget = 'fg', fgPick = null;
  function buildColorPanel() {
    const p = $('#colorPanel');
    p.innerHTML = '<div class="panel-head"><span class="title">颜色</span><span class="mini">前景 / 背景</span></div>' +
      '<div class="panel-body">' +
      '<div class="swatch-stack"><div class="swatch fg" title="前景色"></div><div class="swatch bg" title="背景色"></div><div class="swap" title="交换 (X)">⇄</div></div>' +
      '<div class="hexrow"><input type="text" id="hexFg" maxlength="7" spellcheck="false"><button class="ghost" id="hexApply" title="应用">✓</button></div>' +
      '<div class="pal" id="pal"></div>' +
      '<div class="brush-quick"><div class="bq"><label>笔刷</label><input id="qSize" type="range" min="1" max="300" step="1"><span class="v" id="qSizeV"></span></div>' +
      '<div class="bq"><label>硬度</label><input id="qHard" type="range" min="0" max="100" step="1"><span class="v" id="qHardV"></span></div></div>' +
      '<div class="hint" style="margin-top:6px">左键设前景、右键设背景；X 交换，D 复位。</div>' +
      '</div>';
    const pal = p.querySelector('#pal');
    PALETTE.forEach((c) => {
      const i = document.createElement('i');
      i.style.background = c;
      i.title = c;
      i.addEventListener('click', () => S.setColor('fg', c));
      i.addEventListener('contextmenu', (e) => { e.preventDefault(); S.setColor('bg', c); });
      pal.appendChild(i);
    });
    p.querySelector('.swatch.fg').addEventListener('click', () => openPicker('fg'));
    p.querySelector('.swatch.bg').addEventListener('click', () => openPicker('bg'));
    p.querySelector('.swap').addEventListener('click', swapColors);
    p.querySelector('#hexFg').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const v = normalizeHex(e.target.value);
      if (v) S.setColor('fg', v); else toast('颜色格式应为 #RRGGBB', 'warn');
    });
    p.querySelector('#hexApply').addEventListener('click', () => {
      const v = normalizeHex(p.querySelector('#hexFg').value);
      if (v) S.setColor('fg', v); else toast('颜色格式应为 #RRGGBB', 'warn');
    });
    const qs = p.querySelector('#qSize'), qh = p.querySelector('#qHard');
    qs.value = P.opts.size; qh.value = P.opts.hardness;
    p.querySelector('#qSizeV').textContent = fmt(P.opts.size);
    p.querySelector('#qHardV').textContent = fmt(P.opts.hardness);
    qs.addEventListener('input', () => { P.opts.size = +qs.value; p.querySelector('#qSizeV').textContent = qs.value; syncQuick('size', +qs.value); });
    qh.addEventListener('input', () => { P.opts.hardness = +qh.value; p.querySelector('#qHardV').textContent = qh.value; syncQuick('hardness', +qh.value); });
  }
  function openPicker(which) {
    pickTarget = which;
    if (!fgPick) {
      fgPick = document.createElement('input');
      fgPick.type = 'color';
      fgPick.style.cssText = 'position:fixed;left:-40px;top:-40px;width:1px;height:1px;opacity:0';
      fgPick.addEventListener('input', () => { S.setColor(pickTarget, fgPick.value); });
      document.body.appendChild(fgPick);
    }
    fgPick.value = S[pickTarget];
    fgPick.click();
  }
  function normalizeHex(v) {
    v = String(v || '').trim();
    if (/^[0-9a-f]{6}$/i.test(v)) v = '#' + v;
    return /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : null;
  }
  function swapColors() {
    const t = S.fg; S.fg = S.bg; S.bg = t;
    A.bus.emit('color');
  }
  function syncColors() {
    const fg = $('.swatch.fg'), bg = $('.swatch.bg'), hex = $('#hexFg');
    if (fg) fg.style.background = S.fg;
    if (bg) bg.style.background = S.bg;
    if (hex && document.activeElement !== hex) hex.value = S.fg;
  }

  /* ============================ 图层面板 ============================ */
  function buildLayersPanel() {
    const p = $('#layersPanel');
    p.innerHTML = '<div class="panel-head"><span class="title">图层</span><span class="mini" id="layerCount">0 层</span></div>' +
      '<div class="panel-body">' +
      '<div class="layer-head"><select id="blendSel" title="混合模式"></select><div class="op"><input type="range" id="lop" min="0" max="100" step="1"><span class="opv" id="lopv">100</span></div></div>' +
      '<div class="layers" id="layerList"></div>' +
      '<div class="layer-foot">' +
      '<button data-act="new" title="新建图层 (Ctrl+Shift+N)">＋</button>' +
      '<button data-act="dup" title="复制图层 (Ctrl+J)">⧉</button>' +
      '<button data-act="mask" title="添加 / 编辑蒙版">◐</button>' +
      '<button data-act="adjust" title="新建调整图层">◑</button>' +
      '<button data-act="merge" title="向下合并 (Ctrl+E)">⤓</button>' +
      '<button data-act="del" title="删除图层">🗑</button>' +
      '</div>' +
      '<div class="layer-foot"><button class="wide" data-act="stamp">盖印</button><button class="wide" data-act="mergeVisible">合并可见</button><button class="wide" data-act="flatten">拼合</button></div>' +
      '<div class="layer-foot"><button class="wide" data-act="maskDel">删除蒙版</button><button class="wide" data-act="rasterize">栅格化</button></div>' +
      '</div>';
    const sel = p.querySelector('#blendSel');
    Object.keys(A.Blend.map).forEach((k) => {
      const o = document.createElement('option');
      o.value = k; o.textContent = (A.Blend.labels && A.Blend.labels[k]) || k;
      sel.appendChild(o);
    });
    sel.addEventListener('change', () => {
      const d = D(), l = d && d.active();
      if (!l) return;
      const before = l.blend, after = sel.value;
      l.blend = after; d.invalidate();
      d.history.push('混合模式', () => { l.blend = before; d.invalidate(); A.bus.emit('layers', d); },
        () => { l.blend = after; d.invalidate(); A.bus.emit('layers', d); });
      A.bus.emit('layers', d);
    });
    const lop = p.querySelector('#lop'), lopv = p.querySelector('#lopv');
    let opBefore = null;
    const armOp = () => { const d = D(), l = d && d.active(); opBefore = l ? l.opacity : null; };
    lop.addEventListener('pointerdown', armOp);
    lop.addEventListener('focus', armOp);
    lop.addEventListener('input', () => {
      const d = D(), l = d && d.active();
      if (!l) return;
      l.opacity = +lop.value; lopv.textContent = lop.value; d.invalidate();
    });
    lop.addEventListener('change', () => {
      const d = D(), l = d && d.active();
      if (!l || opBefore == null || opBefore === l.opacity) return;
      const before = opBefore, after = l.opacity;
      d.history.push('不透明度', () => { l.opacity = before; d.invalidate(); A.bus.emit('layers', d); },
        () => { l.opacity = after; d.invalidate(); A.bus.emit('layers', d); });
      opBefore = after;
      A.bus.emit('layers', d);
    });
    $$('#layersPanel .layer-foot button').forEach((b) => b.addEventListener('click', () => layerAction(b.dataset.act)));
    const list = p.querySelector('#layerList');
    list.addEventListener('dragover', (e) => e.preventDefault());
    list.addEventListener('drop', (e) => {
      e.preventDefault();
      const row = e.target.closest('.layer');
      if (!row || !dragId) return;
      reorderLayer(dragId, row.dataset.id);
    });
  }
  function refreshLayers() {
    const d = D(), list = $('#layerList');
    if (!list) return;
    const count = $('#layerCount');
    list.innerHTML = '';
    if (!d) {
      if (count) count.textContent = '0 层';
      const blend = $('#blendSel');
      if (blend) blend.disabled = true;
      return;
    }
    if (count) count.textContent = d.layers.length + ' 层';
    d.layers.slice().reverse().forEach((l) => list.appendChild(layerRow(d, l)));
    const act = d.active();
    const blend = $('#blendSel');
    if (blend) { blend.disabled = !act; blend.value = act ? act.blend : 'normal'; }
    const lop = $('#lop'), lopv = $('#lopv');
    if (lop) { lop.disabled = !act; lop.value = act ? act.opacity : 100; }
    if (lopv) lopv.textContent = act ? act.opacity : '100';
    dirtyThumbs = true;
  }
  function layerRow(d, l) {
    const row = mk('div', 'layer' + (l.id === d.activeId ? ' active' : ''));
    row.dataset.id = l.id;
    row.draggable = true;
    const eye = mk('div', 'eye' + (l.visible ? '' : ' off'), l.visible ? '◉' : '○');
    eye.title = l.visible ? '隐藏' : '显示';
    eye.addEventListener('click', (e) => {
      e.stopPropagation();
      l.visible = !l.visible;
      d.invalidate();
      d.history.push('切换可见性', () => { l.visible = !l.visible; d.invalidate(); A.bus.emit('layers', d); },
        () => { l.visible = !l.visible; d.invalidate(); A.bus.emit('layers', d); });
      A.bus.emit('layers', d);
    });
    const thumb = mk('div', 'thumb');
    const tc = document.createElement('canvas'); tc.width = 60; tc.height = 60;
    thumb.appendChild(tc);
    const meta = mk('div', 'meta');
    const nm = mk('div', 'nm', esc(l.name));
    const sub = mk('div', 'sub');
    const tag = l.type === 'text'
      ? (l.text && l.text.mode === 'path' ? '路径文字' : (l.text && l.text.mode === 'paragraph' ? '段落' : '文字'))
      : (l.smartObject ? '智能对象' : (l.type === 'adjust' ? '调整' : '像素'));
    sub.innerHTML = '<span class="tag">' + tag + '</span>'
      + (l.smartObject ? '<span class="grp" title="' + (l.smartObject === 'linked' ? '已从内嵌文件栅格化：' : '内嵌文件不可读，已从合成图裁切：') + esc(l.smartSource || '') + '">' + (l.smartObject === 'linked' ? '↧ 内嵌' : '⚠ 合成图') + '</span>' : '')
      + (l.group ? '<span class="grp" title="' + esc(l.group) + '">📁 ' + esc(l.group.split(' / ').pop()) + '</span>' : '')
      + (l.mask && l.maskEnabled ? '<span>蒙版</span>' : '')
      + (l.effects ? '<span class="fx">fx</span>' : '')
      + (l.opacity < 100 ? '<span>' + Math.round(l.opacity) + '%</span>' : '');
    meta.append(nm, sub);
    row.append(eye, thumb);
    if (l.mask) {
      const mt = mk('div', 'mt' + (l.maskEdit ? ' editing' : ''));
      mt.title = '点击切换蒙版编辑';
      const mc = document.createElement('canvas'); mc.width = 52; mc.height = 52;
      mt.appendChild(mc);
      mt.addEventListener('click', (e) => {
        e.stopPropagation();
        l.maskEdit = !l.maskEdit;
        A.bus.emit('layers', d);
        toast(l.maskEdit ? '正在编辑蒙版（画笔涂黑隐藏）' : '已回到图层内容', 'ok');
      });
      row.appendChild(mt);
    }
    row.appendChild(meta);
    if (l.locked) row.appendChild(mk('div', 'lock', '🔒'));
    if (l.maskEdit) row.appendChild(mk('div', 'badge', '蒙版'));
    row.addEventListener('click', () => { if (d.activeId !== l.id) { d.activeId = l.id; d.invalidate(); A.bus.emit('layers', d); } });
    row.addEventListener('dblclick', () => {
      if (l.type === 'adjust' && l.adjust) { openAdjustDialog(l.adjust.kind, 'adjust', l); return; }
      const input = document.createElement('input');
      input.value = l.name;
      nm.innerHTML = '';
      nm.appendChild(input);
      input.focus(); input.select();
      const commit = () => {
        const before = l.name, after = input.value.trim() || l.name;
        l.name = after;
        d.history.push('重命名图层', () => { l.name = before; A.bus.emit('layers', d); }, () => { l.name = after; A.bus.emit('layers', d); });
        A.bus.emit('layers', d);
      };
      input.addEventListener('blur', commit);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); if (e.key === 'Escape') { input.value = l.name; input.blur(); } });
    });
    row.addEventListener('dragstart', (e) => { dragId = l.id; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', l.id); } catch (err) { } });
    row.addEventListener('dragend', () => { dragId = null; });
    row.addEventListener('dragover', (e) => { if (dragId && dragId !== l.id) { e.preventDefault(); row.classList.add('drag-over'); } });
    row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
    row.addEventListener('drop', (e) => { e.preventDefault(); row.classList.remove('drag-over'); if (dragId && dragId !== l.id) reorderLayer(dragId, l.id); });
    return row;
  }
  function refreshLayerThumbs() {
    const d = D();
    if (!d) return;
    $$('#layerList .layer').forEach((row) => {
      const l = d.layerById(row.dataset.id);
      if (!l) return;
      const cv = row.querySelector('.thumb canvas');
      if (cv) {
        const x = cv.getContext('2d');
        x.clearRect(0, 0, 60, 60);
        const s = Math.min(60 / d.width, 60 / d.height);
        const w = d.width * s, h = d.height * s;
        if (l.type === 'adjust') {
          x.fillStyle = '#324a6b'; x.fillRect(0, 0, 60, 60);
          x.fillStyle = '#9cc7ff'; x.font = 'bold 12px sans-serif'; x.fillText('ADJ', 19, 34);
        } else {
          try { x.drawImage(l.bitmap(d), (60 - w) / 2, (60 - h) / 2, w, h); } catch (e) { }
        }
      }
      const mc = row.querySelector('.mt canvas');
      if (mc && l.mask) {
        const x = mc.getContext('2d');
        x.fillStyle = '#ffffff'; x.fillRect(0, 0, 52, 52);
        try { x.drawImage(l.mask, 0, 0, 52, 52); } catch (e) { }
      }
    });
  }
  function reorderLayer(fromId, toId) {
    const d = D();
    if (!d || fromId === toId) return;
    const from = d.indexOfLayer(fromId);
    if (from < 0) return;
    const layer = d.layers[from];
    d.layers.splice(from, 1);
    const ti = d.indexOfLayer(toId);
    if (ti < 0) { d.layers.splice(from, 0, layer); return; }
    const at = ti + 1;
    d.layers.splice(at, 0, layer);
    d.history.push('调整图层顺序',
      () => { d.layers.splice(at, 1); d.layers.splice(from, 0, layer); d.invalidate(); A.bus.emit('layers', d); },
      () => { d.layers.splice(from, 1); d.layers.splice(at, 0, layer); d.invalidate(); A.bus.emit('layers', d); });
    dragId = null;
    d.invalidate();
    A.bus.emit('layers', d);
  }
  function layerAction(act) {
    const d = D();
    if (!d) return toast('先新建或打开一张图', 'warn');
    const l = d.active();
    const i = d.indexOfLayer(d.activeId);
    switch (act) {
      case 'new': {
        const nl = A.newRaster(d, '图层 ' + (d.layers.length + 1));
        const at = i >= 0 ? i + 1 : undefined;
        d.addLayer(nl, at);
        d.activeId = nl.id;
        d.history.push('新建图层', () => { d.removeLayer(nl.id); d.invalidate(); },
          () => { d.layers.splice(at == null ? d.layers.length : at, 0, nl); d.activeId = nl.id; d.invalidate(); });
        done(d);
        break;
      }
      case 'dup': {
        if (!l) return;
        const cp = l.clone();
        const at = i + 1;
        d.addLayer(cp, at);
        d.activeId = cp.id;
        d.history.push('复制图层', () => { d.removeLayer(cp.id); d.invalidate(); },
          () => { d.layers.splice(at, 0, cp); d.activeId = cp.id; d.invalidate(); });
        done(d);
        break;
      }
      case 'del': {
        if (!l) return;
        const doDel = () => {
          d.removeLayer(l.id);
          d.history.push('删除图层', () => { d.layers.splice(i, 0, l); d.activeId = l.id; d.invalidate(); },
            () => { d.removeLayer(l.id); d.invalidate(); });
          done(d);
        };
        if (A.Prefs && A.Prefs.get('confirmDelete')) {
          confirmDialog('删除图层', '确定删除「' + l.name + '」？可用 Ctrl+Z 撤销。', doDel);
        } else {
          doDel();
        }
        break;
      }
      case 'mask': {
        if (!l) return;
        if (l.mask) { l.maskEdit = !l.maskEdit; A.bus.emit('layers', d); return; }
        structural(d, '添加蒙版', () => P.addMask(d, l));
        break;
      }
      case 'maskDel': {
        if (!l || !l.mask) return toast('该图层没有蒙版', 'warn');
        structural(d, '删除蒙版', () => { l.mask = null; l.maskEdit = false; l.markDirty(); d.invalidate(); A.bus.emit('layers', d); });
        break;
      }
      case 'adjust': adjustPicker(); break;
      case 'merge': {
        if (i <= 0) return toast('下面是背景层，无法向下合并', 'warn');
        structural(d, '向下合并', () => { d.mergeDown(); });
        break;
      }
      case 'mergeVisible': mergeVisible(); break;
      case 'stamp': {
        const comp = U.copyCanvas(d.ensureRender());
        const nl = new A.Layer({ name: '盖印图层', width: d.width, height: d.height, canvas: comp });
        const at = i + 1;
        d.addLayer(nl, at);
        d.activeId = nl.id;
        d.history.push('盖印可见图层', () => { d.removeLayer(nl.id); d.invalidate(); },
          () => { d.layers.splice(at, 0, nl); d.activeId = nl.id; d.invalidate(); });
        done(d);
        toast('已盖印到新图层', 'ok');
        break;
      }
      case 'flatten': structural(d, '拼合图像', () => d.flatten()); break;
      case 'rasterize': {
        if (!l || l.type !== 'text') return toast('请选择一个文字图层', 'warn');
        structural(d, '栅格化文字', () => { l.renderText(); l.type = 'raster'; l.text = null; l.name = '栅格化文字'; l.markDirty(); d.invalidate(); });
        break;
      }
      default: break;
    }
  }
  function mergeVisible() {
    const d = D();
    if (!d) return;
    structural(d, '合并可见图层', () => {
      const comp = U.copyCanvas(d.ensureRender());
      const firstVis = d.layers.findIndex((l) => l.visible);
      const nl = new A.Layer({ name: '合并可见', width: d.width, height: d.height, canvas: comp });
      d.layers = d.layers.filter((l) => !l.visible);
      d.layers.splice(Math.min(firstVis < 0 ? d.layers.length : firstVis, d.layers.length), 0, nl);
      d.activeId = nl.id;
      d.invalidate();
    });
  }

  /* ============================ 历史面板 ============================ */
  function buildHistoryPanel() {
    const p = $('#historyPanel');
    p.innerHTML = '<div class="panel-head"><span class="title">历史记录</span><span class="mini" id="histCount"></span></div><div class="panel-body" id="histList"></div>';
  }
  function refreshHistory() {
    const d = D(), list = $('#histList');
    if (!list) return;
    if (!d) { list.innerHTML = ''; const c = $('#histCount'); if (c) c.textContent = ''; return; }
    const h = d.history;
    let html = '<div class="hrow' + (h.idx < 0 ? ' cur' : '') + '" data-i="-1"><span class="i">0</span><span class="ic">●</span><span>打开</span></div>';
    h.stack.forEach((e, i) => {
      const cls = i === h.idx ? 'cur' : (i > h.idx ? 'future' : '');
      html += '<div class="hrow ' + cls + '" data-i="' + i + '"><span class="i">' + (i + 1) + '</span><span class="ic">✎</span><span>' + esc(e.label) + '</span></div>';
    });
    list.innerHTML = html;
    const c = $('#histCount');
    if (c) c.textContent = h.stack.length + ' 步';
    list.querySelectorAll('.hrow').forEach((row) => row.addEventListener('click', () => {
      h.jump(+row.dataset.i);
      const dd = D();
      if (dd) { dd.invalidate(); A.bus.emit('layers', dd); }
    }));
  }

  /* ============================ 状态栏 ============================ */
  function buildStatus() {
    $('#statusbar').innerHTML = '<span id="sbSize">未打开文档</span><span id="sbPos">—</span><span id="sbSel"></span>' +
      '<div class="zoom"><button id="sbZoomOut" title="缩小">−</button><b id="sbZoom">100%</b><button id="sbZoomIn" title="放大">＋</button></div>' +
      '<span id="sbPrec">RGB / 8 位</span><span id="sbDpi"></span><span id="sbLayers"></span>' +
      '<span class="free">全部功能免费 · 无需登录 · 本地处理</span>';
    $('#sbZoomIn').addEventListener('click', () => { const d = D(); if (d) zoomAt(d, 1.25); });
    $('#sbZoomOut').addEventListener('click', () => { const d = D(); if (d) zoomAt(d, 1 / 1.25); });
  }
  function updateStatus() {
    const d = D();
    const size = $('#sbSize'), zoom = $('#sbZoom'), layers = $('#sbLayers'), sel = $('#sbSel'), dpiEl = $('#sbDpi'), precEl = $('#sbPrec');
    if (!size) return;
    if (!d) {
      size.textContent = '未打开文档';
      if (zoom) zoom.textContent = '100%';
      if (layers) layers.textContent = '';
      if (sel) sel.textContent = '';
      if (dpiEl) dpiEl.textContent = '';
      if (precEl) precEl.textContent = 'RGB / 8 位';
      return;
    }
    size.textContent = d.width + ' × ' + d.height + ' px';
    if (dpiEl) dpiEl.textContent = (d.dpi || 72) + ' dpi';
    if (precEl) precEl.textContent = d.precision === '32' ? 'RGB / 32 位浮点' : (d.precision === '16' ? 'RGB / 16 位精度' : 'RGB / 8 位');
    if (zoom) zoom.textContent = Math.round(d.zoom * 100) + '%';
    if (layers) layers.textContent = d.layers.length + ' 个图层';
    if (sel) sel.textContent = d.sel ? '选区 ' + d.sel.bounds.w + '×' + d.sel.bounds.h : '无选区';
  }
  function updatePos(p) {
    const el = $('#sbPos');
    if (!el) return;
    el.textContent = p ? (Math.round(p.x) + ', ' + Math.round(p.y) + ' px') : '—';
  }

  /* ============================ 命令实现 ============================ */
  function structural(d, label, fn) {
    const before = d.snapshot();
    fn();
    const after = d.snapshot();
    d.history.push(label, () => d.restoreSnapshot(before), () => d.restoreSnapshot(after));
    d.invalidate();
    A.bus.emit('layers', d);
    updateStatus();
  }
  function startTransform() {
    const d = D();
    if (!d) return;
    tfPrevTool = S.tool;
    P.startTransform(d);
    if (P.tf) { S.tool = 'transform'; buildOptions(); setCursor(); A.bus.emit('overlay'); }
  }
  function endTransform(commit) {
    const d = D();
    if (!d) return;
    if (commit) P.commitTransform(d); else P.cancelTransform();
    S.tool = tfPrevTool || 'brush';
    P.setTool(S.tool);
    done(d);
    buildOptions();
  }
  function copySel(merged) {
    const d = D();
    if (!d) return;
    const b = d.sel ? d.sel.bounds : { x: 0, y: 0, w: d.width, h: d.height };
    const src = merged ? d.ensureRender() : (d.active() ? d.active().bitmap(d) : null);
    if (!src) return toast('没有可复制的图层', 'warn');
    const c = U.canvas(b.w, b.h), x = c.getContext('2d');
    x.drawImage(src, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
    if (d.sel) {
      x.globalCompositeOperation = 'destination-in';
      x.drawImage(d.sel.canvas, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
    }
    S.clipboard = { canvas: c, x: b.x, y: b.y };
    toast('已复制 ' + b.w + '×' + b.h + (merged ? '（合并）' : ''), 'ok');
  }
  function pasteClip() {
    const cb = S.clipboard;
    const d = D();
    if (!d) return toast('先打开一个文档再粘贴', 'warn');
    if (!cb) return toast('剪贴板是空的', 'warn');
    const l = A.newRaster(d, '粘贴的图层');
    l.ctx.drawImage(cb.canvas, cb.x, cb.y);
    l.markDirty();
    const at = d.indexOfLayer(d.activeId) + 1;
    d.addLayer(l, at >= 0 ? at : undefined);
    d.activeId = l.id;
    d.history.push('粘贴图层', () => { d.removeLayer(l.id); d.invalidate(); },
      () => { d.layers.splice(at >= 0 ? at : d.layers.length, 0, l); d.activeId = l.id; d.invalidate(); });
    done(d);
    toast('已粘贴为新图层', 'ok');
  }
  function clearActive() {
    const d = D(), l = d && d.active();
    if (!d || !l) return;
    if (l.locked) return toast('图层已锁定', 'warn');
    if (l.type === 'adjust') return toast('调整图层不能清除', 'warn');
    const target = l.mask && l.maskEdit ? l.mask : l.canvas;
    const before = U.copyCanvas(target);
    const x = target.getContext('2d');
    if (d.sel) { x.save(); x.globalCompositeOperation = 'destination-out'; x.drawImage(d.sel.canvas, 0, 0); x.restore(); }
    else x.clearRect(0, 0, d.width, d.height);
    l.markDirty();
    const after = U.copyCanvas(target);
    const put = (cv) => {
      if (l.mask && l.maskEdit) l.mask = U.copyCanvas(cv);
      else { l.canvas = U.copyCanvas(cv); l.ctx = l.canvas.getContext('2d'); }
      l.markDirty(); d.invalidate();
    };
    d.history.push('清除', () => put(before), () => put(after));
    done(d);
  }
  function fillActive(color) {
    const d = D(), l = d && d.active();
    if (!d || !l) return;
    if (l.type === 'adjust') return toast('调整图层不能填充', 'warn');
    const target = l.mask && l.maskEdit ? l.mask : l.canvas;
    const before = U.copyCanvas(target);
    const c = U.canvas(d.width, d.height), x = c.getContext('2d');
    x.fillStyle = color; x.fillRect(0, 0, d.width, d.height);
    if (d.sel) { x.globalCompositeOperation = 'destination-in'; x.drawImage(d.sel.canvas, 0, 0); }
    const tctx = target.getContext('2d');
    tctx.drawImage(c, 0, 0);
    l.markDirty();
    const after = U.copyCanvas(target);
    const put = (cv) => {
      if (l.mask && l.maskEdit) l.mask = U.copyCanvas(cv);
      else { l.canvas = U.copyCanvas(cv); l.ctx = l.canvas.getContext('2d'); }
      l.markDirty(); d.invalidate();
    };
    d.history.push('填充', () => put(before), () => put(after));
    done(d);
  }
  function flipLayer(horizontal) {
    const d = D(), l = d && d.active();
    if (!d || !l) return;
    if (l.type === 'adjust') return toast('调整图层不能翻转', 'warn');
    const before = U.copyCanvas(l.canvas);
    const c = U.canvas(d.width, d.height), x = c.getContext('2d');
    if (horizontal) { x.translate(d.width, 0); x.scale(-1, 1); }
    else { x.translate(0, d.height); x.scale(1, -1); }
    x.drawImage(l.canvas, 0, 0);
    l.canvas = c; l.ctx = c.getContext('2d'); l.markDirty();
    const after = U.copyCanvas(l.canvas);
    const put = (cv) => { l.canvas = U.copyCanvas(cv); l.ctx = l.canvas.getContext('2d'); l.markDirty(); d.invalidate(); };
    d.history.push(horizontal ? '水平翻转' : '垂直翻转', () => put(before), () => put(after));
    done(d);
  }

  async function openPsdFile(f, layered) {
    try {
      toast('正在解析 PSD：' + f.name, 'ok');
      const buf = await f.arrayBuffer();
      if (layered) {
        let parsed = null;
        try { parsed = await A.PSD.parseLayers(buf); } catch (e) { parsed = null; }
        if (parsed && parsed.layers && parsed.layers.length) {
          const d = new A.Doc(parsed.width, parsed.height, f.name.replace(/\.[^.]+$/, ''));
          parsed.layers.forEach((l) => d.addLayer(l));
          d.activeId = parsed.layers[parsed.layers.length - 1].id;
          d.history.clear();
          d._fitted = true;
          S.addDoc(d);
          fitDoc(d); refreshAll();
          toast('已导入 ' + parsed.layers.length + ' 个图层（' + parsed.width + '×' + parsed.height + '，' + parsed.depth + ' 位）', 'ok');
          return;
        }
        toast('这个 PSD 没有可读图层，改读合成图', 'warn');
      }
      const parsed = await A.PSD.parse(buf);
      const d = new A.Doc(parsed.width, parsed.height, f.name.replace(/\.[^.]+$/, ''));
      const l = A.newRaster(d, 'PSD 合成图');
      l.ctx.drawImage(parsed.canvas, 0, 0);
      l.markDirty();
      d.addLayer(l);
      d.history.clear();
      d._fitted = true;
      S.addDoc(d);
      fitDoc(d);
      refreshAll();
      toast('已导入 PSD 合成图 ' + parsed.width + '×' + parsed.height + '（' + parsed.depth + ' 位）', 'ok');
    } catch (e) {
      toast('PSD 导入失败：' + (e && e.message ? e.message : e), 'err');
    }
  }
  let psdInput = null;
  function pickPsd(layered) {
    if (!psdInput) {
      psdInput = document.createElement('input');
      psdInput.type = 'file';
      psdInput.accept = '.psd,image/vnd.adobe.photoshop';
      psdInput.multiple = true;
      psdInput.style.display = 'none';
      psdInput.addEventListener('change', () => {
        const mode = psdInput.dataset.layered === '1';
        Array.prototype.slice.call(psdInput.files || []).forEach((f) => openPsdFile(f, mode));
        psdInput.value = '';
      });
      document.body.appendChild(psdInput);
    }
    psdInput.dataset.layered = layered ? '1' : '0';
    psdInput.click();
  }

  function openImages(files) {
    const list = Array.prototype.slice.call(files || []);
    if (!list.length) return;
    list.forEach((f) => {
      if (/\.aurora$/i.test(f.name)) { openProjectFile(f); return; }
      if (/\.psd$/i.test(f.name) && A.PSD) { openPsdFile(f, true); return; }
      if (/\.png$/i.test(f.name)) { openMaybePng16(f); return; }
      if (f.type && !/^image\//.test(f.type)) { toast('跳过非图片文件：' + f.name, 'warn'); return; }
      const url = URL.createObjectURL(f);
      const img = new Image();
      img.onload = () => {
        const d = new A.Doc(img.naturalWidth, img.naturalHeight, f.name.replace(/\.[^.]+$/, ''));
        const l = A.newRaster(d, '图层 1');
        l.ctx.drawImage(img, 0, 0);
        l.markDirty();
        d.addLayer(l);
        d.history.clear();
        d._fitted = true;
        S.addDoc(d);
        fitDoc(d);
        refreshAll();
        URL.revokeObjectURL(url);
        toast('已打开 ' + f.name, 'ok');
      };
      img.onerror = () => { toast('图片解码失败：' + f.name, 'err'); URL.revokeObjectURL(url); };
      img.src = url;
    });
  }
  /* 16 位 PNG 走自写解码器（浏览器 <img> 会直接降到 8 位且无提示） */
  async function openMaybePng16(f) {
    let buf = null;
    try { buf = await f.arrayBuffer(); } catch (e) { buf = null; }
    const dv = buf ? new DataView(buf) : null;
    const isPng = dv && buf.byteLength > 26 && dv.getUint32(0) === 0x89504E47;
    const depth = isPng ? buf[24] : 8;
    if (!isPng || depth !== 16) {
      const url = URL.createObjectURL(f);
      const img = new Image();
      img.onload = () => {
        const d = new A.Doc(img.naturalWidth, img.naturalHeight, f.name.replace(/\.[^.]+$/, ''));
        const l = A.newRaster(d, '图层 1');
        l.ctx.drawImage(img, 0, 0);
        l.markDirty();
        d.addLayer(l);
        d.history.clear();
        d._fitted = true;
        S.addDoc(d);
        fitDoc(d);
        refreshAll();
        URL.revokeObjectURL(url);
        toast('已打开 ' + f.name, 'ok');
      };
      img.onerror = () => { toast('图片解码失败：' + f.name, 'err'); URL.revokeObjectURL(url); };
      img.src = url;
      return;
    }
    try {
      const r = await U.decodePNG16(buf);
      const d = new A.Doc(r.canvas.width, r.canvas.height, f.name.replace(/\.[^.]+$/, ''));
      const l = A.newRaster(d, '图层 1（16 位）');
      l.ctx.drawImage(r.canvas, 0, 0);
      l.markDirty();
      l.sourceDepth = 16;
      d.addLayer(l);
      d.history.clear();
      d._fitted = true;
      S.addDoc(d);
      fitDoc(d);
      refreshAll();
      toast('已导入 16 位 PNG：' + f.name + '（' + r.canvas.width + '×' + r.canvas.height + '，16→8 位显示）', 'ok');
    } catch (e) {
      toast('16 位 PNG 解码失败：' + e.message, 'err');
    }
  }

  let imgInput = null;
  function pickImages() {
    if (!imgInput) {
      imgInput = document.createElement('input');
      imgInput.type = 'file';
      imgInput.accept = 'image/*,.aurora,.psd';
      imgInput.multiple = true;
      imgInput.style.display = 'none';
      imgInput.addEventListener('change', () => { openImages(imgInput.files); imgInput.value = ''; });
      document.body.appendChild(imgInput);
    }
    imgInput.click();
  }
  let projInput = null;
  function pickProject() {
    if (!projInput) {
      projInput = document.createElement('input');
      projInput.type = 'file';
      projInput.accept = '.aurora,application/json';
      projInput.style.display = 'none';
      projInput.addEventListener('change', () => { if (projInput.files[0]) openProjectFile(projInput.files[0]); projInput.value = ''; });
      document.body.appendChild(projInput);
    }
    projInput.click();
  }
  async function openProjectFile(f) {
    try {
      const txt = await f.text();
      const obj = JSON.parse(txt);
      if (!obj || obj.app !== 'AuroraImageStudio') throw new Error('不是 Aurora 工程文件');
      const d = await A.Doc.fromProject(obj);
      d._fitted = true;
      S.addDoc(d);
      fitDoc(d);
      refreshAll();
      toast('工程已打开：' + d.name, 'ok');
    } catch (e) {
      console.error(e);
      toast('工程打开失败：' + e.message, 'err');
    }
  }
  function saveProject() {
    const d = D();
    if (!d) return toast('没有打开的文档', 'warn');
    const data = JSON.stringify(d.toProject());
    U.download((d.name || '未命名').replace(/[\\/:*?"<>|]+/g, '_') + '.aurora', new Blob([data], { type: 'application/json' }));
    d.dirty = false;
    toast('工程已保存（' + U.formatBytes(data.length) + '）', 'ok');
  }

  /* ============================ 示例作品 ============================ */
  function sampleDoc() {
    const d = new A.Doc(1440, 900, '示例：极光之夜');
    const bg = A.newRaster(d, '夜空');
    const bx = bg.ctx;
    const g = bx.createLinearGradient(0, 0, 0, 900);
    g.addColorStop(0, '#050915'); g.addColorStop(0.42, '#0e1d3e'); g.addColorStop(0.72, '#2a3f6b'); g.addColorStop(1, '#6b4f78');
    bx.fillStyle = g; bx.fillRect(0, 0, 1440, 900);

    const glow = A.newRaster(d, '极光');
    const gx = glow.ctx;
    gx.filter = 'blur(46px)';
    [[200, 230, 560, 320, '#2ef0a5'], [470, 120, 780, 430, '#3ad6ff'], [850, 250, 600, 330, '#9b6bff'], [1180, 90, 420, 300, '#ff7bd5']].forEach(([x, y, w, h, col]) => {
      const rg = gx.createRadialGradient(x, y, 8, x, y, h);
      rg.addColorStop(0, U.rgba(col, 0.55)); rg.addColorStop(0.55, U.rgba(col, 0.22)); rg.addColorStop(1, U.rgba(col, 0));
      gx.fillStyle = rg; gx.beginPath(); gx.ellipse(x, y, w / 2, h / 2, 0.35, 0, Math.PI * 2); gx.fill();
    });
    gx.filter = 'none';
    for (let i = 0; i < 220; i++) {
      const x = Math.random() * 1440, y = Math.random() * 560, r = Math.random() * 1.6 + 0.3;
      gx.fillStyle = 'rgba(255,255,255,' + (Math.random() * 0.7 + 0.2).toFixed(2) + ')';
      gx.beginPath(); gx.arc(x, y, r, 0, Math.PI * 2); gx.fill();
    }

    const hill = A.newRaster(d, '山脊');
    const hx = hill.ctx;
    hx.fillStyle = '#070b16';
    hx.beginPath(); hx.moveTo(0, 900);
    [[0, 710], [150, 620], [300, 690], [470, 545], [640, 655], [820, 520], [980, 640], [1160, 560], [1300, 675], [1440, 590], [1440, 900]].forEach((p) => hx.lineTo(p[0], p[1]));
    hx.closePath(); hx.fill();
    hx.fillStyle = 'rgba(120,200,255,.08)';
    hx.beginPath(); hx.moveTo(0, 790);
    [[0, 760], [280, 800], [620, 770], [980, 815], [1240, 780], [1440, 810], [1440, 900], [0, 900]].forEach((p) => hx.lineTo(p[0], p[1]));
    hx.closePath(); hx.fill();

    const t1 = A.newText(d, 'AURORA', 720, 250, 148);
    Object.assign(t1.text, { align: 'center', weight: 800, color: '#ffffff', letterSpacing: 14, lineHeight: 1.1 });
    t1.name = '标题：AURORA'; t1.renderText();
    const t2 = A.newText(d, '极光图像 · 专业修图，全部免费', 720, 445, 42);
    Object.assign(t2.text, { align: 'center', weight: 400, color: 'rgba(226,240,255,.94)', letterSpacing: 6 });
    t2.name = '副标题'; t2.renderText();
    const t3 = A.newText(d, '无需订阅 · 无需登录 · 本地处理 · 打开即用', 720, 520, 22);
    Object.assign(t3.text, { align: 'center', weight: 400, color: 'rgba(176,208,255,.72)', letterSpacing: 3 });
    t3.name = '说明'; t3.renderText();

    [bg, glow, hill, t1, t2, t3].forEach((l) => d.addLayer(l));
    d.activeId = t1.id;
    d.history.clear();
    d._fitted = true;
    S.addDoc(d);
    fitDoc(d);
    refreshAll();
    toast('示例已载入：试试画笔、文字、调整图层与右上角「功能中心」', 'ok');
  }

  /* ============================ 命令分发 ============================ */
  function run(cmd) {
    const d = D();
    if (!cmd) return;
    if (cmd.indexOf('adjust.') === 0) { openAdjustDialog(cmd.slice(7), 'adjust'); return; }
    if (cmd.indexOf('filter.') === 0) {
      const k = cmd.slice(7);
      if (k === 'auto') { if (!d) return toast('先打开一张图', 'warn'); AD.autoEnhance(d); A.Actions.record({ t: 'enhance', label: '一键增强' }); done(d); toast('已一键增强', 'ok'); }
      else openAdjustDialog(k, 'filter');
      return;
    }
    switch (cmd) {
      case 'file.new': newDocDialog(); break;
      case 'file.open': pickImages(); break;
      case 'file.importPsd': pickPsd(false); break;
      case 'file.importPsdLayers': pickPsd(true); break;
      case 'file.sample': sampleDoc(); break;
      case 'file.openProj': pickProject(); break;
      case 'file.saveProj': saveProject(); break;
      case 'file.export': quickExport(); break;
      case 'file.exportAs': exportDialog(); break;
      case 'file.close': if (d) closeDoc(d); break;

      case 'edit.undo': if (d) { d.history.undo(); done(d); refreshLayers(); } break;
      case 'edit.redo': if (d) { d.history.redo(); done(d); refreshLayers(); } break;
      case 'edit.cut': if (d) { copySel(false); clearActive(); } break;
      case 'edit.copy': if (d) copySel(false); break;
      case 'edit.copyMerged': if (d) copySel(true); break;
      case 'edit.paste': pasteClip(); break;
      case 'edit.clear': if (d) clearActive(); break;
      case 'edit.fillFg': if (d) fillActive(S.fg); break;
      case 'edit.fillBg': if (d) fillActive(S.bg); break;
      case 'edit.transform': startTransform(); break;
      case 'edit.prefs': prefsDialog(); break;
      case 'file.restoreAuto': restoreAutoDialog(); break;

      case 'image.size': imageSizeDialog(); break;
      case 'image.canvasSize': canvasSizeDialog(); break;
      case 'image.rotate90': if (d) { structural(d, '旋转画布', () => d.rotateCanvas(90)); A.Actions.record({ t: 'rotate', deg: 90, label: '旋转 90°' }); } break;
      case 'image.rotate-90': if (d) { structural(d, '旋转画布', () => d.rotateCanvas(-90)); A.Actions.record({ t: 'rotate', deg: -90, label: '旋转 -90°' }); } break;
      case 'image.rotate180': if (d) { structural(d, '旋转画布', () => d.rotateCanvas(180)); A.Actions.record({ t: 'rotate', deg: 180, label: '旋转 180°' }); } break;
      case 'image.flipH': flipLayer(true); break;
      case 'image.flipV': flipLayer(false); break;
      case 'image.cropSel':
        if (!d) break;
        if (!d.sel) { toast('先建立一个选区', 'warn'); break; }
        structural(d, '裁剪到选区', () => d.crop(d.sel.bounds));
        break;
      case 'image.trim': {
        if (!d) break;
        const b = U.alphaBounds(d.ensureRender());
        if (!b) { toast('画面是全透明的，没有可裁剪内容', 'warn'); break; }
        structural(d, '裁掉透明边', () => d.crop(b));
        break;
      }
      case 'image.float': {
        if (!d) break;
        if (!A.Float) { toast('浮点模块未加载', 'err'); break; }
        d.floatRender = !d.floatRender;
        d._floatCache = null;
        toast(d.floatRender ? '浮点合成：开（16 种混合全支持，未知模式自动回退）' : '浮点合成：关', 'ok');
        break;
      }
      case 'image.precision': {
        if (!d) break;
        d.precision = d.precision === '16' ? '32' : (d.precision === '32' ? '8' : '16');
        if (d.precision === '16') toast('已切到 16 位精度：调整按高精度计算并抖动回写，减少渐变条带', 'ok');
        else if (d.precision === '32') toast('已切到 32 位浮点：整幅调整在 Float32 上算，结果留 F32 副本', 'ok');
        else toast('已回到 8 位常规模式', 'warn');
        updateStatus();
        A.bus.emit('docs', d);
        break;
      }

      case 'layer.new': layerAction('new'); break;
      case 'layer.dup': layerAction('dup'); break;
      case 'layer.del': layerAction('del'); break;
      case 'layer.mask': layerAction('mask'); break;
      case 'layer.maskDel': layerAction('maskDel'); break;
      case 'layer.style': layerStyleDialog(); break;
      case 'layer.replaceSmart': replaceSmartContent(); break;
      case 'layer.adjust': adjustPicker(); break;
      case 'layer.merge': layerAction('merge'); break;
      case 'layer.mergeVisible': layerAction('mergeVisible'); break;
      case 'layer.stamp': layerAction('stamp'); break;
      case 'layer.flatten': layerAction('flatten'); break;
      case 'layer.rasterize': layerAction('rasterize'); break;

      case 'select.all': if (d) { d.selectAll(); updateStatus(); } break;
      case 'select.none': if (d) { d.deselect(); updateStatus(); } break;
      case 'select.invert': if (d) { if (!d.sel) { d.selectAll(); } else d.invertSelection(); updateStatus(); } break;
      case 'select.feather': if (d) numberDialog('羽化选区', '半径 (px)', 8, 1, 200, (v) => { d.featherSelection(v); updateStatus(); }); break;
      case 'select.grow': if (d) numberDialog('扩展选区', '像素', 8, 1, 200, (v) => { d.growSelection(v); updateStatus(); }); break;
      case 'select.shrink': if (d) numberDialog('收缩选区', '像素', 8, 1, 200, (v) => { d.growSelection(-v); updateStatus(); }); break;

      case 'view.zoomIn': if (d) zoomAt(d, 1.25); break;
      case 'view.zoomOut': if (d) zoomAt(d, 1 / 1.25); break;
      case 'view.fit': if (d) { fitDoc(d); d._fitted = true; } break;
      case 'view.100': if (d) { d.zoom = 1; centerDoc(d); updateStatus(); } break;
      case 'view.center': if (d) { centerDoc(d); updateStatus(); } break;
      case 'view.grid': gridOn = !gridOn; toast(gridOn ? '网格：开' : '网格：关', 'ok'); break;
      case 'view.rulers': rulersOn = !rulersOn; if (A.Prefs) A.Prefs.set('showRulers', rulersOn); toast(rulersOn ? '标尺：开' : '标尺：关', 'ok'); break;
      case 'view.softProof': {
        if (!d) break;
        d.softProof = !d.softProof;
        d._softCache = null;
        toast(d.softProof ? 'CMYK 软打样：开（仅预览，不改变导出）' : 'CMYK 软打样：关', 'ok');
        break;
      }
      case 'view.proof': proofDialog(); break;
      case 'layer.copyStyle': {
        if (!d) break;
        const l = d.active();
        A.State.styleClip = l && l.effects ? U.clone(l.effects) : null;
        toast(A.State.styleClip ? '已拷贝图层样式' : '这个图层没有样式', A.State.styleClip ? 'ok' : 'warn');
        break;
      }
      case 'layer.pasteStyle': {
        if (!d) break;
        const l = d.active();
        if (!l || !A.State.styleClip) { toast('剪贴板里没有图层样式', 'warn'); break; }
        const before = l.effects ? U.clone(l.effects) : null;
        const after = U.clone(A.State.styleClip);
        l.effects = after; l.markDirty(); d.invalidate();
        d.history.push('粘贴图层样式',
          () => { l.effects = before; l.markDirty(); d.invalidate(); },
          () => { l.effects = after; l.markDirty(); d.invalidate(); });
        A.bus.emit('layers', d);
        toast('已粘贴图层样式', 'ok');
        break;
      }
      case 'view.theme': cycleTheme(); break;
      case 'view.palette': openCmdk(); break;

      case 'extras.center': case 'extras.idphoto': case 'extras.grid': case 'extras.long':
      case 'extras.batch': case 'extras.cutout': case 'extras.white': case 'extras.compress':
      case 'extras.social': case 'extras.upscale': case 'extras.round': case 'extras.enhance':
      case 'extras.shortcuts': case 'extras.about': case 'extras.actions': case 'extras.scripts':
        closeMenu();
        E.open(cmd.slice(7));
        break;
      case 'help.shortcuts': E.open('shortcuts'); break;
      case 'help.welcome': welcomeDialog(); break;
      case 'help.update':
        if (!A.Update) toast('更新模块未加载', 'err');
        else A.Update.checkAndReport({ force: true });
        break;
      case 'help.about': E.open('about'); break;
      default:
        if (cmd && cmd.indexOf('tool.') === 0) { useTool(cmd.slice(5)); break; }
        if (window.console) console.warn('未知命令', cmd);
    }
  }

  /* ============================ 键盘 / 文件 ============================ */
  const KEYMAP = { v: 'move', m: 'marquee', w: 'wand', c: 'crop', p: 'pen', i: 'picker', b: 'brush', n: 'pencil', e: 'eraser', s: 'clone', r: 'smudge', j: 'blur', o: 'dodge', g: 'gradient', k: 'bucket', t: 'text', u: 'shape', h: 'hand', z: 'zoom' };

  function bindKeys() {
    document.addEventListener('keydown', (e) => {
      const t = e.target;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      const d = D();
      const mod = e.ctrlKey || e.metaKey;

      if (e.key === 'Escape') {
        if (typing) { t.blur(); return; }
        const modals = $$('#modals .modal');
        if (modals.length) { const x = modals[modals.length - 1].querySelector('.dlg-head .x'); if (x) x.click(); return; }
        if (openMenu !== null) { closeMenu(); return; }
        if (P.tf) { endTransform(false); return; }
        if (P.pen) { P.cancelPen(); buildOptions(); return; }
        if (P.crop || P.poly || P.stroke) { P.cancel(); done(d); return; }
        return;
      }
      if (e.key === ' ') {
        if (typing) return;
        spaceDown = true; setCursor(); e.preventDefault(); return;
      }
      if (typing) return;
      if (e.key === 'F1') { e.preventDefault(); welcomeDialog(); return; }
      if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); openCmdk(); return; }
      if (mod && e.key === "'") { e.preventDefault(); gridOn = !gridOn; return; }
      if (!d && !mod) return;
      if (!d && ['n', 'o'].indexOf(e.key.toLowerCase()) < 0) return;

      if (e.key === 'Enter') {
        if (P.pen) { P.finishPen(d); done(d); buildOptions(); }
        else if (P.tf) endTransform(true);
        else if (P.crop) { if (P.commitCrop(d)) done(d); }
        else if (P.poly && P.poly.pts.length > 2) P.dblclick(d, P.poly.pts[P.poly.pts.length - 1]);
        e.preventDefault();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (e.altKey) { fillActive(S.fg); e.preventDefault(); return; }
        if (mod) { fillActive(S.bg); e.preventDefault(); return; }
        clearActive();
        e.preventDefault();
        return;
      }
      if (e.key.indexOf('Arrow') === 0) {
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : (e.key === 'ArrowRight' ? step : 0);
        const dy = e.key === 'ArrowUp' ? -step : (e.key === 'ArrowDown' ? step : 0);
        P.nudge(dx, dy);
        done(d);
        e.preventDefault();
        return;
      }

      if (mod) {
        const k = e.key.toLowerCase();
        let handled = true;
        switch (k) {
          case 'z': if (e.shiftKey) d.history.redo(); else d.history.undo(); done(d); refreshLayers(); break;
          case 'y': d.history.redo(); done(d); refreshLayers(); break;
          case 'a': d.selectAll(); updateStatus(); break;
          case 'd': d.deselect(); updateStatus(); break;
          case 'i': if (e.shiftKey) { if (d.sel) d.invertSelection(); else d.selectAll(); updateStatus(); } else handled = false; break;
          case 'j': layerAction('dup'); break;
          case 'e':
            if (e.altKey && e.shiftKey) layerAction('stamp');
            else if (e.shiftKey) layerAction('mergeVisible');
            else layerAction('merge');
            break;
          case 'n': if (e.shiftKey) layerAction('new'); else newDocDialog(); break;
          case 't': startTransform(); break;
          case ',': prefsDialog(); break;
          case 'r': run('view.rulers'); break;
          case 'c': if (e.shiftKey) copySel(true); else copySel(false); break;
          case 'x': copySel(false); clearActive(); break;
          case 'v': pasteClip(); break;
          case 's': if (e.shiftKey) exportDialog(); else quickExport(); break;
          case 'o': pickImages(); break;
          case 'w': if (d) closeDoc(d); break;
          case '0': fitDoc(d); d._fitted = true; break;
          case '1': d.zoom = 1; centerDoc(d); updateStatus(); break;
          case '=': case '+': zoomAt(d, 1.25); break;
          case '-': zoomAt(d, 1 / 1.25); break;
          default: handled = false;
        }
        if (handled) e.preventDefault();
        return;
      }
      if (e.altKey) return;

      const k = e.key.toLowerCase();
      if (KEYMAP[k]) {
        useTool(k === 'o' && e.shiftKey ? 'burn' : KEYMAP[k]);
        e.preventDefault();
        return;
      }
      if (k === 'l') { useTool(e.shiftKey ? 'poly' : 'lasso'); e.preventDefault(); return; }
      if (k === 'x') { swapColors(); e.preventDefault(); return; }
      if (k === 'd') { S.setColor('fg', '#ffffff'); S.setColor('bg', '#000000'); e.preventDefault(); return; }
      if (k === '[') { syncQuick('size', P.opts.size = clamp(P.opts.size - 5, 1, 500)); e.preventDefault(); return; }
      if (k === ']') { syncQuick('size', P.opts.size = clamp(P.opts.size + 5, 1, 500)); e.preventDefault(); return; }
      if (/^[0-9]$/.test(k)) {
        const v = k === '0' ? 100 : +k * 10;
        P.opts.opacity = v; syncQuick('opacity', v); e.preventDefault(); return;
      }
      if (k === 'f6' && e.shiftKey) { run('select.feather'); e.preventDefault(); }
    });
    document.addEventListener('keyup', (e) => {
      if (e.key === ' ') { spaceDown = false; setCursor(); }
    });
  }
  function bindFiles() {
    const hasFiles = (e) => e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0;
    const stage = $('#stage'), dz = $('#dropzone');
    stage.addEventListener('dragenter', (e) => { if (hasFiles(e)) { e.preventDefault(); dz.hidden = false; } });
    stage.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); dz.hidden = false; } });
    stage.addEventListener('dragleave', (e) => { if (!stage.contains(e.relatedTarget)) dz.hidden = true; });
    stage.addEventListener('drop', (e) => { e.preventDefault(); dz.hidden = true; if (e.dataTransfer.files.length) openImages(e.dataTransfer.files); });
    window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
    window.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); dz.hidden = true;
      if (e.dataTransfer.files.length) openImages(e.dataTransfer.files);
    });
    window.addEventListener('paste', (e) => {
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      const files = [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].kind === 'file') { const f = items[i].getAsFile(); if (f) files.push(f); }
      }
      if (files.length) { e.preventDefault(); openImages(files); }
    });
  }

  /* ============================ 事件绑定 / 初始化 ============================ */
  function bindBus() {
    A.bus.on('tool', () => { setActiveToolUI(); buildOptions(); setCursor(); });
    A.bus.on('layers', (d) => {
      if (d !== D()) return;
      refreshLayers(); refreshHistory(); updateStatus(); maybeRefreshOptions();
    });
    A.bus.on('history', (d) => { if (d === D()) refreshHistory(); });
    A.bus.on('docs', () => { refreshTabs(); refreshLayers(); refreshHistory(); updateStatus(); maybeRefreshOptions(); setCursor(); });
    A.bus.on('invalidate', (d) => { if (d === D()) dirtyThumbs = true; });
    A.bus.on('rendered', (d) => { if (d === D()) { dirtyThumbs = true; updateStatus(); } });
    A.bus.on('selection', () => updateStatus());
    A.bus.on('color', () => syncColors());
    A.bus.on('toast', (msg, kind) => showToast(msg, kind));
    A.bus.on('text:new', (l) => {
      Object.assign(l.text, { family: P.opts.font.family, weight: P.opts.font.weight, color: P.opts.font.color, align: P.opts.font.align, italic: P.opts.font.italic });
      l.renderText(); l.markDirty();
      useTool('text');
      setTimeout(() => { const inp = $('#textValue'); if (inp) { inp.focus(); inp.select(); } }, 60);
    });
  }
  function showToast(msg, kind) {
    const box = $('#toasts');
    if (!box) return;
    const t = mk('div', 'toast' + (kind ? ' ' + kind : ''), esc(msg));
    box.appendChild(t);
    setTimeout(() => {
      t.style.transition = 'opacity .25s'; t.style.opacity = '0';
      setTimeout(() => t.remove(), 260);
    }, 2600);
  }

  /* ============================ 外观 / 主题 ============================ */
  const THEME_KEY = 'aurora.theme';
  let themeMode = 'dark';
  try { themeMode = localStorage.getItem(THEME_KEY) || 'dark'; } catch (e) { themeMode = 'dark'; }
  const darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  let stageBg = '#0c1018';
  function resolvedTheme() { return themeMode === 'auto' ? ((darkQuery && !darkQuery.matches) ? 'light' : 'dark') : themeMode; }
  function applyTheme() {
    const r = resolvedTheme();
    document.documentElement.dataset.theme = r;
    stageBg = getComputedStyle(document.documentElement).getPropertyValue('--stage-bg').trim() || (r === 'light' ? '#e7ecf5' : '#0c1018');
    const b = $('#themeBtn');
    if (b) { b.textContent = themeMode === 'auto' ? '◑' : (r === 'dark' ? '◐' : '☀'); b.title = '外观：' + ({ dark: '深色', light: '浅色', auto: '跟随系统' })[themeMode]; }
  }
  function cycleTheme() {
    themeMode = themeMode === 'dark' ? 'light' : (themeMode === 'light' ? 'auto' : 'dark');
    try { localStorage.setItem(THEME_KEY, themeMode); } catch (e) { /* ignore */ }
    applyTheme();
    toast('外观：' + ({ dark: '深色', light: '浅色', auto: '跟随系统' })[themeMode], 'ok');
  }
  if (darkQuery && darkQuery.addEventListener) darkQuery.addEventListener('change', () => { if (themeMode === 'auto') applyTheme(); });

  /* ============================ 网格 / 标尺 ============================ */
  let gridOn = false, rulersOn = !!(A.Prefs && A.Prefs.get('showRulers'));
  function drawGuides(ctx, d) {
    const r = d.zoom, ox = d.ox, oy = d.oy, w = d.width * r, h = d.height * r;
    const dark = document.documentElement.dataset.theme !== 'light';
    if (gridOn) {
      let step = 50;
      while (step * r < 14) step *= 2;
      ctx.save();
      ctx.beginPath(); ctx.rect(ox, oy, w, h); ctx.clip();
      ctx.strokeStyle = dark ? 'rgba(120,170,255,.18)' : 'rgba(40,80,150,.16)';
      ctx.lineWidth = 1;
      for (let x = step; x < d.width; x += step) {
        const sx = Math.round(ox + x * r) + 0.5;
        ctx.beginPath(); ctx.moveTo(sx, oy); ctx.lineTo(sx, oy + h); ctx.stroke();
      }
      for (let y = step; y < d.height; y += step) {
        const sy = Math.round(oy + y * r) + 0.5;
        ctx.beginPath(); ctx.moveTo(ox, sy); ctx.lineTo(ox + w, sy); ctx.stroke();
      }
      ctx.strokeStyle = dark ? 'rgba(46,230,197,.5)' : 'rgba(20,120,140,.45)';
      ctx.beginPath();
      ctx.moveTo(Math.round(ox + w / 2) + 0.5, oy); ctx.lineTo(Math.round(ox + w / 2) + 0.5, oy + h);
      ctx.moveTo(ox, Math.round(oy + h / 2) + 0.5); ctx.lineTo(ox + w, Math.round(oy + h / 2) + 0.5);
      ctx.stroke();
      ctx.restore();
    }
    if (rulersOn) {
      const T = 20;
      ctx.save();
      ctx.fillStyle = dark ? 'rgba(9,13,21,.82)' : 'rgba(255,255,255,.88)';
      ctx.fillRect(0, 0, W, T); ctx.fillRect(0, 0, T, H);
      ctx.strokeStyle = dark ? 'rgba(90,110,145,.5)' : 'rgba(120,138,165,.5)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, T + 0.5); ctx.lineTo(W, T + 0.5); ctx.moveTo(T + 0.5, 0); ctx.lineTo(T + 0.5, H); ctx.stroke();
      let step = 50; while (step * r < 34) step *= 2;
      ctx.fillStyle = dark ? 'rgba(180,198,224,.85)' : 'rgba(60,78,105,.9)';
      ctx.font = '9px ui-monospace,Consolas,monospace';
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      for (let x = 0; x <= d.width; x += step) {
        const sx = Math.round(ox + x * r) + 0.5;
        if (sx < T || sx > W) continue;
        ctx.beginPath(); ctx.moveTo(sx, T); ctx.lineTo(sx, T - 5); ctx.stroke();
        ctx.fillText(String(x), sx + 3, 9);
      }
      for (let y = 0; y <= d.height; y += step) {
        const sy = Math.round(oy + y * r) + 0.5;
        if (sy < T || sy > H) continue;
        ctx.beginPath(); ctx.moveTo(T, sy); ctx.lineTo(T - 5, sy); ctx.stroke();
        const lbl = String(y);
        for (let i = 0; i < lbl.length; i++) ctx.fillText(lbl[i], 2, sy + 8 + i * 8);
      }
      const b = $('#stage').getBoundingClientRect();
      ctx.fillStyle = dark ? 'rgba(9,13,21,.95)' : 'rgba(255,255,255,.95)';
      ctx.fillRect(0, 0, T, T);
      ctx.restore();
      void b;
    }
  }

  /* ============================ 命令面板 ============================ */
  let cmdkEl = null, cmdkInput = null, cmdkListEl = null, cmdkIndex = 0, cmdkRows = [];
  function commandEntries() {
    const out = [];
    MENUS.forEach((m) => m.items.forEach((it) => {
      if (!it.cmd || it.sep || it.grp) return;
      out.push({ label: it.t, cmd: it.cmd, group: m.name, sc: it.sc || '' });
    }));
    TOOL_ORDER.forEach((k) => {
      const t = P.TOOLS && P.TOOLS[k];
      out.push({ label: '工具：' + ((t && t.name) || k), cmd: 'tool.' + k, group: '工具', sc: KEYS[k] || '' });
    });
    out.push({ label: '切换外观（深色 / 浅色 / 跟随系统）', cmd: 'view.theme', group: '视图', sc: '' });
    return out;
  }
  function closeCmdk() { if (cmdkEl) { cmdkEl.remove(); cmdkEl = null; cmdkInput = null; cmdkListEl = null; cmdkRows = []; } }
  function runCmdk(i) {
    const row = cmdkRows[i];
    closeCmdk();
    if (row) run(row.cmd);
  }
  function paintCmdk() {
    if (!cmdkListEl) return;
    const q = cmdkInput.value.trim().toLowerCase();
    const all = commandEntries();
    const rows = q ? all.filter((x) => (x.label + ' ' + x.group + ' ' + x.cmd).toLowerCase().indexOf(q) >= 0) : all.slice(0, 60);
    cmdkRows = rows.slice(0, 60);
    cmdkIndex = Math.min(cmdkIndex, Math.max(0, cmdkRows.length - 1));
    cmdkListEl.innerHTML = '';
    if (!cmdkRows.length) { cmdkListEl.appendChild(mk('div', 'cmdk-empty', '没有匹配的命令')); return; }
    cmdkRows.forEach((row, i) => {
      const el = mk('div', 'cmdk-item' + (i === cmdkIndex ? ' on' : ''));
      el.innerHTML = '<span>' + esc(row.label) + '</span><span class="tag">' + esc(row.group) + '</span>' + (row.sc ? '<span class="k">' + esc(row.sc) + '</span>' : '<span class="k">' + esc(row.cmd) + '</span>');
      el.addEventListener('mouseenter', () => { cmdkIndex = i; $$('.cmdk-item').forEach((x, j) => x.classList.toggle('on', j === i)); });
      el.addEventListener('click', () => runCmdk(i));
      cmdkListEl.appendChild(el);
    });
    const on = cmdkListEl.querySelector('.cmdk-item.on');
    if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
  }
  function openCmdk() {
    closeCmdk();
    cmdkEl = mk('div', 'cmdk');
    const box = mk('div', 'cmdk-box');
    const bar = mk('div', 'bar');
    bar.appendChild(mk('span', null, '⌕'));
    cmdkInput = mk('input', 'cmdk-input');
    cmdkInput.placeholder = '搜索命令、工具、功能…（Ctrl+K）';
    bar.appendChild(cmdkInput);
    cmdkListEl = mk('div', 'cmdk-list');
    const hint = mk('div', 'cmdk-hint');
    hint.innerHTML = '<span>↑↓ 选择</span><span>Enter 执行</span><span>Esc 关闭</span>';
    box.append(bar, cmdkListEl, hint);
    cmdkEl.appendChild(box);
    cmdkEl.addEventListener('pointerdown', (e) => { if (e.target === cmdkEl) closeCmdk(); });
    cmdkInput.addEventListener('input', () => { cmdkIndex = 0; paintCmdk(); });
    cmdkInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { closeCmdk(); return; }
      if (e.key === 'ArrowDown') { cmdkIndex = Math.min(cmdkIndex + 1, cmdkRows.length - 1); paintCmdk(); e.preventDefault(); return; }
      if (e.key === 'ArrowUp') { cmdkIndex = Math.max(cmdkIndex - 1, 0); paintCmdk(); e.preventDefault(); return; }
      if (e.key === 'Enter') { runCmdk(cmdkIndex); e.preventDefault(); }
    });
    document.body.appendChild(cmdkEl);
    cmdkIndex = 0;
    paintCmdk();
    setTimeout(() => cmdkInput && cmdkInput.focus(), 20);
  }

  /* ============================ 图层样式 ============================ */
  function fxRange(id, label, min, max, val) {
    return '<div class="fx-row"><label>' + label + '</label><input type="range" id="' + id + '" min="' + min + '" max="' + max + '" value="' + val + '"><span class="v" id="' + id + 'V">' + val + '</span></div>';
  }
  function fxColor(id, label, val) {
    return '<div class="fx-row"><label>' + label + '</label><input type="color" id="' + id + '" value="' + val + '"><span class="v"></span></div>';
  }
  function emptyEffects() {
    return {
      shadow: { on: false, color: '#000000', opacity: 45, blur: 24, dist: 10, angle: 120 },
      glow: { on: false, color: '#7c5cff', opacity: 60, size: 18 },
      stroke: { on: false, color: '#ffffff', opacity: 100, width: 3 },
      innerShadow: { on: false, color: '#000000', opacity: 55, blur: 8, dist: 6, angle: 120 },
      colorOverlay: { on: false, color: '#ffcc00', opacity: 100 },
      gradientOverlay: { on: false, color1: '#ff5f6d', color2: '#7c5cff', opacity: 100, angle: 90, style: 'linear' },
      bevel: { on: false, size: 6, opacity: 60, highlight: '#ffffff', shadowColor: '#000000' },
      patternOverlay: { on: false, kind: 'stripe', color: '#ffffff', opacity: 45 }
    };
  }
  const FX_LABELS = {
    shadow: '投影', glow: '外发光', stroke: '描边', innerShadow: '内阴影',
    bevel: '斜面和浮雕', colorOverlay: '颜色叠加', patternOverlay: '图案叠加', gradientOverlay: '渐变叠加'
  };
  const DEFAULT_FX = ['shadow', 'glow', 'stroke', 'innerShadow', 'bevel', 'colorOverlay', 'patternOverlay', 'gradientOverlay'];
  /* 替换智能对象内容：把图片按「填满图层框」的方式重画进该层 */
  function replaceSmartContent() {
    const d = S.activeDoc();
    if (!d) return;
    const l = d.active();
    if (!l) return toast('先选中一个图层', 'warn');
    if (!l.smartObject) return toast('这个图层不是智能对象（PSD 导入的智能对象才有）', 'warn');
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.onchange = async () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      let src;
      try { src = await U.loadImage(URL.createObjectURL(f)); } catch (e) { return toast('图片读不出来：' + e.message, 'err'); }
      const before = U.copyCanvas(l.canvas);
      const c = l.ctx;
      const sw = l.canvas.width, sh = l.canvas.height;
      const k = Math.max(sw / src.width, sh / src.height);
      const w = Math.round(src.width * k), h = Math.round(src.height * k);
      c.save();
      c.clearRect(0, 0, sw, sh);
      c.imageSmoothingQuality = 'high';
      c.drawImage(src, Math.round((sw - w) / 2), Math.round((sh - h) / 2), w, h);
      c.restore();
      l.markDirty();
      l.smartSource = f.name || '外部图片';
      const after = U.copyCanvas(l.canvas);
      d.history.push('替换智能对象内容', () => { l.ctx.clearRect(0, 0, sw, sh); l.ctx.drawImage(before, 0, 0); l.markDirty(); },
        () => { l.ctx.clearRect(0, 0, sw, sh); l.ctx.drawImage(after, 0, 0); l.markDirty(); });
      d.invalidate(); A.bus.emit('layers', d); updateStatus();
      toast('已替换智能对象内容：' + (f.name || '外部图片'));
    };
    inp.click();
  }

  /* 新手引导：首次启动自动出现一次，之后可以从「帮助 → 新手引导」或 F1 再打开。
     目标只有一个——让没用过 PS 的人三分钟内知道「图从哪来、怎么改、怎么批量」。 */
  function welcomeDialog() {
    const body = mk('div', 'welcome');
    const card = (n, title, text, keys) => ''
      + '<div class="wc"><div class="wc-n">' + n + '</div><div class="wc-t">' + esc(title) + '</div>'
      + '<div class="wc-d">' + text + '</div>'
      + (keys ? '<div class="wc-k">' + keys.map((k) => '<kbd>' + esc(k) + '</kbd>').join(' ') + '</div>' : '')
      + '</div>';
    body.innerHTML = ''
      + '<p class="wc-lead">不用注册、不联网也能用。下面四件事覆盖了 90% 的日常需求。</p>'
      + card(1, '把图弄进来', '直接把图片拖到窗口任意位置；或用「文件 → 打开」。想要空白画布就用「新建」，里面备了 A4、电商主图、头像等常用尺寸。', ['Ctrl+O', 'Ctrl+N'])
      + card(2, '动手改一改', '左侧一列是工具，鼠标停上去有名字。改笔刷大小/硬度/流量在顶部选项栏。画错了就撤销。', ['V', 'B', 'E', 'T', 'Ctrl+Z'])
      + card(3, '分层与效果', '右边「图层」面板：双击图层打开图层样式（投影 / 外发光 / 描边 / 渐变…，勾上就有）；「调整」类图层（亮度、色阶、曲线）不破坏原图，随时改。', ['Ctrl+J'])
      + card(4, '一次做一批', '点右上角「功能中心」：九宫格切图、长图拼接、批量套动作、AI 抠图、压缩到指定体积都在这里。批量前可以先预检、勾选要处理的那几张。', [])
      + '<p class="wc-foot">找不到功能就按 <kbd>Ctrl+K</kbd> 搜命令名；按 <kbd>F1</kbd> 随时回到这个窗口。</p>';
    askDialog('欢迎使用 Aurora 极光图像', body, [
      { label: '看示例作品', ghost: true, onClick: () => { run('file.sample'); } },
      { label: '快捷键一览', ghost: true, onClick: () => { run('help.shortcuts'); } },
      { label: '开始使用', primary: true }
    ], { sticky: true, onClose: () => { A.Prefs.set('onboarded', true); } });
  }

  function layerStyleDialog() {
    const d = D();
    if (!d) return toast('先打开一张图', 'warn');
    const l = d.active();
    if (!l) return;
    if (l.type === 'adjust') return toast('调整图层不支持图层样式', 'warn');
    const base = emptyEffects();
    const src = l.effects || {};
    ['shadow', 'glow', 'stroke', 'innerShadow', 'colorOverlay', 'gradientOverlay', 'bevel', 'patternOverlay'].forEach((k) => { if (src[k]) base[k] = Object.assign(base[k], src[k]); });
    const before = l.effects ? U.clone(l.effects) : null;
    const body = mk('div');
    body.innerHTML = ''
      + '<div class="fx-block"><h4><input type="checkbox" id="fxShadowOn"' + (base.shadow.on ? ' checked' : '') + '> 投影 Drop Shadow</h4>'
      + fxColor('fxShadowColor', '颜色', base.shadow.color)
      + fxRange('fxShadowOp', '不透明度', 0, 100, base.shadow.opacity)
      + fxRange('fxShadowBlur', '模糊', 0, 80, base.shadow.blur)
      + fxRange('fxShadowDist', '距离', 0, 80, base.shadow.dist)
      + fxRange('fxShadowAngle', '角度', -180, 180, base.shadow.angle)
      + '</div>'
      + '<div class="fx-block"><h4><input type="checkbox" id="fxGlowOn"' + (base.glow.on ? ' checked' : '') + '> 外发光 Outer Glow</h4>'
      + fxColor('fxGlowColor', '颜色', base.glow.color)
      + fxRange('fxGlowOp', '不透明度', 0, 100, base.glow.opacity)
      + fxRange('fxGlowSize', '大小', 0, 80, base.glow.size)
      + '</div>'
      + '<div class="fx-block"><h4><input type="checkbox" id="fxStrokeOn"' + (base.stroke.on ? ' checked' : '') + '> 描边 Stroke</h4>'
      + fxColor('fxStrokeColor', '颜色', base.stroke.color)
      + fxRange('fxStrokeOp', '不透明度', 0, 100, base.stroke.opacity)
      + fxRange('fxStrokeW', '宽度', 1, 24, base.stroke.width)
      + '</div>'
      + '<div class="fx-block"><h4><input type="checkbox" id="fxInnerOn"' + (base.innerShadow.on ? ' checked' : '') + '> 内阴影 Inner Shadow</h4>'
      + fxColor('fxInnerColor', '颜色', base.innerShadow.color)
      + fxRange('fxInnerOp', '不透明度', 0, 100, base.innerShadow.opacity)
      + fxRange('fxInnerBlur', '模糊', 0, 60, base.innerShadow.blur)
      + fxRange('fxInnerDist', '距离', 0, 60, base.innerShadow.dist)
      + fxRange('fxInnerAngle', '角度', -180, 180, base.innerShadow.angle)
      + '</div>'
      + '<div class="fx-block"><h4><input type="checkbox" id="fxColorOn"' + (base.colorOverlay.on ? ' checked' : '') + '> 颜色叠加 Color Overlay</h4>'
      + fxColor('fxColorOv', '颜色', base.colorOverlay.color)
      + fxRange('fxColorOp', '不透明度', 0, 100, base.colorOverlay.opacity)
      + '</div>'
      + '<div class="fx-block"><h4><input type="checkbox" id="fxGradOn"' + (base.gradientOverlay.on ? ' checked' : '') + '> 渐变叠加 Gradient Overlay</h4>'
      + fxColor('fxGradA', '起色', base.gradientOverlay.color1)
      + fxColor('fxGradB', '终色', base.gradientOverlay.color2)
      + '<div class="fx-row"><label>类型</label><select id="fxGradStyle"><option value="linear">线性</option><option value="radial">径向</option></select><span class="v"></span></div>'
      + fxRange('fxGradOp', '不透明度', 0, 100, base.gradientOverlay.opacity)
      + fxRange('fxGradAngle', '角度', -180, 180, base.gradientOverlay.angle)
      + '</div>'
      + '<div class="fx-block"><h4><input type="checkbox" id="fxBevelOn"' + (base.bevel.on ? ' checked' : '') + '> 斜面和浮雕 Bevel</h4>'
      + fxColor('fxBevelHi', '高光', base.bevel.highlight)
      + fxColor('fxBevelLo', '阴影', base.bevel.shadowColor)
      + fxRange('fxBevelSize', '大小', 1, 40, base.bevel.size)
      + fxRange('fxBevelOp', '不透明度', 0, 100, base.bevel.opacity)
      + '</div>'
      + '<div class="fx-block"><h4><input type="checkbox" id="fxPatOn"' + (base.patternOverlay.on ? ' checked' : '') + '> 图案叠加 Pattern Overlay</h4>'
      + '<div class="fx-row"><label>图案</label><select id="fxPatKind"><option value="stripe">斜纹</option><option value="dot">圆点</option><option value="checker">棋盘</option><option value="grid">网格</option></select><span class="v"></span></div>'
      + fxColor('fxPatColor', '颜色', base.patternOverlay.color)
      + fxRange('fxPatOp', '不透明度', 0, 100, base.patternOverlay.opacity)
      + '</div>'
      + '<div class="fx-block" id="fxOrderBlock"><h4>样式顺序</h4><div class="fx-order" id="fxOrder"></div>'
      + '<div class="row"><button id="fxUp">↑ 上移</button><button id="fxDown">↓ 下移</button></div>'
      + '<div class="hint">点选顺序里的样式，用「上移 / 下移」调整叠加先后（投影/发光/描边在图层下方，叠加类在上方）。</div></div>'
      + '<div class="fx-block" id="fxPresetBlock"><h4>样式预设</h4>'
      + '<div class="row"><input id="fxPresetName" placeholder="预设名称" style="flex:1;min-width:0"><button id="fxSavePreset">存为预设</button></div>'
      + '<div class="row"><select id="fxPresetSel" style="flex:1;min-width:0"></select><button id="fxApplyPreset">应用</button><button id="fxDelPreset">删除</button></div>'
      + '<div class="row"><button id="fxExpPreset">导出预设文件…</button><button id="fxImpPreset">导入预设…</button><input type="file" id="fxPresetFile" accept=".json" hidden></div>'
      + '<div class="hint">预设保存在本机，可跨文档复用；应用后仍可用历史记录撤销。</div></div>'
      + '<div class="hint">样式是非破坏性的，只影响显示与导出，不改动原始像素；可用历史记录撤销。</div>';
    const read = () => ({
      shadow: {
        on: $('#fxShadowOn').checked, color: $('#fxShadowColor').value, opacity: +$('#fxShadowOp').value,
        blur: +$('#fxShadowBlur').value, dist: +$('#fxShadowDist').value, angle: +$('#fxShadowAngle').value
      },
      glow: { on: $('#fxGlowOn').checked, color: $('#fxGlowColor').value, opacity: +$('#fxGlowOp').value, size: +$('#fxGlowSize').value },
      stroke: { on: $('#fxStrokeOn').checked, color: $('#fxStrokeColor').value, opacity: +$('#fxStrokeOp').value, width: +$('#fxStrokeW').value },
      innerShadow: {
        on: $('#fxInnerOn').checked, color: $('#fxInnerColor').value, opacity: +$('#fxInnerOp').value,
        blur: +$('#fxInnerBlur').value, dist: +$('#fxInnerDist').value, angle: +$('#fxInnerAngle').value
      },
      colorOverlay: { on: $('#fxColorOn').checked, color: $('#fxColorOv').value, opacity: +$('#fxColorOp').value },
      gradientOverlay: {
        on: $('#fxGradOn').checked, color1: $('#fxGradA').value, color2: $('#fxGradB').value,
        opacity: +$('#fxGradOp').value, angle: +$('#fxGradAngle').value, style: $('#fxGradStyle').value
      },
      bevel: {
        on: $('#fxBevelOn').checked, size: +$('#fxBevelSize').value, opacity: +$('#fxBevelOp').value,
        highlight: $('#fxBevelHi').value, shadowColor: $('#fxBevelLo').value
      },
      patternOverlay: { on: $('#fxPatOn').checked, kind: $('#fxPatKind').value, color: $('#fxPatColor').value, opacity: +$('#fxPatOp').value },
      order: orderDraft.slice()
    });
    let orderDraft = (Array.isArray(base.order) ? base.order.slice() : DEFAULT_FX.slice());
    const orderBox = body.querySelector('#fxOrder');
    const orderIds = { shadow: 'ShadowOn', glow: 'GlowOn', stroke: 'StrokeOn', innerShadow: 'InnerOn', bevel: 'BevelOn', colorOverlay: 'ColorOn', patternOverlay: 'PatOn', gradientOverlay: 'GradOn' };
    const paintOrder = () => {
      orderBox.innerHTML = '';
      orderDraft.forEach((k) => {
        const cb = $('#fx' + orderIds[k]);
        const b = mk('button', 'chip', FX_LABELS[k] || k);
        b.dataset.k = k;
        if (cb && cb.checked) b.classList.add('on');
        if (k === orderSel) b.classList.add('sel');
        b.onclick = () => { orderSel = k; paintOrder(); };
        orderBox.appendChild(b);
      });
    };
    let orderSel = null;
    const moveOrder = (dir) => {
      if (!orderSel) return;
      const i = orderDraft.indexOf(orderSel);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= orderDraft.length) return;
      orderDraft.splice(j, 0, orderDraft.splice(i, 1)[0]);
      paintOrder();
      current = read(); apply(current);
    };
    /* 注意：body 这时还没挂到 document 上，必须用 body.querySelector，不能全局 $() */
    const fxUpBtn = body.querySelector('#fxUp');
    const fxDownBtn = body.querySelector('#fxDown');
    if (fxUpBtn) fxUpBtn.onclick = () => moveOrder(-1);
    if (fxDownBtn) fxDownBtn.onclick = () => moveOrder(1);
    orderDraft = orderDraft.concat(DEFAULT_FX.filter((k) => orderDraft.indexOf(k) < 0));
    paintOrder();
    const gradSel = body.querySelector('#fxGradStyle');
    const patSel = body.querySelector('#fxPatKind');
    if (gradSel) gradSel.value = base.gradientOverlay.style || 'linear';
    if (patSel) patSel.value = base.patternOverlay.kind || 'stripe';
    let current = U.clone(base);
    let committed = false;
    const apply = (v) => { l.effects = v; l.markDirty(); d.invalidate(); A.bus.emit('layers', d); };
    body.addEventListener('input', () => {
      current = read();
      ['ShadowOp', 'ShadowBlur', 'ShadowDist', 'ShadowAngle', 'GlowOp', 'GlowSize', 'StrokeOp', 'StrokeW',
        'InnerOp', 'InnerBlur', 'InnerDist', 'InnerAngle', 'ColorOp', 'GradOp', 'GradAngle',
        'BevelSize', 'BevelOp', 'PatOp'].forEach((id) => {
        const v = $('#fx' + id + 'V'); if (v) v.textContent = $('#fx' + id).value;
      });
      if (typeof paintOrder === 'function') paintOrder();
      apply(current);
    });
    let dlg = null;
    const fillPresets = () => {
      const sel = $('#fxPresetSel');
      if (!sel || !A.StylePresets) return;
      const list = A.StylePresets.list();
      sel.innerHTML = list.length ? list.map((x) => '<option>' + x.name.replace(/[<>&]/g, '') + '</option>').join('') : '<option value="">（还没有预设）</option>';
    };
    const bindPresetButtons = () => {
      if (!A.StylePresets) return;
      const save = $('#fxSavePreset'), applyPre = $('#fxApplyPreset'), del = $('#fxDelPreset');
      if (!save) return;
      fillPresets();
      save.addEventListener('click', () => {
        const n = ($('#fxPresetName').value || '').trim();
        if (!n) { toast('先给预设起个名字', 'warn'); return; }
        A.StylePresets.save(n, read());
        fillPresets();
        toast('已保存预设「' + n + '」', 'ok');
      });
      applyPre.addEventListener('click', () => {
        const n = $('#fxPresetSel').value;
        if (!n) return;
        if (!A.StylePresets.apply(d, l, n)) { toast('预设不存在', 'warn'); return; }
        committed = true;
        if (dlg) dlg.close();
        A.bus.emit('layers', d);
        toast('已应用预设「' + n + '」', 'ok');
      });
      del.addEventListener('click', () => {
        const n = $('#fxPresetSel').value;
        if (!n) return;
        A.StylePresets.remove(n);
        fillPresets();
        toast('已删除预设「' + n + '」', 'ok');
      });
      const exp = $('#fxExpPreset'), imp = $('#fxImpPreset'), file = $('#fxPresetFile');
      if (exp) exp.addEventListener('click', () => {
        const json = A.StylePresets.exportJSON();
        U.download('aurora-fx-presets.json', new Blob([json], { type: 'application/json' }));
        toast('已导出预设文件', 'ok');
      });
      if (imp && file) {
        imp.addEventListener('click', () => file.click());
        file.addEventListener('change', () => {
          const f = file.files && file.files[0];
          if (!f) return;
          const r = new FileReader();
          r.onload = () => {
            try {
              const n = A.StylePresets.importText(r.result, true);
              fillPresets();
              toast('已导入预设（共 ' + n + ' 个）', 'ok');
            } catch (e) { toast('导入失败：' + e.message, 'err'); }
          };
          r.readAsText(f);
        });
      }
    };
    dlg = askDialog('图层样式 · ' + l.name, body, [
      { label: '取消', onClick: () => { l.effects = before; l.markDirty(); d.invalidate(); A.bus.emit('layers', d); } },
      {
        label: '确定', primary: true, onClick: () => {
          committed = true;
          const after = U.clone(read());
          l.effects = after; l.markDirty(); d.invalidate();
          d.history.push('图层样式', () => { l.effects = before; l.markDirty(); d.invalidate(); A.bus.emit('layers', d); },
            () => { l.effects = after; l.markDirty(); d.invalidate(); A.bus.emit('layers', d); });
          A.bus.emit('layers', d);
        }
      }
    ], {
      onClose: () => {
        if (!committed) { l.effects = before; l.markDirty(); d.invalidate(); A.bus.emit('layers', d); }
      }
    });
    requestAnimationFrame(bindPresetButtons);
  }

  let iccInfo = null;
  function proofDialog() {
    const d = D();
    if (!d) return;
    if (!d.proofPaper) d.proofPaper = 'coated';
    const body = mk('div', 'form');
    body.style.width = '430px';
    body.innerHTML =
      '<label>打样纸张</label><select id="pfPaper">' +
      Object.keys(A.Color.PAPERS).map((k) => '<option value="' + k + '"' + (d.proofPaper === k ? ' selected' : '') + '>' + A.Color.PAPERS[k].name + '</option>').join('') +
      '</select>' +
      '<label>墨量上限</label><input type="range" id="pfInk" min="180" max="260" value="' + (iccInfo && iccInfo.inkLimit ? iccInfo.inkLimit : A.Color.paperParams(d.proofPaper).inkLimit) + '"><span class="hint" id="pfInkV">' + (iccInfo && iccInfo.inkLimit ? iccInfo.inkLimit : A.Color.paperParams(d.proofPaper).inkLimit) + '</span>' +
      '<label class="inline"><input type="checkbox" id="pfOn"' + (d.softProof ? ' checked' : '') + '> 启用软打样（仅屏幕预览，不改导出）</label>' +
      '<label>ICC 配置</label><input type="file" id="pfIcc" accept=".icc,.icm">' +
      '<div class="hint full" id="pfIccInfo">' + (iccInfo ? iccInfo.name + ' · ' + iccInfo.colorSpace + ' · v' + iccInfo.version + ' · ' + iccInfo.bytes + 'B' : '未导入（软打样使用内建近似）') + '</div>' +
      '<div class="hint full">ICC 只读取名称/色彩空间/白点/gamma 用于说明，不做色彩变换；软打样是墨量近似。</div>';
    askDialog('ICC 与打样', body, [{ label: '关闭' }], {
      onClose: () => { d._softCache = null; }
    });
    requestAnimationFrame(() => {
      const ink = $('#pfInk'), inkV = $('#pfInkV'), on = $('#pfOn'), pp = $('#pfPaper'), fi = $('#pfIcc');
      if (ink) ink.addEventListener('input', () => { inkV.textContent = ink.value; d.proofInk = +ink.value; d._softCache = null; });
      if (on) on.addEventListener('change', () => { d.softProof = on.checked; d._softCache = null; });
      if (pp) pp.addEventListener('change', () => {
        d.proofPaper = pp.value;
        const p = A.Color.paperParams(pp.value);
        d.proofInk = p.inkLimit;
        if (ink) { ink.value = p.inkLimit; inkV.textContent = p.inkLimit; }
        d._softCache = null;
      });
      if (fi) fi.addEventListener('change', () => {
        const f = fi.files && fi.files[0];
        if (!f) return;
        const r = new FileReader();
        r.onload = () => {
          try {
            iccInfo = A.Color.iccParse(r.result);
            const info = $('#pfIccInfo');
            if (info) info.textContent = iccInfo.name + ' · ' + iccInfo.colorSpace + ' · v' + iccInfo.version + ' · ' + iccInfo.bytes + 'B';
            toast('已读取 ICC：' + iccInfo.name, 'ok');
          } catch (e) { toast('ICC 读取失败：' + e.message, 'err'); }
        };
        r.readAsArrayBuffer(f);
      });
    });
  }

  function init() {
    applyTheme();
    A.bus.on('invalidate', (doc) => { if (doc) { doc._softCache = null; doc._floatCache = null; } });

    /* 自动保存：每 30 秒检查一次，按首选项间隔写 localStorage 快照 */
    setInterval(async () => {
      try {
        if (!A.Prefs || !A.Session) return;
        const sec = A.Prefs.get('autosaveSec') || 0;
        if (sec <= 0) return;
        const d = S.activeDoc();
        if (!d) return;
        const now = Date.now();
        if (d._lastAuto && now - d._lastAuto < sec * 1000) return;
        const r = await A.Session.save(d);
        if (r.ok) { d._lastAuto = now; d._autoInfo = r; }
      } catch (e) { /* 自动保存失败不打断编辑 */ }
    }, 30000);
    buildTools();
    buildMenus();
    const tb = mk('button', 'icon', '◐');
    tb.id = 'themeBtn';
    tb.title = '外观（深色 / 浅色 / 跟随系统）';
    tb.addEventListener('click', cycleTheme);
    const ta = $('#menubar .top-actions');
    if (ta) ta.insertBefore(tb, ta.firstChild);
    applyTheme();
    buildColorPanel();
    buildLayersPanel();
    buildHistoryPanel();
    buildStatus();
    bindBus();
    bindKeys();
    bindFiles();
    // 点菜单外任意位置关闭菜单（捕获阶段，避免画布先响应）
    document.addEventListener('pointerdown', (e) => {
      if (openMenu === null) return;
      const t = e.target;
      if (t && t.closest && t.closest('#menus .menu')) return;
      closeMenu();
    }, true);
    // 顶栏与空状态按钮（菜单项由 dropdown 自己处理，不在此列）
    $$('#menubar .top-actions button[data-cmd], #empty button[data-cmd]').forEach((b) => {
      b.addEventListener('click', () => run(b.dataset.cmd));
    });
    resizeView();
    if (window.ResizeObserver) new ResizeObserver(() => { resizeView(); }).observe($('#stage'));
    else window.addEventListener('resize', resizeView);
    window.addEventListener('beforeunload', (e) => {
      if (S.docs.some((d) => d.dirty)) { e.preventDefault(); e.returnValue = ''; }
    });
    syncColors();
    setActiveToolUI();
    buildOptions();
    refreshAll();
    updateStatus();
    requestAnimationFrame(frame);
    setTimeout(() => { if (!S.docs.length) sampleDoc(); }, 80);
    // 首次启动给一次新手引导（uicheck/uismoke 里不弹，免得干扰自动化）
    if (!A.Prefs.get('onboarded') && !/uicheck|uismoke/.test(location.search)) {
      setTimeout(() => { try { welcomeDialog(); } catch (e) { /* 引导失败不影响使用 */ } }, 700);
    }
    // 启动静默检查更新：只在真发现新版本时提示一句，失败/离线什么都不说
    if (A.Prefs.get('checkUpdateOnStart') && A.Update && !/uicheck|uismoke/.test(location.search)) {
      setTimeout(() => { A.Update.silent().catch(() => {}); }, 2500);
    }
  }

  /* 对外驱动口：uicheck.html（全量点击）与 uismoke.html（UI 冒烟）用它，
     同时也是「命令面板」与插件调用 UI 的稳定入口。 */
  A.UI = {
    run,
    menus: MENUS,
    dialog: askDialog,
    welcome: welcomeDialog,
    closeModals: () => { $$('#modals .modal').forEach((m) => m.remove()); },
    openFeatures: (kind) => E.open(kind || 'center')
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
