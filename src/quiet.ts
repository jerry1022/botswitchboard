/**
 * Node 22 ships `node:sqlite` with an experimental warning. The store is the
 * only caller. Swallow that one warning so CLI and test output stay readable.
 */
const originalEmit = process.emit.bind(process) as (event: string, ...args: unknown[]) => boolean;
process.emit = ((event: string, ...args: unknown[]) => {
  if (event === 'warning') {
    const warning = args[0] as { name?: string; message?: string } | undefined;
    if (warning?.name === 'ExperimentalWarning' && typeof warning.message === 'string' && /SQLite/i.test(warning.message)) {
      return true;
    }
  }
  return originalEmit(event, ...args);
}) as typeof process.emit;
