import { kmPresets } from './km';
import { OptionalCatalogGuard } from '@/common/auth/jwtAuth.guard';
import { Header, Body, Controller, Delete, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminAuthGuard } from '@/common/auth/adminAuth.guard';
import { ModelDisplayConfigService } from './modelDisplayConfig.service';

@ApiTags('modelDisplayConfig')
@Controller('modelDisplayConfig')
export class ModelDisplayConfigController {
  constructor(private readonly modelDisplayConfigService: ModelDisplayConfigService) {}

  @Get('admin/list')
  @ApiOperation({ summary: 'Admin: 模型展示与能力配置列表' })
  @UseGuards(AdminAuthGuard)
  @ApiBearerAuth()
  async adminList(@Query('scene') scene?: string) {
    return this.modelDisplayConfigService.adminList(scene);
  }

  @Get('admin/km-presets')
  @UseGuards(AdminAuthGuard)
  @ApiBearerAuth()
  async presets(@Query('scene') scene: 'chat' | 'image' | 'video') {
    return kmPresets(scene);
  }

  @Post('create')
  @ApiOperation({ summary: 'Admin: 创建模型展示与能力配置' })
  @UseGuards(AdminAuthGuard)
  @ApiBearerAuth()
  async create(@Body() body: any) {
    return this.modelDisplayConfigService.create(body);
  }

  @Post('update')
  @ApiOperation({ summary: 'Admin: 更新模型展示与能力配置' })
  @UseGuards(AdminAuthGuard)
  @ApiBearerAuth()
  async update(@Body() body: any) {
    return this.modelDisplayConfigService.update(body);
  }

  @Delete('delete')
  @ApiOperation({ summary: 'Admin: 删除模型展示与能力配置' })
  @UseGuards(AdminAuthGuard)
  @ApiBearerAuth()
  async delete(@Query('id') id: number) {
    return this.modelDisplayConfigService.delete(Number(id));
  }

  @Get('list')
  @ApiOperation({ summary: 'Client: 获取可展示且可用的模型展示与能力配置' })
  @UseGuards(OptionalCatalogGuard)
  @Header('Cache-Control', 'private, no-store')
  async clientList(@Query('scene') scene: string) {
    return this.modelDisplayConfigService.clientList(scene);
  }
}
