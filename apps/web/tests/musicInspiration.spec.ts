import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import SongCreation from '@/views/music/song/index.vue'
import WishSliderGirdCardLayout from '@/components/common/WishSliderGirdCardLayout.vue'
import DrawMusic from '@/views/music/song/components/drawMusic.vue'

const api = vi.hoisted(() => ({ getMusicList: vi.fn(), sonoByCategory: vi.fn(), createMusic: vi.fn() }))
const messages = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), destroy: vi.fn() }))
vi.mock('@/api/aiMusic', () => ({ default: api }))
vi.mock('@/api', () => ({ translateChina: vi.fn() }))
vi.mock('@/store', () => ({ useAuthStore: () => ({ globalConfig: {} }) }))
vi.mock('@/utils/wishCommon', () => ({ downloadFileSimple: vi.fn() }))
vi.mock('@/composables/useModelsellSuppliers', () => ({ isModelsellSupplierSwitching: () => false }))
vi.mock('@/hooks/useBasicLayout', () => ({ useBasicLayout: () => ({ isMobile: { value: false }, isSmallLg: { value: false } }) }))
vi.mock('vue-router', () => ({ useRoute: () => ({ path: '/music' }), useRouter: () => ({}) }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
vi.mock('@/components/common/WishScrollBar.vue', () => ({ default: { name: 'WishScrollBar', template: '<div><slot /></div>' } }))
vi.mock('@/views/music/song/components/drawMusic.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/locales', () => ({ t: (key: string) => key }))
vi.mock('@/components/creation/ModelsellSupplierSelect.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/views/music/song/components/MusicDetails.vue', () => ({ default: { props: ['currentMusic'], template: '<aside>{{ currentMusic.title }}</aside>' } }))
vi.mock('@/views/music/song/components/MusicPlayer.vue', () => ({ default: { props: ['musicList'], template: '<div class="playlist">{{ musicList.map(song => song.title).join() }}</div>' } }))
vi.mock('naive-ui', async importOriginal => ({
  ...await importOriginal<typeof import('naive-ui')>(),
  useMessage: () => ({ loading: () => ({ destroy: messages.destroy }), success: messages.success, error: messages.error }),
}))

const own = { id: 1, title: '个人作品', status: 3, musicUrl: '/own.mp3' }
const track = { id: 2, title: '公开作品', status: 3, musicUrl: '/public.mp3', modelName: 'chirp-v3' }
enableAutoUnmount(afterEach)
beforeEach(() => {
  vi.clearAllMocks()
  api.getMusicList.mockReset().mockResolvedValue({ data: { rows: [own], count: 1 } })
  api.sonoByCategory.mockReset().mockResolvedValue({ data: { rows: [], count: 0 } })
})

async function openPage() {
  const page = mount(SongCreation, { global: { stubs: {
    SvgIcon: true, Tabs: true, Grid: { template: '<div><slot /></div>' }, GridItem: { template: '<div><slot /></div>' },
    Popconfirm: { template: '<div><slot name="trigger" /></div>' },
  } } })
  await flushPromises()
  const [mine, examples] = page.findAll('.creation-workspace__tabs button')
  return { page, mine, examples }
}

it('keeps Suno v6 visible but blocks generation even after filling in a song', async () => {
  api.getMusicList.mockResolvedValueOnce({ data: { rows: [track], count: 1 } })
  const { page } = await openPage()
  page.getComponent(DrawMusic).vm.$emit('parse-data', { title: '歌名', prompt: '歌词' })
  await flushPromises()
  expect(page.get('.model-section').text()).toContain('Suno v6')
  expect(page.find('.model-section .n-base-selection--disabled').exists()).toBe(true)
  expect(page.get('.music-continue-button').attributes('disabled')).toBeDefined()
  const generate = page.get('.music-generate-action')
  expect(generate.attributes('disabled')).toBeDefined()
  await generate.trigger('click')
  page.getComponent(WishSliderGirdCardLayout).vm.$emit('createTask')
  await flushPromises()
  expect(api.createMusic).not.toHaveBeenCalled()
  expect(messages.error).not.toHaveBeenCalled()
})

it('closes loading without a success toast when opening or expanding my music', async () => {
  api.getMusicList.mockResolvedValueOnce({ data: { rows: [own], count: 11 } })
  const { page } = await openPage()
  expect(page.get('.music-track-title').text()).toBe(own.title)
  expect(messages.destroy).toHaveBeenCalledOnce()
  expect(messages.success).not.toHaveBeenCalled()

  page.getComponent({ name: 'WishScrollBar' }).vm.$emit('touchEnd')
  await flushPromises()
  expect(api.getMusicList).toHaveBeenCalledTimes(2)
  expect(messages.destroy).toHaveBeenCalledTimes(2)
  expect(messages.success).not.toHaveBeenCalled()
})

it('still reports errors when loading my music fails', async () => {
  api.getMusicList.mockRejectedValueOnce(new Error('offline'))
  await openPage()
  expect(messages.error).toHaveBeenCalledOnce()
  expect(messages.destroy).toHaveBeenCalledOnce()
})

it('loads inspiration on demand and keeps late responses separate from personal songs', async () => {
  const pending = Promise.withResolvers<unknown>()
  api.sonoByCategory.mockReturnValueOnce(pending.promise)
  const { page, mine, examples } = await openPage()
  expect(api.sonoByCategory).not.toHaveBeenCalled()
  await examples.trigger('click')
  expect(examples.attributes('aria-selected')).toBe('true')
  expect(page.text()).not.toContain(own.title)
  expect(page.text()).not.toContain('暂无灵感作品')
  await mine.trigger('click')
  pending.resolve({ data: { rows: [track], count: 1 } })
  await flushPromises()
  expect(page.get('.music-track-title').text()).toBe(own.title)
  expect(page.find('.music-delete-button').exists()).toBe(true)
})

it('distinguishes a failed request from an empty gallery and allows retry', async () => {
  api.sonoByCategory.mockRejectedValueOnce(new Error('offline'))
  const { page, examples } = await openPage()
  await examples.trigger('click')
  await flushPromises()
  expect(page.text()).not.toContain('暂无灵感作品')
  await page.get('.music-empty-state button').trigger('click')
  await flushPromises()
  expect(page.text()).toContain('暂无灵感作品')
  expect(api.sonoByCategory).toHaveBeenCalledTimes(2)
})

it('plays only public tracks and hides personal actions until switching back', async () => {
  api.sonoByCategory.mockResolvedValue({ rows: [track], count: 1 })
  const { page, mine, examples } = await openPage()
  await examples.trigger('click')
  await flushPromises()
  expect(api.sonoByCategory).toHaveBeenCalledWith({ page: 1, size: 10 })
  expect(page.find('.music-delete-button, .music-continue-button').exists()).toBe(false)
  await page.get('.music-track-card').trigger('click')
  expect(page.get('.playlist').text()).toBe(track.title)
  await mine.trigger('click')
  expect(page.find('.playlist').exists()).toBe(false)
  expect(page.get('.music-track-title').text()).toBe(own.title)
})

it('loads the next gallery page only once and keeps the personal list intact', async () => {
  const pending = Promise.withResolvers<unknown>()
  const rows = Array.from({ length: 10 }, (_, i) => ({ ...track, id: i + 2 }))
  api.sonoByCategory.mockResolvedValueOnce({ data: { rows, count: 11 } }).mockReturnValueOnce(pending.promise)
  const { page, examples, mine } = await openPage()
  await examples.trigger('click')
  await flushPromises()
  const scroll = page.getComponent({ name: 'WishScrollBar' })
  scroll.vm.$emit('touchEnd')
  scroll.vm.$emit('touchEnd')
  expect(api.sonoByCategory).toHaveBeenLastCalledWith({ page: 2, size: 10 })
  pending.resolve({ data: { rows: [{ ...track, id: 12 }], count: 11 } })
  await flushPromises()
  expect(page.findAll('.music-track-card')).toHaveLength(11)
  scroll.vm.$emit('touchEnd')
  expect(api.sonoByCategory).toHaveBeenCalledTimes(2)
  await mine.trigger('click')
  expect(api.getMusicList).toHaveBeenCalledOnce()
  expect(page.get('.music-track-title').text()).toBe(own.title)
})
