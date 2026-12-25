import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'
import { submitWithTurnstile, verifyAuthSubmission } from '@openflower/ui/auth-turnstile'
import { fetchEmbeddedModelsellSsoExchangeAPI, fetchLoginAPI, kmRequest } from '@/api'
import request from '@/utils/request/axios'

vi.mock('@/store', () => ({ useAuthStore: () => ({}), useGlobalStore: () => ({}) }))
vi.mock('@/utils/wishCommon', () => ({ createDoubleFn: (fn: () => void) => fn }))
vi.mock('@/api/mjsave', () => ({}))

type RenderOptions = { action: string; callback(token: string): void; 'expired-callback'(): void }
let widgets: RenderOptions[] = []
let removed: string[] = []
const defaultAdapter = request.defaults.adapter
const genericErrorToast = vi.fn()

beforeEach(() => {
  widgets = []
  removed = []
  genericErrorToast.mockClear()
  vi.stubGlobal('$message', { error: genericErrorToast })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true, json: async () => ({ data: { siteKey: 'test-site-key' } }),
  }))
  vi.stubGlobal('turnstile', {
    render: (_element: HTMLElement, options: RenderOptions) => {
      widgets.push(options)
      return String(widgets.length - 1)
    },
    remove: (id: string) => removed.push(id),
  })
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})

afterEach(() => {
  request.defaults.adapter = defaultAdapter
  window.dispatchEvent(new Event('pagehide'))
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

function fakeAuthAdapter(responses: Array<{ status: number; challenge?: string; message?: string } | Error>) {
  const received: { url?: string; data: any }[] = []
  request.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const next = responses.shift()
    if (!next) throw new Error('Unexpected auth request')
    received.push({ url: config.url, data: JSON.parse(config.data) })
    if (next instanceof Error) throw next
    const response: AxiosResponse = {
      config,
      data: { code: next.status, message: next.message, data: { consentRequired: true } },
      status: next.status,
      statusText: String(next.status),
      headers: new AxiosHeaders(next.challenge ? { 'X-OpenFlower-Challenge': next.challenge } : {}),
    }
    if (next.status >= 400) throw new AxiosError('Auth request rejected', undefined, config, undefined, response)
    return response
  }
  return received
}

describe('on-demand Turnstile for authentication requests', () => {
  const login = { username: 'example-user', password: 'example-password' }
  const embed = { code: 'temporary-code', siteOrigin: 'https://modelsell.example', redirect: '/image', callbackUrl: 'https://openflower.example/auth/modelsell/callback' }

  it('shows the KM login wait time without loading Cloudflare or retrying', async () => {
    const message = '登录尝试过多，请在 2 分 5 秒后重试'
    const requests = fakeAuthAdapter([{ status: 429, message }])
    await expect(kmRequest('login', login)).rejects.toThrow(message)
    expect(requests).toHaveLength(1)
    expect(fetch).not.toHaveBeenCalled()
    expect(document.querySelector('dialog')).toBeNull()
    expect(widgets).toHaveLength(0)
  })

  it('submits low-risk logins without fetching verification config or starting the widget', async () => {
    const requests = fakeAuthAdapter([{ status: 200 }])

    await fetchLoginAPI(login)

    expect(requests).toEqual([{ url: '/auth/login', data: login }])
    expect(fetch).not.toHaveBeenCalled()
    expect(document.querySelector('dialog')).toBeNull()
    expect(widgets).toHaveLength(0)
  })

  it('retries a challenged embedded exchange with the original parameters and a single proof', async () => {
    const requests = fakeAuthAdapter([{ status: 403, challenge: 'turnstile' }, { status: 200 }])
    const initialPayload = { ...embed }
    const result = fetchEmbeddedModelsellSsoExchangeAPI(initialPayload)
    initialPayload.code = 'changed-after-submit'
    await vi.waitFor(() => expect(widgets).toHaveLength(1))
    expect(widgets[0].action).toBe('sso_embed')
    expect(requests).toEqual([{ url: '/auth/modelsell/embed/exchange', data: embed }])

    widgets[0].callback('verified-proof')
    await expect(result).resolves.toMatchObject({ code: 200 })

    expect(requests[1]).toEqual({ url: '/auth/modelsell/embed/exchange', data: { ...embed, turnstileToken: 'verified-proof' } })
    expect(requests).toHaveLength(2)
    expect(genericErrorToast).not.toHaveBeenCalled()
  })

  it('keeps ordinary forbidden and network errors on the existing path without retry', async () => {
    const requests = fakeAuthAdapter([{ status: 403, message: 'Request denied' }, new AxiosError('Network Error')])

    await expect(fetchLoginAPI(login)).rejects.toThrow('Request denied')
    await expect(fetchLoginAPI(login)).rejects.toThrow('Network Error')

    expect(requests).toHaveLength(2)
    expect(fetch).not.toHaveBeenCalled()
    expect(genericErrorToast).toHaveBeenCalledExactlyOnceWith('Request denied')
  })

  it('does not start a second verification if the retry is challenged again', async () => {
    const challenge = { response: { status: 403, headers: { 'X-OpenFlower-Challenge': 'turnstile' } } }
    const send = vi.fn().mockRejectedValue(challenge)
    const pending = submitWithTurnstile('login', '/api', { ...login, turnstileToken: 'stale-proof' }, send)
    const failure = expect(pending).rejects.toBe(challenge)
    await vi.waitFor(() => expect(widgets).toHaveLength(1))
    widgets[0].callback('verified-proof')
    await failure

    expect(send.mock.calls).toEqual([[login], [{ ...login, turnstileToken: 'verified-proof' }]])
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(widgets).toHaveLength(1)
  })
})

describe('single-submission authentication challenge', () => {
  it('uses a fresh widget for each submission, even after a successful login', async () => {
    const first = verifyAuthSubmission('login', '/api/')
    await vi.waitFor(() => expect(widgets).toHaveLength(1))
    expect(fetch).toHaveBeenCalledWith('/api/auth/turnstile/config', expect.objectContaining({ cache: 'no-store' }))
    expect(widgets[0]).toMatchObject({ sitekey: 'test-site-key', action: 'login' })
    await expect(verifyAuthSubmission('login')).rejects.toThrow()
    widgets[0].callback('first-proof')
    await expect(first).resolves.toBe('first-proof')
    expect(document.querySelector('dialog')).toBeNull()

    const second = verifyAuthSubmission('login')
    await vi.waitFor(() => expect(widgets).toHaveLength(2))
    widgets[1].callback('second-proof')
    await expect(second).resolves.toBe('second-proof')
    expect(removed).toEqual(['0', '1'])
  })

  it('does not submit an expired token; retry creates a separate challenge', async () => {
    const pending = verifyAuthSubmission('register')
    await vi.waitFor(() => expect(widgets).toHaveLength(1))
    widgets[0]['expired-callback']()
    widgets[0].callback('expired-proof')
    const retry = document.querySelector('dialog button') as HTMLButtonElement
    expect(retry.hidden).toBe(false)
    retry.click()
    await vi.waitFor(() => expect(widgets).toHaveLength(2))
    widgets[0].callback('obsolete-proof')
    expect(widgets[1].action).toBe('register')
    widgets[1].callback('fresh-proof')
    await expect(pending).resolves.toBe('fresh-proof')
  })

  it('fails closed if the configuration is unavailable and cleans up on navigation', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: false } as Response)
    const pending = verifyAuthSubmission('sso_embed')
    await vi.waitFor(() => expect(document.querySelector('dialog button')).toHaveProperty('hidden', false))
    expect(widgets).toHaveLength(0)
    window.dispatchEvent(new Event('popstate'))
    await expect(pending).rejects.toThrow()
    expect(document.querySelector('dialog')).toBeNull()
  })
})
