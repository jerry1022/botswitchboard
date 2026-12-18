import { credentialLabels } from './credentials.js';
import { copy, statusLabel } from './i18n.js';
import type { DesktopLanguage } from './settings.js';
import type { ServerSnapshot } from './supervisor.js';

export interface MenuBot {
  id: string;
  name: string;
}

export type MenuEntry =
  | { type: 'status'; label: string }
  | { type: 'separator' }
  | { type: 'action'; id: 'start' | 'stop' | 'dashboard' | 'copy-endpoint' | 'demo' | 'quit'; label: string; enabled: boolean }
  | { type: 'token'; id: string; label: string }
  | { type: 'tokens'; label: string; enabled: boolean; items: MenuEntry[] }
  | { type: 'checkbox'; id: 'login'; label: string; checked: boolean }
  | { type: 'radio'; id: 'language'; value: DesktopLanguage; label: string; checked: boolean }
  | { type: 'submenu'; id: 'language'; label: string; items: MenuEntry[] };

export interface MenuModel {
  snapshot: ServerSnapshot;
  language: DesktopLanguage;
  openAtLogin: boolean;
  bots: readonly MenuBot[];
}

function busy(phase: ServerSnapshot['phase']): boolean {
  return phase === 'starting' || phase === 'stopping';
}

export function menuTemplate(model: MenuModel): MenuEntry[] {
  const text = copy(model.language);
  const { snapshot } = model;
  const running = snapshot.phase === 'running';
  const idle = snapshot.phase === 'stopped' || snapshot.phase === 'error';
  const labels = credentialLabels(model.bots);
  const tokenItems: MenuEntry[] =
    labels.length > 0
      ? labels.map((bot) => ({ type: 'token', id: bot.id, label: bot.label }))
      : [{ type: 'status', label: text.noBots }];
  return [
    { type: 'status', label: statusLabel(snapshot, model.language) },
    { type: 'separator' },
    { type: 'action', id: 'start', label: text.start, enabled: idle },
    { type: 'action', id: 'stop', label: text.stop, enabled: running || snapshot.phase === 'starting' },
    { type: 'action', id: 'dashboard', label: text.openDashboard, enabled: !busy(snapshot.phase) },
    { type: 'separator' },
    { type: 'action', id: 'copy-endpoint', label: text.copyEndpoint, enabled: running && snapshot.port !== null },
    { type: 'tokens', label: text.copyToken, enabled: running && labels.length > 0, items: tokenItems },
    { type: 'separator' },
    { type: 'action', id: 'demo', label: text.demo, enabled: idle },
    { type: 'separator' },
    {
      type: 'submenu',
      id: 'language',
      label: text.language,
      items: [
        { type: 'radio', id: 'language', value: 'en', label: text.english, checked: model.language === 'en' },
        { type: 'radio', id: 'language', value: 'zh-TW', label: text.traditionalChinese, checked: model.language === 'zh-TW' },
      ],
    },
    { type: 'checkbox', id: 'login', label: text.launchAtLogin, checked: model.openAtLogin },
    { type: 'separator' },
    { type: 'action', id: 'quit', label: text.quit, enabled: true },
  ];
}

export function menuLabels(entries: readonly MenuEntry[]): string[] {
  const labels: string[] = [];
  for (const entry of entries) {
    if (entry.type === 'separator') continue;
    labels.push(entry.label);
    if (entry.type === 'tokens' || entry.type === 'submenu') labels.push(...menuLabels(entry.items));
  }
  return labels;
}
