import { mount, enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import AgentArtifact from '../src/views/creativeChat/agent/AgentArtifact.vue'

import { agentJson } from '../src/views/creativeChat/agent/api'

vi.mock('@/store', () => ({ useAuthStore: () => ({ token: 'test-token' }) }))
vi.mock('../src/views/creativeChat/agent/api', () => ({ agentJson: vi.fn() }))
enableAutoUnmount(afterEach)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.mocked(agentJson).mockReset()
})

const ip = 'http://127.0.0.1:12002'
const local = 'http://localhost:12002'
const file = '/service_file/image%20one.png?v=3&signature=a%2Bb#preview'

it.each([[ip, local], [local, ip]])('previews saved images on %s without rewriting the tool reference', async (page, stored) => {
  vi.stubGlobal('location', new URL(page))
  const asset = { id: 'image', kind: 'image' as const, name: '星际飞船', url: stored + file }
  const view = mount(AgentArtifact, { props: { asset } })
  expect(view.get('img').attributes('src')).toBe(page + file)
  expect(view.get('a').attributes('href')).toBe(page + file)
  await view.get('button').trigger('click')
  expect(view.emitted('reference')?.[0]).toEqual([{ ...asset, url: stored + file }])
})

it('previews the video and poster on the page origin', () => {
  vi.stubGlobal('location', new URL(ip))
  const asset = {
    id: 'clip', kind: 'video' as const, name: '短片', url: local + '/service_file/clip.mp4', cover: local + file,
  }
  const video = mount(AgentArtifact, { props: { asset } }).get('video')
  expect(video.attributes('src')).toBe(ip + '/service_file/clip.mp4')
  expect(video.attributes('poster')).toBe(ip + file)
})

it.each([
  [ip, 'https://cdn.example.com' + file],
  [ip, 'http://localhost:9522' + file],
  [ip, 'https://localhost:12002' + file],
  [ip, local + '/other/file.png'],
  ['https://studio.example.com', local + file],
])('leaves unrelated media alone on %s for %s', (page, url) => {
  vi.stubGlobal('location', new URL(page))
  const asset = { id: 'saved', kind: 'image' as const, name: '图片', url }
  expect(mount(AgentArtifact, { props: { asset } }).get('img').attributes('src')).toBe(url)
})

it('labels older agent results while keeping the original model on reuse', async () => {
  const asset = { id: 'saved', kind: 'text' as const, name: '文案', model: 'deepseek-v4-pro-ga-260813', text: '雨天' }
  const view = mount(AgentArtifact, { props: { asset } })
  expect(view.get('footer small').text()).toBe('DeepSeek V4 Pro GA')
  await view.setProps({ modelName: '团队对话' })
  expect(view.get('footer small').text()).toBe('团队对话')
  await view.get('button').trigger('click')
  expect(view.emitted('reference')?.[0]).toEqual([asset])
})

const track = '/api/audio/media/7_first.wav'
const expired = { id: 'take', kind: 'audio' as const, audioGenerationId: 21, name: '配音 · 首段试听',
  url: location.origin + track + '?exp=1&sig=old' }
const fresh = track + '?exp=4102444800&sig=new'

it('recovers a saved voice preview and open-file link without regenerating or changing its saved source', async () => {
  vi.mocked(agentJson).mockResolvedValueOnce({ id: 21, status: 2, audioUrl: fresh })
  const view = mount(AgentArtifact, { props: { asset: expired } })
  expect(view.find('audio').attributes('src')).not.toBe(expired.url)
  await flushPromises()
  expect(agentJson).toHaveBeenCalledExactlyOnceWith('/audio/generations/21', 'test-token', undefined, expect.any(AbortSignal))
  expect(view.get('audio').attributes('src')).toBe(location.origin + fresh)
  expect(view.get('a').attributes('href')).toBe(location.origin + fresh)
  expect(expired.url).toContain('sig=old')
})

it('renews a visible preview left open, without interrupting playback', async () => {
  vi.useFakeTimers()
  const exp = Math.floor(Date.now() / 1000) + 60
  const url = location.origin + track + '?exp=' + exp
  vi.mocked(agentJson).mockResolvedValueOnce({ id: 21, status: 2, audioUrl: fresh })
  const view = mount(AgentArtifact, { props: { asset: { ...expired, url } } })
  expect(view.get('audio').attributes('src')).toBe(url)
  await view.get('audio').trigger('play')
  await vi.advanceTimersByTimeAsync(61000)
  expect(agentJson).not.toHaveBeenCalled()
  await view.get('audio').trigger('pause')
  await flushPromises()
  expect(view.get('audio').attributes('src')).toBe(location.origin + fresh)
})

it('does not substitute a different recording and offers a manual reload if renewal fails', async () => {
  vi.mocked(agentJson)
    .mockResolvedValueOnce({ id: 21, status: 2, audioUrl: fresh.replace('first', 'other') })
    .mockResolvedValueOnce({ id: 21, status: 2, audioUrl: fresh })
  const view = mount(AgentArtifact, { props: { asset: expired } })
  await flushPromises()
  expect(view.find('audio').attributes('src')).toBeUndefined()
  expect(view.find('a').exists()).toBe(false)
  expect(view.get('[role="alert"]').text()).toContain('重新加载')
  await view.get('[role="alert"] button').trigger('click')
  await flushPromises()
  expect(view.get('audio').attributes('src')).toBe(location.origin + fresh)
  expect(agentJson).toHaveBeenCalledTimes(2)
})

it('retries a rejected signed link only once, leaving public audio alone', async () => {
  vi.mocked(agentJson).mockResolvedValue({ id: 21, status: 2, audioUrl: fresh })
  const view = mount(AgentArtifact, { props: { asset: { ...expired, url: location.origin + fresh + 'old' } } })
  await view.get('audio').trigger('error')
  await flushPromises()
  expect(view.get('audio').attributes('src')).toBe(location.origin + fresh)
  await view.get('audio').trigger('error')
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toContain('重新加载')
  await view.setProps({ asset: { ...expired, url: 'https://cdn.example.com/voice.mp3' } })
  await view.get('audio').trigger('error')
  expect(agentJson).toHaveBeenCalledOnce()
})
