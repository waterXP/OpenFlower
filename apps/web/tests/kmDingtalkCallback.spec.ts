import { mount, enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { router } from '@/router'
import KmLogin from '@/views/login/KmLogin.vue'
import { kmRequest } from '@/api'

vi.mock('vue-router', async importOriginal => ({
  ...await importOriginal<typeof import('vue-router')>(),
  useRouter: () => ({}),
}))
vi.mock('@/layout', () => ({ Layout: {} }))
vi.mock('@/router/permission', () => ({ setupPageGuard: vi.fn() }))
vi.mock('@/store', () => ({ useAuthStore: () => ({ globalConfig: {} }) }))
vi.mock('@/utils/storage', () => ({ ss: {} }))
vi.mock('@/api', () => ({ kmRequest: vi.fn() }))

const callback = '/auth/dingtalk/callback'
const ip = 'http://127.0.0.1:12002'
const state = 'a'.repeat(64)
const code = 'one+two/three='
const params = new URLSearchParams({ state, authCode: code, next: 'https://untrusted.invalid' })
const relay = 'http://localhost:12002/login#' + new URLSearchParams({ kmState: state, code })

function render(url: string, opener: unknown = null) {
  const replace = vi.fn()
  vi.stubGlobal('location', Object.assign(new URL(url), { replace }))
  vi.stubGlobal('opener', opener)
  mount(KmLogin)
  return replace
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.spyOn(history, 'replaceState').mockImplementation(() => {})
})
enableAutoUnmount(afterEach)
afterEach(() => {
  sessionStorage.clear()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('routes the registered DingTalk callback to the login page', () => {
  expect(router.resolve(callback).name).toBe('Login')
})

it('returns to localhost for a cross-origin development popup without sending the code to an unknown opener', () => {
  const opener = {
    get location() { throw new DOMException('Cross origin', 'SecurityError') },
    postMessage: vi.fn(),
  }
  const replace = render(ip + callback + '?' + params, opener)
  expect(replace).toHaveBeenCalledWith(relay)
  expect(opener.postMessage).not.toHaveBeenCalled()
})

it.each([ip, 'https://studio.example.com'])('keeps an opener on %s on its own origin', origin => {
  const opener = { location: { origin }, postMessage: vi.fn() }
  const replace = render(origin + callback + '?' + params, opener)
  expect(replace).not.toHaveBeenCalled()
  expect(opener.postMessage).toHaveBeenCalledWith({ state, code }, origin)
})

it('returns to localhost in the same tab when popups are blocked', () => {
  const replace = render(ip + callback + '?' + params)
  expect(replace).toHaveBeenCalledWith(relay)
})

it('posts the relayed code only to the localhost opener and clears it from the address bar', () => {
  const opener = { postMessage: vi.fn() }
  render(relay, opener)
  expect(opener.postMessage).toHaveBeenCalledWith({ state, code }, 'http://localhost:12002')
  expect(history.replaceState).toHaveBeenCalledWith(history.state, '', '/login')
})

it('ignores a malformed state and does not forward it to another origin', () => {
  const replace = render(ip + callback + '?state=invalid&code=ignore')
  expect(replace).not.toHaveBeenCalled()
  expect(kmRequest).not.toHaveBeenCalled()
})

it('preserves the original direct login callback with the code parameter', () => {
  const opener = { postMessage: vi.fn() }
  render('https://studio.example.com/login?' + new URLSearchParams({ state, code }), opener)
  expect(opener.postMessage).toHaveBeenCalledWith({ state, code }, 'https://studio.example.com')
})

it.each([ip + callback + '?' + params, relay])('exchanges a matching same-tab attempt once', url => {
  sessionStorage.setItem('km.oauth', JSON.stringify({ state, proof: 'local-proof' }))
  vi.mocked(kmRequest).mockResolvedValueOnce({ data: { ticket: 'ticket', organizations: [{ corpId: '1' }] } } as any)
  const replace = render(url)
  expect(replace).not.toHaveBeenCalled()
  expect(kmRequest).toHaveBeenCalledTimes(1)
  expect(kmRequest).toHaveBeenCalledWith('login', { state, code, proof: 'local-proof' })
  expect(sessionStorage.getItem('km.oauth')).toBeNull()
})
