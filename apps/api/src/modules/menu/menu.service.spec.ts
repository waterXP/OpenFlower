import { BadRequestException, ValidationPipe } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { QueryMenuDto } from './dto/queryMenu.dto';
import { SetMenuDto } from './dto/setMenu.dto';
import type { MenuEntity } from './menu.entity';
import { MenuService } from './menu.service';

describe('MenuService', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    transform: true,
    transformOptions: { enableImplicitConversion: true },
    forbidUnknownValues: false,
  });
  const repository = { find: jest.fn(), update: jest.fn(), save: jest.fn() };
  const service = new MenuService(repository as unknown as Repository<MenuEntity>);
  const submit = async (body: object) =>
    service.setMenu(await pipe.transform(body, { type: 'body', metatype: SetMenuDto }));

  beforeEach(() => {
    jest.clearAllMocks();
    repository.update.mockResolvedValue({ affected: 1 });
  });

  it('keeps mobile menus separate in both the editor and the client', async () => {
    const query = await pipe.transform({ menuPlatform: '0' }, { type: 'query', metatype: QueryMenuDto });
    await service.queryMenu(query);
    await service.menuListFront(query);
    expect(repository.find).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: { menuPlatform: 0 } }));
    expect(repository.find).toHaveBeenNthCalledWith(2, expect.objectContaining({ where: { menuPlatform: 0, isShow: true } }));
  });

  it.each([{ isToolbox: true }, { isToolTop: false }])('updates only the requested switch %p', async change => {
    await submit({ id: 1, ...change });
    expect(repository.save).not.toHaveBeenCalled();
    expect(repository.update).toHaveBeenCalledWith({ id: 1 }, change);
  });

  it('keeps editable fields from the admin row and ignores managed columns', async () => {
    const fields = {
      menuTipText: '对话', menuPath: '/chat', menuIcon: 'tabler:message-2', menuIframeUrl: null,
      isToolbox: true, isToolTop: false, menuPlatform: 1, order: 1, isShow: true, isJump: false,
      menuCateId: null, menuImg: null, menuDesc: null, isNeedAuth: false, badge: null, badgeColor: '#ffffff',
    };
    await submit({ id: 1, ...fields, menuType: 0, createdAt: '2026-01-01', deletedAt: '2026-01-01' });
    expect(repository.update).toHaveBeenCalledWith({ id: 1 }, fields);
  });

  it('creates a third-party menu with an empty internal path and an auto-generated id', async () => {
    const fields = {
      menuTipText: '文档', menuIcon: 'tabler:book', menuIframeUrl: 'https://example.com/docs',
      menuPlatform: 2, menuCateId: 2, badge: '新', menuImg: '/images/doc.png', menuDesc: '产品文档',
    };
    await submit({ id: 0, isSystem: true, menuPath: '/old', ...fields });
    expect(repository.save).toHaveBeenCalledWith({ ...fields, menuPath: '' });
  });

  it('clears the external URL only when explicitly switching to an internal page', async () => {
    await submit({ id: 3, isSystem: false, menuPath: '/chat', menuIframeUrl: 'https://example.com', menuPlatform: 0, order: '0' });
    expect(repository.update).toHaveBeenCalledWith({ id: 3 }, { menuPath: '/chat', menuIframeUrl: '', menuPlatform: 0, order: 0 });
  });

  it.each([
    { isToolbox: true },
    { id: -1, isToolTop: true },
    { id: 1, isToolbox: 'false' },
    { id: 1, menuPlatform: 3 },
    { id: 1, badge: '过长了' },
    { id: 1, deletedAt: '2026-01-01' },
    { id: 1, isSystem: true, menuIframeUrl: '' },
    { id: 1, isSystem: false, menuPath: '' },
  ])(
    'rejects invalid input before writing: %p', async body => {
      await expect(submit(body)).rejects.toBeInstanceOf(BadRequestException);
      expect(repository.save).not.toHaveBeenCalled();
      expect(repository.update).not.toHaveBeenCalled();
    },
  );
});
