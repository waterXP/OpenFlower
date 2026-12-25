import { MigrationInterface, QueryRunner } from 'typeorm';
import { InitStripeConfig1766600000001 } from '../../migrations/1766600000001-InitStripeConfig';
import { CreateModelDisplayConfig1778600000000 } from '../../migrations/1778600000000-CreateModelDisplayConfig';
import { SeedImageGeneratorModelDisplayConfig1783930000000 } from '../../migrations/1783930000000-SeedImageGeneratorModelDisplayConfig';
import { NormalizeModelDisplayLobeIcons1784217600000 } from '../../migrations/1784217600000-NormalizeModelDisplayLobeIcons';
import { NormalizeVideoModelDisplayLobeIcons1784304000000 } from '../../migrations/1784304000000-NormalizeVideoModelDisplayLobeIcons';
import { EnableVeoOmniVideoInputs1784390400000 } from '../../migrations/1784390400000-EnableVeoOmniVideoInputs';
import { SeedGrokVideoModelDisplayConfig1784476800000 } from '../../migrations/1784476800000-SeedGrokVideoModelDisplayConfig';
import { EnsureMiMoTtsSupport1784822400000 } from '../../migrations/1784822400000-EnsureMiMoTtsSupport';
import { AddMiMoAsrSupport1784908800000 } from '../../migrations/1784908800000-AddMiMoAsrSupport';
import { SeedLatestImageModels1791331200000 } from '../../migrations/1791331200000-SeedLatestImageModels';
import { SeedModelsellAudioCatalog1791333000000 } from '../../migrations/1791333000000-SeedModelsellAudioCatalog';
import { SeedGptImage26Models1793923200000 } from '../../migrations/1793923200000-SeedGptImage26Models';
import { SeedSeedream55ModelDisplayConfig1794700800000 } from '../../migrations/1794700800000-SeedSeedream55ModelDisplayConfig';
import { initialSchemaDDL } from './initial-schema-ddl';

export class FreshInstall1795686400001 implements MigrationInterface {
  readonly name = 'FreshInstall1795686400001';

  async up(runner: QueryRunner): Promise<void> {
    // TypeORM creates its own history table before calling up().
    const existing = await runner.query(
      `SELECT 1 AS present FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME <> 'migrations'
       UNION ALL SELECT 1 FROM migrations LIMIT 1`,
    );
    if (existing.length) throw new Error('First installation requires an empty database');
    for (const statement of initialSchemaDDL) await runner.query(statement);

    // The original canvas tag migration also alters tables that already exist here.
    await runner.query(`
      INSERT INTO canvas_tags (name, \`group\`, weight, status) VALUES
      ('AI绘画', 'function', 100, 1),
      ('视频生成', 'function', 90, 1),
      ('文本创作', 'function', 85, 1),
      ('音乐生成', 'function', 80, 1),
      ('智能体', 'function', 75, 1),
      ('工作流', 'function', 70, 1),
      ('二次元', 'style', 60, 1),
      ('写实', 'style', 55, 1),
      ('插画', 'style', 50, 1),
      ('3D', 'style', 45, 1),
      ('Flux', 'model', 40, 1),
      ('MidJourney', 'model', 38, 1),
      ('Sora', 'model', 35, 1),
      ('GPT', 'model', 30, 1),
      ('效率工具', 'general', 25, 1),
      ('创意设计', 'general', 20, 1),
      ('内容营销', 'general', 15, 1),
      ('教育学习', 'general', 10, 1)
    `);

    // Reuse the ordered catalog seeds and disabled payment defaults on the new tables.
    const seeds: MigrationInterface[] = [
      new InitStripeConfig1766600000001(),
      new CreateModelDisplayConfig1778600000000(),
      new SeedImageGeneratorModelDisplayConfig1783930000000(),
      new NormalizeModelDisplayLobeIcons1784217600000(),
      new NormalizeVideoModelDisplayLobeIcons1784304000000(),
      new EnableVeoOmniVideoInputs1784390400000(),
      new SeedGrokVideoModelDisplayConfig1784476800000(),
      new EnsureMiMoTtsSupport1784822400000(),
      new AddMiMoAsrSupport1784908800000(),
      new SeedLatestImageModels1791331200000(),
      new SeedModelsellAudioCatalog1791333000000(),
      new SeedGptImage26Models1793923200000(),
      new SeedSeedream55ModelDisplayConfig1794700800000(),
    ];
    for (const seed of seeds) await seed.up(runner);
  }

  async down(): Promise<never> {
    throw new Error('First installation cannot be reverted. Restore a verified database backup.');
  }
}
