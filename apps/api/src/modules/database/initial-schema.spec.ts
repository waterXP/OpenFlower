import { MigrationInterface, QueryRunner } from 'typeorm';
import { FreshInstall1795686400001 } from './initial-schema';
import { selectMigrations } from './openflower-data-source';

const migration = (name: string): MigrationInterface => ({ name, up: jest.fn(), down: jest.fn() });
const old = migration('RenameDefaultSiteToKmFlower1795686400000');
const next = migration('Next1795686400002');
const history = [old, next];
const baseline = new FreshInstall1795686400001();

describe('MySQL first installation', () => {
  it('includes future migrations on both paths and keeps legacy identities intact', () => {
    expect(selectMigrations(history, 0, null)).toEqual([baseline, next]);
    expect(selectMigrations(history, 0, [])).toEqual([baseline, next]);
    expect(selectMigrations(history, 75, [baseline.name])).toEqual([baseline, next]);
    expect(selectMigrations(history, 75, [old.name])).toEqual(history);
    expect(selectMigrations(history, 75, null)).toEqual(history);
    expect(history).toHaveLength(2);
  });

  it('creates the reviewed schema and seeds only catalogs, tags and payment defaults', async () => {
    const query = jest.fn().mockResolvedValue([]);
    const hasTable = jest.fn().mockResolvedValue(true);
    await baseline.up({ query, hasTable } as unknown as QueryRunner);

    const statements: string[] = query.mock.calls.map(([statement]) => statement.trim().replaceAll('`', ''));
    const tables = statements.flatMap(sql => sql.match(/^CREATE TABLE (\w+) \(/)?.slice(1) ?? []);
    expect(new Set(tables).size).toBe(75);
    expect(tables).toEqual(expect.arrayContaining(['users', 'canvas', 'canvas_snapshots', 'order', 'balance_log']));
    expect(statements.some(sql => /^(DELETE|DROP|TRUNCATE|REPLACE)\b/i.test(sql))).toBe(false);
    expect(statements.filter(sql => sql.startsWith('ALTER TABLE')).every(sql => sql.includes(' ADD CONSTRAINT '))).toBe(true);
    const writes = statements.flatMap(sql => sql.match(/^(?:INSERT INTO|UPDATE) (\w+)/)?.slice(1) ?? []);
    expect([...new Set(writes)].sort()).toEqual(['audio_model_config', 'canvas_tags', 'config', 'model_display_config']);
  });

  it('does not replay historical changes on an interrupted first installation', () => {
    expect(() => selectMigrations(history, 3, [])).toThrow(/empty migration history/);
    expect(() => selectMigrations(history, 0, [baseline.name])).toThrow(/missing tables/);
    expect(() => selectMigrations(history, 75, [baseline.name, old.name])).toThrow(/mixed/i);
  });

  it('fails closed if a table or migration appeared before applying the baseline', async () => {
    const query = jest.fn().mockResolvedValueOnce([{ present: 1 }]);
    await expect(baseline.up({ query } as unknown as QueryRunner)).rejects.toThrow(/empty database/);
    expect(query).toHaveBeenCalledTimes(1);
    await expect(baseline.down()).rejects.toThrow(/restore/i);
  });
});
