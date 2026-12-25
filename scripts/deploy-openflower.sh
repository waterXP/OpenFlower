#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEPLOY_ENV_FILE="${DEPLOY_ENV_FILE:-$ROOT_DIR/deploy/.env.deploy.local}"

log() { printf '\033[1;34m[deploy]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[deploy:warn]\033[0m %s\n' "$*" >&2; }
fail() { printf '\033[1;31m[deploy:error]\033[0m %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
Usage:
  ./scripts/deploy-openflower.sh --check
  ./scripts/deploy-openflower.sh --full
  ./scripts/deploy-openflower.sh --build-only
  ./scripts/deploy-openflower.sh --upload-only
  ./scripts/deploy-openflower.sh --config-only

Modes:
  --check        Validate local settings without building or connecting to the server.
  --full         Build, upload release and runtime config, reload PM2, verify and rollback on failure.
  --build-only   Build API/Web/Admin and create the release archive locally.
  --upload-only  Upload an existing archive, switch release, reload PM2 and verify.
  --config-only  Upload runtime config, reload PM2 and verify without changing the release.

The server requires Node.js >=24.20.0 <25, pnpm 12.3.4, PM2, a reverse proxy, MySQL and Redis.
EOF
}

require_cmd() { command -v "$1" >/dev/null 2>&1 || fail "Missing command: $1"; }

validate_runtime_secrets() (
  export NODE_ENV=production JWT_SECRET MODELSELL_CREDENTIAL_ENCRYPTION_KEY
  export CLIENT_HOME_PATH OPENFLOWER_ADMIN_EMAIL OPENFLOWER_ADMIN_USERNAME OPENFLOWER_ADMIN_PASSWORD
  export OPENFLOWER_OSS_ENABLED OPENFLOWER_OSS_INTERNAL OPENFLOWER_OSS_REGION OPENFLOWER_OSS_BUCKET
  export OPENFLOWER_OSS_ACCESS_KEY_ID OPENFLOWER_OSS_ACCESS_KEY_SECRET OPENFLOWER_OSS_ORIGIN OPENFLOWER_CDN_ORIGIN
  node - "$ROOT_DIR/apps/api/src/config" <<'NODE'
const { deploymentOss, httpsOrigin } = require(process.argv[2] + '/deployment-oss.ts');
const { validateRuntimeSecrets } = require(process.argv[2] + '/runtime-security.ts');
try {
  httpsOrigin('CLIENT_HOME_PATH', process.env.CLIENT_HOME_PATH);
  if (/CHANGE_ME|replace-with/i.test(process.env.MODELSELL_CREDENTIAL_ENCRYPTION_KEY)) {
    throw new Error('MODELSELL_CREDENTIAL_ENCRYPTION_KEY contains a placeholder');
  }
  validateRuntimeSecrets();
  const storage = deploymentOss();
  if (storage && !storage.cdnOrigin) {
    console.warn('OPENFLOWER_CDN_ORIGIN 未填，素材链接将使用 OSS 上传域名。私有 Bucket 需要可读的素材域名。');
  }
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
NODE
)

validate_service_host() {
  local key="$1"
  local value="${!key:-}"
  [[ "$value" =~ ^[A-Za-z0-9._:-]+$ ]] || fail "$key contains unsupported characters"
}

remote_ssh() {
  if [[ -n "${DEPLOY_SSH_KEY:-}" ]]; then
    ssh "${ssh_args[@]}" -i "${DEPLOY_SSH_KEY/#\~/$HOME}" "$DEPLOY_USER@$DEPLOY_HOST" "$@"
  elif [[ -n "${DEPLOY_PASSWORD:-}" ]]; then
    SSHPASS="$DEPLOY_PASSWORD" sshpass -e ssh "${ssh_args[@]}" \
      -o PreferredAuthentications=password -o PubkeyAuthentication=no -o NumberOfPasswordPrompts=1 \
      "$DEPLOY_USER@$DEPLOY_HOST" "$@"
  else
    ssh "${ssh_args[@]}" "$DEPLOY_USER@$DEPLOY_HOST" "$@"
  fi
}

remote_scp() {
  if [[ -n "${DEPLOY_SSH_KEY:-}" ]]; then
    scp "${scp_args[@]}" -i "${DEPLOY_SSH_KEY/#\~/$HOME}" "$@"
  elif [[ -n "${DEPLOY_PASSWORD:-}" ]]; then
    SSHPASS="$DEPLOY_PASSWORD" sshpass -e scp "${scp_args[@]}" \
      -o PreferredAuthentications=password -o PubkeyAuthentication=no -o NumberOfPasswordPrompts=1 "$@"
  else
    scp "${scp_args[@]}" "$@"
  fi
}

init_context() {
  [[ -f "$DEPLOY_ENV_FILE" ]] || fail "Missing $DEPLOY_ENV_FILE. Copy deploy/.env.deploy.example first."
  # Keep deployment secrets out of child processes such as the Web/Admin builds.
  # shellcheck disable=SC1090
  source "$DEPLOY_ENV_FILE"

  # Only this invocation uses the project toolchains. Leave login shells unchanged.
  if [[ -n "${DEPLOY_LOCAL_BIN:-}" ]]; then
    [[ "$DEPLOY_LOCAL_BIN" == /* && "$DEPLOY_LOCAL_BIN" != *:* ]] || fail "DEPLOY_LOCAL_BIN must be one absolute directory"
    for tool in node pnpm; do
      [[ -f "$DEPLOY_LOCAL_BIN/$tool" && -x "$DEPLOY_LOCAL_BIN/$tool" ]] || fail "DEPLOY_LOCAL_BIN is missing executable $tool"
    done
    export PATH="$DEPLOY_LOCAL_BIN:$PATH"
  fi
  if [[ -n "${DEPLOY_REMOTE_BIN:-}" ]]; then
    [[ "$DEPLOY_REMOTE_BIN" =~ ^/[a-zA-Z0-9_./+-]+$ ]] || fail "DEPLOY_REMOTE_BIN must be one absolute directory without shell characters"
  fi

  # Normalize existing deployment configuration to the current runtime keys.
  OPENFLOWER_CORS_ORIGINS="${OPENFLOWER_CORS_ORIGINS-${OPENMOSAIC_CORS_ORIGINS-}}"
  OPENFLOWER_SWAGGER_ENABLED="${OPENFLOWER_SWAGGER_ENABLED-${OPENMOSAIC_SWAGGER_ENABLED-}}"
  if [[ -z "${OPENFLOWER_ADMIN_EMAIL+x}${OPENFLOWER_ADMIN_PASSWORD+x}" ]]; then
    OPENFLOWER_ADMIN_EMAIL="${OPENMOSAIC_ADMIN_EMAIL-}"
    OPENFLOWER_ADMIN_PASSWORD="${OPENMOSAIC_ADMIN_PASSWORD-}"
  fi

  DEPLOY_PORT="${DEPLOY_PORT:-${DEPLOY_SSH_PORT:-22}}"
  DEPLOY_USER="${DEPLOY_USER:-${DEPLOY_SSH_USER:-root}}"
  DEPLOY_PASSWORD="${DEPLOY_PASSWORD:-${DEPLOY_SSH_PASSWORD:-}}"
  DEPLOY_REMOTE_DIR="${DEPLOY_REMOTE_DIR:-/www/wwwroot/openflower}"
  DEPLOY_PM2_APP_NAME="${DEPLOY_PM2_APP_NAME:-openflower-api}"
  DEPLOY_APP_PORT="${DEPLOY_APP_PORT:-9522}"
  DEPLOY_HEALTH_PATH="${DEPLOY_HEALTH_PATH:-/api/config/queryFronet}"
  DEPLOY_HEALTH_TIMEOUT="${DEPLOY_HEALTH_TIMEOUT:-60}"
  DEPLOY_KEEP_RELEASES="${DEPLOY_KEEP_RELEASES:-5}"
  PUBLIC_API_BASE="${PUBLIC_API_BASE:-/api}"

  local key missing=()
  for key in DEPLOY_HOST DEPLOY_REMOTE_DIR DEPLOY_PM2_APP_NAME CLIENT_HOME_PATH DB_HOST DB_PORT DB_DATABASE DB_USER DB_PASS REDIS_HOST REDIS_PORT JWT_SECRET MODELSELL_CREDENTIAL_ENCRYPTION_KEY; do
    [[ -n "${!key:-}" ]] || missing+=("$key")
  done
  if [[ "${OPENFLOWER_OSS_ENABLED:-}" == true ]]; then
    for key in OPENFLOWER_OSS_REGION OPENFLOWER_OSS_BUCKET OPENFLOWER_OSS_ACCESS_KEY_ID OPENFLOWER_OSS_ACCESS_KEY_SECRET; do
      [[ -n "${!key:-}" ]] || missing+=("$key")
    done
  fi
  [[ "${#missing[@]}" == 0 ]] || fail "缺少配置项 ${missing[*]}"
  [[ "$DB_DATABASE" =~ ^[a-zA-Z0-9_]{1,64}$ ]] || fail "DB_DATABASE must contain 1-64 letters, digits or underscores"
  for key in DEPLOY_PORT DEPLOY_APP_PORT DB_PORT REDIS_PORT; do
    [[ "${!key}" =~ ^[0-9]{1,5}$ ]] && (( 10#${!key} >= 1 && 10#${!key} <= 65535 )) || fail "$key must be a port between 1 and 65535"
  done
  CLIENT_HOME_PATH="${CLIENT_HOME_PATH%/}"

  BUILD_DIR="$ROOT_DIR/build/openflower"
  ARCHIVE_NAME="openflower-release.tar.gz"
  ARCHIVE_PATH="$BUILD_DIR/$ARCHIVE_NAME"
  REMOTE_TMP_DIR="/tmp/${DEPLOY_PM2_APP_NAME}-deploy"
  REMOTE_ARCHIVE="$REMOTE_TMP_DIR/$ARCHIVE_NAME"
  REMOTE_ENV="$REMOTE_TMP_DIR/.env"
  VERSION="$(git -C "$ROOT_DIR" rev-parse --short HEAD 2>/dev/null || echo dev)"
  VERSION_SAFE="$(printf '%s' "$VERSION" | tr -c 'A-Za-z0-9._-' '_')"
  RELEASE_ID="${DEPLOY_RELEASE_ID:-$(date -u +%Y%m%d%H%M%S)-$VERSION_SAFE}"
  ssh_args=(-p "$DEPLOY_PORT" -o StrictHostKeyChecking=accept-new)
  scp_args=(-P "$DEPLOY_PORT" -o StrictHostKeyChecking=accept-new)

  [[ "$DEPLOY_HEALTH_TIMEOUT" =~ ^[0-9]+$ ]] || fail "DEPLOY_HEALTH_TIMEOUT must be an integer"
  [[ "$DEPLOY_KEEP_RELEASES" =~ ^[0-9]+$ ]] || fail "DEPLOY_KEEP_RELEASES must be an integer"
  [[ "$DEPLOY_REMOTE_DIR" == /* && "$DEPLOY_REMOTE_DIR" != *"'"* ]] || fail "DEPLOY_REMOTE_DIR must be an absolute path without single quotes"
  [[ "$DEPLOY_PM2_APP_NAME" =~ ^[A-Za-z0-9._-]+$ ]] || fail "DEPLOY_PM2_APP_NAME contains unsupported characters"
  [[ "$DEPLOY_HOST" != *CHANGE_ME* && "$DEPLOY_HOST" != 203.0.113.10 ]] || fail "DEPLOY_HOST still contains a placeholder"
  if [[ -n "${DEPLOY_PASSWORD:-}" && -z "${DEPLOY_SSH_KEY:-}" ]]; then require_cmd sshpass; fi
  validate_runtime_secrets
  validate_service_host DB_HOST
  validate_service_host REDIS_HOST
}

write_runtime_env() {
  local target="$1"
  umask 077
  : > "$target"
  local keys=(
    NODE_ENV PORT DB_HOST DB_PORT DB_DATABASE DB_USER DB_PASS DB_SYNC MYSQL_CONNECTION_LIMIT MYSQL_CONNECT_TIMEOUT MYSQL_QUEUE_LIMIT MYSQL_SLOW_QUERY_MS
    REDIS_HOST REDIS_PORT REDIS_USER REDIS_PASSWORD JWT_SECRET JWT_EXPIRESIN CLIENT_HOME_PATH OPENFLOWER_CORS_ORIGINS OPENFLOWER_SWAGGER_ENABLED
    OPENFLOWER_ADMIN_EMAIL OPENFLOWER_ADMIN_USERNAME OPENFLOWER_ADMIN_PASSWORD
    OPENMOSAIC_CORS_ORIGINS OPENMOSAIC_SWAGGER_ENABLED OPENMOSAIC_ADMIN_EMAIL OPENMOSAIC_ADMIN_PASSWORD
    OPENFLOWER_TURNSTILE_ENABLED OPENFLOWER_TURNSTILE_HOSTNAMES OPENFLOWER_TURNSTILE_SITE_KEY OPENFLOWER_TURNSTILE_SECRET_KEY
    OPENFLOWER_PRIVATE_MEDIA_DIR OPENFLOWER_MEDIA_ORIGIN
    OPENFLOWER_OSS_ENABLED
    ALIYUN_CAPTCHA_ACCESS_KEY_ID ALIYUN_CAPTCHA_ACCESS_KEY_SECRET ALIYUN_CAPTCHA_SCENE_ID ALIYUN_CAPTCHA_ENDPOINT
    KM_API_BASE_URL KM_DINGTALK_CLIENT_ID KM_DINGTALK_REDIRECT_URI KM_REGISTER_URL KM_RESET_URL
    MODELSELL_CREDENTIAL_ENCRYPTION_KEY MODELSELL_SSO_BASE_URL MODELSELL_SSO_CLIENT_SECRET OPENFLOWER_MODELSELL_ORIGINS OPENFLOWER_MODELSELL_AGENT_ORIGINS
    MODELSELL_SSO_CALLBACK_URL MODELSELL_SSO_CALLBACK_URLS GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET GOOGLE_CALLBACK_URL CANVAS_SYNC_USE_REDIS CANVAS_MAX_SNAPSHOTS_PER_CANVAS
    CANVAS_SNAPSHOT_DEBOUNCE_MS CANVAS_TRIM_MAXLEN LOG_LEVEL LOG_VERBOSE
  )
  PORT="$DEPLOY_APP_PORT"
  NODE_ENV=production
  DB_SYNC=false
  OPENFLOWER_CORS_ORIGINS="${OPENFLOWER_CORS_ORIGINS:-${CLIENT_HOME_PATH:-}}"
  OPENFLOWER_MEDIA_ORIGIN="${OPENFLOWER_MEDIA_ORIGIN:-${CLIENT_HOME_PATH:-}}"
  # Config-only releases and rollbacks may still run the previous API version.
  OPENMOSAIC_CORS_ORIGINS="${OPENFLOWER_CORS_ORIGINS-}"
  OPENMOSAIC_SWAGGER_ENABLED="${OPENFLOWER_SWAGGER_ENABLED-}"
  OPENMOSAIC_ADMIN_EMAIL="${OPENFLOWER_ADMIN_EMAIL-}"
  OPENMOSAIC_ADMIN_PASSWORD="${OPENFLOWER_ADMIN_PASSWORD-}"
  # Reuse only the public application ID. Loopback callbacks and personal data stay local.
  if [[ -z "${KM_DINGTALK_CLIENT_ID:-}" && -f "$ROOT_DIR/apps/api/.env" ]]; then
    KM_DINGTALK_CLIENT_ID="$(node -e '
      const { parseEnv } = require("node:util");
      const local = parseEnv(require("node:fs").readFileSync(process.argv[1], "utf8"));
      process.stdout.write(local.KM_DINGTALK_CLIENT_ID?.trim() || "");
    ' "$ROOT_DIR/apps/api/.env")"
  fi
  # Keep an existing binding set by PM2 when upgrading a legacy configuration.
  if [[ -n "${OPENFLOWER_BIND_HOST:-}" ]]; then keys+=(OPENFLOWER_BIND_HOST); fi
  if [[ "${OPENFLOWER_OSS_ENABLED:-}" == true ]]; then
    keys+=(OPENFLOWER_OSS_INTERNAL OPENFLOWER_OSS_REGION OPENFLOWER_OSS_BUCKET OPENFLOWER_OSS_ACCESS_KEY_ID OPENFLOWER_OSS_ACCESS_KEY_SECRET OPENFLOWER_OSS_ORIGIN OPENFLOWER_CDN_ORIGIN)
  fi
  for key in "${keys[@]}"; do
    KEY="$key" VALUE="${!key:-}" node -e '
      // dotenv preserves JSON escapes for quotes and backslashes. Keep such passwords literal.
      const value = process.env.VALUE || "";
      let encoded = JSON.stringify(process.env.VALUE || "");
      if (/["\\]/.test(value)) {
        const quote = ["\x27", "\x60"].find(q => !value.includes(q));
        if (!quote || /[\r\n]/.test(value)) throw new Error("Unsupported quoting in " + process.env.KEY);
        encoded = quote + value + quote;
      }
      process.stdout.write(`${process.env.KEY}=${encoded}\n`);
    ' >> "$target"
  done
  # dotenv keeps backslashes in double-quoted JSON. Quote the compact JSON once instead.
  if [[ -n "${KM_MODEL_PREFERENCES:-}" ]]; then
    local preferences
    preferences="$(VALUE="$KM_MODEL_PREFERENCES" node -e '
      let parsed;
      try { parsed = JSON.parse(process.env.VALUE); } catch { process.exit(1); }
      process.stdout.write(JSON.stringify(parsed).replaceAll("\x27", "\\u0027"));
    ')" || fail "KM_MODEL_PREFERENCES must be valid JSON"
    printf "KM_MODEL_PREFERENCES='%s'\n" "$preferences" >> "$target"
  fi
}

build_package() {
  require_cmd node
  require_cmd pnpm
  require_cmd tar
  node "$ROOT_DIR/scripts/check-runtime.mjs"
  rm -rf "$BUILD_DIR"
  mkdir -p "$BUILD_DIR/stage/apps/api/public" "$BUILD_DIR/stage/apps/web" "$BUILD_DIR/stage/apps/admin"

  log "Build API"
  (cd "$ROOT_DIR" && pnpm --filter @openflower/api build:test)
  log "Build Web"
  (cd "$ROOT_DIR" && VITE_GLOB_API_URL="$PUBLIC_API_BASE" VITE_APP_API_BASEURL="$PUBLIC_API_BASE" pnpm --filter @openflower/web build)
  log "Build Admin"
  (cd "$ROOT_DIR" && VITE_APP_API_BASEURL="$PUBLIC_API_BASE" VITE_BASE_PATH=/admin/ VITE_OPEN_PROXY=false pnpm --filter @openflower/admin build)

  cp "$ROOT_DIR/package.json" "$ROOT_DIR/pnpm-lock.yaml" "$ROOT_DIR/pnpm-workspace.yaml" "$ROOT_DIR/LICENSE" "$ROOT_DIR/LICENSE.en" "$ROOT_DIR/NOTICE" "$BUILD_DIR/stage/"
  cp -R "$ROOT_DIR/licenses" "$BUILD_DIR/stage/licenses"
  cp "$ROOT_DIR/apps/api/package.json" "$ROOT_DIR/apps/api/OpenFlower-LICENSE.txt" "$ROOT_DIR/apps/api/OpenFlower-LICENSE.en.txt" "$ROOT_DIR/apps/api/NOTICE" "$BUILD_DIR/stage/apps/api/"
  cp -R "$ROOT_DIR/apps/api/dist" "$BUILD_DIR/stage/apps/api/dist"
  cp -R "$ROOT_DIR/apps/api/templates" "$BUILD_DIR/stage/apps/api/templates"
  cp -R "$ROOT_DIR/apps/web/chat-dist" "$BUILD_DIR/stage/apps/web/chat-dist"
  cp -R "$ROOT_DIR/apps/admin/admin-dist" "$BUILD_DIR/stage/apps/admin/admin-dist"
  touch "$BUILD_DIR/stage/apps/api/public/.gitkeep"
  printf '%s\n' "$RELEASE_ID" > "$BUILD_DIR/stage/RELEASE_ID"
  tar -C "$BUILD_DIR/stage" -czf "$ARCHIVE_PATH" .
  rm -rf "$BUILD_DIR/stage"
  log "Package ready: $ARCHIVE_PATH"
}

require_artifact() { [[ -f "$ARCHIVE_PATH" ]] || fail "Missing $ARCHIVE_PATH. Run --build-only first."; }

use_artifact_release_id() {
  local artifact_release_id
  artifact_release_id="$(tar -xOf "$ARCHIVE_PATH" ./RELEASE_ID 2>/dev/null | head -n 1)"
  [[ "$artifact_release_id" =~ ^[0-9]{14}-[A-Za-z0-9._-]+$ ]] || fail "Invalid RELEASE_ID in $ARCHIVE_PATH"
  RELEASE_ID="$artifact_release_id"
}

prepare_remote() {
  require_cmd ssh
  require_cmd scp
  remote_ssh "mkdir -p '$REMOTE_TMP_DIR' '$DEPLOY_REMOTE_DIR/releases' '$DEPLOY_REMOTE_DIR/shared/public/service_file'"
}

write_ecosystem() {
  local target="$1"
  cat > "$target" <<EOF
module.exports = {
  apps: [{
    name: '${DEPLOY_PM2_APP_NAME}',
    cwd: '${DEPLOY_REMOTE_DIR}/current/apps/api',
    script: 'dist/main.js',
    interpreter: process.env.OPENFLOWER_NODE_EXECUTABLE || 'node',
    instances: 1,
    exec_mode: 'fork',
    autorestart: true,
    watch: false,
    max_memory_restart: '2G',
    env: { NODE_ENV: 'production' }
  }]
};
EOF
}

run_remote_deploy() {
  local apply_release="$1"
  local install_env="$2"
  remote_ssh "REMOTE_DIR='$DEPLOY_REMOTE_DIR' REMOTE_BIN='${DEPLOY_REMOTE_BIN:-}' PM2_APP_NAME='$DEPLOY_PM2_APP_NAME' APP_PORT='$DEPLOY_APP_PORT' ARCHIVE_PATH='$REMOTE_ARCHIVE' ENV_PATH='$REMOTE_ENV' RELEASE_ID='$RELEASE_ID' APPLY_RELEASE='$apply_release' INSTALL_ENV='$install_env' HEALTH_PATH='$DEPLOY_HEALTH_PATH' HEALTH_TIMEOUT='$DEPLOY_HEALTH_TIMEOUT' KEEP_RELEASES='$DEPLOY_KEEP_RELEASES' bash -s" <<'REMOTE_SCRIPT'
set -Eeuo pipefail
trap 'rm -f "$ARCHIVE_PATH" "$ENV_PATH"' EXIT

if [[ -n "${REMOTE_BIN:-}" ]]; then
  for tool in node pnpm pm2; do
    if [[ ! -f "$REMOTE_BIN/$tool" || ! -x "$REMOTE_BIN/$tool" ]]; then
      echo "DEPLOY_REMOTE_BIN is missing executable $tool" >&2
      exit 1
    fi
  done
  export PATH="$REMOTE_BIN:$PATH"
fi

RELEASES_DIR="$REMOTE_DIR/releases"
CURRENT_LINK="$REMOTE_DIR/current"
RELEASE_DIR="$RELEASES_DIR/$RELEASE_ID"
PREVIOUS_TARGET=""
if [[ -L "$CURRENT_LINK" ]]; then
  PREVIOUS_TARGET="$(readlink -f "$CURRENT_LINK")"
fi
ENV_BACKUP=""

log() { printf '[remote-deploy] %s\n' "$*"; }
warn() { printf '[remote-deploy:warn] %s\n' "$*" >&2; }

wait_service_healthy() {
  local path="$HEALTH_PATH"
  [[ "$path" == /* ]] || path="/$path"
  local url="http://127.0.0.1:${APP_PORT}${path}"
  local deadline=$((SECONDS + HEALTH_TIMEOUT))
  while (( SECONDS < deadline )); do
    if pm2 describe "$PM2_APP_NAME" >/dev/null 2>&1 && curl -fsS --max-time 3 "$url" >/dev/null; then
      log "Health check passed: $url"
      return 0
    fi
    sleep 1
  done
  warn "Health check failed: $url"
  return 1
}

reload_pm2() {
  OPENFLOWER_NODE_EXECUTABLE="$NODE_EXECUTABLE" pm2 startOrReload "$REMOTE_DIR/ecosystem.config.cjs" --update-env
  pm2 save
}

rollback_release() {
  local previous="$1"
  warn "Rolling back release"
  if [[ -n "$ENV_BACKUP" && -f "$ENV_BACKUP" ]]; then cp "$ENV_BACKUP" "$REMOTE_DIR/.env"; chmod 600 "$REMOTE_DIR/.env"; fi
  if [[ -n "$previous" && -d "$previous" ]]; then
    ln -sfnT "$previous" "$CURRENT_LINK"
    ln -sfn "$REMOTE_DIR/.env" "$CURRENT_LINK/apps/api/.env"
    reload_pm2 || true
    wait_service_healthy || true
  else
    rm -f "$CURRENT_LINK"
    pm2 delete "$PM2_APP_NAME" || true
  fi
}

cleanup_old_releases() {
  local index=0 release current
  current="$(readlink -f "$CURRENT_LINK" 2>/dev/null || true)"
  while IFS= read -r release; do
    [[ -n "$release" ]] || continue
    index=$((index + 1))
    if (( index > KEEP_RELEASES )) && [[ "$(readlink -f "$release")" != "$current" ]]; then rm -rf "$release"; fi
  done < <(ls -1dt "$RELEASES_DIR"/* 2>/dev/null || true)
}

command -v node >/dev/null || { echo 'Missing remote command: node' >&2; exit 1; }
command -v pnpm >/dev/null || { echo 'Missing remote command: pnpm' >&2; exit 1; }
command -v pm2 >/dev/null || { echo 'Missing remote command: pm2' >&2; exit 1; }
command -v curl >/dev/null || { echo 'Missing remote command: curl' >&2; exit 1; }
node -e 'const [major, minor, patch] = process.versions.node.split(".").map(Number); if (major !== 24 || minor < 20) { console.error("Node.js >=24.20.0 <25 is required before deployment"); process.exit(1); }'
[[ "$(pnpm --version)" == "12.3.4" ]] || { echo 'pnpm 12.3.4 is required before deployment' >&2; exit 1; }
NODE_EXECUTABLE="$(node -p 'process.execPath')"
mkdir -p "$RELEASES_DIR" "$REMOTE_DIR/shared/public/service_file"

if [[ "$INSTALL_ENV" == 1 ]]; then
  if [[ -f "$REMOTE_DIR/.env" ]]; then ENV_BACKUP="$REMOTE_DIR/.env.rollback.$RELEASE_ID"; cp "$REMOTE_DIR/.env" "$ENV_BACKUP"; fi
  install -m 600 "$ENV_PATH" "$REMOTE_DIR/.env"
fi

if [[ "$APPLY_RELEASE" == 1 ]]; then
  if ! {
    rm -rf "$RELEASE_DIR"
    mkdir -p "$RELEASE_DIR"
    tar -xzf "$ARCHIVE_PATH" -C "$RELEASE_DIR"
    rm -rf "$RELEASE_DIR/apps/api/public"
    ln -s "$REMOTE_DIR/shared/public" "$RELEASE_DIR/apps/api/public"
    ln -sfn "$REMOTE_DIR/.env" "$RELEASE_DIR/apps/api/.env"
    cd "$RELEASE_DIR"
    pnpm install --prod --frozen-lockfile --filter @openflower/api...
  }; then
    rollback_release "$PREVIOUS_TARGET"
    exit 1
  fi
  ln -sfnT "$RELEASE_DIR" "$CURRENT_LINK"
fi

if [[ -d "$CURRENT_LINK/apps/api" ]]; then
  ln -sfn "$REMOTE_DIR/.env" "$CURRENT_LINK/apps/api/.env"
  if ! reload_pm2 || ! wait_service_healthy; then rollback_release "$PREVIOUS_TARGET"; exit 1; fi
  cleanup_old_releases
  [[ -z "$ENV_BACKUP" ]] || rm -f "$ENV_BACKUP"
else
  log "Config uploaded; no current release exists yet"
fi
REMOTE_SCRIPT
}

upload_release() {
  require_artifact
  use_artifact_release_id
  prepare_remote
  local ecosystem
  ecosystem="$(mktemp)"
  trap 'rm -f "$ecosystem"' RETURN
  write_ecosystem "$ecosystem"
  remote_scp "$ARCHIVE_PATH" "$DEPLOY_USER@$DEPLOY_HOST:$REMOTE_ARCHIVE"
  remote_scp "$ecosystem" "$DEPLOY_USER@$DEPLOY_HOST:$DEPLOY_REMOTE_DIR/ecosystem.config.cjs"
  rm -f "$ecosystem"
  trap - RETURN
  run_remote_deploy 1 0
}

upload_config() {
  prepare_remote
  local runtime_env
  runtime_env="$(mktemp)"
  trap 'rm -f "$runtime_env"' RETURN
  write_runtime_env "$runtime_env"
  remote_scp "$runtime_env" "$DEPLOY_USER@$DEPLOY_HOST:$REMOTE_ENV"
  run_remote_deploy 0 1
  rm -f "$runtime_env"
  trap - RETURN
}

full_deploy() {
  build_package
  use_artifact_release_id
  prepare_remote
  local runtime_env
  runtime_env="$(mktemp)"
  local ecosystem
  ecosystem="$(mktemp)"
  trap 'rm -f "$runtime_env" "$ecosystem"' RETURN
  write_runtime_env "$runtime_env"
  write_ecosystem "$ecosystem"
  remote_scp "$ARCHIVE_PATH" "$DEPLOY_USER@$DEPLOY_HOST:$REMOTE_ARCHIVE"
  remote_scp "$runtime_env" "$DEPLOY_USER@$DEPLOY_HOST:$REMOTE_ENV"
  remote_scp "$ecosystem" "$DEPLOY_USER@$DEPLOY_HOST:$DEPLOY_REMOTE_DIR/ecosystem.config.cjs"
  run_remote_deploy 1 1
  rm -f "$runtime_env" "$ecosystem"
  trap - RETURN
}

main() {
  init_context
  case "${1:-}" in
    --check)
      write_runtime_env /dev/null
      log "本地配置检查通过，未连接服务器或云服务"
      ;;
    --full) full_deploy ;;
    --build-only) build_package ;;
    --upload-only) upload_release ;;
    --config-only) upload_config ;;
    -h|--help) usage ;;
    *) usage; fail "Choose --check, --full, --build-only, --upload-only or --config-only" ;;
  esac
}

main "$@"
