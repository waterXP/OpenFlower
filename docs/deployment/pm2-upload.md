# PM2 自动打包上传

脚本负责本地构建、上传代码与配置、版本切换、PM2 重载、健康检查和异常回滚。服务器运行环境、站点、证书和云资源需提前准备。

## 服务器前提

服务器需提前具备：

- 支持项目运行时的 Linux 环境，例如 Ubuntu 22.04
- Node.js >=24.20.0 且 <25、pnpm 12.3.4
- PM2，并已配置随系统启动
- Nginx 或 Caddy 已配置 Web/Admin 静态目录和 `/api/` 反向代理
- MySQL、Redis 已创建好数据库、账号和密码

共享机器可以在本地发版配置中单独指定工具目录。`DEPLOY_LOCAL_BIN` 填本地含 `node` 和 `pnpm` 的绝对路径，`DEPLOY_REMOTE_BIN` 填服务器上含 `node`、`pnpm` 和 `pm2` 的绝对路径。留空时使用已有的 PATH。指定后只影响发布命令及其子进程，工具缺失时会中止发布。配置 PM2 开机启动时也应使用同一套服务端工具。

以默认发布目录为例，部署账号需要目录写权限，Web 服务器需要静态文件的读取权限。

- Web：`/www/wwwroot/openflower/current/apps/web/chat-dist`
- Admin：`/www/wwwroot/openflower/current/apps/admin/admin-dist`
- API：反向代理到 `127.0.0.1:9522`

首次发布前按照[数据库维护说明](../maintenance/database.md)核对目标库并执行迁移。MySQL 空库从 `FreshInstall1795686400001` 开始，已有安装保留原迁移记录。先完成迁移检查，再切换 PM2 版本。

## 本地配置

在项目根目录创建 Git 已忽略的私有配置。已有文件时直接编辑，保留原有密钥。

```bash
cp -n deploy/.env.deploy.example deploy/.env.deploy.local
chmod 600 deploy/.env.deploy.local
```

正式发布默认读取 `deploy/.env.deploy.local`。Bash 会执行文件中的 Shell 表达式，只使用自己维护的配置，密码用英文单引号包裹。单独验证源码构建可运行 `pnpm build`。

### 主站域名

1. 直连 ECS 时，在 DNS 将主站 A 记录指向 ECS 公网 IP。在 Nginx 为该域名单独配置 `server_name` 和 HTTPS 证书，保留同机其他站点的配置。
2. 将 `/` 和 `/admin/` 分别指向上面的 Web 和 Admin 目录，SPA 路由分别回退到 `/index.html` 和 `/admin/index.html`。只对外提供静态构建目录，避免暴露发布根目录和 `.env`。
3. `/api/` 保留原始路径反代到 API，支持 WebSocket 和流式输出。Nginx 直连用户且 API 仅监听本机时，使用以下配置覆盖用户传入的客户端 IP 头，供登录限流使用。

```nginx
# 放到现有 http 块内，站点 server 块外
map $http_upgrade $openflower_connection {
    default upgrade;
    ''      close;
}

# 以下 location 放入 OpenFlower 的 HTTPS server 块内
location /api/ {
    proxy_pass http://127.0.0.1:9522;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-OpenFlower-Client-IP $remote_addr;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $openflower_connection;
    proxy_buffering off;
    proxy_read_timeout 300s;
    client_max_body_size 65m;
}
```

填写 `CLIENT_HOME_PATH=https://studio.example.com`，只写协议和主机名。未单独设置时，CORS 允许来源和私有音频服务地址沿用该值。钉钉应用需登记对应的 `https://studio.example.com/auth/dingtalk/callback` 回调地址。

### OSS 和 CDN

- ECS 与 OSS 同地域且可访问 OSS 内网时，设置 `OPENFLOWER_OSS_INTERNAL=true`。普通素材的服务端上传通过内网 HTTPS 写入，浏览器签名直传仍使用公网 HTTPS 地址。保留原地域代码，勿在地域或浏览器上传域名中添加 `-internal`。此开关默认关闭。
- `OPENFLOWER_OSS_ENABLED=true` 时，普通素材上传优先使用文件配置，无需再填管理后台。关闭后恢复数据库配置。私有音频继续使用独立的持久化目录。
- 填写 `OPENFLOWER_OSS_REGION`（如 `oss-cn-hangzhou`）、`OPENFLOWER_OSS_BUCKET`、`OPENFLOWER_OSS_ACCESS_KEY_ID` 和 `OPENFLOWER_OSS_ACCESS_KEY_SECRET`。使用限定到素材桶的 RAM 凭据。上传沿用桶权限，直传使用 [OSS V4 签名](https://help.aliyun.com/zh/oss/developer-reference/signature-version-4-recommend)。
- 浏览器直传需在 OSS CORS 放行主站来源的 POST 请求。若[默认公网域名受限](https://help.aliyun.com/zh/oss/publicendpointforbidden-error-when-upload-object)，绑定 OSS 自定义域名和证书，填写 `OPENFLOWER_OSS_ORIGIN=https://upload.example.com`。
- 素材下载域名填 `OPENFLOWER_CDN_ORIGIN=https://media.example.com`。在 CDN 配置 OSS 源站、HTTPS 和 DNS CNAME。留空会返回 OSS 上传域名下的链接。请验证浏览器和模型服务能读取该地址。
- 私有桶可配置 [CDN 授权回源](https://help.aliyun.com/zh/cdn/user-guide/grant-alibaba-cloud-cdn-access-permissions-on-private-oss-buckets)。当前应用返回普通素材链接，未签发 CDN 访问令牌。未启用访问鉴权时，拿到链接的人都能访问。请独立存放私密文件。

新建环境时，可分别执行 `openssl rand -hex 32` 和 `openssl rand -base64 32` 生成独立的 `JWT_SECRET` 和 `MODELSELL_CREDENTIAL_ENCRYPTION_KEY`，通过受保护的渠道保存。升级已有环境时须保留原加密密钥。替换它之前要完成已有凭证的数据迁移和恢复验证。

启用私有音频时，设置 `OPENFLOWER_PRIVATE_MEDIA_DIR` 指向发布目录和 Web 根目录以外的持久化目录，按需设置 `OPENFLOWER_MEDIA_ORIGIN`。切换已有环境前，先按[私有音频迁移说明](../../apps/api/scripts/private-media-migration.md)备份、迁移并验证。启用阿里云滑块时，按[开发环境说明](../development/environment.md)同时配置 Web 构建变量和 API 变量。

必须配置 SSH、服务器目录、MySQL、Redis、JWT 和凭证加密密钥。仅启用 Modelsell SSO 时才需要 SSO 信息。推荐使用 `DEPLOY_SSH_KEY`；如果使用密码，填写 `DEPLOY_PASSWORD` 并在本机安装 `sshpass`。

`MODELSELL_SSO_CLIENT_SECRET` 必须与 Modelsell/new-api 的 `OPENMOSAIC_SSO_CLIENT_SECRET` 完全一致。

## 使用方法

正式环境全量发布使用 `npm run deploy:pro`，会从当前工作区构建，包括未提交的代码改动。发布前请核对工作区和部署目标。项目未定义 `npm run deploy`。发布到 [162 测试环境](test-162.md) 请用 `npm run deploy:tst`。

```bash
# 仅检查本机配置项和格式，不验证网络、账号权限或数据库结构
bash scripts/deploy-openflower.sh --check

# 正式环境全量发布，包含代码和运行配置
npm run deploy:pro

# 只在本地构建发布包
pnpm deploy:build

# 上传已有发布包，不更新服务器 .env
pnpm deploy:upload

# 只更新服务器 .env 并重载 PM2
pnpm deploy:config
```

发布包固定生成到 `build/openflower/openflower-release.tar.gz`。

## 发布与回滚

服务器结构：

```text
/www/wwwroot/openflower/
├── .env
├── current -> releases/<release-id>
├── releases/
└── shared/public/service_file/
```

每次发布会：

1. 本地构建 API、Web、Admin。
2. 上传发布包和运行配置。
3. 在新 release 目录安装 API 生产依赖。
4. 原子切换 `current` 并执行 `pm2 startOrReload`。
5. 检查 `http://127.0.0.1:9522/api/config/queryFronet`。
6. 健康检查失败时自动恢复上一 release 和上一份 `.env`。
7. 成功后仅保留 `DEPLOY_KEEP_RELEASES` 个版本。

脚本不备份或恢复数据库。生产环境固定 `DB_SYNC=false`，但 API 会运行仓库内已有的 TypeORM migrations，因此数据库迁移应保持向后兼容。

PM2 日志：

```bash
pm2 status
pm2 logs openflower-api
```
