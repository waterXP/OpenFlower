import { readFileSync } from 'node:fs'
import { AxiosError, type AxiosAdapter } from 'axios'
import { setActivePinia } from 'pinia'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { setupPageGuard } from '@/router/permission'
import { store, useAuthStore } from '@/store'
import request from '@/utils/request/axios'
import { ss } from '@/utils/storage'

vi.mock('@/components/common', () => ({ SvgIcon: {} }))
vi.mock('@/api/mjsave', () => ({}))

const originalAdapter = request.defaults.adapter
const html = readFileSync('index.html', 'utf8')
const configUrl = '/config/queryFronet'
const calls = vi.fn<AxiosAdapter>()

function navigation() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{
      path: '/', name: 'Layout', component: {}, children: [
        { path: '/home', component: {} },
        { path: '/projects', component: {}, meta: { requiresAuth: true } },
        { path: '/video', component: {}, meta: { requiresAuth: true } },
      ],
    }],
  })
  setupPageGuard(router)
  return router
}

const unavailable: AxiosAdapter = async config => {
  throw new AxiosError('Service unavailable', undefined, config, undefined, {
    status: 503, statusText: 'Unavailable', headers: {}, config, data: '',
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  setActivePinia(store)
  useAuthStore().$reset()
  document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML
  calls.mockReset().mockImplementation(async config => {
    const data = config.url === configUrl
      ? { siteName: '工作室', globalCustomCss: '' }
      : { userInfo: { username: 'test' }, userBalance: {} }
    return { status: 200, statusText: 'OK', headers: {}, config, data: { code: 200, data } }
  })
  request.defaults.adapter = calls
})

afterEach(() => {
  request.defaults.adapter = originalAdapter
  document.getElementById('globalCustomCss')?.remove()
  document.body.replaceChildren()
  localStorage.clear()
  vi.useRealTimers()
})

it('bounds both startup requests without changing later profile refreshes', async () => {
  useAuthStore().setToken('session')
  const router = navigation()
  await router.push('/home')
  expect(router.currentRoute.value.path).toBe('/projects')
  expect(calls.mock.calls.map(([c]) => c.url)).toEqual([configUrl, '/auth/getInfo'])
  expect(calls.mock.calls[0][0].timeout).toBe(5000)
  expect(calls.mock.calls[1][0].timeout).toBe(5000)
  await useAuthStore().getUserInfo()
  expect(calls.mock.calls[2][0].timeout).toBe(request.defaults.timeout)
})

it('recovers after a ten-second cold start before restoring the saved session', async () => {
  const auth = useAuthStore()
  auth.setToken('session')
  const ready = Date.now() + 10_000
  const success = calls.getMockImplementation()!
  calls.mockImplementation(config => Date.now() < ready ? unavailable(config) : success(config))
  const router = navigation()
  const opened = router.push('/home')
  await vi.advanceTimersByTimeAsync(20_000)
  await opened
  expect(router.currentRoute.value.path).toBe('/projects')
  expect(auth.globalConfigLoading).toBe(false)
  expect(auth.loginDialog).toBe(false)
  expect(calls.mock.calls.filter(([c]) => c.url === '/auth/getInfo')).toHaveLength(1)
})

it('recovers a public home visit from a proxy error or an HTML response without forcing login', async () => {
  calls.mockImplementationOnce(unavailable).mockImplementationOnce(async config => ({
    status: 200, statusText: 'OK', headers: {}, config, data: '<html>Gateway unavailable</html>',
  }))
  const router = navigation()
  const opened = router.push('/home')
  await vi.advanceTimersByTimeAsync(3000)
  await opened
  expect(calls).toHaveBeenCalledTimes(3)
  expect(calls.mock.calls[2][0].params.domain).toBe(window.location.origin)
  expect(useAuthStore().globalConfig.siteName).toBe('工作室')
  expect(useAuthStore().loginDialog).toBe(false)
})

it('prompts once for an expired session after configuration recovers', async () => {
  const auth = useAuthStore()
  auth.setToken('expired')
  const success = calls.getMockImplementation()!
  calls.mockImplementationOnce(unavailable).mockImplementation(async config => {
    if (config.url !== '/auth/getInfo') return success(config)
    throw new AxiosError('Unauthorized', undefined, config, undefined, {
      status: 401, statusText: 'Unauthorized', headers: {}, config, data: '',
    })
  })
  const router = navigation()
  const opened = router.push('/home')
  await vi.advanceTimersByTimeAsync(20_000)
  await opened
  expect(calls.mock.calls.map(([c]) => c.url)).toEqual([configUrl, configUrl, '/auth/getInfo'])
  expect(auth.globalConfigLoading).toBe(false)
  expect(auth.token).toBeFalsy()
  expect(auth.loginDialog).toBe(true)
})

it('stops automatically, then resumes the original protected link after one manual retry', async () => {
  const auth = useAuthStore()
  const success = calls.getMockImplementation()!
  calls.mockImplementation(unavailable)
  const router = navigation()
  const opened = router.push('/video?tab=history#clip')
  await vi.advanceTimersByTimeAsync(21_000)
  const attempts = calls.mock.calls.length
  expect(attempts).toBe(6)
  expect(document.getElementById('startup-error')?.hidden).toBe(false)
  expect(document.activeElement?.id).toBe('startup-retry')
  expect(document.getElementById('app')?.hidden).toBe(true)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(calls).toHaveBeenCalledTimes(attempts)
  calls.mockImplementation(success)
  document.getElementById('startup-retry')!.click()
  await opened
  expect(calls).toHaveBeenCalledTimes(attempts + 1)
  expect(document.getElementById('startup-error')?.hidden).toBe(true)
  expect(document.getElementById('app')?.hidden).toBe(false)
  expect(auth.globalConfigLoading).toBe(false)
  expect(auth.loginDialog).toBe(true)
  expect(router.currentRoute.value.path).toBe('/home')
  expect(ss.get('loginRedirect')).toBe('/video?tab=history#clip')
})

it.each(['null', '{', '{}', '[null,42]'])('opens a protected page with invalid clientMenuList %s', async clientMenuList => {
  useAuthStore().setToken('session')
  calls.mockImplementationOnce(async config => ({
    status: 200, statusText: 'OK', headers: {}, config,
    data: { code: 200, data: { siteName: '工作室', clientMenuList } },
  }))
  const router = navigation()
  await router.push('/video')
  expect(router.currentRoute.value.path).toBe('/video')
})

it('keeps the protected link and session when getInfo briefly returns 503', async () => {
  const auth = useAuthStore()
  auth.setToken('session')
  const success = calls.getMockImplementation()!
  calls.mockImplementationOnce(success).mockImplementationOnce(unavailable)
  const router = navigation()
  const target = '/video?tab=history#clip'
  const opened = router.push(target)
  await vi.advanceTimersByTimeAsync(2000)
  await opened
  expect(router.currentRoute.value.fullPath).toBe(target)
  expect(auth.loginDialog).toBe(false)
  expect(ss.get('loginRedirect')).toBeFalsy()
  expect(calls.mock.calls.map(([c]) => c.url)).toEqual([configUrl, '/auth/getInfo', '/auth/getInfo'])
})

it('offers a manual session retry without losing the canvas link or refetching config', async () => {
  const auth = useAuthStore()
  auth.setToken('session')
  const success = calls.getMockImplementation()!
  calls.mockImplementationOnce(success).mockImplementation(unavailable)
  const router = navigation()
  const target = '/video?canvasId=test#node'
  const opened = router.push(target)
  await vi.advanceTimersByTimeAsync(25_000)
  expect(document.getElementById('startup-error')?.hidden).toBe(false)
  expect(auth.loginDialog).toBe(false)
  expect(auth.token).toBe('session')
  expect(calls).toHaveBeenCalledTimes(7)
  calls.mockImplementation(success)
  document.getElementById('startup-retry')!.click()
  await opened
  expect(router.currentRoute.value.fullPath).toBe(target)
  expect(calls.mock.calls.filter(([c]) => c.url === configUrl)).toHaveLength(1)
})

it('keeps the invitation and opens the page even when click tracking fails', async () => {
  useAuthStore().setToken('session')
  const success = calls.getMockImplementation()!
  calls.mockImplementation(config => config.url === '/user/inviteLink' ? unavailable(config) : success(config))
  const router = navigation()
  await router.push('/video?inVitecode=invite&tab=history#clip')
  expect(router.currentRoute.value.fullPath).toBe('/video?tab=history#clip')
  expect(ss.get('invitedBy')).toBe('invite')
  expect(calls.mock.calls.filter(([c]) => c.url === '/user/inviteLink')).toHaveLength(1)
})
