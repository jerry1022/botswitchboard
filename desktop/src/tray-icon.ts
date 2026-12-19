export interface TrayIconSpec {
  file: string;
  template: boolean;
}

/** macOS uses a template image. Windows and Linux need a colored PNG. */
export function trayIconSpec(platform: NodeJS.Platform): TrayIconSpec {
  if (platform === 'darwin') return { file: 'trayTemplate.png', template: true };
  return { file: 'tray.png', template: false };
}
