import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import { kmRequest } from '@/api'
import ModernLogin from '../src/layout/components/Login/ModernLogin.vue'
import loginBackdrop from '@openflower/ui/home/assets/flower-bloom.jpg'
import LoginPage from '../src/views/login/index.vue'

const authStore = reactive({
  globalConfig: {} as Record<string, unknown>,
  globalConfigLoading: false,
  loginDialog: true,
  isLogin: false,
  setLoginDialog: vi.fn(),
})
const push = vi.fn()
vi.mock('@/store', () => ({ useAuthStore: () => authStore }))
vi.mock('@/utils/storage', () => ({ ss: { get: vi.fn() } }))
vi.mock('@/api', () => ({ kmRequest: vi.fn() }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))

const render = (component: typeof ModernLogin | typeof LoginPage) =>
  mount(component, {
    global: { stubs: { Modal: { template: '<div><slot /></div>' } } },
  })

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  authStore.globalConfig = {}
  authStore.globalConfigLoading = false
  authStore.isLogin = false
})
enableAutoUnmount(afterEach)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe.each([
  ['login dialog', ModernLogin],
  ['login page', LoginPage],
] as const)('%s', (_name, component) => {
  it.each([{}, { kmLogin: { enabled: false }, emailLoginStatus: '1', phoneLoginStatus: '0' }])(
    'uses KM even if the API returns missing or legacy flags %o',
    (config) => {
      authStore.globalConfig = config
      const wrapper = render(component)
      expect(wrapper.get('h2').text()).toBe('登录新媒体平台')
      expect(wrapper.get('input[type="tel"]').exists()).toBe(true)
      expect(wrapper.get('input[type="password"]').exists()).toBe(true)
      expect(wrapper.text()).not.toMatch(/ModelSell|Google|邮箱登录|钉钉扫码登录/)
      expect(wrapper.find('[data-login-provider]').exists()).toBe(false)
    },
  )

  it('adds configured DingTalk and account links without replacing the form while loading', async () => {
    authStore.globalConfigLoading = true
    const wrapper = render(component)
    const phone = wrapper.get('input[type="tel"]')
    await phone.setValue('13800000000')
    expect(wrapper.text()).not.toContain('钉钉扫码登录')
    authStore.globalConfig = { kmLogin: { enabled: true, dingtalk: true, reset: '/reset', register: '/register' } }
    authStore.globalConfigLoading = false
    await nextTick()
    expect(wrapper.get('input[type="tel"]').element).toBe(phone.element)
    expect(wrapper.text()).toContain('钉钉扫码登录')
    expect(wrapper.get('a[href="/reset"]').text()).toBe('忘记密码')
    expect(wrapper.get('a[href="/register"]').text()).toBe('注册账号')
  })

  it('opens the DingTalk authorization URL and can cancel scanning', async () => {
    authStore.globalConfig = { kmLogin: { enabled: true, dingtalk: true } }
    const popup = { location: { replace: vi.fn() }, close: vi.fn() }
    vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window)
    const url = 'https://login.dingtalk.com/oauth2/auth?state=fixture'
    vi.mocked(kmRequest).mockResolvedValueOnce({ data: { url, state: 'fixture', proof: 'local' } } as any)
    const wrapper = render(component)
    const scan = wrapper.findAll('button').find(button => button.text() === '钉钉扫码登录')!
    await scan.trigger('click')
    await flushPromises()
    expect(kmRequest).toHaveBeenCalledWith('start', {})
    expect(popup.location.replace).toHaveBeenCalledWith(url)
    expect(wrapper.get('[role="status"]').text()).toContain('扫码')
    await wrapper.findAll('button').find(button => button.text() === '取消扫码')!.trigger('click')
    expect(popup.close).toHaveBeenCalledOnce()
    expect(wrapper.text()).toContain('钉钉扫码登录')
  })

  it('uses the selected organization and exchanges the ticket without resending the password', async () => {
    const organizations = [{ corpId: 'one', corpName: '甲' }, { corpId: 'two', corpName: '乙' }]
    vi.mocked(kmRequest)
      .mockResolvedValueOnce({ data: { ticket: 'ticket', preferred: 'two', organizations } } as any)
      .mockRejectedValueOnce(new Error('组织选择已过期'))
    const wrapper = render(component)
    await wrapper.get('input[type="tel"]').setValue('13800000000')
    await wrapper.get('input[type="password"]').setValue('fixture-password')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('select').element.value).toBe('two')
    await wrapper.get('select').setValue('one')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(kmRequest).toHaveBeenLastCalledWith('login', { ticket: 'ticket', corpId: 'one' })
    expect(wrapper.get('[role="alert"]').text()).toBe('组织选择已过期')
    expect(wrapper.get<HTMLInputElement>('input[type="password"]').element.value).toBe('')
  })

  it('submits to KM and displays the returned error', async () => {
    vi.mocked(kmRequest).mockRejectedValueOnce(new Error('账号或密码有误'))
    const wrapper = render(component)
    await wrapper.get('input[type="tel"]').setValue('13800000000')
    await wrapper.get('input[type="password"]').setValue('fixture-password')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(kmRequest).toHaveBeenCalledWith('login', { mobile: '13800000000', password: 'fixture-password' })
    expect(wrapper.get('[role="alert"]').text()).toBe('账号或密码有误')
  })
})

it('uses a bundled login backdrop and only shows a video when explicitly provided', async () => {
  const wrapper = render(ModernLogin)
  expect(wrapper.get('.brand').attributes('style')).toContain(loginBackdrop)
  expect(wrapper.find('video').exists()).toBe(false)
  await wrapper.setProps({ leftVideoSrc: '/intro.mp4', leftVideoPoster: '/poster.jpg' })
  expect(wrapper.get('video').attributes()).toMatchObject({ src: '/intro.mp4', poster: '/poster.jpg' })
})

it('keeps keyboard focus on both fields inside the real login modal', async () => {
  mount(ModernLogin, { attachTo: document.body, global: { stubs: { transition: false } } })
  await flushPromises()

  for (const type of ['tel', 'password']) {
    const field = document.querySelector<HTMLInputElement>(`.km input[type="${type}"]`)
    expect(field).not.toBeNull()
    field!.focus()
    expect(document.activeElement).toBe(field)
  }
})

it('closes the KM dialog with the close button', async () => {
  const wrapper = render(ModernLogin)
  await wrapper.get('[aria-label="关闭登录"]').trigger('click')
  expect(authStore.setLoginDialog).toHaveBeenCalledWith(false)
})

it('redirects signed-in users away from the login page', () => {
  authStore.isLogin = true
  render(LoginPage)
  expect(push).toHaveBeenCalledWith('/')
})
