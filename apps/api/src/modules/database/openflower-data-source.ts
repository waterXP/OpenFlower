import { DataSource, MigrationInterface } from 'typeorm';
import { FreshInstall1795686400001 } from './initial-schema';

const baseline = new FreshInstall1795686400001();
const cutoff = Number(baseline.name.slice(-13));

// A missing migrations table (null) is distinct from an interrupted first run ([]).
export function selectMigrations(migrations: MigrationInterface[], tableCount: number, recorded: string[] | null) {
  const installed = recorded?.includes(baseline.name);
  if (tableCount === 0 && recorded?.length) throw new Error('Migration history references missing tables');
  if (tableCount > 0 && !installed) {
    if (recorded?.length === 0) throw new Error('Existing tables with empty migration history. Inspect before retrying.');
    return migrations;
  }

  const pending = migrations.filter((migration) => {
    const name = migration.name || migration.constructor.name;
    const timestamp = Number(name.slice(-13));
    if (!Number.isSafeInteger(timestamp)) throw new Error(`Invalid migration name: ${name}`);
    if (timestamp > cutoff) return true;
    if (recorded?.includes(name)) throw new Error('Mixed first-install and legacy migration history');
    return false;
  });
  return [baseline, ...pending];
}

// TypeORM connects before building metadata, and runs migrations immediately afterwards.
// Choose the same history for Nest and the CLI, including migration:show and migration:revert.
export class OpenFlowerDataSource extends DataSource {
  protected override async buildMetadatas(): Promise<void> {
    await super.buildMetadatas();
    if (this.options.synchronize && !this.options.migrationsRun) return;
    const [counts] = await this.query(
      `SELECT COUNT(*) AS total, COUNT(CASE WHEN TABLE_NAME = 'migrations' THEN 1 END) AS hasHistory
       FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()`,
    );
    const hasHistory = Number(counts.hasHistory);
    const recorded = hasHistory ? (await this.query('SELECT name FROM migrations')).map(row => row.name) : null;
    const selected = selectMigrations(this.migrations, Number(counts.total) - hasHistory, recorded);
    if (selected !== this.migrations) this.migrations.splice(0, this.migrations.length, ...selected);
  }
}
