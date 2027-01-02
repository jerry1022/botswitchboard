#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'cli.js');
if (!existsSync(dist)) {
  console.error('botswitchboard is not built. Run npm run build, or use npm run dev / npm run demo.');
  process.exit(1);
}
if(process.argv[2]==='agent'){
  try{await (await import('./agent.js')).agent(process.argv.slice(3));}
  catch{console.error('Worker stopped. Check task ownership, model, local MCP URL and provider credentials.');process.exitCode=1;}
}else if(process.argv[2]==='lab'){
  try{await (await import('./lab.js')).lab(process.argv.slice(3));}
  catch(error){console.error(error.message);process.exitCode=1;}
}else await import(dist);
