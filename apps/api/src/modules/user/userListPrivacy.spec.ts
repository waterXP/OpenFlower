import { QueryAllUserDto } from './dto/queryAllUser.dto';
import { UserService } from './user.service';

describe('user list contact details', () => {
  const fixture = { id: 7, email: 'member@example.test', phone: '+861234567890', lastLoginIp: '2001:db8::39' };

  function service() {
    const userService = Object.create(UserService.prototype);
    userService.userEntity = { findAndCount: jest.fn().mockResolvedValue([[{ ...fixture }], 1]) };
    userService.userBalanceService = { queryUserBalanceByIds: jest.fn().mockResolvedValue([]) };
    userService.globalConfigService = { getConfigs: async () => '' };
    return userService as UserService;
  }

  it('masks the contact fields for an administrator', async () => {
    const result = await service().queryAll(new QueryAllUserDto(), { user: { role: 'admin' } } as any);
    expect(result.rows[0]).toMatchObject({ phone: '***7890', lastLoginIp: '***' });
    expect(result.rows[0].email).not.toBe(fixture.email);
  });

  it('preserves the full fields for a super administrator', async () => {
    const result = await service().queryAll(new QueryAllUserDto(), { user: { role: 'super' } } as any);
    expect(result.rows[0]).toMatchObject(fixture);
  });
});
