import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Matches, Max, Min, ValidateIf } from 'class-validator';

export class addModelingDto {
  @ApiProperty({ description: '模式 mode' })
  @IsIn(['tripo3d'], { message: '不支持的建模模式' })
  mode: Modeling.Mode;

  @ApiProperty({ description: '生成类型' })
  @IsIn(['text_to_model', 'image_to_model', 'multiview_to_model'], { message: '不支持的建模类型' })
  type: Modeling.Tripo3dType;

  @ApiPropertyOptional({ description: '模型版本' })
  @IsOptional()
  @IsString()
  model_version?: string;

  @ApiPropertyOptional({ description: '正面提示词' })
  @ValidateIf(body => body.type === 'text_to_model' || body.prompt != null)
  @Matches(/\S/, { message: '请输入模型描述' })
  prompt?: string;

  @ApiPropertyOptional({ description: '参考图片地址' })
  @ValidateIf(body => body.type !== 'text_to_model' || body.fileList != null)
  @IsArray()
  @IsString({ each: true })
  fileList?: string[];

  @ApiPropertyOptional({ description: '负面提示词' })
  @IsOptional()
  @IsString()
  negative_prompt?: string;

  @ApiPropertyOptional({ description: '文字种子' })
  @IsOptional()
  @IsInt()
  text_seed?: number;

  @ApiPropertyOptional({ description: '模型种子' })
  @IsOptional()
  @IsInt()
  model_seed?: number;

  @ApiPropertyOptional({ description: '最大面数' })
  @IsOptional()
  @IsInt()
  @Min(0)
  face_limit?: number;

  @ApiPropertyOptional({ description: '纹理' })
  @IsOptional()
  @IsBoolean()
  texture?: boolean;

  @ApiPropertyOptional({ description: '纹理种子' })
  @IsOptional()
  @IsInt()
  texture_seed?: number;

  @ApiPropertyOptional({ description: 'pbr' })
  @IsOptional()
  @IsBoolean()
  pbr?: boolean;

  @ApiPropertyOptional({ description: '正交投影和透视投影' })
  @IsOptional()
  @IsBoolean()
  orthographic_projection?: boolean;

  @ApiPropertyOptional({ description: '视图方向' })
  @IsOptional()
  @IsIn(['LEFT', 'RIGHT'])
  viewMode?: string;
}

export class modelingFindDto {
  @ApiPropertyOptional({ description: 'page' })
  @IsOptional()
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ description: 'pageSize' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class modelingDelDto {
  @ApiProperty({ description: 'id' })
  @IsNotEmpty({ message: 'id不能为空' })
  id: number;
}
