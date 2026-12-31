import axios from 'axios';
import { Readable } from 'stream';
import { AudioModelService } from './audioModel.service';
import { getAudioModelDescriptor } from './audioModelCatalog';
import * as provider from './audioProvider.client';

jest.mock('axios');

function setup(modelName: string, mode = 'tts', price = 2) {
  const descriptor = getAudioModelDescriptor(modelName, mode);
  const models: any = { findOne: jest.fn().mockResolvedValue({ ...descriptor, price, visible: 1, enabled: 1 }), find: jest.fn().mockResolvedValue([{ ...descriptor, id: 1, price, visible: 1, enabled: 0, disabledReason: 'not bound' }]) };
  const rows: any[] = [], voiceRows: any[] = [];
  const generations: any = {
    save: jest.fn(async (row: any) => { const saved = { ...row, id: rows.length + 1 }; rows.push(saved); return saved; }),
    update: jest.fn(async (id: number | object, patch: any) => { const where: any = typeof id === 'number' ? { id } : id; const row = rows.find(row => Object.entries(where).every(([key, value]) => row[key] === value)); if (!row) return { affected: 0 }; Object.assign(row, patch); return { affected: 1 }; }),
    findOne: jest.fn(async ({ where }: any) => rows.find(row => Object.entries(where).every(([key, value]) => row[key] === value))),
    findAndCount: jest.fn(async ({ where, skip, take }: any) => {
      const matching = rows.filter(row => row.userId === where.userId && (typeof where.mode === 'string' ? row.mode === where.mode : where.mode.value.includes(row.mode))).sort((a, b) => b.id - a.id);
      return [matching.slice(skip, skip + take), matching.length];
    }),
    delete: jest.fn().mockResolvedValue({ affected: 1 }),
  };
  const voices: any = {
    save: jest.fn(async (row: any) => { const saved = { ...row, id: voiceRows.length + 1 }; voiceRows.push(saved); return saved; }),
    update: jest.fn(async (id: number, patch: any) => { Object.assign(voiceRows.find(row => row.id === id) || {}, patch); return { affected: 1 }; }),
    findOne: jest.fn(async ({ where }: any) => voiceRows.find(row => Object.entries(where).every(([key, value]) => row[key] === value))),
    find: jest.fn(async ({ where }: any) => voiceRows.filter(row => (Array.isArray(where) ? where : [where]).some(condition => Object.entries(condition).every(([key, value]) => row[key] === value)))),
    delete: jest.fn().mockResolvedValue({ affected: 1 }),
  };
  const config: any = { getConfigs: jest.fn(async (keys: string[]) => keys.length === 1 ? 'mjDraw' : { audioApiBaseUrl: 'https://modelsell.example', audioApiKey: 'platform-key' }) };
  const upload: any = { uploadBufferByConfiguredStorage: jest.fn().mockResolvedValue({ url: 'https://cdn.example/stored.wav' }) };
  const balance: any = { validateBalanceForUser: jest.fn(), deductFromBalance: jest.fn(), refundByRelatedId: jest.fn() };
  const settlement: any = { charge: jest.fn().mockResolvedValue(1), refundFailed: jest.fn() };
  const service = new AudioModelService(models, generations, config, upload, balance, voices, settlement);
  return { service, models, generations, voices, rows, voiceRows, config, upload, balance, settlement };
}
const req: any = { user: { id: 7 }, modelsellCredential: { credentialId: 31, baseUrl: 'https://modelsell.example', apiKey: 'user-key' } };

describe('audio native workflow, ownership and settlement', () => {
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => jest.restoreAllMocks());
  it('defaults to audio history while preserving pagination, ownership and private metadata cleaning', async () => {
    const { service, rows, generations } = setup('mimo-v2.5-tts');
    rows.push({ id: 4, userId: 7, mode: 'music' }, { id: 3, userId: 9, mode: 'tts' }, { id: 2, userId: 7, mode: 'asr', requestMetadata: { credentialScope: 'private', charged: true, billingRelatedId: 'audio_2', language: 'zh' } }, { id: 1, userId: 7, mode: 'tts', requestMetadata: { credentialScope: 'private', charged: true, refundPending: true, text: 'hello' } });
    const history = await service.generations(req, 2, 1);
    expect(history.count).toBe(2); expect(history.rows.map(row => row.id)).toEqual([1]); expect(history.rows[0].requestMetadata).toEqual({ text: 'hello' });
    const query = generations.findAndCount.mock.calls[0][0];
    expect(query).toEqual(expect.objectContaining({ where: { userId: 7, mode: expect.anything() }, skip: 1, take: 1, order: { id: 'DESC' } })); expect(query.where.mode.value).toEqual(['tts', 'asr', 'voice_clone', 'voice_design', 'audio_chat', 'recording']);
  });
  it.each(['music', 'tts', 'asr', 'voice_clone', 'voice_design', 'audio_chat', 'recording'])('returns only the owner records for an explicit history mode (%s)', async mode => {
    const { service, rows, generations } = setup('mimo-v2.5-tts');
    rows.push({ id: 3, userId: 7, mode: 'unrelated' }, { id: 2, userId: 9, mode }, { id: 1, userId: 7, mode, requestMetadata: { credentialScope: 'private', price: 2 } });
    const history = await service.generations(req, 1, 20, mode);
    expect(history.count).toBe(1); expect(history.rows.map(row => row.id)).toEqual([1]); expect(history.rows[0].requestMetadata).toEqual({ price: 2 }); expect(generations.findAndCount).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 7, mode } }));
  });
  it('rejects unknown history modes before querying records', async () => {
    const { service, generations } = setup('mimo-v2.5-tts');
    await expect(service.generations(req, 1, 20, 'invalid')).rejects.toEqual(expect.objectContaining({ status: 400 })); expect(generations.findAndCount).not.toHaveBeenCalled();
  });
  it.each([
    { status: 1, requestMetadata: { charged: true, billingRelatedId: 'audio_1' } },
    { status: 3, requestMetadata: { charged: true, billingRelatedId: 'audio_1', refundPending: true } },
  ])('retains task and refund recovery records before settlement ($status)', async row => {
    const { service, rows, generations } = setup('mimo-v2.5-tts'); rows.push({ ...row, id: 1, userId: 7 });
    await expect(service.deleteGeneration(req, 1)).rejects.toThrow('结算后再删除'); expect(generations.delete).not.toHaveBeenCalled();
  });
  it('allows terminal settled deletion with atomic pending-refund and status conditions', async () => {
    const { service, rows, generations } = setup('mimo-v2.5-tts'); rows.push({ id: 1, userId: 7, status: 3, requestMetadata: { charged: true, refundPending: false, refunded: true } });
    await expect(service.deleteGeneration(req, 1)).resolves.toBe('音频记录删除成功');
    const where = generations.delete.mock.calls[0][0]; expect(where.status.value).toEqual([2, 3]); expect(where.requestMetadata.type).toBe('raw'); expect(where.requestMetadata.getSql('requestMetadata')).toContain("JSON_UNQUOTE(JSON_EXTRACT(requestMetadata, '$.refundPending')) <> 'true'");
  });
  it('includes visible unavailable models with the exact disabled reason', async () => {
    const { service, models } = setup('qwen3-tts-flash'); const listed = await service.list();
    expect(models.find).toHaveBeenCalledWith(expect.objectContaining({ where: { visible: 1 } })); expect(listed[0].enabled).toBe(0); expect(listed[0].disabledReason).toBe('not bound');
  });
  it('scope changes on key rotation and endpoint changes without storing the API key', async () => {
    const { service } = setup('qwen3-tts-flash');
    const first = await service.resolveProviderCredential(req);
    const rotated = await service.resolveProviderCredential({ ...req, modelsellCredential: { ...req.modelsellCredential, apiKey: 'new-key' } } as any);
    const moved = await service.resolveProviderCredential({ ...req, modelsellCredential: { ...req.modelsellCredential, baseUrl: 'https://other.example' } } as any);
    expect(first.scope).not.toBe(rotated.scope); expect(first.scope).not.toBe(moved.scope); expect(first.scope).not.toContain('user-key');
  });
  it('creates exact-target native voice, stores preview in configured storage and exposes no scope/key', async () => {
    const { service, upload, config, balance, rows, voiceRows } = setup('qwen-voice-design', 'voice_design');
    (axios.post as jest.Mock).mockResolvedValue({ data: { request_id: 'native-id', output: { voice: 'vd-native', target_model: 'qwen3-tts-vd-2026-01-26', preview_audio: { data: Buffer.from('wav').toString('base64'), sample_rate: 24000 } }, usage: { count: 1 } } });
    const result = await service.createVoice(req, { mode: 'voice_design', model: 'qwen-voice-design', targetModel: 'qwen3-tts-vd-2026-01-26', name: 'reader', description: '沉稳青年男声', previewText: '你好' });
    expect(result.voice.upstreamVoiceId).toBe('vd-native'); expect(result.voice.targetModel).toBe('qwen3-tts-vd-2026-01-26'); expect(result.voice.sampleUrl).toBe('https://cdn.example/stored.wav'); expect(result.voice.credentialScope).toBeUndefined();
    expect(result.generation.status).toBe(2); expect(result.generation.usage).toEqual({ count: 1 }); expect(result.generation.requestMetadata.credentialScope).toBeUndefined();
    expect(upload.uploadBufferByConfiguredStorage).toHaveBeenCalledWith(expect.objectContaining({ buffer: Buffer.from('wav'), contentType: 'audio/wav' }));
    expect(config.getConfigs).not.toHaveBeenCalled(); expect(balance.deductFromBalance).not.toHaveBeenCalled();
    expect(JSON.stringify(rows)).not.toContain('user-key'); expect(JSON.stringify(voiceRows)).not.toContain('user-key');
  });
  it('rejects incompatible custom voice target before charging or calling upstream', async () => {
    const { service, generations, balance } = setup('qwen-voice-design', 'voice_design');
    await expect(service.createVoice(req, { mode: 'voice_design', model: 'qwen-voice-design', targetModel: 'qwen3-tts-vc-2026-01-22', name: 'reader', description: '青年女声' })).rejects.toThrow('目标合成模型');
    expect(generations.save).not.toHaveBeenCalled(); expect(balance.deductFromBalance).not.toHaveBeenCalled(); expect(axios.post).not.toHaveBeenCalled();
  });
  it('retains generation-scoped MiMo design as a local instruction preset and reuses it', async () => {
    const { service, voices, voiceRows, rows } = setup('mimo-v2.5-tts-voicedesign', 'voice_design');
    (axios.post as jest.Mock).mockResolvedValue({ data: { choices: [{ message: { audio: { data: Buffer.from('wav').toString('base64') } } }] } });
    const created = await service.createVoice(req, { mode: 'voice_design', model: 'mimo-v2.5-tts-voicedesign', name: '我的讲解声', description: '沉稳女声', previewText: '第一句' });
    expect(created.voice.localPreset).toBe(true); expect(created.voice.reusable).toBe(false); expect(created.voice.upstreamVoiceId).toBeNull();
    const reused = await service.createVoice(req, { mode: 'voice_design', model: 'mimo-v2.5-tts-voicedesign', voicePresetId: created.voice.id, previewText: '第二句' });
    expect(reused.generation.status).toBe(2); expect(voices.save).toHaveBeenCalledTimes(1); expect(voiceRows).toHaveLength(1); expect(rows).toHaveLength(2);
    expect((axios.post as jest.Mock).mock.calls[1][1].messages).toEqual([{ role: 'user', content: '沉稳女声' }, { role: 'assistant', content: '第二句' }]);
  });
  it('clones a URL reference using its complete canonical Data URI and applies the advertised download limit', async () => {
    const { service, config, models } = setup('mimo-v2.5-tts-voiceclone', 'voice_clone');
    jest.spyOn(provider, 'publicAudioUrl').mockImplementation(async value => value);
    const sample = Buffer.from('synthetic-wav-sample');
    (axios.get as jest.Mock).mockResolvedValue({ data: sample, headers: { 'content-type': 'audio/x-wav' } });
    (axios.post as jest.Mock).mockResolvedValue({ data: { choices: [{ message: { audio: { data: Buffer.from('preview-wav').toString('base64') } } }] } });
    const result = await service.createVoice(req, { model: 'mimo-v2.5-tts-voiceclone', mode: 'voice_clone', name: '合成参考', referenceAudioUrl: 'https://cdn.example/synthetic.wav', previewText: '你好', format: 'wav' });
    expect((axios.post as jest.Mock).mock.calls[0][1].audio.voice).toBe(`data:audio/wav;base64,${sample.toString('base64')}`);
    const caps = (await models.findOne()).capabilities;
    expect(axios.get).toHaveBeenCalledWith('https://cdn.example/synthetic.wav', expect.objectContaining({ maxContentLength: (caps.maxUploadMB || 35) * 1024 * 1024 }));
    expect(result.generation.status).toBe(2); expect(result.voice.localPreset).toBe(true); expect(config.getConfigs).not.toHaveBeenCalled();
  });
  it('rejects oversized MiMo reference samples before storage, history, charge or provider calls', async () => {
    const { service, generations, upload, settlement } = setup('mimo-v2.5-tts-voiceclone', 'voice_clone');
    const referenceAudioData = `data:audio/wav;base64,${Buffer.alloc(8 * 1024 * 1024).toString('base64')}`;
    await expect(service.createVoice({ user: { id: 7 } } as any, { model: 'mimo-v2.5-tts-voiceclone', mode: 'voice_clone', name: '超限参考', referenceAudioData, previewText: '你好' })).rejects.toThrow('超过');
    expect(generations.save).not.toHaveBeenCalled(); expect(settlement.charge).not.toHaveBeenCalled(); expect(upload.uploadBufferByConfiguredStorage).not.toHaveBeenCalled(); expect(axios.post).not.toHaveBeenCalled();
  });
  it('rejects a preset after credential rotation and never submits its old sample', async () => {
    const { service, voiceRows } = setup('mimo-v2.5-tts-voicedesign', 'voice_design');
    voiceRows.push({ id: 42, userId: 7, credentialScope: (await service.resolveProviderCredential(req)).scope, targetModel: 'mimo-v2.5-tts-voicedesign', mode: 'voice_design', description: '私有预设' });
    const rotated = { ...req, modelsellCredential: { ...req.modelsellCredential, apiKey: 'rotated-key' } };
    await expect(service.createVoice(rotated as any, { mode: 'voice_design', model: 'mimo-v2.5-tts-voicedesign', voicePresetId: 42, previewText: '你好' })).rejects.toThrow('不属于'); expect(axios.post).not.toHaveBeenCalled();
  });
  it('does not delete another user voice or call an upstream service', async () => {
    const { service, voiceRows, voices } = setup('qwen-voice-design', 'voice_design');
    voiceRows.push({ id: 42, userId: 9, credentialScope: 'old', serviceModel: 'qwen-voice-design' });
    await expect(service.deleteVoice(req, 42)).rejects.toThrow('不存在'); expect(voices.delete).not.toHaveBeenCalled(); expect(axios.post).not.toHaveBeenCalled();
  });
  it('refunds a platform native request exactly once if configured storage fails', async () => {
    const { service, upload, balance, rows, settlement } = setup('cosyvoice-v3-flash');
    (axios.post as jest.Mock).mockResolvedValue({ data: { output: { audio: { data: Buffer.from('mp3').toString('base64') } } } });
    upload.uploadBufferByConfiguredStorage.mockRejectedValue(new Error('storage failed'));
    await expect(service.generate({ user: { id: 7 } } as any, { model: 'cosyvoice-v3-flash', text: 'hello', voice: 'longanyang', format: 'mp3' })).rejects.toThrow('storage failed');
    expect(settlement.charge).toHaveBeenCalledTimes(1); expect(settlement.refundFailed).toHaveBeenCalledTimes(1); expect(settlement.refundFailed).toHaveBeenCalledWith(1); expect(rows[0].status).toBe(3);
    expect(rows[0].requestMetadata).toEqual(expect.objectContaining({ charged: true, billingRelatedId: 'audio_1', refundPending: true })); expect(balance.refundByRelatedId).not.toHaveBeenCalled();
  });
  it('rounds configured fractional credits consistently before validating and charging integer buckets', async () => {
    const { service, balance, settlement, rows } = setup('cosyvoice-v3-flash', 'tts', 2.5);
    (axios.post as jest.Mock).mockResolvedValue({ data: { output: { audio: { data: Buffer.from('mp3').toString('base64') } } } });
    const result = await service.generate({ user: { id: 7 } } as any, { model: 'cosyvoice-v3-flash', text: 'hello' });
    expect(balance.validateBalanceForUser).toHaveBeenCalledWith(7, 'mjDraw', 3); expect(settlement.charge).toHaveBeenCalledWith(1); expect(balance.deductFromBalance).not.toHaveBeenCalled(); expect(result.requestMetadata.price).toBe(3);
    expect(rows[0].requestMetadata.billingRelatedId).toBe('audio_1');
    expect((await service.list())[0].price).toBe(3);
  });
  it('keeps refundPending durable when a transactional refund encounters a transient failure', async () => {
    const { service, upload, rows, settlement } = setup('cosyvoice-v3-flash');
    (axios.post as jest.Mock).mockResolvedValue({ data: { output: { audio: { data: Buffer.from('mp3').toString('base64') } } } });
    upload.uploadBufferByConfiguredStorage.mockRejectedValue(new Error('storage original failure'));
    settlement.refundFailed.mockRejectedValue(new Error('database unavailable'));
    await expect(service.generate({ user: { id: 7 } } as any, { model: 'cosyvoice-v3-flash', text: 'hello' })).rejects.toThrow('storage original failure');
    expect(rows[0].status).toBe(3); expect(rows[0].requestMetadata.refundPending).toBe(true); expect(settlement.refundFailed).toHaveBeenCalledWith(1);
  });
  it('does not replace an already refunded failure with a late successful provider output', async () => {
    const { service, rows, settlement, upload } = setup('cosyvoice-v3-flash');
    (axios.post as jest.Mock).mockImplementation(async () => {
      rows[0].status = 3; rows[0].errorMessage = '同步任务中断'; rows[0].requestMetadata = { ...rows[0].requestMetadata, charged: true, refunded: true, refundPending: false };
      return { data: { output: { audio: { data: Buffer.from('mp3').toString('base64') } } } };
    });
    await expect(service.generate({ user: { id: 7 } } as any, { model: 'cosyvoice-v3-flash', text: 'hello' })).rejects.toThrow('已中断或结算');
    expect(upload.uploadBufferByConfiguredStorage).toHaveBeenCalled(); expect(rows[0].status).toBe(3); expect(rows[0].errorMessage).toBe('同步任务中断'); expect(rows[0].requestMetadata.refunded).toBe(true); expect(rows[0].requestMetadata.refundPending).toBe(false); expect(settlement.refundFailed).not.toHaveBeenCalled();
  });
  it('does not overwrite settled refund metadata when a late provider failure arrives', async () => {
    const { service, rows, settlement } = setup('cosyvoice-v3-flash');
    (axios.post as jest.Mock).mockImplementation(async () => {
      rows[0].status = 3; rows[0].requestMetadata = { ...rows[0].requestMetadata, charged: true, refunded: true, refundPending: false };
      throw new Error('late upstream timeout');
    });
    await expect(service.generate({ user: { id: 7 } } as any, { model: 'cosyvoice-v3-flash', text: 'hello' })).rejects.toThrow('late upstream timeout');
    expect(rows[0].requestMetadata.refunded).toBe(true); expect(rows[0].requestMetadata.refundPending).toBe(false); expect(settlement.refundFailed).not.toHaveBeenCalled();
  });
  it('wraps MiMo stream PCM into playable WAV and preserves original format/usage', async () => {
    const { service, upload } = setup('mimo-v2.5-tts');
    (axios.post as jest.Mock).mockResolvedValue({ data: Readable.from([`data: ${JSON.stringify({ choices: [{ delta: { audio: { data: Buffer.from([0, 0, 1, 0]).toString('base64') } } }], usage: { total_tokens: 5 } })}\n\ndata: [DONE]\n\n`]) });
    const result = await service.generate(req, { model: 'mimo-v2.5-tts', text: '你好', voice: 'mimo_default', format: 'wav', streamMode: 'sse' });
    expect((axios.post as jest.Mock).mock.calls[0][1].audio.format).toBe('pcm16');
    const stored = upload.uploadBufferByConfiguredStorage.mock.calls[0][0]; expect(stored.buffer.toString('ascii', 0, 4)).toBe('RIFF'); expect(stored.buffer.subarray(44)).toEqual(Buffer.from([0, 0, 1, 0]));
    expect(result.format).toBe('wav'); expect(result.resultMetadata.originalFormat).toBe('pcm16'); expect(result.usage).toEqual({ total_tokens: 5 });
  });
  it('requires custom voice without inventing an incompatible preset default', async () => {
    const { service, generations } = setup('qwen3-tts-vc-2026-01-22');
    await expect(service.generate(req, { model: 'qwen3-tts-vc-2026-01-22', text: '你好' })).rejects.toThrow('专属音色'); expect(generations.save).not.toHaveBeenCalled(); expect(axios.post).not.toHaveBeenCalled();
  });
  it('preserves explicit false and zero in persisted request settings', async () => {
    const { service } = setup('cosyvoice-v3-flash');
    (axios.post as jest.Mock).mockResolvedValue({ data: { output: { audio: { data: Buffer.from('mp3').toString('base64') } } } });
    const result = await service.generate(req, { model: 'cosyvoice-v3-flash', text: 'hello', format: 'mp3', seed: 0, watermark: false });
    expect(result.requestMetadata.seed).toBe(0); expect(result.requestMetadata.watermark).toBe(false);
  });
  it.each([
    { format: 'opus', sampleRate: 22050 },
    { format: 'opus', sampleRate: 44100 },
    { format: 'opus', sampleRate: 12000, streamMode: 'websocket' },
    { format: 'mp3', bitRate: 32 },
    { format: 'wav', bitRate: 32, streamMode: 'websocket' },
    { format: 'opus', bitRate: 5 },
    { format: 'opus', bitRate: 511 },
  ])('rejects unsupported native format/rate/bitrate combinations before charging ($format/$sampleRate/$bitRate/$streamMode)', async settings => {
    const { service, generations, settlement } = setup('cosyvoice-v3-flash');
    await expect(service.generate(req, { model: 'cosyvoice-v3-flash', text: 'hello', voice: 'longanyang', ...settings })).rejects.toThrow();
    expect(generations.save).not.toHaveBeenCalled(); expect(settlement.charge).not.toHaveBeenCalled(); expect(axios.post).not.toHaveBeenCalled();
  });
  it('accepts HTTP Opus at 12kHz and passes its boundary bitrate without rounding', async () => {
    const { service } = setup('cosyvoice-v3-flash');
    (axios.post as jest.Mock).mockResolvedValue({ data: { output: { audio: { data: Buffer.from('opus').toString('base64') } } } });
    const result = await service.generate(req, { model: 'cosyvoice-v3-flash', text: 'hello', voice: 'longanyang', format: 'opus', sampleRate: 12000, bitRate: 6 });
    expect((axios.post as jest.Mock).mock.calls[0][1].input).toEqual(expect.objectContaining({ format: 'opus', sample_rate: 12000, bit_rate: 6 })); expect(result.resultMetadata.sampleRate).toBe(12000);
  });
  it.each(['cosyvoice-v1', 'qwen-audio-3.0-tts-plus'])('rejects bitrate for models without that declared control (%s)', async model => {
    const { service, generations } = setup(model);
    await expect(service.generate(req, { model, text: 'hello', voice: 'existing-voice', format: 'mp3', bitRate: 32 })).rejects.toThrow('不支持设置码率'); expect(generations.save).not.toHaveBeenCalled();
  });
});
