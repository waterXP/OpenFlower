# 162 内网测试环境

连上能访问 `172.16.9.162` 的内网后，可直接打开[用户端](http://172.16.9.162:18081/)、[管理后台](http://172.16.9.162:18081/admin/)和[配置接口](http://172.16.9.162:18081/api/config/queryFronet)。浏览页面无需 SSH。上传和发布需要单独授权的 SSH 公钥。

**这台机器使用已初始化的 Docker Compose 项目 `openflower-test`。** `pnpm deploy` 和 `deploy/.env.deploy.local` 属于另一套 PM2 流程。不要在 162 上重复建库、执行 `test.sh prepare`，或用仓库的通用 Compose 模板覆盖现有配置。

| 项目 | 当前配置 |
| --- | --- |
| SSH | `root@172.16.9.162`，端口 `22`，仓库别名 `openflower-test` |
| 工作目录 | `/opt/openflower-trial/openflower-test`，下文服务端命令均在此目录执行 |
| Web / Admin | `web` 容器将 `site/` 挂载到 `/srv/site`，后台在 `site/admin/`。Nginx 监听内网和回环地址的 `18081` 端口 |
| API | `api` 容器启动时将 `api.tgz` 解压到 `/work`，运行 `apps/api/start-test.cjs`，监听 `127.0.0.1:19522` |
| 数据 | 本机 MySQL `3306` 的独立测试库，`cache` 容器提供专用 Redis `127.0.0.1:16379` |
| 上传 | 宿主机 `/opt/openflower-trial/data/service_file` 挂载到 API 的 `/data/service_file`。保留挂载和 `public/service_file` 链接 |
| 留在服务器 | `api.env`、`redis.env`、`compose.yaml`、`nginx.conf`、`test.sh`。保留已有的登录、模型和存储配置 |

## 新设备首次接入

从仓库根目录使用 OpenSSH 的 `-F` 选项读取[项目配置](../../deploy/test-162/ssh_config)。无需修改 `~/.ssh/config`。[known_hosts](../../deploy/test-162/known_hosts) 只保存服务器的 ED25519 **公钥**，不授予登录权限。Git 仓库的访问权限与测试机权限相互独立。

1. 配置依次尝试 `~/.ssh/openflower-test-162` 和原有的 `~/.ssh/id_rsa`。已有获准密钥的设备直接到第 4 步。路径不同时，在 `ssh` 和 `scp` 命令中加 `-i` 指定实际路径。
2. 新设备没有获准的密钥时，使用以下命令生成设备专用密钥并设置口令。遇到同名文件不要覆盖。

   ```bash
   mkdir -p "$HOME/.ssh"
   ssh-keygen -t ed25519 -f "$HOME/.ssh/openflower-test-162" -C "openflower-test-$(hostname)"
   cat "$HOME/.ssh/openflower-test-162.pub"
   ```

3. 仅将 `.pub` 公钥交给已有权限的管理员，核对设备后追加到测试机的 `/root/.ssh/authorized_keys`，保留原有条目。每台设备单独授权，停用时移除对应公钥。私钥始终留在生成它的设备上。
4. 验证连接和容器状态。预期 `web`、`api`、`cache` 均为 `healthy`。

   ```bash
   ssh -F deploy/test-162/ssh_config openflower-test \
     'cd /opt/openflower-trial/openflower-test && bash test.sh ps'
   ```

连接超时先检查内网路由和端口 22。`Permission denied (publickey)` 时核对私钥路径和公钥授权。主机密钥不匹配时暂停连接，通过管理员独立核对后再更新仓库里的主机公钥。不要关闭主机验证。

如果需要通过隧道访问，保持以下终端打开，再访问 [本机转发入口](http://127.0.0.1:18081/)。

```bash
ssh -F deploy/test-162/ssh_config -N -o ExitOnForwardFailure=yes \
  -L 127.0.0.1:18081:127.0.0.1:18081 openflower-test
```

## 从已提交版本打包

先确认要发布的提交。以下 Bash 示例从 `HEAD` 导出干净源码，未提交的改动和本机 `.env` 不会进入包。使用仓库指定的 Node.js 24.20+（24.x）和 pnpm 12.3.4。只发布前端时可以省略 API 的构建和复制。

```bash
set -euo pipefail
rev=$(git rev-parse HEAD)
mkdir -p build
work=$(mktemp -d "$PWD/build/test-162.XXXXXXXX")
mkdir -p "$work/src" "$work/update/apps/api"
git archive "$rev" | tar -xf - -C "$work/src"
printf '%s\n' "$rev" > "$work/update/COMMIT"
(
  cd "$work/src"
  pnpm install --frozen-lockfile
  pnpm --filter @openflower/api build:test
  VITE_GLOB_API_URL=/api VITE_APP_API_BASEURL=/api pnpm --filter @openflower/web build
  VITE_APP_API_BASEURL=/api VITE_BASE_PATH=/admin/ VITE_OPEN_PROXY=false pnpm --filter @openflower/admin build
  cp -R apps/api/dist "$work/update/apps/api/"
  cp -R apps/web/chat-dist "$work/update/site"
  cp -R apps/admin/admin-dist "$work/update/site/admin"
)
(
  cd "$work"
  COPYFILE_DISABLE=1 tar -czf update.tgz -C update COMMIT apps site
  shasum -a 256 update.tgz > update.tgz.sha256
)
```

这个增量包只更新前端和 API 编译产物。若 API 运行依赖、模板或启动方式有变化，需单独准备兼容 Linux x86_64 的运行包，保留测试启动器和依赖。不要上传开发机的 `node_modules`。测试机使用 `NODE_ENV=test`、`DB_SYNC=false`，不会自动执行生产迁移。涉及表结构或数据时，先为独立测试库准备备份、迁移和回退步骤。

## 上传与切换

在上面的本地 Bash 会话中，为本次发布创建独立目录。记录输出的路径，便于交接和回滚。只上传文件不会改变运行版本。

```bash
cfg=deploy/test-162/ssh_config
remote=$(ssh -F "$cfg" openflower-test \
  "cd /opt/openflower-trial/openflower-test && mktemp -d /opt/openflower-trial/openflower-test/release-${rev:0:8}.XXXXXXXX")
printf '%s\n' "$remote"
scp -F "$cfg" "$work/update.tgz" "$work/update.tgz.sha256" "openflower-test:$remote/"
```

通过 `ssh -F deploy/test-162/ssh_config openflower-test` 登录后，将下方的 `release-…` 替换为刚创建的目录名。在同一个 Bash 会话中操作，任一步失败就停止切换。

```bash
cd /opt/openflower-trial/openflower-test || exit 1
r="$PWD/release-…"
exec 9>.web-release.lock
flock -n 9 || exit 1
bash test.sh ps
df -h .
(cd "$r" && sha256sum -c update.tgz.sha256 && tar -xzf update.tgz && cat COMMIT)
```

1. 核对提交号、磁盘空间和当前容器状态。执行 `cp -a site "$r/site.before"` 备份前后台。多人发版要持有同一把锁直到验证或回滚结束。每次使用新的发布目录，避免覆盖已有备份。
2. **仅更新前端时跳到第 4 步。** 更新 API 前确认没有运行中的生成任务，检查并保护容器临时目录里的私有媒体。以下命令保留服务器的 Linux 依赖和启动器，仅替换编译产物。

   ```bash
   (
     set -eu
     test -s "$r/apps/api/dist/main.js"
     cp -p api.tgz "$r/api.before.tgz"
     mkdir "$r/runtime"
     tar --exclude='apps/api/dist' -xzf "$r/api.before.tgz" -C "$r/runtime"
     test -s "$r/runtime/apps/api/start-test.cjs"
     test ! -e "$r/runtime/apps/api/dist"
     cp -R "$r/apps/api/dist" "$r/runtime/apps/api/"
     tar -czf "$r/api.next.tgz" -C "$r/runtime" apps node_modules
   )
   ```

3. 切换 `api.tgz` 时保留容器用户的读取权限。经授权重建 API 后等待健康检查通过，再更新页面。仅替换压缩包不会更新容器中的运行代码。

   ```bash
   install -m 0644 "$r/api.next.tgz" "$r/api.swap" && mv -fT "$r/api.swap" api.tgz &&
   docker compose -p openflower-test -f compose.yaml up -d --no-deps \
     --force-recreate --no-build --pull never --wait --wait-timeout 450 api
   ```

4. Nginx 挂载了原 `site/` 目录。先复制资源，再原子替换两个入口页，保留旧哈希资源供已打开的页面使用。静态更新无需重启容器。

   ```bash
   publish_test_site() (
     set -euo pipefail
     target="$PWD/site"
     cd "$1"
     test -s index.html && test -s admin/index.html || exit 1
     find . -type f ! -path ./index.html ! -path ./admin/index.html \
       -exec cp --parents -t "$target" -- {} +
     for entry in index.html admin/index.html; do
       install -m 0644 "$entry" "$target/$entry.next"
       mv -fT "$target/$entry.next" "$target/$entry"
     done
   )
   publish_test_site "$r/site"
   ```

5. 在服务器执行以下检查。三个入口都应返回 200。再核对两个页面引用的新资源，抽查一张已有上传图片，确认登录和画布可用。

   ```bash
   bash test.sh ps
   for endpoint in / /admin/ /api/config/queryFronet; do
     curl --noproxy '*' -fsS --max-time 10 -o /dev/null -w "$endpoint %{http_code}\n" \
       "http://127.0.0.1:18081$endpoint"
   done
   ```

**回滚**时在持锁会话中执行 `publish_test_site "$r/site.before"` 恢复旧页面。如果已切换 API，用 `api.before.tgz` 替代第 3 步的 `api.next.tgz` 再重建 API。代码回滚不会撤销数据变更。复查健康状态后退出发版会话释放锁。排障可用 `bash test.sh logs`，分享前脱敏。不要用整栈 `down` 做日常发版，重建 Redis 会丢失会话和队列。
