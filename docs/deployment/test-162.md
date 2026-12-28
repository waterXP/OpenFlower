# 162 内网测试环境

连上能访问 `172.16.9.162` 的内网后，可直接打开[用户端](http://172.16.9.162:18081/)、[管理后台](http://172.16.9.162:18081/admin/)和[配置接口](http://172.16.9.162:18081/api/config/queryFronet)。浏览页面无需 SSH。上传和发布需要单独授权的 SSH 公钥。

**这台机器使用已初始化的 Docker Compose 项目 `openflower-test`。** `npm run deploy:pro` 和 `deploy/.env.deploy.local` 用于正式环境的 PM2 发布。不要在 162 上重复建库、执行 `test.sh prepare`，或用仓库的通用 Compose 模板覆盖现有配置。

## 日常发版

新设备先完成下方 SSH 授权。使用 Bash、Git、Node.js 24.20+（24.x）和随附的 npm，在仓库根目录选择一条命令。无需在仓库根目录手动安装依赖。发布版本为**本地当前分支最新提交**，不会自动拉取、提交或推送代码。换设备时先同步目标提交。

| 命令 | 行为 |
| --- | --- |
| `npm run deploy:tst` | 构建并更新 Web、Admin、API。API 编译产物与服务器一致时跳过重建 |
| `npm run deploy:tst -- --web-only` | 只更新 Web 和 Admin，所有容器保持运行 |
| `npm run deploy:tst -- --build-only` | 只生成本地发布包和 SHA-256 校验文件，不连接服务器。可与 `--web-only` 合用 |

SSH 和 SCP 只使用本机的 `~/.ssh/id_rsa`。发版前确认对应公钥已在测试机上获准。

脚本从 Git 导出源码，在 `build/test-162.*` 创建临时 npm 工作区，将两个前端的 `@openflower/ui` 指向同一提交中的共享包。打包时优先复用本机项目中版本匹配的依赖，其次查找 `build/test-162-deps/` 下的 npm 缓存。都不满足构建要求时才自动安装，后续只改业务代码可以跳过安装。完整构建的缓存也可用于 `--web-only`。

脚本不会修改日常开发目录的依赖或配置，结束后保留 `update.tgz` 和校验文件。需要释放磁盘空间时，可在没有发布任务运行时清理 `build/test-162-deps/`。重新安装时 npm 依据各应用的 `package.json` 解析依赖，间接依赖的版本可能随时间变化。

[本地脚本](../../scripts/deploy-test.sh)上传后，[服务端脚本](../../deploy/test-162/publish.sh)获取发布锁、校验包和容器状态，并备份前后台。需要重建 API 时会先检查测试库配置、上传目录挂载、临时私有媒体、运行依赖和生成队列。请在空闲时发版，检查后仍可能有新任务进入。只重建 `api`，现有 `web` 和 `cache` 继续运行。

发布完成后校验配置接口和两个入口页的内容。切换失败时脚本尝试恢复旧文件和 API，输出回滚结果。保留终端打印的 `release-*` 目录路径，供人工排障和回滚。运行依赖、模板、启动器和数据库迁移需单独处理。

### 测试机备份保留规则

每次验证成功后，在发布锁内保留**本次及之前最近两次成功发布**的目录，按 `success` 中的 UTC 完成时间排序。全量和 `--web-only` 共用这 3 个名额。只有切换过 API 的那次备份才包含 `api.before.tgz`。

自动清理仅处理符合脚本命名规则、提交号匹配、带有 `site.before` 和标准 `success` 标记的真实目录。失败或未完成的发布、手工备份和旧格式目录单独保留。发布失败不会清理旧备份，清理异常会打印警告，已验证的版本继续运行。

在测试机工作目录执行 `du -sh release-* site` 和 `df -h .` 可核对目录占用和剩余空间。线上 `site/` 中为旧页面保留的静态资源和本机的 `build/` 产物不在此清理范围内。

## 环境信息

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

1. 已有获准的 `~/.ssh/id_rsa` 时直接到第 4 步。已有密钥但尚未授权时，使用现有公钥完成第 3 步。
2. 仅在新设备没有 `id_rsa` 密钥对时生成，并设置口令。遇到同名文件不要覆盖。

   ```bash
   mkdir -p "$HOME/.ssh"
   ssh-keygen -t rsa -b 4096 -f "$HOME/.ssh/id_rsa" -C "openflower-test-$(hostname)"
   cat "$HOME/.ssh/id_rsa.pub"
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

## 手动发版备用流程

以下步骤供人工排障或分步操作使用。日常运行上面的 npm 命令即可。

### 从已提交版本打包

先确认要发布的提交，再执行本地打包。将下方 `work` 改为命令打印的发布包所在目录。只更新前后台时可在命令末尾加 `--web-only`。

```bash
set -euo pipefail
npm run deploy:tst -- --build-only
work="$PWD/build/test-162.提交号.随机后缀"
rev=$(tar -xOzf "$work/update.tgz" COMMIT)
```

这个增量包只更新前端和 API 编译产物。若 API 运行依赖、模板或启动方式有变化，需单独准备兼容 Linux x86_64 的运行包，保留测试启动器和依赖。不要上传开发机的 `node_modules`。测试机使用 `NODE_ENV=test`、`DB_SYNC=false`，不会自动执行生产迁移。涉及表结构或数据时，先为独立测试库准备备份、迁移和回退步骤。

### 上传与切换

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
