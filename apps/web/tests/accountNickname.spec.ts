import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import AccountSettings from '@/views/userCenter/components/user.vue'
import { fetchUpdateInfoAPI } from '@/api'

const auth = reactive({
  token: 'session',
  userInfo: { username: '原昵称' },
})
const message = { success: vi.fn(), error: vi.fn() }
vi.mock('@/store', () => ({ useAuthStore: () => auth }))
vi.mock('@/api', () => ({ fetchUpdateInfoAPI: vi.fn() }))
vi.mock('@/utils/request', () => ({ post: vi.fn() }))
vi.mock('@/locales', () => ({ t: (key: string) => key }))
vi.mock('naive-ui', async importOriginal => ({
  ...await importOriginal<typeof import('naive-ui')>(), useMessage: () => message,
}))
vi.mock('@/layout/components/Login/PhoneVerify.vue', () => ({ default: {} }))
vi.mock('@/components/common/WishUpload.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/layout/components/WishAvatar.vue', () => ({ default: {} }))

function render() {
  return mount(AccountSettings, {
    global: { stubs: { NTabs: { template: '<div><slot /></div>' }, NTabPane: { template: '<div><slot /></div>' } } },
  })
}

enableAutoUnmount(afterEach)
beforeEach(() => {
  vi.resetAllMocks()
  auth.token = 'session'
  auth.userInfo = { username: '原昵称' }
})

it('shows the saved nickname on the welcome card and when reopening account settings', async () => {
  vi.mocked(fetchUpdateInfoAPI).mockResolvedValue({ success: true })
  const page = render()
  expect(page.get('button').element.disabled).toBe(true)
  await page.get('input').setValue(' 新昵称 ')
  expect(page.get('h2').text()).toBe('原昵称')
  await page.get('button').trigger('click')
  await flushPromises()
  expect(fetchUpdateInfoAPI).toHaveBeenCalledWith({ username: '新昵称' })
  expect(page.get('h2').text()).toBe('新昵称')
  expect(page.get('input').element.value).toBe('新昵称')
  expect(page.get('button').element.disabled).toBe(true)
  page.unmount()

  const reopened = render()
  expect(reopened.get('input').element.value).toBe('新昵称')
  expect(reopened.get('h2').text()).toBe('新昵称')
})

it('does not apply a completed save to another account', async () => {
  vi.mocked(fetchUpdateInfoAPI).mockImplementationOnce(async () => {
    auth.token = 'another-session'
    auth.userInfo = { username: '其他账号' }
    return { success: true }
  })
  const page = render()
  await page.get('input').setValue('新昵称')
  await page.get('button').trigger('click')
  await flushPromises()
  expect(page.get('h2').text()).toBe('其他账号')
  expect(page.get('input').element.value).toBe('其他账号')
  expect(message.success).not.toHaveBeenCalled()
})

it('syncs a refreshed profile without replacing a draft on unrelated refreshes', async () => {
  const page = render()
  auth.userInfo = { username: '已保存' }
  await nextTick()
  expect(page.get('input').element.value).toBe('已保存')
  await page.get('input').setValue('草稿')
  auth.userInfo = { username: '已保存' }
  await nextTick()
  expect(page.get('input').element.value).toBe('草稿')
  expect(page.get('h2').text()).toBe('已保存')
})

it('keeps a rejected edit out of the saved profile and allows retrying', async () => {
  vi.mocked(fetchUpdateInfoAPI).mockResolvedValue({ success: false, message: '用户名已存在！' })
  const page = render()
  await page.get('input').setValue('重复昵称')
  await page.get('button').trigger('click')
  await flushPromises()
  expect(message.error).toHaveBeenCalledWith('用户名已存在！')
  expect(page.get('h2').text()).toBe('原昵称')
  expect(page.get('button').element.disabled).toBe(false)
})
