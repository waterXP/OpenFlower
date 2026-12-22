import { Logger } from '@nestjs/common';
import * as requests from '@/common/utils/baseRequest';
import { QueueService } from './queue.service';

describe('3D task submission', () => {
  afterEach(() => jest.restoreAllMocks());

  function setup() {
    const configs = { tripo3dStatus: '1', tripo3dUrl: 'https://provider.invalid', tripo3dToken: 'fixture', tripo3dPrice: 1, tripo3d_integral_type: 'mjDraw' };
    const userBalanceService = { prepareBillingOwner: jest.fn(), validateBalanceForUser: jest.fn(), deductFromBalance: jest.fn() };
    const modelingService = { add: jest.fn(async data => ({ id: 11, ...data })), update: jest.fn() };
    const modelingQueue = { add: jest.fn(async () => ({ id: 'job-11' })) };
    const service = Object.assign(Object.create(QueueService.prototype), {
      globalConfigService: { getConfigs: async () => configs }, userBalanceService, modelingService, modelingQueue,
      modelsellJobRunner: { decorate: data => data },
    }) as QueueService;
    const request = jest.spyOn(requests, 'baseRequest').mockResolvedValue({ code: 0, data: { task_id: 'task-11' } });
    const submit = (fields = {}) => service.addModelingTask({
      mode: 'tripo3d', type: 'text_to_model', prompt: '茶壶', model_version: 'v2.0-20240919', face_limit: 8000, ...fields,
    } as any, { user: { id: 7 }, headers: {}, query: {} } as any);
    return { request, submit, configs, userBalanceService, modelingService, modelingQueue };
  }

  it('returns the queued record and forwards only the relevant generation inputs', async () => {
    const { submit, request, modelingQueue } = setup();
    await expect(submit()).resolves.toMatchObject({ id: 11, status: 'queued', task_id: 'task-11' });
    const payload = request.mock.calls[0][0].data;
    expect(payload).toMatchObject({ type: 'text_to_model', prompt: '茶壶', face_limit: 8000 });
    expect(payload).not.toHaveProperty('files');
    expect(modelingQueue.add).toHaveBeenCalledWith('modeling', expect.objectContaining({ id: 11, task_id: 'task-11' }), expect.anything());
  });

  it.each([{ mode: undefined }, { fileList: ['unexpected.png'] }, { type: 'multiview_to_model', fileList: [] }])(
    'never resolves with an empty acknowledgement for %j', async fields => {
      const { submit, request } = setup();
      await expect(submit(fields)).rejects.toThrow();
      expect(request).not.toHaveBeenCalled();
    });

  it('honors the 3D switch even if the client submits directly', async () => {
    const { submit, request, configs } = setup();
    configs.tripo3dStatus = '0';
    await expect(submit()).rejects.toThrow(/尚未开启/);
    expect(request).not.toHaveBeenCalled();
  });

  it('reports missing platform configuration before sending a generation request', async () => {
    const { submit, request, configs } = setup();
    configs.tripo3dToken = '';
    await expect(submit()).rejects.toThrow(/配置/);
    expect(request).not.toHaveBeenCalled();
  });

  it('rejects an invalid platform price before requesting a billable task', async () => {
    const { submit, request, configs } = setup();
    configs.tripo3dPrice = 0;
    await expect(submit()).rejects.toThrow(/积分/);
    expect(request).not.toHaveBeenCalled();
  });

  it('rejects an empty upstream task before saving, charging or enqueueing', async () => {
    const { submit, request, userBalanceService, modelingService, modelingQueue } = setup();
    request.mockResolvedValueOnce({ code: 0, data: {} });
    await expect(submit()).rejects.toThrow(/任务/);
    expect(modelingService.add).not.toHaveBeenCalled();
    expect(userBalanceService.deductFromBalance).not.toHaveBeenCalled();
    expect(modelingQueue.add).not.toHaveBeenCalled();
  });
});

describe('3D task failure', () => {
  afterEach(() => jest.restoreAllMocks());

  it('marks only the failed model, without looking up another user’s row', async () => {
    jest.spyOn(Logger, 'error').mockImplementation(() => {});
    const { ModelingQueueProcessor } = await import('./queue.process');
    const modelingService = { update: jest.fn(), findOne: jest.fn() };
    const processor = new ModelingQueueProcessor(modelingService as any, {} as any);
    await processor.onQueueFailed({ id: 'job-11', data: { id: 11 } } as any, new Error('生成失败'));
    expect(modelingService.findOne).not.toHaveBeenCalled();
    expect(modelingService.update).toHaveBeenCalledWith({ id: 11, status: 'failed', failed_reason: '生成失败' });
  });
});
