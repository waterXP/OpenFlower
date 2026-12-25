import { AxiosError } from 'axios'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '@/store'
import { getToken, setToken } from '@/store/modules/auth/helper'
import { get } from '@/utils/request'
import request from '@/utils/request/axios'

vi.mock('@/components/common', () => ({ SvgIcon: {} }))
vi.mock('@/api/mjsave', () => ({}))

const adapter = request.defaults.adapter
const message = '请登录后继续操作'
const errorToast = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('$message', { error: errorToast.mockClear() })
  setActivePinia(createPinia())
  useAuthStore().loadInit = true
})

afterEach(() => {
  request.defaults.adapter = adapter
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function rejectRequest(beforeResponse: () => void = () => {}, status = 401) {
  request.defaults.adapter = async config => {
    beforeResponse()
    const response = { config, status, statusText: 'Unauthorized', headers: {}, data: { code: 401, message } }
    if (status === 200) return response
    throw new AxiosError(message, undefined, config, undefined, response)
  }
  return get({ url: '/canvas/project/list' })
}

function kmToken(id: number, jti: string, exp = 4102444800) {
  return `header.${btoa(JSON.stringify({ id, jti, km: true, exp }))}.signature`
}

function openKmTab() {
  const auth = useAuthStore()
  auth.setToken(kmToken(7, 'old'))
  auth.userInfo = { id: 7, username: 'test', km: {
    userId: '1', accountId: '1', displayName: 'test', email: '', mobile: '',
    corpId: 'team', corpName: 'team', unavailable: false, models: [],
  } }
  return auth
}

describe('session changes while the login dialog is open', () => {
  it('rejects a guest request quietly while login is in progress without reopening the dialog later', async () => {
    const auth = useAuthStore()
    auth.setLoginDialog(true)
    const remove = vi.spyOn(auth, 'removeToken')
    await expect(rejectRequest()).rejects.toThrow(message)
    auth.setLoginDialog(false)
    vi.advanceTimersByTime(3100)
    expect(auth.loginDialog).toBe(false)
    expect(errorToast).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
  })

  it('does not schedule another login prompt when a 401 already opened it', async () => {
    const auth = useAuthStore()
    auth.setToken('expired')
    await expect(rejectRequest()).rejects.toThrow(message)
    expect(auth.loginDialog).toBe(true)
    auth.setLoginDialog(false)
    vi.advanceTimersByTime(3100)
    expect(auth.loginDialog).toBe(false)
  })

  it('keeps the login dialog open without a reload for a wrapped guest 401', async () => {
    const auth = useAuthStore()
    auth.setLoginDialog(true)
    const remove = vi.spyOn(auth, 'removeToken')
    await expect(rejectRequest(undefined, 200)).rejects.toMatchObject({ code: 401 })
    expect(remove).not.toHaveBeenCalled()
    expect(auth.loginDialog).toBe(true)
  })

  it.each([undefined, 'older-session'])('ignores a late 401 sent with %s after login', async token => {
    const auth = useAuthStore()
    if (token) auth.setToken(token)
    await expect(rejectRequest(() => auth.setToken('new-session'))).rejects.toThrow(message)
    vi.advanceTimersByTime(3100)
    expect(auth.token).toBe('new-session')
    expect(getToken()).toBe('new-session')
    expect(auth.loginDialog).toBe(false)
    expect(errorToast).not.toHaveBeenCalled()
  })

  it('keeps a new session when the API wraps a late 401 in a successful HTTP response', async () => {
    const auth = useAuthStore()
    auth.setToken('old-session')
    await expect(rejectRequest(() => auth.setToken('new-session'), 200)).rejects.toMatchObject({ code: 401 })
    expect(auth.token).toBe('new-session')
    expect(getToken()).toBe('new-session')
  })

  it('expires the current session once and does not reopen the dialog after signing in', async () => {
    const auth = useAuthStore()
    auth.setToken('expired')
    await expect(rejectRequest()).rejects.toThrow(message)
    expect(auth.token).toBeFalsy()
    expect(getToken()).toBeFalsy()
    expect(auth.loginDialog).toBe(true)
    auth.setToken('new-session')
    auth.setLoginDialog(false)
    vi.advanceTimersByTime(3100)
    expect(auth.loginDialog).toBe(false)
  })

  it('never erases a newer login saved by another tab when the old tab gets a 401', async () => {
    const auth = useAuthStore()
    auth.setToken('old-tab')
    setToken('other-tab')
    await expect(rejectRequest()).rejects.toThrow(message)
    expect(getToken()).toBe('other-tab')
    expect(auth.token).toBeFalsy()
  })
})

describe('multiple KM tabs', () => {
  it('uses the new session for the same KM identity before the next request', async () => {
    const auth = openKmTab()
    const next = kmToken(7, 'new')
    setToken(next)
    request.defaults.adapter = async config => ({
      config, status: 200, statusText: 'OK', headers: {},
      data: { code: 200, data: config.headers.Authorization },
    })
    expect((await get({ url: '/canvas/project/list' })).data).toBe('Bearer ' + next)
    expect(auth.token).toBe(next)
    expect(auth.userInfo.username).toBe('test')
  })

  it('recognizes a login in another tab while an old request is in flight without replaying it', async () => {
    const auth = openKmTab()
    const next = kmToken(7, 'new')
    const signIn = vi.fn(() => setToken(next))
    await expect(rejectRequest(signIn)).rejects.toThrow(message)
    vi.advanceTimersByTime(3100)
    expect(signIn).toHaveBeenCalledOnce()
    expect(auth.token).toBe(next)
    expect(auth.loginDialog).toBe(false)
    expect(errorToast).not.toHaveBeenCalled()
  })

  it.each([kmToken(8, 'other'), kmToken(7, 'expired', 1)])('does not switch to another identity or an expired token (%#)', async next => {
    const auth = openKmTab()
    setToken(next)
    await expect(rejectRequest()).rejects.toThrow(message)
    expect(auth.token).toBeFalsy()
    expect(auth.loginDialog).toBe(true)
    expect(getToken()).toBe(next)
  })
})
