import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import ModelingWorkspace from '@/views/aiModeling/index.vue'

const { api, messages, config } = vi.hoisted(() => ({
  api: { list: vi.fn(), addModelingTask: vi.fn(), delete: vi.fn() },
  messages: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
  config: { tripo3dStatus: '1' as string | undefined },
}))
vi.mock('@/api/modeling', () => ({ ModelingApi: api }))
vi.mock('@/store', () => ({ useAuthStore: () => ({ globalConfig: config }) }))
vi.mock('@/components/common/WishUpload.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/creation/CreationModelSelect.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/locales', () => ({ t: (key: string) => key }))
vi.mock('@/store/modules/auth', () => ({ useAuthStoreWithout: () => ({ globalConfig: config }) }))
vi.mock('@/hooks/useIsDark', () => ({ useIsDark: () => true }))
vi.mock('@/hooks/useBasicLayout', () => ({ useBasicLayout: () => ({ isMobile: { value: false }, isSmallLg: { value: false } }) }))
vi.mock('@/composables/useModelsellSuppliers', () => ({ isModelsellSupplierSwitching: () => false }))
vi.mock('@/utils/wishCommon', () => ({ downloadFileSimple: vi.fn() }))
vi.mock('vue-router', () => ({ useRoute: () => ({ path: '/modeling' }), useRouter: () => ({}) }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
vi.mock('vue-3d-loader', () => ({ vue3dLoader: { props: ['filePath'], template: '<div class="viewer">{{ filePath }}</div>' } }))
vi.mock('naive-ui', async importOriginal => ({
  ...await importOriginal<typeof import('naive-ui')>(), useMessage: () => messages,
}))

const previous = { id: 1, prompt: '茶杯', status: 'success', filePath: '/cup.glb' }
const created = { id: 2, prompt: '茶壶', status: 'queued' }
enableAutoUnmount(afterEach)
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
beforeEach(() => {
  vi.clearAllMocks()
  config.tripo3dStatus = '1'
  api.list.mockResolvedValue({ rows: [previous], count: 1 })
  api.addModelingTask.mockResolvedValue(created)
  vi.stubGlobal('ResizeObserver', class {
    constructor(private callback: Function) {}
    observe() { this.callback([{ contentRect: { width: 600, height: 450 } }]) }
    disconnect() {}
    unobserve() {}
  })
})

async function openPage() {
  const page = mount(ModelingWorkspace, { global: { stubs: {
    SvgIcon: true, WishDrivider: true, WishUpload: true, CreationModelSelect: true, CreationFieldSelect: true,
    NInputNumber: true, NTabs: true, NPopover: true, NPopconfirm: true,
  } } })
  await flushPromises()
  const [mine, preview] = page.findAll('.creation-workspace__tabs button')
  const submit = page.get<HTMLButtonElement>('.creation-panel__action button')
  await page.get('textarea').setValue('茶壶')
  return { page, mine, preview, submit }
}

it('switches between model history and the selected interactive preview even when generation is disabled', async () => {
  config.tripo3dStatus = undefined
  const { page, mine, preview, submit } = await openPage()
  expect(page.text()).toContain('尚未开启')
  expect(submit.element.disabled).toBe(true)
  await preview.trigger('click')
  expect(preview.attributes('aria-selected')).toBe('true')
  expect(page.get('.viewer').text()).toBe('/cup.glb')
  await mine.trigger('click')
  expect(page.find('.viewer').exists()).toBe(false)
  await page.get('.model-card').trigger('click')
  expect(page.get('.viewer').text()).toBe('/cup.glb')
})

it('shows a separate preview empty state with no phantom model actions', async () => {
  api.list.mockResolvedValue({ rows: [], count: 0 })
  const { page, preview } = await openPage()
  await preview.trigger('click')
  expect(preview.attributes('aria-selected')).toBe('true')
  expect(page.text()).toContain('暂无可预览的模型')
  expect(page.text()).not.toContain('删除')
})

it('keeps the input and avoids a success toast when no task was created', async () => {
  api.addModelingTask.mockResolvedValueOnce(undefined)
  const { page, submit } = await openPage()
  await submit.trigger('click')
  await flushPromises()
  expect(messages.success).not.toHaveBeenCalled()
  expect(page.text()).toContain('未返回任务编号')
  expect(page.get('textarea').element.value).toBe('茶壶')
  expect(submit.element.disabled).toBe(false)
})

it('opens the new task immediately, refreshes its progress, then stops polling on completion', async () => {
  const { page, preview, submit } = await openPage()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const refresh = Promise.withResolvers<unknown>()
  api.list.mockReturnValueOnce(refresh.promise)
  await submit.trigger('click')
  await flushPromises()
  expect(preview.attributes('aria-selected')).toBe('true')
  expect(page.text()).toContain('排队中')
  refresh.resolve({ rows: [{ ...created, status: 'running', progress: 36 }, previous], count: 2 })
  await flushPromises()
  expect(page.text()).toContain('36%')
  api.list.mockResolvedValue({ rows: [{ ...created, status: 'success', filePath: '/pot.glb' }, previous], count: 2 })
  await vi.advanceTimersByTimeAsync(10000)
  expect(page.get('.viewer').text()).toBe('/pot.glb')
  expect(api.list).toHaveBeenCalledTimes(3)
})

it('shows submission and generation failures without losing the current selection', async () => {
  api.list.mockResolvedValue({ rows: [{ ...previous, status: 'failed', filePath: null, failed_reason: '上游任务超时' }], count: 1 })
  const { page, preview, submit } = await openPage()
  await preview.trigger('click')
  expect(page.text()).toContain('上游任务超时')
  api.addModelingTask.mockRejectedValueOnce(new Error('供应商配置不完整'))
  await submit.trigger('click')
  await flushPromises()
  expect(page.text()).toContain('供应商配置不完整')
  expect(preview.attributes('aria-selected')).toBe('true')
  expect(submit.element.disabled).toBe(false)
})

it('keeps a newly accepted task visible while the first list refresh is stale', async () => {
  const { page, submit } = await openPage()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  await submit.trigger('click')
  await flushPromises()
  expect(page.text()).toContain('排队中')
  api.list.mockResolvedValue({ rows: [{ ...created, status: 'running', progress: 58 }, previous], count: 2 })
  await vi.advanceTimersByTimeAsync(3000)
  expect(page.text()).toContain('58%')
})

it('keeps manual selection across polls and stops refreshing on unmount', async () => {
  api.list.mockResolvedValue({ rows: [created, previous], count: 2 })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const { page } = await openPage()
  await page.findAll('.model-card')[1].trigger('click')
  await vi.advanceTimersByTimeAsync(3000)
  expect(page.get('.viewer').text()).toBe('/cup.glb')
  page.unmount()
  await vi.advanceTimersByTimeAsync(9000)
  expect(api.list).toHaveBeenCalledTimes(2)
})

it('lets the user retry a failed preview without submitting a new task', async () => {
  const { page, preview } = await openPage()
  await preview.trigger('click')
  await page.get('.viewer').trigger('error')
  expect(page.text()).toContain('模型预览加载失败')
  await page.get('.model-status button').trigger('click')
  expect(page.get('.viewer').text()).toBe('/cup.glb')
  expect(api.addModelingTask).not.toHaveBeenCalled()
})
