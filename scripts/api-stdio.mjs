import { resolve } from 'node:path';

// pnpm can exit while the API is still running. A log write to its closed
// pipe must not terminate a request. Leave other workspaces untouched.
if (process.cwd() === resolve(import.meta.dirname, '../apps/api')) {
  function handleOutputError(error) {
    if (error.code !== 'EPIPE') throw error;
  }

  process.stdout.on('error', handleOutputError);
  process.stderr.on('error', handleOutputError);
}
