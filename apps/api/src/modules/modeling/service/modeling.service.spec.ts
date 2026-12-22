import * as tools from '@/common/utils/tools';
import * as provider from '../common/utils';
import { ModelingService } from './modeling.service';

describe('3D task progress and preview', () => {
  afterEach(() => jest.restoreAllMocks());

  function setup() {
    const config = { getConfigs: async () => ({ tripo3dUrl: 'https://provider.invalid', tripo3dToken: 'fixture' }) };
    const uploadFile = jest.fn(async url => url.replace('remote/', 'stored/'));
    const service = new ModelingService({} as any, config as any, { uploadFile } as any);
    const update = jest.spyOn(service, 'update').mockResolvedValue({} as any);
    const poll = jest.spyOn(provider, 'getTripo3dTaskInfo');
    jest.spyOn(tools, 'Sleep').mockResolvedValue(undefined);
    const run = () => service.handleJob({ mode: 'tripo3d', id: 7, task_id: 'test', pbr: true, type: 'text_to_model', timeout: 30000 }, '11');
    return { update, poll, run, uploadFile };
  }

  it('keeps a usable model even when a PBR variant and thumbnail are missing', async () => {
    const { poll, run, update } = setup();
    poll.mockResolvedValueOnce({ status: 'running', progress: 30 } as any)
      .mockResolvedValueOnce({ status: 'success', output: { model: 'remote/teapot.glb' } } as any);
    await run();
    expect(update).toHaveBeenNthCalledWith(1, expect.objectContaining({ id: 7, status: 'running', progress: 30 }));
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ id: 7, status: 'success', filePath: 'stored/teapot.glb' }));
  });

  it.each(['banned', 'expired'])('stops polling %s tasks', async status => {
    const { poll, run } = setup();
    poll.mockResolvedValueOnce({ status } as any).mockRejectedValue(new Error('unexpected poll'));
    await expect(run()).rejects.toThrow(status);
    expect(poll).toHaveBeenCalledTimes(1);
  });
});
