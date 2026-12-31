import { lumaVideoController } from './lumaVideo.controller';
import Utils from './common/utils';
import { kmContext } from '../auth/km-models';

describe('recover interrupted KM Seedance video progress', () => {
  afterEach(() => jest.restoreAllMocks());
  function setup(overrides = {}) {
    const row = {
      id: 27, userId: 7, modelsellOwnerUserId: 7, mode: 'seedanceModel', model: 'seedance-2.5',
      status: 'failed', failed_reason: '系统重启,任务失败!', luma_video_id: 'original', updatedAt: new Date(),
      video_info: { catalogModel: 'seedance-2.5', state: 'processing' }, ...overrides,
    };
    const update = jest.fn().mockResolvedValue({ affected: 1 });
    const uploadFile = jest.fn().mockResolvedValue('https://example.org/saved.mp4');
    const runKmVideo = jest.fn(async (_id, _owner, callback) => callback());
    const query = jest.spyOn(Utils, 'seedanceGetVideoTaskInfo').mockResolvedValue({
      id: 'original', state: 'completed', video: { url: 'https://example.org/clip.mp4' },
    } as any);
    const controller = new lumaVideoController(
      { getEntity: () => ({ findOne: async () => row, update }) } as any,
      {} as any, { uploadFile } as any, { runKmVideo } as any,
      { stream: async (_req, _res, _id, load, poll) => poll(await load(), async () => {}) } as any,
    );
    const read = () => kmContext.run({ owner: 7 } as any, () => controller.stream('27', {} as any, { user: { id: 7 } } as any));
    return { read, query, runKmVideo, update, uploadFile };
  }

  it('uses the original binding and persists a usable clip before reporting completion', async () => {
    const { read, query, runKmVideo, update, uploadFile } = setup();
    await expect(read()).resolves.toMatchObject({ state: 'completed', videoUrl: 'https://example.org/saved.mp4' });
    expect(runKmVideo).toHaveBeenCalledWith(27, 7, expect.any(Function));
    expect(query).toHaveBeenCalledWith(expect.anything(), 'original', 'seedance-2.5');
    expect(uploadFile).toHaveBeenCalledWith('https://example.org/clip.mp4');
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      id: 27, userId: 7, status: 'failed', isDelete: 0, luma_video_id: 'original', failed_reason: '系统重启,任务失败!',
    }), expect.objectContaining({
      status: 'completed', video_url: 'https://example.org/saved.mp4', failed_reason: null,
      video_info: expect.objectContaining({ catalogModel: 'seedance-2.5', state: 'completed' }),
    }));
  });

  it('keeps checking an existing provider task until the video is ready', async () => {
    const { read, query, update } = setup();
    query.mockResolvedValueOnce({ state: 'processing', progress: 75 } as any);
    await expect(read()).resolves.toMatchObject({ state: 'processing', progress: 75 });
    expect(update).not.toHaveBeenCalled();
    await expect(read()).resolves.toMatchObject({ state: 'completed' });
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('preserves actual upstream failures', async () => {
    const { read, query, update, uploadFile } = setup();
    query.mockResolvedValueOnce({ state: 'failed', fail_reason: '视频处理失败' } as any);
    await expect(read()).resolves.toMatchObject({ state: 'failed', message: '视频处理失败' });
    expect(update).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'failed', failed_reason: '视频处理失败' }));
    expect(uploadFile).not.toHaveBeenCalled();
  });

  it.each([{ failed_reason: '生成失败' }, { userId: 9 }, { luma_video_id: '' }, { modelsellOwnerUserId: null }])(
    'does not recover unrelated or unauthorized rows %p', async overrides => {
      const { read, query, update } = setup(overrides);
      await expect(read()).resolves.toMatchObject({ state: 'failed' });
      expect(query).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
    });

  it('keeps a failed download recoverable and never hands out an unpersisted URL', async () => {
    const { read, uploadFile, update } = setup();
    uploadFile.mockRejectedValueOnce(new Error('lost connection'));
    await expect(read()).resolves.toMatchObject({ type: 'error', state: 'interrupted' });
    expect(update).not.toHaveBeenCalled();
    await expect(read()).resolves.toMatchObject({ state: 'completed' });
  });
});

describe('lumaVideoController deletion', () => {
  it('passes a path id to the ownership-aware deletion service', async () => {
    const del = jest.fn().mockResolvedValue(true);
    const controller = new lumaVideoController(
      { del } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
    const req = { user: { id: 7 } } as any;

    await controller.delById(10, req);

    expect(del).toHaveBeenCalledWith({ id: 10 }, req);
  });
});

describe('lumaVideoController last-frame streaming', () => {
  let now: number;
  let tick: () => Promise<void>;

  beforeEach(() => {
    now = Date.parse('2026-09-13T00:00:00Z');
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    jest.spyOn(global, 'setTimeout').mockImplementation(((callback, delay) => {
      if (delay === 30000) tick = callback;
      return {};
    }) as any);
    jest.spyOn(global, 'setInterval').mockReturnValue({} as any);
  });

  afterEach(() => jest.restoreAllMocks());

  async function openStream(info: any, uploadService: any = {}) {
    const entity = { findOne: jest.fn().mockResolvedValue({ userId: 7, ...info }), update: jest.fn().mockResolvedValue({ affected: 1 }) };
    const controller = new lumaVideoController(
      { getEntity: () => entity } as any,
      { getConfigs: jest.fn().mockResolvedValue('') } as any,
      uploadService,
      { runForOwner: (_id, callback) => callback() } as any,
      { stream: async (_req, response, id, load, progress) => {
        tick = async () => {
          const state = await progress(await load(), async () => {});
          response.write('data: ' + JSON.stringify({ id, ...state }));
          response.end();
        };
      } } as any,
    );
    const res = { setHeader: jest.fn(), write: jest.fn(), end: jest.fn() };
    await controller.stream('10', res as any, { user: { id: 7 } } as any);
    return { entity, res };
  }

  function completedPayload(res: any) {
    const payloads = res.write.mock.calls
      .map(([value]) => value as string)
      .filter(value => value.startsWith('data: '))
      .map(value => JSON.parse(value.slice(6)));
    return payloads.find(payload => payload.state === 'completed');
  }

  it.each([
    ['completed', 0],
    ['failed', 0],
  ])('includes the stored last frame when %s ends with a video URL', async (status, elapsed: number) => {
    const info = {
      id: 10, status, updatedAt: new Date(now + elapsed),
      video_url: 'https://example.com/stored.mp4', cover_url: 'https://example.com/cover.jpg',
      video_info: { last_frame_url: 'https://example.com/last.png' },
    };
    const { res } = await openStream(info);
    now += elapsed;
    await tick();

    expect(completedPayload(res)).toMatchObject({ videoUrl: info.video_url, lastFrameUrl: info.video_info.last_frame_url });
    expect(res.end).toHaveBeenCalledTimes(1);
  });

  it('does not substitute a video cover for an absent last frame', async () => {
    const { res } = await openStream({ id: 10, status: 'completed', updatedAt: new Date(now), video_url: 'https://example.com/stored.mp4', cover_url: 'https://example.com/cover.jpg' });
    await tick();
    expect(completedPayload(res)).toMatchObject({ coverUrl: 'https://example.com/cover.jpg', lastFrameUrl: null });
  });

  it('includes and persists the newly queried last frame after fallback upload', async () => {
    const taskInfo = {
      state: 'completed', last_frame_url: 'https://example.com/fallback-last.png',
      video: { url: 'https://example.com/upstream.mp4' },
    };
    jest.spyOn(Utils, 'seedanceGetVideoTaskInfo').mockResolvedValue(taskInfo as any);
    const uploadService = {
      uploadFile: jest.fn().mockResolvedValue('https://example.com/stored.mp4'),
      uploadFileFromUrl: jest.fn().mockResolvedValue('https://example.com/cover.jpg'),
    };
    const { res, entity } = await openStream({
      id: 10, status: 'processing', mode: 'seedanceModel', model: 'doubao-seedance-2-5-260628',
      luma_video_id: 'task-25', updatedAt: new Date(now - 6 * 60000),
    }, uploadService);
    await tick();

    expect(completedPayload(res)).toMatchObject({ videoUrl: 'https://example.com/stored.mp4', lastFrameUrl: taskInfo.last_frame_url });
    expect(entity.update).toHaveBeenLastCalledWith(expect.objectContaining({ id: 10, userId: 7, isDelete: 0 }), expect.objectContaining({ video_info: taskInfo, status: 'completed' }));
    expect(res.end).toHaveBeenCalledTimes(1);
  });
});
