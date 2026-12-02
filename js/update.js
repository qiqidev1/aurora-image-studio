/* ============================================================
   更新检查（个人项目版）
   ------------------------------------------------------------
   只做三件事：读 GitHub Releases 的最新版本号、和本地版本比、给下载入口。
   不下载、不安装、不改任何文件 —— 需要新版本时由用户自己去下载安装包。
   · 完全离线可用：请求失败（无网络 / 被墙 / 限流）只提示一句，不影响编辑。
   · 结果缓存 6 小时，避免把匿名 API 的 60 次/小时额度耗光。
   ============================================================ */
(function (g) {
  const A = g.Aurora = g.Aurora || {};
  const REPO = 'qiqidev1/aurora-image-studio';
  const API = 'https://api.github.com/repos/' + REPO + '/releases/latest';
  const PAGE = 'https://github.com/' + REPO + '/releases/latest';
  const CACHE_KEY = 'aurora.update.v1';
  const TTL = 6 * 3600 * 1000;

  function parts(v) {
    return String(v == null ? '' : v).replace(/^v/i, '').split(/[.\-+\s]/).slice(0, 4).map(function (x) {
      return parseInt(x, 10) || 0;
    });
  }
  function isNewer(latest, cur) {
    const a = parts(latest), b = parts(cur);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const x = a[i] || 0, y = b[i] || 0;
      if (x > y) return true;
      if (x < y) return false;
    }
    return false;
  }
  function current() {
    return (typeof A.version === 'function') ? A.version() : (A.VERSION || '0.0.0');
  }
  function readCache() {
    try {
      const o = JSON.parse(g.localStorage.getItem(CACHE_KEY) || 'null');
      if (!o || !o.at || !o.latest) return null;
      return o;
    } catch (e) { return null; }
  }
  function writeCache(o) {
    try { g.localStorage.setItem(CACHE_KEY, JSON.stringify(o)); } catch (e) { /* 隐私模式忽略 */ }
  }
  function text(s, n) {
    return String(s == null ? '' : s).replace(/\r/g, '').slice(0, n || 600);
  }

  async function fetchLatest(timeoutMs) {
    const ctrl = (typeof AbortController === 'function') ? new AbortController() : null;
    const timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, timeoutMs || 8000);
    try {
      const r = await fetch(API, {
        cache: 'no-store',
        headers: { Accept: 'application/vnd.github+json' },
        signal: ctrl ? ctrl.signal : undefined
      });
      if (!r.ok) throw new Error('HTTP ' + r.status + (r.status === 403 ? '（API 限流，稍后再试）' : ''));
      const j = await r.json();
      return {
        latest: String(j.tag_name || '').replace(/^v/i, ''),
        name: j.name || '',
        url: j.html_url || PAGE,
        notes: text(j.body, 700),
        published: j.published_at || '',
        assets: (j.assets || []).map(function (a) { return { name: a.name, size: a.size, url: a.browser_download_url }; })
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /* 返回 { ok, hasUpdate, current, latest, url, notes, published, assets, cached, error } */
  async function check(opts) {
    opts = opts || {};
    const cur = current();
    const hit = readCache();
    if (!opts.force && hit && Date.now() - hit.at < TTL) {
      return {
        ok: true, cached: true, current: cur, latest: hit.latest,
        hasUpdate: isNewer(hit.latest, cur), url: hit.url || PAGE,
        notes: hit.notes || '', published: hit.published || '', assets: hit.assets || []
      };
    }
    try {
      const r = await fetchLatest(opts.timeoutMs);
      writeCache({ at: Date.now(), latest: r.latest, url: r.url, notes: r.notes, published: r.published, assets: r.assets });
      return {
        ok: true, cached: false, current: cur, latest: r.latest,
        hasUpdate: isNewer(r.latest, cur), url: r.url, notes: r.notes,
        published: r.published, assets: r.assets
      };
    } catch (e) {
      return {
        ok: false, cached: false, current: cur, latest: '', hasUpdate: false,
        url: PAGE, notes: '', assets: [],
        error: (e && e.name === 'AbortError') ? '请求超时（8 秒）' : String((e && e.message) || e)
      };
    }
  }

  function openUrl(url) {
    try { g.open(url, '_blank', 'noopener'); } catch (e) { /* 被拦截就靠用户手动点 */ }
  }

  /* 优先给「安装包直链」，没有资产（或资产不是 exe）才回落到 Release 页 */
  function bestUrl(r) {
    const list = (r && r.assets) || [];
    const exe = list.filter(function (a) { return /\.exe$/i.test(a.name || ''); })[0];
    return (exe && exe.url) || (r && r.url) || PAGE;
  }

  function bodyHtml(r) {
    const esc = function (s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
      });
    };
    const rows = [];
    rows.push('<div class="form">');
    rows.push('<label>当前版本</label><div style="font:12px/1.8 var(--mono,monospace)">v' + esc(r.current) + '</div>');
    if (!r.ok) {
      rows.push('<label style="margin-top:10px">检查结果</label>');
      rows.push('<div style="font-size:12px;color:var(--warn,#e0a13a);line-height:1.7">暂时查不到新版本：' + esc(r.error) + '</div>');
      rows.push('<div class="hint" style="font-size:11px;line-height:1.7;margin-top:8px">网络不可用、代理拦截或 GitHub API 限流都会这样，不影响继续使用。也可以直接打开 Releases 页自行查看。</div>');
    } else if (!r.hasUpdate) {
      rows.push('<label style="margin-top:10px">检查结果</label>');
      rows.push('<div style="font-size:12px;color:var(--ok,#4ea36a);line-height:1.7">已是最新版本' + (r.cached ? '（缓存结果）' : '') + '。</div>');
      if (r.latest) rows.push('<div class="hint" style="font-size:11px;margin-top:6px">远端最新：v' + esc(r.latest) + '</div>');
    } else {
      rows.push('<label style="margin-top:10px">发现新版本</label>');
      rows.push('<div style="font-size:13px;color:var(--accent);line-height:1.7">v' + esc(r.latest) + (r.published ? '（' + esc(String(r.published).slice(0, 10)) + '）' : '') + '</div>');
      if (r.notes) rows.push('<div class="hint" style="font-size:11px;line-height:1.75;white-space:pre-wrap;margin-top:8px;max-height:170px;overflow:auto">' + esc(r.notes) + '</div>');
      rows.push('<div class="hint" style="font-size:11px;line-height:1.7;margin-top:8px">安装包在 Releases 页，下载后双击覆盖安装即可（设置、首选项都保留）。</div>');
    }
    rows.push('</div>');
    return rows.join('');
  }

  /* 弹窗展示检查结果；A.UI 尚未就绪时退化成 toast */
  function report(r) {
    if (A.UI && typeof A.UI.dialog === 'function') {
      const buttons = [{ label: '关闭' }];
      if (!r.ok || r.hasUpdate) {
        const direct = !!(r.assets && r.assets.some(function (a) { return /\.exe$/i.test(a.name || ''); }));
        buttons.unshift({
          label: r.hasUpdate ? (direct ? '下载安装包' : '打开下载页') : '打开 Releases 页',
          ghost: true,
          onClick: function () { openUrl(bestUrl(r)); return false; }
        });
      }
      A.UI.dialog('检查更新', bodyHtml(r), buttons);
    } else {
      const msg = r.ok ? (r.hasUpdate ? '发现新版本 v' + r.latest : '已是最新版本') : ('检查更新失败：' + r.error);
      if (A.bus) A.bus.emit('toast', msg, r.ok ? 'ok' : 'warn');
    }
  }

  async function checkAndReport(opts) {
    if (A.bus) A.bus.emit('toast', '正在检查更新…', 'info');
    const r = await check(opts);
    report(r);
    return r;
  }

  /* 启动时静默检查：只在有新版本时提示一句，失败什么都不说 */
  async function silent() {
    const r = await check({ timeoutMs: 6000 });
    if (r.ok && r.hasUpdate && A.bus) {
      A.bus.emit('toast', '发现新版本 v' + r.latest + '（帮助 → 检查更新）', 'ok');
    }
    return r;
  }

  A.Update = {
    repo: REPO,
    page: PAGE,
    api: API,
    cacheKey: CACHE_KEY,
    ttl: TTL,
    isNewer: isNewer,
    current: current,
    check: check,
    report: report,
    checkAndReport: checkAndReport,
    silent: silent,
    openUrl: openUrl,
    clearCache: function () { try { g.localStorage.removeItem(CACHE_KEY); } catch (e) {} }
  };
})(window);
