import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, reactive } from 'vue'
import { flushPromises, shallowMount } from '@vue/test-utils'
import { createHash, webcrypto } from 'node:crypto'
import { cacheRecording, resolveReferenceAudio } from '../src/views/creativeChat/agent/assetReferences'
import { useCreativeAgent } from '../src/views/creativeChat/agent/useCreativeAgent'
import type { AgentSession, SpeechBrief } from '../src/views/creativeChat/agent/types'
import { callChat, agentFetch, agentJson } from '../src/views/creativeChat/agent/api'
import { makeOutput, submitTool, watchTool, prepareTool, TaskFailed } from '../src/views/creativeChat/agent/tools'
import { fetchModelDisplayConfig, fetchAudioModels } from '@/api/modelDisplayConfig'
import { uploadFileDirect } from '@/api/directUpload'
import { promptSelection, serializeNodeToPromptText, setCaretByTextOffset } from '@/views/canvas/utils/promptEditor'
import { NDropdown } from 'naive-ui'
import CreationPicker from '@/views/creativeChat/agent/CreationPicker.vue'
import SpeechImageQuestion from '../src/views/creativeChat/agent/SpeechImageQuestion.vue'
import SpeechSetupDialog from '../src/views/creativeChat/agent/SpeechSetupDialog.vue'
import AgentWorkspace from '../src/views/creativeChat/agent/AgentWorkspace.vue'
vi.mock('@/locales', () => ({ t: (key: string) => key }))
vi.mock('@/api/directUpload', () => ({ uploadFileDirect: vi.fn() }))
vi.mock('@/store', () => ({
  useAuthStore: () => ({
    token: `header.${btoa(JSON.stringify({ id: 42, exp: 4102444800 }))}.signature`,
    userInfo: { km: {} },
    globalConfig: {},
    getglobalConfig: vi.fn(),
    getUserInfo: vi.fn(),
  }),
}))
const storage = vi.hoisted(() => ({ values: new Map<string, any>(), getItem: vi.fn(), setItem: vi.fn() }))
vi.mock('localforage', () => ({ default: { createInstance: () => storage } }))
vi.mock('../src/views/creativeChat/agent/api', () => ({ callChat: vi.fn(), agentFetch: vi.fn(), agentJson: vi.fn() }))
vi.mock(import('../src/views/creativeChat/agent/tools'), async (importOriginal) => ({
  ...(await importOriginal()),
  prepareTool: vi.fn(),
  submitTool: vi.fn(),
  watchTool: vi.fn(),
}))
vi.mock('../src/api/modelDisplayConfig', () => ({ fetchModelDisplayConfig: vi.fn(), fetchAudioModels: vi.fn() }))
vi.mock('../src/utils/request', () => ({ post: vi.fn() }))
const models: any[] = [
  { key: 'create_text:writer', tool: 'create_text', model: 'writer', name: 'writer', capabilities: {} },
  { key: 'create_image:image', tool: 'create_image', model: 'image', name: 'image', capabilities: {} },
  { key: 'create_text:backup', tool: 'create_text', model: 'backup', name: 'backup', capabilities: {} },
]
const call = (id = 'image') => ({
  id,
  tool: 'create_image',
  model: 'image',
  title: '生成海报',
  prompt: '花店海报',
  assetIds: [],
  inputSteps: [],
  parameters: {},
})
const plan = (calls: any[]) =>
  JSON.stringify({ message: calls.length ? '开始创作' : '作品已经完成', calls, done: !calls.length })
const scopes: ReturnType<typeof effectScope>[] = []
const until = async (predicate: () => boolean) => {
  for (let i = 0; i < 100; i++) {
    await flushPromises()
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 3))
  }
  throw new Error('condition not reached')
}
beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto)
  storage.values.clear()
  storage.getItem.mockImplementation(async (key) => structuredClone(storage.values.get(key) || null))
  storage.setItem.mockImplementation(async (key, value) => storage.values.set(key, structuredClone(value)))
  vi.mocked(callChat)
    .mockReset()
    .mockResolvedValueOnce(plan([call()]))
    .mockResolvedValue(plan([]))
  vi.mocked(prepareTool).mockReset().mockReturnValue({
    model: 'image',
    prompt: '花店海报',
    kind: 'image',
    async: 'image',
    path: '/queue/addMjDrawQueue',
  })
  vi.mocked(submitTool)
    .mockReset()
    .mockResolvedValue({ task: { kind: 'image', id: '42', by: 'id' }, outputs: [] })
  vi.mocked(watchTool)
    .mockReset()
    .mockResolvedValue([{ id: 'output', kind: 'image', url: 'https://cdn.example/a.png', name: '海报' }])
})
afterEach(async () => {
  scopes.splice(0).forEach((scope) => scope.stop())
  await flushPromises()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})
async function setup(catalog = models) {
  const identity = reactive({ id: '42', token: 'signed-token' })
  const scope = effectScope()
  scopes.push(scope)
  const agent = scope.run(() =>
    useCreativeAgent({ userId: () => identity.id, token: () => identity.token, models: () => catalog }),
  )!
  await flushPromises()
  return { agent, identity, scope }
}
async function typePrompt(editor: { element: Element; trigger: (event: string) => Promise<unknown> }, text: string) {
  const el = editor.element as HTMLDivElement
  el.focus()
  el.textContent = text
  setCaretByTextOffset(el, text.length)
  await editor.trigger('input')
}
function mockChatCatalog() {
  const rows = ['deepseek-flash-official', 'gpt-5-mini'].map((model, id) => ({
    id, model, displayName: model, scene: 'chat' as const, sort: id, enabled: 1, visible: 1,
  }))
  vi.mocked(fetchModelDisplayConfig).mockImplementation(async scene => ({ data: scene === 'chat' ? rows : [] }))
  vi.mocked(fetchAudioModels).mockResolvedValue({ data: [] })
}
describe('Bounded durable creative Agent', () => {
  const recording = { id: 'voice', name: '1.mp3', kind: 'audio' as const, dataUrl: 'data:audio/mpeg;base64,SUQz', audioDuration: 90.6 }
  const seedance = {
    key: 'create_video:seedance-2.5', tool: 'create_video', model: 'seedance-2.5', name: 'Seedance',
    capabilities: {}, config: { model: 'seedance-2.5', scene: 'video', capabilities: { supportsAudio: true, durations: [4, 30] } },
  }
  const voiceModel = { key: 'synthesize_speech:seed-audio-1.0', tool: 'synthesize_speech', model: 'seed-audio-1.0',
    name: '豆包参考音色', capabilities: { supportsReferenceAudio: true } }
  const speaker = { id: 'person', kind: 'image' as const, url: 'https://example.org/person.jpg', name: '讲者' }
  const script = { id: 'script', kind: 'text' as const, name: '文案', text: '欢迎各位来宾，今天我们一起看看新的创作方式。'.repeat(7) }
  const voicePrompt = '使用 @图2 的场景，用 @音频1 的音色，@图1 的人物，以 @文本1 内容做一段口播视频'
  describe('guided speech setup', () => {
    const system = { key: 'synthesize_speech:seed-tts-2.0', tool: 'synthesize_speech', model: 'seed-tts-2.0',
      name: '系统配音', capabilities: { voices: ['v1', 'v2'], defaultVoice: 'v1', voiceLabels: { v1: '小何', v2: '逸辰' } } }
    const catalog = [...models, system, voiceModel, seedance]
    const brief: SpeechBrief = { mode: 'script', content: 'topic', text: '' }
    it('asks for missing information, offers AI speaker generation and waits for each confirmation', async () => {
      const { agent } = await setup(catalog)
      await agent.send('制作口播视频', 'writer', [], true, '', brief)
      await until(() => !agent.busy.value)
      const run = agent.activeSession.value!.runs[0]
      expect(run.state).toBe('review')
      expect(run.messages.join('')).toContain('主题')
      expect(run.steps).toEqual([])
      const filled = { ...brief, text: '如何学好前端？', duration: '2 分钟' }
      await agent.resume(run, undefined, { brief: filled, references: [] })
      expect(run.messages.join('')).toContain('出镜')
      await agent.resume(run, undefined, { brief: { ...filled, character: '一名热情的老师' }, references: [] })
      expect(run.steps[0]).toMatchObject({ tool: 'create_image', state: 'planned' })
      expect(submitTool).not.toHaveBeenCalled()
      await agent.resume(run)
      expect(run.references[0].url).toBe('https://cdn.example/a.png')
      expect(run.steps[0]).toMatchObject({ tool: 'create_text', state: 'planned' })
      expect(run.steps[0].prompt).toContain('2 分钟')
      expect(submitTool).toHaveBeenCalledOnce()
      expect(callChat).not.toHaveBeenCalled()
    })
    it('uses a selected system voice and keeps instructions inside an existing script verbatim', async () => {
      const { agent } = await setup(catalog)
      const text = '我们今天讲 16:9 的画面。帮我写稿？'
      await agent.send('制作口播视频', 'writer', [speaker], true, '', {
        ...brief, speakerId: speaker.id, text, content: 'text', voice: { model: system.model, id: 'v2', name: '逸辰' },
      })
      await until(() => !agent.busy.value)
      const run = agent.activeSession.value!.runs[0]
      expect(run.state).toBe('review')
      expect(run.steps).toMatchObject([{ tool: 'synthesize_speech', model: system.model, parameters: { voice: 'v2' }, prompt: text, assetIds: [] }])
      expect(submitTool).not.toHaveBeenCalled()
    })
    it('waits for a requested personal voice even with an available default system voice', async () => {
      const { agent } = await setup(catalog)
      await agent.send('制作口播视频', 'writer', [speaker], true, '', {
        ...brief, text: '科技分享会', speakerId: speaker.id, personalVoice: true,
      })
      await until(() => !agent.busy.value)
      const run = agent.activeSession.value!.runs[0]
      expect(run.steps).toEqual([])
      expect(run.messages.join('')).toContain('音色')
      await agent.resume(run, undefined, { brief: run.brief!, references: [speaker, recording] })
      expect(run.voiceOver?.sampleId).toBe(recording.id)
      expect(run.steps[0].tool).toBe('create_text')
      expect(submitTool).not.toHaveBeenCalled()
    })
    it('preserves ordered recordings and explicit background roles even when the instructions mention 音色', async () => {
      vi.stubGlobal('OfflineAudioContext', class {
        async decodeAudioData() {
          const data = new Float32Array(3 * 24000)
          return { numberOfChannels: 1, length: data.length, getChannelData: () => data }
        }
      })
      const { agent } = await setup(catalog)
      const second = { ...recording, id: 'v2' }
      await agent.send('用原声制作口播', 'writer', [speaker, { ...speaker, id: 'bg' }, second, recording], true, '', {
        mode: 'original', content: 'topic', text: '', speakerId: speaker.id, backgroundId: 'bg', ratio: '9:16', direction: '不要改变音色',
      })
      await until(() => !agent.busy.value)
      const run = agent.activeSession.value!.runs[0]
      expect(run.speech?.audioIds).toEqual(['v2', 'voice'])
      expect(run.steps[0].parameters.ratio).toBe('9:16')
      expect(run.steps[0].prompt).toContain('图2的背景')
      expect(submitTool).not.toHaveBeenCalled()
    })
  })
  const draftRequest = '制作一个关于前端技术栈的口播视频，音色使用 @音频1 ，角色形象使用 @图1 ，地点就公司办公室。具体口播内容由你生成。'
  const draft = { id: 'draft', name: '口播稿', kind: 'text' as const, text: '今天聊聊前端技术栈。我们从一个网页按钮讲起。' }
  it('drafts the requested script without sending media, then waits for voice and video approval separately', async () => {
    const catalog = [...models, voiceModel, seedance]
    const { agent } = await setup(catalog)
    vi.mocked(submitTool).mockResolvedValueOnce({ outputs: [draft] })
    await agent.send(draftRequest, 'writer', [speaker, recording], false)
    await until(() => !agent.busy.value)
    const run = agent.activeSession.value!.runs[0]
    expect(run.state, run.error).toBe('review')
    expect(prepareTool).toHaveBeenCalledOnce()
    const [write, , assets] = vi.mocked(prepareTool).mock.calls[0]
    expect(write).toMatchObject({ tool: 'create_text', model: 'writer', assetIds: [] })
    expect(write.prompt).toContain('前端技术栈')
    expect(write.prompt).not.toContain(recording.dataUrl)
    expect(assets).toEqual([])
    expect(submitTool).toHaveBeenCalledOnce()
    expect(run.voiceOver).toMatchObject({ sampleId: recording.id, videoModel: seedance.model, draft })
    expect(run.steps).toMatchObject([{ tool: 'synthesize_speech', prompt: draft.text, state: 'planned' }])
    const { agent: restored } = await setup(catalog)
    const saved = restored.activeSession.value!.runs[0]
    vi.stubGlobal('OfflineAudioContext', class {
      async decodeAudioData() {
        const data = new Float32Array(24000 * 8)
        return { numberOfChannels: 1, sampleRate: 24000, length: data.length, getChannelData: () => data }
      }
    })
    vi.mocked(submitTool).mockResolvedValueOnce({ outputs: [{ ...recording, id: 'spoken' }] })
    await restored.resume(saved)
    expect(saved.state, saved.error).toBe('review')
    expect(saved.speech?.audioIds).toEqual(['spoken'])
    expect(saved.steps[0].assetIds).toEqual(['person', 'spoken'])
    expect(saved.steps[0].prompt).toContain('公司办公室')
    expect(submitTool).toHaveBeenCalledTimes(2)
    expect(callChat).not.toHaveBeenCalled()
  })
  it('reviews the draft request when requested and uses a pinned writer for the complete narration', async () => {
    const { agent } = await setup([...models, voiceModel, seedance])
    await agent.send('用 @音频1 的音色，帮我写一篇关于人工智能的演讲稿并配音', 'writer', [recording], true, 'create_text:backup')
    await until(() => !agent.busy.value)
    const run = agent.activeSession.value!.runs[0]
    expect(run.state, run.error).toBe('review')
    expect(run.steps).toMatchObject([{ tool: 'create_text', model: 'backup' }])
    expect(submitTool).not.toHaveBeenCalled()
    vi.mocked(submitTool).mockResolvedValueOnce({ outputs: [script] })
    await agent.resume(run)
    expect(run.state, run.error).toBe('review')
    expect(run.voiceOver?.previewOnly).toBe(true)
    expect(run.steps.map(s => s.prompt).join('')).toBe(script.text)
    expect(submitTool).toHaveBeenCalledOnce()
  })
  it('asks about two images before drafting and never reads the writing instruction as a script', async () => {
    const { agent } = await setup([...models, voiceModel, seedance])
    await agent.send('用 @音频1 的音色做科普口播视频，文案：由你生成。', 'writer',
      [recording, speaker, { ...speaker, id: 'office' }], false)
    await until(() => !agent.busy.value)
    const run = agent.activeSession.value!.runs[0]
    expect(run.imageQuestion).toHaveLength(2)
    await agent.resume(run, undefined, { roles: ['speaker', 'background'] })
    expect(run.state).toBe('review')
    expect(run.steps[0].tool).toBe('create_text')
    expect(submitTool).not.toHaveBeenCalled()
  })
  it('shows live narration instead of the old audition request while the second synchronous call is in flight', async () => {
    mockChatCatalog()
    vi.mocked(fetchAudioModels).mockResolvedValueOnce({ data: [{
      enabled: 1, visible: 1, mode: 'tts', billingSource: 'ai_paas', model: 'seed-tts-2.0', capabilities: { voices: ['v1'] },
    }] } as any)
    const run = {
      id: 'run', model: 'gpt-5-mini', prompt: '制作口播视频', state: 'review',
      messages: ['请试听第一段。确认后再合成剩余 1 段，首段不会重复计费。'], references: [],
      steps: [0, 1].map(i => ({ ...call('voice-' + i), tool: 'synthesize_speech', model: 'seed-tts-2.0',
        title: i ? '配音 · 第 2 段' : '配音 · 首段试听', state: i ? 'planned' : 'completed', outputs: i ? [] : [recording] })),
      voiceOver: { previewOnly: false, roles: [] },
    }
    storage.values.set('user:42', { version: 1, activeId: 'chat', sessions: [{ id: 'chat', title: '口播', runs: [run] }] })
    let complete!: () => void
    vi.mocked(submitTool).mockImplementationOnce(async () => {
      await new Promise<void>(resolve => { complete = resolve })
      return { outputs: [{ ...recording, id: 'other' }] }
    })
    const wrapper = shallowMount(AgentWorkspace, { global: { stubs: { RouterLink: true } } })
    try {
      await flushPromises()
      expect(wrapper.text()).toContain('请试听第一段')
      await wrapper.get('.ca-run-actions .ca-primary').trigger('click')
      await until(() => !!complete)
      expect(wrapper.text()).not.toContain('请试听第一段')
      expect(wrapper.get('.ca-live-progress').text()).toContain('正在合成第 2 段配音')
      expect(wrapper.get('.ca-step[data-state="submitting"] .ca-step-status').text()).toContain('配音中')
      expect(wrapper.get('.ca-step[data-state="submitting"] .ca-spinner').exists()).toBe(true)
      complete()
      await until(() => wrapper.text().includes('配音已完成'))
      expect(wrapper.find('.ca-live-progress').exists()).toBe(false)
      expect(wrapper.find('.ca-spinner').exists()).toBe(false)
    } finally {
      complete?.()
      wrapper.unmount()
    }
  })
  it('restores a generated draft as editable text together with the original speaker and voice', async () => {
    mockChatCatalog()
    const run = {
      id: 'run', model: 'gpt-5-mini', prompt: draftRequest, state: 'review',
      messages: [], references: [speaker, recording], steps: [{ ...call('voice-0'), state: 'planned', outputs: [] }],
      voiceOver: { draft, sampleId: recording.id, previewOnly: false, roles: ['speaker'] },
    }
    storage.values.set('user:42', {
      version: 1, activeId: 'chat', sessions: [{ id: 'chat', title: '口播', runs: [run] }],
    })
    const wrapper = shallowMount(AgentWorkspace, { global: { stubs: { RouterLink: true } } })
    try {
      await flushPromises()
      expect(wrapper.text()).toContain(draft.text)
      await wrapper.findAll('.ca-run-actions button').find(b => b.text() === '重新编辑')!.trigger('click')
      await flushPromises()
      const editor = wrapper.get<HTMLDivElement>('.ca-prompt')
      expect(serializeNodeToPromptText(editor.element)).toContain('文案：' + draft.text)
      expect(editor.findAll('.media-mention-chip')).toHaveLength(2)
      expect(submitTool).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })
  it('reviews one sample, reuses it across reload and plans lip sync from generated narration only', async () => {
    const catalog = [...models, voiceModel, seedance]
    const { agent } = await setup(catalog)
    vi.stubGlobal('OfflineAudioContext', class {
      async decodeAudioData(bytes: ArrayBuffer) {
        const data = new Float32Array(bytes.byteLength === 3 ? 24000 : 24000 * 18)
        return { numberOfChannels: 1, sampleRate: 24000, length: data.length, getChannelData: () => data }
      }
    })
    vi.mocked(submitTool).mockImplementation(async () => ({
      outputs: [{ ...recording, id: 'narration-' + vi.mocked(submitTool).mock.calls.length, dataUrl: 'data:audio/wav;base64,QUJDRA==' }],
    }))
    await agent.send(voicePrompt, 'writer', [script, speaker, { ...recording, audioDuration: 1 }, { ...speaker, id: 'scene' }], false)
    await until(() => !agent.busy.value)
    const run = agent.activeSession.value!.runs[0]
    expect(run.state, run.error).toBe('review')
    expect(run.steps.map(s => s.prompt).join('')).toBe(script.text)
    expect(run.steps.length).toBeGreaterThan(1)
    expect(run.imageQuestion).toBeUndefined()
    expect(submitTool).not.toHaveBeenCalled()
    await agent.resume(run)
    expect(run.state, run.error).toBe('review')
    expect(submitTool).toHaveBeenCalledOnce()
    const first = vi.mocked(prepareTool).mock.calls[0]
    expect(first[2][0].dataUrl).toMatch(/^data:audio\/wav;base64,UklG/)
    expect(first[0].model).toBe('seed-audio-1.0')
    const count = run.steps.length
    const { agent: restored } = await setup(catalog)
    const saved = restored.activeSession.value!.runs[0]
    await restored.resume(saved)
    expect(saved.state, saved.error).toBe('review')
    expect(submitTool).toHaveBeenCalledTimes(count)
    expect(saved.speech?.audioIds).toEqual(Array.from({ length: count }, (_, i) => 'narration-' + (i + 1)))
    expect(saved.speech?.ends.at(-1)).toBe(18000 * count)
    expect(saved.steps[0].prompt).toContain('图2的背景')
    expect(saved.steps[0].assetIds).toEqual(['person', 'scene', 'narration-1'])
    expect(callChat).not.toHaveBeenCalled()
    await agent.resume(run)
    expect(submitTool).toHaveBeenCalledTimes(count)
    vi.mocked(agentJson).mockResolvedValueOnce({ ready: true }).mockResolvedValueOnce({ url: 'https://example.org/preview.mp4' })
    vi.mocked(submitTool).mockResolvedValue({ task: { kind: 'video', id: '1' }, outputs: [] })
    vi.mocked(watchTool).mockResolvedValue([{ id: 'clip', kind: 'video', name: '第一段', url: 'https://example.org/clip.mp4' }])
    await restored.resume(saved, undefined, true)
    expect(saved.speech?.preview?.url, saved.error).toBe('https://example.org/preview.mp4')
    expect(submitTool).toHaveBeenCalledTimes(count + 1)
  })
  it('checks reference voice access, script and image roles before billing', async () => {
    const { agent } = await setup([...models, seedance])
    await agent.send(voicePrompt, 'writer', [script, speaker, recording, { ...speaker, id: 'scene' }], false)
    await until(() => !agent.busy.value)
    expect(agent.activeSession.value!.runs[0].error).toMatch(/音色/)
    const { agent: enabled } = await setup([...models, seedance, voiceModel])
    await enabled.send('用 @音频1 的音色制作口播视频', 'writer', [speaker, recording], false)
    await until(() => !enabled.busy.value)
    expect(enabled.activeSession.value!.runs.at(-1)?.error).toMatch(/文案/)
    await enabled.send('用 @音频1 的音色朗读 @文本1 制作口播视频', 'writer',
      [speaker, recording, script, { ...speaker, id: 'scene' }], false)
    await until(() => !enabled.busy.value)
    const run = enabled.activeSession.value!.runs.at(-1)!
    expect(run.imageQuestion).toHaveLength(2)
    await enabled.resume(run, undefined, { roles: ['speaker', 'background'] })
    expect(run.state).toBe('review')
    expect(run.steps[0].model).toBe('seed-audio-1.0')
    expect(callChat).not.toHaveBeenCalled()
    expect(submitTool).not.toHaveBeenCalled()
  })
  it('confirms image roles only for a complete assignment with one speaker', async () => {
    const wrapper = shallowMount(SpeechImageQuestion, {
      props: { images: ['a', 'b'].map(id => ({ id, name: id, url: 'https://example.org/' + id })), busy: false },
    })
    const choices = wrapper.findAll('.ca-role-options')
    const confirm = wrapper.get('.ca-primary')
    await choices[1].findAll('button')[0].trigger('click')
    expect(confirm.attributes('disabled')).toBeDefined()
    await choices[0].findAll('button')[0].trigger('click')
    expect(confirm.attributes('disabled')).toBeDefined()
    await choices[0].findAll('button')[1].trigger('click')
    expect(confirm.attributes('disabled')).toBeUndefined()
    await confirm.trigger('click')
    expect(wrapper.emitted('confirm')).toEqual([[['background', 'speaker']]])
    wrapper.unmount()
  })
  it('asks about ambiguous images before planning and waits for separate approval after the answer', async () => {
    const images = ['pic1', 'pic2'].map(id => ({ id, kind: 'image' as const, name: id, url: 'https://example.org/' + id + '.jpg' }))
    vi.stubGlobal('OfflineAudioContext', class {
      async decodeAudioData() {
        const data = new Float32Array(8250 * 24)
        return { numberOfChannels: 1, length: data.length, getChannelData: () => data }
      }
    })
    const catalog = [...models, seedance]
    const refs = [{ ...recording, audioDuration: 8.25 }, ...images]
    const { agent } = await setup(catalog)
    await agent.send('用这两张图制作口播视频', 'writer', refs, false)
    await until(() => !agent.busy.value)
    const run = agent.activeSession.value!.runs[0]
    expect(run.imageQuestion?.map(image => image.id)).toEqual(['pic1', 'pic2'])
    expect(run.steps).toHaveLength(0)
    await agent.resume(run)
    expect(run.steps).toHaveLength(0)
    const { agent: next } = await setup(catalog)
    const saved = next.activeSession.value!.runs[0]
    await next.resume(saved, undefined, { roles: ['background', 'speaker'] })
    expect(saved.state, saved.error).toBe('review')
    expect(saved.imageQuestion).toBeUndefined()
    expect(saved.steps[0].prompt).toMatch(/图2为唯一讲者/)
    expect(saved.steps[0].prompt).toMatch(/图1.*背景/)
    await agent.resume(run, undefined, { roles: ['speaker', 'background'] })
    expect(submitTool).not.toHaveBeenCalled()
    expect(callChat).not.toHaveBeenCalled()
    next.newSession()
    await next.send('按原声制作口播视频，图1是背景，图2是讲者', 'writer', refs, false)
    await until(() => !next.busy.value)
    const explicit = next.activeSession.value!.runs[0]
    expect(explicit.imageQuestion).toBeUndefined()
    expect(explicit.steps[0].prompt).toContain('图2为唯一讲者')
  })
  it('requires consent before using the authorized transcriber for an invented model even with automatic execution', async () => {
    const asr = { key: 'transcribe_audio:muse', tool: 'transcribe_audio', model: 'muse', name: 'Muse', capabilities: {} }
    const { agent } = await setup([...models, asr, seedance])
    vi.mocked(callChat).mockReset().mockResolvedValueOnce(plan([
      { ...call('asr'), tool: 'transcribe_audio', model: 'whisper-1', assetIds: [recording.id] },
    ])).mockResolvedValue(plan([]))
    await agent.send('只需转录这段录音', 'writer', [recording], false)
    await until(() => !agent.busy.value)
    const run = agent.activeSession.value!.runs[0]
    expect(run.state).toBe('review')
    expect(run.messages[0]).toContain('Muse')
    expect(submitTool).not.toHaveBeenCalled()
    await agent.resume(run)
    expect(vi.mocked(prepareTool).mock.calls[0][1].model).toBe('muse')
    expect(submitTool).toHaveBeenCalledOnce()
    expect(run.state).toBe('completed')
  })
  it('checks the previous recording on resuming an original-audio video request before making another call', async () => {
    const base = { model: 'writer', rounds: 1, steps: [], messages: [], review: false }
    storage.values.set('user:42', { version: 1, activeId: 'chat', sessions: [{
      id: 'chat', title: '口播', updatedAt: 2, runs: [
        { ...base, id: 'r0', createdAt: 1, prompt: '制作口播视频', references: [recording], state: 'completed' },
        { ...base, id: 'r1', createdAt: 2, prompt: '16:9，按音频原样', references: [], state: 'paused' },
      ],
    }] })
    const { agent } = await setup([...models, seedance])
    const run = agent.activeSession.value!.runs[1]
    await agent.resume(run)
    expect(run.error).toMatch(/人物图/)
    expect(run.state).toBe('failed')
    expect(callChat).not.toHaveBeenCalled()
    expect(submitTool).not.toHaveBeenCalled()
  })
  it('reopens the previous length error as a reviewed plan using the original image, recording and requested ratio', async () => {
    const base = { model: 'writer', rounds: 1, steps: [], messages: [], review: false }
    const actor = { id: 'person', name: '人物图', kind: 'image', url: 'https://example.org/person.jpg' }
    const old = '原音频约 90.6 秒，当前视频模型单次最多支持 30 秒参考音频。请按停顿分段，至少分成 4 段，再逐段生成。未提交视频任务。'
    storage.values.set('user:42', { version: 1, activeId: 'chat', sessions: [{
      id: 'chat', title: '口播', updatedAt: 2, runs: [
        { ...base, id: 'p0', createdAt: 1, prompt: '制作口播视频', references: [actor, recording], state: 'completed' },
        { ...base, id: 'p1', createdAt: 2, prompt: '9:16，按音频原样', references: [], state: 'failed', error: old },
      ],
    }] })
    vi.stubGlobal('OfflineAudioContext', class {
      async decodeAudioData() {
        const data = new Float32Array(90600 * 24)
        return { numberOfChannels: 1, sampleRate: 24000, length: data.length, duration: 90.6, getChannelData: () => data }
      }
    })
    const asr = { key: 'transcribe_audio:muse', tool: 'transcribe_audio', model: 'muse', name: 'Muse', capabilities: {} }
    const { agent } = await setup([...models, asr, seedance])
    const run = agent.activeSession.value!.runs[1]
    await agent.resume(run)
    expect(run.state, run.error).toBe('review')
    expect(run.steps).toHaveLength(5)
    expect(run.steps[0].tool).toBe('transcribe_audio')
    expect(run.steps[1]).toMatchObject({ assetIds: ['person', 'voice'], parameters: { ratio: '9:16' } })
    expect(run.speech?.ends.at(-1)).toBe(90600)
    expect(submitTool).not.toHaveBeenCalled()
    vi.mocked(agentJson).mockRejectedValueOnce(new Error('服务器需要安装 FFmpeg'))
    await agent.resume(run)
    expect(run.state).toBe('paused')
    expect(run.error).toContain('FFmpeg')
    expect(submitTool).not.toHaveBeenCalled()
  })
  it('does not submit a silent video when a plan omits the requested original audio', async () => {
    const { agent } = await setup([...models, seedance])
    vi.mocked(callChat).mockReset().mockResolvedValueOnce(plan([
      { ...call('video'), tool: seedance.tool, model: seedance.model },
    ])).mockResolvedValue(plan([]))
    await agent.send('按音频原样制作口播视频', 'writer', [{ ...recording, audioDuration: 8 }], false)
    await until(() => !agent.busy.value)
    expect(agent.activeSession.value!.runs[0].error).toMatch(/原音频/)
    expect(submitTool).not.toHaveBeenCalled()
  })
  it('checks a recording selected from My Creations without storing its bytes or sending its link to the planner', async () => {
    const fetchAudio = vi.fn().mockResolvedValue({
      ok: true, headers: new Headers(), blob: async () => new Blob(['ID3'], { type: 'audio/mpeg' }),
    })
    vi.stubGlobal('fetch', fetchAudio)
    vi.stubGlobal('OfflineAudioContext', class {
      async decodeAudioData() { return { duration: 90.6 } }
    })
    const { agent } = await setup([...models, seedance])
    const selected = { id: 'prior', name: '演讲', kind: 'audio' as const, url: 'https://example.com/voice.mp3?sig=private' }
    await agent.send('按音频原样制作口播视频', 'writer', [selected], false)
    await until(() => !agent.busy.value)
    expect(fetchAudio).toHaveBeenCalledOnce()
    expect(agent.activeSession.value!.runs[0].error).toMatch(/人物图/)
    expect(JSON.stringify(storage.values.get('user:42'))).not.toContain('data:audio')
    expect(callChat).not.toHaveBeenCalled()
    expect(submitTool).not.toHaveBeenCalled()
  })
  it('aligns a short original-voice talk without ASR or a multi-part preview and retries just the render', async () => {
    vi.stubGlobal('OfflineAudioContext', class {
      async decodeAudioData() {
        const data = new Float32Array(8250 * 24)
        return { numberOfChannels: 1, length: data.length, getChannelData: () => data }
      }
    })
    const asr = { key: 'transcribe_audio:muse', tool: 'transcribe_audio', model: 'muse', name: 'Muse', capabilities: {} }
    const { agent } = await setup([...models, seedance, asr])
    const actor = { id: 'pic', name: '讲者', kind: 'image' as const, url: 'https://example.com/actor.png' }
    vi.mocked(agentJson).mockReset().mockResolvedValueOnce({ ready: true }).mockRejectedValueOnce(new Error('合成断开'))
      .mockResolvedValue({ url: 'https://example.org/short.mp4', timing: ['retimed'] })
    vi.mocked(prepareTool).mockImplementation(step => ({ model: step.model, kind: 'video', prompt: step.prompt }))
    vi.mocked(submitTool).mockResolvedValue({ task: { kind: 'video', id: '9' }, outputs: [] })
    vi.mocked(watchTool).mockResolvedValue([{ id: 'clip', kind: 'video', name: '原片', url: 'https://example.org/raw.mp4' }])
    await agent.send('按原声制作口播视频', 'writer', [{ ...recording, audioDuration: 8.25 }, actor], false)
    await until(() => !agent.busy.value)
    const run = agent.activeSession.value!.runs[0]
    expect(run.state).toBe('review')
    expect(run.steps.map(s => s.tool)).toEqual(['create_video'])
    expect(run.speech?.ends).toEqual([8250])
    expect(run.messages.join('')).not.toContain('分为 1 段')
    expect(callChat).not.toHaveBeenCalled()
    expect(submitTool).not.toHaveBeenCalled()
    await agent.resume(run, undefined, true)
    expect(submitTool).not.toHaveBeenCalled()
    await agent.resume(run)
    expect(run.error).toContain('合成断开')
    await agent.resume(run)
    expect(run.state, run.error).toBe('completed')
    expect(run.speech?.output?.url).toBe('https://example.org/short.mp4')
    expect(run.speech?.preview).toBeUndefined()
    expect(submitTool).toHaveBeenCalledOnce()
    expect(vi.mocked(agentJson).mock.calls.map(([path]) => path.split('/').at(-1))).toEqual(['ready', 'compose', 'compose'])
    expect(vi.mocked(agentJson).mock.calls[2][2]).toMatchObject({ clips: [{ id: 9, durationMs: 8250 }], audioData: recording.dataUrl })
  })
  it('reopens a restart-marked speech task, checks the existing clip and submits only the missing segment', async () => {
    vi.stubGlobal('OfflineAudioContext', class {
      async decodeAudioData() {
        const samples = new Float32Array(67200 * 24)
        return { numberOfChannels: 1, length: samples.length, getChannelData: () => samples }
      }
    })
    const restart = '系统重启,任务失败!'
    const clips = [26, 27, 28].map((id, i) => ({
      ...call('speech-' + i), tool: 'create_video', model: seedance.model, title: '第 ' + (i + 1) + ' 段',
      assetIds: ['voice', 'person'], outputs: [], state: ['completed', 'failed', 'planned'][i],
      task: i < 2 ? { kind: 'video', id: String(id) } : undefined, error: i === 1 ? restart : '',
    }))
    const run = {
      id: 'resume', state: 'failed', error: restart, prompt: '制作口播视频', model: 'writer', messages: [],
      references: [speaker, recording], steps: clips, voiceOver: { sampleId: 'voice', narration: [recording] },
      speech: { audioId: 'voice', digest: createHash('sha256').update('ID3').digest('hex'), ends: [18900, 40200, 67200], maxMs: 30000 },
    }
    storage.values.set('user:42', { version: 1, activeId: 'chat', sessions: [{ id: 'chat', title: '口播', runs: [run] }] })
    vi.mocked(agentJson).mockReset().mockImplementation(async path => {
      if (path.endsWith('/ready')) return { ready: true }
      if (path.endsWith('/frame')) return { image: 'data:image/jpeg;base64,AAAA' }
      return { url: 'https://example.org/final.mp4' }
    })
    vi.mocked(watchTool).mockRejectedValueOnce(new TaskFailed(restart)).mockResolvedValue([
      { id: 'clip', kind: 'video', name: '原片', url: 'https://example.org/raw.mp4' },
    ])
    vi.mocked(prepareTool).mockImplementation(step => ({ model: step.model, kind: 'video', prompt: step.prompt, body: { images: [speaker.url] } }))
    vi.mocked(submitTool).mockResolvedValue({ task: { kind: 'video', id: '28' }, outputs: [] })
    const { agent } = await setup([...models, seedance])
    const saved = agent.activeSession.value!.runs[0]
    expect(saved.state).toBe('paused')
    await agent.resume(saved)
    expect(saved.state).toBe('paused')
    expect(submitTool).not.toHaveBeenCalled()
    await agent.resume(saved)
    expect(saved.state, saved.error).toBe('completed')
    expect(vi.mocked(watchTool).mock.calls.map(([task]) => task.id)).toEqual(['27', '27', '28'])
    expect(submitTool).toHaveBeenCalledOnce()
    expect(vi.mocked(agentJson).mock.calls.find(([path]) => path.endsWith('/frame'))?.[2]).toMatchObject({ id: 27 })
    expect(saved.speech?.output?.url).toBe('https://example.org/final.mp4')
  })
  it('plans four segments, resumes an existing paid task and retries only composition after a disconnect', async () => {
    vi.stubGlobal('OfflineAudioContext', class {
      sampleRate = 24000
      async decodeAudioData() {
        const data = new Float32Array(90600 * 24)
        return { numberOfChannels: 1, sampleRate: 24000, length: data.length, duration: 90.6, getChannelData: () => data }
      }
    })
    const { agent } = await setup([...models, seedance])
    const actor = { id: 'pic', name: '讲者', kind: 'image' as const, url: 'https://example.com/actor.png' }
    let submitted = 0, merges = 0, frames = 0
    vi.mocked(agentJson).mockReset().mockImplementation(async path => {
      if (path.endsWith('/ready')) return { ready: true }
      if (path.endsWith('/frame')) {
        if (!frames++) throw new Error('提取失败')
        return { image: 'data:image/jpeg;base64,AAAA' }
      }
      if (!merges++) throw new Error('合成断开')
      return { url: 'https://example.com/final.mp4' }
    })
    vi.mocked(prepareTool).mockImplementation((step, model, refs) => ({
      kind: 'video', model: model.model, prompt: step.prompt, body: { images: [actor.url], audio: refs.find(a => a.kind === 'audio')?.dataUrl },
    }))
    vi.mocked(submitTool).mockImplementation(async () => ({ task: { kind: 'video', id: String(++submitted) }, outputs: [] }))
    vi.mocked(watchTool).mockRejectedValueOnce(new Error('断开')).mockResolvedValue([
      { id: 'video', kind: 'video', name: '片段', url: 'https://example.com/clip.mp4' },
    ])
    await agent.send('按原声制作 16:9 单人口播视频', 'writer', [recording, actor], false)
    await until(() => !agent.busy.value)
    const run = agent.activeSession.value!.runs[0]
    expect(run.state, run.error).toBe('review')
    expect(run.steps).toHaveLength(4)
    expect(submitted).toBe(0)
    expect(callChat).not.toHaveBeenCalled()
    await agent.resume(run)
    expect(run.state, run.error).toBe('paused')
    expect(submitted).toBe(1)
    const next = await setup([...models, seedance])
    const saved = next.agent.activeSession.value!.runs[0]
    await next.agent.resume(saved)
    expect(saved.error).toContain('尾帧')
    expect(saved.state).toBe('paused')
    expect(submitted).toBe(1)
    await next.agent.resume(saved)
    expect(saved.error).toContain('合成断开')
    expect(submitted).toBe(4)
    await next.agent.resume(saved)
    expect(saved.state, saved.error).toBe('completed')
    expect(saved.speech?.output?.url).toBe('https://example.com/final.mp4')
    expect(submitted).toBe(4)
    expect(watchTool).toHaveBeenCalledTimes(5)
    const calls = vi.mocked(submitTool).mock.calls
    expect(calls[0][0].body?.audio).toMatch(/^data:audio\/wav;base64,/)
    expect(calls[1][0].body?.images).toEqual([actor.url, 'data:image/jpeg;base64,AAAA'])
    expect(calls[1][0].prompt).toMatch(/图2.*尾帧.*首帧/)
    const requests = vi.mocked(agentJson).mock.calls.filter(([path]) => path.endsWith('/compose'))
    expect(requests).toHaveLength(2)
    expect(requests[0][2]).toEqual(requests[1][2])
    expect(requests[0][2]).toMatchObject({ audioData: recording.dataUrl, clips: [1, 2, 3, 4].map(id => ({ id })) })
    expect(JSON.stringify(storage.values.get('user:42'))).not.toContain('data:audio/wav')
    vi.mocked(agentJson).mockClear().mockResolvedValue({
      url: 'https://example.org/joined.mp4', timingVersion: 3, joined: [true, true, true], timing: Array(4).fill('retimed'),
    })
    await next.agent.resume(saved, undefined, 'rejoin')
    await next.agent.resume(saved, undefined, 'rejoin')
    expect(saved.speech?.output?.url).toBe('https://example.org/joined.mp4')
    expect(saved.messages.join('')).toContain('3 处')
    expect(vi.mocked(agentJson).mock.calls.map(([path]) => path)).toEqual(['/luma_video/speech/compose'])
    expect(submitted).toBe(4)
  })
  it('stores large uploads separately from per-step snapshots and scopes them to the account', async () => {
    const token = (id: number) => `header.${btoa(JSON.stringify({ id, exp: 4102444800 }))}.signature`
    const big = { ...recording, dataUrl: 'data:audio/mpeg;base64,' + 'A'.repeat(1024 * 1024) }
    const original = big.dataUrl
    await cacheRecording(big, token(42))
    expect(big).not.toHaveProperty('dataUrl')
    const signal = new AbortController().signal
    expect((await resolveReferenceAudio(big, signal, token(42))).dataUrl).toBe(original)
    await expect(resolveReferenceAudio(big, signal, token(2))).rejects.toThrow(/本机录音/)
  })
  it.each([
    ['seedance-2.5', 30, 30],
    ['seedance-2.0', 15, 60],
  ] as const)('plans the entire 15 minutes with %s, skipping an 8 minute transcriber', async (model, seconds, count) => {
    const video = { ...seedance, model, key: 'create_video:' + model,
      config: { ...seedance.config, model, capabilities: { supportsAudio: true, durations: [4, seconds] } } }
    const asr = { key: 'transcribe_audio:muse', tool: 'transcribe_audio', model: 'muse', name: 'Muse',
      capabilities: { convertToMonoWav: true, maxDuration: 480, maxUploadMB: 24 } }
    vi.stubGlobal('OfflineAudioContext', class {
      async decodeAudioData() {
        const data = new Float32Array(900 * 24000)
        return { numberOfChannels: 1, length: data.length, duration: 900, getChannelData: () => data }
      }
    })
    const { agent } = await setup([...models, video, asr])
    const actor = { id: 'pic', kind: 'image' as const, name: '人物', url: 'https://example.org/actor.jpg' }
    await agent.send('按原声制作演讲视频', 'writer', [{ ...recording, audioDuration: 900 }, actor], false)
    await until(() => !agent.busy.value)
    const run = agent.activeSession.value!.runs[0]
    expect(run.state, run.error).toBe('review')
    expect(run.steps).toHaveLength(count)
    expect(run.steps.every(step => step.tool === 'create_video' && step.parameters.duration === seconds)).toBe(true)
    expect(run.speech?.ends.at(-1)).toBe(900000)
    expect(submitTool).not.toHaveBeenCalled()
  })
  it('combines ordered recordings across reload, splits beyond six clips and only charges after review', async () => {
    vi.stubGlobal('OfflineAudioContext', class {
      async decodeAudioData(bytes: ArrayBuffer) {
        const data = new Float32Array(102000 * 24).fill(new Uint8Array(bytes)[0] === 65 ? 0.25 : -0.5)
        return { numberOfChannels: 1, length: data.length, duration: 102, getChannelData: () => data }
      }
    })
    const { agent } = await setup([...models, seedance])
    const voices = ['QQ==', 'Qg=='].map((b, i) => ({
      ...recording, id: 'v' + i, name: i + '.mp3', audioDuration: 102, dataUrl: 'data:audio/mpeg;base64,' + b,
    }))
    const actor = { id: 'pic', kind: 'image' as const, name: '讲者', url: 'https://example.org/p.jpg' }
    let submitted = 0
    vi.mocked(agentJson).mockReset().mockImplementation(async path => {
      if (path.endsWith('/ready')) return { ready: true, maxDurationMs: 900000, maxClips: 60 }
      if (path.endsWith('/frame')) return { image: 'data:image/jpeg;base64,AAAA' }
      if (path.endsWith('/compose')) return { pending: true, job: 'speech-test' }
      return { url: 'https://example.org/final.mp4' }
    })
    vi.mocked(prepareTool).mockImplementation(step => ({ model: step.model, kind: 'video', prompt: step.prompt, body: { images: [actor.url] } }))
    vi.mocked(submitTool).mockImplementation(async () => ({ task: { kind: 'video', id: String(++submitted) }, outputs: [] }))
    await agent.send('用这些录音制作口播视频', 'writer', [voices[1], actor, voices[0]], false)
    await until(() => !agent.busy.value)
    const run = agent.activeSession.value!.runs[0]
    expect(run.state, run.error).toBe('review')
    expect(run.speech?.audioIds).toEqual(['v1', 'v0'])
    expect(run.speech?.ends.at(-1)).toBe(204000)
    expect(run.steps).toHaveLength(7)
    expect(run.messages.join('')).toMatch(/1\.mp3.*0\.mp3/)
    vi.mocked(agentJson).mockResolvedValueOnce({ ready: true })
    await agent.resume(run)
    expect(run.error).toMatch(/合成服务/)
    expect(submitted).toBe(0)
    expect(callChat).not.toHaveBeenCalled()
    const { agent: next } = await setup([...models, seedance])
    const saved = next.activeSession.value!.runs[0]
    await next.resume(saved)
    expect(saved.state, saved.error).toBe('completed')
    expect(submitted).toBe(7)
    expect(vi.mocked(agentJson).mock.calls.at(-1)?.slice(0, 3)).toEqual(['/luma_video/speech/status', 'signed-token', { job: 'speech-test' }])
    const payload = vi.mocked(agentJson).mock.calls.find(([path]) => path.endsWith('/compose'))![2] as any
    expect(payload.clips).toHaveLength(7)
    expect(payload.deferred).toBe(true)
    const merged = Buffer.from(payload.audioData.split(',')[1], 'base64')
    expect(merged.length).toBe(44 + 204 * 24000 * 2)
    expect(merged.readInt16LE(44)).toBe(-16384)
    expect(merged.readInt16LE(44 + 102 * 24000 * 2)).toBe(8192)
    expect(JSON.stringify(storage.values.get('user:42'))).not.toContain('data:audio/wav')
  }, 10000)
  it('limits a preview to one video through reload and reuses it only after a separate confirmation', async () => {
    const asr = { key: 'transcribe_audio:muse', tool: 'transcribe_audio', model: 'muse', name: 'Muse', capabilities: {} }
    vi.stubGlobal('OfflineAudioContext', class {
      async decodeAudioData() {
        const samples = new Float32Array(90600 * 24)
        return { numberOfChannels: 1, length: samples.length, getChannelData: () => samples }
      }
    })
    const catalog = [...models, seedance, asr]
    const { agent } = await setup(catalog)
    vi.mocked(agentJson).mockReset().mockImplementation(async path => path.endsWith('/ready')
      ? { ready: true } : { url: 'https://example.org/output.mp4' })
    vi.mocked(prepareTool).mockImplementation(step => ({ model: step.model, kind: 'video', prompt: step.prompt, body: { images: ['https://example.org/p.jpg'] } }))
    let submissions = 0
    vi.mocked(submitTool).mockImplementation(async () => ({ task: { kind: 'video', id: String(++submissions) }, outputs: [] }))
    vi.mocked(watchTool).mockRejectedValueOnce(new Error('网络断开')).mockResolvedValue([
      { id: 'clip', kind: 'video', name: '片段', url: 'https://example.org/clip.mp4' },
    ])
    await agent.send('制作口播视频', 'writer', [recording, { id: 'pic', kind: 'image', name: '人物图', url: 'https://example.org/p.jpg' }], false)
    await until(() => !agent.busy.value)
    const run = agent.activeSession.value!.runs[0]
    expect(run.steps[0].tool).toBe('transcribe_audio')
    await agent.resume(run, undefined, true)
    expect(run.state).toBe('paused')
    expect(vi.mocked(prepareTool).mock.calls[0][0].tool).toBe('create_video')
    const next = (await setup(catalog)).agent
    const saved = next.activeSession.value!.runs[0]
    await next.resume(saved)
    expect(saved.state, saved.error).toBe('review')
    expect(saved.speech?.preview?.url).toBe('https://example.org/output.mp4')
    expect(saved.steps.slice(1).every(step => step.state === 'planned')).toBe(true)
    expect(submissions).toBe(1)
    const payload = vi.mocked(agentJson).mock.calls.find(([path]) => path.endsWith('/compose'))![2] as any
    expect(payload.clips).toEqual([{ id: 1, durationMs: saved.speech!.ends[0] }])
    expect(payload.audioData).toMatch(/^data:audio\/wav;base64,/)
    await agent.resume(run)
    expect(submissions).toBe(1)
    vi.mocked(agentJson).mockClear().mockImplementation(async () => ({ url: 'https://example.org/retimed.mp4', timing: ['retimed'], timingVersion: 2 }))
    await next.resume(saved, undefined, 'realign')
    expect(saved.state).toBe('review')
    expect(saved.speech?.preview?.url).toBe('https://example.org/retimed.mp4')
    expect(saved.speech?.previewTimingVersion).toBe(2)
    await next.resume(saved, undefined, 'realign')
    expect(saved.messages.join('')).toContain('校准')
    expect(vi.mocked(agentJson).mock.calls.map(([path]) => path)).toEqual(['/luma_video/speech/compose'])
    expect(vi.mocked(agentJson).mock.calls[0][2]).toEqual(payload)
    expect(submissions).toBe(1)
    vi.mocked(agentJson).mockImplementation(async path => path.endsWith('/ready')
      ? { ready: true } : path.endsWith('/frame') ? { image: 'data:image/jpeg;base64,AAAA' } : { url: 'https://example.org/final.mp4', timing: ['retimed', 'unverified', 'matched', 'matched'] })
    await next.resume(saved)
    expect(saved.state).toBe('completed')
    expect(submissions).toBe(4)
    expect(saved.messages.join('')).toMatch(/第 2 段.*未能/)
  })
  it('does not block an unrelated request to discard the original sound', async () => {
    const { agent } = await setup([...models, seedance])
    vi.mocked(callChat).mockReset().mockResolvedValue(plan([]))
    await agent.send('制作口播视频，不用原声', 'writer', [recording], false)
    await until(() => !agent.busy.value)
    expect(agent.activeSession.value!.runs[0].state).toBe('completed')
    expect(callChat).toHaveBeenCalledOnce()
  })
  it('offers local uploads and personal creations, and sends selected results without re-uploading', async () => {
    mockChatCatalog()
    vi.mocked(uploadFileDirect).mockClear()
    vi.mocked(callChat).mockReset().mockResolvedValue(plan([]))
    const wrapper = shallowMount(AgentWorkspace, { global: { stubs: { RouterLink: true } } })
    try {
      await flushPromises()
      const dropdown = wrapper.getComponent(NDropdown)
      expect(dropdown.props('options')?.map(item => item.label)).toEqual(['本地上传', '我的创作'])
      const upload = vi.spyOn(wrapper.get('input[type=file]').element as HTMLInputElement, 'click')
      dropdown.vm.$emit('select', 'upload')
      await flushPromises()
      expect(upload).toHaveBeenCalledOnce()
      dropdown.vm.$emit('select', 'creations')
      await flushPromises()
      const picker = wrapper.getComponent(CreationPicker)
      const image = { id: 'image-1', kind: 'image', name: '角色', url: 'https://example.com/role.png' }
      const script = { id: 'text-1', kind: 'text', name: '文案', text: '你好' }
      picker.vm.$emit('confirm', [image, { ...image, id: 'duplicate' }, script])
      await flushPromises()
      expect(wrapper.findAll('.ca-reference-chips > div')).toHaveLength(2)
      expect(uploadFileDirect).not.toHaveBeenCalled()
      dropdown.vm.$emit('select', 'creations')
      await flushPromises()
      const reopened = wrapper.getComponent(CreationPicker)
      expect(reopened.props('references')).toMatchObject([image, script])
      reopened.vm.$emit('close')
      await typePrompt(wrapper.get<HTMLDivElement>('.ca-prompt'), '结合这些素材写故事')
      await wrapper.get<HTMLDivElement>('.ca-prompt').trigger('keydown', { key: 'Enter' })
      await until(() => wrapper.text().includes('本轮完成'))
      const refs = storage.values.get('user:42').sessions[0].runs[0].references
      expect(refs).toMatchObject([{ kind: 'image', url: image.url }, { kind: 'text', text: '你好' }])
    } finally {
      wrapper.unmount()
    }
  })
  it('inserts a material at the cursor by keyboard or click without submitting the prompt', async () => {
    mockChatCatalog()
    const wrapper = shallowMount(AgentWorkspace, { global: { stubs: { RouterLink: true } }, attachTo: document.body })
    try {
      await flushPromises()
      wrapper.getComponent(NDropdown).vm.$emit('select', 'creations')
      await flushPromises()
      wrapper.getComponent(CreationPicker).vm.$emit('confirm', [
        { id: 'voice', kind: 'audio', name: '3.mp3', url: 'https://example.org/3.mp3' },
        { id: 'pic', kind: 'image', name: '角色图', url: 'https://example.org/p.jpg' },
      ])
      await flushPromises()
      const editor = wrapper.get<HTMLDivElement>('.ca-prompt')
      await typePrompt(editor, '原声是@3.mp')
      expect(wrapper.findAll('.ca-mention-menu [role="option"]')).toHaveLength(1)
      await editor.trigger('keydown', { key: 'Enter' })
      expect(serializeNodeToPromptText(editor.element)).toBe('原声是@音频1 ')
      expect(callChat).not.toHaveBeenCalled()
      await typePrompt(editor, '原声是@音频1 ，就是演讲人物')
      setCaretByTextOffset(editor.element, 9)
      await wrapper.get('[aria-label="引用素材"]').trigger('click')
      await wrapper.get('.ca-mention-menu [role="option"]:last-child').trigger('click')
      expect(serializeNodeToPromptText(editor.element)).toBe('原声是@音频1 ，@图1 就是演讲人物')
      expect(promptSelection(editor.element)?.start).toBe(13)
      expect(editor.get('.media-mention-chip.image img').attributes('src')).toContain('p.jpg')
      expect(editor.get('.media-mention-chip.audio').attributes('title')).toContain('3.mp3')
      setCaretByTextOffset(editor.element, 12)
      await editor.trigger('keydown', { key: 'Backspace' })
      expect(serializeNodeToPromptText(editor.element)).toBe('原声是@音频1 ， 就是演讲人物')
      await editor.get('[aria-label="移除引用 @音频1"]').trigger('click')
      expect(editor.find('.media-mention-chip').exists()).toBe(false)
      expect(wrapper.findAll('.ca-reference-chips > div')).toHaveLength(2)
      await typePrompt(editor, 'test@example.com')
      expect(wrapper.find('.ca-mention-menu').exists()).toBe(false)
      await typePrompt(editor, '使用＠')
      await editor.trigger('keydown', { key: 'Enter', isComposing: true })
      expect(serializeNodeToPromptText(editor.element)).toBe('使用＠')
      expect(wrapper.find('.ca-mention-menu').exists()).toBe(true)
      await editor.trigger('keydown', { key: 'ArrowDown' })
      await editor.trigger('keydown', { key: 'Enter' })
      expect(serializeNodeToPromptText(editor.element)).toBe('使用@音频1 ')
      await typePrompt(editor, '@')
      await editor.trigger('keydown', { key: 'Escape' })
      expect(wrapper.find('.ca-mention-menu').exists()).toBe(false)
      await typePrompt(editor, '使用@图8')
      await editor.trigger('keydown', { key: 'Enter' })
      await flushPromises()
      expect(wrapper.text()).toContain('@图8 没有对应的素材')
      expect(callChat).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })
  it('allows correcting a short recording in place, then plans only the replacement on explicit send', async () => {
    const video = { ...seedance.config, scene: 'video' as const, id: 1, enabled: 1, visible: 1, sort: 0,
      capabilities: { ...seedance.config.capabilities, runtimeMode: 'seedanceModel', inputSchema: 'generic-video' } }
    const chat = { ...video, scene: 'chat' as const, model: 'writer', capabilities: {} }
    vi.mocked(fetchModelDisplayConfig).mockImplementation(async scene => ({
      data: scene === 'video' ? [video] : scene === 'chat' ? [chat] : [],
    }))
    vi.mocked(fetchAudioModels).mockResolvedValue({ data: [] })
    vi.stubGlobal('OfflineAudioContext', class {
      async decodeAudioData(bytes: ArrayBuffer) {
        const data = new Float32Array(bytes.byteLength * 24000)
        return { numberOfChannels: 1, length: data.length, getChannelData: () => data }
      }
    })
    const wrapper = shallowMount(AgentWorkspace, { attachTo: document.body, global: { stubs: { RouterLink: true } } })
    try {
      await flushPromises()
      wrapper.getComponent(NDropdown).vm.$emit('select', 'creations')
      await flushPromises()
      wrapper.getComponent(CreationPicker).vm.$emit('confirm', [
        { id: 'pic', kind: 'image', name: '讲者', url: 'https://example.org/p.jpg' },
        { ...recording, dataUrl: 'data:audio/mpeg;base64,QQ==' },
      ])
      await flushPromises()
      const editor = wrapper.get<HTMLDivElement>('.ca-prompt')
      const prompt = '用 @图1 按原声制作口播视频，录音为 @音频1'
      await typePrompt(editor, prompt)
      await editor.trigger('keydown', { key: 'Enter' })
      await until(() => wrapper.find('[data-run-state="failed"]').exists())
      expect(wrapper.get('.ca-run-error').text()).toContain('短于 2 秒')
      await wrapper.get('.ca-run-actions button').trigger('click')
      await flushPromises()
      expect(serializeNodeToPromptText(editor.element)).toBe(prompt)
      wrapper.get('.ca-reference-chips').getComponent(NDropdown).vm.$emit('select', 'upload')
      await flushPromises()
      const file = wrapper.get<HTMLInputElement>('input[type=file]')
      expect(file.element.multiple).toBe(false)
      Object.defineProperty(file.element, 'files', { value: [new File(['12345'], '新录音.wav', { type: 'audio/wav' })] })
      await file.trigger('change')
      await until(() => wrapper.find('.ca-prompt .audio[title*="新录音.wav"]').exists())
      expect(wrapper.findAll('.ca-run')).toHaveLength(1)
      await wrapper.get('.ca-send').trigger('click')
      await until(() => wrapper.find('[data-run-state="review"]').exists())
      const [original, corrected] = storage.values.get('user:42').sessions[0].runs
      expect(original.references[1].name).toBe('1.mp3')
      expect(corrected.references[1].name).toBe('新录音.wav')
      expect(corrected.speech.ends).toEqual([5000])
      expect(corrected.steps[0].assetIds).toEqual(['pic', corrected.references[1].id])
      expect(corrected.steps[0].prompt.match(/按原声制作口播视频/g)).toHaveLength(1)
      expect(callChat).not.toHaveBeenCalled()
      expect(submitTool).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })
  it('restores a rejected recording for editing and replaces it without losing mentions or resubmitting', async () => {
    mockChatCatalog()
    const run = {
      id: 'run', model: 'gpt-5-mini', pinnedModel: 'create_text:deepseek-flash-official', review: true,
      prompt: '用 @图1 按 @音频1 原声制作口播视频', state: 'failed', error: '口播录音不能短于 2 秒，请更换录音。',
      messages: [], steps: [], references: [
        { id: 'pic', kind: 'image', name: '讲者', url: 'https://example.org/img.png' },
        { id: 'short', kind: 'audio', name: '短录音', localAudio: true },
      ],
    }
    storage.values.set('user:42', {
      version: 1, activeId: 'chat', sessions: [{ id: 'chat', title: '口播', runs: [run] }],
    })
    const wrapper = shallowMount(AgentWorkspace, { attachTo: document.body, global: { stubs: { RouterLink: true } } })
    try {
      await flushPromises()
      const edit = wrapper.get('.ca-run-actions button')
      expect(edit.text()).toBe('重新编辑')
      await edit.trigger('click')
      await flushPromises()
      const editor = wrapper.get<HTMLDivElement>('.ca-prompt')
      expect(document.activeElement).toBe(editor.element)
      expect(serializeNodeToPromptText(editor.element)).toBe(run.prompt)
      expect(editor.findAll('.media-mention-chip')).toHaveLength(2)
      expect(wrapper.get<HTMLInputElement>('.ca-review-toggle input').element.checked).toBe(true)
      expect(wrapper.get('.ca-model-select').attributes('value')).toBe(run.pinnedModel)
      expect(wrapper.get('[aria-label="Agent 对话模型"]').attributes('value')).toBe(run.model)
      wrapper.get('.ca-reference-chips').getComponent(NDropdown).vm.$emit('select', 'creations')
      await flushPromises()
      const picker = wrapper.getComponent(CreationPicker)
      expect(picker.props('replaceAudio')).toBe(true)
      picker.vm.$emit('confirm', [{ id: 'new', kind: 'audio', name: '完整录音', url: 'https://example.org/new.mp3' }])
      await flushPromises()
      expect(editor.get('.media-mention-chip.audio').attributes('title')).toContain('完整录音')
      expect(serializeNodeToPromptText(editor.element)).toBe(run.prompt)
      expect(wrapper.get('.ca-user').text()).toContain('短录音')
      expect(callChat).not.toHaveBeenCalled()
      expect(submitTool).not.toHaveBeenCalled()
      await typePrompt(editor, '修改后的内容')
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
      try {
        await edit.trigger('click')
        expect(confirm).toHaveBeenCalledOnce()
        expect(serializeNodeToPromptText(editor.element)).toBe('修改后的内容')
      } finally {
        confirm.mockRestore()
      }
    } finally {
      wrapper.unmount()
    }
  })
  it('lets the user reorder only the recordings while preserving picture order', async () => {
    mockChatCatalog()
    const wrapper = shallowMount(AgentWorkspace, { global: { stubs: { RouterLink: true } } })
    try {
      await flushPromises()
      wrapper.getComponent(NDropdown).vm.$emit('select', 'creations')
      await flushPromises()
      const files = ['开场', '人物', '结尾'].map((name, i) => ({
        name, id: String(i), kind: i === 1 ? 'image' : 'audio', url: 'https://example.org/' + i,
      }))
      wrapper.getComponent(CreationPicker).vm.$emit('confirm', files)
      await flushPromises()
      const editor = wrapper.get<HTMLDivElement>('.ca-prompt')
      await typePrompt(editor, '先@音频1 再@音频2 ，由@图1 演讲')
      await wrapper.get('[aria-label="前移 结尾"]').trigger('click')
      expect(serializeNodeToPromptText(editor.element)).toBe('先@音频2 再@音频1 ，由@图1 演讲')
      expect(wrapper.findAll('.ca-reference-chips span').map(el => el.text())).toEqual(['结尾', '人物', '开场'])
      await wrapper.get('[aria-label="后移 结尾"]').trigger('click')
      expect(wrapper.findAll('.ca-reference-chips span').map(el => el.text())).toEqual(['开场', '人物', '结尾'])
      await wrapper.get('[aria-label="移除 开场"]').trigger('click')
      expect(serializeNodeToPromptText(editor.element)).toBe('先 再@音频1 ，由@图1 演讲')
    } finally {
      wrapper.unmount()
    }
  })
  it('opens the speech form, accepts an empty setup and continues a topic in the composer', async () => {
    mockChatCatalog()
    const wrapper = shallowMount(AgentWorkspace, { attachTo: document.body, global: { stubs: { RouterLink: true } } })
    try {
      await flushPromises()
      const starter = wrapper.findAll('.ca-starters button').find(button => button.text().includes('制作口播视频'))
      expect(starter).toBeDefined()
      await starter!.trigger('click')
      const input = wrapper.get<HTMLDivElement>('.ca-prompt').element
      const dialog = wrapper.getComponent(SpeechSetupDialog)
      expect(serializeNodeToPromptText(input)).toBe('')
      dialog.vm.$emit('confirm', { brief: { mode: 'script', content: 'topic', text: '' }, references: [] })
      await until(() => wrapper.text().includes('填写主题'))
      expect(wrapper.findComponent(SpeechSetupDialog).exists()).toBe(false)
      input.textContent = '前端技术栈'
      await wrapper.get('.ca-prompt').trigger('input')
      await wrapper.get('.ca-send').trigger('click')
      await until(() => wrapper.text().includes('选择出镜角色'))
      expect(wrapper.text()).toContain('前端技术栈')
      await wrapper.get('.ca-run-actions button').trigger('click')
      expect(wrapper.getComponent(SpeechSetupDialog).props('initial')?.brief.text).toBe('前端技术栈')
      expect(submitTool).not.toHaveBeenCalled()
      expect(callChat).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })
  it('finishes a saved video task when the planner splits its final message and completion status', async () => {
    const steps = [
      {
        ...call('write'), tool: 'create_text', model: 'writer', state: 'completed',
        outputs: [{ id: 'text', kind: 'text', name: '设定', text: '飞船' }],
      },
      {
        ...call(), state: 'completed',
        outputs: [{ id: 'poster', kind: 'image', name: '主视觉', url: 'https://cdn.example/a.png' }],
      },
      {
        ...call('video'), tool: 'create_video', model: 'seedance-2.0-fast', state: 'running',
        task: { kind: 'video', id: '3' }, outputs: [],
      },
    ]
    const saved = {
      id: 'run', model: 'writer', prompt: '星际飞船', state: 'running', rounds: 2, messages: [], references: [], steps,
    }
    storage.values.set('user:42', {
      version: 1, activeId: 'chat', sessions: [{ id: 'chat', title: '星际飞船', runs: [saved] }],
    })
    vi.mocked(watchTool).mockResolvedValueOnce([{ id: 'clip', kind: 'video', name: '短片', url: 'https://cdn.example/a.mp4' }])
    vi.mocked(callChat).mockReset().mockResolvedValue('{"message":"三件作品已生成"}, {"calls": [], "done": true}')
    const { agent } = await setup()
    const run = agent.activeSession.value!.runs[0]
    await agent.resume(run)
    expect(run.state, run.error).toBe('completed')
    expect(run.messages).toEqual(['三件作品已生成'])
    expect(run.steps.map(step => step.outputs[0].id)).toEqual(['text', 'poster', 'clip'])
    expect(storage.values.get('user:42').sessions[0].runs[0].state).toBe('completed')
    await agent.resume(run)
    expect(callChat).toHaveBeenCalledOnce()
    expect(watchTool).toHaveBeenCalledOnce()
    expect(submitTool).not.toHaveBeenCalled()
  })
  it('sends a prompt with reference files on Enter without crypto.randomUUID', async () => {
    vi.stubGlobal('crypto', { getRandomValues: webcrypto.getRandomValues.bind(webcrypto) })
    mockChatCatalog()
    vi.mocked(uploadFileDirect).mockResolvedValue({ data: 'https://cdn.example/flower.png' })
    vi.mocked(callChat).mockReset().mockResolvedValue(plan([]))
    const wrapper = shallowMount(AgentWorkspace, { global: { stubs: { RouterLink: true } } })
    try {
      await flushPromises()
      const files = [
        new File(['img'], 'flower.png', { type: 'image/png' }),
        new File(['audio'], 'note.wav', { type: 'audio/wav' }),
      ]
      await wrapper.get('.ca-composer').trigger('drop', { dataTransfer: { files } })
      await until(() => wrapper.findAll('.ca-reference-chips > div').length === 2)
      const input = wrapper.get<HTMLDivElement>('.ca-prompt')
      await typePrompt(input, '描述花朵')
      await input.trigger('keydown', { key: 'Enter' })
      await until(() => wrapper.text().includes('本轮完成'))
      const session: AgentSession = storage.values.get('user:42').sessions[0]
      const run = session.runs[0]
      expect(run.prompt).toBe('描述花朵')
      const ids = [session.id, run.id, ...run.references.map(asset => asset.id)]
      expect(new Set(ids).size).toBe(4)
    } finally {
      wrapper.unmount()
    }
  })
  it('preserves SHA-256 duplicate detection without crypto.subtle', async () => {
    vi.stubGlobal('crypto', { getRandomValues: webcrypto.getRandomValues.bind(webcrypto) })
    const { agent } = await setup()
    await agent.send('画一张海报', 'writer', [], false)
    await until(() => !agent.busy.value)
    const run = agent.activeSession.value!.runs[0]
    expect(run.state, run.error).toBe('completed')
    const prepared = vi.mocked(prepareTool).mock.results[0].value
    expect(run.steps[0].fingerprint).toBe(createHash('sha256').update(JSON.stringify(prepared)).digest('hex'))
  })
  it('assigns distinct IDs to generated assets without crypto.randomUUID', () => {
    vi.stubGlobal('crypto', { getRandomValues: webcrypto.getRandomValues.bind(webcrypto) })
    const first = makeOutput('text', '标题', 'writer', { text: '一' })
    const second = makeOutput('text', '标题', 'writer', { text: '二' })
    expect(first.id).not.toBe(second.id)
  })
  it('keeps the restored error in view as media loads until the reader scrolls up', async () => {
    mockChatCatalog()
    const run = {
      id: 'run', model: 'deepseek-flash-official', prompt: '星际飞船', state: 'paused', error: '方案执行失败',
      messages: [], steps: [], references: [],
    }
    storage.values.set('user:42', {
      version: 1, activeId: 'chat', sessions: [{ id: 'chat', title: '星际飞船', runs: [run] }],
    })
    const observers = new Map<Element, () => void>()
    vi.stubGlobal('ResizeObserver', class {
      constructor(private notify: () => void) {}
      observe(target: Element) { observers.set(target, this.notify) }
      disconnect() { observers.clear() }
    })
    const wrapper = shallowMount(AgentWorkspace, { global: { stubs: { RouterLink: true } } })
    try {
      const timeline = wrapper.get('.ca-timeline')
      const el = timeline.element
      let height = 900, top = 0
      Object.defineProperties(el, {
        clientHeight: { value: 500 },
        scrollHeight: { get: () => height },
        scrollTop: { get: () => top, set: (value: number) => { top = Math.min(value, height - 500) } },
      })
      await flushPromises()
      const content = wrapper.get('.ca-conversation').element
      expect(wrapper.get('.ca-run-error').text()).toBe(run.error)
      expect(el.scrollTop).toBe(400)
      height += 500
      observers.get(content)?.()
      expect(el.scrollTop).toBe(900)
      // A scroll event from the previous automatic scroll may arrive after layout grows.
      height += 300
      await timeline.trigger('scroll')
      observers.get(content)?.()
      expect(el.scrollTop).toBe(1200)
      el.scrollTop = 350
      await timeline.trigger('scroll')
      height += 200
      observers.get(content)?.()
      expect(el.scrollTop).toBe(350)
      el.scrollTop = 1400
      await timeline.trigger('scroll')
      height += 200
      observers.get(content)?.()
      expect(el.scrollTop).toBe(1600)
      expect(callChat).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
    expect(observers.size).toBe(0)
  })
  describe('speech progress', () => {
    function openSpeech(state = 'running', current = 'running', error = '') {
      mockChatCatalog()
      const steps = ['识别句子并微调切点', '第 1 段 · 0:00.0 — 0:18.9', '第 2 段 · 0:18.9 — 0:40.2', '第 3 段 · 0:40.2 — 1:07.2']
        .map((title, i) => ({
          ...call(String(i)), title, tool: i ? 'create_video' : 'transcribe_audio', outputs: [],
          state: i < 2 || current === 'completed' ? 'completed' : i === 2 ? current : 'planned',
          ...(i === 2 && ['running', 'failed'].includes(current) ? { task: { kind: 'video', id: '27' }, progress: 65 } : {}),
        }))
      const run = {
        id: 'run', state, prompt: '制作口播视频', messages: [], references: [], steps, error,
        speech: { audioId: 'a', ends: [18900, 40200, 67200] },
      }
      storage.values.set('user:42', {
        version: 1, activeId: 'chat', sessions: [{ id: 'chat', title: '口播', runs: [run] }],
      })
      return shallowMount(AgentWorkspace, { global: { stubs: { RouterLink: true } } })
    }

    it.each([
      ['failed', '系统重启,任务失败!', '本地记录显示第 2 段失败', '本地失败'],
      ['completed', '', '第 2 段已生成', '已生成'],
      ['processing', '', '第 2 段已提交', '已提交'],
      ['offline', '', '第 2 段结果待核对', '待核对'],
    ])('checks a restored task once without submitting or implying active progress (%s)', async (state, message, title, label) => {
      const event = { id: '27', state, message, videoUrl: state === 'completed' ? 'https://cdn.example.org/2.mp4' : '' }
      if (state === 'offline') vi.mocked(agentFetch).mockRejectedValueOnce(new Error('offline'))
      else vi.mocked(agentFetch).mockResolvedValueOnce(new Response('data: ' + JSON.stringify(event) + '\n\n'))
      const view = openSpeech()
      try {
        await flushPromises()
        expect(view.get('.ca-plan [role="status"]').text()).toContain(title)
        expect(view.findAll('.ca-step-status').map(node => node.text())).toEqual(['已完成', '已完成', label, '未提交'])
        expect(view.get('.ca-plan-heading').text()).toContain(state === 'completed' ? '3 / 4' : '2 / 4')
        expect(view.text()).not.toMatch(/生成中|65%/)
        expect(view.get('.ca-run-actions .ca-primary').text()).toBe('继续')
        expect(agentFetch).toHaveBeenCalledExactlyOnceWith('/luma_video/stream/27', expect.any(String), { signal: expect.any(AbortSignal) })
        expect(watchTool).not.toHaveBeenCalled()
        expect(submitTool).not.toHaveBeenCalled()
        if (state === 'failed') expect(view.get('.ca-plan [role="status"]').text()).toContain('重启')
      } finally { view.unmount() }
    })

    it.each([
      ['paused', 'planned', '第 2 段尚未提交', '未提交'],
      ['failed', 'failed', '第 2 段生成失败', '生成失败'],
      ['running', 'submitting', '第 2 段提交结果待核对', '待核对'],
      ['paused', 'completed', '合成已中断', '已完成'],
    ])('distinguishes %s / %s without looking up an unrelated task', async (state, step, title, label) => {
      const view = openSpeech(state, step, state === 'failed' ? '视频处理失败' : '')
      try {
        await flushPromises()
        expect(view.get('.ca-plan [role="status"]').text()).toContain(title)
        expect(view.findAll('.ca-step-status')[2].text()).toBe(label)
        expect(agentFetch).not.toHaveBeenCalled()
        expect(submitTool).not.toHaveBeenCalled()
      } finally { view.unmount() }
    })
  })
  it('shows the KM default on the resume button before retrying a saved GPT failure', async () => {
    mockChatCatalog()
    const paused = {
      id: 'run', model: 'gpt-5-mini', prompt: '温馨小屋', state: 'paused', rounds: 1, error: 'HTTP 503',
      messages: [], steps: [], references: [],
    }
    storage.values.set('user:42', {
      version: 1, activeId: 'chat', sessions: [{ id: 'chat', title: '温馨小屋', runs: [paused] }],
    })
    vi.mocked(callChat).mockReset().mockResolvedValue(plan([]))
    const wrapper = shallowMount(AgentWorkspace, { global: { stubs: { RouterLink: true } } })
    try {
      await flushPromises()
      const button = wrapper.get('.ca-run-actions .ca-primary')
      expect(button.text()).toBe('改用 deepseek-flash-official 继续')
      expect(callChat).not.toHaveBeenCalled()
      await button.trigger('click')
      await until(() => wrapper.text().includes('本轮完成'))
      expect(vi.mocked(callChat).mock.calls.map(args => args[0])).toEqual(['deepseek-flash-official'])
      expect(wrapper.text()).not.toContain('HTTP 503')
      expect(submitTool).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })
  it('switches the planner only on explicit resume after a failed call, including after reload', async () => {
    vi.mocked(callChat).mockReset().mockRejectedValueOnce(new Error('HTTP 503')).mockResolvedValue(plan([]))
    const first = await setup()
    await first.agent.send('温馨小屋', 'writer', [], false)
    await until(() => !first.agent.busy.value)
    first.scope.stop()
    const { agent } = await setup()
    const run = agent.activeSession.value!.runs[0]
    expect(run.state).toBe('paused')
    expect(callChat).toHaveBeenCalledOnce()
    await agent.resume(run, 'backup')
    expect(vi.mocked(callChat).mock.calls.map(args => args[0])).toEqual(['writer', 'backup'])
    expect(run.state).toBe('completed')
    expect(run.error).toBeFalsy()
    expect(storage.values.get('user:42').sessions[0].runs[0].model).toBe('backup')
    expect(submitTool).not.toHaveBeenCalled()
  })
  it('completes a plan, saves submission before charging, feeds observations back and blocks double-click', async () => {
    const { agent } = await setup()
    vi.mocked(submitTool).mockImplementation(async () => {
      expect(storage.values.get('user:42').sessions[0].runs[0].steps[0].state).toBe('submitting')
      return { task: { kind: 'image', id: '42' }, outputs: [] }
    })
    await Promise.all([agent.send('画一张海报', 'writer', [], false), agent.send('画一张海报', 'writer', [], false)])
    await until(() => !agent.busy.value)
    expect(submitTool).toHaveBeenCalledOnce()
    expect(watchTool).toHaveBeenCalledOnce()
    expect(callChat).toHaveBeenCalledTimes(2)
    expect(vi.mocked(callChat).mock.calls[1][1]).toContain('output')
    expect(agent.activeSession.value?.runs[0].state).toBe('completed')
  })
  it('executes no creation until an entire review plan is approved', async () => {
    const { agent } = await setup()
    await agent.send('海报', 'writer', [], true)
    await until(() => !agent.busy.value)
    const run = agent.activeSession.value!.runs[0]
    expect(run.state).toBe('review')
    expect(submitTool).not.toHaveBeenCalled()
    await agent.resume(run)
    expect(submitTool).toHaveBeenCalledOnce()
    expect(run.state).toBe('completed')
  })
  it('resumes a disconnected task after reload by querying its existing ID only', async () => {
    vi.mocked(watchTool).mockRejectedValueOnce(new Error('connection closed'))
    const first = await setup()
    await first.agent.send('海报', 'writer', [], false)
    await until(() => !first.agent.busy.value)
    first.scope.stop()
    const second = await setup()
    const run = second.agent.activeSession.value!.runs[0]
    expect(run.state).toBe('paused')
    expect(run.steps[0].task?.id).toBe('42')
    await second.agent.resume(run, 'backup')
    expect(run.model).toBe('writer')
    expect(submitTool).toHaveBeenCalledOnce()
    expect(watchTool).toHaveBeenCalledTimes(2)
    expect(run.state).toBe('completed')
  })
  it('never automatically repeats a submission with an unknown outcome', async () => {
    vi.mocked(submitTool).mockRejectedValue(new Error('timeout'))
    const { agent } = await setup()
    await agent.send('海报', 'writer', [], false)
    await until(() => !agent.busy.value)
    const run = agent.activeSession.value!.runs[0]
    expect(run.state).toBe('uncertain')
    await agent.resume(run)
    expect(submitTool).toHaveBeenCalledOnce()
    expect(watchTool).not.toHaveBeenCalled()
  })
  it('preserves a returned task ID when stopped during submission and continues without resubmitting', async () => {
    let resolve: any
    vi.mocked(submitTool).mockImplementation(() => new Promise((r) => (resolve = r)))
    const { agent } = await setup()
    await agent.send('海报', 'writer', [], false)
    await until(() => !!resolve)
    agent.stop()
    resolve({ task: { kind: 'image', id: 'paused-id' }, outputs: [] })
    await until(() => !agent.busy.value)
    const run = agent.activeSession.value!.runs[0]
    expect(run.state).toBe('paused')
    expect(run.steps[0].task?.id).toBe('paused-id')
    expect(watchTool).not.toHaveBeenCalled()
    await agent.resume(run)
    expect(submitTool).toHaveBeenCalledOnce()
    expect(run.state).toBe('completed')
  })
  it('does not mix accounts or start a dependent task after account change', async () => {
    let resolve: any
    vi.mocked(submitTool).mockImplementation(() => new Promise((r) => (resolve = r)))
    const { agent, identity } = await setup()
    await agent.send('私人海报', 'writer', [], false)
    await until(() => !!resolve)
    identity.id = '43'
    identity.token = 'other-token'
    await flushPromises()
    resolve({ task: { kind: 'image', id: 'owned-42' }, outputs: [] })
    await flushPromises()
    expect(agent.sessions.value.every((session) => !session.runs.length)).toBe(true)
    expect(watchTool).not.toHaveBeenCalled()
    await until(() => storage.values.get('user:42')?.sessions[0]?.runs[0]?.steps[0]?.task?.id === 'owned-42')
    expect(storage.values.get('user:43').sessions.every((s: any) => !s.runs.length)).toBe(true)
  })
  it('blocks paid execution when durable storage fails', async () => {
    const { agent } = await setup()
    await flushPromises()
    storage.setItem.mockRejectedValue(new Error('quota'))
    await agent.send('海报', 'writer', [], false)
    await until(() => !agent.busy.value)
    expect(callChat).not.toHaveBeenCalled()
    expect(submitTool).not.toHaveBeenCalled()
    expect(agent.storageError.value).toContain('保存失败')
  })
  it('feeds a prior step output to the next tool and enforces a pinned model', async () => {
    vi.mocked(callChat)
      .mockReset()
      .mockResolvedValueOnce(
        plan([
          { ...call('write'), tool: 'create_text', model: 'writer' },
          { ...call(), inputSteps: ['write'] },
        ]),
      )
      .mockResolvedValue(plan([]))
    vi.mocked(prepareTool).mockImplementation((call) => ({
      model: call.model,
      prompt: call.id,
      kind: 'image',
      path: '/queue/test',
    }))
    vi.mocked(submitTool)
      .mockResolvedValueOnce({ outputs: [{ id: 'script', kind: 'text', name: 'script', text: '花店宣传文案' }] })
      .mockResolvedValueOnce({
        outputs: [{ id: 'image', kind: 'image', name: 'image', url: 'https://cdn.example/a.png' }],
      })
    const { agent } = await setup()
    await agent.send('写文案再画图', 'writer', [], false)
    await until(() => !agent.busy.value)
    expect(vi.mocked(prepareTool).mock.calls[1][2][0].text).toBe('花店宣传文案')
    expect(submitTool).toHaveBeenCalledTimes(2)
  })
})

describe('Agent guardrails and run limits', () => {
  it('blocks a changed model in the whole plan when the user pins a model', async () => {
    const { agent } = await setup()
    await agent.send('海报', 'writer', [], false, 'create_image:missing-model')
    await until(() => !agent.busy.value)
    expect(submitTool).not.toHaveBeenCalled()
    expect(agent.activeSession.value?.runs[0].error).toContain('指定模型')
  })
  it('does not charge earlier valid calls when a later call contains an invented model', async () => {
    vi.mocked(callChat)
      .mockReset()
      .mockResolvedValue(plan([call(), { ...call('bad'), model: 'invented' }]))
    const { agent } = await setup()
    await agent.send('两张海报', 'writer', [], false)
    await until(() => !agent.busy.value)
    expect(submitTool).not.toHaveBeenCalled()
  })
  it('restores a submission marker as uncertain and never retries it', async () => {
    const { agent, scope } = await setup()
    await agent.send('海报', 'writer', [], true)
    await until(() => !agent.busy.value)
    scope.stop()
    const saved = storage.values.get('user:42')
    saved.sessions[0].runs[0].state = 'running'
    saved.sessions[0].runs[0].steps[0].state = 'submitting'
    const next = await setup()
    const run = next.agent.activeSession.value!.runs[0]
    expect(run.state).toBe('uncertain')
    await next.agent.resume(run)
    expect(submitTool).not.toHaveBeenCalled()
  })
  it('stops the plan at a preflight error without charging that or later steps', async () => {
    vi.mocked(prepareTool).mockImplementation(() => {
      throw new Error('unsupported reference')
    })
    const { agent } = await setup()
    await agent.send('海报', 'writer', [], false)
    await until(() => !agent.busy.value)
    expect(agent.activeSession.value?.runs[0].state).toBe('failed')
    expect(submitTool).not.toHaveBeenCalled()
  })
  it('limits a run to six creations even if the planner could continue', async () => {
    vi.mocked(callChat)
      .mockReset()
      .mockResolvedValue(plan(Array.from({ length: 6 }, (_, i) => call(`step${i}`))))
    vi.mocked(prepareTool).mockImplementation((call) => ({
      model: call.model,
      prompt: call.id,
      kind: 'image',
      path: '/queue/test',
    }))
    const { agent } = await setup()
    await agent.send('六张不同海报', 'writer', [], false)
    await until(() => !agent.busy.value)
    expect(submitTool).toHaveBeenCalledTimes(6)
    expect(callChat).toHaveBeenCalledOnce()
    expect(agent.activeSession.value?.runs[0].state).toBe('limited')
  })
  it('blocks duplicate requests with different step IDs', async () => {
    vi.mocked(callChat)
      .mockReset()
      .mockResolvedValue(plan([call('one'), call('two')]))
    const { agent } = await setup()
    await agent.send('两次同样的创作', 'writer', [], false)
    await until(() => !agent.busy.value)
    expect(submitTool).toHaveBeenCalledOnce()
    expect(agent.activeSession.value?.runs[0].steps[1].error).toContain('重复')
  })
})

it('reloads the latest run before accepting an old review page to prevent duplicate paid calls across tabs', async () => {
  const first = await setup()
  await first.agent.send('海报', 'writer', [], true)
  await until(() => !first.agent.busy.value)
  const second = await setup()
  const stale = second.agent.activeSession.value!.runs[0]
  expect(stale.state).toBe('review')
  await first.agent.resume(first.agent.activeSession.value!.runs[0])
  expect(submitTool).toHaveBeenCalledOnce()
  await second.agent.resume(stale)
  expect(stale.state).toBe('completed')
  expect(submitTool).toHaveBeenCalledOnce()
})
it('does not let a stale tab selecting history overwrite a completed run', async () => {
  const first = await setup()
  await first.agent.send('海报', 'writer', [], true)
  await until(() => !first.agent.busy.value)
  const second = await setup()
  await first.agent.resume(first.agent.activeSession.value!.runs[0])
  second.agent.newSession()
  await flushPromises()
  expect(storage.values.get('user:42').sessions.flatMap((s: any) => s.runs)[0].state).toBe('completed')
})
