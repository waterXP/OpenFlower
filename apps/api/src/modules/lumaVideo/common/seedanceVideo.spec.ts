import * as requestModule from '@/common/utils/baseRequest';
import Utils from './utils';

describe('Seedance video requests', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('submits a native draft-to-final request with no inherited defaults after repeated normalization', async () => {
    const request = jest.spyOn(requestModule, 'baseRequest').mockResolvedValue({ id: 'task_gateway_final', created_at: 1791244800 } as any);
    const globalConfig = { getConfigs: jest.fn(async ([key]: string[]) => key === 'seedanceUrl' ? 'https://modelsell.cc' : 'test-token') } as any;
    const result = await Utils.seedanceCreateVideo(globalConfig, { model: 'doubao-seedance-2-5-260628', draft_task_id: 'task_gateway_draft', draft: false, resolution: '1080p', return_last_frame: true, watermark: false });
    expect(request.mock.calls[0][0]).toMatchObject({ url: 'https://modelsell.cc/api/v3/contents/generations/tasks', data: { model: 'doubao-seedance-2-5-260628', content: [{ type: 'draft_task', draft_task: { id: 'task_gateway_draft' } }], draft: false, resolution: '1080p', return_last_frame: true, watermark: false } });
    expect(Object.keys((request.mock.calls[0][0] as any).data).sort()).toEqual(['model', 'content', 'draft', 'resolution', 'return_last_frame', 'watermark'].sort());
    expect(result.created_at).toBe('2026-10-06T00:00:00.000Z');
  });

  it('retains original gateway creation time and draft fields while polling', async () => {
    jest.spyOn(requestModule, 'baseRequest').mockResolvedValue({ id: 'task_gateway_draft', status: 'succeeded', created_at: 1791244800, draft: true, resolution: '480p', content: { video_url: 'https://example.com/draft.mp4' } } as any);
    const globalConfig = { getConfigs: jest.fn(async ([key]: string[]) => key === 'seedanceUrl' ? 'https://modelsell.cc' : 'test-token') } as any;
    await expect(Utils.seedanceGetVideoTaskInfo(globalConfig, 'task_gateway_draft')).resolves.toMatchObject({ draft: true, resolution: '480p', created_at: '2026-10-06T00:00:00.000Z', state: 'completed' });
  });

  it('submits Seedance 2.5 native roles and full reference arrays through the native endpoint', async () => {
    const request = jest.spyOn(requestModule, 'baseRequest').mockResolvedValue({ id: 'task-25' } as any);
    const globalConfig = { getConfigs: jest.fn(async ([key]: string[]) => key === 'seedanceUrl' ? 'https://www.modelsell.com' : 'test-token') } as any;
    const referenceVideos = Array.from({ length: 4 }, (_, index) => `https://example.com/${index}.mp4`);
    const referenceAudios = Array.from({ length: 4 }, (_, index) => `https://example.com/${index}.wav`);
    await Utils.seedanceCreateVideo(globalConfig, {
      model: 'doubao-seedance-2-5-260628', prompt: '参考这些素材创作', duration: 30, ratio: 'adaptive',
      reference_video_urls: referenceVideos, reference_audio_urls: referenceAudios,
      output_format: 'mov', return_last_frame: true, tools: [{ type: 'web_search' }], generate_audio: false,
    });
    const payload = (request.mock.calls[0][0] as any).data;
    expect(payload).toMatchObject({ model: 'doubao-seedance-2-5-260628', duration: 30, resolution: '720p', ratio: 'adaptive', omni_reference_task_type: 'auto', output_format: 'mov', return_last_frame: true, tools: [{ type: 'web_search' }], generate_audio: false });
    expect(payload.content.filter(item => item.type === 'video_url').map(item => item.video_url.url)).toEqual(referenceVideos);
    expect(payload.content.filter(item => item.type === 'audio_url').map(item => item.audio_url.url)).toEqual(referenceAudios);
    expect((request.mock.calls[0][0] as any).url).toBe('https://www.modelsell.com/api/v3/contents/generations/tasks');
  });

  it('normalizes native Seedance 2.5 output, last frame, format and search usage', async () => {
    jest.spyOn(requestModule, 'baseRequest').mockResolvedValue({
      id: 'task-25', status: 'succeeded', content: { video_url: 'https://example.com/video.mov', last_frame_url: 'https://example.com/last.png' },
      output_format: 'mov', usage: { total_tokens: 100, tool_usage: { web_search: 1 } },
    } as any);
    const globalConfig = { getConfigs: jest.fn(async ([key]: string[]) => key === 'seedanceUrl' ? 'https://www.modelsell.com' : 'test-token') } as any;
    const result = await Utils.seedanceGetVideoTaskInfo(globalConfig, 'task-25', 'doubao-seedance-2-5-260628');
    expect(result).toMatchObject({ state: 'completed', video: { url: 'https://example.com/video.mov', thumbnail: 'https://example.com/last.png' }, last_frame_url: 'https://example.com/last.png', output_format: 'mov', usage: { tool_usage: { web_search: 1 } } });
  });

  it('normalizes direct Service Inference outputs and actual generation metadata', async () => {
    jest.spyOn(requestModule, 'baseRequest').mockResolvedValue({
      id: 'service-inference-25', status: 'completed', outputs: ['https://example.com/result.mov'],
      metadata: { last_frame_url: 'https://example.com/last.png', duration: 24, resolution: '1080p', ratio: '16:9', output_format: 'mov' },
    } as any);
    const globalConfig = { getConfigs: jest.fn(async ([key]: string[]) => key === 'seedanceUrl' ? 'https://www.modelsell.com' : 'test-token') } as any;
    await expect(Utils.seedanceGetVideoTaskInfo(globalConfig, 'service-inference-25')).resolves.toMatchObject({
      state: 'completed', video: { url: 'https://example.com/result.mov' }, last_frame_url: 'https://example.com/last.png',
      duration: 24, resolution: '1080p', ratio: '16:9', output_format: 'mov',
    });
  });

  it.each(['direct', 'generic'])('preserves nested Service Inference last frame and split usage (%s)', async shape => {
    const task = {
      id: 'service-nested-25', status: 'completed', outputs: ['https://example.com/result.mov'],
      usage: { total_tokens: 100, tool_usage: { provider_metric: 2 } },
      metadata: { content: { last_frame_url: 'https://example.com/last.png' }, usage: { completion_tokens: 100, tool_usage: { web_search: 0 } } },
    };
    jest.spyOn(requestModule, 'baseRequest').mockResolvedValue(shape === 'direct' ? task : { code: 'success', data: { task_id: 'service-nested-25', status: 'SUCCESS', data: { task } } } as any);
    const globalConfig = { getConfigs: jest.fn(async ([key]: string[]) => key === 'seedanceUrl' ? 'https://www.modelsell.com' : 'test-token') } as any;
    await expect(Utils.seedanceGetVideoTaskInfo(globalConfig, 'service-nested-25')).resolves.toMatchObject({
      state: 'completed', last_frame_url: 'https://example.com/last.png', video: { thumbnail: 'https://example.com/last.png' },
      usage: { total_tokens: 100, completion_tokens: 100, tool_usage: { web_search: 0, provider_metric: 2 } },
    });
  });

  it('reads a direct video_url and retains native metadata and error codes', async () => {
    const request = jest.spyOn(requestModule, 'baseRequest').mockResolvedValueOnce({
      id: 'direct-25', status: 'succeeded', video_url: 'https://example.com/direct.mp4', duration: 9, resolution: '720p', ratio: 'adaptive', output_format: 'mp4',
    } as any).mockResolvedValueOnce({
      id: 'failed-25', status: 'failed', error: { code: 'InvalidParameter.TaskTypeMismatch', message: 'Task type mismatch' },
    } as any);
    const globalConfig = { getConfigs: jest.fn(async ([key]: string[]) => key === 'seedanceUrl' ? 'https://www.modelsell.com' : 'test-token') } as any;
    await expect(Utils.seedanceGetVideoTaskInfo(globalConfig, 'direct-25')).resolves.toMatchObject({
      state: 'completed', video: { url: 'https://example.com/direct.mp4' }, duration: 9, resolution: '720p', ratio: 'adaptive', output_format: 'mp4',
    });
    await expect(Utils.seedanceGetVideoTaskInfo(globalConfig, 'failed-25')).resolves.toMatchObject({
      state: 'failed', fail_reason: 'Task type mismatch', error: { code: 'InvalidParameter.TaskTypeMismatch', message: 'Task type mismatch' },
    });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('treats an expired task as a terminal failure', async () => {
    jest.spyOn(requestModule, 'baseRequest').mockResolvedValue({ id: 'task-25', status: 'expired', error: { message: '任务超时' } } as any);
    const globalConfig = { getConfigs: jest.fn(async ([key]: string[]) => key === 'seedanceUrl' ? 'https://www.modelsell.com' : 'test-token') } as any;
    await expect(Utils.seedanceGetVideoTaskInfo(globalConfig, 'task-25')).resolves.toMatchObject({ state: 'failed', fail_reason: '任务超时' });
  });

  it('passes the configured Mini model name through to Modelsell', async () => {
    const request = jest.spyOn(requestModule, 'baseRequest').mockResolvedValue({ id: 'task-mini-1' } as any);
    const globalConfig = {
      getConfigs: jest.fn(async ([key]: string[]) => {
        if (key === 'seedanceUrl') return 'https://www.modelsell.com';
        if (key === 'seedanceToken') return 'sk-user';
        return null;
      }),
    } as any;

    await Utils.seedanceCreateVideo(globalConfig, {
      prompt: '海边日落',
      model: 'doubao-seedance-2-0-mini-260615',
      duration: 5,
      resolution: '720p',
      ratio: '16:9',
      watermark: true,
    });

    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      url: 'https://www.modelsell.com/api/v3/contents/generations/tasks',
      method: 'POST',
      data: expect.objectContaining({
        model: 'doubao-seedance-2-0-mini-260615',
        content: [{ type: 'text', text: '海边日落' }],
        duration: 5,
        resolution: '720p',
        ratio: '16:9',
        watermark: true,
      }),
      headers: expect.objectContaining({ Authorization: 'Bearer sk-user' }),
    }));
  });

  it('maps image, video, audio, and generation options to the native request shape', async () => {
    const request = jest.spyOn(requestModule, 'baseRequest').mockResolvedValue({ task_id: 'task-generic-create-1' } as any);
    const globalConfig = {
      getConfigs: jest.fn(async ([key]: string[]) => {
        if (key === 'seedanceUrl') return 'https://www.modelsell.com';
        if (key === 'seedanceToken') return 'sk-user';
        return null;
      }),
    } as any;

    await Utils.seedanceCreateVideo(globalConfig, {
      prompt: '全模态视频',
      model: 'dreamina-seedance-2-0-fast-ep',
      duration: 5,
      resolution: '720p',
      ratio: '16:9',
      images: ['https://example.com/a.jpg', 'https://example.com/b.jpg'],
      reference_video_urls: ['https://example.com/reference.mp4'],
      reference_audio_urls: ['https://example.com/reference.mp3'],
      generate_audio: true,
      watermark: false,
    });

    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      url: 'https://www.modelsell.com/api/v3/contents/generations/tasks',
      method: 'POST',
      data: {
        model: 'dreamina-seedance-2-0-fast-ep',
        content: [
          { type: 'text', text: '全模态视频' },
          { type: 'image_url', image_url: { url: 'https://example.com/a.jpg' }, role: 'reference_image' },
          { type: 'image_url', image_url: { url: 'https://example.com/b.jpg' }, role: 'reference_image' },
          { type: 'video_url', video_url: { url: 'https://example.com/reference.mp4' }, role: 'reference_video' },
          { type: 'audio_url', audio_url: { url: 'https://example.com/reference.mp3' }, role: 'reference_audio' },
        ],
        duration: 5,
        resolution: '720p',
        ratio: '16:9',
        generate_audio: true,
        watermark: false,
      },
    }));
  });

  it.each(['doubao-seedance-2-0-fast-260128', 'doubao-seedance-2-0-mini-260615'])('rejects unsupported 1080p before submitting %s', async model => {
    const request = jest.spyOn(requestModule, 'baseRequest');
    await expect(Utils.seedanceCreateVideo({} as any, { model, prompt: '海边日落', resolution: '1080p' })).rejects.toThrow('480p、720p');
    expect(request).not.toHaveBeenCalled();
  });

  it('preserves all 2.0 video/audio references and avoids a duplicate Bearer prefix or URL slash', async () => {
    const request = jest.spyOn(requestModule, 'baseRequest').mockResolvedValue({ id: 'public-id', task_id: 'legacy-id' } as any);
    const globalConfig = { getConfigs: jest.fn(async ([key]: string[]) => key === 'seedanceUrl' ? 'https://modelsell.cc/' : 'Bearer test-token') } as any;
    const videos = [1, 2, 3].map(i => `https://example.com/${i}.mp4`);
    const audios = [1, 2, 3].map(i => `https://example.com/${i}.wav`);
    const result = await Utils.seedanceCreateVideo(globalConfig, { model: 'starvideo2.0-fast', prompt: '参考素材创作', reference_video_urls: videos, reference_audio_urls: audios });
    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      url: 'https://modelsell.cc/api/v3/contents/generations/tasks', headers: expect.objectContaining({ Authorization: 'Bearer test-token' }),
      data: expect.objectContaining({ model: 'doubao-seedance-2-0-fast-260128', content: [
        { type: 'text', text: '参考素材创作' },
        ...videos.map(url => ({ type: 'video_url', video_url: { url }, role: 'reference_video' })),
        ...audios.map(url => ({ type: 'audio_url', audio_url: { url }, role: 'reference_audio' })),
      ] }),
    }));
    expect(result.id).toBe('public-id');
  });

  it('preserves 2.0 first/last frame roles in content', async () => {
    const request = jest.spyOn(requestModule, 'baseRequest').mockResolvedValue({ id: 'frame-task' } as any);
    const globalConfig = { getConfigs: jest.fn(async ([key]: string[]) => key === 'seedanceUrl' ? 'https://modelsell.cc' : 'test-token') } as any;
    await Utils.seedanceCreateVideo(globalConfig, { model: 'doubao-seedance-2-0-260128', prompt: '衔接首尾帧', ratio: '16:9', head_image: 'https://example.com/first.png', tail_image: 'https://example.com/last.png' });
    const payload = (request.mock.calls[0][0] as any).data;
    expect(payload.content).toEqual([
      { type: 'text', text: '衔接首尾帧' },
      { type: 'image_url', image_url: { url: 'https://example.com/first.png' }, role: 'first_frame' },
      { type: 'image_url', image_url: { url: 'https://example.com/last.png' }, role: 'last_frame' },
    ]);
    expect(payload.images).toBeUndefined();
  });

  it('reads the Ark snapshot in the compatibility envelope and keeps the public task ID', async () => {
    jest.spyOn(requestModule, 'baseRequest').mockResolvedValue({ code: 'success', data: {
      id: 'public-task', status: 'SUCCESS', result_url: 'https://example.com/result.mp4',
      data: { id: 'provider-task', status: 'succeeded', content: { last_frame_url: 'https://example.com/last.png' }, usage: { total_tokens: 100 } },
    } } as any);
    const globalConfig = { getConfigs: jest.fn(async ([key]: string[]) => key === 'seedanceUrl' ? 'https://modelsell.cc' : 'test-token') } as any;
    await expect(Utils.seedanceGetVideoTaskInfo(globalConfig, 'public-task')).resolves.toMatchObject({ id: 'public-task', state: 'completed', last_frame_url: 'https://example.com/last.png', usage: { total_tokens: 100 } });
  });

  it('normalizes a completed generic Modelsell video response', async () => {
    const request = jest.spyOn(requestModule, 'baseRequest').mockResolvedValue({
      code: 'success',
      data: {
        task_id: 'task-generic-1',
        status: 'SUCCESS',
        progress: '100%',
        result_url: 'https://cdn.example.com/result.mp4',
        data: {
          task: {
            id: 'provider-task-1',
            status: 'completed',
            outputs: ['https://cdn.example.com/result.mp4'],
            usage: { completion_tokens: 108900, total_tokens: 108900 },
          },
        },
      },
    } as any);
    const globalConfig = {
      getConfigs: jest.fn(async ([key]: string[]) => {
        if (key === 'seedanceUrl') return 'https://www.modelsell.com';
        if (key === 'seedanceToken') return 'sk-user';
        return null;
      }),
    } as any;

    const result = await Utils.seedanceGetVideoTaskInfo(globalConfig, 'task-generic-1', 'dreamina-seedance-2-0-fast-ep');

    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      url: 'https://www.modelsell.com/api/v3/contents/generations/tasks/task-generic-1',
      method: 'GET',
      headers: expect.objectContaining({ Authorization: 'Bearer sk-user' }),
    }));
    expect(result).toEqual(expect.objectContaining({
      id: 'task-generic-1',
      state: 'completed',
      progress: '100%',
      video: expect.objectContaining({ url: 'https://cdn.example.com/result.mp4' }),
      usage: { completion_tokens: 108900, total_tokens: 108900 },
    }));
  });

  it('reads the documented video URL from metadata.url', async () => {
    jest.spyOn(requestModule, 'baseRequest').mockResolvedValue({
      id: 'task-documented-1',
      task_id: 'task-documented-1',
      status: 'succeeded',
      metadata: { url: 'https://cdn.example.com/documented-result.mp4' },
    } as any);
    const globalConfig = {
      getConfigs: jest.fn(async ([key]: string[]) => {
        if (key === 'seedanceUrl') return 'https://www.modelsell.com';
        if (key === 'seedanceToken') return 'sk-user';
        return null;
      }),
    } as any;

    const result = await Utils.seedanceGetVideoTaskInfo(globalConfig, 'task-documented-1');

    expect(result.state).toBe('completed');
    expect(result.video?.url).toBe('https://cdn.example.com/documented-result.mp4');
  });

  it.each(['doubao-seedance-2-0-260128', 'dreamina-seedance-2-0-fast-260128', 'doubao-seedance-2-5-260628'])(
    'sends public URLs directly even if an old client enables asset uploads (%s)', async model => {
      const request = jest.spyOn(requestModule, 'baseRequest').mockResolvedValue({ id: 'native-task' } as any);
      const globalConfig = { getConfigs: jest.fn(async ([key]: string[]) => key === 'seedanceUrl' ? 'https://modelsell.cc/' : 'Bearer test-token') } as any;
      const content = [
        { type: 'text' as const, text: '参考素材创作' },
        { type: 'image_url' as const, image_url: { url: 'https://example.com/image.png' }, role: 'reference_image' as const },
        { type: 'video_url' as const, video_url: { url: 'https://example.com/video.mp4' }, role: 'reference_video' as const },
        { type: 'audio_url' as const, audio_url: { url: 'https://example.com/audio.wav' }, role: 'reference_audio' as const },
      ];
      await Utils.seedanceCreateVideo(globalConfig, { model, prompt: '', content, use_real_person: true });
      expect(request).toHaveBeenCalledTimes(1);
      const call = request.mock.calls[0][0] as any;
      expect(call).toMatchObject({ url: 'https://modelsell.cc/api/v3/contents/generations/tasks', method: 'POST', data: { model, content } });
      for (const key of ['metadata', 'prompt', 'size', 'image', 'images', 'use_real_person']) expect(call.data).not.toHaveProperty(key);
    },
  );

  it('keeps legacy model frames and audio URLs in native content without an asset upload', async () => {
    const request = jest.spyOn(requestModule, 'baseRequest').mockResolvedValue({ id: 'legacy-native-task' } as any);
    const globalConfig = { getConfigs: jest.fn(async ([key]: string[]) => key === 'seedanceUrl' ? 'https://modelsell.cc' : 'test-token') } as any;
    await Utils.seedanceCreateVideo(globalConfig, {
      model: 'doubao-seedance-1-0-pro-250528', prompt: '衔接首尾帧', use_real_person: true,
      head_image: 'https://example.com/head.png', tail_image: 'https://example.com/tail.png', audio_url: 'https://example.com/audio.wav',
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect((request.mock.calls[0][0] as any).data.content).toEqual([
      { type: 'text', text: '衔接首尾帧' },
      { type: 'image_url', image_url: { url: 'https://example.com/head.png' }, role: 'first_frame' },
      { type: 'image_url', image_url: { url: 'https://example.com/tail.png' }, role: 'last_frame' },
      { type: 'audio_url', audio_url: { url: 'https://example.com/audio.wav' }, role: 'reference_audio' },
    ]);
  });

  it('queries the native task endpoint with an encoded task ID', async () => {
    const request = jest.spyOn(requestModule, 'baseRequest').mockResolvedValue({ id: 'task/id', status: 'running' } as any);
    const globalConfig = { getConfigs: jest.fn(async ([key]: string[]) => key === 'seedanceUrl' ? 'https://modelsell.cc/' : 'test-token') } as any;
    await Utils.seedanceGetVideoTaskInfo(globalConfig, 'task/id');
    expect(request).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://modelsell.cc/api/v3/contents/generations/tasks/task%2Fid', method: 'GET' }));
  });
});

it('uses KM Media fields and reads wrapped Seedance submission and completion', async () => {
  const { kmMediaContext } = await import('../../auth/km-models');
  const model = 'doubao-seedance-2-5-260628';
  const wrap = (data: any) => ({ output: [{ content: [{ text: JSON.stringify(data) }] }] });
  const post = jest.spyOn(requestModule, 'baseRequest')
    .mockResolvedValueOnce(wrap({ id: 'task-1' }))
    .mockResolvedValueOnce(wrap({ status: 'succeeded', output: { videoUrl: 'https://fixture.invalid/clip' } }));
  const config = { getConfigs: async ([key]) => key === 'seedanceUrl' ? 'https://fixture.invalid' : 'fixture' } as any;
  try {
    await kmMediaContext.run({ km: { upstream: model } } as any, async () => {
      const task = await Utils.seedanceCreateVideo(config, { model, prompt: 'test', resolution: '480p' });
      expect(task.id).toBe('task-1');
      expect(post.mock.calls[0][0].data).toEqual({ model, content: [{ type: 'text', text: 'test' }], resolution: '720p',
        duration: 4, ratio: 'adaptive', generate_audio: true, watermark: false });
      const result = await Utils.seedanceGetVideoTaskInfo(config, task.id, model);
      expect(result).toMatchObject({ state: 'completed', video: { url: 'https://fixture.invalid/clip' } });
    });
  } finally { post.mockRestore(); }
});
