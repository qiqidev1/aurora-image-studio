/* ============================================================
   版本号单一来源
   ------------------------------------------------------------
   构建脚本 tools/bump.mjs 改这里，关于页与更新检查都读 A.version()。
   Electron 下 preload 会注入真实文件版本（--aurora-version=2.x.y），
   优先用它，避免「网页版与安装版版本号对不上」。
   ============================================================ */
(function (g) {
  const A = g.Aurora = g.Aurora || {};
  A.VERSION = '2.39.0';
  A.version = function () {
    const d = g.auroraDesktop;
    return (d && d.version) ? String(d.version) : A.VERSION;
  };
})(window);
