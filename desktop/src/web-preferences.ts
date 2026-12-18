export interface DashboardWebPreferences {
  preload: string;
  additionalArguments: string[];
  contextIsolation: true;
  nodeIntegration: false;
  sandbox: true;
  webSecurity: true;
  allowRunningInsecureContent: false;
  nodeIntegrationInWorker: false;
  nodeIntegrationInSubFrames: false;
  webviewTag: false;
  experimentalFeatures: false;
  navigateOnDragDrop: false;
  devTools: boolean;
}

export function dashboardWebPreferences(
  preloadPath: string,
  language: 'en' | 'zh-TW',
  packaged: boolean,
): DashboardWebPreferences {
  return {
    preload: preloadPath,
    additionalArguments: [`--botswitchboard-lang=${language}`],
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    nodeIntegrationInWorker: false,
    nodeIntegrationInSubFrames: false,
    webviewTag: false,
    experimentalFeatures: false,
    navigateOnDragDrop: false,
    devTools: !packaged,
  };
}
