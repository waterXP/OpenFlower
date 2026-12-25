import { Test, TestingModule } from '@nestjs/testing';
import { DatabaseService } from './database.service';
import { DataSource } from 'typeorm';

describe('DatabaseService', () => {
  let service: DatabaseService;
  const connection = {
    query: jest.fn(),
  };

  beforeEach(async () => {
    connection.query.mockReset();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DatabaseService,
        {
          provide: DataSource,
          useValue: connection,
        },
      ],
    }).compile();

    service = module.get<DatabaseService>(DatabaseService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it.each([
    ['operator', 'operator'],
    ['', 'owner'],
  ])('uses the configured bootstrap username %j or the email prefix', async (configured, expected) => {
    const original = process.env;
    process.env = {
      ...original,
      OPENFLOWER_ADMIN_EMAIL: 'owner@example.com',
      OPENFLOWER_ADMIN_USERNAME: configured,
      OPENFLOWER_ADMIN_PASSWORD: 'fixture-admin-password',
    };
    try {
      connection.query.mockResolvedValueOnce([]);
      const create = jest.spyOn(service, 'createDefaultUser').mockResolvedValue(undefined);
      await service.checkSuperAdmin();
      expect(create).toHaveBeenCalledWith(expect.objectContaining({
        username: expected, email: 'owner@example.com', role: 'super',
      }));
    } finally {
      process.env = original;
    }
  });

  it('leaves an existing administrator untouched', async () => {
    connection.query.mockResolvedValueOnce([{ role: 'super' }]);
    await service.checkSuperAdmin();
    expect(connection.query).toHaveBeenCalledTimes(1);
    expect(connection.query.mock.calls[0][0]).toMatch(/^SELECT/);
  });

  it('initializes a new site without third-party tracking or remote avatar defaults', async () => {
    await service.createBaseSiteConfig();
    const [sql, parameters] = connection.query.mock.calls[0];
    const config = new Map<string, string>();
    for (let index = 0; index < parameters.length; index += 4) {
      config.set(parameters[index], parameters[index + 1]);
    }
    expect(config.get('baiduCode')).toBe('');
    expect(config.get('baiduSiteId')).toBe('');
    expect(config.get('userDefautlAvatar')).toBe('/logo.svg');
    expect(config.get('siteName')).toBe('KM Flower');
    expect(config.get('registerVerifyEmailTitle')).toBe('KM Flower 账号验证');
    expect(config.get('registerVerifyEmailFrom')).toBe('KM Flower');
    expect(config.get('registerSuccessEmailTeamName')).toBe('KM Flower');
    expect(config.get('registerFailEmailTeamName')).toBe('KM Flower');
    expect(sql.match(/\?/g)).toHaveLength(parameters.length);
    expect(sql).not.toContain('KM Flower');
  });

  it('preserves configuration already stored by an existing installation', async () => {
    connection.query.mockResolvedValue([{ count: 5 }]);
    await service.checkSiteBaseConfig();
    expect(connection.query).toHaveBeenCalledTimes(1);
    expect(connection.query.mock.calls[0][0]).toMatch(/^\s*SELECT/);
  });
});
