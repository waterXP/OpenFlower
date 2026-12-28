import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, reactive } from 'vue'
import { flushPromises, shallowMount } from '@vue/test-utils'
import { createHash, webcrypto } from 'node:crypto'
import { useCreativeAgent } from '../src/views/creativeChat/agent/useCreativeAgent'
import type { AgentSession } from '../src/views/creativeChat/agent/types'
import { callChat } from '../src/views/creativeChat/agent/api'
import { makeOutput, submitTool, watchTool, prepareTool } from '../src/views/creativeChat/agent/tools'
import { fetchModelDisplayConfig, fetchAudioModels } from '@/api/modelDisplayConfig'
import { uploadFileDirect } from '@/api/directUpload'
import AgentWorkspace from '../src/views/creativeChat/agent/AgentWorkspace.vue'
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
vi.mock('../src/views/creativeChat/agent/api', () => ({ callChat: vi.fn() }))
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
async function setup() {
  const identity = reactive({ id: '42', token: 'signed-token' })
  const scope = effectScope()
  scopes.push(scope)
  const agent = scope.run(() =>
    useCreativeAgent({ userId: () => identity.id, token: () => identity.token, models: () => models }),
  )!
  await flushPromises()
  return { agent, identity, scope }
}
function mockChatCatalog() {
  const rows = ['deepseek-flash-official', 'gpt-5-mini'].map((model, id) => ({
    id, model, displayName: model, scene: 'chat' as const, sort: id, enabled: 1, visible: 1,
  }))
  vi.mocked(fetchModelDisplayConfig).mockImplementation(async scene => ({ data: scene === 'chat' ? rows : [] }))
  vi.mocked(fetchAudioModels).mockResolvedValue({ data: [] })
}
describe('Bounded durable creative Agent', () => {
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
      const input = wrapper.get('textarea')
      await input.setValue('描述花朵')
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
