#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

usage() {
  echo 'npm run deploy:test -- [--web-only] [--build-only]'
  echo '默认发布本地 HEAD 到 162 测试机。--web-only 只更新前后台，--build-only 仅在本地打包。'
}

mode=full
build_only=false
for arg in "$@"; do
  case "$arg" in
    --web-only) mode=web ;;
    --build-only) build_only=true ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
done

rev=$(git rev-parse --verify HEAD)
echo "[test-162] 本次使用已提交版本 ${rev}，未提交内容不参与构建。"
host=openflower-test
base=/opt/openflower-trial/openflower-test
opts=(-F deploy/test-162/ssh_config)
if ! "$build_only"; then
  ssh "${opts[@]}" "$host" "cd '$base' && test -f compose.yaml && bash test.sh ps"
fi

mkdir -p build
work=$(mktemp -d "$PWD/build/test-162.${rev:0:8}.XXXXXXXX")
trap 'rm -rf "$work/src" "$work/update" "$work/deps" "$work/stale"' EXIT
mkdir -p "$work/src" "$work/update/apps/api"
git archive "$rev" | tar -xf - -C "$work/src"
printf '%s\n' "$rev" > "$work/update/COMMIT"
node scripts/prepare-test-deps.mjs "$work/src" "$mode"
(
  cd "$work/src"
  if [[ "$mode" == full ]]; then
    npm run build:test --workspace=apps/api
    test -s apps/api/dist/main.js
    cp -R apps/api/dist apps/api/package.json "$work/update/apps/api/"
  fi
  VITE_GLOB_API_URL=/api VITE_APP_API_BASEURL=/api npm run build --workspace=apps/web
  VITE_APP_API_BASEURL=/api VITE_BASE_PATH=/admin/ VITE_OPEN_PROXY=false npm run build --workspace=apps/admin
  test -s apps/web/chat-dist/index.html
  test -s apps/admin/admin-dist/index.html
  cp -R apps/web/chat-dist "$work/update/site"
  cp -R apps/admin/admin-dist "$work/update/site/admin"
)
archive="$work/update.tgz"
# macOS bsdtar also writes extended attributes as PAX headers, independently of AppleDouble.
tar_options=(-czf "$archive")
if [[ "$OSTYPE" == darwin* ]]; then tar_options+=(--no-xattrs); fi
COPYFILE_DISABLE=1 tar "${tar_options[@]}" -C "$work/update" COMMIT apps site
checksum=$(node -e 'process.stdout.write(require("node:crypto").hash("sha256", require("node:fs").readFileSync(process.argv[1])))' "$archive")
printf '%s  update.tgz\n' "$checksum" > "$archive.sha256"
echo "[test-162] 打包完成 $archive"
if "$build_only"; then exit 0; fi

release=$(ssh "${opts[@]}" "$host" "cd '$base' && mktemp -d release-${rev:0:8}.XXXXXXXX")
[[ "$release" =~ ^release-[0-9a-f]{8}\.[a-zA-Z0-9]{8}$ ]] || { echo '测试机发布目录异常' >&2; exit 1; }
echo "[test-162] 远程发布目录 $base/$release"
scp "${opts[@]}" "$archive" "$host:$base/$release/update.tgz"
ssh "${opts[@]}" "$host" "cd '$base' && bash -s -- '$release' '$rev' '$mode' '$checksum'" < deploy/test-162/publish.sh
echo "[test-162] 已发布 $rev  http://172.16.9.162:18081/"
