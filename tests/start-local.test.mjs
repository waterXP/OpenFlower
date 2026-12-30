import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

// Exercise the executable from another directory without using real services or ports.
function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'openflower start-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = '.local/production/node-v24.24.0-darwin-arm64/bin';
  for (const dir of ['apps/api', 'scripts', 'node_modules/.bin', '.local/run', bin]) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  copyFileSync(join(import.meta.dirname, '../start.sh'), join(root, 'start.sh'));
  copyFileSync(join(import.meta.dirname, '../package.json'), join(root, 'package.json'));
  symlinkSync(process.execPath, join(root, bin, 'node'));
  const write = (name, value) => writeFileSync(join(root, name), value, { mode: 0o755 });
  write('scripts/check-runtime.mjs', '');
  copyFileSync(join(import.meta.dirname, '../scripts/api-stdio.mjs'), join(root, 'scripts/api-stdio.mjs'));
  write('apps/api/.env', 'DB_HOST=127.0.0.1\nDB_PORT=13777\nREDIS_HOST=127.0.0.1\nREDIS_PORT=16777\nPORT=9555\n');
  write('.local/mysql.cnf', '[mysqld]\nport=13777\n');
  write('.local/redis.conf', 'port 16777\ndaemonize yes\n');
  write('calls', '');
  const stub = (name, body) => write(join(bin, name), '#!/bin/bash\n' + body + '\n');
  stub('mysqld', 'echo "mysql $*" >> calls; echo 10 > .local/run/mysql.pid; echo 10 > port13777');
  stub('redis-server', 'echo "redis $*" >> calls; echo 11 > .local/run/redis.pid; echo 11 > port16777');
  stub('pnpm', 'echo "pnpm $*" >> calls');
  // npm puts node_modules/.bin first. Both commands must prefer the local toolchain.
  write('node_modules/.bin/pnpm', '#!/bin/bash\nexit 42\n');
  stub('lsof', `while [ "$#" -gt 0 ]; do
    case "$1" in
      -iTCP:*) exec cat "port\${1#-iTCP:}" ;;
      -p) exec cat "cwd$2" ;;
    esac
    shift
  done`);
  const run = () => spawnSync(join(root, 'start.sh'), [], {
    cwd: tmpdir(), encoding: 'utf8', timeout: 5000, env: { PATH: '/usr/bin:/bin' },
  });
  const npmRun = command => spawnSync('npm', ['run', command], {
    cwd: root, encoding: 'utf8', timeout: 10000,
    env: { PATH: dirname(process.execPath) + ':/usr/bin:/bin', HOME: root, npm_config_offline: 'true' },
  });
  return { root, write, stub, run, npmRun, calls: () => readFileSync(join(root, 'calls'), 'utf8') };
}

const allApps = 'pnpm --parallel --filter @openflower/api --filter @openflower/web --filter @openflower/admin dev\n';

test('starts native dependencies and the workspace, then reuses running services', t => {
  const { root, write, run, npmRun, calls } = fixture(t);
  const first = npmRun('dev');
  assert.equal(first.status, 0, first.stderr || String(first.error));
  assert.equal(calls(), `mysql --defaults-file=${root}/.local/mysql.cnf --daemonize\nredis ${root}/.local/redis.conf\n` + allApps);

  write('calls', '');
  write('port9555', '20');
  write('cwd20', 'n' + root + '/apps/api');
  const partial = run();
  assert.equal(partial.status, 0, partial.stderr);
  assert.equal(calls(), 'pnpm --parallel --filter @openflower/web --filter @openflower/admin dev\n');

  write('calls', '');
  write('port12002', '21');
  write('cwd21', 'n' + root + '/apps/web');
  write('port12003', '22');
  write('cwd22', 'n' + root + '/apps/admin');
  const complete = run();
  assert.equal(complete.status, 0, complete.stderr);
  assert.equal(calls(), '');
});

test('npm run dev:apps starts only the three apps without native service configuration', t => {
  const { root, npmRun, calls } = fixture(t);
  rmSync(join(root, '.local/mysql.cnf'));
  rmSync(join(root, '.local/redis.conf'));
  const result = npmRun('dev:apps');
  assert.equal(result.status, 0, result.stderr || String(result.error));
  assert.equal(calls(), allApps);
});

test('reports unrelated listeners without starting or stopping anything', t => {
  const { write, run, calls } = fixture(t);
  write('port12002', '30');
  write('cwd30', 'n/some/other/app');
  const result = run();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /12002/);
  assert.equal(calls(), '');
});

test('never starts apps when a data service fails', t => {
  const { stub, run, calls } = fixture(t);
  stub('mysqld', 'exit 1');
  const result = run();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /mysql/i);
  assert.equal(calls(), '');
});

test('does not reuse a different database on the configured port', t => {
  const { write, run, calls } = fixture(t);
  write('.local/run/mysql.pid', '10');
  write('port13777', '40');
  const result = run();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /13777/);
  assert.equal(calls(), '');
});

test('API logging survives a closed launcher pipe on either output stream', t => {
  const { stub, run } = fixture(t);
  stub('pnpm', `set -eo pipefail
    cd apps/api
    node -e 'process.stdout.write("created")' | true
    node -e 'process.stderr.write("warning")' 2>&1 | true
    echo survived`);
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /survived/);
});

test('API logging still reports unrelated stream errors', t => {
  const { stub, run } = fixture(t);
  stub('pnpm', `cd apps/api
    node -e 'process.stdout.emit("error", Object.assign(new Error("disk full"), {code:"ENOSPC"}))'`);
  const result = run();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /ENOSPC/);
});
