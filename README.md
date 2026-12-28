# OpenFlower

**简体中文** | [English](README.en.md)

OpenFlower 是基于 Vue 3、NestJS 和 pnpm workspace 的 AI 创作工作空间，包含对话、图像、视频、音乐、音频、3D 建模、项目管理与无限画布，以及用户、团队、额度、套餐、支付和后台管理。

可以先在本机启动工作台、登录管理端并浏览画布。实际生成内容需要配置模型供应商及凭证，调用可能产生费用。Modelsell / new-api SSO、邮件、支付和对象存储可按需启用。

**使用许可**　[OF-NC-SA-1.0](LICENSE) 允许个人和企业内部使用，禁止商业化。对外提供仅限非商业用途，须公开对应源码并沿用本许可。[使用说明](docs/licensing.md) · [开发文档](docs/README.md) · [贡献指南](CONTRIBUTING.md) · [安全报告](SECURITY.md)

## 项目结构

```text
apps/
  api/          NestJS API、业务模块、队列、协作与数据库迁移
  web/          Vue 用户端：创作工作室、项目、画布和账户
  admin/        Vue 管理端：模型、用户、任务、计费及平台配置
  landing/      静态产品介绍页，可独立构建
packages/
  ui/           Web / Admin 共用的 HTML 清理，以及 Web / Landing 共用的首页
scripts/
  lib/          仓库检查、数据库清理的公共实现
  *.mjs / *.cjs 开发初始化、检查、隔离集成测试及维护入口
  *.sh          构建、上传和 PM2 发布工具
deploy/        Dockerfile、Compose 和代理模板
docs/          架构、开发、集成、部署及数据库维护文档
tests/         仓库规则和跨应用回归测试
design/        品牌源文件和设计资料
```

`apps/web`、`apps/admin` 通过 HTTP / WebSocket 调用 `apps/api`。业务代码留在所属应用，只有确实被多个应用使用的逻辑才进入 `packages`。共享 UI 通过 `@openflower/ui/safe-html` 和 `@openflower/ui/home` 导入，不跨目录访问内部源码。完整职责见[架构说明](docs/architecture/repository-structure.md)。

## 快速开始：本地开发

**已配置本机 MySQL 和 Redis 的 Mac** 在项目根目录执行 `npm run dev` 即可。脚本优先使用项目自带的 Node 和 pnpm，读取 `.local/mysql.cnf` 和 `.local/redis.conf`，启动当前项目尚未运行的服务和应用。按 `Ctrl-C` 停止本次启动的应用，MySQL 和 Redis 继续运行。

如果已自行管理数据库，执行 `npm run dev:apps` 只启动 API、用户端和管理端。

**首次使用 Docker 配置开发环境** 需要 Node.js **24.20.0**、pnpm **12.3.4** 和支持 Compose v2 的 Docker。以下示例使用 nvm，请先启动 Docker。已有源码的用户可在项目根目录从第三条命令开始。

```bash
git clone https://github.com/modelsell/OpenFlower.git
cd OpenFlower
nvm install
nvm use
npm install --global pnpm@12.3.4
pnpm install --frozen-lockfile
pnpm dev:setup
pnpm dev:services
pnpm dev:apps
```

`pnpm dev:setup` 从三个应用的 `.env.example` 生成本地配置，随机生成数据库、Redis、JWT、管理员密码和凭证加密密钥，文件权限为 `600`。**它只创建缺失文件，不覆盖已有配置，也不打印密码。** 已有开发环境请按[环境说明](docs/development/environment.md)核对端口和配置。

新生成的配置将 API、Web、Admin、MySQL 和 Redis 绑定到 `127.0.0.1`，MySQL 默认端口为 `13306`，Redis 为 `16379`。它们使用独立的 `openflower-dev` Compose 项目和命名卷；如端口被占用，请修改 `apps/api/.env` 中对应端口。

| 服务 | 地址 | 单独启动 |
| --- | --- | --- |
| 用户端 | <http://localhost:12002/home> | `pnpm --filter @openflower/web dev` |
| 管理端 | <http://localhost:12003> | `pnpm --filter @openflower/admin dev` |
| API | <http://localhost:9522/api/config/queryFronet> | `pnpm --filter @openflower/api dev` |
| 静态介绍页 | <http://localhost:4173> | `pnpm dev:landing` |

初始管理员账号和随机密码在 `apps/api/.env` 的 `OPENFLOWER_ADMIN_EMAIL` / `OPENFLOWER_ADMIN_PASSWORD` 中。首次登录后修改并妥善保存密码，清空这两个变量并重启 API。进入管理端配置模型、计费和所需供应商。新安装默认不启用统计脚本。

本地初始化使用 `DB_SYNC=true` 自动生成开发表结构。**这套流程用于开发；生产必须使用 `DB_SYNC=false`，不能将开发配置直接复制上线。**

停止应用使用 `Ctrl-C`；停止 MySQL / Redis 使用 `pnpm dev:services:stop`，数据卷保留。环境文件、上传文件、构建产物和 `.local/` 运维资料均被 Git 忽略。

## 常用命令与检查

| 命令 | 用途 |
| --- | --- |
| `pnpm check` | Node 版本、仓库结构、凭证/运行产物及许可证一致性检查 |
| `pnpm security:check` | 单独运行仓库安全规则；与 `check` 共用规则实现 |
| `pnpm test` | 仓库与各应用测试 |
| `pnpm --filter @openflower/api typecheck` | API 全量类型检查 |
| `pnpm typecheck` | 检查 Web、Admin 和 API 的类型 |
| `pnpm build` | 构建 API、Web、Admin 和 Landing |
| `pnpm test:runtime` | 在自动创建的临时 MySQL / Redis 中验证完整 API、鉴权和队列 |
| `pnpm test:database` | 在临时 MySQL 中验证旧表清理、拒绝条件和恢复 |
| `pnpm audit --audit-level low` | 检查锁定依赖的已知安全公告 |
| `npm run deploy:tst` | 将本地最新提交发布至 [162 测试环境](docs/deployment/test-162.md)，加 `-- --web-only` 仅更新用户端和管理端 |
| `npm run deploy:pro` | 从当前工作区构建并发布到[正式环境](docs/deployment/pm2-upload.md)，包含未提交的代码改动，并更新运行配置 |
| `pnpm deploy:build` | 读取本地部署配置，生成发布包到 `build/openflower/` |

Docker 集成测试不读取应用 `.env`，也不连接现有业务数据库。CI 要求所有应用的类型检查、测试、构建和依赖审计通过。详见[贡献指南](CONTRIBUTING.md)。

## Seedream 5.5

图像工作室和画布通过 [ModelSell 图像生成 API](https://modelsell.cc/zh/docs/api-reference/image/seedream-5-5) 支持 `dola-seedream-5-5-261028`。模型支持文生图、最多 10 张参考图编辑、1K/1.5K/2K 分辨率，以及自动、透明或不透明背景。透明图像和画布输出使用 PNG。图像工作室也支持 JPEG。每次请求生成一张图像，画布批量生成时会分别提交任务。

部署时请同时更新 API 和 Web。迁移 `SeedSeedream55ModelDisplayConfig1794700800000` 添加模型和控件，并保留管理员已有配置。模型复用 `imgSeedreamUrl` 和 `imgSeedreamToken`，用户自有 ModelSell 凭证优先使用。后台通过 `imgSeedream55Price` 配置平台订阅价格，自有凭证由 ModelSell 计费。

## 部署与数据库

为避免误发，项目未定义 `npm run deploy`。完整发布时请明确选择测试环境 `deploy:tst` 或正式环境 `deploy:pro`。

- [162 内网测试环境](docs/deployment/test-162.md)提供访问地址、新设备 SSH 配置、Docker Compose 发版和回滚步骤。
- [PM2 部署](docs/deployment/pm2-upload.md)：适用于已初始化的服务器，包含版本检查、发布切换和回滚。
- [数据库维护](docs/maintenance/database.md)：开发建库、历史迁移约束和手动旧表清理。
- [Modelsell 集成](docs/integrations/modelsell.md)：可选的 SSO、站点授权与用户凭证。
- [品牌迁移](docs/migration/openflower-branding.md)：已有安装的目录、配置及外部接口兼容。

生产 API 启动时会执行 TypeORM 迁移。新建的 MySQL 空库会先执行 `FreshInstall1795686400001` 建表并写入预设数据，已有安装沿用原迁移记录。请保留 `migrations` 表，首次发布前按[数据库维护说明](docs/maintenance/database.md)核对目标库和迁移计划。升级 Node / NestJS 时可以单独评估 MySQL 版本。

## 贡献与安全

请先阅读[贡献指南](CONTRIBUTING.md)和[行为准则](CODE_OF_CONDUCT.md)。使用虚构数据复现问题，提交前移除账号、密钥、用户输入和签名链接。安全问题请按[安全策略](SECURITY.md)私下报告。

维护者发布前请执行[源码发布检查](docs/maintenance/source-release.md)，分别审查当前文件、Git 历史、协作记录与第三方素材。

## 许可证

项目自有且有权授权的内容使用 **OpenFlower 非商业用途与公开源码许可证 1.0（OF-NC-SA-1.0）**：[中文正文](LICENSE) | [English translation](LICENSE.en)。使用边界见[中文许可说明](docs/licensing.md)及 [English guide](docs/licensing.en.md)。中文正文具有约束力，英文译文供参考；如有不一致，以中文正文为准。

| 使用方式 | 本协议是否允许 | 源码要求 |
| --- | --- | --- |
| 个人自用、学习、研究和内部二次开发 | 允许 | 不必公开内部修改 |
| 企业内部研发、办公、自用 | 允许，包括营利性企业 | 不必公开内部修改 |
| 免费对外发布源码、安装包或镜像 | 允许非商业发布 | 公开完整对应源码，沿用本协议 |
| 免费公开提供网站、API 或托管服务 | 允许非商业服务 | 公开实际运行版本的完整对应源码，提供清晰入口 |
| 销售软件、收费 SaaS / API、贴牌、转售或广告变现 | 本协议不授权 | 公开源码也不自动获得商业许可 |

这是包含商业用途限制的 **source-available（源码可用）许可证**，不属于 OSI 定义的开源许可证。第三方内容继续遵守各自许可，原始声明完整保留在 [NOTICE](NOTICE) 及应用的 `THIRD-PARTY-LICENSE` 中；新条款不撤回此前已经授予的 MIT 等许可权利。

使用或再分发第三方代码、字体、图片等素材前，请核对各自的授权范围。项目许可证仅涵盖权利人有权授权的内容。
