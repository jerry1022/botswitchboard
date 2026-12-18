import { assertLoopbackPlan, type ForkPlan } from './fork-plan.js';
import { LineSplitter, parseServerLine } from './protocol.js';

export type ServerPhase = 'stopped' | 'starting' | 'running' | 'stopping' | 'error';
export type ServerErrorCode = 'port-in-use' | 'exited' | 'insecure-bind';

export interface ServerSnapshot {
  phase: ServerPhase;
  port: number | null;
  demo: boolean;
  errorCode: ServerErrorCode | null;
  errorPort: number | null;
}

export interface ManagedChild {
  pid?: number;
  stdout: { on(event: 'data', listener: (chunk: Buffer | string) => void): void } | null;
  stderr: { on(event: 'data', listener: (chunk: Buffer | string) => void): void } | null;
  on(event: 'exit', listener: (code: number) => void): void;
  kill(): boolean;
}

export interface SupervisorOptions {
  spawn: (plan: ForkPlan) => ManagedChild;
  planFor: (mode: 'start' | 'demo') => ForkPlan;
  killHard: (pid: number) => void;
  graceMs?: number;
}

const STOPPED: ServerSnapshot = { phase: 'stopped', port: null, demo: false, errorCode: null, errorPort: null };

/**
 * Starts and stops the BotSwitchboard child. Status text never includes child output,
 * so a token printed by mistake cannot reach the menu or a log line built from this snapshot.
 */
export class ServerSupervisor {
  private snapshotValue: ServerSnapshot = { ...STOPPED };
  private child: ManagedChild | null = null;
  private readonly listeners = new Set<(snapshot: ServerSnapshot) => void>();
  private readonly graceMs: number;

  constructor(private readonly options: SupervisorOptions) {
    this.graceMs = options.graceMs ?? 5_000;
  }

  snapshot(): ServerSnapshot {
    return { ...this.snapshotValue };
  }

  onChange(listener: (snapshot: ServerSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  markError(code: ServerErrorCode): void {
    if (this.child) return;
    this.update({ phase: 'error', port: null, demo: false, errorCode: code, errorPort: null });
  }

  start(mode: 'start' | 'demo'): void {
    if (this.snapshotValue.phase === 'starting' || this.snapshotValue.phase === 'running' || this.snapshotValue.phase === 'stopping') {
      return;
    }
    const plan = this.options.planFor(mode);
    assertLoopbackPlan(plan);
    const child = this.options.spawn(plan);
    this.child = child;
    this.update({ phase: 'starting', port: null, demo: mode === 'demo', errorCode: null, errorPort: null });
    const stdout = new LineSplitter();
    const stderr = new LineSplitter();
    const onLine = (line: string) => this.consume(line);
    child.stdout?.on('data', (chunk) => stdout.push(String(chunk), onLine));
    child.stderr?.on('data', (chunk) => stderr.push(String(chunk), onLine));
    child.on('exit', (code) => {
      stdout.flush(onLine);
      stderr.flush(onLine);
      if (this.child !== child) return;
      this.child = null;
      if (this.snapshotValue.phase === 'stopping' || this.snapshotValue.phase === 'stopped') {
        this.update({ ...STOPPED });
        return;
      }
      if (this.snapshotValue.phase === 'running' && code === 0) {
        this.update({ ...STOPPED });
        return;
      }
      if (this.snapshotValue.errorCode) {
        this.update({ ...this.snapshotValue, phase: 'error', port: null });
        return;
      }
      this.update({ phase: 'error', port: null, demo: false, errorCode: 'exited', errorPort: null });
    });
  }

  async stop(): Promise<void> {
    const child = this.child;
    if (!child) {
      if (this.snapshotValue.phase !== 'error') this.update({ ...STOPPED });
      return;
    }
    this.update({ ...this.snapshotValue, phase: 'stopping' });
    const exited = new Promise<void>((resolve) => {
      child.on('exit', () => resolve());
    });
    try {
      child.kill();
    } catch {
      /* already gone */
    }
    const result = await Promise.race([
      exited.then(() => 'exited' as const),
      new Promise<'timeout'>((resolve) => {
        setTimeout(() => resolve('timeout'), this.graceMs);
      }),
    ]);
    if (result === 'timeout' && typeof child.pid === 'number') {
      try {
        this.options.killHard(child.pid);
      } catch {
        /* process already exited */
      }
      await exited;
    }
  }

  private consume(line: string): void {
    const event = parseServerLine(line);
    if (event.type === 'ready') {
      this.update({ phase: 'running', port: event.port, demo: event.demo, errorCode: null, errorPort: null });
      return;
    }
    if (event.type === 'port-in-use') {
      this.update({ phase: 'error', port: null, demo: false, errorCode: 'port-in-use', errorPort: event.port });
      return;
    }
    if (event.type === 'insecure-bind') {
      this.update({ phase: 'error', port: null, demo: false, errorCode: 'insecure-bind', errorPort: null });
    }
  }

  private update(next: ServerSnapshot): void {
    this.snapshotValue = next;
    for (const listener of this.listeners) listener(this.snapshot());
  }
}
