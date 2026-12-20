import { MigrationInterface, QueryRunner, TableColumn, TableIndex } from 'typeorm';

export class KmIdentity1795600000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    if (!(await runner.hasColumn('users', 'kmSubject'))) {
      await runner.addColumn('users', new TableColumn({ name: 'kmSubject', type: 'varchar', length: '64', isNullable: true }));
    }
    const table = await runner.getTable('users');
    if (!table.indices.some((index) => index.name === 'UQ_users_km_subject')) {
      await runner.createIndex('users', new TableIndex({ name: 'UQ_users_km_subject', columnNames: ['kmSubject'], isUnique: true }));
    }
  }

  async down(runner: QueryRunner) {
    await runner.dropIndex('users', 'UQ_users_km_subject');
    await runner.dropColumn('users', 'kmSubject');
  }
}
