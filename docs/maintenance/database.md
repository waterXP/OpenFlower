# Database maintenance

## Current schema and initialization

The API uses MySQL through TypeORM, plus Redis for sessions, queues and collaboration. Updating Node.js or NestJS does not imply upgrading the database server. The development Compose template uses MySQL 8.4; existing MySQL 5.7.44 compatibility was checked in isolated tests during the runtime upgrade. Assess server upgrades independently against your own data and deployment.

The development setup uses `DB_SYNC=true`. Production disables schema synchronization. The API and TypeORM CLI both use `OpenFlowerDataSource` to select the migration history for the connected database.

- An empty database starts with `FreshInstall1795686400001`. This migration creates the reviewed MySQL schema and seeds canvas tags, image, video and audio catalogs, and disabled payment defaults. The migration does not create users. The API separately checks site settings and administrator bootstrap variables at startup.
- Databases with that migration recorded load the baseline and later migrations. Older installations continue on the historical chain. Preserve the `migrations` table and every recorded identity. Never fabricate records or import development data.
- Put new migrations in `apps/api/src/migrations` with timestamps greater than `1795686400001` so both paths receive them. Keep the baseline and the historical migrations it calls unchanged.

### First production installation

Use an empty, dedicated MySQL 8 database with `utf8mb4`. Confirm the target using `SELECT DATABASE(), CURRENT_USER()` and `SHOW TABLES` with the deployment credentials. Keep credentials outside the repository. Build the API for this release, then run the following commands from `apps/api` with the target database variables already set in the environment. Use one migration runner at a time.

1. Run `NODE_ENV=production pnpm migration:show`. On a fresh install, expect the baseline and any later migrations. Stop if retired features or unrelated tables appear. TypeORM may create its history table during this check.
2. Run `NODE_ENV=production pnpm migration:run` before switching application traffic. The production API also checks for pending migrations when it starts.
3. Repeat `migration:show` and confirm no pending entries. Check the catalog rows and retain a backup before future upgrades. Releases predating this baseline cannot safely manage a database initialized with it.

MySQL DDL can commit before a migration finishes. If initialization is interrupted, inspect the database and restore a verified backup or prepare a separate empty schema before retrying. The baseline refuses to overwrite existing tables and rejects automatic reversal. A nonempty schema with an empty migration history requires manual review.

## Inspecting retired tables

The maintained allowlist is in `scripts/lib/unused-database-tables.cjs`. It covers retired Agent, mission, writing, novel and presentation tables, plus unused fingerprint/model-type tables. A table is eligible only when it exists, is empty, and passes dependency checks; it is not eligible merely because the UI has no menu for it.

The CLI reads the explicitly selected API directory's `.env`, verifies the exact database name and defaults to read-only inspection:

```bash
node scripts/cleanup-unused-tables.cjs \
  --api-dir /path/to/openflower/apps/api \
  --database your_database
```

Inspection output is operational metadata. Keep it outside the public repository, for example in an ignored `.local/maintenance/` directory.

## Applying cleanup

Before applying cleanup, review the inspection, take a complete database backup, test restoration, and coordinate any other clients that access the schema. The cleanup tool's own backup contains only the empty table definitions; it does not replace a full backup.

```bash
node scripts/cleanup-unused-tables.cjs \
  --api-dir /path/to/openflower/apps/api \
  --database your_database \
  --apply \
  --backup-dir /absolute/path/to/new-private-backup-directory
```

The tool rejects nonempty tables, unexpected databases, dependent retained/cross-schema foreign keys, views, triggers, events or routines. It keeps foreign-key checks enabled, obtains write locks, rechecks row counts under those locks, and writes and verifies restoration SQL before dropping allowlisted tables. Lock waits are bounded; partial failures retain receipts and restore material. Restoring DDL must also be reviewed against the current schema.

This is an explicit manual operation. Application startup and normal migrations do not invoke the cleanup tool. Public documentation must not contain deployment addresses, backup contents, real row counts or operation receipts.

## Isolated verification

```bash
pnpm test:database
pnpm test:runtime
```

The cleanup suite creates its own loopback-only MySQL container and synthetic records. It checks inspection, target identity, nonempty-table rejection, retained foreign keys, backup failure, a concurrent insertion, repeat execution, and restored table/foreign-key metadata. The runtime suite creates its own MySQL and Redis and verifies startup, authentication, input validation, SSRF rejection, SQL null filters and queue processing.
