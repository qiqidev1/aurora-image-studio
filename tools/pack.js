const path = require('path');
const packager = require('@electron/packager');

const ROOT = path.join(__dirname, '..');
packager({
  dir: ROOT,
  name: 'Aurora',
  platform: 'win32',
  arch: 'x64',
  out: path.join(ROOT, 'dist'),
  overwrite: true,
  icon: path.join(ROOT, 'assets', 'icon.ico'),
  appVersion: '1.0.0',
  buildVersion: '2.0.0',
  electronVersion: '45.5.0',
  electronZipDir: 'C:\\Users\\z3782\\AppData\\Local\\electron\\Cache\\6ed9b99493a98e7d18fb4719a35606eb259d54a2cbf7605a7f7325c8f4979a95',
  asar: false,
  prune: true,
  ignore: [/^\/(node_modules|dist|tools|docs|test\.html|serve\.mjs|启动\.bat|README\.md)$/],
  win32metadata: {
    CompanyName: 'ArcDream',
    FileDescription: 'Aurora Image Studio',
    ProductName: 'Aurora 极光图像',
    OriginalFilename: 'Aurora.exe'
  }
}).then(out => {
  console.log('PACKAGED:', out);
}).catch(err => {
  console.error('PACKAGE FAILED:', err && err.stack || err);
  process.exit(1);
});
