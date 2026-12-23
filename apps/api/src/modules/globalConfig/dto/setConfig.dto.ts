import { DEFAULT_SITE_NAME } from '@/common/constants/site.constant';
import { IsArray, ArrayNotEmpty, IsDefined, IsString, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';

export class ConfigSettingDto {
  @IsString()
  configKey: string;

  @IsDefined()
  configVal: any;
}

export class SetConfigDto {
  @ApiProperty({ example: [{ configKey: 'siteName', configVal: DEFAULT_SITE_NAME }], description: '设置配置信息' })
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => ConfigSettingDto)
  settings: ConfigSettingDto[];
}
