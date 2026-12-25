import { shallowMount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import CanvasContextMenus from '@/views/canvas/components/overlays/CanvasContextMenus.vue'
import CanvasSideToolbar from '@/views/canvas/components/toolbar/CanvasSideToolbar.vue'
import CanvasTopBar from '@/views/canvas/components/toolbar/CanvasTopBar.vue'
import CanvasTopRightBar from '@/views/canvas/components/toolbar/CanvasTopRightBar.vue'

vi.mock('@/locales', () => ({ t: (key: string) => key }))
const auth = vi.hoisted(() => ({ userInfo: { km: null as object | null } }))
vi.mock('@/store', () => ({ useAuthStore: () => auth }))
vi.mock('@/components/common', () => ({ SvgIcon: {} }))
vi.mock('@/components/lightDarkLogo.vue', () => ({ default: {} }))
vi.mock('@/layout/components/UserInfo.vue', () => ({ default: {} }))
vi.mock('@/views/canvas/components/modals/PublishModal.vue', () => ({ default: {} }))

const global = {
  stubs: {
    Tooltip: { template: '<div><slot name="trigger" /><slot /></div>' },
    Popover: { template: '<div><slot name="trigger" /></div>' },
    SvgIcon: true,
  },
}

function mountHeaders(teamBalanceInfo: { sumDrawMjCount: number } | null = null) {
  const props = {
    sumMjCount: teamBalanceInfo?.sumDrawMjCount ?? 12, powerTooltip: 'power', teamBalanceInfo,
    unresolvedCommentCount: 876, commentsVisible: false,
    isShareView: false, isOwner: true, sharePanelShow: false, teamShareActive: false,
    sharePreviewLoading: false, publishModalShow: false, previewLink: '',
    publishInitialData: { title: '', description: '', isPublic: false, coverUrl: '', workUrl: '', category: '', tags: [] },
  }
  const top = shallowMount(CanvasTopBar, { global, props: {
    ...props, title: 'Canvas', editing: false, projectId: null, projectName: '',
    currentCanvasId: 'canvas', canvasSwitcherItems: [], canvasSwitcherLoading: false,
  } })
  const right = shallowMount(CanvasTopRightBar, { global, props })
  return [top, right] as const
}

it('keeps personal power but hides sharing and unresolved comments in both headers', () => {
  for (const bar of mountHeaders()) {
    expect(bar.text()).toContain('power')
    expect(bar.text()).not.toMatch(/share|comment|876/i)
  }
})

it('hides the team balance, tooltip and share button while keeping history beside the canvas assistant', async () => {
  const [top, right] = mountHeaders({ sumDrawMjCount: 42 })
  for (const bar of [top, right])
    expect(bar.text()).not.toMatch(/team|42|power|share/i)

  const actions = top.get('.canvas-topbar-right')
  const buttons = actions.findAll('button')
  expect(buttons.map(button => button.text())).toEqual(['canvas.leftToolbar.history', '画布助手'])
  expect(actions.find('.canvas-account-control').exists()).toBe(false)
  await buttons[0].trigger('click')
  expect(top.emitted('open-history-manager')).toHaveLength(1)
  await buttons[1].trigger('click')
  expect(top.emitted('toggle-agent')).toHaveLength(1)
})

it('omits the relocated history control and hides the comment tool', () => {
  const bar = shallowMount(CanvasSideToolbar, { global, props: { isPanMode: false, spacePressed: false } })
  expect(bar.text()).not.toContain('canvas.leftToolbar.history')
  expect(bar.text()).not.toContain('canvas.leftToolbar.comments')
})

it('keeps notes but omits add-comment in the canvas context menu', () => {
  const menu = shallowMount(CanvasContextMenus, { global, props: {
    menuVisible: true, menuPos: { x: 10, y: 10 }, nodeMenuVisible: false, nodeMenuPos: null,
    connectMenuVisible: false, connectMenuPos: null, connectMenuOptions: [],
    connectExistingTargets: [], connectingFrom: null, connectFromSnapshot: null,
  } })
  expect(menu.text()).toContain('canvas.leftToolbar.newNote')
  expect(menu.text()).not.toContain('canvas.leftToolbar.addComment')
})

it('omits local credits for KM in both canvas headers', () => {
  auth.userInfo.km = { corpId: 'km' }
  try {
    for (const bar of mountHeaders()) {
      expect(bar.text()).not.toContain('power')
      bar.unmount()
    }
  } finally { auth.userInfo.km = null }
})
