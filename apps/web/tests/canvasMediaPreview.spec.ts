import { enableAutoUnmount, shallowMount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import CanvasCover from '../src/views/canvas/components/CanvasCover.vue'
import PublishModal from '../src/views/canvas/components/modals/PublishModal.vue'
import PublishToTemplateModal from '../src/views/canvas/components/modals/PublishToTemplateModal.vue'
import CanvasTemplateGalleryModal from '../src/views/canvas/components/modals/CanvasTemplateGalleryModal.vue'
import ImageNode from '../src/views/canvas/components/nodes/ImageNode.vue'
import VideoNode from '../src/views/canvas/components/nodes/VideoNode.vue'
import MusicNode from '../src/views/canvas/components/nodes/MusicNode.vue'
import CanvasImagePreview from '../src/views/canvas/components/overlays/CanvasImagePreview.vue'
import CanvasVideoPreview from '../src/views/canvas/components/overlays/CanvasVideoPreview.vue'
import { renderFocusChipContent } from '../src/views/canvas/utils/renderFocusChip'

vi.mock('@/api/directUpload', () => ({ uploadFileDirect: vi.fn() }))
vi.mock('@/api/canvasProject', () => ({ fetchCanvasTagsHot: async () => ({ rows: [] }) }))
vi.mock('@/api/canvasTemplate', () => ({ submitCanvasTemplate: vi.fn() }))
vi.mock('naive-ui', async importOriginal => ({
  ...await importOriginal<typeof import('naive-ui')>(),
  useMessage: () => ({}),
}))
vi.mock('@/api/focusSegment', () => ({ apiFocusSegment: vi.fn() }))
vi.mock('@/store', () => ({ useAuthStore: () => ({ globalConfig: {} }) }))
vi.mock('@/locales', () => ({ t: (key: string) => key }))
vi.mock('@/components/common', () => ({ SvgIcon: { template: '<i />' } }))

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

const ip = 'http://127.0.0.1:12002'
const local = 'http://localhost:12002'
const image = '/service_file/image%201.png?v=1#preview'
const cover = '/service_file/cover.jpg'
const clip = '/service_file/clip.mp4'
const props = { id: 'node', selected: false, editable: true }
const global = { stubs: { SvgIcon: true } }

it.each([[ip, local], [local, ip]])('previews both publish forms on %s without replacing the saved cover', (page, stored) => {
  vi.stubGlobal('location', new URL(page))
  const initialData = {
    title: '画布', description: '', category: 'video', tags: [], isPublic: false,
    coverUrl: stored + image, workUrl: stored + clip,
  }
  const modal = { renderStubDefaultSlot: true }
  const template = shallowMount(PublishToTemplateModal, {
    props: { show: true, canvasId: 'canvas', initialCoverUrl: initialData.coverUrl }, global: modal,
  })
  const work = shallowMount(PublishModal, { props: { show: true, initialData, previewLink: '' }, global: modal })
  expect(template.get('img').attributes('src')).toBe(page + image)
  expect(work.get('img').attributes('src')).toBe(page + image)
  expect(work.get('video').attributes('src')).toBe(page + clip)
  expect(initialData.coverUrl).toBe(stored + image)
})

it('renders a local cover in the template gallery', () => {
  vi.stubGlobal('location', new URL(ip))
  const gallery = shallowMount(CanvasTemplateGalleryModal, {
    props: { show: true, loading: false, templates: [{ id: 1, title: '画布', description: '', category: 'image', tags: [], coverUrl: local + cover }] },
    global: { stubs: { NModal: true, NSpin: true, SvgIcon: true }, renderStubDefaultSlot: true },
  })
  expect(gallery.get('img').attributes('src')).toBe(ip + cover)
})

it('shows saved prompt chips without changing the source image', () => {
  vi.stubGlobal('location', new URL(ip))
  const element = document.createElement('span')
  const chip = { label: '参考图', sourceUrl: local + image }
  renderFocusChipContent(element, chip, false)
  expect(element.querySelector('img')?.src).toBe(ip + image)
  expect(chip.sourceUrl).toBe(local + image)
})

it.each([[ip, local], [local, ip]])('renders saved canvas images on %s and keeps the original references', async (page, stored) => {
  vi.stubGlobal('location', new URL(page))
  const data = { content: stored + image, contentImages: [stored + image, stored + cover] }
  const node = shallowMount(ImageNode, { props: { ...props, data }, global })
  expect(node.get('img.z-10').attributes('src')).toBe(page + image)
  expect(node.get('img[loading="lazy"]').attributes('src')).toBe(page + cover)
  await node.get('img.z-10').trigger('dblclick')
  expect(node.emitted('preview-image')?.[0]).toEqual([[stored + image, stored + cover]])
  expect(node.emitted('node-patch')).toBeUndefined()
})

it('stops retrying a missing file and resets when the node receives another image', async () => {
  vi.stubGlobal('location', new URL(ip))
  const node = shallowMount(ImageNode, { props: { ...props, data: { content: ip + cover } }, global })
  const img = node.get('img.z-10')
  await img.trigger('error')
  const retry = img.attributes('src')
  expect(retry).toContain(ip + cover + '?t=')
  await img.trigger('error')
  expect(img.attributes('src')).toBe(retry)
  await node.setProps({ data: { content: local + image } })
  expect(img.attributes('src')).toBe(ip + image)
})

it('loads the saved video cover and hover playback on the page origin', async () => {
  vi.stubGlobal('location', new URL(ip))
  const data = { content: local + clip, coverUrl: local + cover }
  const node = shallowMount(VideoNode, { props: { ...props, data }, global })
  expect(node.get('img').attributes('src')).toBe(ip + cover)
  await node.get('.node-content').trigger('mouseenter')
  expect(node.get('video').attributes('src')).toBe(ip + clip)
  await node.get('video').trigger('dblclick')
  expect(node.emitted('preview-video')?.[0]).toEqual([{ id: props.id, url: local + clip }])
})

it('shows full-size previews, thumbnails and canvas covers on the page origin', async () => {
  vi.stubGlobal('location', new URL(ip))
  const gallery = shallowMount(CanvasImagePreview, { props: { visible: true, urls: [local + image, local + cover] } })
  expect(gallery.findAll('img').map(img => img.attributes('src'))).toEqual([ip + image, ip + image, ip + cover])
  await gallery.get('button[title="Next"]').trigger('click')
  expect(gallery.get('img').attributes('src')).toBe(ip + cover)
  const video = shallowMount(CanvasVideoPreview, { props: { visible: true, url: local + clip, controls: true } })
  expect(video.get('video').attributes('src')).toBe(ip + clip)
  const snapshot = shallowMount(CanvasCover, { props: { src: local + cover } })
  expect(snapshot.get('img').attributes('src')).toBe(ip + cover)
})

it('previews saved audio and artwork on the page origin', () => {
  vi.stubGlobal('location', new URL(ip))
  const musicGenInfo = { musicUrl: local + '/service_file/song.mp3', imageUrl: local + cover }
  const node = shallowMount(MusicNode, { props: { ...props, data: { musicGenInfo } }, global })
  expect(node.get('audio').attributes('src')).toBe(ip + '/service_file/song.mp3')
  expect(node.get('img').attributes('src')).toBe(ip + cover)
})
