import { UserService } from './user.service';

describe('configured account avatar', () => {
  const getConfigs = jest.fn();
  const account = { id: 1, username: 'test', avatar: '/logo.svg' };
  const service = Object.assign(Object.create(UserService.prototype), {
    userEntity: {
      findOne: async () => account,
      findAndCount: async () => [[{ ...account }, { id: 2, avatar: '/personal.png' }], 2],
    },
    userBalanceService: { queryUserBalance: async () => ({}), queryUserBalanceByIds: async () => [] },
    globalConfigService: { getConfigs },
  }) as UserService;

  beforeEach(() => {
    account.avatar = '/logo.svg';
    getConfigs.mockReset();
  });

  it('uses the site default in profiles and the admin user list without replacing uploads', async () => {
    getConfigs.mockResolvedValue('/custom-default.png');
    expect((await service.getUserInfo(1)).userInfo.avatar).toBe('/custom-default.png');
    expect(getConfigs).toHaveBeenCalledWith(['userDefautlAvatar']);
    expect(account.avatar).toBe('/logo.svg');
    const { rows } = await service.queryAll({} as any, { user: { role: 'super' } } as any);
    expect(rows.map(row => row.avatar)).toEqual(['/custom-default.png', '/personal.png']);
  });

  it('resolves an unset default to the bundled image and keeps personal avatars', async () => {
    getConfigs.mockResolvedValue(' ');
    account.avatar = '';
    expect((await service.getUserInfo(1)).userInfo.avatar).toBe('/logo.svg');
    account.avatar = '/uploaded.png';
    getConfigs.mockResolvedValue('/custom-default.png');
    expect((await service.getUserInfo(1)).userInfo.avatar).toBe('/uploaded.png');
  });
});
