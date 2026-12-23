import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount } from '@vue/test-utils'
import { nextTick, reactive, ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import Nav from '@/layout/components/Nav.vue'

import {
  resolveOpenFlowerTopNavItems,
  isOpenFlowerTopNavActive,
} from '../src/layout/components/openFlowerTopNav'
import { CREATION_STUDIO_ROUTES } from '../src/components/creation/creationStudio'
import { getLocalSetting } from '../src/store/modules/app/helper'
import { resolveLayoutHeaderMode } from '../src/layout/headerVisibility'

const source = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')

const auth = reactive({ isLogin: false, siteName: '测试工作室' })
vi.mock('@/store', () => ({
  useAuthStore: () => auth,
  useAppStore: () => ({ language: 'zh-CN' }),
}))
vi.mock('vue-router', () => ({ useRoute: () => ({ fullPath: '/home' }), useRouter: () => ({}) }))
vi.mock('@/hooks/useBasicLayout', () => ({ useBasicLayout: () => ({ isMobile: ref(false) }) }))
vi.mock('@/components/common', () => ({ SvgIcon: { template: '<i />' } }))
vi.mock('@/layout/components/UserInfo.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/lightDarkLogo.vue', () => ({ default: { template: '<img />' } }))
vi.mock('@/api/config', () => ({ fetchQueryMenuAPI: async () => ({ data: [] }) }))
vi.mock('@/locales', () => ({ setLocale: vi.fn() }))

describe('OpenFlower top navigation contract', () => {
  const menu = (overrides = {}) => ({ id: 1, menuPlatform: 2, isShow: true, menuPath: '/video', menuTipText: '后台视频菜单', menuIcon: 'tabler:video', order: 10, ...overrides })

  it('uses the configured top-menu labels and order, excluding hidden and other platform menus', () => {
    const data = [menu({ id: 2, order: 20 }), menu({ id: 3, isShow: false }), menu({ id: 4, menuPlatform: 1 }), menu({ id: 5, menuPlatform: 0 }), menu({ id: 6, isShow: '0' }), menu({ id: 1, menuTipText: '自定义入口', order: 1, badge: '新', badgeColor: '#edcf83' })]
    const items = resolveOpenFlowerTopNavItems(data)
    expect(items.map(({ id, label }) => ({ id, label }))).toEqual([{ id: 1, label: '自定义入口' }, { id: 2, label: '后台视频菜单' }])
    expect(items[0]).toMatchObject({ icon: 'tabler:video', badge: '新', badgeColor: '#edcf83' })
    expect(data[0].id).toBe(2)
  })

  it('keeps an empty or failed menu response empty instead of restoring hardcoded product links', () => {
    for (const data of [[], null, undefined, {}, 'invalid'])
      expect(resolveOpenFlowerTopNavItems(data)).toEqual([])
  })

  it('keeps creative chat out of the top navigation and keeps regular chat', () => {
    const items = resolveOpenFlowerTopNavItems([
      menu({ id: 1, menuPath: '/creative-chat' }),
      menu({ id: 2, menuPath: '/creative-chat/?mode=direct' }),
      menu({ id: 3, menuPath: '/chat' }),
    ])
    expect(items.map(item => item.href)).toEqual(['/chat'])
    expect(source('src/layout/components/Nav.vue')).not.toContain('/creative-chat')
  })

  it('normalizes old internal links and honors new-window, iframe and login settings', () => {
    const items = resolveOpenFlowerTopNavItems([
      menu({ id: 1, menuPath: '/aiMusic?tab=all#latest', isNeedAuth: 1 }),
      menu({ id: 2, menuPath: '', menuIframeUrl: 'https://docs.example.test', isJump: true }),
      menu({ id: 3, menuPath: '', menuIframeUrl: 'https://tools.example.test', isJump: false, isNeedAuth: true }),
    ])
    expect(items[0]).toMatchObject({ href: '/music?tab=all#latest', requiresLogin: true, newWindow: false })
    expect(items[1]).toMatchObject({ href: 'https://docs.example.test', newWindow: true })
    expect(items[2]).toMatchObject({ href: '/menu/3', iframeUrl: 'https://tools.example.test', requiresLogin: true, newWindow: false })
  })

  it('ignores invalid destinations and matches active routes without confusing adjacent paths', () => {
    for (const path of ['javascript:alert(1)', '//example.test', '/\\example.test'])
      expect(resolveOpenFlowerTopNavItems([menu({ menuPath: path })])).toEqual([])
    expect(resolveOpenFlowerTopNavItems([menu({ menuPath: '', menuIframeUrl: 'javascript:alert(1)' })])).toEqual([])
    const [item] = resolveOpenFlowerTopNavItems([menu()])
    expect(isOpenFlowerTopNavActive(item, '/video?tab=all')).toBe(true)
    expect(isOpenFlowerTopNavActive(item, '/video/history')).toBe(true)
    expect(isOpenFlowerTopNavActive(item, '/videos')).toBe(false)
    expect(isOpenFlowerTopNavActive(item, '/image')).toBe(false)
  })

  it('renders one shared link list in desktop and mobile navigation', () => {
    const nav = source('src/layout/components/Nav.vue')
    const menu = source('src/layout/components/OpenFlowerTopNav.vue')

    expect(nav).toContain('<OpenFlowerTopNav')
    expect(nav).toContain('aria-expanded')
    expect(nav).toContain('mobileMenuOpen')
    expect(nav).not.toContain('<TopMenu')
    expect(nav).toContain('fetchQueryMenuAPI({ menuPlatform: 2 })')
    expect(nav).toContain(':items="navigationItems"')
    expect(menu).not.toContain('OPENFLOWER_TOP_NAV_ITEMS')
    expect(menu).toContain(':href="item.href"')
    expect(menu).toContain('isOpenFlowerTopNavActive(item, route.fullPath)')
    expect(menu).toContain("'openflower-nav__link--active': isActive(item)")
    expect(menu).toContain(':aria-current="isActive(item) ? \'page\' : undefined"')
    expect(menu).not.toContain('target="_blank"')
  })

  it('keeps the configured brand visible and links it to home only for guests', async () => {
    const nav = mount(Nav)
    const brand = () => nav.get('.openflower-header__brand')
    expect(brand().attributes('href')).toBe('/home')
    expect(brand().attributes('aria-label')).toBe(`返回 ${auth.siteName} 首页`)

    auth.isLogin = true
    await nextTick()
    expect(brand().text()).toBe(auth.siteName)
    expect(brand().element.tagName).toBe('SPAN')
    expect(brand().attributes('href')).toBeUndefined()
    expect(brand().attributes('aria-label')).toBeUndefined()
    expect(brand().find('a').exists()).toBe(false)

    auth.isLogin = false
    await nextTick()
    expect(brand().attributes('href')).toBe('/home')
    nav.unmount()
  })

  it('restores the shared navigation and reserves its height for ordinary entry', () => {
    const layout = source('src/layout/index.vue')

    expect(layout).toContain('<Nav v-if="showTopNav" show-user />')
    expect(layout).toContain('padding-top: var(--app-header-height)')
    expect(layout).toContain('--app-header-height: 64px')
    expect(layout).not.toContain("route.query.embed")
    for (const path of ['/', '/projects', '/canvas', '/canvas/preview', '/explore', '/pay'])
      expect(resolveLayoutHeaderMode(path)).toBe('navigation')
    expect(resolveLayoutHeaderMode('/home')).toBe('navigation')
    expect(resolveLayoutHeaderMode('/home/')).toBe('navigation')
  })

  it('keeps compact account controls for authorized iframe entry without the full navigation', () => {
    const layout = source('src/layout/index.vue')
    const userInfo = source('src/layout/components/UserInfo.vue')

    expect(resolveLayoutHeaderMode('/', true)).toBe('account')
    expect(resolveLayoutHeaderMode('/home', true)).toBe('none')
    expect(resolveLayoutHeaderMode('/image', true)).toBe('account')
    expect(resolveLayoutHeaderMode('/canvas', true)).toBe('canvas')
    expect(resolveLayoutHeaderMode('/canvas/', true)).toBe('canvas')
    expect(layout).toContain("headerMode.value === 'account'")
    expect(layout).toContain('resolveLayoutHeaderMode(route.path, authStore.isEmbeddedAuthorizedLogin)')
    expect(layout).toContain('<UserInfo show-user account-only />')
    expect(layout).toContain('z-index: 100;')
    expect(layout).not.toContain('z-index: 10010;')
    expect(userInfo).toContain('accountOnly?: boolean')
    expect(userInfo).toContain('v-show="!props.accountOnly"')
  })

  it('removes the full projects header and keeps account state in the projects toolbar', () => {
    const projects = source('src/views/canvas/projects.vue')

    expect(resolveLayoutHeaderMode('/projects', true)).toBe('page')
    expect(projects).not.toContain("import Nav from '@/layout/components/Nav.vue'")
    expect(projects).not.toContain('<Nav')
    expect(projects).not.toContain('pt-16')
    expect(projects).toContain('<UserInfo v-if="authStore.isEmbeddedAuthorizedLogin" show-user account-only')
  })

  it('keeps the canvas tools and only shows their account control when the full nav is hidden', () => {
    const canvasTopBar = source('src/views/canvas/components/toolbar/CanvasTopBar.vue')

    expect(resolveLayoutHeaderMode('/canvas', true)).toBe('canvas')
    expect(canvasTopBar).toContain("import UserInfo from '@/layout/components/UserInfo.vue'")
    expect(canvasTopBar).toContain('<div v-if="authStore.isEmbeddedAuthorizedLogin" class="canvas-account-control">')
    expect(canvasTopBar).toContain('<UserInfo show-user account-only />')
  })

  it('selects full or compact navigation consistently across creation studio routes', () => {
    const layout = source('src/layout/index.vue')
    const shell = source('src/components/creation/CreationStudioShell.vue')

    expect(CREATION_STUDIO_ROUTES).toEqual([
      '/chat',
      '/creative-chat',
      '/image',
      '/video',
      '/music',
      '/audio',
      '/modeling',
    ])
    expect(CREATION_STUDIO_ROUTES.every(path => resolveLayoutHeaderMode(path) === 'navigation')).toBe(true)
    expect(CREATION_STUDIO_ROUTES.every(path => resolveLayoutHeaderMode(path, true) === 'account')).toBe(true)
    expect(layout).not.toContain('route.path !== "/image"')
    expect(shell).not.toContain('class="creation-topbar"')
    expect(shell).not.toContain('OpenFlower')
  })

  it('removes page-local full headers from direct-access pages', () => {
    const home = source('src/views/liblib/CanvasHome.vue')
    const explore = source('src/views/canvas/explore.vue')
    const login = source('src/views/login/index.vue')

    for (const page of [home, explore, login]) {
      expect(page).not.toContain("import Nav from '@/layout/components/Nav.vue'")
      expect(page).not.toContain('<Nav')
    }
    expect(explore).not.toContain('pt-[80px]')
    expect(home).not.toContain('<header')
  })

  it('removes the theme switch from the top header', () => {
    const nav = source('src/layout/components/Nav.vue')
    const userInfo = source('src/layout/components/UserInfo.vue')

    expect(nav).not.toContain('hideThemeToggle')
    expect(nav).not.toContain('hide-theme-toggle')
    expect(userInfo).not.toContain('darkSunToogle')
    expect(userInfo).not.toContain('themeSwitch')
    expect(userInfo).not.toContain('checkMode')
  })

  it('boots directly into the dark theme before the application loads', () => {
    const html = source('index.html')
    const darkBoot = html.indexOf("document.documentElement.classList.add('dark')")
    const appBoot = html.indexOf('<script type="module" src="/src/main.ts"></script>')

    expect(darkBoot).toBeGreaterThan(-1)
    expect(darkBoot).toBeLessThan(appBoot)
    expect(html).toContain("localStorage.setItem('theme', 'dark')")
  })

  it('restores dark mode even when an old light preference is cached', () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false }),
    })
    localStorage.setItem('appSetting', JSON.stringify({
      data: {
        siderCollapsed: false,
        theme: 'light',
        language: 'zh-CN',
        env: 'web',
      },
      expire: null,
    }))

    expect(getLocalSetting().theme).toBe('dark')
    localStorage.removeItem('appSetting')
  })
})
