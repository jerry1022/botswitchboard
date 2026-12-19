/** Force-stop a leftover child. Windows ignores POSIX signals, so kill without SIGKILL. */
export function killProcessHard(pid: number, platform: NodeJS.Platform = process.platform): void {
  if (platform === 'win32') {
    process.kill(pid);
    return;
  }
  process.kill(pid, 'SIGKILL');
}
