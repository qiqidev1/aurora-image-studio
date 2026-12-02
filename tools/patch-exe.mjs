// 给 Aurora.exe / 安装包写入图标与版本信息（纯 JS，无需 rcedit）
// 用法：
//   node tools/patch-exe.mjs [exe] [ico] [app|installer]
import fs from 'node:fs';
import path from 'node:path';
import { NtExecutable, NtExecutableResource, Resource, Data } from 'resedit';

const exePath = process.argv[2] || 'dist/Aurora-win32-x64/Aurora.exe';
const icoPath = process.argv[3] || 'assets/icon.ico';
const mode = process.argv[4] || 'app';
const VERSION = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'package.json'), 'utf8')).version;
const [vmaj, vmin, vpat] = VERSION.split('.').map((n) => parseInt(n, 10) || 0);

const STRINGS = mode === 'installer'
  ? {
      FileDescription: 'Aurora 极光图像 安装程序',
      ProductName: 'Aurora Image Studio',
      OriginalFilename: 'Aurora-Setup.exe',
      InternalName: 'Aurora-Setup',
      Comments: '自解压安装包：解压到 %LOCALAPPDATA%\\Programs\\Aurora 并创建快捷方式'
    }
  : {
      FileDescription: 'Aurora 极光图像',
      ProductName: 'Aurora Image Studio',
      OriginalFilename: 'Aurora.exe',
      InternalName: 'Aurora',
      Comments: '离线优先的免费图像编辑器（无需订阅）'
    };

if (!fs.existsSync(exePath)) throw new Error('找不到 exe: ' + exePath);
const buf = fs.readFileSync(exePath);
const exe = NtExecutable.from(buf, { ignoreCert: true });
const res = NtExecutableResource.from(exe);

// 1) 图标组（安装包是 IExpress 自解压，可能没有图标组，这时新建一个）
const iconFile = Data.IconFile.from(fs.readFileSync(icoPath));
const groups = Resource.IconGroupEntry.fromEntries(res.entries);
if (!groups.length) {
  const created = Resource.IconGroupEntry.create(res.entries, 1, 1033, iconFile);
  if (!created) throw new Error('exe 内没有图标组，且无法新建');
} else {
  for (const g of groups) {
    Resource.IconGroupEntry.replaceIconsForResource(
      res.entries, g.id, g.lang,
      iconFile.icons.map((i) => i.data)
    );
  }
}

// 2) 版本信息
const vis = Resource.VersionInfo.fromEntries(res.entries);
let vi = vis[0] || Resource.VersionInfo.createEmpty();
vi.setFileVersion(vmaj, vmin, vpat, 0);
vi.setProductVersion(vmaj, vmin, vpat, 0);
vi.removeAllStringValues({ lang: 1033, codepage: 1200 });
vi.setStringValues(
  { lang: 1033, codepage: 1200 },
  {
    FileDescription: STRINGS.FileDescription,
    FileVersion: VERSION + '.0',
    ProductName: STRINGS.ProductName,
    ProductVersion: VERSION + '.0',
    CompanyName: 'ArcDream',
    LegalCopyright: '© 2026 ArcDream · 免费使用',
    OriginalFilename: STRINGS.OriginalFilename,
    InternalName: STRINGS.InternalName,
    Comments: STRINGS.Comments
  }
);
vi.outputToResourceEntries(res.entries);

res.outputResource(exe);
fs.writeFileSync(exePath, Buffer.from(exe.generate()));
console.log('patched', path.basename(exePath), fs.statSync(exePath).size, '(' + mode + ' ' + VERSION + ')');

