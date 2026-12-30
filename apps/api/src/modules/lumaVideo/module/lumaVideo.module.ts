import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { lumaVideoEntity } from '../entity/lumaVideo.entity';
import { lumaVideoService } from '../service/lumaVideo.service';
import { lumaVideoController } from '../lumaVideo.controller';
import { SpeechVideoController } from '../speechVideo.controller';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([lumaVideoEntity])],
  controllers: [lumaVideoController, SpeechVideoController],
  providers: [lumaVideoService],
  exports: [lumaVideoService],
})
export class lumaVideoModule {}
