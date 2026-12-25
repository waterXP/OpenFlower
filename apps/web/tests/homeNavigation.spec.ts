import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { router } from '@/router'
import { resolvePostLoginPath } from '@/router/paths'
import { setupPageGuard } from '@/router/permission'
import { ss } from '@/utils/storage'

const auth = {
  token: '',
  userInfo: { username: '' },
  globalConfig: { clientHomePath: '/home' },
  globalConfigLoading: false,
  getUserInfo: vi.fn(async () => { auth.userInfo.username = 'creator' }),
  setLoginDialog: vi.fn(),
}
vi.mock('@/store/modules/auth', () => ({ useAuthStoreWithout: () => auth }))
vi.mock('@/api/user', () => ({ fetchInviteCodeAPI: vi.fn() }))
vi.mock('@/layout', () => ({ Layout: {} }))
vi.mock('@/router/siteBranding', () => ({ setupSiteBranding: vi.fn() }))
vi.mock('@/views/liblib/CanvasHome.vue', () => ({ default: {} }))
vi.mock('@/views/canvas/projects.vue', () => ({ default: {} }))
vi.mock('@/views/image/draw.vue', () => ({ default: {} }))
vi.mock('@/views/video/index.vue', () => ({ default: {} }))
vi.mock('@/views/audio/index.vue', () => ({ default: {} }))

function navigation() {
  const instance = createRouter({ history: createMemoryHistory(), routes: router.options.routes })
  setupPageGuard(instance)
  return instance
}

describe('homepage navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ss.remove('loginRedirect')
    auth.token = ''
    auth.userInfo.username = ''
  })

  it.each(['/', '/home', '/home/'])('restores the session before opening %s', async path => {
    auth.token = 'session'
    const app = navigation()
    await app.push(path)
    expect(app.currentRoute.value.path).toBe('/projects')
    expect(auth.getUserInfo).toHaveBeenCalledOnce()
    expect(auth.setLoginDialog).not.toHaveBeenCalled()
  })

  it('keeps signed-in deep links and redirects later home visits without fetching the user again', async () => {
    auth.token = 'session'
    auth.userInfo.username = 'creator'
    const app = navigation()
    await app.push('/image?tab=1#result')
    expect(app.currentRoute.value.fullPath).toBe('/image?tab=1#result')
    await app.push('/home#om-main')
    expect(app.currentRoute.value.path).toBe('/projects')
    expect(auth.getUserInfo).not.toHaveBeenCalled()
  })

  it('keeps the homepage public and remembers the original creation link for login', async () => {
    const app = navigation()
    await app.push('/')
    expect(app.currentRoute.value.path).toBe('/home')
    expect(auth.setLoginDialog).not.toHaveBeenCalled()
    await app.push('/image?tab=1#result')
    expect(app.currentRoute.value.path).toBe('/home')
    expect(auth.setLoginDialog).toHaveBeenCalledWith(true)
    expect(resolvePostLoginPath(ss.get('loginRedirect'))).toBe('/image?tab=1#result')
    expect(auth.getUserInfo).not.toHaveBeenCalled()
  })

  it.each(['/video', '/audio', '/image/', '/music', '/modeling', '/role', '/image-to-image', '/user-center'])(
    'opens login before mounting a signed-out workspace at %s and remembers the whole URL',
    async path => {
      const app = navigation()
      const target = path + '?tab=history#item'
      await app.push(target)
      expect(app.currentRoute.value.path).toBe('/home')
      expect(auth.setLoginDialog).toHaveBeenCalledWith(true)
      expect(ss.get('loginRedirect')).toBe(target)
    },
  )

  it.each([['/aiVideo', '/video'], ['/audio', '/audio']])('returns to %s once after login', async (path, expected) => {
    const app = navigation()
    await app.push(path + '?tab=history#item')
    auth.token = 'session'
    auth.userInfo.username = 'creator'
    await app.replace(resolvePostLoginPath(ss.get('loginRedirect')))
    expect(app.currentRoute.value.fullPath).toBe(expected + '?tab=history#item')
    expect(auth.setLoginDialog).toHaveBeenCalledTimes(1)
  })

  it.each([undefined, '/', '/home', '/home/?lang=en#om-main', '//other.example', '/\\other.example'])(
    'uses the project workspace when the login target is missing, home or invalid (%s)',
    target => expect(resolvePostLoginPath(target)).toBe('/projects'),
  )

  it('does not bounce between the homepage and projects when session restoration fails', async () => {
    auth.token = 'stale'
    auth.getUserInfo.mockRejectedValueOnce(new Error('Session unavailable'))
    const app = navigation()
    await app.push('/home')
    expect(app.currentRoute.value.path).toBe('/home')
    expect(auth.getUserInfo).toHaveBeenCalledOnce()
  })
})
