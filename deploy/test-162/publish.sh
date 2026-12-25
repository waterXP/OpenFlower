#!/usr/bin/env bash
# Sent over SSH by scripts/deploy-test.sh. Run from the existing Compose directory.
set -euo pipefail
release=$1
rev=$2
mode=$3
checksum=$4
[[ "$rev" =~ ^[0-9a-f]{40}$ && "$checksum" =~ ^[0-9a-f]{64}$ ]]
[[ "$release" =~ ^release-[0-9a-f]{8}\.[a-zA-Z0-9]{8}$ && "$release" == "release-${rev:0:8}."* ]]
[[ "$mode" == full || "$mode" == web ]]
r="$PWD/$release"
[[ -d "$r" && ! -L "$r" && ! -e "$r/site.before" && ! -e "$r/success" && ! -L "$r/success" ]]
[[ -f compose.yaml && -f api.env && -f redis.env && -s site/index.html && -s site/admin/index.html ]]
compose=(docker compose -p openflower-test -f compose.yaml)
exec 9>.web-release.lock
flock -n 9 || { echo '已有测试环境发布正在进行' >&2; exit 1; }
(
  cd "$r"
  printf '%s  update.tgz\n' "$checksum" | sha256sum -c -
  tar -xzf update.tgz
  [[ "$(cat COMMIT)" == "$rev" && -s site/index.html && -s site/admin/index.html ]]
)
for service in web cache api; do
  [[ "$(docker inspect --format '{{.State.Health.Status}}' "openflower-test-$service-1")" == healthy ]] ||
    { echo "测试环境 $service 容器状态异常，取消发布" >&2; exit 1; }
done

check_api_ready() {
  # Recreating the container discards tmpfs. API startup also cleans active Bull jobs.
  "${compose[@]}" exec -T -w /work/apps/api api node -e '
    const fs = require("node:fs");
    const { isDeepStrictEqual } = require("node:util");
    require("./start-test.cjs").checkTarget(process.env);
    if (fs.realpathSync("public/service_file") !== "/data/service_file" || fs.readdirSync("private-media").length)
      throw Error("上传挂载异常或有临时私有媒体，取消重建 API");
    const next = JSON.parse(fs.readFileSync(0, "utf8"));
    if (!isDeepStrictEqual(next.dependencies, require("./package.json").dependencies))
      throw Error("API 运行依赖已变更，请单独更新 Linux 运行包");
    const Redis = require("ioredis");
    const redis = new Redis({ host: process.env.REDIS_HOST, port: +process.env.REDIS_PORT,
      password: process.env.REDIS_PASSWORD, maxRetriesPerRequest: 1 });
    (async () => {
      for (const name of ["MODELING", "MJDRAW", "SUNO", "LUMA", "RELICATE"]) {
        const key = "bull:" + name + ":";
        if (await redis.llen(key + "active") || await redis.llen(key + "wait") || await redis.zcard(key + "delayed"))
          throw Error(name + " 有未完成的任务，请稍后再发布");
      }
    })().finally(() => redis.disconnect());
  ' < "$r/apps/api/package.json"
}

switch_api() {
  install -m 0644 "$1" "$r/api.swap" &&
    mv -f "$r/api.swap" api.tgz &&
    "${compose[@]}" up -d --no-deps --force-recreate --no-build --pull never --wait --wait-timeout 450 api </dev/null
}

# Keep the bind-mounted directory and old hashed files. Publish entry pages last.
publish_site() {
  local source=$1 file dir tmp
  (
    cd "$source" || exit 1
    find . -type f ! -path ./index.html ! -path ./admin/index.html -print0 || exit 1
    printf '%s\0' ./index.html ./admin/index.html
  ) | while IFS= read -r -d '' file; do
    if cmp -s "$source/$file" "site/$file"; then continue; fi
    dir="site/${file%/*}"
    mkdir -p "$dir" || return 1
    tmp=$(mktemp "$dir/.publish.XXXXXXXX") || return 1
    if ! install -m 0644 "$source/$file" "$tmp" || ! mv -f "$tmp" "site/$file"; then
      rm -f "$tmp"
      return 1
    fi
  done
}

verify() {
  local url=http://127.0.0.1:18081
  local http=(curl --noproxy '*' -fsS --max-time 10)
  "${http[@]}" "$url/api/config/queryFronet" >/dev/null &&
    "${http[@]}" "$url/" | cmp - "$1/index.html" &&
    "${http[@]}" "$url/admin/" | cmp - "$1/admin/index.html"
}

# The current release is always retained. Only count previous backups with this
# publisher's directory layout, matching commit and UTC verification marker.
prune_backups() {
  local dir commit completed expired
  expired=$(
    for dir in release-*; do
      [[ "$dir" != "$release" && "$dir" =~ ^release-[0-9a-f]{8}\.[a-zA-Z0-9]{8}$ ]] || continue
      [[ -d "$dir" && ! -L "$dir" && -d "$dir/site.before" && ! -L "$dir/site.before" ]] || continue
      [[ -f "$dir/COMMIT" && ! -L "$dir/COMMIT" && -f "$dir/success" && ! -L "$dir/success" ]] || continue
      commit=$(<"$dir/COMMIT") || exit 1
      completed=$(<"$dir/success") || exit 1
      [[ "$commit" =~ ^[0-9a-f]{40}$ && "$dir" == "release-${commit:0:8}."* ]] || continue
      [[ "$completed" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]] || continue
      printf '%s %s\n' "$completed" "$dir"
    done | LC_ALL=C sort -r | tail -n +3
  ) || return 1
  [[ -n "$expired" ]] || return 0
  while read -r completed dir; do
    [[ "$dir" != "$release" && -d "$dir" && ! -L "$dir" ]] || return 1
    rm -rf -- "./$dir" || return 1
    echo "[test-162] 已清理旧备份 $dir"
  done <<< "$expired"
}

api_changed=false
site_changed=false
finish() {
  local status=$?
  trap - EXIT HUP INT TERM
  set +e
  if (( status != 0 )) && { "$api_changed" || "$site_changed"; }; then
    echo '[test-162] 发布失败，正在回滚' >&2
    local restored=true
    if "$site_changed"; then publish_site "$r/site.before" || restored=false; fi
    if "$api_changed"; then switch_api "$r/api.before.tgz" || restored=false; fi
    if "$restored" && verify "$r/site.before"; then
      echo '[test-162] 已恢复上一版' >&2
    else
      echo "[test-162] 回滚未通过验证，请检查 $r" >&2
    fi
  fi
  rm -rf "$r/runtime" "$r/previous-dist"
  rm -f "$r/api.next.tgz" "$r/api.swap"
  exit "$status"
}
trap finish EXIT
trap 'exit 1' HUP INT TERM

cp -a site "$r/site.before"
if [[ "$mode" == full ]]; then
  test -s "$r/apps/api/dist/main.js"
  mkdir "$r/runtime"
  tar -xzf api.tgz -C "$r/runtime"
  test -s "$r/runtime/apps/api/start-test.cjs"
  if diff -qr "$r/runtime/apps/api/dist" "$r/apps/api/dist" >/dev/null; then
    echo '[test-162] API 编译产物未变化，保留现有容器'
  else
    [[ $? == 1 ]] || exit 1
    mv "$r/runtime/apps/api/dist" "$r/previous-dist"
    cp -R "$r/apps/api/dist" "$r/runtime/apps/api/"
    tar -czf "$r/api.next.tgz" -C "$r/runtime" apps node_modules
    cp -p api.tgz "$r/api.before.tgz"
    check_api_ready
    api_changed=true
    switch_api "$r/api.next.tgz"
  fi
fi
site_changed=true
publish_site "$r/site"
verify "$r/site"
date -u '+%Y-%m-%dT%H:%M:%SZ' > "$r/success"
api_changed=false
site_changed=false
echo "[test-162] 前后台及 API 验证通过，备份目录 $r"
prune_backups || echo '[test-162] 旧备份清理未完成，请检查磁盘空间和目录权限。本次发布已成功。' >&2
