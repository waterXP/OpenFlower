import { getMetadataArgsStorage } from 'typeorm';
import { UserEntity } from './user.entity';
import { UserService } from './user.service';

function fixture(openId: string | null) {
  const repo = { findOne: jest.fn().mockResolvedValue({ id: 7, username: 'existing', openId, password: 'private' }),
    update: jest.fn().mockResolvedValue({ affected: 1 }), save: jest.fn().mockResolvedValue({ id: 7 }) };
  const service = new UserService(repo as any, {} as any, {} as any, {} as any, {} as any,
    { queryUserBalance: async () => ({}) } as any, { getConfigs: async () => '' } as any, {} as any, {} as any);
  return { repo, service };
}

describe('historical WeChat payer references', () => {
  it('excludes payer references from ordinary ORM reads, inserts and updates', () => {
    const column = getMetadataArgsStorage().columns.find(c => c.target === UserEntity && c.propertyName === 'openId');
    expect(column.options).toMatchObject({ select: false, insert: false, update: false });
  });
  it.each([[null, false], [' ', false], ['payer-fixture', true]])('returns only the payment capability for %s', async (value, canPay) => {
    const { service } = fixture(value as string);
    const { userInfo } = await service.getUserInfo(7);
    expect(userInfo.canUseWechatJsapiPay).toBe(canPay);
    for (const name of ['openId', 'isBindWx', 'password']) expect(userInfo).not.toHaveProperty(name);
  });
  it('looks up an existing payment reference by user ID only', async () => {
    const { repo, service } = fixture('payer-fixture');
    expect(await service.getOpenIdByUserId(7)).toBe('payer-fixture');
    expect(repo.findOne).toHaveBeenCalledWith({ where: { id: 7 }, select: { openId: true } });
    expect(await service.getOpenIdByUserId(0)).toBeUndefined();
    expect(repo.findOne).toHaveBeenCalledTimes(1);
  });
  it('writes only authorized profile and registration fields', async () => {
    const { repo, service } = fixture(null);
    const req = { user: { id: 7 } } as any;
    await service.updateInfo({ avatar: 'fixture.png', openId: 'unused' } as any, req);
    expect(repo.update).toHaveBeenCalledWith({ id: 7 }, { avatar: 'fixture.png' });
    await service.createPhoneUser({ username: 'newuser', openId: 'unused' } as any);
    expect(repo.save.mock.calls[0][0]).not.toHaveProperty('openId');
  });
});
