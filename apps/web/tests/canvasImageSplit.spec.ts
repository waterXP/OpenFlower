import { enableAutoUnmount, shallowMount } from '@vue/test-utils'
import { NSlider } from 'naive-ui'
import { nextTick } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import ImageSplitModal from '../src/views/canvas/components/modals/ImageSplitModal.vue'

vi.mock('@/locales', () => ({ t: (key: string) => key }))
enableAutoUnmount(afterEach)

async function openSplitter() {
  const modal = shallowMount(ImageSplitModal, {
    props: { show: false, src: '/preview.png' },
    global: { renderStubDefaultSlot: true, stubs: { SvgIcon: true } },
  })
  await modal.setProps({ show: true })
  await modal.findAll('button').find(el => el.text() === 'canvas.split.manual')!.trigger('click')

  async function loadPreview(width: number, height: number) {
    const image = modal.get('img')
    Object.defineProperties(image.element, {
      naturalWidth: { value: width, configurable: true },
      naturalHeight: { value: height, configurable: true },
    })
    await image.trigger('load')
  }
  return { modal, loadPreview }
}

it('draws six tiles and the inset mask from the loaded preview alone', async () => {
  const { modal, loadPreview } = await openSplitter()
  await loadPreview(1920, 1080)
  const cols = modal.findAll('div').find(el => el.text() === 'canvas.split.cols')!
  cols.element.parentElement!.querySelector<HTMLButtonElement>('button:last-child')!.click()
  const outerInset = modal.findAllComponents(NSlider)[0]
  outerInset.vm.$emit('update:value', 75)
  await nextTick()

  const tiles = modal.findAll('svg mask rect[fill="black"]')
  expect(tiles).toHaveLength(6)
  expect(tiles[0].attributes()).toMatchObject({ x: '75', y: '75', width: '590', height: '465' })
  expect(tiles[5].attributes()).toMatchObject({ x: '1255', y: '540', width: '590', height: '465' })
  expect(modal.findAll('svg rect[stroke-dasharray]')).toHaveLength(6)
  expect(modal.findAll('svg rect[stroke="black"]')).toHaveLength(6)
  await modal.findAll('button').find(el => el.text() === 'canvas.split.confirm')!.trigger('click')
  expect(modal.emitted('confirm')?.[0][0]).toMatchObject({ rows: 2, cols: 3, outerInset: 75, tileInset: 0 })
})

it('clears the previous grid while a replacement image loads and uses its new dimensions', async () => {
  const { modal, loadPreview } = await openSplitter()
  await loadPreview(800, 600)
  expect(modal.get('svg[viewBox]').attributes('viewBox')).toBe('0 0 800 600')
  await modal.setProps({ src: '/portrait.png' })
  expect(modal.find('svg[viewBox]').exists()).toBe(false)
  await loadPreview(600, 900)
  expect(modal.get('svg[viewBox]').attributes('viewBox')).toBe('0 0 600 900')
})
