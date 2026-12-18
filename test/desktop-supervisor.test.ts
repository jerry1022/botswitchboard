import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import type { ForkPlan } from '../desktop/src/fork-plan.js';
import { ServerSupervisor, type ManagedChild } from '../desktop/src/supervisor.js';

class FakeChild implements ManagedChild {
  readonly stdout = new EventEmitter();
  readonly stderr = new EventEmitter();
  killed = false;
  private readonly exits: Array<(code: number) => void> = [];

  constructor(readonly pid = 42) {}

  on(event: 'exit', listener: (code: number) => void): void {
    if (event === 'exit') this.exits.push(listener);
  }

  kill(): boolean {
    this.killed = true;
    this.emit(0);
    return true;
  }

  emit(code: number): void {
    for (const listener of [...this.exits]) listener(code);
  }

  push(stream: 'stdout' | 'stderr', text: string): void {
    this[stream].emit('data', Buffer.from(text));
  }
}

function supervisor(children: FakeChild[]): ServerSupervisor {
  return new ServerSupervisor({
    graceMs: 30,
    spawn() {
      const child = children.shift();
      if (!child) throw new Error('no child');
      return child;
    },
    planFor(mode): ForkPlan {
      return {
        modulePath: '/app/cli.js',
        args: [mode, '--host', '127.0.0.1', '--port', '3737'],
        cwd: '/data',
        env: { BOTSWITCHBOARD_DESKTOP: '1', BOTSWITCHBOARD_FORCE_LOOPBACK: '1', HOST: '127.0.0.1' },
      };
    },
    killHard(pid) {
      const child = children.find((entry) => entry.pid === pid) ?? lastSpawned;
      child?.emit(137);
    },
  });
}

let lastSpawned: FakeChild | null = null;

describe('server supervisor', () => {
  it('becomes running only after a loopback ready line', () => {
    const child = new FakeChild();
    const server = supervisor([child]);
    server.start('start');
    expect(server.snapshot().phase).toBe('starting');
    child.push('stdout', 'Bearer bsb_should_not_surface\n');
    child.push('stdout', 'BOTSWITCHBOARD_READY {"v":1,"host":"127.0.0.1","port":3737,"demo":false,"token":"bsb_secret"}\n');
    expect(server.snapshot()).toEqual({ phase: 'running', port: 3737, demo: false, errorCode: null, errorPort: null });
    expect(JSON.stringify(server.snapshot())).not.toContain('bsb_');
  });

  it('reports a port conflict without keeping the child output', () => {
    const child = new FakeChild();
    const server = supervisor([child]);
    server.start('start');
    child.push('stderr', 'Port 3737 is already in use. Pass --port to choose another.\n');
    child.emit(1);
    expect(server.snapshot()).toMatchObject({ phase: 'error', errorCode: 'port-in-use', errorPort: 3737 });
  });

  it('refuses a ready line that is not bound to 127.0.0.1', () => {
    const child = new FakeChild();
    const server = supervisor([child]);
    server.start('demo');
    child.push('stdout', 'BOTSWITCHBOARD_READY {"host":"0.0.0.0","port":3737,"demo":true}\n');
    expect(server.snapshot().errorCode).toBe('insecure-bind');
    expect(server.snapshot().phase).toBe('error');
  });

  it('stops with SIGTERM and escalates when the child ignores it', async () => {
    const child = new FakeChild(77);
    lastSpawned = child;
    child.kill = () => {
      child.killed = true;
      return true;
    };
    const server = supervisor([child]);
    server.start('start');
    child.push('stdout', 'BOTSWITCHBOARD_READY {"host":"127.0.0.1","port":9,"demo":false}\n');
    const stopped = server.stop();
    await stopped;
    expect(child.killed).toBe(true);
    expect(server.snapshot().phase).toBe('stopped');
  });

  it('rejects a fork plan that is not loopback', () => {
    const server = new ServerSupervisor({
      spawn: () => new FakeChild(),
      planFor: () => ({
        modulePath: '/app/cli.js',
        args: ['start', '--host', '0.0.0.0'],
        cwd: '/data',
        env: { HOST: '0.0.0.0', BOTSWITCHBOARD_FORCE_LOOPBACK: '1' },
      }),
      killHard() {
        /* unused */
      },
    });
    expect(() => server.start('start')).toThrow(/127\.0\.0\.1/);
  });
});
