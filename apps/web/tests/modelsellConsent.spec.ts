import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import ModelsellCallback from '../src/views/auth/ModelsellCallback.vue'
import ModelsellEmbed from '../src/views/auth/ModelsellEmbed.vue'
import i18n, { setLocale } from '../src/locales'
import { ss } from '../src/utils/storage'
import { LANGUAGE_OPTIONS } from '../src/locales/languages'

const mocks = vi.hoisted(() => ({
  siteName: 'KM Flower',
  route: { path: '', query: {} as Record<string, string> },
  replace: vi.fn(),
  exchange: vi.fn(),
  embeddedExchange: vi.fn(),
  consent: vi.fn(),
  setToken: vi.fn(),
  getUserInfo: vi.fn(),
}))

vi.mock('@/api', () => ({
  fetchModelsellSsoExchangeAPI: mocks.exchange,
  fetchEmbeddedModelsellSsoExchangeAPI: mocks.embeddedExchange,
  fetchModelsellSsoConsentAPI: mocks.consent,
}))
vi.mock('vue-router', () => ({
  useRoute: () => mocks.route,
  useRouter: () => ({ replace: mocks.replace }),
}))
vi.mock('@/store', () => ({
  useAuthStore: () => ({ siteName: mocks.siteName, setToken: mocks.setToken, getUserInfo: mocks.getUserInfo }),
}))
vi.mock('naive-ui', () => ({
  NModal: {
    props: ['show', 'title'],
    emits: ['update:show'],
    template: '<section v-if="show" role="dialog" :aria-label="title"><button aria-label="close" @click="$emit(\'update:show\', false)">×</button><slot /></section>',
  },
}))

let wrapper: VueWrapper | undefined

beforeEach(() => {
  vi.resetAllMocks()
  mocks.siteName = 'KM Flower'
  ss.set('loginRedirect', '/image')
  setLocale('zh-CN')
  mocks.exchange.mockResolvedValue({ data: {
    consentRequired: true, consentToken: 'pending-grant', siteOrigin: 'https://modelsell.example', username: 'Jack', email: 'jack@example.com', expiresIn: 300, workspaceManagementRequired: true,
  } })
  mocks.embeddedExchange.mockImplementation(() => mocks.exchange())
  mocks.consent.mockResolvedValue({ data: { token: 'signed-in-token', redirect: '/image' } })
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
})

describe.each([
  ['callback', ModelsellCallback],
  ['embedded', ModelsellEmbed],
] as const)('%s authorization', (flow, component) => {
  async function render() {
    mocks.route.path = `/auth/modelsell/${flow === 'callback' ? 'callback' : 'embed'}`
    mocks.route.query = { code: 'one-time-code', state: 'browser-state', site_origin: 'https://modelsell.example', redirect: '/image' }
    wrapper = mount(component, { global: { plugins: [i18n] } })
    await flushPromises()
    return wrapper
  }

  it.each(LANGUAGE_OPTIONS)('uses the configured site name in $value authorization prompts', async ({ value }) => {
    setLocale(value)
    mocks.siteName = '星海创作'
    const view = await render()
    const prompt = view.get('[role="dialog"]')
    expect(prompt.attributes('aria-label')).toContain(mocks.siteName)
    expect(prompt.text()).toContain(mocks.siteName)
    expect(view.text()).not.toMatch(/OpenFlower|KM Flower|\{siteName\}/)
  })

  it('shows identity and permissions while keeping the user signed out until approval', async () => {
    const view = await render()
    expect(view.get('[role="dialog"]').text()).toContain('https://modelsell.example')
    expect(view.text()).toContain('Jack')
    expect(view.text()).toContain('jack@example.com')
    expect(view.text()).toContain('首次登录将创建或绑定')
    expect(view.text()).toContain('模型 API Key')
    expect(view.text()).toContain('仅授权 KM Flower 管理你的 KM Flower 工作区 API Key')
    expect(mocks.consent).not.toHaveBeenCalled()
    expect(mocks.setToken).not.toHaveBeenCalled()
    if (flow === 'callback') {
      expect(mocks.exchange).toHaveBeenCalledWith({ code: 'one-time-code', state: 'browser-state' })
      expect(mocks.embeddedExchange).not.toHaveBeenCalled()
    } else {
      expect(mocks.embeddedExchange).toHaveBeenCalledWith(expect.objectContaining({
        code: 'one-time-code', siteOrigin: 'https://modelsell.example', redirect: '/image',
        callbackUrl: `${window.location.origin}/auth/modelsell/callback`,
      }))
    }

    await view.findAll('button').find(button => button.text() === '同意并继续')!.trigger('click')
    await flushPromises()
    expect(mocks.consent).toHaveBeenCalledWith({ consentToken: 'pending-grant', consent: true })
    expect(mocks.setToken).toHaveBeenCalledWith('signed-in-token')
    expect(mocks.getUserInfo).toHaveBeenCalledOnce()
    expect(mocks.replace).toHaveBeenCalledWith('/image')
    expect(localStorage.getItem('loginRedirect')).toBeNull()
  })

  it('enters creation without another dialog when the server resumes the active session', async () => {
    mocks.exchange.mockResolvedValue({ data: { consentRequired: false, token: 'current-session-token', redirect: '/image' } })
    const view = await render()
    expect(view.find('[role="dialog"]').exists()).toBe(false)
    expect(mocks.consent).not.toHaveBeenCalled()
    expect(mocks.setToken).toHaveBeenCalledWith('current-session-token')
    expect(mocks.getUserInfo).toHaveBeenCalledOnce()
    expect(mocks.replace).toHaveBeenCalledWith('/image')
    expect(localStorage.getItem('loginRedirect')).toBeNull()
  })

  it.each(['cancel', 'close'])('cancels via %s without signing in', async (action) => {
    const view = await render()
    const buttons = view.findAll('[role="dialog"] button')
    await buttons[action === 'close' ? 0 : 1].trigger('click')
    await flushPromises()
    expect(mocks.consent).toHaveBeenCalledWith({ consentToken: 'pending-grant', consent: false })
    expect(view.text()).toContain('已取消授权')
    expect(view.find('[role="dialog"]').exists()).toBe(false)
    expect(mocks.setToken).not.toHaveBeenCalled()
    expect(mocks.replace).not.toHaveBeenCalled()
    expect(ss.get('loginRedirect')).toBe('/image')
  })

  it('does not sign in when an expired grant is rejected', async () => {
    mocks.consent.mockRejectedValue(new Error('联登授权已失效'))
    const view = await render()
    await view.findAll('[role="dialog"] button')[2].trigger('click')
    await flushPromises()
    expect(view.text()).toContain('联登授权已失效')
    expect(mocks.setToken).not.toHaveBeenCalled()
    expect(mocks.replace).not.toHaveBeenCalled()
  })

  it('prevents duplicate approval while confirmation is pending', async () => {
    mocks.consent.mockReturnValue(new Promise(() => {}))
    const view = await render()
    const button = view.findAll('[role="dialog"] button')[2]
    await Promise.all([button.trigger('click'), button.trigger('click')])
    expect(mocks.consent).toHaveBeenCalledOnce()
    expect(mocks.setToken).not.toHaveBeenCalled()
  })

  it('keeps redirects within OpenFlower after approval', async () => {
    mocks.consent.mockResolvedValue({ data: { token: 'signed-in-token', redirect: '//evil.example' } })
    const view = await render()
    await view.findAll('[role="dialog"] button')[2].trigger('click')
    await flushPromises()
    expect(mocks.replace).toHaveBeenCalledWith('/home')
  })

  it('does not trust a legacy exchange response as authorization', async () => {
    mocks.exchange.mockResolvedValue({ data: { token: 'old-token', redirect: '/image' } })
    const view = await render()
    expect(view.find('[role="dialog"]').exists()).toBe(false)
    expect(mocks.setToken).not.toHaveBeenCalled()
    expect(mocks.consent).not.toHaveBeenCalled()
  })
})
