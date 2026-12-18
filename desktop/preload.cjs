'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function initialLang() {
  for (const arg of process.argv) {
    if (arg === '--botswitchboard-lang=zh-TW') return 'zh-TW';
    if (arg === '--botswitchboard-lang=en') return 'en';
  }
  return null;
}

contextBridge.exposeInMainWorld('botswitchboardDesktop', {
  initialLang: initialLang(),
  setLanguage(lang) {
    if (lang !== 'en' && lang !== 'zh-TW') return;
    ipcRenderer.send('desktop:set-language', lang);
  },
  onLanguage(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('desktop:language', (_event, lang) => {
      if (lang === 'en' || lang === 'zh-TW') callback(lang);
    });
  },
});
