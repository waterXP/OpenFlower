import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import LightDarkLogo from '@/components/lightDarkLogo.vue'
import WishAvatar from '@/layout/components/WishAvatar.vue'
import MessageAvatar from '@/views/chat/components/Message/Avatar.vue'
import ColumnAvatar from '@/views/chat/components/MessageCol/Avatar.vue'

const file = '/service_file/avatar.jpg?v=2'
const stored = 'http://localhost:12002' + file
const app = { theme: 'dark' }
const auth = { globalConfig: { clientLogoPath: stored, robotAvatar: stored }, userInfo: { avatar: stored } }
vi.mock('@/store', () => ({
  useAuthStore: () => auth,
  useChatStore: () => ({ groupList: [] }),
  useAppStore: () => app,
}))
vi.mock('@/hooks/useBasicLayout', () => ({ useBasicLayout: () => ({ isMobile: false }) }))

enableAutoUnmount(afterEach)
afterEach(() => {
  vi.unstubAllGlobals()
  app.theme = 'dark'
  auth.userInfo.avatar = stored
  auth.globalConfig.clientLogoPath = stored
  auth.globalConfig.robotAvatar = stored
})

it('previews configured logos, user and bot avatars on the current Web origin', () => {
  const origin = 'http://127.0.0.1:12002'
  vi.stubGlobal('location', new URL(origin))
  const views = [
    mount(LightDarkLogo, { props: { disableLink: true }, global: { stubs: { RouterLink: true } } }),
    mount(WishAvatar),
    mount(MessageAvatar),
    mount(ColumnAvatar),
  ]
  for (const view of views) expect(view.get('img').attributes('src')).toBe(origin + file)
  expect(auth.globalConfig.robotAvatar).toBe(stored)
  expect(auth.userInfo.avatar).toBe(stored)
})

it('distinguishes the two avatar roles and both logo themes for existing installations', () => {
  auth.userInfo.avatar = '/logo.svg'
  auth.globalConfig.clientLogoPath = ''
  auth.globalConfig.robotAvatar = ''
  const logo = () => mount(LightDarkLogo, { props: { disableLink: true }, global: { stubs: { RouterLink: true } } })
  const source = (view: ReturnType<typeof mount>) => view.get('img').attributes('src').split('?')[0]
  expect(source(mount(WishAvatar))).toBe('/user-avatar.svg')
  for (const Avatar of [MessageAvatar, ColumnAvatar]) {
    expect(source(mount(Avatar))).toBe('/robot-avatar.svg')
    expect(source(mount(Avatar, { props: { image: true } }))).toBe('/user-avatar.svg')
  }
  expect(source(logo())).toBe('/logo-dark.svg')
  app.theme = 'light'
  expect(source(logo())).toBe('/logo.svg')
})
