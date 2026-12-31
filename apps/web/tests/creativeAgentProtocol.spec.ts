import { describe, expect, it, vi } from 'vitest'
vi.mock('../src/api/modelDisplayConfig', () => ({ fetchModelDisplayConfig: vi.fn(), fetchAudioModels: vi.fn() }))
vi.mock('../src/utils/request', () => ({ post: vi.fn() }))
import { parseAgentPlan, buildAgentContext } from '../src/views/creativeChat/agent/protocol'
import { readChatStream } from '../src/views/creativeChat/agent/api'
import { choosePlanner, findAgentModel, loadAgentCatalog } from '../src/views/creativeChat/agent/catalog'
import { fetchAudioModels, fetchModelDisplayConfig } from '../src/api/modelDisplayConfig'
import { prepareTool, readEvents } from '../src/views/creativeChat/agent/tools'
import { buildCreativeRequest } from '../src/views/creativeChat/generation'
import type { AgentCall, AgentModel, AgentRun } from '../src/views/creativeChat/agent/types'
describe('Creative chat model selection', () => {
  const choices = [{ value: 'deepseek-flash-official' }, { value: 'gpt-5-mini' }]
  it('follows KM catalog order and keeps an available manual choice', () => {
    expect(choosePlanner(choices, '', true)).toBe('deepseek-flash-official')
    expect(choosePlanner(choices, 'gpt-5-mini', true)).toBe('gpt-5-mini')
    expect(choosePlanner([{ value: 'admin-first' }, ...choices], 'removed', true)).toBe('admin-first')
    expect(choosePlanner([], 'removed', true)).toBe('')
  })
  it('retains the original preference outside KM', () => {
    expect(choosePlanner(choices, '', false)).toBe('gpt-5-mini')
  })
  it('uses the first available model per scene for all KM accounts without adding unrelated tools', async () => {
    vi.mocked(fetchModelDisplayConfig).mockImplementation(async scene => ({
      data: (scene === 'image' ? ['seedream', 'gpt-image-2'] : scene === 'chat' ? ['hidden', 'deepseek'] : [])
        .map(model => ({ model, scene, enabled: 1, visible: model === 'hidden' ? 0 : 1 })),
    }) as any)
    vi.mocked(fetchAudioModels).mockResolvedValueOnce({ data: [
      { mode: 'asr', model: 'muse-voice-transcribe-1.0', enabled: 1, visible: 1, billingSource: 'ai_paas', capabilities: { convertToMonoWav: true } },
      { mode: 'voice_clone', model: 'seed-audio-1.0', enabled: 1, visible: 1, billingSource: 'ai_paas', capabilities: { supportsReferenceAudio: true } },
      { mode: 'tts', model: 'seed-tts-2.0', enabled: 1, visible: 1 },
      { mode: 'asr', model: 'mimo-v2.5-asr', enabled: 1, visible: 1 },
    ] } as any).mockResolvedValue({ data: [] } as any)
    const config = { tripo3dStatus: '1' }
    const km = await loadAgentCatalog(config, true)
    expect(fetchAudioModels).toHaveBeenCalledWith()
    expect(km.models.map(m => m.model)).toEqual(['deepseek', 'seedream', 'gpt-image-2', 'muse-voice-transcribe-1.0', 'seed-audio-1.0'])
    const context = JSON.parse(buildAgentContext({ runs: [] } as any, run(), km.models, []))
    expect(context.catalog.map((m: any) => m.preferred)).toEqual([true, true, undefined, true])
    expect(context.catalog.at(-1).tool).toBe('transcribe_audio')
    const normal = await loadAgentCatalog(config)
    expect(normal.models.find(m => m.model === 'suno-v6')?.disabledReason).toBeTruthy()
    expect(() => findAgentModel(normal.models, 'create_music', 'suno-v6')).toThrow('所选模型当前不可用')
    expect(normal.models.some(m => m.tool === 'create_3d')).toBe(true)
  })
})
const models: AgentModel[] = [
  { key: 'create_text:writer', tool: 'create_text', model: 'writer', name: 'Writer', capabilities: {} },
  {
    key: 'create_image:image',
    tool: 'create_image',
    model: 'image',
    name: 'Image',
    capabilities: {},
    config: {
      id: 1,
      scene: 'image',
      model: 'image',
      displayName: 'Image',
      enabled: 1,
      visible: 1,
      sort: 1,
      capabilities: { maxRefImages: 2, ratios: ['1:1'] },
    },
  },
  {
    key: 'synthesize_speech:mimo-v2.5-tts',
    tool: 'synthesize_speech',
    model: 'mimo-v2.5-tts',
    name: 'MiMo',
    capabilities: { voices: ['mimo_default'], outputFormats: ['wav'] },
  },
]
const run = (): AgentRun => ({
  id: 'run',
  prompt: '创作',
  model: 'writer',
  createdAt: 1,
  state: 'planning',
  messages: [],
  steps: [],
  references: [],
  rounds: 1,
  review: false,
})
const call = (extra: Partial<AgentCall> = {}): AgentCall => ({
  id: 'write',
  tool: 'create_text',
  model: 'writer',
  title: '写作',
  prompt: '写脚本',
  assetIds: [],
  inputSteps: [],
  parameters: {},
  ...extra,
})
const plan = (calls: AgentCall[]) => JSON.stringify({ message: '准备创作', calls, done: !calls.length })
const stream = (chunks: Uint8Array[]) =>
  new Response(
    new ReadableStream({
      start(controller) {
        chunks.forEach((chunk) => controller.enqueue(chunk))
        controller.close()
      },
    }),
  )
describe('Agent validated plan boundary', () => {
  it('offers the only authorized ASR for review when automatic planning invents Whisper, without replacing pinned models', () => {
    const asr = { key: 'transcribe_audio:muse', tool: 'transcribe_audio' as const, model: 'muse', name: 'Muse', capabilities: {} }
    const raw = plan([call({ tool: 'transcribe_audio', model: 'whisper-1', assetIds: ['voice'] })])
    const files = [{ id: 'voice', name: '1.mp3', kind: 'audio' as const }]
    const result = parseAgentPlan(raw, [...models, asr], files, run())
    expect(result.requiresReview).toBe(true)
    expect(result.calls[0].model).toBe('muse')
    expect(result.message).toContain('Muse')
    expect(() => parseAgentPlan(raw, models, files, run())).toThrow(/语音识别/)
    expect(() => parseAgentPlan(raw, [...models, asr], files, { ...run(), pinnedModel: asr.key })).toThrow()
  })
  it('recognizes a split final summary as text only, including commas and braces inside the message', () => {
    const message = '星际飞船已完成。\n示例 "}, {" 不应被拆分。'
    const parts = [JSON.stringify({ message }), '{"calls": [], "done": true}'].join(', ')
    for (const raw of [parts, `[${parts}]`, `\`\`\`json\n${parts}\n\`\`\``])
      expect(parseAgentPlan(raw, models, [], run())).toEqual({ message, calls: [], done: true })
  })
  it('rejects split tool plans, ambiguous summaries, extra content and truncated replies', () => {
    const summary = '{"message":"完成"}'
    const end = '{"calls":[],"done":true}'
    for (const raw of [
      `${summary}, {"calls":[${JSON.stringify(call())}],"done":false}`,
      `{"message":"完成","calls":[${JSON.stringify(call())}]}, ${end}`,
      `${summary}, {"calls":[],"done":false}`,
      `${summary}, {"calls":[],"done":true,"message":"不同的消息"}`,
      `${summary}, ${end}, ${end}`,
      `${summary}, ${end.slice(0, -1)}`,
      `${summary}, ${end} 完成`,
      `{"message":""}, ${end}`,
    ]) expect(() => parseAgentPlan(raw, models, [], run())).toThrow()
  })
  it('accepts text-to-image dependencies and rejects forward dependencies', () => {
    const calls = [call(), call({ id: 'image', tool: 'create_image', model: 'image', inputSteps: ['write'] })]
    expect(parseAgentPlan(plan(calls), models, [], run()).calls).toHaveLength(2)
    expect(() => parseAgentPlan(plan(calls.reverse()), models, [], run())).toThrow('尚未规划')
  })
  it.each([
    call({ tool: 'fetch_url' as any }),
    call({ model: 'nonexistent' }),
    call({ parameters: { url: 'https://untrusted.example' } }),
    call({ assetIds: ['invented'] }),
    call({ parameters: { duration: NaN } }),
    call({ id: 'bad id' }),
  ])('rejects unknown or malformed calls before running any step: %j', (invalid) => {
    expect(() =>
      parseAgentPlan(
        plan([call(), { ...invalid, id: invalid.id === 'write' ? 'second' : invalid.id }]),
        models,
        [],
        run(),
      ),
    ).toThrow()
  })
  it('rejects duplicate IDs, disabled models and over-budget plans', () => {
    expect(() => parseAgentPlan(plan([call(), call()]), models, [], run())).toThrow()
    expect(() => parseAgentPlan(plan([call()]), [{ ...models[0], disabledReason: 'closed' }], [], run())).toThrow()
    const r = run()
    r.steps = Array.from({ length: 6 }, (_, i) => ({ ...call({ id: `old${i}` }), state: 'completed', outputs: [] }))
    expect(() => parseAgentPlan(plan([call()]), models, [], r)).toThrow(/新增 1 次.*剩余 0 次/)
    expect(() => parseAgentPlan('{"message":"完成"}', models, [], r)).toThrow('格式无效')
    expect(parseAgentPlan(plan([]), models, [], r).done).toBe(true)
  })
  it('keeps private audio, URLs and tokens out of the planner context', () => {
    const r = run()
    const s = { id: 's', title: 's', updatedAt: 1, runs: [r] }
    const context = buildAgentContext(s, r, models, [
      {
        id: 'audio',
        kind: 'audio',
        name: 'recording',
        dataUrl: 'data:audio/wav;base64,SECRET',
        url: 'https://private.example',
      },
    ])
    expect(context).not.toContain('SECRET')
    expect(context).not.toContain('private.example')
    expect(context).toContain('recording')
  })
})
describe('Stream completion and UTF-8 handling', () => {
  it('accepts cumulative snapshots over 2 MB in total, even in one network chunk', async () => {
    const answer = '温馨小屋'
    const detail = '字'.repeat(664)
    const lines = Array.from({ length: 900 }, (_, i) =>
      JSON.stringify({
        text: answer.slice(0, Math.floor(i / 225)),
        reasoningContent: detail,
        reasoning_content: detail,
      }),
    )
    lines.push(JSON.stringify({ text: answer, is_end: true }))
    const bytes = new TextEncoder().encode(lines.join('\n'))
    expect(bytes.byteLength).toBeGreaterThan(2_000_000)
    for (const chunks of [[bytes], [bytes.slice(0, 1_800_000), bytes.slice(1_800_000)]]) {
      const onText = vi.fn()
      await expect(readChatStream(stream(chunks), new AbortController().signal, onText)).resolves.toBe(answer)
      expect(onText).toHaveBeenLastCalledWith(answer)
    }
  })
  it('limits individual records by UTF-8 bytes, including an unterminated record spanning chunks', async () => {
    const bytes = new TextEncoder().encode(JSON.stringify({ text: '字'.repeat(670_000), is_end: true }) + '\n')
    for (const chunks of [[bytes], [bytes.slice(0, 1_500_000), bytes.slice(1_500_000, -1)]]) {
      const onText = vi.fn()
      await expect(readChatStream(stream(chunks), new AbortController().signal, onText)).rejects.toThrow('单条响应过大')
      expect(onText).not.toHaveBeenCalled()
    }
  })
  it('handles byte-split UTF-8 and only accepts a billing-complete final marker', async () => {
    const bytes = new TextEncoder().encode(
      JSON.stringify({ text: '你好世界' }) + '\n' + JSON.stringify({ text: '你好世界', is_end: true }),
    )
    expect(
      await readChatStream(stream([...bytes].map((byte) => new Uint8Array([byte]))), new AbortController().signal),
    ).toBe('你好世界')
    await expect(
      readChatStream(stream([new TextEncoder().encode('{"text":"partial"}\n')]), new AbortController().signal),
    ).rejects.toThrow('响应中断')
  })
  it('surfaces an error after partial output and never accepts partial success', async () => {
    const bytes = new TextEncoder().encode('{"text":"partial"}\n{"code":500,"message":"provider failed"}\n')
    await expect(readChatStream(stream([bytes]), new AbortController().signal)).rejects.toThrow('provider failed')
  })
  it('distinguishes a 503 from a model permission error', async () => {
    const bytes = new TextEncoder().encode('{"code":503,"message":"AI-PaaS 对话调用失败，请检查模型权限或稍后重试"}')
    await expect(readChatStream(stream([bytes]), new AbortController().signal)).rejects.toThrow(/暂时不可用.*503/)
  })
  it('parses SSE event boundaries and multilingual results split across bytes', async () => {
    const bytes = new TextEncoder().encode('data: {"state":"completed","text":"你好"}\n\n')
    const received: any[] = []
    await readEvents(stream([...bytes].map((byte) => new Uint8Array([byte]))), new AbortController().signal, (data) => {
      received.push(data)
      return true
    })
    expect(received[0].text).toBe('你好')
  })
})
describe('Creative tool requests', () => {
  it('feeds completed writing into speech and validates its maximum length', () => {
    const c = call({ tool: 'synthesize_speech', model: 'mimo-v2.5-tts', prompt: '温柔地朗读' })
    const asset = { id: 'text', kind: 'text' as const, name: 'script', text: '你好，欢迎来到慢花' }
    expect(prepareTool(c, models[2], [asset]).body).toMatchObject({
      text: asset.text,
      instruction: c.prompt,
      voice: 'mimo_default',
    })
    expect(() => prepareTool(c, models[2], [{ ...asset, text: '字'.repeat(2001) }])).toThrow('2000')
  })
  it('rejects unsupported references instead of silently dropping them', () => {
    expect(() =>
      prepareTool(call(), models[0], [{ id: 'v', kind: 'video', name: 'video', url: 'https://cdn.example/a.mp4' }]),
    ).toThrow('不支持')
  })
  it('builds Suno, transcription and Tripo requests using existing workbench adapters', () => {
    const music = { ...models[0], tool: 'create_music' as const, model: 'suno-v6' }
    expect(
      prepareTool(
        call({ tool: 'create_music', model: 'suno-v6', parameters: { instrumental: true, style: 'jazz' } }),
        music,
        [],
      ).body,
    ).toMatchObject({ mv: 'chirp-hawk', modelVersion: 'v6', customStyle: 'jazz', instrumental: true })
    const asr = { ...models[0], tool: 'transcribe_audio' as const, model: 'mimo-v2.5-asr' }
    const c = call({ tool: 'transcribe_audio', model: asr.model })
    expect(() => prepareTool(c, asr, [])).toThrow('MP3')
    expect(
      prepareTool(c, asr, [{ id: 'a', kind: 'audio', name: 'a', dataUrl: 'data:audio/wav;base64,AAAA' }]).body
        ?.language,
    ).toBe('auto')
    const tripo = { ...models[0], tool: 'create_3d' as const, model: 'v2.0-20240919' }
    expect(
      prepareTool(call({ tool: 'create_3d', model: tripo.model }), tripo, [
        { id: 'i', kind: 'image', url: 'https://cdn.example/a.png', name: 'a' },
      ]).body,
    ).toMatchObject({ type: 'image_to_model', model_version: 'v2.0-20240919', fileList: ['https://cdn.example/a.png'] })
  })
  it('supports Kling models, maps first/last frames, and rejects invalid durations', () => {
    const config = {
      ...models[1].config!,
      scene: 'video' as const,
      model: 'kling-3.0-turbo',
      capabilities: { runtimeMode: 'keling', ratios: ['16:9'], resolutions: ['720p'], durations: [3, 5, 15] },
    }
    const refs = [{ id: 'i', kind: 'image' as const, name: 'a', url: 'https://cdn.example/a.png' }]
    expect(
      buildCreativeRequest(config, '镜头推进', refs, { ratio: '16:9', resolution: '720p', duration: '15' }).data,
    ).toMatchObject({ mode: 'keling', model: config.model, image_url: refs[0].url, seconds: 15 })
    expect(() =>
      buildCreativeRequest(config, '镜头推进', refs, { ratio: '16:9', resolution: '720p', duration: '2' }),
    ).toThrow('时长')
    expect(() =>
      buildCreativeRequest({ ...config, model: 'kling-v3', capabilities: { ...config.capabilities, durations: [5, 10] } }, '镜头推进', [...refs, { ...refs[0], id: 'end' }], {
        ratio: '16:9',
        resolution: '720p',
        duration: '10',
      }),
    ).toThrow('首尾帧')
  })
})

it('rejects a missing tool ID and parameters that belong to a different tool', () => {
  expect(() => parseAgentPlan(plan([{ ...call(), id: undefined } as any]), models, [], run())).toThrow()
  expect(() => parseAgentPlan(plan([call({ parameters: { duration: 5 } })]), models, [], run())).toThrow()
})
it('handles CRLF SSE boundaries split between network chunks', async () => {
  const bytes = new TextEncoder().encode('data: {"text":"你好"}\r\n\r\n')
  const received: any[] = []
  await readEvents(stream([...bytes].map((byte) => new Uint8Array([byte]))), new AbortController().signal, (data) => {
    received.push(data)
    return true
  })
  expect(received[0].text).toBe('你好')
})
