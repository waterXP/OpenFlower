import { readFileSync } from 'node:fs'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick, reactive, ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Modelsell from '../src/components/common/Setting/Modelsell.vue'
import { renderHome } from '@openflower/ui/home'

const auth = reactive({ userInfo: {} as any, getUserInfo: vi.fn() })
const mode = ref('platform_subscription')
const message = { error: vi.fn(), success: vi.fn() }
vi.mock('@/store', () => ({ useAuthStore: () => auth }))
vi.mock('naive-ui', async importOriginal => ({
  ...await importOriginal<typeof import('naive-ui')>(), useMessage: () => message,
}))
vi.mock('@/api/modelsell', () => ({}))
vi.mock('@/composables/useModelsellMode', () => ({
  useModelsellMode: () => ({
    status: ref(null), switching: ref(false),
    loadModelsellMode: async () => ({ executionMode: mode.value, hasApiKey: true, supplierSelectionSupported: true }),
  }),
}))
vi.mock('../src/components/common/Setting/ModelsellSuppliers.vue', () => ({ default: { template: '<div />' } }))

async function render() {
  const page = mount(Modelsell)
  await flushPromises()
  return page
}

describe('KM model settings', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mode.value = 'platform_subscription'
    auth.userInfo = { km: { models: [
      { id: 'doubao-seedance-2-5-260628', name: 'doubao-seedance-2-5-260628', type: 'video' },
      { id: 'deepseek-flash-official', name: 'deepseek-flash-official', type: 'chat' },
      { id: 'other', name: '自定义模型', type: 'chat' },
      { id: 'gpt-image-2', name: 'gpt-image-2', type: 'image' },
    ] } }
  })

  it('keeps only the settings entry in the avatar menu', () => {
    const menu = readFileSync('src/layout/components/UserInfo.vue', 'utf8')
    expect(menu).toContain('模型配置')
    expect(menu.includes('userInfo.km.models')).toBe(false)
    expect(menu).toContain('v-if="accountFeatures.personalKey && !userInfo.km"')
  })

  it.each(['zh-CN', 'en-US'] as const)('does not advertise hidden plans in the %s homepage', language => {
    const home = renderHome({ language })
    expect(home.includes('/pay')).toBe(false)
    expect(home).toContain('/user-center')
  })

  it('labels Mini and Flash when the directory only supplies IDs', async () => {
    const ids = ['doubao-seedance-2-0-mini-260615', 'doubao-seedance-2-5-flash-261115']
    auth.userInfo = { km: { models: ids.map(id => ({ id, name: id, type: 'video' })) } }
    const page = await render()
    expect(page.findAll('li[title]').map(row => row.text())).toEqual(['Seedance 2.0 Mini', 'Seedance 2.5 Flash'])
    page.unmount()
  })

  it('preserves catalog order across speech and audio grants', async () => {
    auth.userInfo = { km: { models: [
      { id: 'seed-tts-2.0', name: 'Seed TTS', type: 'speech' },
      { id: 'muse-voice-transcribe-1.0', name: 'Muse', type: 'audio' },
    ] } }
    const page = await render()
    expect(page.findAll('ul[aria-label="音频"] li').map(row => row.text())).toEqual(['Seed TTS', 'Muse'])
    page.unmount()
  })

  it('groups models in settings, retaining model identifiers and API ordering', async () => {
    const page = await render()
    expect(page.text()).not.toMatch(/自有KEY|平台订阅/)
    expect(page.find('.mode-card').exists()).toBe(false)
    expect(page.text()).toContain('可用模型')
    const names = page.findAll('li[title]')
    expect(names.map(row => row.text())).toEqual(['DeepSeek Flash', '自定义模型', 'GPT Image 2', 'Seedance 2.5'])
    expect(names[3].attributes('title')).toBe('doubao-seedance-2-5-260628')
    page.unmount()
  })

  it('refreshes a failed directory, distinguishes empty results and updates on account changes', async () => {
    auth.userInfo.km.unavailable = true
    const page = await render()
    expect(page.text()).toContain('暂时无法获取模型列表')
    expect(page.text()).not.toContain('自定义模型')
    auth.getUserInfo.mockImplementationOnce(async () => { auth.userInfo.km = { models: [] } })
    await page.get('button[aria-label="刷新模型列表"]').trigger('click')
    await flushPromises()
    expect(auth.getUserInfo).toHaveBeenCalledOnce()
    expect(page.text()).toContain('暂无可用模型')
    auth.userInfo = {}
    await nextTick()
    expect(page.text()).not.toContain('可用模型')
    expect(page.text()).not.toContain('自有KEY')
    page.unmount()
  })

  it.each(['platform_subscription', 'modelsell_key'])('hides key settings and switches for existing %s accounts', async executionMode => {
    mode.value = executionMode
    auth.userInfo = {}
    const page = await render()
    expect(page.text()).toContain('模型使用模式')
    expect(page.text()).not.toMatch(/自有KEY|API Key|供应商|保存配置/)
    expect(page.find('.mode-card, input, button').exists()).toBe(false)
    page.unmount()
  })
})
