import type { DesktopLanguage } from './settings.js';
import type { ServerErrorCode, ServerSnapshot } from './supervisor.js';

interface Copy {
  statusStopped: string;
  statusStarting: string;
  statusRunning: string;
  statusDemo: string;
  statusStopping: string;
  errorPortInUse: string;
  errorExited: string;
  errorInsecureBind: string;
  start: string;
  stop: string;
  openDashboard: string;
  copyEndpoint: string;
  copyToken: string;
  noBots: string;
  demo: string;
  language: string;
  english: string;
  traditionalChinese: string;
  launchAtLogin: string;
  quit: string;
}

const EN: Copy = {
  statusStopped: 'Stopped',
  statusStarting: 'Starting…',
  statusRunning: 'Running on port {port}',
  statusDemo: 'Demo on port {port}',
  statusStopping: 'Stopping…',
  errorPortInUse: 'Port {port} is already in use',
  errorExited: 'The server stopped because of an error',
  errorInsecureBind: 'Refused to bind outside 127.0.0.1',
  start: 'Start Server',
  stop: 'Stop Server',
  openDashboard: 'Open Dashboard',
  copyEndpoint: 'Copy MCP Endpoint',
  copyToken: 'Copy Bot Token',
  noBots: 'No bots yet',
  demo: 'Open Demo Mode',
  language: 'Language',
  english: 'English',
  traditionalChinese: '繁體中文',
  launchAtLogin: 'Launch at Login',
  quit: 'Quit BotSwitchboard',
};

const ZH_TW: Copy = {
  statusStopped: '已停止',
  statusStarting: '啟動中…',
  statusRunning: '執行中（連接埠 {port}）',
  statusDemo: 'Demo 執行中（連接埠 {port}）',
  statusStopping: '停止中…',
  errorPortInUse: '連接埠 {port} 已被占用',
  errorExited: '伺服器因錯誤停止',
  errorInsecureBind: '已拒絕綁定 127.0.0.1 以外的位址',
  start: '啟動伺服器',
  stop: '停止伺服器',
  openDashboard: '開啟 Dashboard',
  copyEndpoint: '複製 MCP Endpoint',
  copyToken: '複製 Bot Token',
  noBots: '尚未建立機器人',
  demo: '開啟 Demo 模式',
  language: '語言',
  english: 'English',
  traditionalChinese: '繁體中文',
  launchAtLogin: '開機時啟動',
  quit: '結束 BotSwitchboard',
};

export function copy(language: DesktopLanguage): Copy {
  return language === 'zh-TW' ? ZH_TW : EN;
}

function fill(template: string, port: number | null): string {
  return template.replace('{port}', port === null ? '' : String(port));
}

export function statusLabel(snapshot: ServerSnapshot, language: DesktopLanguage): string {
  const text = copy(language);
  if (snapshot.phase === 'error') return errorLabel(snapshot.errorCode, snapshot.errorPort, language);
  if (snapshot.phase === 'starting') return text.statusStarting;
  if (snapshot.phase === 'stopping') return text.statusStopping;
  if (snapshot.phase === 'running') {
    const template = snapshot.demo ? text.statusDemo : text.statusRunning;
    return fill(template, snapshot.port);
  }
  return text.statusStopped;
}

export function errorLabel(code: ServerErrorCode | null, port: number | null, language: DesktopLanguage): string {
  const text = copy(language);
  if (code === 'port-in-use') return fill(text.errorPortInUse, port);
  if (code === 'insecure-bind') return text.errorInsecureBind;
  return text.errorExited;
}
