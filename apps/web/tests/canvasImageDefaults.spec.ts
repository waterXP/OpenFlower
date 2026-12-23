import { flushPromises, shallowMount } from '@vue/test-utils'
import { effectScope, nextTick, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ImagePanel from '@/views/canvas/components/panels/ImagePanel.vue'
import { useCanvasImageRefs } from '@/views/canvas/composables/useCanvasImageRefs'

const catalog = vi.hoisted(() => vi.fn())
vi.mock('@/api/modelDisplayConfig', () => ({ fetchModelDisplayConfig: catalog }))
vi.mock('@/api/focusSegment', () => ({ apiFocusSegment: vi.fn() }))
vi.mock('@/store', () => ({ useAuthStore: () => ({ globalConfig: {}, userInfo: { km: {} } }) }))
vi.mock('@/locales', () => ({ t: (key: string) => key }))
vi.mock('@/components/creation/ModelsellSupplierSelect.vue', () => ({ default: {} }))
vi.mock('@/components/prompt/PromptPresetSelect.vue', () => ({ default: {} }))
vi.mock('@/views/canvas/components/prompt/FocusPromptInput.vue', () => ({ default: {} }))

const pro = 'dola-seedream-5-0-pro-260628'
const flash = 'dola-seedream-5-0-flash-260915'
const storageKey = 'canvas:lastImageDefaults'

function panel(mode: string, models: string[], readonly = false) {
  catalog.mockResolvedValue({ data: models.map(model => ({ model, displayName: model })) })
  return shallowMount(ImagePanel, {
    props: { activeId: 'first', pos: null, embedded: true, prompt: '', mode, scale: '1:1', size: '2K', refImages: [], isLoading: false, readonly },
    global: { stubs: { SvgIcon: true } },
  })
}

afterEach(() => {
  localStorage.removeItem(storageKey)
  catalog.mockReset()
})

describe('canvas image node defaults', () => {
  it.each(['', 'flux', 'gpt-image-2'])('starts with Seedream Pro even with a previous %s selection', async mode => {
    if (mode) localStorage.setItem(storageKey, JSON.stringify({ mode, scale: '1:1', size: '1024x1024' }))
    const scope = effectScope()
    const controls = scope.run(() => useCanvasImageRefs({
      imgActiveNodeId: ref(null), findNode: vi.fn(), updateNodeData: vi.fn(), safeSendCanvasCollabEvent: vi.fn(),
    }))!
    try {
      expect(controls.imgMode.value).toBe(pro)
      expect(controls.lastImageDefaults.value).toEqual({ mode: pro, scale: '1:1', size: '2K' })
      controls.imgMode.value = 'gpt-image-2'
      await nextTick()
      expect(controls.imgMode.value).toBe('gpt-image-2')
      expect(controls.lastImageDefaults.value.mode).toBe(pro)
    } finally {
      scope.stop()
    }
  })

  it('repairs an unavailable Flux default when the KM catalog arrives and when switching nodes', async () => {
    const view = panel('flux', ['gpt-image-2', flash, pro])
    expect(view.emitted('update:mode')).toBeUndefined()
    await flushPromises()
    expect(view.emitted('update:mode')).toEqual([[pro]])
    expect(view.emitted('update:size')).toEqual([['2K']])
    await view.setProps({ activeId: 'second', mode: 'gpt-image-2' })
    expect(view.emitted('update:mode')).toHaveLength(1)
    await view.setProps({ activeId: 'third', mode: 'flux' })
    expect(view.emitted('update:mode')).toEqual([[pro], [pro]])
    view.unmount()
  })

  it.each([
    { models: ['gpt-image-2', flash], expected: flash },
    { models: ['gpt-image-2'], expected: 'gpt-image-2' },
  ])('selects an authorized alternative when Pro is missing from $models', async ({ models, expected }) => {
    const view = panel(pro, models)
    await flushPromises()
    expect(view.emitted('update:mode')).toEqual([[expected]])
    view.unmount()
  })

  it.each([
    { mode: 'gpt-image-2', models: [pro, 'gpt-image-2'], readonly: false },
    { mode: 'flux', models: ['flux', pro], readonly: false },
    { mode: pro, models: ['gpt-image-2', pro], readonly: false },
    { mode: 'flux', models: [pro], readonly: true },
    { mode: pro, models: [], readonly: false },
  ])('keeps an explicit selection, a read-only node or an empty catalog unchanged ($mode)', async ({ mode, models, readonly }) => {
    const view = panel(mode, models, readonly)
    await flushPromises()
    expect(view.emitted('update:mode')).toBeUndefined()
    view.unmount()
  })
})
