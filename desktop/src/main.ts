import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  app,
  BrowserWindow,
  clipboard,
  ipcMain,
  Menu,
  nativeImage,
  session,
  shell,
  Tray,
  utilityProcess,
  type Event,
  type MenuItemConstructorOptions,
  type UtilityProcess,
  type WebContents,
} from 'electron';
import { credentialsFromConfig, DEMO_BOT_CREDENTIALS, type BotCredential } from './credentials.js';
import { DASHBOARD_CSP } from './csp.js';
import { ensurePrivateDirectory, protectDataDirectory, writePrivateJson } from './files.js';
import { assertLoopbackPlan, serverForkPlan, type ForkPlan } from './fork-plan.js';
import { menuTemplate, type MenuEntry } from './menu.js';
import { classifyNavigation, classifyWindowOpen, isDashboardUrl } from './navigation.js';
import { APP_NAME, dataFiles, resolveServerEntry, userDataPath } from './paths.js';
import { killProcessHard } from './process-kill.js';
import { defaultSettings, parseSettings, type DesktopLanguage, type DesktopSettings } from './settings.js';
import { ServerSupervisor, type ManagedChild } from './supervisor.js';
import { trayIconSpec } from './tray-icon.js';
import { dashboardWebPreferences } from './web-preferences.js';

const mainDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(mainDir, '..', '..');

app.setName(APP_NAME);
const dataRoot = userDataPath(process.platform, app.getPath('home'));
app.setPath('userData', dataRoot);
const files = dataFiles(dataRoot);

let settings: DesktopSettings = { language: 'en', openAtLogin: false };
let tray: Tray | null = null;
let dashboardWindow: BrowserWindow | null = null;
let openWhenRunning = false;
let allowQuit = false;
let preparing = false;
let initChild: ManagedChild | null = null;

const serverEntry = resolveServerEntry({
  packaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
  devRoot: repoRoot,
  exists: existsSync,
});

function stringEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (typeof value === 'string') out[key] = value;
  }
  return out;
}

function toManaged(child: UtilityProcess): ManagedChild {
  return {
    get pid() {
      return child.pid;
    },
    stdout: child.stdout,
    stderr: child.stderr,
    on(event, listener) {
      if (event === 'exit') child.on('exit', listener);
    },
    kill() {
      return child.kill();
    },
  };
}

function spawnPlan(plan: ForkPlan): ManagedChild {
  assertLoopbackPlan(plan);
  const child = utilityProcess.fork(plan.modulePath, plan.args, {
    cwd: plan.cwd,
    env: stringEnv(plan.env),
    execArgv: [],
    stdio: 'pipe',
    serviceName: 'BotSwitchboard Server',
  });
  return toManaged(child);
}

const supervisor = new ServerSupervisor({
  spawn: spawnPlan,
  planFor(mode) {
    return serverForkPlan({
      serverEntry,
      mode,
      configPath: files.config,
      cwd: files.root,
      baseEnv: process.env,
    });
  },
  killHard(pid) {
    killProcessHard(pid);
  },
});

function readConfigBots(): BotCredential[] {
  try {
    return credentialsFromConfig(JSON.parse(readFileSync(files.config, 'utf8')) as unknown);
  } catch {
    return [];
  }
}

function botsForMenu(): BotCredential[] {
  const snapshot = supervisor.snapshot();
  if (snapshot.demo && snapshot.phase === 'running') return [...DEMO_BOT_CREDENTIALS];
  return readConfigBots();
}

function tokenFor(id: string): string | null {
  const bot = botsForMenu().find((entry) => entry.id === id);
  return bot?.token ?? null;
}

function copyEndpoint(): void {
  const snapshot = supervisor.snapshot();
  if (snapshot.phase !== 'running' || snapshot.port === null) return;
  const url = `http://127.0.0.1:${snapshot.port}/mcp`;
  if (!isDashboardUrl(url, snapshot.port)) return;
  clipboard.writeText(url);
}

function copyToken(id: string): void {
  const token = tokenFor(id);
  if (!token) return;
  clipboard.writeText(token);
}

function loadSettings(): void {
  const locale = app.getLocale();
  if (!existsSync(files.settings)) {
    settings = defaultSettings(locale);
    return;
  }
  try {
    settings = parseSettings(readFileSync(files.settings, 'utf8'), locale);
  } catch {
    settings = defaultSettings(locale);
  }
}

function saveSettings(): void {
  writePrivateJson(files.settings, { language: settings.language, openAtLogin: settings.openAtLogin });
  protectDataDirectory(files.root);
}

function applyLoginItem(): void {
  if (process.platform !== 'darwin' && process.platform !== 'win32') return;
  try {
    app.setLoginItemSettings({ openAtLogin: settings.openAtLogin });
  } catch {
    /* An unpackaged build cannot always register a login item. */
  }
}

function applyLanguage(language: DesktopLanguage, source: 'menu' | 'renderer'): void {
  const changed = settings.language !== language;
  settings.language = language;
  if (changed) saveSettings();
  rebuildTray();
  if (source === 'menu' && dashboardWindow && !dashboardWindow.isDestroyed()) {
    dashboardWindow.webContents.send('desktop:language', language);
  }
}

function hardenSession(): void {
  const dashboardSession = session.fromPartition('botswitchboard-dashboard');
  dashboardSession.setPermissionRequestHandler((_contents, _permission, callback) => {
    callback(false);
  });
  dashboardSession.setPermissionCheckHandler(() => false);
  dashboardSession.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders = { ...details.responseHeaders };
    const port = supervisor.snapshot().port;
    if (port !== null && classifyNavigation(details.url, { port }) === 'allow') {
      responseHeaders['Content-Security-Policy'] = [DASHBOARD_CSP];
    }
    callback({ responseHeaders });
  });
}

function displayedSnapshot() {
  const snapshot = supervisor.snapshot();
  if (preparing && (snapshot.phase === 'stopped' || snapshot.phase === 'error')) {
    return { ...snapshot, phase: 'starting' as const, errorCode: null, errorPort: null };
  }
  return snapshot;
}

function hardenContents(contents: WebContents): void {
  const denyUnlessDashboard = (event: Event, url: string) => {
    const port = supervisor.snapshot().port;
    if (port === null || classifyNavigation(url, { port }) !== 'allow') event.preventDefault();
  };
  contents.on('will-navigate', denyUnlessDashboard);
  contents.on('will-redirect', denyUnlessDashboard);
  contents.setWindowOpenHandler(({ url }) => {
    const port = supervisor.snapshot().port ?? -1;
    const decision = classifyWindowOpen(url, { port });
    if (decision.openExternal) void shell.openExternal(decision.openExternal);
    return { action: 'deny' };
  });
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
}

function showWindow(port: number): void {
  const url = `http://127.0.0.1:${port}/`;
  if (!isDashboardUrl(url, port)) return;
  if (dashboardWindow && !dashboardWindow.isDestroyed()) {
    void dashboardWindow.loadURL(url);
    dashboardWindow.show();
    dashboardWindow.focus();
    return;
  }
  const window = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 880,
    minHeight: 640,
    title: APP_NAME,
    backgroundColor: '#0c0e12',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      ...dashboardWebPreferences(join(mainDir, '..', 'preload.cjs'), settings.language, app.isPackaged),
      partition: 'botswitchboard-dashboard',
    },
  });
  dashboardWindow = window;
  hardenContents(window.webContents);
  window.once('ready-to-show', () => {
    if (!window.isDestroyed()) window.show();
  });
  window.on('closed', () => {
    if (dashboardWindow === window) dashboardWindow = null;
  });
  void window.loadURL(url);
}

async function ensureConfig(): Promise<boolean> {
  ensurePrivateDirectory(files.root);
  protectDataDirectory(files.root);
  if (existsSync(files.config)) return true;
  const plan = serverForkPlan({
    serverEntry,
    mode: 'init',
    configPath: files.config,
    cwd: files.root,
    baseEnv: process.env,
  });
  const code = await new Promise<number>((resolve) => {
    initChild = spawnPlan(plan);
    initChild.on('exit', (exitCode) => {
      initChild = null;
      resolve(exitCode);
    });
  });
  protectDataDirectory(files.root);
  return code === 0 && existsSync(files.config);
}

async function launch(mode: 'start' | 'demo'): Promise<void> {
  if (preparing) return;
  preparing = true;
  rebuildTray();
  try {
    const phase = supervisor.snapshot().phase;
    if (phase === 'running' || phase === 'starting' || phase === 'stopping') await supervisor.stop();
    if (!existsSync(serverEntry)) {
      supervisor.markError('exited');
      return;
    }
    if (mode === 'start') {
      const ready = await ensureConfig().catch(() => false);
      if (!ready) {
        supervisor.markError('exited');
        return;
      }
    }
    supervisor.start(mode);
  } finally {
    preparing = false;
    rebuildTray();
  }
}

async function openDashboard(): Promise<void> {
  const snapshot = supervisor.snapshot();
  if (snapshot.phase === 'running' && snapshot.port !== null) {
    showWindow(snapshot.port);
    return;
  }
  if (snapshot.phase === 'stopping') return;
  openWhenRunning = true;
  if (snapshot.phase === 'stopped' || snapshot.phase === 'error') await launch('start');
}

function toTemplate(entries: readonly MenuEntry[]): MenuItemConstructorOptions[] {
  return entries.map((entry) => {
    if (entry.type === 'separator') return { type: 'separator' };
    if (entry.type === 'status') return { label: entry.label, enabled: false };
    if (entry.type === 'checkbox') {
      return {
        type: 'checkbox',
        label: entry.label,
        checked: entry.checked,
        click: () => {
          settings.openAtLogin = !settings.openAtLogin;
          saveSettings();
          applyLoginItem();
          rebuildTray();
        },
      };
    }
    if (entry.type === 'radio') {
      return {
        type: 'radio',
        label: entry.label,
        checked: entry.checked,
        click: () => applyLanguage(entry.value, 'menu'),
      };
    }
    if (entry.type === 'submenu' || entry.type === 'tokens') {
      return {
        type: 'submenu',
        label: entry.label,
        enabled: entry.type === 'tokens' ? entry.enabled : true,
        submenu: toTemplate(entry.items),
      };
    }
    if (entry.type === 'token') {
      return {
        label: entry.label,
        enabled: true,
        click: () => copyToken(entry.id),
      };
    }
    return {
      label: entry.label,
      enabled: entry.enabled,
      click: () => {
        if (entry.id === 'start') void launch('start');
        else if (entry.id === 'stop') void supervisor.stop();
        else if (entry.id === 'dashboard') void openDashboard();
        else if (entry.id === 'copy-endpoint') copyEndpoint();
        else if (entry.id === 'demo') void launch('demo');
        else if (entry.id === 'quit') app.quit();
      },
    };
  });
}

function rebuildTray(): void {
  const menu = Menu.buildFromTemplate(
    toTemplate(
      menuTemplate({
        snapshot: displayedSnapshot(),
        language: settings.language,
        openAtLogin: settings.openAtLogin,
        bots: botsForMenu().map((bot) => ({ id: bot.id, name: bot.name })),
      }),
    ),
  );
  if (!tray) {
    const spec = trayIconSpec(process.platform);
    const image = nativeImage.createFromPath(join(mainDir, '..', 'assets', spec.file));
    if (spec.template) image.setTemplateImage(true);
    tray = new Tray(image);
    tray.setToolTip(APP_NAME);
    if (process.platform !== 'darwin') {
      tray.on('click', () => {
        tray?.popUpContextMenu();
      });
    }
  }
  tray.setContextMenu(menu);
}

async function startApp(): Promise<void> {
  ensurePrivateDirectory(files.root);
  protectDataDirectory(files.root);
  loadSettings();
  hardenSession();
  applyLoginItem();
  if (process.platform === 'darwin') app.dock?.hide();
  if (process.platform === 'win32') app.setAppUserModelId('com.botswitchboard.desktop');
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });
  ipcMain.on('desktop:set-language', (event, language: unknown) => {
    if (language !== 'en' && language !== 'zh-TW') return;
    if (!dashboardWindow || event.sender.id !== dashboardWindow.webContents.id) return;
    applyLanguage(language, 'renderer');
  });
  supervisor.onChange((snapshot) => {
    rebuildTray();
    if (snapshot.phase === 'error') openWhenRunning = false;
    if (openWhenRunning && snapshot.phase === 'running' && snapshot.port !== null) {
      openWhenRunning = false;
      showWindow(snapshot.port);
    }
  });
  app.on('window-all-closed', () => {
    /* The menu bar app keeps running after the dashboard window closes. */
  });
  app.on('before-quit', (event) => {
    if (allowQuit) return;
    event.preventDefault();
    try {
      initChild?.kill();
    } catch {
      /* init already exited */
    }
    void supervisor.stop().finally(() => {
      allowQuit = true;
      app.quit();
    });
  });
  rebuildTray();
  if (!existsSync(serverEntry)) supervisor.markError('exited');
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!dashboardWindow || dashboardWindow.isDestroyed()) return;
    dashboardWindow.show();
    dashboardWindow.focus();
  });
  app
    .whenReady()
    .then(() => startApp())
    .catch(() => {
      app.exit(1);
    });
}
