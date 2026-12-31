import { MAX_RECORDING_BYTES, PrivateAudioLinks } from './privateMedia';
import { UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Body, Controller, Delete, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminAuthGuard } from '@/common/auth/adminAuth.guard';
import { AudioModelService } from './audioModel.service';
import { JwtAuthGuard, OptionalCatalogGuard } from '@/common/auth/jwtAuth.guard';
import { Request } from 'express';

@ApiTags('audio')
@UseInterceptors(PrivateAudioLinks)
@Controller('audio')
export class AudioController {
  constructor(private readonly service: AudioModelService) {}

  @Get('models')
  @UseGuards(OptionalCatalogGuard)
  @ApiOperation({ summary: '获取前台可用音频模型' })
  models(@Query('mode') mode?: string) { return this.service.list(mode, false); }

  @Get('generations')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  generations(@Req() req: Request, @Query('page') page?: number, @Query('size') size?: number, @Query('mode') mode?: string) {
    return this.service.generations(req, Number(page || 1), Number(size || 20), mode);
  }

  @Post('recordings')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @UseInterceptors(FileInterceptor('file', { limits: { files: 1, fields: 2, fieldSize: 2048, fileSize: MAX_RECORDING_BYTES } }))
  saveRecording(@Req() req: Request, @UploadedFile() file: Express.Multer.File, @Body() body: any) {
    return this.service.saveRecording(req, file, body);
  }

  @Get('generations/:id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  generation(@Req() req: Request, @Param('id') id: string) { return this.service.generation(req, Number(id)); }

  @Get('voices')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  voices(@Req() req: Request) { return this.service.voices(req); }

  @Post('voices')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  createVoice(@Req() req: Request, @Body() body: any) { return this.service.createVoice(req, body); }

  @Post('voices/reference')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  saveReferenceVoice(@Req() req: Request, @Body() body: any) { return this.service.saveReferenceVoice(req, body); }

  @Post('voices/sync')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  syncVoices(@Req() req: Request, @Body() body: any) { return this.service.syncVoices(req, body); }

  @Get('voices/:id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  queryVoice(@Req() req: Request, @Param('id') id: string) { return this.service.queryVoice(req, Number(id)); }

  @Post('voices/:id/update')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  updateVoice(@Req() req: Request, @Param('id') id: string, @Body() body: any) { return this.service.updateVoice(req, Number(id), body); }

  @Delete('voices/:id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  deleteVoice(@Req() req: Request, @Param('id') id: string) { return this.service.deleteVoice(req, Number(id)); }

  @Delete('generations/:id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  deleteGeneration(@Req() req: Request, @Param('id') id: string) {
    return this.service.deleteGeneration(req, Number(id));
  }

  @Post('generate')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  generate(@Req() req: Request, @Body() body: any) { return this.service.generate(req, body); }

  @Post('transcribe')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  transcribe(@Req() req: Request, @Body() body: any) { return this.service.transcribe(req, body); }

  @Post('chat')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  chat(@Req() req: Request, @Body() body: any) { return this.service.chat(req, body); }

  @Get('admin/models')
  @ApiOperation({ summary: '管理端获取音频模型配置' })
  @UseGuards(AdminAuthGuard)
  @ApiBearerAuth()
  adminModels(@Query('mode') mode?: string) { return this.service.list(mode, true); }

  @Post('admin/models')
  @ApiOperation({ summary: '管理端新增音频模型配置' })
  @UseGuards(AdminAuthGuard)
  @ApiBearerAuth()
  create(@Body() body: any) { return this.service.create(body); }

  @Post('admin/models/update')
  @ApiOperation({ summary: '管理端更新音频模型配置' })
  @UseGuards(AdminAuthGuard)
  @ApiBearerAuth()
  update(@Body() body: any) { return this.service.update(body); }

  @Delete('admin/models')
  @ApiOperation({ summary: '管理端删除音频模型配置' })
  @UseGuards(AdminAuthGuard)
  @ApiBearerAuth()
  remove(@Query('id') id: string) { return this.service.remove(Number(id)); }
}
