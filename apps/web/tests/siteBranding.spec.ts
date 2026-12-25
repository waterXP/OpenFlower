import { readFileSync } from 'node:fs'
import { mount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getHomeCopy, renderHome } from '@openflower/ui/home'
import Loading from '@/components/base/Loading.vue'
import CanvasHome from '@/views/liblib/CanvasHome.vue'

const auth = reactive({ siteName: '星海创作', globalConfig: { siteTitleName: '' }, globalConfigLoading: false })
const app = reactive({ language: 'zh-CN', theme: 'dark' })
vi.mock('@/store', () => ({ useAuthStore: () => auth, useAppStore: () => app }))
vi.mock('@/locales', () => ({ setLocale: vi.fn() }))
vi.mock('vue-router', async importOriginal => ({
  ...await importOriginal<typeof import('vue-router')>(),
  useRouter: () => ({ push: vi.fn() }),
}))

describe('site branding', () => {
  beforeEach(() => {
    auth.siteName = '星海创作'
    auth.globalConfig.siteTitleName = ''
    app.language = 'zh-CN'
  })

  it('renders the configured name as text in the homepage, previews and footer', async () => {
    const page = mount(CanvasHome)
    expect(page.get('.om-intro').text()).toContain(auth.siteName)
    expect(page.get('.om-footer img').attributes('src')).toBe('/logo-dark.svg')
    expect(page.get('.om-chat-answer img').attributes('src')).toBe('/robot-avatar.svg')
    auth.siteName = '<b title="test">A & B</b> $&'
    await nextTick()
    for (const selector of ['.om-intro', '.om-chat-answer b', '.om-canvas-cursor', '.om-footer .om-brand']) {
      expect(page.get(selector).text()).toContain(auth.siteName)
    }
    expect(page.get('.om-footer nav').attributes('aria-label')).toBe(auth.siteName)
    expect(page.find('b[title]').exists()).toBe(false)
    expect(page.get('.om-open-source a').attributes('href')).toBe('https://github.com/modelsell/OpenFlower')
    app.language = 'en-US'
    await nextTick()
    expect(page.get('.om-footer').text()).toContain(auth.siteName)
    await page.get('[data-tool="chat"]').trigger('click')
    expect(page.get('#om-panel-chat').element.hasAttribute('hidden')).toBe(false)
    page.unmount()
  })

  it('describes creation tools in both initial and runtime metadata', () => {
    for (const file of ['index.html', '../landing/index.html']) {
      const html = new DOMParser().parseFromString(readFileSync(file, 'utf8'), 'text/html')
      const description = html.querySelector<HTMLMetaElement>('meta[name="description"]')!.content
      expect(description).toContain('无限画布')
      expect(description).not.toContain('源码可用')
      if (file === 'index.html') {
        const keywords = html.querySelector<HTMLMetaElement>('meta[name="keywords"]')!.content
        expect(keywords.split(',')).toContain('AI创作')
        expect(keywords).not.toContain('源码可用')
      }
    }
    for (const language of ['zh-CN', 'en-US'] as const) {
      const { description } = getHomeCopy(language, auth.siteName)
      expect(description).toContain(auth.siteName)
      expect(description).not.toMatch(/源码可用|source-available/i)
    }
  })

  it('keeps the standalone landing page default when no name is provided', () => {
    expect(renderHome()).toContain('<span>KM Flower</span>')
  })

  it('does not flash the default brand before the configuration arrives', () => {
    const html = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html')
    expect(html.title).not.toMatch(/OpenFlower|KM Flower/)
    expect(html.querySelector('.openflower-loading')?.textContent).not.toMatch(/OpenFlower|KM Flower/)
  })

  it('uses the configured name for loading overlays and their accessible label', () => {
    const loading = mount(Loading)
    expect(loading.get('h2').text()).toBe(auth.siteName)
    expect(loading.get('img').attributes('alt')).toBe('星海创作 正在加载')
    loading.unmount()
  })
})

it('honors the configured title on home and other routes and falls back to localized names', async () => {
  const { createRouter, createMemoryHistory } = await import('vue-router')
  const { setupSiteBranding } = await import('@/router/siteBranding')
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/home', component: CanvasHome },
    { path: '/image', component: Loading },
  ] })
  auth.globalConfigLoading = true
  auth.siteName = '星海创作'
  app.language = 'zh-CN'
  const heading = document.createElement('h1')
  heading.id = 'startup-site-name'
  heading.textContent = '正在加载'
  document.body.append(heading)
  const stop = setupSiteBranding(router)
  expect(heading.textContent).toBe('正在加载')
  auth.globalConfigLoading = false
  await nextTick()
  expect(heading.textContent).toBe(auth.siteName)
  await router.push('/home')
  expect(document.title).toBe('星海创作 — 让灵感，自由生长')
  app.language = 'en-US'
  await nextTick()
  expect(document.title).toBe('星海创作 — Give your ideas room to grow')
  auth.globalConfig.siteTitleName = '我的创作站'
  await nextTick()
  expect(document.title).toBe('我的创作站')
  await router.push('/image')
  expect(document.title).toBe('我的创作站')
  auth.globalConfig.siteTitleName = '  '
  await nextTick()
  expect(document.title).toBe('星海创作 图像')
  stop()
  heading.remove()
})

vi.mock('@/store/wishAppStore', () => ({
  useToRefsAppStore: () => ({ globalMenus: { value: [{ menuPath: '/image?tab=1', menuTipText: '图像' }] } }),
}))
