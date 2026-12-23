import { Injectable } from '@nestjs/common';

export interface MarketingAsset {
  id: string;
  type: 'image' | 'video';
  url: string;
  thumbnail?: string;
  copyText: string;
  tags?: string[];
}

@Injectable()
export class MarketingService {
  /**
   * 获取营销素材列表
   * 返回用于小红书发布的图片/视频和文案
   */
  async getAssets(): Promise<MarketingAsset[]> {
    // TODO: 可以从数据库或配置文件读取，这里使用模拟数据
    return [
      {
        id: 'asset_1',
        type: 'image',
        url: 'https://via.placeholder.com/800x600/14b8a6/ffffff?text=KM+Flower+AI+Tool',
        thumbnail: 'https://via.placeholder.com/400x300/14b8a6/ffffff?text=KM+Flower',
        copyText: '发现了超好用的 AI 工具 KM Flower！可以生成视频、图片，功能强大！ #AI工具 #视频生成 #AI创作 #KMFlower',
        tags: ['AI工具', '视频生成', 'AI创作'],
      },
      {
        id: 'asset_2',
        type: 'image',
        url: 'https://via.placeholder.com/800x600/06b6d4/ffffff?text=AI+Video+Generation',
        thumbnail: 'https://via.placeholder.com/400x300/06b6d4/ffffff?text=AI+Video',
        copyText: '用 KM Flower 轻松制作 AI 视频，一键生成专业内容！ #AI视频 #内容创作 #智能工具 #KMFlower',
        tags: ['AI视频', '内容创作', '智能工具'],
      },
      {
        id: 'asset_3',
        type: 'image',
        url: 'https://via.placeholder.com/800x600/8b5cf6/ffffff?text=Creative+AI+Assistant',
        thumbnail: 'https://via.placeholder.com/400x300/8b5cf6/ffffff?text=Creative+AI',
        copyText: 'KM Flower 让创作变得简单！支持多种 AI 模型。 #AI创作 #智能助手 #KMFlower #科技好物',
        tags: ['AI创作', '智能助手', '科技好物'],
      },
    ];
  }
}
