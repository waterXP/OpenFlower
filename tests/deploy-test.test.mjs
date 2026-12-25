import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';

const root = resolve(import.meta.dirname, '..');
const publish = join(root, 'deploy/test-162/publish.sh');
const rev = 'a'.repeat(40);
const release = 'release-aaaaaaaa.12345678';

test('test deployment uses only the id_rsa SSH identity', () => {
  const config = readFileSync(join(root, 'deploy/test-162/ssh_config'), 'utf8');
  const identities = [...config.matchAll(/^\s*IdentityFile\s+(\S+)/gim)].map(match => match[1]);
  assert.deepEqual(identities, ['~/.ssh/id_rsa']);
  assert.match(config, /^\s*IdentitiesOnly\s+yes$/im);
});

function fixture(t, nextApi = 'new API') {
  const dir = mkdtempSync(join(tmpdir(), 'openflower-test-deploy-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const read = name => readFileSync(join(dir, name), 'utf8');
  function write(file, data = 'fixture') {
    mkdirSync(resolve(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), data, { mode: 0o755 });
  }
  const stub = (name, body) => write('bin/' + name, '#!/bin/bash\nset -eu\n' + body);
  const env = { ...process.env, PATH: join(dir, 'bin') + ':' + process.env.PATH, COPYFILE_DISABLE: '1' };
  const tar = (...args) => execFileSync('tar', args, { cwd: dir, env });
  for (const file of ['api.env', 'redis.env', 'compose.yaml', 'nginx.conf', 'site/assets/old.js']) write(file);
  for (const file of ['index.html', 'admin/index.html']) {
    write('site/' + file, 'old');
    write('update/site/' + file, 'new');
  }
  write('update/COMMIT', rev + '\n');
  write('update/site/assets/new.js');
  write('update/apps/api/dist/main.js', nextApi);
  write('update/apps/api/package.json', '{}');
  write('runtime/apps/api/start-test.cjs');
  write('runtime/apps/api/package.json', '{}');
  write('runtime/apps/api/dist/main.js', 'old API');
  write('runtime/node_modules/local-dependency/index.js');
  tar('-czf', 'api.tgz', '-C', 'runtime', 'apps', 'node_modules');
  mkdirSync(join(dir, release));
  tar('-czf', release + '/update.tgz', '-C', 'update', 'COMMIT', 'apps', 'site');
  const digest = createHash('sha256').update(readFileSync(join(dir, release, 'update.tgz'))).digest('hex');
  stub('flock', 'exit "${LOCKED:-0}"');
  if (process.platform === 'darwin') stub('sha256sum', 'exec shasum -a 256 "$@"');
  stub('docker', `
    echo "$*" >> docker.log
    case "$*" in
      *" up "*)
        echo switched >> cycles
        if [[ \${FAIL_API:-0} == 1 && $(wc -l < cycles) -eq 1 ]]; then exit 1; fi ;;
      *" exec "*) exit "\${BUSY:-0}" ;;
      *inspect*) echo healthy ;;
      *) exit 1 ;;
    esac`);
  stub('curl', `
    case "\${!#}" in
      */admin/) if [[ \${FAIL_SITE:-0} == 1 && $(cat site/index.html) == new ]]; then exit 22; fi; cat site/admin/index.html ;;
      */api/config/queryFronet) echo ok ;;
      */) cat site/index.html ;;
      *) exit 1 ;;
    esac`);
  function run(options = {}, mode = 'full', checksum = digest) {
    return spawnSync('bash', [publish, release, rev, mode, checksum], {
      cwd: dir, encoding: 'utf8', env: { ...env, ...options },
    });
  }
  return { read, run, write, dir, stub, api: () => tar('-xOzf', 'api.tgz', 'apps/api/dist/main.js').toString() };
}

function localCommand(t) {
  const f = fixture(t);
  const { dir, write } = f;
  const manifest = JSON.parse(readFileSync(join(root, 'package.json')));
  assert.equal(manifest.scripts['deploy:test'], 'bash scripts/deploy-test.sh');
  write('scripts/deploy-test.sh', readFileSync(join(root, 'scripts/deploy-test.sh')));
  write('scripts/prepare-test-deps.mjs', readFileSync(join(root, 'scripts/prepare-test-deps.mjs')));
  write('deploy/test-162/publish.sh', readFileSync(publish));
  write('package.json', JSON.stringify(manifest));
  write('apps/api/package.json', '{}');
  write('packages/ui/package.json', JSON.stringify({ name: '@openflower/ui', version: '0.1.0' }));
  write('packages/ui/version', 'committed');
  for (const app of ['admin', 'web']) {
    write(`apps/${app}/package.json`, JSON.stringify({ dependencies: { '@openflower/ui': 'workspace:*', vite: '8.0.0' } }));
  }
  write('source', 'committed');
  for (const args of [['init', '-q'], ['add', 'source', 'apps', 'packages', 'package.json'],
    ['-c', 'user.name=fixture', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture']])
    execFileSync('git', args, { cwd: dir });
  write('source', 'not committed');
  write('packages/ui/version', 'not committed');
  write('apps/api/.env', 'private');
  for (const tool of ['ssh', 'scp', 'pnpm']) write('bin/' + tool, '#!/bin/sh\nexit 77\n');
  write('bin/npm', `#!/bin/bash
    set -eu
    if [[ $1 == run ]]; then
      [[ $(cat source) == committed && ! -e apps/api/.env ]]
      [[ $(cat apps/web/node_modules/@openflower/ui/version) == committed ]]
      [[ $(cat apps/admin/node_modules/@openflower/ui/version) == committed ]]
    fi
    case "$*" in
      install*)
        echo install >> "$INSTALL_LOG"
        mkdir -p node_modules/.bin node_modules/vite
        touch node_modules/.bin/vite node_modules/.bin/nest
        chmod +x node_modules/.bin/vite node_modules/.bin/nest
        echo '{"version":"8.0.0"}' > node_modules/vite/package.json
        node -e '
          const assert = require("node:assert/strict");
          const root = require("./package.json");
          const ui = require("./packages/ui/package.json");
          assert.ok(root.workspaces.includes("packages/ui"));
          assert.equal(root.workspaces.includes("apps/api"), process.env.EXPECT_WEB_ONLY !== "1");
          for (const app of ["apps/admin", "apps/web"]) {
            assert.ok(root.workspaces.includes(app));
            assert.equal(require("./" + app + "/package.json").dependencies[ui.name], ui.version);
          }
        ' ;;
      "run build:test --workspace=apps/api") mkdir -p apps/api/dist; echo api > apps/api/dist/main.js ;;
      "run build --workspace=apps/web")
        test "$VITE_GLOB_API_URL" = /api
        mkdir -p apps/web/chat-dist
        echo web > apps/web/chat-dist/index.html
        if [[ $OSTYPE == darwin* ]]; then xattr -w com.openflower.fixture test apps/web/chat-dist/index.html; fi ;;
      "run build --workspace=apps/admin") test "$VITE_BASE_PATH" = /admin/; mkdir -p apps/admin/admin-dist; echo admin > apps/admin/admin-dist/index.html ;;
      *) exit 1 ;;
    esac`);
  f.deploy = (...args) => spawnSync('bash', ['scripts/deploy-test.sh', ...args], {
    cwd: dir, encoding: 'utf8', env: {
      ...process.env, PATH: join(dir, 'bin') + ':' + process.env.PATH,
      INSTALL_LOG: join(dir, 'installs'),
      EXPECT_WEB_ONLY: args.includes('--web-only') ? '1' : '0',
    },
  });
  return f;
}

test('matching local dependencies skip installation and only committed UI files are linked', t => {
  const f = localCommand(t);
  for (const app of ['web', 'admin']) {
    f.write(`apps/${app}/node_modules/.bin/vite`);
    f.write(`apps/${app}/node_modules/vite/package.json`, '{"version":"8.0.0"}');
    f.write(`apps/${app}/node_modules/@openflower/ui/version`, 'development');
  }
  f.write('apps/api/node_modules/.bin/nest');
  const result = f.deploy('--build-only');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(join(f.dir, 'installs')), false);
  assert.equal(f.read('apps/web/node_modules/@openflower/ui/version'), 'development');
  f.write('apps/web/node_modules/vite/package.json', '{"version":"7.0.0"}');
  const stale = f.deploy('--build-only');
  assert.equal(stale.status, 0, stale.stderr);
  assert.equal(f.read('installs'), 'install\n');
});

test('on a fresh machine npm installs once and reuses dependencies after a source-only commit', t => {
  const f = localCommand(t);
  const first = f.deploy('--build-only');
  assert.equal(first.status, 0, first.stderr);
  f.write('apps/web/src/change.js');
  execFileSync('git', ['add', 'apps/web/src/change.js'], { cwd: f.dir });
  execFileSync('git', ['-c', 'user.name=fixture', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'source'], { cwd: f.dir });
  const second = f.deploy('--build-only');
  assert.equal(second.status, 0, second.stderr);
  const web = f.deploy('--build-only', '--web-only');
  assert.equal(web.status, 0, web.stderr);
  assert.equal(f.read('installs'), 'install\n');
});

for (const mode of ['full', 'web']) {
  test(mode + ' build-only uses isolated npm workspaces without connecting to SSH', t => {
    const f = localCommand(t);
    const result = f.deploy('--build-only', ...(mode === 'web' ? ['--web-only'] : []));
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(f.read('apps/web/package.json')).dependencies['@openflower/ui'], 'workspace:*');
    const archive = result.stdout.match(/[^\n]*?(\/[^\n]*\/update\.tgz)$/m)?.[1];
    assert.ok(archive, result.stdout);
    const contents = gunzipSync(readFileSync(archive)).toString('latin1');
    assert.doesNotMatch(contents, /(?:LIBARCHIVE|SCHILY)\.xattr\./);
    const files = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' });
    for (const file of ['COMMIT', 'site/index.html', 'site/admin/index.html']) assert.ok(files.includes(file));
    for (const file of ['apps/api/dist/main.js', 'apps/api/package.json']) assert.equal(files.includes(file), mode === 'full');
    assert.doesNotMatch(files, /\.env|node_modules/);
  });
}

test('default command transfers the package and streams the publisher to the pinned SSH target', t => {
  const f = localCommand(t);
  f.stub('ssh', `
    [[ $1 == -F && $2 == deploy/test-162/ssh_config && $3 == openflower-test ]]
    base=/opt/openflower-trial/openflower-test
    [[ $4 == "cd '$base' && "* ]]
    case "$4" in
      *"bash test.sh ps") exit 0 ;;
      *"mktemp -d release-"*|*"bash -s --"*) bash -c "\${4#*&& }" ;;
      *) exit 1 ;;
    esac`);
  f.stub('scp', `
    [[ $1 == -F && $2 == deploy/test-162/ssh_config ]]
    prefix=openflower-test:/opt/openflower-trial/openflower-test/
    [[ $4 == "$prefix"release-*/update.tgz ]]
    cp "$3" "\${4#"$prefix"}"`);
  const result = f.deploy();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(f.read('site/index.html'), 'web\n');
  assert.equal(f.read('site/admin/index.html'), 'admin\n');
  assert.equal(f.api(), 'api\n');
});

test('switches both sites and only recreates the test API, preserving the Linux runtime', t => {
  const f = fixture(t);
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(f.api(), 'new API');
  assert.equal(f.read('site/index.html'), 'new');
  assert.equal(f.read('site/admin/index.html'), 'new');
  assert.equal(f.read('site/assets/old.js'), 'fixture');
  assert.equal(f.read('cycles'), 'switched\n');
  assert.match(f.read('docker.log'), /compose -p openflower-test -f compose.yaml up .*--no-deps .* api\n/);
  for (const file of ['api.env', 'redis.env', 'compose.yaml', 'nginx.conf']) assert.equal(f.read(file), 'fixture');
  const files = execFileSync('tar', ['-tzf', join(f.dir, 'api.tgz')], { encoding: 'utf8' });
  assert.match(files, /apps\/api\/start-test.cjs/);
  assert.match(files, /node_modules\/local-dependency/);
});

function previousReleases(f) {
  // The suffix and the completion order deliberately differ.
  return ['ZZZZZZZZ', 'AAAAAAAA', 'MMMMMMMM', 'BBBBBBBB'].map((suffix, i) => {
    const dir = 'release-aaaaaaaa.' + suffix;
    f.write(dir + '/COMMIT', rev + '\n');
    f.write(dir + '/site.before/index.html', 'previous');
    f.write(dir + '/success', '2026-01-0' + (i + 1) + 'T00:00:00Z\n');
    return dir;
  });
}

test('a verified release keeps the current and two most recent verified backups only', t => {
  const f = fixture(t);
  const [oldest, old, recent, latest] = previousReleases(f);
  const untouched = ['release-aaaaaaaa.FAIL0000', 'release-aaaaaaaa.MANUAL00', 'release-bbbbbbbb.BADHASH0',
    'release-km-aaaaaaaa.CUSTOM00', 'manual-backup'];
  for (const dir of untouched) {
    f.write(dir + '/COMMIT', rev);
    f.write(dir + '/site.before/index.html', 'preserve');
    if (!dir.includes('FAIL')) f.write(dir + '/success', dir.includes('MANUAL') ? 'done' : '2026-01-05T00:00:00Z');
  }
  symlinkSync('manual-backup', join(f.dir, 'release-aaaaaaaa.LINK0000'));
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  for (const dir of [oldest, old]) assert.equal(existsSync(join(f.dir, dir)), false, dir);
  for (const dir of [release, recent, latest]) assert.ok(existsSync(join(f.dir, dir, 'success')), dir);
  for (const dir of [...untouched, 'release-aaaaaaaa.LINK0000']) assert.equal(f.read(dir + '/site.before/index.html'), 'preserve');
});

test('a failed verification never prunes previous backups', t => {
  const f = fixture(t);
  const backups = previousReleases(f);
  const result = f.run({ FAIL_SITE: '1' });
  assert.notEqual(result.status, 0);
  assert.equal(existsSync(join(f.dir, release, 'success')), false);
  for (const dir of backups) assert.equal(f.read(dir + '/site.before/index.html'), 'previous');
});

test('a cleanup failure warns without rolling back a healthy release', t => {
  const f = fixture(t);
  previousReleases(f);
  f.stub('rm', 'case "$*" in *release-aaaaaaaa.ZZZZZZZZ*) exit 1 ;; *) exec /bin/rm "$@" ;; esac');
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /清理/);
  assert.equal(f.read('site/index.html'), 'new');
  assert.equal(f.read('cycles'), 'switched\n');
  assert.ok(existsSync(join(f.dir, release, 'success')));
});

for (const mode of ['web', 'full']) {
  test(`${mode} deploy leaves unchanged API running`, t => {
    const f = fixture(t, mode === 'web' ? 'new API' : 'old API');
    const result = f.run({}, mode);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(f.read('site/index.html'), 'new');
    assert.equal(f.api(), 'old API');
    assert.equal(existsSync(join(f.dir, 'cycles')), false);
  });
}

test('failed API restart restores the old API before publishing either site', t => {
  const f = fixture(t);
  const result = f.run({ FAIL_API: '1' });
  assert.notEqual(result.status, 0);
  assert.equal(f.read('cycles'), 'switched\nswitched\n');
  assert.equal(f.api(), 'old API');
  assert.equal(existsSync(join(f.dir, 'site/assets/new.js')), false);
});

test('failed health check restores the earlier API archive and both entry pages', t => {
  const f = fixture(t);
  const result = f.run({ FAIL_SITE: '1' });
  assert.notEqual(result.status, 0);
  assert.equal(f.read('cycles'), 'switched\nswitched\n');
  assert.equal(f.read('site/index.html'), 'old');
  assert.equal(f.read('site/admin/index.html'), 'old');
  assert.equal(f.api(), 'old API');
});

for (const reason of ['LOCKED', 'BUSY', 'CHECKSUM']) {
  test('refuses to switch when preflight fails: ' + reason, t => {
    const f = fixture(t);
    const result = f.run({ [reason]: '1' }, 'full', reason === 'CHECKSUM' ? '0'.repeat(64) : undefined);
    assert.notEqual(result.status, 0);
    assert.equal(existsSync(join(f.dir, 'cycles')), false);
    assert.equal(f.api(), 'old API');
    assert.equal(f.read('site/index.html'), 'old');
  });
}
