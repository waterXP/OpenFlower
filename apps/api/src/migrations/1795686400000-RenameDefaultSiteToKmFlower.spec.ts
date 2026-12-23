import { RenameDefaultSiteToKmFlower1795686400000 } from './1795686400000-RenameDefaultSiteToKmFlower';

it('upgrades only exact site and email defaults and preserves subsequent edits', async () => {
  const config = new Map([
    ['siteName', 'OpenFlower'],
    ['siteTitleName', 'OpenFlower Studio'],
    ['registerVerifyEmailTitle', 'OpenFlower 账号验证'],
    ['registerVerifyEmailDesc', '欢迎使用 OpenFlower 测试站。'],
    ['registerFailEmailTeamName', 'OpenFlower'],
    ['companyName', 'OpenFlower'],
  ]);
  const query = jest.fn(async (sql: string, [next, key, previous]: string[]) => {
    expect(sql).toContain('WHERE `configKey` = ? AND `encry` = 0 AND BINARY `configVal` = ?');
    if (config.get(key) === previous) config.set(key, next);
  });
  const migration = new RenameDefaultSiteToKmFlower1795686400000();
  await migration.up({ query } as any);
  expect(Object.fromEntries(config)).toEqual({
    siteName: 'KM Flower',
    siteTitleName: 'OpenFlower Studio',
    registerVerifyEmailTitle: 'KM Flower 账号验证',
    registerVerifyEmailDesc: '欢迎使用 OpenFlower 测试站。',
    registerFailEmailTeamName: 'KM Flower',
    companyName: 'OpenFlower',
  });
  config.set('siteName', '星海创作');
  const edited = new Map(config);
  await migration.up({ query } as any);
  await migration.down({ query } as any);
  expect(config).toEqual(edited);
});
