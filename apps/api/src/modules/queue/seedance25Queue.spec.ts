import { ForbiddenException, Logger } from '@nestjs/common';
import * as requests from '@/common/utils/baseRequest';
import { kmMediaContext } from '../auth/km-models';
import { QueueService } from './queue.service';
import Utils from '../lumaVideo/common/utils';

describe('Seedance 2.5 queued generation', () => {
  afterEach(() => jest.restoreAllMocks());

  function setup(usesUserCredential = true) {
    const configs: Record<string, any> = { all_video_integral_type: 'mjDraw', seedanceStatus: usesUserCredential ? '0' : '1', seedance20Price_5_720p: 8, seedance20Price_8_1080p: 12, seedance20Price_5_480p: 3, seedanceUrl: 'https://modelsell.cc' };
    const globalConfigService = {
      getConfigs: jest.fn(async (keys: string[]) => keys.length === 1 ? configs[keys[0]] : Object.fromEntries(keys.map(key => [key, configs[key]]))),
    };
    const userBalanceService = { prepareBillingOwner: jest.fn(), validateBalanceForUser: jest.fn(), deductFromBalance: jest.fn() };
    const lumaVideoService = { add: jest.fn(async data => ({ id: 91, ...data })), update: jest.fn(), findSeedanceDraftTask: jest.fn(async () => ({ userId: 7, modelsellOwnerUserId: usesUserCredential ? 7 : null, mode: 'seedanceModel', model: 'doubao-seedance-2-5-260628', status: 'completed', isDelete: 0,
      luma_video_id: 'task_gateway_draft', user_prompt: '海边日落', cnPrompt: '海边日落', enPrompt: 'sunset', aspect_ratio: '16:9',
      video_info: { draft: true, duration: 8, resolution: '480p', created_at: new Date(Date.now() - 86400000).toISOString(), seedance_account_context: { ownerUserId: usesUserCredential ? 7 : null, baseUrl: 'https://modelsell.cc' } } })) };
    const canvasRepo = { findOne: jest.fn() };
    const canvasAccess = { requireCanvasMember: jest.fn() };
    const teamService = { isTeamMember: jest.fn(), getOwnerByCanvas: jest.fn() };
    const lumaQueue = { add: jest.fn(async () => ({ id: 'job-25' })) };
    const service = Object.assign(Object.create(QueueService.prototype), {
      globalConfigService, userBalanceService, lumaVideoService, canvasRepo, canvasAccess, teamService, lumaQueue,
      userConcurrencyService: { assertCanStartTask: jest.fn() },
      modelDisplayConfigService: {
        assertModelEnabled: jest.fn(),
        findEnabledModel: jest.fn(async () => ({ model: 'seedance-2.5', capabilities: { runtimeMode: 'seedanceModel', runtimeModel: 'doubao-seedance-2-5-260628' } })),
      },
      modelsellJobRunner: { hasCurrentCredential: () => usesUserCredential, decorate: data => ({ ...data, ...(usesUserCredential ? { modelsellOwnerUserId: 7 } : {}) }) },
    }) as QueueService;
    const upstream = jest.spyOn(Utils, 'seedanceCreateVideo').mockResolvedValue({ id: 'upstream-25', state: 'processing' } as any);
    return { service, upstream, globalConfigService, userBalanceService, lumaVideoService, canvasRepo, canvasAccess, teamService, lumaQueue };
  }

  describe('KM generated image links', () => {
    const local = 'http://localhost:12002/service_file/cabin.png';
    const original = 'https://ark.tos-cn-beijing.volces.com/cabin.png?X-Tos-Date=20261221T064858Z&X-Tos-Expires=86400&X-Tos-Signature=test%2Bvalue';
    const model = 'doubao-seedance-2-5-260628';
    const submit = (service: QueueService) => kmMediaContext.run({ km: { upstream: model }, ownerUserId: 7 } as any, () =>
      service.addLumaVideoQueue({ model: 'seedance-2.5', mode: 'seedanceModel', user_prompt: '咖啡馆', seconds: 4,
        images: [local, 'https://cdn.example/other.png'] } as any, { user: { id: 7 }, query: {}, headers: {} } as any));

    function fixture(source = original) {
      jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-21T07:00:00Z'));
      const state = setup();
      const images = [{ cosUrl: local + '.other', originalUrl: original + 'other' }, { cosUrl: local, originalUrl: source }];
      const find = jest.fn(async () => [{ fileInfo: JSON.stringify({ images }) }]);
      Object.assign(state.service, { midjourneyEntity: { find } });
      Object.assign((state.service as any).modelsellJobRunner, { bindVideo: jest.fn() });
      return { ...state, find };
    }

    test('prefers the exact original URL from the current user and only sends it to the model', async () => {
      const { service, find, upstream, globalConfigService, lumaVideoService, lumaQueue } = fixture();
      upstream.mockRestore();
      const getConfig = globalConfigService.getConfigs.getMockImplementation();
      globalConfigService.getConfigs.mockImplementation(async keys => keys[0] === 'seedanceToken' ? 'test' : getConfig(keys));
      const post = jest.spyOn(requests, 'baseRequest').mockResolvedValue({ id: 'task' });
      await submit(service);
      expect(find).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ userId: 7, status: 3, isDelete: 0 }) }));
      expect(post).toHaveBeenCalledTimes(1);
      expect(post.mock.calls[0][0].data.content.slice(1)).toEqual([
        { type: 'image_url', role: 'reference_image', image_url: { url: original } },
        { type: 'image_url', role: 'reference_image', image_url: { url: 'https://cdn.example/other.png' } },
      ]);
      expect(JSON.stringify([lumaVideoService.add.mock.calls, lumaQueue.add.mock.calls])).not.toContain('X-Tos-Signature');
    });

    test('does not echo a rejected signed URL or submit a second paid request', async () => {
      const { service, upstream } = fixture();
      const log = jest.spyOn(Logger, 'error').mockImplementation(() => {});
      upstream.mockRejectedValue(new Error('resource download failed ' + original));
      await expect(submit(service)).rejects.toThrow(/^视频模型无法读取参考图/);
      expect(upstream).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(log.mock.calls)).not.toContain('X-Tos-Signature');
    });

    test.each([
      ['The parameter content[1].video_url.url specified in the request is not valid: resource download failed', '视频'],
      ['content[1].image_url.url must be a public http(s) url; upload the file to /v1/uploads first', '图'],
      ['video_url: data:video/mp4;base64,secret', '视频'],
      ['audio_url: data:audio/mpeg;base64,secret', '音频'],
    ])('sanitizes rejected media references without retrying (%#)', async (message, label) => {
      const { service, upstream } = fixture();
      const log = jest.spyOn(Logger, 'error').mockImplementation(() => {});
      upstream.mockRejectedValue(new Error(message));
      await expect(submit(service)).rejects.toThrow(`视频模型无法读取参考${label}，请重新上传或更换素材后再试`);
      expect(upstream).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(log.mock.calls)).not.toContain('base64');
    });

    test.each([
      original.replace('86400', '600'),
      original.replace('86400', '1262'),
      original + '&X-Tos-Expires=86400',
      original.replace('volces.com', 'volces.com.example'),
      original.replace('X-Tos-Signature', 'Other'),
      local,
    ])('keeps local fallback for expired, short-lived or unsupported URL %#', async source => {
      const { service, upstream } = fixture(source);
      await submit(service);
      expect(upstream.mock.calls[0][1].images[0]).toBe(local);
      expect(JSON.stringify(upstream.mock.calls[0][1])).not.toContain('X-Tos-Signature');
    });
  });

  test('stops generation when the canvas membership check denies access', async () => {
    const { service, upstream, userBalanceService, lumaVideoService, canvasRepo, canvasAccess, lumaQueue } = setup();
    canvasRepo.findOne.mockResolvedValue({ canvasId: 'storyboard', userId: 8 });
    canvasAccess.requireCanvasMember.mockRejectedValue(new ForbiddenException('forbidden'));

    await expect(service.addLumaVideoQueue({ model: 'seedance-2.5', canvasId: 'storyboard' } as any,
      { user: { id: 7 }, query: {}, headers: {} } as any)).rejects.toBeInstanceOf(ForbiddenException);

    expect(canvasAccess.requireCanvasMember).toHaveBeenCalledWith(7, 'storyboard');
    expect(userBalanceService.prepareBillingOwner).not.toHaveBeenCalled();
    expect(userBalanceService.deductFromBalance).not.toHaveBeenCalled();
    expect(upstream).not.toHaveBeenCalled();
    expect(lumaVideoService.add).not.toHaveBeenCalled();
    expect(lumaQueue.add).not.toHaveBeenCalled();
  });

  test.each([false, true])('generates on an accessible canvas with the resolved payer (team=%s)', async sharedTeam => {
    const { service, upstream, userBalanceService, lumaVideoService, canvasRepo, canvasAccess, teamService } = setup();
    const canvas = { canvasId: 'storyboard', userId: 7, title: 'Story development', teamId: sharedTeam ? 12 : null, teamShareActive: Number(sharedTeam) };
    canvasRepo.findOne.mockResolvedValue(canvas);
    teamService.isTeamMember.mockResolvedValue(sharedTeam);
    teamService.getOwnerByCanvas.mockResolvedValue(8);
    const payer = sharedTeam ? 8 : 7;

    await service.addLumaVideoQueue({ model: 'seedance-2.5', mode: 'seedanceModel', user_prompt: '草稿预览', draft: true, seconds: 5, canvasId: canvas.canvasId } as any,
      { user: { id: 7 }, query: {}, headers: {} } as any);

    expect(canvasAccess.requireCanvasMember).toHaveBeenCalledWith(7, canvas.canvasId);
    expect(userBalanceService.prepareBillingOwner).toHaveBeenCalledWith(payer);
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(lumaVideoService.add).toHaveBeenCalledWith(expect.objectContaining({ canvasId: canvas.canvasId, userId: 7, modelsellOwnerUserId: payer }));
    expect(userBalanceService.deductFromBalance).toHaveBeenCalledWith(payer, 'mjDraw', 3, 3, expect.objectContaining({ details: expect.objectContaining({ canvasId: canvas.canvasId, canvasName: canvas.title }) }));
  });

  test.each([true, false])('renders a stored draft without repopulating any inherited upstream input (BYOK=%s)', async usesUserCredential => {
    const { service, upstream, globalConfigService, userBalanceService, lumaVideoService } = setup(usesUserCredential);
    const result = await service.addLumaVideoQueue({ mode: 'seedanceModel', model: 'doubao-seedance-2-5-260628', catalogModel: 'seedance-2.5', draft: false, draft_task_id: 'task_gateway_draft', resolution: '1080p', output_format: 'mov', watermark: false } as any, { user: { id: 7 }, query: {}, headers: {} } as any);
    expect(lumaVideoService.findSeedanceDraftTask).toHaveBeenCalledWith('task_gateway_draft', 7);
    expect(upstream).toHaveBeenCalledWith(globalConfigService, { model: 'doubao-seedance-2-5-260628', draft: false, draft_task_id: 'task_gateway_draft', resolution: '1080p', content: [{ type: 'draft_task', draft_task: { id: 'task_gateway_draft' } }], output_format: 'mov', watermark: false });
    expect(userBalanceService.deductFromBalance).toHaveBeenCalledWith(7, 'mjDraw', 12, 12, expect.anything());
    expect(result).toMatchObject({ user_prompt: '海边日落', aspect_ratio: '16:9', video_info: { draft: false, draft_task_id: 'task_gateway_draft', duration: 8, resolution: '1080p', catalogModel: 'seedance-2.5' } });
    const source = await lumaVideoService.findSeedanceDraftTask.mock.results[0].value;
    expect(result.video_info.draft_source_created_at).toBe(source.video_info.created_at);
  });

  test('persists a draft flag and charges for 480p before submitting a draft', async () => {
    const { service, upstream, userBalanceService, lumaVideoService } = setup();
    await service.addLumaVideoQueue({ mode: 'seedanceModel', model: 'seedance-2.5', user_prompt: '草稿预览', draft: true, seconds: 5 } as any, { user: { id: 7 }, query: {}, headers: {} } as any);
    expect(upstream.mock.calls[0][1]).toMatchObject({ draft: true, resolution: '480p' });
    expect(lumaVideoService.add).toHaveBeenCalledWith(expect.objectContaining({ video_info: expect.objectContaining({ draft: true, resolution: '480p', duration: 5, seedance_account_context: { ownerUserId: 7, baseUrl: 'https://modelsell.cc' } }) }));
    expect(userBalanceService.deductFromBalance).toHaveBeenCalledWith(7, 'mjDraw', 3, 3, expect.anything());
  });

  test('rejects draft creation on legacy 1.0 before validating balance or submitting', async () => {
    const { service, upstream, userBalanceService } = setup();
    const model = 'doubao-seedance-1-0-pro-250528';
    (service as any).modelDisplayConfigService.findEnabledModel.mockResolvedValue({ model, capabilities: { runtimeMode: 'seedanceModel', runtimeModel: model } });
    await expect(service.addLumaVideoQueue({ mode: 'seedanceModel', model, user_prompt: '预览', draft: true } as any, { user: { id: 7 }, query: {}, headers: {} } as any)).rejects.toThrow('仅支持 Seedance 2.5');
    expect(upstream).not.toHaveBeenCalled();
    expect(userBalanceService.validateBalanceForUser).not.toHaveBeenCalled();
  });

  test.each(['missing', 'other_user', 'pending', 'not_draft', 'expired', 'other_account', 'other_model'])('rejects %s source before balance validation or upstream creation', async failure => {
    const { service, upstream, userBalanceService, lumaVideoService } = setup();
    const source = await lumaVideoService.findSeedanceDraftTask();
    if (failure === 'other_user') source.userId = 8;
    if (failure === 'pending') source.status = 'processing';
    if (failure === 'not_draft') source.video_info.draft = false;
    if (failure === 'expired') source.video_info.created_at = new Date(Date.now() - 8 * 86400000).toISOString();
    if (failure === 'other_account') source.modelsellOwnerUserId = 8;
    if (failure === 'other_model') source.model = 'dreamina-seedance-2-5-260628';
    lumaVideoService.findSeedanceDraftTask.mockResolvedValue(failure === 'missing' ? null : source);
    await expect(service.addLumaVideoQueue({ mode: 'seedanceModel', model: 'seedance-2.5', draft_task_id: 'task_gateway_draft', resolution: '1080p' } as any, { user: { id: 7 }, query: {}, headers: {} } as any)).rejects.toThrow('Seedance 2.5');
    expect(userBalanceService.validateBalanceForUser).not.toHaveBeenCalled();
    expect(upstream).not.toHaveBeenCalled();
    expect(userBalanceService.deductFromBalance).not.toHaveBeenCalled();
  });

  test.each([true, false])('uses 2.x pricing and forwards all new options (BYOK=%s)', async usesUserCredential => {
    const { service, upstream, globalConfigService, userBalanceService, lumaVideoService } = setup(usesUserCredential);
    const references = Array.from({ length: 4 }, (_, i) => `https://example.com/ref-${i}.mp4`);
    const body = { model: 'seedance-2.5', catalogModel: 'seedance-2.5', mode: 'lumaOther', user_prompt: '向后延长视频', aspect_ratio: 'adaptive', seconds: 30,
      reference_video_urls: references, omni_reference_task_type: 'extend', output_format: 'mov', return_last_frame: true, tools: [{ type: 'web_search' }] };
    const result = await service.addLumaVideoQueue(body as any, { user: { id: 7 }, query: {}, headers: {} } as any);
    expect(upstream).toHaveBeenCalledWith(globalConfigService, expect.objectContaining({ model: 'doubao-seedance-2-5-260628', duration: 30, reference_video_urls: references, omni_reference_task_type: 'extend', output_format: 'mov', return_last_frame: true, tools: [{ type: 'web_search' }] }));
    expect(result).toMatchObject({ model: 'doubao-seedance-2-5-260628', mode: 'seedanceModel', jobId: 'job-25' });
    expect(globalConfigService.getConfigs).toHaveBeenCalledWith(['seedance20Price_30_720p']);
    expect(globalConfigService.getConfigs.mock.calls.flat(2).some(key => String(key).startsWith('seedanceProPrice'))).toBe(false);
    expect(userBalanceService.deductFromBalance).toHaveBeenCalledWith(7, 'mjDraw', 8, 8, expect.anything());
    expect(lumaVideoService.add).toHaveBeenCalledWith(expect.objectContaining({ modelsellOwnerUserId: usesUserCredential ? 7 : null }));
  });

  test('allows an image-only request and defaults its runtime fields', async () => {
    const { service, upstream, globalConfigService } = setup();
    const body = { model: 'seedance-2.5', catalogModel: 'seedance-2.5', mode: 'seedanceModel', user_prompt: '', aspect_ratio: 'adaptive', image_url: 'https://example.com/input.png' };
    await service.addLumaVideoQueue(body as any, { user: { id: 7 }, query: {}, headers: {} } as any);
    expect(upstream).toHaveBeenCalledWith(globalConfigService, expect.objectContaining({ prompt: '', duration: -1, resolution: '720p', images: ['https://example.com/input.png'] }));
  });

  test('rejects invalid edit constraints before creating an upstream task or charging', async () => {
    const { service, upstream, userBalanceService } = setup();
    const body = { model: 'seedance-2.5', mode: 'seedanceModel', user_prompt: '编辑视频', aspect_ratio: '16:9', seconds: 5, omni_reference_task_type: 'edit', reference_video_urls: ['https://example.com/ref.mp4'] };
    await expect(service.addLumaVideoQueue(body as any, { user: { id: 7 }, query: {}, headers: {} } as any)).rejects.toThrow('adaptive');
    expect(upstream).not.toHaveBeenCalled();
    expect(userBalanceService.deductFromBalance).not.toHaveBeenCalled();
  });

  test.each([
    ['doubao-seedance-2-0-260128', 1, '720p', '4–15'],
    ['doubao-seedance-2-0-fast-260128', 5, '1080p', '480p、720p'],
    ['doubao-seedance-2-0-mini-260615', 5, '4k', '480p、720p'],
  ])('rejects unsupported parameters before balance validation for %s', async (model, seconds, resolution, error) => {
    const { service, upstream, userBalanceService } = setup();
    (service as any).modelDisplayConfigService.findEnabledModel.mockResolvedValue({ model, capabilities: { runtimeMode: 'seedanceModel', runtimeModel: model } });
    const body = { model, mode: 'seedanceModel', user_prompt: '海边日落', seconds, resolution };
    await expect(service.addLumaVideoQueue(body as any, { user: { id: 7 }, query: {}, headers: {} } as any)).rejects.toThrow(error);
    expect(upstream).not.toHaveBeenCalled();
    expect(userBalanceService.validateBalanceForUser).not.toHaveBeenCalled();
    expect(userBalanceService.deductFromBalance).not.toHaveBeenCalled();
  });

  test('preserves 2.0 multi-audio references from the generic panel without requiring the legacy advanced flag', async () => {
    const { service, upstream } = setup();
    const model = 'doubao-seedance-2-0-260128';
    (service as any).modelDisplayConfigService.findEnabledModel.mockResolvedValue({ model, capabilities: { runtimeMode: 'seedanceModel', runtimeModel: model } });
    const audios = [1, 2, 3].map(i => `https://example.com/${i}.wav`);
    await service.addLumaVideoQueue({ model, mode: 'seedanceModel', user_prompt: '音画协同', images: ['https://example.com/ref.png'], reference_audio_urls: audios } as any, { user: { id: 7 }, query: {}, headers: {} } as any);
    expect(upstream).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ reference_audio_urls: audios }));
  });

  test.each(['doubao-seedance-2-0-260128', 'doubao-seedance-2-5-260628'])('ignores persisted asset-library flags for %s', async model => {
    const { service, upstream } = setup();
    (service as any).modelDisplayConfigService.findEnabledModel.mockResolvedValue({ model, capabilities: { runtimeMode: 'seedanceModel', runtimeModel: model } });
    await service.addLumaVideoQueue({ model, mode: 'seedanceModel', user_prompt: '参考图片', images: ['https://example.com/ref.png'], use_real_person: true } as any, { user: { id: 7 }, query: {}, headers: {} } as any);
    expect(upstream.mock.calls[0][1]).toMatchObject({ images: ['https://example.com/ref.png'] });
    expect(upstream.mock.calls[0][1]).not.toHaveProperty('use_real_person');
  });
});
