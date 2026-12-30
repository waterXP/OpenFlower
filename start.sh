#!/usr/bin/env bash
# Start OpenFlower with native MySQL and Redis, or just the workspace apps.
set -euo pipefail
cd -P "$(dirname "$0")"

fail() { echo "OpenFlower: $*" >&2; exit 1; }
[[ $# == 0 || ( $# == 1 && $1 == --apps-only ) ]] || fail '用法：./start.sh [--apps-only]'

# Prefer the project's local Node/pnpm pair without changing the user's shell.
for bin in "$PWD"/.local/production/node-v24.*-darwin-*/bin; do
  if [[ -x "$bin/node" && -x "$bin/pnpm" ]]; then
    export PATH="$bin:$PATH"
    break
  fi
done
for tool in node pnpm; do
  command -v "$tool" >/dev/null || fail "找不到 $tool"
done
node scripts/check-runtime.mjs
[[ -d node_modules ]] || fail '请先执行 pnpm install --frozen-lockfile'

# Target the app workspaces directly. The root dev script calls this file.
start_apps() {
  local app
  local filters=()
  for app in "$@"; do
    filters+=(--filter "@openflower/$app")
  done
  # Nest's watcher and API child both inherit pnpm's output pipes.
  local guard
  guard=$(node -p 'require("node:url").pathToFileURL("scripts/api-stdio.mjs").href')
  export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--import=$guard"
  exec pnpm --parallel "${filters[@]}" dev
}
if [[ ${1:-} == --apps-only ]]; then
  start_apps api web admin
fi

command -v lsof >/dev/null || fail '找不到 lsof'
for config in apps/api/.env .local/mysql.cnf .local/redis.conf; do
  [[ -r "$config" ]] || fail "缺少 $config，此脚本用于已配置的本机环境。Docker 环境请参阅 README.md"
done

# Read only the endpoints. Do not source .env as shell code.
ports=$(node -e '
  process.loadEnvFile("apps/api/.env")
  const { DB_HOST, REDIS_HOST, DB_PORT, REDIS_PORT, PORT } = process.env
  if (![DB_HOST, REDIS_HOST].every(host => ["localhost", "127.0.0.1"].includes(host))) process.exit(1)
  const ports = [DB_PORT, REDIS_PORT, PORT || "9520"]
  if (!ports.every(p => /^\d+$/.test(p) && p > 0 && p < 65536)) process.exit(1)
  console.log(ports.join(" "))
') || fail '请检查 apps/api/.env 中的本机数据库地址和端口'
read -r mysql_port redis_port api_port <<< "$ports"

listener() {
  lsof -nP -t -iTCP:"$1" -sTCP:LISTEN 2>/dev/null || true
}

# Only reuse processes belonging to this checkout.
apps=()
check_app() {
  local app=$1 port=$2 pid
  pid=$(listener "$port")
  if [[ -z "$pid" ]]; then
    apps+=("$app")
  else
    lsof -a -p "$pid" -d cwd -Fn | grep -Fx "n$PWD/apps/$app" >/dev/null ||
      fail "端口 $port 已被其他程序占用，无法启动 $app"
    echo "复用 $app ($port)"
  fi
}
check_app api "$api_port"
check_app web 12002
check_app admin 12003

ensure_service() {
  local name=$1 port=$2 pidfile=".local/run/$1.pid" pid
  shift 2
  pid=$(listener "$port")
  if [[ -n "$pid" ]]; then
    [[ -r "$pidfile" && "$pid" == "$(<"$pidfile")" ]] || fail "端口 $port 已被其他程序占用，无法启动 $name"
    echo "复用 $name ($port)"
    return
  fi
  echo "正在启动 $name ($port)"
  "$@" || fail "$name 启动失败，请检查 .local/logs/$name.log"
  for ((i=0; i<50; i++)); do
    if [[ -s "$pidfile" && "$(listener "$port")" == "$(<"$pidfile")" ]]; then return; fi
    sleep 0.2
  done
  fail "$name 未在端口 $port 就绪，请检查 .local/logs/$name.log"
}

mkdir -p .local/run .local/logs
ensure_service mysql "$mysql_port" mysqld --defaults-file="$PWD/.local/mysql.cnf" --daemonize
ensure_service redis "$redis_port" redis-server "$PWD/.local/redis.conf"

echo "用户端 http://localhost:12002/home  管理端 http://localhost:12003  API http://localhost:$api_port"
if (( ${#apps[@]} )); then
  start_apps "${apps[@]}"
else
  echo '所有服务已在运行'
fi
