import type { MigrationInterface, QueryRunner } from 'typeorm';

// These are the exact values shipped before KM Flower, not patterns for custom text.
const previousDefaults: Record<string, string> = {
  siteName: 'OpenFlower',
  siteTitleName: 'OpenFlower',
  registerVerifyEmailTitle: 'OpenFlower 账号验证',
  registerVerifyEmailDesc: '欢迎使用 OpenFlower，请在五分钟内完成账号激活。',
  registerVerifyEmailFrom: 'OpenFlower',
  registerSuccessEmailTitle: 'OpenFlower 账号激活成功',
  registerSuccessEmailTeamName: 'OpenFlower',
  registerFailEmailTitle: 'OpenFlower 账号激活失败',
  registerFailEmailTeamName: 'OpenFlower',
};

export class RenameDefaultSiteToKmFlower1795686400000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    for (const [key, previous] of Object.entries(previousDefaults)) {
      await queryRunner.query(
        'UPDATE `config` SET `configVal` = ? WHERE `configKey` = ? AND `encry` = 0 AND BINARY `configVal` = ?',
        [previous.replace('OpenFlower', 'KM Flower'), key, previous],
      );
    }
  }

  async down(_queryRunner: QueryRunner): Promise<void> {
    // A rollback cannot distinguish a migrated value from a later administrator edit.
  }
}
