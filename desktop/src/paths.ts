import { join } from 'node:path';

export const APP_NAME = 'BotSwitchboard';

/** Per-user data directory for config, settings, and the SQLite database. */
export function userDataPath(platform: NodeJS.Platform, home: string): string {
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', APP_NAME);
  if (platform === 'win32') return join(home, 'AppData', 'Roaming', APP_NAME);
  return join(home, '.config', APP_NAME);
}

export function dataFiles(root: string): { root: string; config: string; settings: string } {
  return {
    root,
    config: join(root, 'botswitchboard.config.json'),
    settings: join(root, 'settings.json'),
  };
}

export function packagedServerEntry(resourcesPath: string): string {
  return join(resourcesPath, 'server', 'dist', 'cli.js');
}

export function devServerEntry(devRoot: string): string {
  return join(devRoot, 'dist', 'cli.js');
}

/**
 * Packaged builds keep the server next to the app, outside app.asar, so
 * utilityProcess can load it while RunAsNode stays disabled. Development uses
 * the repo build.
 */
export function resolveServerEntry(options: {
  packaged: boolean;
  resourcesPath: string;
  devRoot: string;
  exists: (path: string) => boolean;
}): string {
  const packaged = packagedServerEntry(options.resourcesPath);
  if (options.packaged && options.exists(packaged)) return packaged;
  return devServerEntry(options.devRoot);
}
