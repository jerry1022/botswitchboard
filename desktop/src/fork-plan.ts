export const DESKTOP_PORT = 3737;

const STRIPPED_ENV = new Set([
  'NODE_OPTIONS',
  'NODE_EXTRA_CA_CERTS',
  'ELECTRON_RUN_AS_NODE',
  'ELECTRON_NO_ASAR',
]);

export interface ForkPlan {
  modulePath: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
}

export function buildChildEnv(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(base)) {
    if (typeof value !== 'string') continue;
    if (STRIPPED_ENV.has(key)) continue;
    env[key] = value;
  }
  env.BOTSWITCHBOARD_DESKTOP = '1';
  env.BOTSWITCHBOARD_FORCE_LOOPBACK = '1';
  env.HOST = '127.0.0.1';
  delete env.NODE_OPTIONS;
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}

export function serverForkPlan(input: {
  serverEntry: string;
  mode: 'start' | 'demo' | 'init';
  configPath: string;
  port?: number;
  cwd: string;
  baseEnv: NodeJS.ProcessEnv;
}): ForkPlan {
  const port = String(input.port ?? DESKTOP_PORT);
  const args =
    input.mode === 'demo'
      ? ['demo', '--host', '127.0.0.1', '--port', port]
      : input.mode === 'init'
        ? ['init', '--config', input.configPath]
        : ['start', '--config', input.configPath, '--host', '127.0.0.1', '--port', port];
  return {
    modulePath: input.serverEntry,
    args,
    cwd: input.cwd,
    env: buildChildEnv(input.baseEnv),
  };
}

export function assertLoopbackPlan(plan: ForkPlan): void {
  if (plan.env.HOST !== '127.0.0.1') throw new Error('Desktop server env HOST must be 127.0.0.1');
  if (plan.env.BOTSWITCHBOARD_FORCE_LOOPBACK !== '1') throw new Error('Desktop server must force loopback');
  if (plan.args.includes('0.0.0.0')) throw new Error('Desktop server args must not bind 0.0.0.0');
  const hostFlag = plan.args.indexOf('--host');
  if (hostFlag !== -1 && plan.args[hostFlag + 1] !== '127.0.0.1') {
    throw new Error('Desktop server --host must be 127.0.0.1');
  }
}
