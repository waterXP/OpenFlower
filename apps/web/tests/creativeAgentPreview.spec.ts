import { mount, enableAutoUnmount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import AgentArtifact from '../src/views/creativeChat/agent/AgentArtifact.vue'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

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
