import { enableAutoUnmount, shallowMount } from '@vue/test-utils'
import { nextTick, ref, shallowRef } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import VideoNode from '@/views/canvas/components/nodes/VideoNode.vue'

vi.mock('@/locales', () => ({ t: (key: string) => key }))
vi.mock('@/api/directUpload', () => ({ uploadFileDirect: vi.fn() }))
vi.mock('@vue-flow/core', async importOriginal => ({
  ...await importOriginal<typeof import('@vue-flow/core')>(),
  useVueFlow: () => flow,
  useNodeId: () => 'video',
}))
vi.mock('@vueuse/core', async importOriginal => ({
  ...await importOriginal<typeof import('@vueuse/core')>(),
  useElementSize: () => ({ width: ref(300), height: ref(38) }),
}))

const node = { id: 'video', computedPosition: { x: 200, y: 200 }, dimensions: { width: 200, height: 100 } }
const flow = {
  vueFlowRef: shallowRef(document.createElement('div')),
  dimensions: ref({ width: 1100, height: 720 }),
  viewport: ref({ x: 0, y: 0, zoom: 1 }),
  getSelectedNodes: ref([node]),
}
enableAutoUnmount(afterEach)

function mountVideo() {
  flow.getSelectedNodes.value = [node]
  flow.viewport.value = { x: 0, y: 0, zoom: 1 }
  return shallowMount(VideoNode, {
    props: { id: 'video', data: {}, selected: true, editable: true },
    global: { stubs: { teleport: false, CanvasNodeToolbar: false, SvgIcon: true, Tooltip: { template: '<span><slot name="trigger" /></span>' } } },
  })
}

const toolbar = () => flow.vueFlowRef.value.querySelector<HTMLElement>('.canvas-node-toolbar')

it('renders outside the scaled nodes and keeps the actions centered while zooming and panning', async () => {
  const video = mountVideo()
  expect(toolbar()).not.toBeNull()
  expect(toolbar()!.style.left).toBe('150px')
  for (const zoom of [0.1, 0.5, 0.74, 1, 2]) {
    flow.viewport.value = { x: 300, y: 180, zoom }
    await nextTick()
    expect(parseFloat(toolbar()!.style.left) + 150).toBe(300 + 300 * zoom)
    expect(toolbar()!.style.transform).not.toContain('scale')
    expect(parseFloat(toolbar()!.style.top) + 38).toBeLessThan(180 + 180 * zoom)
  }
  toolbar()!.querySelector('button')!.click()
  await nextTick()
  expect(video.emitted('preview-video')).toHaveLength(1)
  await video.setProps({ selected: false })
  expect(toolbar()).toBeNull()
})

it('avoids the header and side tools, hides offscreen and leaves multiple selection to its own toolbar', async () => {
  mountVideo()
  flow.viewport.value = { x: -265, y: -120, zoom: 1 }
  await nextTick()
  expect(toolbar()).not.toBeNull()
  expect(parseFloat(toolbar()!.style.left)).toBeGreaterThan(66)
  expect(parseFloat(toolbar()!.style.top)).toBeGreaterThan(180)
  flow.viewport.value = { x: 800, y: 0, zoom: 1 }
  await nextTick()
  expect(parseFloat(toolbar()!.style.left) + 300).toBeLessThan(1100)
  flow.viewport.value.x = 1200
  await nextTick()
  expect(toolbar()).toBeNull()
  flow.viewport.value.x = 0
  flow.getSelectedNodes.value = [node, { ...node, id: 'other' }]
  await nextTick()
  expect(toolbar()).toBeNull()
})

it('keeps the toolbar above the zoom controls when a tiny node is at the bottom left', async () => {
  mountVideo()
  flow.viewport.value = { x: 100, y: 685, zoom: 0.1 }
  await nextTick()
  expect(parseFloat(toolbar()!.style.top) + 38).toBeLessThan(720 - 52)
})
