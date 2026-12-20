import { ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { ModelsService } from './models.service';
import { OptionalCatalogGuard } from '@/common/auth/jwtAuth.guard';
import { Header, Body, Controller, Get, NotFoundException, Post, Query, Req, UseGuards } from '@nestjs/common';
import { SuperAuthGuard } from '@/common/auth/superAuth.guard';
import { SetModelDto } from './dto/setModel.dto';
import { QueryModelDto } from './dto/queryModel.dto';
import { AdminAuthGuard } from '@/common/auth/adminAuth.guard';

@Controller('models')
export class ModelsController {
  constructor(private readonly modelsService: ModelsService) {}

  @Post('setModel')
  @ApiOperation({ summary: '设置模型' })
  @UseGuards(SuperAuthGuard)
  @ApiBearerAuth()
  setModel(@Body() params: SetModelDto) {
    return this.modelsService.setModel(params);
  }

  @Post('delModel')
  @ApiOperation({ summary: '删除模型' })
  @UseGuards(SuperAuthGuard)
  @ApiBearerAuth()
  delModel(@Body() params: { id: number }) {
    return this.modelsService.delModel(params);
  }

  @Get('query')
  @ApiOperation({ summary: '管理端查询模型列表' })
  @UseGuards(AdminAuthGuard)
  @ApiBearerAuth()
  queryModels(@Req() req: Request, @Query() params: QueryModelDto) {
    return this.modelsService.queryModels(req, params);
  }

  @Get('list')
  @ApiOperation({ summary: '客户端查询当前所有可以使用的模型' })
  @UseGuards(OptionalCatalogGuard)
  @Header('Cache-Control', 'private, no-store')
  modelsList() {
    return this.modelsService.modelsList();
  }

  @Get('baseConfig')
  @UseGuards(OptionalCatalogGuard)
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: '客户端查询当前已经配置模型的基础配置' })
  baseConfig() {
    return this.modelsService.getBaseConfig();
  }

  @Get('defaultModel')
  @UseGuards(OptionalCatalogGuard)
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: '查询默认模型' })
  async defaultModel() {
    const info = (await this.modelsService.findDefaultModelDeduction()) ?? (await this.modelsService.getBaseConfig())?.modelInfo;
    if (!info) {
      throw new NotFoundException('当前未配置可用的默认模型');
    }
    return {
      deduct: info.deduct,
      deductType: info.deductType,
    };
  }
}
