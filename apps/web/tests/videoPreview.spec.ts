import { enableAutoUnmount, flushPromises, mount, shallowMount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import VideoCard from '../src/views/video/components/videoCard.vue'
import VideoPage from '../src/views/video/index.vue'

vi.mock('@/api/aiVideo', () => ({ default: { list: async () => ({ rows: [], count: 0 }) } }))
vi.mock('@/api/modelDisplayConfig', () => ({ fetchModelDisplayConfig: async () => [] }))
vi.mock('@/composables/useModelsellSuppliers', () => ({ isModelsellSupplierSwitching: () => false }))
vi.mock('@/hooks/useIsDark', () => ({ useIsDark: () => true }))
vi.mock('@/utils/wishCommon', () => ({ sleep: vi.fn() }))
vi.mock('@/components/creation/CreationModelSelect.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/common/WishUpload.vue', () => ({ default: { template: '<div />' } }))

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

const ip = 'http://127.0.0.1:12002'
const local = 'http://localhost:12002'

it.each([[ip, local], [local, ip]])('previews saved video assets on %s without changing the record', (page, stored) => {
  vi.stubGlobal('location', new URL(page))
  const file = '/service_file/clip.mp4?v=1#preview'
  const poster = '/service_file/cover.jpg'
  const item = {
    status: 'completed', video_url: stored + file, cover_url: stored + poster,
    video_info: { last_frame_url: stored + '/service_file/frame.png' },
  } as unknown as lumaVideo.lumaInfo
  const card = shallowMount(VideoCard, { props: { item } })
  expect(card.get('video').attributes('src')).toBe(page + file)
  expect(card.get('video').attributes('poster')).toBe(page + poster)
  expect(card.get('a').attributes('href')).toBe(page + '/service_file/frame.png')
  expect(item.video_url).toBe(stored + file)
})

function studio() {
  return mount(VideoPage, {
    global: {
      stubs: {
        CreationStudioShell: { template: '<div><slot name="slider" /><slot name="content" /></div>' },
        NInput: true, SvgIcon: true,
      },
    },
  })
}

it('labels both input modes and shows the upload area only for image input', async () => {
  const page = studio()
  await flushPromises()
  const tabs = page.findAll('.video-mode-tabs .n-tabs-tab__label')
  expect(tabs.map(tab => tab.text())).toEqual(['文生视频', '图生视频'])
  expect(page.find('.video-panel-section--references').exists()).toBe(false)
  await tabs[1].trigger('click')
  expect(page.get('.video-panel-section--references').text()).toContain('上传图片')
  await tabs[0].trigger('click')
  expect(page.find('.video-panel-section--references').exists()).toBe(false)
})

it('embeds inspiration clips without requiring CORS permission from the CDN', async () => {
  const page = studio()
  await flushPromises()
  const clips = page.findAll('.video-inspiration-card video')
  expect(clips.length).toBeGreaterThan(0)
  for (const clip of clips) expect(clip.attributes('crossorigin')).toBeUndefined()
})
