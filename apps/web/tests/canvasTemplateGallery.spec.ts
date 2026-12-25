import { enableAutoUnmount, shallowMount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import CanvasTemplateGalleryModal from '@/views/canvas/components/modals/CanvasTemplateGalleryModal.vue'
import CanvasSideToolbar from '@/views/canvas/components/toolbar/CanvasSideToolbar.vue'

vi.mock('@/locales', () => ({ t: (key: string) => key }))
enableAutoUnmount(afterEach)

function template(id: number, category: string) {
  return { id, title: `Template ${id}`, category, description: '', coverUrl: '', tags: [] }
}

it('only shows the template button when the gallery has templates', async () => {
  const toolbar = shallowMount(CanvasSideToolbar, {
    props: { isPanMode: false, spacePressed: false, hasTemplates: false },
    global: { stubs: {
      Tooltip: { template: '<div><slot name="trigger" /><slot /></div>' },
      Button: { template: '<button />' },
    } },
  })
  expect(toolbar.text()).not.toContain('canvas.leftToolbar.template')
  expect(toolbar.text()).toContain('canvas.leftToolbar.asset')

  await toolbar.setProps({ hasTemplates: true })
  expect(toolbar.text()).toContain('canvas.leftToolbar.template')
  await toolbar.get('button[aria-label="canvas.leftToolbar.template"]').trigger('click')
  expect(toolbar.emitted('open-template-gallery')).toHaveLength(1)
})

it('shows only populated tabs in order and falls back to all if the selected category disappears', async () => {
  const gallery = shallowMount(CanvasTemplateGalleryModal, {
    props: { show: true, loading: false, templates: [template(1, 'video'), template(2, 'image'), template(3, 'video')] },
    global: { renderStubDefaultSlot: true },
  })
  const tabs = () => gallery.findAll('button').map(button => button.text())
  expect(tabs()).toEqual(['canvas.categories.all', 'canvas.categories.image', 'canvas.categories.video'])
  await gallery.findAll('button')[2].trigger('click')
  expect(gallery.text()).toContain('Template 1')
  expect(gallery.text()).not.toContain('Template 2')
  expect(gallery.text()).toContain('Template 3')

  await gallery.setProps({ templates: [template(4, 'workflow')] })
  expect(tabs()).toEqual(['canvas.categories.all', 'canvas.categories.workflow'])
  expect(gallery.text()).toContain('Template 4')

  await gallery.setProps({ templates: [] })
  expect(tabs()).toEqual([])
})
