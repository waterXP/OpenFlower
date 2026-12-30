import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { JwtAuthGuard } from '@/common/auth/jwtAuth.guard';
import { CanvasAgentService } from './canvasAgent.service';

@ApiTags('canvas-agent')
@ApiBearerAuth()
@Controller('canvas/agent')
@UseGuards(JwtAuthGuard)
export class CanvasAgentController {
  constructor(private readonly service: CanvasAgentService) {}

  @Post('image-plan')
  @ApiOperation({ summary: '为画布组图规划独立提示词' })
  imagePlan(@Body() body: unknown, @Req() req: Request) {
    return this.service.imagePlan(body, req);
  }

  @Post('turn')
  @ApiOperation({ summary: '画布 Agent 单轮规划（动作由当前画布执行）' })
  turn(@Body() body: unknown, @Req() req: Request) {
    return this.service.turn(body, req);
  }
}
