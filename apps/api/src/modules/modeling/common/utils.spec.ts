import * as requests from '@/common/utils/baseRequest';
import * as media from '@/common/utils/publicHttpTarget';
import { uploadFile } from './utils';

describe('3D reference images', () => {
  const config = { getConfigs: async keys => keys.length === 1 ? 'https://tripo.invalid' : {} } as any;
  afterEach(() => jest.restoreAllMocks());

  it('uploads JPEGs from signed image links using the shared public download policy', async () => {
    const url = 'https://assets.invalid/photo.JPG?v=2';
    const download = jest.spyOn(media, 'downloadPublicImage').mockResolvedValue(Buffer.from('ffd8ffdb', 'hex'));
    const request = jest.spyOn(requests, 'baseRequest').mockResolvedValue({ data: { image_token: 'image-token' } });
    await expect(uploadFile(config, url)).resolves.toEqual({ type: 'jpeg', file_token: 'image-token' });
    expect(download).toHaveBeenCalledWith(url);
    expect(request.mock.calls[0][0].data.get('file').type).toBe('image/jpeg');
  });
});
