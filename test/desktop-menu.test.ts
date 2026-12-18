import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { menuLabels, menuTemplate } from '../desktop/src/menu.js';
import type { ServerSnapshot } from '../desktop/src/supervisor.js';

const stopped: ServerSnapshot = { phase: 'stopped', port: null, demo: false, errorCode: null, errorPort: null };

function labels(language: 'en' | 'zh-TW', snapshot: ServerSnapshot = stopped): string[] {
  return menuLabels(
    menuTemplate({
      snapshot,
      language,
      openAtLogin: false,
      bots: [
        { id: 'grok-bot', name: 'Grok Bot' },
        { id: 'claude-duet', name: 'Claude Duet' },
      ],
    }),
  );
}

describe('menu bar copy', () => {
  it('offers start, stop, dashboard, copy, demo, language, login, and quit in English', () => {
    expect(labels('en')).toEqual([
      'Stopped',
      'Start Server',
      'Stop Server',
      'Open Dashboard',
      'Copy MCP Endpoint',
      'Copy Bot Token',
      'Grok Bot',
      'Claude Duet',
      'Open Demo Mode',
      'Language',
      'English',
      '繁體中文',
      'Launch at Login',
      'Quit BotSwitchboard',
    ]);
  });

  it('uses Traditional Chinese labels and a port-in-use status', () => {
    const text = labels('zh-TW', {
      phase: 'error',
      port: null,
      demo: false,
      errorCode: 'port-in-use',
      errorPort: 3737,
    }).join('\n');
    expect(text).toContain('連接埠 3737 已被占用');
    expect(text).toContain('啟動伺服器');
    expect(text).toContain('停止伺服器');
    expect(text).toContain('開啟 Dashboard');
    expect(text).toContain('複製 MCP Endpoint');
    expect(text).toContain('複製 Bot Token');
    expect(text).toContain('開啟 Demo 模式');
    expect(text).toContain('語言');
    expect(text).toContain('開機時啟動');
    expect(text).toContain('結束 BotSwitchboard');
    expect(text).not.toMatch(/服务器|端口|启动|错误/);
  });

  it('disables start while running and never puts a token in a label', () => {
    const entries = menuTemplate({
      snapshot: { phase: 'running', port: 3737, demo: true, errorCode: null, errorPort: null },
      language: 'en',
      openAtLogin: false,
      bots: [{ id: 'grok-bot', name: 'Grok Bot' }],
    });
    const start = entries.find((entry) => entry.type === 'action' && entry.id === 'start');
    const stop = entries.find((entry) => entry.type === 'action' && entry.id === 'stop');
    const endpoint = entries.find((entry) => entry.type === 'action' && entry.id === 'copy-endpoint');
    const login = entries.find((entry) => entry.type === 'checkbox');
    expect(start).toMatchObject({ enabled: false });
    expect(stop).toMatchObject({ enabled: true });
    expect(endpoint).toMatchObject({ enabled: true });
    expect(login).toMatchObject({ checked: false });
    expect(menuLabels(entries).join('\n')).not.toContain('demo_grok_bot');
    expect(menuLabels(entries).join('\n')).toContain('Demo on port 3737');
  });

  it('keeps the dashboard language bridge in the page script', () => {
    const source = readFileSync(new URL('../public/dashboard.js', import.meta.url), 'utf8');
    expect(source).toContain('botswitchboardDesktop');
    expect(source).toContain("localStorage.getItem(LANG_KEY)");
    expect(source).toContain('desktop.setLanguage');
  });
});
