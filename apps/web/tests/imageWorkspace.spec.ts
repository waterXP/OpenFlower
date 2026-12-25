import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import ImageWorkspace from '@/views/image/draw.vue'

const { submit, history, catalog } = vi.hoisted(() => ({
  submit: vi.fn(), history: vi.fn(), catalog: vi.fn(),
}))
vi.mock('@/api', () => ({ fetchMidjourneyDrawList: history, fetchMidjourneyFullPrompt: vi.fn() }))
vi.mock('@/api/mjDraw', () => ({ fetchDrawTaskAPI: submit }))
vi.mock('@/api/modelDisplayConfig', () => ({ fetchModelDisplayConfig: catalog }))
vi.mock('@/store', () => ({ useAuthStore: () => ({ isLogin: true, globalConfig: { mjChannel: 2 } }) }))
vi.mock('vue-router', () => ({ useRoute: () => ({ path: '/image', query: {} }), useRouter: () => ({}) }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
vi.mock('@/locales', () => ({ t: (key: string) => key }))
vi.mock('@/hooks/useBasicLayout', () => ({ useBasicLayout: () => ({ isMobile: { value: false }, isSmallLg: { value: false } }) }))
vi.mock('@/composables/useModelsellSuppliers', () => ({ isModelsellSupplierSwitching: () => false }))
vi.mock('@/components/common/WishUpload.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/creation/CreationModelSelect.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/common/WishScrollBar.vue', () => ({ default: { template: '<div><slot /></div>' } }))
vi.mock('@/views/image/components/drawShowCardNew.vue', () => ({ default: { template: '<div class="result" />' } }))
vi.mock('naive-ui', async importOriginal => ({
  ...await importOriginal<typeof import('naive-ui')>(),
  useMessage: () => ({ success: vi.fn(), error: vi.fn() }),
}))

enableAutoUnmount(afterEach)
afterEach(() => vi.useRealTimers())
beforeEach(() => {
  submit.mockReset().mockResolvedValue({ data: { id: 1 } })
  history.mockReset().mockResolvedValue({ data: { rows: [{ id: 1, status: 3 }], count: 1 } })
})

async function openPage(model = 'qwen-image-2.0') {
  catalog.mockResolvedValue({ data: [{ model, displayName: model, enabled: 1, visible: 1 }] })
  const page = mount(ImageWorkspace, { global: { stubs: { SvgIcon: true, NSelect: true, NInputNumber: true } } })
  await flushPromises()
  await page.get('textarea').setValue('星际飞船')
  return page
}

it.each([
  ['dola-seedream-5-0-pro-260628', 'dola-seedream-5-0-pro-260628'],
  ['dola-seedream-5-0-flash-260915', 'dola-seedream-5-0-flash-260915'],
  ['flux', 'gpt-image-2.6-sunburst'],
])('submits the canvas image default when the catalog starts with Sunburst and includes %s', async (candidate, expected) => {
  const models = ['gpt-image-2.6-sunburst', candidate]
  if (candidate.includes('pro')) models.splice(1, 0, 'dola-seedream-5-0-flash-260915')
  catalog.mockResolvedValueOnce({ data: models.map(model => ({ model, displayName: model, enabled: 1, visible: 1 })) })
  const page = await openPage()
  await page.get('.image-action').trigger('click')
  expect(submit).toHaveBeenCalledWith(expect.objectContaining({ model: expected, catalogModel: expected }))
})

it('shows only the generation label on the image button', async () => {
  const page = await openPage()
  expect(page.get('.image-action').text()).toBe('creation.image.generate')
})

it('shows four distinct inspiration images even without personal creations', async () => {
  history.mockResolvedValueOnce({ data: { rows: [], count: 0 } })
  const page = await openPage()
  await page.findAll('[role=tab]')[1].trigger('click')
  const images = page.findAll('.image-examples img')
  expect(images).toHaveLength(4)
  expect(new Set(images.map(image => image.attributes('src')).filter(Boolean)).size).toBe(4)
  for (const image of images) expect(image.attributes('alt')).toBeTruthy()
})

it.each(['qwen-image-2.0', 'midjourney', 'niji'])('locks every %s submit button until acknowledgement', async model => {
  const page = await openPage(model)
  const buttons = page.findAll<HTMLButtonElement>('.image-action')
  expect(buttons).toHaveLength(model === 'qwen-image-2.0' ? 1 : 2)
  const task = Promise.withResolvers<unknown>()
  submit.mockReturnValueOnce(task.promise)
  buttons[0].element.click()
  buttons.at(-1)!.element.click()
  await nextTick()
  expect(submit).toHaveBeenCalledOnce()
  expect(buttons.every(button => button.element.disabled)).toBe(true)
  expect(buttons[0].text()).toContain('creation.image.submitting')
  expect(history).toHaveBeenCalledOnce()
  task.resolve({ data: { id: 2 } })
  await flushPromises()
  expect(history).toHaveBeenCalledTimes(2)
})

it('blocks a double click even if submission returns immediately, then allows the next request', async () => {
  const page = await openPage()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const button = page.get<HTMLButtonElement>('.image-action')
  await button.trigger('click')
  await flushPromises()
  // The acknowledged draft is cleared. Use a valid new prompt to exercise the cooldown.
  await page.get('textarea').setValue('下一张图片')
  button.element.click()
  expect(submit).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(1000)
  await button.trigger('click')
  expect(submit).toHaveBeenCalledTimes(2)
})

it('keeps the selected view during validation and on failure, then opens results once accepted', async () => {
  const page = await openPage()
  const [mine, examples] = page.findAll('[role=tab]')
  await examples.trigger('click')
  expect(page.find('.image-examples').exists()).toBe(true)
  expect(page.find('.result').exists()).toBe(false)
  await mine.trigger('click')
  expect(page.find('.result').exists()).toBe(true)
  await examples.trigger('click')
  const button = page.get<HTMLButtonElement>('.image-action')
  await page.get('textarea').setValue('')
  await button.trigger('click')
  await flushPromises()
  expect(submit).not.toHaveBeenCalled()
  expect(examples.attributes('aria-selected')).toBe('true')
  await page.get('textarea').setValue('星际飞船')
  submit.mockRejectedValueOnce(new Error('请求失败'))
  await button.trigger('click')
  await flushPromises()
  expect(button.element.disabled).toBe(false)
  expect(examples.attributes('aria-selected')).toBe('true')
  expect(history).toHaveBeenCalledOnce()
  await button.trigger('click')
  await flushPromises()
  expect(mine.attributes('aria-selected')).toBe('true')
  expect(history).toHaveBeenCalledTimes(2)
})
