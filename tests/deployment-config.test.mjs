import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { parseEnv } from 'node:util';
import { resolve } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const root = resolve(import.meta.dirname, '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');

test('full deployments require an explicit target and bare npm run deploy is disabled', () => {
  const { scripts } = JSON.parse(read('package.json'));
  for (const name of ['predeploy', 'deploy', 'postdeploy']) assert.ok(!Object.hasOwn(scripts, name));
  assert.equal(scripts['deploy:tst'], 'bash scripts/deploy-test.sh');
  assert.equal(scripts['deploy:pro'], 'bash scripts/deploy-openflower.sh --full');
  assert.equal(scripts['deploy:test'], scripts['deploy:tst']);
});

test('Compose defines internal data services and health checks', () => {
  const compose = read('deploy/compose.yml');
  for (const service of ['mysql:', 'redis:', 'api:', 'web:']) assert.match(compose, new RegExp(service));
  assert.match(compose, /healthcheck:/);
  assert.doesNotMatch(compose, /3306:3306|6379:6379/);
  assert.match(compose, /MYSQL_PASSWORD/);
});

test('only the API mounts its private audio volume and preserves the optional origin in its env file', () => {
  const compose = read('deploy/compose.yml');
  const api = compose.split('\n  api:\n')[1].split('\n  web:\n')[0];
  assert.match(api, /env_file: \.\.\/apps\/api\/\.env/);
  assert.match(api, /NODE_ENV: production/);
  assert.match(api, /DB_SYNC: "false"/);
  assert.match(api, /OPENFLOWER_BIND_HOST: "0\.0\.0\.0"/);
  assert.match(api, /OPENFLOWER_PRIVATE_MEDIA_DIR: \/app\/private-media/);
  assert.match(api, /- private-media:\/app\/private-media/);
  assert.equal(compose.match(/- private-media:/g)?.length, 1);
  assert.match(compose, /^  private-media: \{\}$/m);
  assert.doesNotMatch(api, /OPENFLOWER_MEDIA_ORIGIN:/);
  assert.match(read('deploy/docker/api.Dockerfile'), /RUN install -d -m 0700 -o node -g node \/app\/private-media\nUSER node/);
});

test('containers use fixed official major images and non-root users', () => {
  const api = read('deploy/docker/api.Dockerfile');
  const web = read('deploy/docker/web.Dockerfile');
  const nodeImage = 'node:24.22.3-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54';
  assert.deepEqual([api, web].flatMap(file => [...file.matchAll(/^FROM (node:\S+)/gm)].map(match => match[1])), [nodeImage, nodeImage, nodeImage]);
  assert.match(api, /USER node/);
  assert.match(web, /FROM nginxinc\/nginx-unprivileged:1\.30\.4-/);
  assert.match(web, /USER 101/);
});

test('CI runs install, checks, tests, typecheck, build, and security scan', () => {
  const ci = read('.github/workflows/ci.yml');
  assert.doesNotMatch(ci, /typecheck\s+continue-on-error:\s*true/);
  for (const command of ['--frozen-lockfile', 'pnpm check', 'pnpm test', 'pnpm --filter @openflower/web test:canvas', 'pnpm typecheck', 'pnpm audit --audit-level low', 'pnpm test:runtime', 'pnpm build', 'pnpm security:check']) {
    assert.ok(ci.includes(command), `missing CI command: ${command}`);
  }
});

test('PM2 uses the verified Node executable even if its daemon runs another version', () => {
  const deploy = read('scripts/deploy-openflower.sh');
  const config = deploy.match(/cat > "\$target" <<EOF\n(module\.exports = \{[\s\S]*?)\nEOF/)[1];
  const context = { module: { exports: {} }, process: { env: { OPENFLOWER_NODE_EXECUTABLE: '/opt/node-v24.20.0/bin/node' } } };
  runInNewContext(config, context);
  assert.equal(context.module.exports.apps[0].interpreter, '/opt/node-v24.20.0/bin/node');
  assert.ok(deploy.includes('OPENFLOWER_NODE_EXECUTABLE="$NODE_EXECUTABLE" pm2 startOrReload'));
});

test('PM2 deployment keeps server and runtime credentials in an ignored local environment file', () => {
  const ignore = read('.gitignore');
  const example = read('deploy/.env.deploy.example');

  assert.match(ignore, /^deploy\/\.env\.deploy\.local$/m);
  for (const key of [
    'DEPLOY_HOST',
    'DEPLOY_PORT',
    'DEPLOY_USER',
    'DEPLOY_SSH_KEY',
    'DEPLOY_PASSWORD',
    'DEPLOY_REMOTE_DIR',
    'DEPLOY_LOCAL_BIN',
    'DEPLOY_REMOTE_BIN',
    'DB_PASS',
    'REDIS_PASSWORD',
    'OPENFLOWER_OSS_ENABLED',
    'OPENFLOWER_OSS_INTERNAL',
    'OPENFLOWER_OSS_REGION',
    'OPENFLOWER_OSS_ORIGIN',
    'OPENFLOWER_OSS_BUCKET',
    'OPENFLOWER_OSS_ACCESS_KEY_ID',
    'OPENFLOWER_OSS_ACCESS_KEY_SECRET',
    'OPENFLOWER_CDN_ORIGIN',
    'JWT_SECRET',
    'OPENFLOWER_ADMIN_USERNAME',
    'KM_API_BASE_URL',
    'KM_DINGTALK_CLIENT_ID',
    'KM_DINGTALK_REDIRECT_URI',
    'KM_REGISTER_URL',
    'KM_RESET_URL',
    'OPENFLOWER_TURNSTILE_ENABLED',
    'OPENFLOWER_TURNSTILE_HOSTNAMES',
    'OPENFLOWER_TURNSTILE_SITE_KEY',
    'OPENFLOWER_TURNSTILE_SECRET_KEY',
  ]) {
    assert.ok(example.includes(`${key}=`), `missing deployment variable: ${key}`);
  }
  assert.doesNotMatch(example, /KM_MODEL_PREFERENCES/);
  assert.doesNotMatch(read('apps/api/.env.example'), /KM_MODEL_PREFERENCES/);
  assert.doesNotMatch(example, /BEGIN [A-Z ]+PRIVATE KEY|sk-[A-Za-z0-9_-]{20,}/);
});

test('PM2 reuses only the local public DingTalk ID and keeps deployment overrides intact', (t) => {
  const dir = mkdtempSync(resolve(tmpdir(), 'openflower-km-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(resolve(dir, 'apps/api'), { recursive: true });
  writeFileSync(resolve(dir, 'apps/api/.env'), [
    'KM_DINGTALK_CLIENT_ID=fixture-app',
    'KM_DINGTALK_REDIRECT_URI=http://127.0.0.1:12002/auth/dingtalk/callback',
    'KM_MODEL_PREFERENCES={"local":{}}',
    'JWT_SECRET=fixture-only',
  ].join('\n'));
  const writeEnv = read('scripts/deploy-openflower.sh').match(/^write_runtime_env\(\) \{[\s\S]*?^\}/m)[0];
  const target = resolve(dir, 'api.env');
  function generate(overrides = {}) {
    execFileSync('bash', ['-euc', writeEnv + '\nwrite_runtime_env "$1"', 'fixture', target], {
      env: { PATH: process.env.PATH, ROOT_DIR: dir, DEPLOY_APP_PORT: '9522', ...overrides },
    });
    return parseEnv(readFileSync(target, 'utf8'));
  }
  const defaults = generate({ OPENFLOWER_OSS_ENABLED: 'false', OPENFLOWER_OSS_ACCESS_KEY_SECRET: 'disabled-credential' });
  assert.equal(defaults.KM_DINGTALK_CLIENT_ID, 'fixture-app');
  assert.equal(defaults.KM_DINGTALK_REDIRECT_URI, '');
  assert.equal(defaults.KM_MODEL_PREFERENCES, undefined);
  assert.equal(defaults.JWT_SECRET, '');
  assert.equal(defaults.OPENFLOWER_OSS_ACCESS_KEY_SECRET, undefined);
  assert.equal(defaults.OPENFLOWER_OSS_INTERNAL, undefined);
  const preferences = { subject: { chat: ["user's-model"], image: [], video: [] } };
  const dbPass = 'example #"\\path$';
  const custom = generate({
    DB_PASS: dbPass,
    OPENFLOWER_ADMIN_USERNAME: 'operator',
    CLIENT_HOME_PATH: 'https://studio.example.com',
    OPENFLOWER_OSS_ENABLED: 'true',
    OPENFLOWER_OSS_INTERNAL: 'true',
    OPENFLOWER_OSS_REGION: 'oss-cn-hangzhou',
    OPENFLOWER_OSS_ORIGIN: 'https://upload.example.com',
    OPENFLOWER_OSS_BUCKET: 'studio-media',
    OPENFLOWER_OSS_ACCESS_KEY_ID: 'fixture-id',
    OPENFLOWER_OSS_ACCESS_KEY_SECRET: 'fixture-secret',
    OPENFLOWER_CDN_ORIGIN: 'https://media.example.com',
    DEPLOY_SSH_KEY: '/private/identity',
    OPENFLOWER_TURNSTILE_ENABLED: 'true',
    OPENFLOWER_TURNSTILE_HOSTNAMES: 'studio.example.com',
    KM_DINGTALK_CLIENT_ID: 'other-app',
    KM_DINGTALK_REDIRECT_URI: 'https://studio.example.com/auth/dingtalk/callback',
    KM_MODEL_PREFERENCES: JSON.stringify(preferences),
  });
  assert.equal(custom.KM_DINGTALK_CLIENT_ID, 'other-app');
  assert.equal(custom.DB_PASS, dbPass);
  assert.equal(custom.OPENFLOWER_ADMIN_USERNAME, 'operator');
  assert.equal(custom.OPENFLOWER_CORS_ORIGINS, custom.CLIENT_HOME_PATH);
  assert.equal(custom.OPENMOSAIC_CORS_ORIGINS, custom.CLIENT_HOME_PATH);
  assert.equal(custom.OPENFLOWER_MEDIA_ORIGIN, custom.CLIENT_HOME_PATH);
  assert.equal(custom.OPENFLOWER_OSS_ENABLED, 'true');
  assert.equal(custom.OPENFLOWER_OSS_INTERNAL, 'true');
  assert.equal(custom.OPENFLOWER_OSS_REGION, 'oss-cn-hangzhou');
  assert.equal(custom.OPENFLOWER_OSS_ORIGIN, 'https://upload.example.com');
  assert.equal(custom.OPENFLOWER_OSS_BUCKET, 'studio-media');
  assert.equal(custom.OPENFLOWER_OSS_ACCESS_KEY_ID, 'fixture-id');
  assert.equal(custom.OPENFLOWER_OSS_ACCESS_KEY_SECRET, 'fixture-secret');
  assert.equal(custom.OPENFLOWER_CDN_ORIGIN, 'https://media.example.com');
  assert.equal(custom.DEPLOY_SSH_KEY, undefined);
  assert.equal(custom.OPENFLOWER_TURNSTILE_ENABLED, 'true');
  assert.equal(custom.OPENFLOWER_TURNSTILE_HOSTNAMES, 'studio.example.com');
  assert.equal(custom.KM_DINGTALK_REDIRECT_URI, 'https://studio.example.com/auth/dingtalk/callback');
  assert.equal(custom.KM_MODEL_PREFERENCES, undefined);
});

test('offline deployment check validates the site and enabled OSS without printing credentials', t => {
  const dir = mkdtempSync(resolve(tmpdir(), 'openflower-deploy-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = resolve(dir, '.env');
  function check(override = '') {
    writeFileSync(file, [
      read('deploy/.env.deploy.example'), 'DEPLOY_HOST=host.invalid', 'DB_HOST=database.invalid',
      'DB_USER=fixture', "DB_PASS='fixture# $pass'", 'JWT_SECRET=fixture-only-01234567890123456789',
      'MODELSELL_CREDENTIAL_ENCRYPTION_KEY=' + Buffer.alloc(32, 1).toString('base64'),
      'CLIENT_HOME_PATH=https://studio.example.com', 'OPENFLOWER_OSS_ENABLED=true',
      'OPENFLOWER_OSS_BUCKET=studio-media', 'OPENFLOWER_OSS_REGION=oss-cn-hangzhou',
      'OPENFLOWER_OSS_ACCESS_KEY_ID=fixture-id', 'OPENFLOWER_OSS_ACCESS_KEY_SECRET=fixture-secret',
      override,
    ].join('\n'), { mode: 0o600 });
    return execFileSync('bash', ['scripts/deploy-openflower.sh', '--check'], {
      cwd: root, encoding: 'utf8', stdio: 'pipe', env: { PATH: process.env.PATH, DEPLOY_ENV_FILE: file },
    });
  }
  assert.doesNotMatch(check(), /fixture/);
  assert.throws(() => check('DB_PORT=65536'), /DB_PORT/);
  assert.throws(() => check('REDIS_PORT=invalid'), /REDIS_PORT/);
  assert.throws(() => check('DB_DATABASE=my-db'), /DB_DATABASE/);
  assert.throws(() => check('OPENFLOWER_ADMIN_EMAIL=user@example.com'), /OPENFLOWER_ADMIN_PASSWORD/);
  assert.throws(() => check('OPENFLOWER_ADMIN_EMAIL=user@example.com\nOPENFLOWER_ADMIN_PASSWORD=fixture-password\nOPENFLOWER_ADMIN_USERNAME=long-user-name'), /OPENFLOWER_ADMIN_USERNAME/);
  assert.doesNotThrow(() => check("KM_MODEL_PREFERENCES='invalid-json'"));
  assert.throws(() => check('OPENFLOWER_OSS_ACCESS_KEY_SECRET='), /OPENFLOWER_OSS_ACCESS_KEY_SECRET/);
  assert.throws(() => check('OPENFLOWER_OSS_REGION=cn-hangzhou'), /OPENFLOWER_OSS_REGION/);
  assert.throws(() => check('OPENFLOWER_OSS_INTERNAL=tru'), /OPENFLOWER_OSS_INTERNAL/);
  assert.throws(() => check('OPENFLOWER_OSS_ORIGIN=https://upload.example.com/path'), /OPENFLOWER_OSS_ORIGIN/);
  assert.throws(() => check('OPENFLOWER_CDN_ORIGIN=https://user:password@cdn.example.com/dir'), error =>
    /OPENFLOWER_CDN_ORIGIN/.test(error.stderr) && !/password|fixture/.test(error.stderr));
  assert.throws(() => check('CLIENT_HOME_PATH=http://insecure.invalid'), /CLIENT_HOME_PATH/);
  assert.throws(() => check('DEPLOY_LOCAL_BIN=/not/a/runtime'), /DEPLOY_LOCAL_BIN/);
  assert.throws(() => check('DEPLOY_REMOTE_BIN=relative/bin'), /DEPLOY_REMOTE_BIN/);
  assert.throws(() => check("DEPLOY_REMOTE_BIN='/tmp/a:/tmp/b'"), /DEPLOY_REMOTE_BIN/);
  assert.throws(() => check('DEPLOY_REMOTE_BIN="/tmp/a\'b"'), /DEPLOY_REMOTE_BIN/);
  assert.doesNotMatch(check('DEPLOY_REMOTE_BIN=/home/deploy/.local/node-v24/bin'), /fixture/);
});

test('the release selects the isolated remote toolchain without falling back to system binaries', t => {
  const dir = mkdtempSync(resolve(tmpdir(), 'openflower-bin-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const script = read('scripts/deploy-openflower.sh');
  assert.ok(script.includes("REMOTE_BIN='${DEPLOY_REMOTE_BIN:-}'"));
  const remote = script.split("<<'REMOTE_SCRIPT'\n")[1].split('\nREMOTE_SCRIPT')[0];
  // Stop at the start of the release logic. No SSH, PM2 or application process runs.
  const setup = remote.split('RELEASES_DIR=')[0];
  assert.ok(setup.includes('REMOTE_BIN'));
  const resolveCommands = () => execFileSync('bash', ['-c', setup + '\ncommand -v node pnpm pm2'], {
    env: { PATH: process.env.PATH, REMOTE_BIN: dir, ARCHIVE_PATH: '', ENV_PATH: '' },
    stdio: 'pipe', encoding: 'utf8',
  });
  const names = ['node', 'pnpm', 'pm2'];
  assert.throws(resolveCommands, /node/);
  for (const name of names) writeFileSync(resolve(dir, name), '#!/bin/sh\nexit 1\n', { mode: 0o700 });
  assert.deepEqual(resolveCommands().trim().split('\n'), names.map(name => resolve(dir, name)));
});

test('single native deploy script follows the new-api release and rollback flow', () => {
  const deploy = read('scripts/deploy-openflower.sh');

  for (const mode of ['--full', '--build-only', '--upload-only', '--config-only']) {
    assert.ok(deploy.includes(mode), `missing deployment mode: ${mode}`);
  }
  for (const command of [
    'pnpm --filter @openflower/api build:test',
    'pnpm --filter @openflower/web build',
    'pnpm --filter @openflower/admin build',
    'cp -R "$ROOT_DIR/apps/api/templates" "$BUILD_DIR/stage/apps/api/templates"',
    'CURRENT_LINK="$REMOTE_DIR/current"',
    'if [[ -L "$CURRENT_LINK" ]]',
    'PREVIOUS_TARGET="$(readlink -f "$CURRENT_LINK")"',
    'ln -sfnT "$RELEASE_DIR" "$CURRENT_LINK"',
    'pm2 startOrReload "$REMOTE_DIR/ecosystem.config.cjs"',
    'rollback_release "$PREVIOUS_TARGET"',
    'curl -fsS --max-time 3 "$url"',
    'JSON.stringify(process.env.VALUE',
    'use_artifact_release_id',
    'trap \'rm -f "$ARCHIVE_PATH" "$ENV_PATH"\' EXIT',
    'DEPLOY_PASSWORD="${DEPLOY_PASSWORD:-${DEPLOY_SSH_PASSWORD:-}}"',
    'validate_runtime_secrets',
    'validate_service_host DB_HOST',
    'validate_service_host REDIS_HOST',
    'KM_API_BASE_URL KM_DINGTALK_CLIENT_ID KM_DINGTALK_REDIRECT_URI KM_REGISTER_URL KM_RESET_URL',
    'GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET GOOGLE_CALLBACK_URL',
    'OPENFLOWER_PRIVATE_MEDIA_DIR OPENFLOWER_MEDIA_ORIGIN',
    'ALIYUN_CAPTCHA_ACCESS_KEY_ID ALIYUN_CAPTCHA_ACCESS_KEY_SECRET ALIYUN_CAPTCHA_SCENE_ID',
    'OPENFLOWER_TURNSTILE_SITE_KEY OPENFLOWER_TURNSTILE_SECRET_KEY',
  ]) {
    assert.ok(deploy.includes(command), `missing deployment behavior: ${command}`);
  }
  assert.doesNotMatch(deploy, /apt-get|nodesource|cloudsmith|systemctl|mysqldump|docker|nginx/i);
  assert.doesNotMatch(deploy, /require_var REDIS_PASSWORD/);
});

test('deployment scope contains no server bootstrap or proxy installer', () => {
  for (const removed of [
    'scripts/bootstrap-ubuntu.sh',
    'scripts/remote-activate.sh',
    'scripts/rollback-pm2.sh',
    'deploy/caddy/Caddyfile.template',
  ]) {
    assert.throws(() => read(removed), { code: 'ENOENT' });
  }
});
