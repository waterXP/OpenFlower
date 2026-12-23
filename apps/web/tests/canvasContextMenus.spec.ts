import { shallowMount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CanvasContextMenus from '@/views/canvas/components/overlays/CanvasContextMenus.vue'

vi.mock('@/locales', () => ({ t: (key: string) => key.split('.').pop() }))

function mountMenu(x = 100) {
  return shallowMount(CanvasContextMenus, {
    props: {
      menuVisible: true, menuPos: { x, y: 100 },
      nodeMenuVisible: false, nodeMenuPos: null,
      connectMenuVisible: false, connectMenuPos: null, connectMenuOptions: [],
      connectExistingTargets: [], connectingFrom: null, connectFromSnapshot: null,
    },
    global: { stubs: { SvgIcon: true } },
  })
}

describe('canvas Add node submenu', () => {
  afterEach(() => vi.useRealTimers())

  it('opens beside the main menu on hover and stays open while crossing the gap', async () => {
    vi.useFakeTimers()
    const view = mountMenu()
    const trigger = view.get('button')
    expect(view.text()).not.toContain('imageNode')
    await trigger.trigger('mouseenter')
    expect(view.text()).toContain('upload')
    const submenu = view.get('.canvas-menu-flyout')
    expect(submenu.classes()).not.toContain('opens-left')
    expect(submenu.findAll('button').map(button => button.text())).toEqual(['textNode', 'imageNode', 'videoNode', 'audioNode'])
    await trigger.trigger('mouseleave')
    await vi.advanceTimersByTimeAsync(80)
    await submenu.trigger('mouseenter')
    await vi.advanceTimersByTimeAsync(500)
    await view.get('.canvas-menu-flyout button:nth-child(2)').trigger('click')
    expect(view.emitted('add-image')).toHaveLength(1)
    expect(view.emitted('close-menu')).toHaveLength(1)
    view.unmount()
  })

  it('opens inward at the right edge, closes on leave and resets on reopening', async () => {
    vi.useFakeTimers()
    const view = mountMenu(window.innerWidth - 10)
    const trigger = view.get('button')
    await trigger.trigger('mouseenter')
    expect(view.get('.canvas-menu-flyout').classes()).toContain('opens-left')
    await trigger.trigger('mouseleave')
    await vi.advanceTimersByTimeAsync(500)
    expect(view.text()).not.toContain('imageNode')
    expect(view.emitted('close-menu')).toBeUndefined()
    await trigger.trigger('mouseenter')
    await view.setProps({ menuVisible: false })
    await view.setProps({ menuVisible: true })
    expect(view.text()).not.toContain('imageNode')
    view.unmount()
  })
})
