import { enableAutoUnmount, shallowMount } from '@vue/test-utils'
import { NButton } from 'naive-ui'
import { afterEach, expect, it, vi } from 'vitest'
import ImageCollageModal from '../src/views/canvas/components/modals/ImageCollageModal.vue'

vi.mock('@/api/directUpload', () => ({ uploadFileDirect: vi.fn() }))
vi.mock('@/locales', () => ({ t: (key: string) => key }))
vi.mock('@/components/common', () => ({ SvgIcon: { template: '<i />' } }))
enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

async function openCollage(images: string[]) {
  const modal = shallowMount(ImageCollageModal, {
    props: { show: false, images },
    global: { renderStubDefaultSlot: true },
  })
  await modal.setProps({ show: true })
  return modal
}

it('shows the connected image and fits its intrinsic size to the selectable layer', async () => {
  vi.stubGlobal('location', new URL('http://127.0.0.1:12002'))
  const modal = await openCollage(['http://localhost:12002/service_file/scene%20(1).png'])
  const preview = modal.get('.collage-item img')
  expect(preview.attributes('src')).toBe('http://127.0.0.1:12002/service_file/scene%20(1).png')
  expect(preview.attributes('crossorigin')).toBe('anonymous')
  expect(preview.attributes('draggable')).toBe('false')
  Object.defineProperties(preview.element, {
    naturalWidth: { value: 1920 }, naturalHeight: { value: 1080 },
  })
  await preview.trigger('load')
  const layer = modal.get<HTMLElement>('.collage-item')
  expect(layer.element.style.width).toBe('80%')
  expect(layer.element.style.height).toBe('45%')
  expect(layer.element.style.top).toBe('27.5%')
  expect(modal.findAllComponents(NButton).at(-1)?.props('disabled')).toBe(false)
  await layer.trigger('mousedown')
  window.dispatchEvent(new MouseEvent('mouseup'))
  expect(layer.classes()).toContain('active')
})

it('explains how to add an image and prevents exporting an empty or failed preview', async () => {
  const empty = await openCollage([])
  expect(empty.text()).toContain('canvas.collage.addHint')
  expect(empty.findAllComponents(NButton).at(-1)?.props('disabled')).toBe(true)

  const modal = await openCollage(['/missing.png'])
  const confirm = modal.findAllComponents(NButton).at(-1)!
  expect(confirm.props('disabled')).toBe(true)
  await modal.get('.collage-item img').trigger('error')
  expect(modal.text()).toContain('canvas.collage.loadFailed')
  expect(confirm.props('disabled')).toBe(true)
})
