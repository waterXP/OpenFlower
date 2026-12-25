import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, shallowMount } from '@vue/test-utils'
import { reactive, ref } from 'vue'
import VideoPage from '../src/views/video/index.vue'
import VideoCard from '../src/views/video/components/videoCard.vue'
import GenericVideoPanel from '../src/views/video/components/GenericVideoPanel.vue'
import AiLumaVideoApi from '../src/api/aiVideo'
import { buildGenericVideoPayload, createGenericVideoForm, normalizeGenericVideoCapabilities, seedance25VideoCapabilities } from '../src/views/video/genericVideoPanel'
import { buildSeedanceDraftFinalPayload, getSeedanceDraftEligibility, isSeedance25Model, readSeedanceDraftTask, SEEDANCE_DRAFT_LIFETIME_MS } from '../src/views/video/seedanceDraft'

vi.mock('@/api/aiVideo', () => ({ default: { list: vi.fn(), add: vi.fn(), del: vi.fn() } }))
vi.mock('@/api/modelDisplayConfig', () => ({ fetchModelDisplayConfig: () => Promise.resolve([{ model: 'seedance-2.5', displayName: 'Seedance 2.5', capabilities: seedance25VideoCapabilities }]) }))
vi.mock('@/composables/useModelsellSuppliers', () => ({ isModelsellSupplierSwitching: () => false }))
vi.mock('@/hooks/useBasicLayout', () => ({ useBasicLayout: () => ({ isMobile: ref(false) }) }))
vi.mock('@/hooks/useIsDark', () => ({ useIsDark: () => ref(true) }))
vi.mock('@/utils/wishCommon', () => ({ sleep: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/components/creation/CreationStudioShell.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/creation/CreationFieldSelect.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/creation/CreationModelSelect.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/common/WishUpload.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/common/WishGridLayout.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/common/WishVideo.vue', () => ({ default: { template: '<div />' } }))

const now = Date.parse('2026-10-12T04:00:00Z')
const sourceDraft = () => ({
  id: 21, status: 'completed', mode: 'seedanceModel', model: 'seedance-2.5', catalogModel: 'seedance-2.5',
  luma_video_id: 'task_draft_21', createdAt: '2026-10-11T04:00:00Z', video_url: 'https://example.com/draft.mp4',
  user_prompt: 'A bird flies', aspect_ratio: '16:9',
  video_info: { draft: true, created_at: 1791691200, output_format: 'mov', return_last_frame: true, watermark: false },
})
const wrappers: ReturnType<typeof shallowMount>[] = []

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(now)
  vi.mocked(AiLumaVideoApi.list).mockResolvedValue({ rows: [sourceDraft()], count: 1 } as any)
  vi.mocked(AiLumaVideoApi.add).mockResolvedValue({ id: 22 } as any)
  window.$message = { error: vi.fn(), success: vi.fn() } as any
})
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('video generator submission', () => {
  async function openGenerator() {
    const wrapper = shallowMount(VideoPage, { global: { stubs: {
      CreationStudioShell: { template: '<div><slot name="action" /></div>' },
      SvgIcon: true,
    } } })
    wrappers.push(wrapper)
    await flushPromises()
    const vm = wrapper.vm as any
    vm.formState.user_prompt = 'A bird flies'
    return { vm, button: wrapper.get<HTMLButtonElement>('.video-action'), wrapper }
  }

  it.each([false, true])('locks immediately through queue acknowledgement and keeps the next edit (draft %s)', async draft => {
    const { vm, button } = await openGenerator()
    vm.genericVideoForm.draft = draft
    const pending = Promise.withResolvers<any>()
    vi.mocked(AiLumaVideoApi.add).mockReturnValue(pending.promise)
    button.element.click()
    button.element.click()
    await vi.advanceTimersByTimeAsync(1500)
    expect(button.element.disabled).toBe(true)
    expect(button.attributes('aria-busy')).toBe('true')
    expect(button.text()).toContain('提交中')
    button.element.click()
    expect(AiLumaVideoApi.add).toHaveBeenCalledTimes(1)
    vm.formState.user_prompt = 'Next shot'
    pending.resolve({ id: 22 })
    await flushPromises()
    expect(vm.formState.user_prompt).toBe('Next shot')
    expect(AiLumaVideoApi.list).toHaveBeenCalledTimes(2)
    expect(button.attributes('aria-busy')).toBe('false')
    expect(button.element.disabled).toBe(true)
    await vi.advanceTimersByTimeAsync(600)
    expect(button.element.disabled).toBe(false)
    await button.trigger('click')
    expect(AiLumaVideoApi.add).toHaveBeenCalledTimes(2)
  })

  it('blocks a fast double click after acknowledgement and allows the next submission', async () => {
    const { vm, button } = await openGenerator()
    await button.trigger('click')
    await flushPromises()
    expect(vm.formState.user_prompt).toBe('')
    vm.formState.user_prompt = 'Second shot'
    button.element.click()
    expect(AiLumaVideoApi.add).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(600)
    await button.trigger('click')
    expect(AiLumaVideoApi.add).toHaveBeenCalledTimes(2)
  })

  it('allows immediate correction and retry after validation or a failed request', async () => {
    const { vm, button, wrapper } = await openGenerator()
    vm.formState.user_prompt = ''
    await button.trigger('click')
    expect(AiLumaVideoApi.add).not.toHaveBeenCalled()
    vm.formState.user_prompt = 'Retry me'
    vi.mocked(AiLumaVideoApi.add).mockRejectedValueOnce(new Error('提交失败'))
    await button.trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain('提交失败')
    expect(vm.formState.user_prompt).toBe('Retry me')
    expect(button.element.disabled).toBe(false)
    await button.trigger('click')
    expect(AiLumaVideoApi.add).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })
})

describe('Seedance draft request and task contract', () => {
  it('limits draft controls to 2.5 models and fixes preview resolution at 480p', () => {
    expect(isSeedance25Model('doubao-seedance-2.5-pro')).toBe(true)
    expect(isSeedance25Model('doubao-seedance-2-5-260628')).toBe(true)
    expect(isSeedance25Model('seedance-2.0-fast')).toBe(false)
    const capabilities = normalizeGenericVideoCapabilities(seedance25VideoCapabilities)
    const form = createGenericVideoForm(capabilities)
    Object.assign(form, { draft: true, resolution: '1080p' })
    expect(buildGenericVideoPayload(capabilities, form)).toMatchObject({ draft: true, resolution: '480p' })
    const otherModel = normalizeGenericVideoCapabilities({ resolutions: ['1080p'] })
    expect(buildGenericVideoPayload(otherModel, form)).toMatchObject({ resolution: '1080p' })
    expect(buildGenericVideoPayload(otherModel, form)).not.toHaveProperty('draft')
  })

  it('uses original gateway creation time for the seven-day expiry and rejects incomplete tasks', () => {
    const task = readSeedanceDraftTask(sourceDraft())
    expect(getSeedanceDraftEligibility(task, now).allowed).toBe(true)
    const created = Number(sourceDraft().video_info.created_at) * 1000
    expect(getSeedanceDraftEligibility(task, created + SEEDANCE_DRAFT_LIFETIME_MS - 1).allowed).toBe(true)
    expect(getSeedanceDraftEligibility(task, created + SEEDANCE_DRAFT_LIFETIME_MS).reason).toContain('7 天')
    for (const status of ['pending', 'processing', 'failed']) expect(getSeedanceDraftEligibility({ ...task, status }, now).allowed).toBe(false)
    for (const patch of [{ draft: false }, { model: 'seedance-2.0' }, { taskId: 'upstream-private-id' }, { createdAt: '' }])
      expect(getSeedanceDraftEligibility({ ...task, ...patch }, now).allowed).toBe(false)
  })

  it('builds a separate final request containing only the draft pointer and independent output controls', () => {
    const body = buildSeedanceDraftFinalPayload({
      model: 'seedance-2.5-pro', catalogModel: 'studio-alias', draftTaskId: 'task_draft_21',
      outputFormat: 'mov', returnLastFrame: false, watermark: false,
      prompt: 'stale', images: ['stale.png'], seconds: 10, generate_audio: true,
    } as any)
    expect(body).toEqual({ mode: 'seedanceModel', model: 'seedance-2.5-pro', catalogModel: 'studio-alias', draft: false, draft_task_id: 'task_draft_21', resolution: '1080p', output_format: 'mov', return_last_frame: false, watermark: false })
  })

  it('accepts the lightweight completion metadata used by canvas restoration', () => {
    const task = readSeedanceDraftTask({ taskId: 'task_draft_21', state: 'completed', model: 'seedance-2.5', draft: true, draftCreatedAt: '2026-10-11T04:00:00Z' })
    expect(getSeedanceDraftEligibility(task, now).allowed).toBe(true)
  })

  it('restores the catalog alias snapshot separately from the runtime model', () => {
    const task = readSeedanceDraftTask({ ...sourceDraft(), catalogModel: undefined, model: 'doubao-seedance-2-5-260628', video_info: { ...sourceDraft().video_info, catalogModel: 'seedance-2.5' } })
    expect(task).toMatchObject({ model: 'doubao-seedance-2-5-260628', catalogModel: 'seedance-2.5' })
    expect(getSeedanceDraftEligibility(task, now).allowed).toBe(true)
  })
})

describe('Seedance draft controls and creation cards', () => {
  it('locks the resolution selector when draft preview is selected', async () => {
    const capabilities = normalizeGenericVideoCapabilities(seedance25VideoCapabilities)
    const form = reactive(createGenericVideoForm(capabilities))
    form.resolution = '1080p'
    const wrapper = shallowMount(GenericVideoPanel, {
      props: { capabilities, modelValue: form },
    })
    wrappers.push(wrapper)
    const draftSwitch = wrapper.findAllComponents({ name: 'Switch' })[0]
    draftSwitch.vm.$emit('update:value', true)
    await flushPromises()
    expect(form.resolution).toBe('480p')
    const resolution = wrapper.findAllComponents({ name: 'Select' }).find(select => select.props('value') === '480p')!
    expect(resolution.props('disabled')).toBe(true)
    expect(wrapper.text()).toContain('创建后的 7 天内')
  })

  it('shows the draft preview and creates a final task only when the draft is usable', async () => {
    const wrapper = shallowMount(VideoCard, { props: { item: sourceDraft() as any }, global: { stubs: { SvgIcon: true } } })
    wrappers.push(wrapper)
    expect(wrapper.get('video').attributes('src')).toBe(sourceDraft().video_url)
    expect(wrapper.text()).toContain('480p 草稿')
    await wrapper.get('.creation-video-card__finalize').trigger('click')
    expect(wrapper.emitted('finalize-draft')).toHaveLength(1)
    await wrapper.setProps({ finalizingDraft: true })
    expect(wrapper.get('.creation-video-card__finalize').attributes('disabled')).toBeDefined()
    await wrapper.setProps({ finalizingDraft: false, item: { ...sourceDraft(), video_info: { ...sourceDraft().video_info, created_at: (now - SEEDANCE_DRAFT_LIFETIME_MS) / 1000 } } as any })
    expect(wrapper.get('.creation-video-card__finalize').attributes('disabled')).toBeDefined()
    expect(wrapper.get('.creation-video-card__finalize').attributes('title')).toContain('7 天')
    for (const status of ['pending', 'processing', 'failed']) {
      await wrapper.setProps({ item: { ...sourceDraft(), status } as any })
      expect(wrapper.find('.creation-video-card__finalize').exists()).toBe(false)
    }
  })

  it('submits from the selected source task, keeps the draft, and ignores unrelated form input', async () => {
    const wrapper = shallowMount(VideoPage)
    wrappers.push(wrapper)
    await flushPromises()
    const vm = wrapper.vm as any
    vm.formState.user_prompt = 'Unrelated prompt'
    vm.genericVideoForm.referenceImages = ['https://example.com/unrelated.png']
    vm.selectedVideoModelId = 'different-model'
    await vm.finalizeDraft(sourceDraft())
    await flushPromises()
    expect(AiLumaVideoApi.add).toHaveBeenCalledWith({ mode: 'seedanceModel', model: 'seedance-2.5', catalogModel: 'seedance-2.5', draft: false, draft_task_id: 'task_draft_21', resolution: '1080p', output_format: 'mov', return_last_frame: true, watermark: false })
    expect(vm.pageState.videos[0].video_url).toBe(sourceDraft().video_url)
    expect(vm.formState.user_prompt).toBe('Unrelated prompt')
    await vm.finalizeDraft({ ...sourceDraft(), status: 'failed' })
    expect(AiLumaVideoApi.add).toHaveBeenCalledTimes(1)
  })
})
