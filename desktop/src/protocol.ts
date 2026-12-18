export interface ReadyEvent {
  type: 'ready';
  host: '127.0.0.1';
  port: number;
  demo: boolean;
}

export interface PortInUseEvent {
  type: 'port-in-use';
  port: number;
}

export interface InsecureBindEvent {
  type: 'insecure-bind';
}

export interface IgnoreEvent {
  type: 'ignore';
}

export type ServerLine = ReadyEvent | PortInUseEvent | InsecureBindEvent | IgnoreEvent;

export function parseServerLine(line: string): ServerLine {
  const trimmed = line.trim();
  if (trimmed.startsWith('BOTSWITCHBOARD_READY ')) {
    try {
      const data = JSON.parse(trimmed.slice('BOTSWITCHBOARD_READY '.length)) as {
        host?: unknown;
        port?: unknown;
        demo?: unknown;
      };
      if (data.host !== '127.0.0.1') return { type: 'insecure-bind' };
      if (typeof data.port !== 'number' || !Number.isInteger(data.port) || data.port < 0 || data.port > 65535) {
        return { type: 'ignore' };
      }
      if (typeof data.demo !== 'boolean') return { type: 'ignore' };
      return { type: 'ready', host: '127.0.0.1', port: data.port, demo: data.demo };
    } catch {
      return { type: 'ignore' };
    }
  }
  if (trimmed === 'Desktop mode refuses to listen outside 127.0.0.1') return { type: 'insecure-bind' };
  const match = /^Port (\d+) is already in use\b/.exec(trimmed);
  if (match?.[1]) return { type: 'port-in-use', port: Number(match[1]) };
  return { type: 'ignore' };
}

export class LineSplitter {
  private buffer = '';

  push(chunk: string, onLine: (line: string) => void): void {
    this.buffer += chunk;
    let index = this.buffer.indexOf('\n');
    while (index !== -1) {
      const line = this.buffer.slice(0, index).replace(/\r$/, '');
      this.buffer = this.buffer.slice(index + 1);
      onLine(line);
      index = this.buffer.indexOf('\n');
    }
  }

  flush(onLine: (line: string) => void): void {
    if (!this.buffer) return;
    const line = this.buffer.replace(/\r$/, '');
    this.buffer = '';
    onLine(line);
  }
}
