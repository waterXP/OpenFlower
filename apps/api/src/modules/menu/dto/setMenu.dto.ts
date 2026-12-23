import { applyDecorators } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUrl, Matches, MaxLength, Min, ValidateIf } from 'class-validator';

// 全局隐式转换会把字符串 "false" 转成 true，开关只接受原始布尔值。
function MenuFlag() {
  return applyDecorators(
    ValidateIf((_, value) => value !== undefined),
    Transform(({ obj, key }) => obj[key]),
    IsBoolean(),
  );
}

export class SetMenuDto {
  @ApiPropertyOptional({ description: '菜单 ID，新增时省略或传 0' })
  @IsOptional()
  @IsInt()
  @Min(0)
  id?: number;

  @ApiPropertyOptional({ description: '菜单文字提示' })
  @ValidateIf((body, value) => !body.id || value !== undefined)
  @Matches(/\S/, { message: '请填写菜单名称' })
  @MaxLength(255)
  menuTipText?: string;

  @ApiPropertyOptional({ description: '菜单图标编号' })
  @ValidateIf((body, value) => !body.id || value !== undefined)
  @Matches(/\S/, { message: '请填写菜单图标' })
  @MaxLength(255)
  menuIcon?: string;

  @ApiPropertyOptional({ description: '是否属于三方网页' })
  @MenuFlag()
  isSystem?: boolean;

  @ApiPropertyOptional({ description: '三方网页地址' })
  @ValidateIf((body, value) => body.isSystem === true || !!value)
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true, require_tld: false }, { message: '请填写有效的三方网页地址' })
  @MaxLength(255)
  menuIframeUrl?: string;

  @ApiPropertyOptional({ description: '站内系统路径' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  menuPath?: string;

  @ApiPropertyOptional({ description: '菜单平台，0 移动端，1 PC 端，2 顶部菜单' })
  @ValidateIf((_, value) => value !== undefined)
  @IsIn([0, 1, 2])
  menuPlatform?: number;

  @ApiPropertyOptional({ description: '菜单排序，数字越小越靠前' })
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  order?: number;

  @ApiPropertyOptional({ description: '分类 ID' })
  @IsOptional()
  @IsInt()
  @Min(1)
  menuCateId?: number;

  @ApiPropertyOptional({ description: '是否打开新窗口' })
  @MenuFlag()
  isJump?: boolean;

  @ApiPropertyOptional({ description: '是否显示菜单' })
  @MenuFlag()
  isShow?: boolean;

  @ApiPropertyOptional({ description: '是否需要登录才可访问' })
  @MenuFlag()
  isNeedAuth?: boolean;

  @ApiPropertyOptional({ description: '是否显示在工具箱' })
  @MenuFlag()
  isToolbox?: boolean;

  @ApiPropertyOptional({ description: '是否在工具箱置顶' })
  @MenuFlag()
  isToolTop?: boolean;

  @ApiPropertyOptional({ description: '工具箱图片' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  menuImg?: string;

  @ApiPropertyOptional({ description: '工具箱描述' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  menuDesc?: string;

  @ApiPropertyOptional({ description: '徽标' })
  @IsOptional()
  @IsString()
  @MaxLength(2)
  badge?: string;

  @ApiPropertyOptional({ description: '徽标颜色' })
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(255)
  badgeColor?: string;
}
