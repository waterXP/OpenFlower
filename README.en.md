# OpenFlower

[简体中文](README.md) | **English**

OpenFlower is an AI creation workspace built with Vue 3, NestJS, and pnpm workspaces. It includes chat, image, video, music, audio, and 3D creation, project management, an infinite canvas, and administration for users, teams, quotas, plans, and payments.

You can start the local workspace, sign in to Admin and explore the canvas before connecting a model provider. Generation requires provider credentials and may incur charges. Modelsell / new-api SSO, email, payments and object storage are optional.

**License**　[OF-NC-SA-1.0](LICENSE.en) permits personal and internal business use and prohibits commercialization. External use must be non-commercial and include corresponding source under the same terms. [Usage guide](docs/licensing.en.md) · [Documentation](docs/README.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## Repository structure

```text
apps/
  api/          NestJS API, business modules, queues, collaboration, and migrations
  web/          Vue user app: creation studio, projects, canvas, and accounts
  admin/        Vue admin app: models, users, tasks, billing, and platform settings
  landing/      Static product website with an independent build
packages/
  ui/           HTML sanitization for Web / Admin; shared homepage for Web / Landing
scripts/
  lib/          Shared repository checks and database cleanup implementation
  *.mjs / *.cjs Development setup, checks, isolated integration tests, and maintenance
  *.sh          Build, upload, and PM2 release tools
deploy/         Dockerfiles, Compose files, and proxy templates
docs/           Architecture, development, integrations, deployment, and database guides
tests/          Repository policies and cross-application regression tests
design/         Brand source files and design materials
```

`apps/web` and `apps/admin` call `apps/api` over HTTP / WebSocket. Business logic stays in its application; only code used by multiple applications belongs in `packages`. Import shared UI through `@openflower/ui/safe-html` and `@openflower/ui/home` rather than reaching into another package's source directories. See the [architecture guide](docs/architecture/repository-structure.md) for responsibilities.

## Quick start: local development

**On a Mac already configured for native MySQL and Redis**, run `npm run dev` from the repository root. The script prefers the local Node and pnpm tools, reads `.local/mysql.cnf` and `.local/redis.conf`, and starts any services and apps missing from this checkout. `Ctrl-C` stops the apps started in this terminal and leaves MySQL and Redis running.

If you manage the data services separately, run `npm run dev:apps` to start only API, Web and Admin.

**For a new Docker setup**, use Node.js **24.20.0**, pnpm **12.3.4** and Docker with Compose v2. These examples use nvm. Start Docker first. If you already have a checkout, start from the third command in the repository root.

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

`pnpm dev:setup` creates local configuration from the three applications' `.env.example` files. It generates random database, Redis, JWT, and administrator secrets, plus a credential encryption key, and writes files with mode `600`. **It only creates missing files, never overwrites existing configuration, and never prints passwords.** For an existing environment, review ports and settings in the [environment guide](docs/development/environment.md).

With newly generated configuration the API, Web, Admin, MySQL and Redis bind only to `127.0.0.1`. MySQL uses port `13306` and Redis uses `16379` by default. They use a separate `openflower-dev` Compose project and named volumes. If a port is occupied, change the corresponding port in `apps/api/.env`.

| Service | Address | Run separately |
| --- | --- | --- |
| User app | <http://localhost:12002/home> | `pnpm --filter @openflower/web dev` |
| Admin app | <http://localhost:12003> | `pnpm --filter @openflower/admin dev` |
| API | <http://localhost:9522/api/config/queryFronet> | `pnpm --filter @openflower/api dev` |
| Static product website | <http://localhost:4173> | `pnpm dev:landing` |

The initial administrator email and random password are in `OPENFLOWER_ADMIN_EMAIL` / `OPENFLOWER_ADMIN_PASSWORD` in `apps/api/.env`. After the first sign-in, change the password and store it securely. Clear both variables and restart the API. Use the admin app to configure models, billing, and the providers you need. New installations do not enable analytics scripts by default.

Local setup uses `DB_SYNC=true` to create development tables automatically. **This workflow is for development. Production must use `DB_SYNC=false`; do not copy the development configuration directly into production.**

Stop the applications with `Ctrl-C`. Run `pnpm dev:services:stop` to stop MySQL / Redis while retaining their data volumes. Git ignores environment files, uploads, build output, and local operational records under `.local/`.

## Commands and checks

| Command | Purpose |
| --- | --- |
| `pnpm check` | Check the Node version, repository structure, credentials / runtime artifacts, and license consistency |
| `pnpm security:check` | Run the repository security rules separately; shares the implementation used by `check` |
| `pnpm test` | Run repository and application tests |
| `pnpm --filter @openflower/api typecheck` | Run the full API type check |
| `pnpm typecheck` | Type-check Web, Admin and API |
| `pnpm build` | Build API, Web, Admin, and Landing |
| `pnpm test:runtime` | Verify the full API, authentication, and queues using temporary MySQL / Redis services |
| `pnpm test:database` | Verify legacy table cleanup, refusal conditions, and restoration using temporary MySQL |
| `pnpm audit --audit-level low` | Check known security advisories for locked dependencies |
| `npm run deploy:tst` | Publish the local HEAD to the [162 test environment](docs/deployment/test-162.md). Add `-- --web-only` to update only Web and Admin. |
| `npm run deploy:pro` | Build from the working tree, including uncommitted code changes, and deploy the release and runtime configuration to [production](docs/deployment/pm2-upload.md). |
| `pnpm deploy:build` | Load the local deployment configuration and build the release package in `build/openflower/` |

Docker integration tests do not read application `.env` files or connect to existing business databases. CI requires type checks for all applications, tests, builds and the dependency audit to pass. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Seedream 5.5

The image workspace and canvas use the [ModelSell image API](https://modelsell.cc/zh/docs/api-reference/image/seedream-5-5) for `dola-seedream-5-5-261028`. Generate from text or edit with up to ten references at 1K, 1.5K or 2K. Outputs support automatic, transparent or opaque backgrounds. Transparent images and canvas results use PNG. The image workspace also offers JPEG. Each image in a canvas batch runs as a separate task.

Deploy the API and Web together. The `SeedSeedream55ModelDisplayConfig1794700800000` migration adds controls while preserving existing administrator settings. The model uses `imgSeedreamUrl` and `imgSeedreamToken`. Set `imgSeedream55Price` for platform pricing. Users' own ModelSell credentials take precedence and ModelSell bills those requests.

## Deployment and databases

The project leaves `npm run deploy` undefined to prevent accidental releases. Choose `deploy:tst` for testing or `deploy:pro` for production.

- [PM2 deployment](docs/deployment/pm2-upload.md): for initialized servers, including version checks, release switching, and rollback.
- [Database maintenance](docs/maintenance/database.md): development initialization, historical migration constraints, and manual legacy table cleanup.
- [Modelsell integration](docs/integrations/modelsell.md): optional SSO, site authorization, and user credentials.
- [Brand migration](docs/migration/openflower-branding.md): compatibility of directories, configuration, and external interfaces for existing installations.

The production API runs TypeORM migrations at startup. Empty MySQL databases start with `FreshInstall1795686400001` to create the schema and seed defaults. Existing installations continue from their recorded migration history. Preserve the `migrations` table and [check the target and migration plan](docs/maintenance/database.md) before the first deployment. Evaluate MySQL upgrades separately from Node and NestJS upgrades.

## Contributing and security

Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md). Use synthetic data in examples. Remove account details, secrets, user input and signed URLs from reports. Follow [SECURITY.md](SECURITY.md) to report vulnerabilities privately.

Maintainers should review the [source release checklist](docs/maintenance/source-release.md) before publication, including Git history, collaboration records and media rights.

## License

OpenFlower material that its rightsholders are authorized to license uses the **OpenFlower Non-Commercial Share-Alike License 1.0 (OF-NC-SA-1.0)**: [binding Chinese text](LICENSE) | [English translation](LICENSE.en). See the [English usage guide](docs/licensing.en.md) or [中文许可说明](docs/licensing.md). The English translation is provided for reference; the Chinese text is binding and prevails if they differ.

| Use | Permitted under this license? | Source requirements |
| --- | --- | --- |
| Personal use, learning, research, and internal modifications | Yes | Internal changes need not be published |
| Internal development, office work, and use by an organization | Yes, including for-profit organizations | Internal changes need not be published |
| Free external distribution of source, packages, or images | Yes, for non-commercial distribution | Publish complete corresponding source under the same license |
| Free websites, APIs, or hosted services for external users | Yes, for non-commercial services | Publish complete corresponding source for the running version and provide a clear source link |
| Software sales, paid SaaS / APIs, white-label services, resale, or advertising monetization | Not authorized | Publishing source does not itself grant commercial rights |

This is a **source-available license with commercial-use restrictions**, not an open-source license under the OSI definition. Third-party material retains its own license. Original notices are preserved in [NOTICE](NOTICE) and the applications' `THIRD-PARTY-LICENSE` files. These terms do not revoke rights already granted under MIT or other licenses.

Check the terms of third-party code, fonts and images before using or redistributing them. The project license only covers rights the licensors can grant.
