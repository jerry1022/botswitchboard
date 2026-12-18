/** Desktop-managed process flags. Unset for the CLI and for Docker. */
export const DESKTOP_ENV = 'BOTSWITCHBOARD_DESKTOP';
export const FORCE_LOOPBACK_ENV = 'BOTSWITCHBOARD_FORCE_LOOPBACK';
export const LOOPBACK_HOST = '127.0.0.1';
export const READY_PREFIX = 'BOTSWITCHBOARD_READY';

export function isDesktopManaged(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[DESKTOP_ENV] === '1';
}

/** True when this process must not listen on anything except 127.0.0.1. */
export function isLoopbackForced(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[FORCE_LOOPBACK_ENV] === '1' || isDesktopManaged(env);
}

/**
 * Host the server should bind. Desktop mode always returns 127.0.0.1.
 * Without the desktop flags, the requested host is unchanged (CLI and Docker).
 */
export function resolveListenHost(requested: string, env: NodeJS.ProcessEnv = process.env): string {
  if (isLoopbackForced(env)) return LOOPBACK_HOST;
  return requested;
}

/** Public URL embedded in wake payloads. Desktop mode never advertises a non-loopback origin. */
export function resolvePublicUrl(url: string, port: number, env: NodeJS.ProcessEnv = process.env): string {
  if (!isLoopbackForced(env)) return url;
  return `http://${LOOPBACK_HOST}:${port}`;
}

export function readyLine(port: number, demo: boolean): string {
  return `${READY_PREFIX} ${JSON.stringify({ v: 1, host: LOOPBACK_HOST, port, demo })}`;
}
