const { contextBridge } = require('electron');

const arg = process.argv.find((a) => a.startsWith('--aurora-version='));
const version = arg ? arg.split('=')[1] : '';

contextBridge.exposeInMainWorld('auroraDesktop', {
  desktop: true,
  platform: process.platform,
  version,
  electron: process.versions.electron
});

window.addEventListener('DOMContentLoaded', () => {
  document.documentElement.classList.add('electron');
});
