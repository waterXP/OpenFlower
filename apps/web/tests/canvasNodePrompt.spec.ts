import { shallowMount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import ImagePanel from '@/views/canvas/components/panels/ImagePanel.vue'
import VideoPanel from '@/views/canvas/components/panels/VideoPanel.vue'
import { buildImageMentionOptions } from '@/views/canvas/composables/useReferenceMentions'
import { useCanvasConnectMenu, type CanvasConnectNodeType } from '@/views/canvas/composables/useCanvasConnectMenu'

vi.mock('@/api/modelDisplayConfig', () => ({ fetchModelDisplayConfig: async () => ({ data: [] }) }))
vi.mock('@/api/focusSegment', () => ({ apiFocusSegment: vi.fn() }))
vi.mock('@/store', () => ({ useAuthStore: () => ({ globalConfig: {}, userInfo: {} }) }))
vi.mock('@/locales', () => ({ t: (key: string) => key }))
vi.mock('@/components/creation/ModelsellSupplierSelect.vue', () => ({ default: {} }))
vi.mock('@/store/modules/assets/index', () => ({ useAssetStoreWithOut: () => ({ myAssets: [] }) }))
vi.mock('@/api/assets', () => ({ listTeamAssets: vi.fn() }))
vi.mock('@/api/team', () => ({ getMyJoinedTeamsAPI: vi.fn() }))
vi.mock('@/api', () => ({ fetchPromptOptimizeAPI: vi.fn() }))
vi.mock('@/views/video/components/GenericVideoPanel.vue', () => ({ default: {} }))

function connectNewNode(source: CanvasConnectNodeType, target: CanvasConnectNodeType) {
  const sourceNode = {
    id: 'source', type: source,
    data: {
      content: source === 'text' ? '文本正文' : 'https://example.com/media',
      imgGenInfo: { prompt: '画面提示词' }, videoGenInfo: { prompt: '视频提示词' },
      musicGenInfo: { prompt: '音乐提示词' }, llmInfo: { prompt: '文本提示词' },
    },
  }
  const createNodeAt = vi.fn((_type: string, _payload: { prompt?: string }) => 'new')
  const connect = vi.fn()
  const menu = useCanvasConnectMenu({
    nodes: ref([sourceNode]), edges: ref([]), edgesByTarget: ref({}), findNode: () => sourceNode,
    isLockedByOther: () => false, t: key => key, onConnectRef: ref(connect), createNodeAt, lastPoint: ref(null),
  })
  menu.onConnectStart(sourceNode.id, source)
  menu.createNodeFromConnectMenu(target)
  expect(connect).toHaveBeenCalledWith({ source: 'source', target: 'new' })
  return createNodeAt.mock.calls[0][1].prompt || ''
}

describe('new canvas node prompts', () => {
  it.each([
    ['image', 'image'], ['image', 'video'], ['image', 'text'], ['video', 'video'], ['music', 'video'],
  ] as const)('links %s to a new %s without copying the source prompt', (source, target) => {
    expect(connectNewNode(source, target)).toBe('')
  })

  it('uses the output of a connected text node, not its input', () => {
    expect(connectNewNode('text', 'image')).toBe('文本正文')
  })

  function mountPanel(type: 'image' | 'video') {
    const common = { activeId: 'first', pos: null, embedded: true, prompt: '原节点内容', refImages: [], isLoading: false }
    const global = { stubs: { SvgIcon: true, FocusPromptInput: false, PromptPresetSelect: false, teleport: false } }
    return type === 'image'
      ? shallowMount(ImagePanel, { props: { ...common, mode: 'dola-seedream-5-0-pro-260628', size: '2K', scale: '1:1' }, global })
      : shallowMount(VideoPanel, { props: { ...common, mode: 'seedance-2.5', headImage: null, tailImage: null, aspect: '16:9', seconds: 5 }, global })
  }

  it.each(['image', 'video'] as const)('places the %s mention button immediately before prompt optimization', async type => {
    const panel = mountPanel(type)
    const button = 'button[aria-label="引用素材"]'
    try {
      await nextTick()
      const optimize = panel.get('button[aria-label^="优化当前"]')
      expect(panel.get('.focus-prompt-wrapper').find(button).exists()).toBe(false)
      expect(optimize.element.parentElement?.previousElementSibling?.querySelector(button)).toBe(panel.get(button).element)
      expect(panel.get(button).attributes('disabled')).toBeDefined()
      await panel.setProps({ mediaMentionOptions: buildImageMentionOptions(['cat.png']) })
      expect(panel.get(button).attributes('disabled')).toBeUndefined()
      await panel.get(button).trigger('click')
      expect(panel.text()).toContain('@图1')
      await panel.setProps({ readonly: true })
      expect(panel.find(button).exists()).toBe(false)
      expect(panel.text()).not.toContain('@图1')
    } finally {
      panel.unmount()
    }
  })

  it.each(['image', 'video'] as const)('resets the %s editor on a rapid node switch and restores each node’s own prompt', async type => {
    const panel = mountPanel(type)
    try {
      const text = () => panel.get('.focus-prompt-editor').text()
      expect(text()).toBe('原节点内容')
      await panel.setProps({ activeId: 'new', prompt: '' })
      expect(text()).toBe('')
      await panel.setProps({ activeId: 'first', prompt: '原节点内容' })
      expect(text()).toBe('原节点内容')
      expect(panel.emitted('update:prompt')).toBeUndefined()
    } finally {
      panel.unmount()
    }
  })
})
