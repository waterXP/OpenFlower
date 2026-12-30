import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, reactive } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { compactCanvasAgentHistory, describeCanvasAgentResults, useCanvasAgent } from '../src/views/canvas/agent/useCanvasAgent'
import { fetchImagePlan, type CanvasAgentTurnResponse } from '../src/api/canvasAgent'

const storage = vi.hoisted(() => ({ values: new Map<string, any>(), getItem: vi.fn(), setItem: vi.fn() }))
vi.mock('localforage', () => ({ default: { createInstance: () => storage } }))
vi.mock('../src/api/canvasAgent', () => ({ fetchCanvasAgentTurn: vi.fn(), fetchImagePlan: vi.fn() }))
const scopes: ReturnType<typeof effectScope>[] = []
beforeEach(() => {
  storage.values.clear()
  storage.getItem.mockImplementation(async (key: string) => storage.values.get(key) || null)
  storage.setItem.mockImplementation(async (key: string, value: unknown) => { storage.values.set(key, value) })
})
afterEach(async () => {
  scopes.splice(0).forEach(scope => scope.stop())
  await flushPromises()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

async function setup(models = ['gemini-3-flash-preview', 'deepseek-flash-official'], km = false) {
  const identity = reactive({ userId: 'user-a', canvasId: 'canvas-a' })
  const requestTurn = vi.fn<(...args: any[]) => Promise<CanvasAgentTurnResponse>>().mockResolvedValue({ message: '完成', actions: [], done: true })
  const execute = vi.fn().mockResolvedValue({ status: 'completed', results: [{ actionId: 'a', type: 'create_node', status: 'success', nodeId: 'actual-id' }], nodeIdMap: { draft: 'actual-id' } })
  const getContext = vi.fn(() => ({ nodes: [], edges: [], selectedNodeIds: [] }))
  const assertReady = vi.fn()
  const refreshBalance = vi.fn()
  const scope = effectScope(); scopes.push(scope)
  const agent = scope.run(() => useCanvasAgent({ getIdentity: () => identity, getModelIds: () => models, isKm: () => km, getContext, assertReady, executor: { execute }, requestTurn, refreshBalance }))!
  await flushPromises()
  return { agent, scope, identity, requestTurn, execute, getContext, assertReady, refreshBalance }
}
const plan: CanvasAgentTurnResponse = { message: '创建文本', done: false, actions: [{ id: 'a', type: 'create_node', nodeId: 'draft', nodeType: 'text', content: '内容' }] }

describe('canvas agent multi-turn runner', () => {
  it('follows the KM catalog order until the user chooses a different available model', async () => {
    const { agent } = await setup(['claude-opus-4-6', 'deepseek-v4-pro'], true)
    expect(agent.model.value).toBe('claude-opus-4-6')
    agent.model.value = 'deepseek-v4-pro'
    expect(agent.model.value).toBe('deepseek-v4-pro')
  })
  it('defaults to DeepSeek Flash Official and remembers a manual choice on this canvas', async () => {
    const { agent, requestTurn } = await setup()
    expect(agent.model.value).toBe('deepseek-flash-official')
    await agent.send('整理画布')
    expect(requestTurn.mock.calls[0][0].model).toBe('deepseek-flash-official')
    agent.model.value = 'gemini-3-flash-preview'
    await flushPromises()
    const restored = await setup()
    expect(restored.agent.model.value).toBe('gemini-3-flash-preview')
    restored.identity.canvasId = 'canvas-b'
    await flushPromises()
    expect(restored.agent.model.value).toBe('deepseek-flash-official')
  })
  it('prefers another authorized DeepSeek when Flash is missing', async () => {
    const { agent } = await setup(['chat-a', 'deepseek-v4-pro'])
    expect(agent.model.value).toBe('deepseek-v4-pro')
  })
  it('uses the first available model without saving a temporary fallback as the preference', async () => {
    const models = reactive(['chat-a', 'chat-b'])
    const { agent } = await setup(models)
    expect(agent.model.value).toBe('chat-a')
    await agent.send('整理画布')
    models.splice(0)
    expect(agent.model.value).toBe('')
    const restored = await setup(['chat-a', 'deepseek-flash-official'])
    expect(restored.agent.model.value).toBe('deepseek-flash-official')
  })
  it('sends a turn with distinct run and message IDs without crypto.randomUUID', async () => {
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) })
    const { agent, requestTurn } = await setup()
    await agent.send('整理画布')
    expect(agent.messages.value.map(message => message.role)).toEqual(['user', 'assistant'])
    const ids = [requestTurn.mock.calls[0][0].runId, ...agent.messages.value.map(message => message.id)]
    expect(new Set(ids).size).toBe(3)
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })
  it('executes sequentially, sends real results and fresh context back with one run ID', async () => {
    const { agent, requestTurn, execute, getContext } = await setup()
    requestTurn.mockResolvedValueOnce(plan)
    await agent.send('创建文本')
    expect(execute).toHaveBeenCalledOnce()
    expect(requestTurn).toHaveBeenCalledTimes(2)
    expect(getContext).toHaveBeenCalledTimes(2)
    const [first, second] = requestTurn.mock.calls.map(call => call[0])
    expect(second.runId).toBe(first.runId)
    expect(second.history.find((item: any) => item.role === 'tool').content).toContain('actual-id')
    expect(agent.phase.value).toBe('本轮处理完成')
    expect(agent.busy.value).toBe(false)
  })
  it('aborts planning and ignores a late response after stop', async () => {
    const { agent, requestTurn, execute } = await setup()
    let resolve!: (value: CanvasAgentTurnResponse) => void
    requestTurn.mockReturnValueOnce(new Promise(done => { resolve = done }))
    const sending = agent.send('创建文本')
    agent.stop()
    expect(requestTurn.mock.calls[0][1].aborted).toBe(true)
    resolve(plan); await sending
    expect(execute).not.toHaveBeenCalled()
    expect(agent.messages.value.at(-1)?.content).toContain('已经提交')
  })
  it('isolates conversations and rejects late actions when switching canvases', async () => {
    const { agent, identity, requestTurn, execute } = await setup()
    let resolve!: (value: CanvasAgentTurnResponse) => void
    requestTurn.mockReturnValueOnce(new Promise(done => { resolve = done }))
    const sending = agent.send('画布 A 的消息')
    identity.canvasId = 'canvas-b'
    await flushPromises()
    resolve(plan); await sending
    expect(execute).not.toHaveBeenCalled()
    expect(agent.messages.value).toEqual([])
    identity.canvasId = 'canvas-a'; await flushPromises()
    expect(agent.messages.value[0].content).toBe('画布 A 的消息')
    expect(agent.busy.value).toBe(false)
    expect(requestTurn).toHaveBeenCalledOnce()
  })
  it('blocks duplicate sends and stops after a partial execution failure', async () => {
    const { agent, requestTurn, execute } = await setup()
    requestTurn.mockResolvedValueOnce(plan)
    execute.mockResolvedValueOnce({ status: 'failed', results: [{ actionId: 'a', type: 'create_node', status: 'error', message: '节点被锁定' }], nodeIdMap: {} })
    await Promise.all([agent.send('创建'), agent.send('创建')])
    expect(requestTurn).toHaveBeenCalledOnce()
    expect(execute).toHaveBeenCalledOnce()
    expect(agent.messages.value.some(message => message.content === '节点被锁定')).toBe(true)
    expect(agent.phase.value).toBe('部分操作未完成')
  })
  it('explains why generation was skipped and how to retry without referring to an operation log', async () => {
    const { agent, requestTurn, execute } = await setup()
    requestTurn.mockResolvedValueOnce({ message: '生成视频', done: false, actions: [
      { id: 'a', type: 'create_node', nodeId: 'draft', nodeType: 'video' },
      { id: 'b', type: 'generate', nodeId: 'draft', prompt: '安静的咖啡馆' },
    ] })
    execute.mockResolvedValueOnce({ status: 'failed', nodeIdMap: {}, results: [
      { actionId: 'a', type: 'create_node', status: 'error', message: '未找到新节点，请稍后重新发送指令。' },
      { actionId: 'b', type: 'generate', status: 'skipped', message: '前序动作失败，未执行' },
    ] })
    await agent.send('生成个视频吧')
    const summary = agent.messages.value.at(-1)?.content
    expect(summary).toContain('创建节点')
    expect(summary).toContain('生成任务未提交')
    expect(summary).toContain('请稍后重新发送指令')
    expect(summary).not.toMatch(/操作记录|已保留/)
  })
  it('preserves an uncertain submission outcome without telling the user to resubmit', async () => {
    const { agent, requestTurn, execute } = await setup()
    requestTurn.mockResolvedValueOnce({ message: '生成视频', done: false, actions: [
      { id: 'a', type: 'generate', nodeId: 'video', prompt: '安静的咖啡馆' },
    ] })
    execute.mockResolvedValueOnce({ status: 'failed', nodeIdMap: {}, results: [
      { actionId: 'a', type: 'generate', status: 'error', message: '提交超时，请先确认任务状态' },
    ] })
    await agent.send('生成视频')
    const summary = agent.messages.value.at(-1)?.content
    expect(summary).toContain('提交超时，请先确认任务状态')
    expect(summary).not.toMatch(/未提交|重新发送|重试/)
  })
  it('bounds consecutive planning calls and does not auto-resume saved history', async () => {
    const { agent, requestTurn } = await setup()
    requestTurn.mockResolvedValue(plan)
    await agent.send('持续处理')
    expect(requestTurn).toHaveBeenCalledTimes(8)
    expect(agent.phase.value).toBe('已达到单轮处理上限')
    await flushPromises()
    const restored = await setup()
    expect(restored.agent.messages.value.length).toBeGreaterThan(0)
    expect(restored.requestTurn).not.toHaveBeenCalled()
    expect(restored.agent.busy.value).toBe(false)
  })
  it('fails before planning when edit or synchronization checks reject', async () => {
    const { agent, requestTurn, assertReady } = await setup()
    assertReady.mockImplementation(() => { throw new Error('等待画布同步') })
    await agent.send('生成')
    expect(requestTurn).not.toHaveBeenCalled()
    expect(agent.messages.value.at(-1)?.content).toBe('等待画布同步')
  })
  it('keeps completed actions in history when a later model request fails', async () => {
    const { agent, requestTurn } = await setup()
    requestTurn.mockResolvedValueOnce(plan).mockRejectedValueOnce(new Error('连接中断'))
    await agent.send('创建')
    await agent.send('继续')
    const history = requestTurn.mock.calls[2][0].history
    expect(history.some((item: any) => item.role === 'tool' && item.content.includes('actual-id'))).toBe(true)
    expect(agent.messages.value.some(message => message.content === '连接中断')).toBe(true)
  })
  it('bounds tool summaries without losing real node IDs or action outcomes', () => {
    const results = Array.from({ length: 16 }, (_, i) => ({ actionId: `action${i}${'x'.repeat(115)}`, type: 'read_node', status: 'success' as const, nodeId: `node${i}${'x'.repeat(115)}`, message: '"'.repeat(500), data: { content: '\u0000'.repeat(24000), title: '"'.repeat(200), busy: false } }))
    const summary = describeCanvasAgentResults(results)
    expect(summary.length).toBeLessThanOrEqual(12000)
    const parsed = JSON.parse(summary)
    expect(parsed.map((item: any) => item.nodeId)).toEqual(results.map(item => item.nodeId))
    expect(parsed.every((item: any) => item.status === 'success')).toBe(true)
  })
  it('keeps request history within per-entry and encoded total budgets', () => {
    const history = compactCanvasAgentHistory([{ role: 'tool', content: 'x'.repeat(13000) }, ...Array.from({ length: 20 }, () => ({ role: 'assistant' as const, content: '\u0000'.repeat(4000) }))])
    expect(history.every(item => item.content.length <= 12000)).toBe(true)
    expect(JSON.stringify(history).length).toBeLessThanOrEqual(24002)
  })
})

it('keeps mentions for subsequent tool rounds and execution without leaking them into the next request', async () => {
  const { agent, getContext, requestTurn, execute } = await setup()
  const mentions = [{ token: '@文本1', nodeId: 'n' }]
  requestTurn.mockResolvedValueOnce(plan)
  await agent.send('拆分@文本1', mentions)
  expect(getContext).toHaveBeenNthCalledWith(1, mentions)
  expect(getContext).toHaveBeenNthCalledWith(2, mentions)
  expect(execute.mock.calls[0][1].mentions).toEqual(mentions)
  await agent.send('下一条')
  expect(requestTurn.mock.calls.at(-1)![0].context.mentions).toBeUndefined()
})

it('does not modify a reference without explicit confirmation', async () => {
  const { agent, requestTurn, execute } = await setup()
  requestTurn.mockResolvedValueOnce({ message: '修改', done: false, actions: [{ id: 'a', type: 'update_node', nodeId: 'n', content: '覆盖' }] })
  await agent.send('参考@文本1', [{ token: '@文本1', nodeId: 'n' }])
  expect(execute).not.toHaveBeenCalled()
  expect(agent.messages.value.at(-1)?.content).toContain('未修改')
})

describe('assistant image series', () => {
  it('submits distinct prompts once, without another planning turn', async () => {
    const { agent, execute, requestTurn } = await setup()
    const prompts = ['商品主视觉', '细节特写', '使用场景', '包装展示']
    vi.mocked(fetchImagePlan).mockResolvedValueOnce(prompts)
    await agent.send('生成4张淘宝商品介绍图')
    expect(execute).toHaveBeenCalledTimes(1)
    expect(execute.mock.calls[0][0].filter((a: any) => a.type === 'generate').map((a: any) => a.prompt)).toEqual(prompts)
    expect(requestTurn).not.toHaveBeenCalled()
  })
  it.each(['missing', 'timeout', 'duplicate'])('uses the original prompt once on %s', async reason => {
    const { agent, execute } = await setup(reason === 'missing' ? [] : ['chat'])
    if (reason === 'timeout') vi.mocked(fetchImagePlan).mockRejectedValueOnce(new Error('timeout'))
    if (reason === 'duplicate') vi.mocked(fetchImagePlan).mockResolvedValueOnce(['海报', '海报'])
    await agent.send('生成两张海报')
    expect(execute.mock.calls[0][0].filter((a: any) => a.type === 'generate')).toEqual([expect.objectContaining({ prompt: '生成两张海报' })])
  })
})

it('does not submit fallback generation when planning is forbidden', async () => {
  const { agent, execute, requestTurn } = await setup()
  vi.mocked(fetchImagePlan).mockRejectedValueOnce({ code: 403, message: '无编辑权限' })
  await agent.send('生成两张海报')
  expect(execute).not.toHaveBeenCalled()
  expect(requestTurn).not.toHaveBeenCalled()
})

it('does not create or generate anything when the canvas was deleted during planning', async () => {
  const { agent, execute, requestTurn } = await setup()
  vi.mocked(fetchImagePlan).mockRejectedValueOnce({ code: 404, message: '画布不存在' })
  await agent.send('生成两张海报')
  expect(execute).not.toHaveBeenCalled()
  expect(requestTurn).not.toHaveBeenCalled()
  expect(agent.messages.value.at(-1)?.content).toContain('画布不存在')
})

it.each(['生成4张图，先别出图', '帮我写一段关于生成4张海报的文案', '生成4张图要花多少时间'])('blocks generation actions even if the assistant misreads %s', async input => {
  const { agent, execute, requestTurn } = await setup()
  requestTurn.mockResolvedValueOnce({
    message: '操作', done: false, actions: [{ id: 'gen', type: 'generate', prompt: '试图出图', nodeId: 'n' }],
  })
  await agent.send(input)
  expect(fetchImagePlan).not.toHaveBeenCalled()
  expect(requestTurn).toHaveBeenCalledOnce()
  expect(execute).not.toHaveBeenCalled()
})

it('answers a planning-only request through normal chat without generating images', async () => {
  const { agent, execute, requestTurn } = await setup()
  requestTurn.mockResolvedValueOnce({ message: '方案如下', done: true, actions: [] })
  await agent.send('生成4张商品海报，先不要生成，只列方案')
  expect(fetchImagePlan).not.toHaveBeenCalled()
  expect(execute).not.toHaveBeenCalled()
  expect(agent.messages.value.at(-1)?.content).toBe('方案如下')
})
