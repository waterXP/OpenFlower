import { flushPromises, shallowMount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ChatBase from '@/views/chat/chatBase.vue'

const send = vi.hoisted(() => vi.fn())
vi.mock('@/api', () => ({ fetchChatAPIProcess: send }))
vi.mock('@/api/models', () => ({ fetchQueryModelsListAPI: async () => ({ data: { modelMaps: {}, modelTypeList: [] } }) }))
vi.mock('@/api/customChatCredential', () => ({}))
vi.mock('@/api/modelsell', () => ({}))
vi.mock('@/api/group', () => ({}))
vi.mock('@/api/appStore', () => ({}))
vi.mock('@/utils/wishCommon', () => ({ clearUpAllModeData: () => [] }))
vi.mock('@/router', () => ({}))
vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }) }))
vi.mock('@/locales', () => ({ t: (s: string) => s }))
vi.mock('naive-ui', () => ({ NButton: {}, NModal: {}, useDialog: () => ({}), useMessage: () => ({}) }))
vi.mock('@/hooks/useBasicLayout', () => ({ useBasicLayout: () => ({ isMobile: { value: true } }) }))
vi.mock('@/components/common', () => ({ SvgIcon: {} }))
vi.mock('@/components/common/Setting/CustomChatApi.vue', () => ({ default: {} }))
vi.mock('@/views/chat/components', () => ({ Message: { name: 'Message' } }))
vi.mock('@/views/chat/components/chatInputComp.vue', () => ({ default: { name: 'Composer' } }))
vi.mock('@/views/chat/components/Header/index.vue', () => ({ default: {} }))
vi.mock('@/views/chat/components/AppTips/index.vue', () => ({ default: {} }))
vi.mock('@/views/chat/components/AiBot/index.vue', () => ({ default: {} }))
vi.mock('@/views/chat/hooks/useCopyCode', () => ({ useCopyCode: vi.fn() }))
vi.mock('@/store', () => ({
  useAppStore: () => ({}),
  useAuthStore: () => ({}),
  useGlobalStoreWithOut: () => ({ updateIsChatIn: vi.fn() }),
  useChatStore: () => store,
}))

const chatList = reactive<Chat.Chat[]>([])
function update(index: number, data: Partial<Chat.Chat>) {
  chatList[index] = { ...chatList[index], ...data }
}
const store = {
  active: 1, activeModelKeyType: 1, activeConfig: { modelInfo: { model: 'deepseek-flash-official' } },
  groupList: [{ uuid: 1 }], chatList, queryChatPre: vi.fn(), queryActiveChatLogList: vi.fn(),
  addGroupChat: (item: Chat.Chat) => chatList.push(item),
  updateGroupChat: update, updateGroupChatSome: update,
  updateGroupInfo: async () => {}, queryMyGroup: vi.fn(),
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'performance'] })
  chatList.length = 0
  send.mockReset()
})

afterEach(() => vi.useRealTimers())

async function startChat() {
  let complete!: () => void
  send.mockReturnValue(new Promise<void>(resolve => { complete = resolve }))
  const wrapper = shallowMount(ChatBase)
  await flushPromises()
  const composer = wrapper.getComponent({ name: 'chatInputComp' })
  composer.vm.$emit('update:prompt', '测试')
  composer.vm.$emit('handleSubmit')
  await flushPromises()
  vi.advanceTimersByTime(50)
  const progress = (responseText: string) => send.mock.calls[0][0].onDownloadProgress({ event: { target: { responseText } } })
  return { wrapper, complete, progress }
}

it('shows reasoning before text, tolerates a split next record and wakes up on the first answer', async () => {
  const { wrapper, complete, progress } = await startChat()
  try {
    const reasoning = '{"text":"","reasoningContent":"分析中"}\n'
    progress(reasoning + '{"te')
    await nextTick()
    expect(chatList.at(-1)).toMatchObject({ text: '', reasoningContent: '分析中', loading: true })
    progress(reasoning + '{"text":"答","reasoningContent":"分析完毕"}\n')
    vi.advanceTimersByTime(32)
    expect(chatList.at(-1)).toMatchObject({ text: '答', reasoningContent: '分析完毕', loading: true })
    complete()
    await flushPromises()
    vi.advanceTimersByTime(32)
    expect(chatList.at(-1)?.loading).toBe(false)
  } finally {
    wrapper.unmount()
  }
})

it('spreads reasoning over frames without blocking the first answer or losing the last snapshot', async () => {
  const { wrapper, complete, progress } = await startChat()
  try {
    const reasoning = '🌻' + '分析过程'.repeat(24)
    const visible = () => chatList.at(-1)?.reasoningContent || ''
    progress(JSON.stringify({ text: '', reasoning_content: reasoning }))
    expect(visible()).toBe('🌻')
    vi.advanceTimersByTime(96)
    const partial = visible()
    expect(partial.length).toBeGreaterThan(2)
    expect(partial.length).toBeLessThan(reasoning.length)
    vi.advanceTimersByTime(128)
    expect(visible().length).toBeGreaterThan(partial.length)
    expect(reasoning.startsWith(visible())).toBe(true)
    vi.advanceTimersByTime(112)
    expect(visible()).toBe(reasoning)
    const more = reasoning + '补充'.repeat(100)
    progress(JSON.stringify({ text: '答', reasoningContent: more }))
    vi.advanceTimersByTime(20)
    expect(chatList.at(-1)?.text).toBe('答')
    expect(visible().length).toBeLessThan(more.length)
    progress(JSON.stringify({ text: '答', is_end: true }))
    complete()
    await flushPromises()
    vi.advanceTimersByTime(32)
    expect(chatList.at(-1)).toMatchObject({ text: '答', reasoningContent: more, loading: false })
    vi.advanceTimersByTime(150)
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    wrapper.unmount()
  }
})

it('does not let an unfinished animation change a message after unmount', async () => {
  const { wrapper, progress } = await startChat()
  progress(JSON.stringify({ text: '', reasoningContent: '思考'.repeat(80) }))
  vi.advanceTimersByTime(32)
  const current = chatList.at(-1)?.reasoningContent
  wrapper.unmount()
  vi.advanceTimersByTime(500)
  expect(chatList.at(-1)?.reasoningContent).toBe(current)
})

it('keeps small reasoning batches moving between progress events and preserves text on a metadata-only finish', async () => {
  const { wrapper, complete, progress } = await startChat()
  try {
    const reasoning = '先看前面的上下文'
    const visible = () => chatList.at(-1)?.reasoningContent || ''
    progress(JSON.stringify({ text: '', reasoningContent: reasoning }))
    vi.advanceTimersByTime(192)
    expect(visible().length).toBeGreaterThan(1)
    expect(visible().length).toBeLessThan(reasoning.length)
    vi.advanceTimersByTime(144)
    expect(visible()).toBe(reasoning)
    progress(JSON.stringify({ text: '收到', reasoningContent: reasoning }))
    vi.advanceTimersByTime(48)
    progress(JSON.stringify({ is_end: true }))
    complete()
    await flushPromises()
    vi.advanceTimersByTime(32)
    expect(chatList.at(-1)).toMatchObject({ text: '收到', reasoningContent: reasoning, loading: false })
  } finally {
    wrapper.unmount()
  }
})
