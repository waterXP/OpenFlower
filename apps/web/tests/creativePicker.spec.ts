import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import { ss } from '@/utils/storage'
import { agentJson } from '@/views/creativeChat/agent/api'
import CreationPicker from '@/views/creativeChat/agent/CreationPicker.vue'
import type { AgentAsset, AgentSession } from '@/views/creativeChat/agent/types'

vi.mock('@/views/creativeChat/agent/api', () => ({ agentJson: vi.fn() }))
const tokenFor = (id: number, tag = 'initial') => 'header.' + btoa(JSON.stringify({ id, km: true, exp: 4102444800 })) + '.' + tag
const auth = reactive({ token: tokenFor(7), userInfo: { km: {}, id: 7 }, setLoginDialog: vi.fn() })
vi.mock('@/store', () => ({ useAuthStore: () => auth }))
enableAutoUnmount(afterEach)
afterEach(() => {
  vi.resetAllMocks()
  auth.token = tokenFor(7)
  ss.remove('SECRET_TOKEN')
  ss.remove('loginRedirect')
})

const image = { id: 'original', kind: 'image' as const, name: '海报', url: 'https://example.com/image.png' }
const video = { id: 2, status: 'completed', video_url: 'https://example.com/clip.mp4', user_prompt: '演讲' }
const text = { id: 'script', kind: 'text', name: '文案', text: '欢迎' }
const sessions = [{ runs: [{ createdAt: 100, references: [image], steps: [{ state: 'completed', outputs: [text] }] }] }] as AgentSession[]
function picker(references: AgentAsset[] = [], replaceAudio = false, onlyKind?: 'image') {
  return mount(CreationPicker, {
    props: { sessions, references, replaceAudio, onlyKind },
    global: { stubs: { Modal: { props: ['show'], template: '<div v-if="show"><slot /></div>' } } },
  })
}

it('loads only personal results, keeps selections across filters, and enforces remaining slots', async () => {
  vi.mocked(agentJson).mockImplementation(async path => {
    if (path.startsWith('/midjourney/')) return { rows: [{ status: 3, imgUrl: image.url, title: image.name }] }
    if (path.startsWith('/luma_video/')) return { rows: [video] }
    return { rows: [] }
  })
  const view = picker([image, ...Array.from({ length: 6 }, (_, i) => ({ ...image, url: image.url + i }))])
  await flushPromises()
  expect(vi.mocked(agentJson).mock.calls.map(([path]) => path)).toEqual([
    '/midjourney/drawList?page=1&size=20', '/luma_video/list?page=1&pageSize=20', '/audio/generations?page=1&size=20',
  ])
  expect(view.get('button[aria-label="海报"]').attributes('disabled')).toBeDefined()
  await view.get('button[aria-label="演讲"]').trigger('click')
  await view.get('[data-kind="text"]').trigger('click')
  expect(view.find('button[aria-label="演讲"]').exists()).toBe(false)
  expect(view.get('button[aria-label="文案"]').attributes('disabled')).toBeDefined()
  await view.get('.confirm').trigger('click')
  expect(view.emitted('confirm')).toMatchObject([[[{ kind: 'video', url: video.video_url }]]])
})

it('keeps working when one source fails, retries and pages past failed tasks without listing user uploads', async () => {
  let first = true
  vi.mocked(agentJson).mockImplementation(async path => {
    if (!path.startsWith('/midjourney/')) return { rows: [] }
    if (first) { first = false; throw new Error('unavailable') }
    if (path.includes('page=1')) return { rows: [{ status: 5, imgUrl: image.url }], count: 21 }
    return { rows: [{ status: 3, imgUrl: image.url, title: image.name }], count: 21 }
  })
  const view = picker()
  await flushPromises()
  expect(view.find('button[aria-label="文案"]').exists()).toBe(true)
  expect(view.find('button[aria-label="海报"]').exists()).toBe(false)
  await view.get('[role="alert"] button').trigger('click')
  await flushPromises()
  await view.get('.load-more').trigger('click')
  await flushPromises()
  await view.get('input[type="search"]').setValue('海报')
  expect(view.find('button[aria-label="海报"]').exists()).toBe(true)
  expect(view.find('button[aria-label="文案"]').exists()).toBe(false)
  expect(view.find('.load-more').exists()).toBe(false)
})

it('accepts exactly one replacement recording even if every attachment slot is used', async () => {
  vi.mocked(agentJson).mockResolvedValue({ rows: [1, 2].map(id => ({
    id, status: 2, text: '录音' + id, audioUrl: 'https://example.org/' + id + '.mp3',
  })) })
  const view = picker(Array(8).fill(image), true)
  await flushPromises()
  expect(vi.mocked(agentJson).mock.calls.map(([path]) => path)).toEqual(['/audio/generations?page=1&size=20'])
  expect(view.find('[data-kind="image"]').exists()).toBe(false)
  await view.get('button[aria-label="录音1"]').trigger('click')
  expect(view.get('button[aria-label="录音2"]').attributes('disabled')).toBeDefined()
  expect(view.get('.confirm').text()).toBe('替换录音')
  await view.get('.confirm').trigger('click')
  expect(view.emitted('confirm')).toMatchObject([[[{ kind: 'audio', name: '录音1' }]]])
})

it('offers the complete original recording as audio for a speech, without adding its filename as a script', async () => {
  const audioUrl = '/api/audio/media/7_full.wav?exp=4102444800&sig=test'
  vi.mocked(agentJson).mockImplementation(async path => ({ rows: path.startsWith('/audio/generations') ? [
    { id: 55, userId: 7, mode: 'recording', status: 2, audioUrl, text: '演讲原声.wav', model: 'upload' },
    { id: 56, userId: 8, mode: 'recording', status: 2, audioUrl, text: '其他账号.wav' },
  ] : [] }))
  const view = picker()
  await flushPromises()
  await view.get('[data-kind="audio"]').trigger('click')
  expect(view.find('button[aria-label="其他账号.wav"]').exists()).toBe(false)
  await view.get('button[aria-label="演讲原声.wav"]').trigger('click')
  await view.get('.confirm').trigger('click')
  expect(view.emitted('confirm')?.[0][0]).toMatchObject([{ kind: 'audio', audioGenerationId: 55, url: location.origin + audioUrl }])
})

it('offers login for an expired image session and reloads the same picker after sign-in', async () => {
  vi.mocked(agentJson).mockRejectedValueOnce(Object.assign(new Error('unauthorized'), { status: 401 }))
    .mockResolvedValue({ rows: [{ status: 3, imgUrl: image.url, title: image.name }] })
  const view = picker([], false, 'image')
  await flushPromises()
  expect(view.get('[role=alert]').text()).toContain('登录已失效')
  await view.get('[role=alert] button').trigger('click')
  expect(auth.setLoginDialog).toHaveBeenCalledWith(true)
  auth.token = tokenFor(7, 'renewed')
  await flushPromises()
  expect(view.find('[role=alert]').exists()).toBe(false)
  expect(view.find('[aria-label=海报]').exists()).toBe(true)
  expect(vi.mocked(agentJson).mock.calls[1][1]).toBe(auth.token)
})

it('uses a renewed KM session from the same account, never another account', async () => {
  vi.mocked(agentJson).mockResolvedValue({ rows: [] })
  ss.set('SECRET_TOKEN', tokenFor(8, 'wrong'))
  const view = picker([], false, 'image')
  await flushPromises()
  expect(vi.mocked(agentJson).mock.calls[0][1]).toBe(tokenFor(7))
  view.unmount()
  ss.set('SECRET_TOKEN', tokenFor(7, 'renewed'))
  picker([], false, 'image')
  await flushPromises()
  expect(vi.mocked(agentJson).mock.calls[1][1]).toBe(tokenFor(7, 'renewed'))
})

it('shows a retry and HTTP status instead of a login action on upstream failures', async () => {
  vi.mocked(agentJson).mockRejectedValueOnce(Object.assign(new Error('unavailable'), { status: 502 }))
  const view = picker([], false, 'image')
  await flushPromises()
  expect(view.get('[role=alert]').text()).toContain('502')
  expect(view.get('[role=alert] button').text()).toBe('重试')
  expect(auth.setLoginDialog).not.toHaveBeenCalled()
})

it.each([200, 401])('keeps a session error code from an HTTP %s response', async status => {
  const api = await vi.importActual<typeof import('@/views/creativeChat/agent/api')>('@/views/creativeChat/agent/api')
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ code: 401, success: false, message: '登录过期' }, { status })))
  try {
    await expect(api.agentJson('/midjourney/drawList', 'expired')).rejects.toMatchObject({ status: 401 })
  } finally { vi.unstubAllGlobals() }
})
