import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { agentJson } from '@/views/creativeChat/agent/api'
import CreationPicker from '@/views/creativeChat/agent/CreationPicker.vue'
import type { AgentAsset, AgentSession } from '@/views/creativeChat/agent/types'

vi.mock('@/views/creativeChat/agent/api', () => ({ agentJson: vi.fn() }))
vi.mock('@/store', () => ({
  useAuthStore: () => ({
    token: `header.${btoa(JSON.stringify({ id: 7, exp: 4102444800 }))}.signature`,
    userInfo: { km: {} },
  }),
}))
enableAutoUnmount(afterEach)
afterEach(() => vi.resetAllMocks())

const image = { id: 'original', kind: 'image' as const, name: '海报', url: 'https://example.com/image.png' }
const video = { id: 2, status: 'completed', video_url: 'https://example.com/clip.mp4', user_prompt: '演讲' }
const text = { id: 'script', kind: 'text', name: '文案', text: '欢迎' }
const sessions = [{ runs: [{ createdAt: 100, references: [image], steps: [{ state: 'completed', outputs: [text] }] }] }] as AgentSession[]
function picker(references: AgentAsset[] = []) {
  return mount(CreationPicker, {
    props: { sessions, references },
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
