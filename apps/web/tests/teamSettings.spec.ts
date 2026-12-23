import { describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { resolveOpenFlowerTopNavItems } from '@/layout/components/openFlowerTopNav'
import { router } from '@/router'
import { normalizeMenuItems } from '@/router/paths'

vi.mock('@/layout', () => ({ Layout: {} }))
vi.mock('@/router/permission', () => ({ setupPageGuard: vi.fn() }))
vi.mock('@/router/siteBranding', () => ({ setupSiteBranding: vi.fn() }))
vi.mock('@/views/liblib/CanvasHome.vue', () => ({ default: {} }))
vi.mock('@/views/team/settings.vue', () => ({ default: {} }))

describe('hidden team settings', () => {
  it('filters configured links from the header, sidebar and footer without affecting projects', () => {
    const paths = ['/team/settings', '/team/settings/?tab=members#invite', '/Team/Settings', '/projects']
    const menus = paths.map((menuPath, id) => ({
      id: id + 1, menuPlatform: 2, isShow: true, menuName: 'Custom label', menuPath,
    }))
    expect(normalizeMenuItems(menus).map(item => item.menuPath)).toEqual(['/projects'])
    expect(resolveOpenFlowerTopNavItems(menus).map(item => item.href)).toEqual(['/projects'])
  })

  it('sends old team settings links to the homepage', async () => {
    const navigation = createRouter({ history: createMemoryHistory(), routes: router.options.routes })
    await navigation.push('/team/settings?tab=members')
    expect(navigation.currentRoute.value.path).toBe('/home')
  })
})
