import { downloadPublicImage } from '@/common/utils/publicHttpTarget';
import { localImageFilename, readLocalImage } from '@/common/utils/localReferenceImage';
import { maxAttachmentBytes, rasterImageType } from '@/common/utils/attachmentPolicy';
import { baseRequest } from '@/common/utils/baseRequest';
import { GlobalConfigService } from '@/modules/globalConfig/globalConfig.service';
import { HttpException, HttpStatus, Logger } from '@nestjs/common';

/**
 * 获取tripo3d baseUrl
 */
export const getTripo3dUrl = async (GlobalConfigService: GlobalConfigService, path: string): Promise<string> => {
  const baseUrl = await GlobalConfigService.getConfigs(['tripo3dUrl']);
  return path ? baseUrl + path : baseUrl;
};

/**
 * 获取tripo3d token
 */
export const getTripo3dToken = async (GlobalConfigService: GlobalConfigService): Promise<string> => {
  return await GlobalConfigService.getConfigs(['tripo3dToken']);
};

export type UploadFileRes = {
  type: 'png' | 'jpeg';
  file_token: string;
};
/**
 * tripo3d上传文件
 * @param fileUrl 文件地址
 * @param GlobalConfigService 全局配置服务
 * @returns
 */
export const uploadFile = async (GlobalConfigService: GlobalConfigService, fileUrl: string): Promise<UploadFileRes> => {
  try {
    const { localhostLink, localProxyLink } = await GlobalConfigService.getConfigs(['localhostLink', 'localProxyLink']);
    const filename = localImageFilename(fileUrl, [localhostLink, localProxyLink]);
    const buffer = filename ? (await readLocalImage(filename, maxAttachmentBytes)).bytes : await downloadPublicImage(fileUrl);
    const mime = rasterImageType(buffer);
    if (mime !== 'image/png' && mime !== 'image/jpeg') {
      throw new HttpException('建模参考图仅支持 PNG 或 JPEG', HttpStatus.BAD_REQUEST);
    }
    const type = mime === 'image/png' ? 'png' : 'jpeg';
    const token = await getTripo3dToken(GlobalConfigService);
    const baseUrl = await getTripo3dUrl(GlobalConfigService, '/upload');
    const formData = new FormData();
    formData.append('file', new Blob([new Uint8Array(buffer)], { type: mime }), `image.${type}`);

    const response = await baseRequest<{
      code: number;
      data: {
        image_token: string;
      };
    }>({
      url: baseUrl,
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      data: formData,
    });

    if (!response?.data?.image_token) throw new HttpException('建模参考图上传失败', HttpStatus.BAD_GATEWAY);
    return {
      type,
      file_token: response.data.image_token,
    };
  } catch (error) {
    Logger.error('Tripo3D file upload failed', 'Modeling');
    throw error;
  }
};

/**
 * tripo3d 查询任务状态
 */
export const getTripo3dTaskInfo = async (task_id: string, tripo3dUrl: string, tripo3dToken: string) => {
  try {
    const url = `${tripo3dUrl}/task/${task_id}`;

    const res = await baseRequest<Modeling.ModelingTaskInfo>({
      url,
      method: 'GET',
      headers: {
        Authorization: `Bearer ${tripo3dToken}`,
      },
    });

    return res.data;
  } catch (err) {
    throw new HttpException('获取Tripo3d任务失败!', HttpStatus.BAD_REQUEST);
  }
};
