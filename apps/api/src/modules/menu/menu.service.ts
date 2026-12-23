import { BadRequestException, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MenuEntity } from './menu.entity';
import { QueryMenuDto } from './dto/queryMenu.dto';
import { SetMenuDto } from './dto/setMenu.dto';

@Injectable()
export class MenuService {
  constructor(
    @InjectRepository(MenuEntity)
    private readonly menuEntity: Repository<MenuEntity>,
  ) {}

  async onModuleInit() {
    await this.initMenu();
  }

  /* 初始化菜单 */
  async initMenu() {
    await this.menuEntity.delete({ menuPath: '/agent' });
    const menuCount = await this.menuEntity.count();
    if (menuCount > 0) return;

    const pcMenuData = [
      { menuTipText: '对话', menuIcon: 'tabler:message-2', menuName: 'Chat', menuPath: '/chat', menuType: 0, menuPlatform: 1, order: 1 },
      { menuTipText: '应用', menuIcon: 'tabler:category', menuName: 'AppStore', menuPath: '/app-store', menuType: 0, menuPlatform: 1, order: 200 },
      { menuTipText: '思维导图', menuIcon: 'tabler:load-balancer', menuName: 'Mind', menuPath: '/mind', menuType: 0, menuPlatform: 1, order: 600 },
      { menuTipText: '会员中心', menuIcon: 'tabler:shopping-bag', menuName: 'Pay', menuPath: '/pay', menuType: 0, menuPlatform: 1, order: 700 },
      { menuTipText: '推广计划', menuIcon: 'tabler:award', menuName: 'Share', menuPath: '/share', menuType: 0, menuPlatform: 1, order: 800 },
      { menuTipText: '画廊', menuIcon: 'tabler:photo-hexagon', menuName: 'Gallery', menuPath: '/gallery', menuType: 0, menuPlatform: 1, order: 101 },
      { menuTipText: '音乐', menuIcon: 'tabler:music', menuName: 'Music', menuPath: '/music', menuType: 0, menuPlatform: 1, order: 102 },
      { menuTipText: '绘画', menuIcon: 'tabler:brush', menuName: 'Image', menuPath: '/image', menuType: 0, menuPlatform: 1, order: 100 },
      {
        menuTipText: '我的',
        menuIcon: 'tabler:user-circle',
        menuName: 'UserCenter',
        menuPath: '/user-center',
        menuType: 0,
        menuPlatform: 1,
        order: 1000,
      },
    ];
    const mobileMenuData = [
      { menuTipText: '对话', menuIcon: 'solar:chat-line-bold-duotone', menuName: 'Chat', menuPath: '/chat', menuType: 0, menuPlatform: 0, order: 1 },
      {
        menuTipText: '音乐',
        menuIcon: 'solar:music-note-bold-duotone',
        menuName: 'Music',
        menuPath: '/music',
        menuType: 0,
        menuPlatform: 0,
        order: 4,
      },
      {
        menuTipText: '我的',
        menuIcon: 'solar:user-bold-duotone',
        menuName: 'UserCenter',
        menuPath: '/user-center',
        menuType: 0,
        menuPlatform: 0,
        order: 6,
      },
      {
        menuTipText: '应用',
        menuIcon: 'solar:bookmark-opened-bold-duotone',
        menuName: 'AppStore',
        menuPath: '/app-store',
        menuType: 0,
        menuPlatform: 0,
        order: 3,
      },
      {
        menuTipText: '发现',
        menuIcon: 'solar:compass-bold-duotone',
        menuName: 'Discover',
        menuPath: '/discover',
        menuType: 0,
        menuPlatform: 0,
        order: 5,
      },
      { menuTipText: '会员中心', menuIcon: 'solar:bag-5-bold-duotone', menuName: 'Pay', menuPath: '/pay', menuType: 0, menuPlatform: 0, order: 7 },
      {
        menuTipText: '推广计划',
        menuIcon: 'solar:hand-stars-bold-duotone',
        menuName: 'Share',
        menuPath: '/share',
        menuType: 0,
        menuPlatform: 0,
        order: 8,
      },
      {
        menuTipText: '绘画',
        menuIcon: 'solar:magic-stick-3-bold-duotone',
        menuName: 'Image',
        menuPath: '/image',
        menuType: 1,
        menuPlatform: 0,
        order: 9,
      },
      { menuTipText: '思维导图', menuIcon: 'solar:atom-bold-duotone', menuName: 'Mind', menuPath: '/mind', menuType: 1, menuPlatform: 0, order: 10 },
      { menuTipText: '画廊', menuIcon: 'tabler:photo-hexagon', menuName: 'Gallery', menuPath: '/gallery', menuType: 1, menuPlatform: 0, order: 11 },
    ];

    const initMenuData = [...pcMenuData, ...mobileMenuData];

    await this.menuEntity.save(initMenuData);
  }

  async queryMenu(query: QueryMenuDto) {
    const { menuPlatform } = query;
    const where: any = {};
    if (menuPlatform != null) where.menuPlatform = menuPlatform;
    return await this.menuEntity.find({ where, order: { order: 'ASC' } });
  }

  async menuListFront(query: QueryMenuDto) {
    const { menuPlatform } = query;
    const where: any = {
      isShow: true,
    };
    if (menuPlatform != null) where.menuPlatform = menuPlatform;
    return await this.menuEntity.find({ where, order: { order: 'ASC' } });
  }

  async visibleMenu(params) {
    const { id } = params;
    if (!id) return;
    const m = await this.menuEntity.findOne({ where: { id } });
    if (!m) return;
    const { isShow } = m;
    const res = await this.menuEntity.update({ id }, { isShow: !isShow });
    return res.affected > 0;
  }

  async setToolboxMenu(params) {
    const { id } = params;
    if (!id) return;
    const m = await this.menuEntity.findOne({ where: { id } });
    if (!m) return;
    const { isToolbox } = m;
    const res = await this.menuEntity.update({ id }, { isToolbox: !isToolbox });
    return res.affected > 0;
  }

  async setToolTop(params) {
    const { id } = params;
    if (!id) return;
    const m = await this.menuEntity.findOne({ where: { id } });
    if (!m) return;
    const { isToolTop } = m;
    const res = await this.menuEntity.update({ id }, { isToolTop: !isToolTop });
    return res.affected > 0;
  }

  async setMenu(params: SetMenuDto) {
    const { id, isSystem, ...fields } = params;
    // 仅在设置跳转类型时清理另一种地址，工具箱开关不会提交地址。
    if (isSystem === true) {
      fields.menuPath = '';
    } else if (isSystem === false || !id) {
      if (!fields.menuPath?.trim()) throw new BadRequestException('请填写系统内菜单路径');
      fields.menuIframeUrl = '';
    }

    if (id) {
      if (!Object.keys(fields).length) throw new BadRequestException('缺少要修改的菜单字段');
      const res = await this.menuEntity.update({ id }, fields);
      return res.affected > 0;
    }
    return this.menuEntity.save(fields);
  }

  async delMenu(params) {
    const { id } = params;
    if (!id) {
      throw new HttpException('缺失必要参数!', HttpStatus.BAD_REQUEST);
    }
    const res = await this.menuEntity.delete({ id });
    return res;
  }

  async updateIcon(params) {
    const { id, menuIcon, menuTipText, order } = params;
    if (!id || !menuIcon || !menuTipText || !order) {
      throw new HttpException('缺失必要参数!', HttpStatus.BAD_REQUEST);
    }
    const res = await this.menuEntity.update({ id }, { menuIcon, menuTipText, order });
    return res.affected > 0;
  }
}
