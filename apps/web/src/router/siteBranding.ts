import { computed, watchEffect } from 'vue'
import { START_LOCATION, type Router } from 'vue-router'
import { getHomeCopy } from '@openflower/ui/home'
import { useAppStore, useAuthStore } from '@/store'
import { useToRefsAppStore } from '@/store/wishAppStore'
import { normalizeMenuPath, ROUTE_PATHS } from './paths'

export function setupSiteBranding(router: Router) {
  const auth = useAuthStore()
  const app = useAppStore()
  const { globalMenus } = useToRefsAppStore()
  const home = computed(() => getHomeCopy(app.language, auth.siteName))

  return watchEffect(() => {
    const route = router.currentRoute.value
    if (route === START_LOCATION && auth.globalConfigLoading) return
    if (route.path === '/accredit') return

    // The router fetches configuration before Vue replaces the startup screen.
    const heading = document.getElementById('startup-site-name')
    if (heading) heading.textContent = auth.siteName
    document.querySelector('meta[name="description"]')?.setAttribute('content', home.value.description)

    const path = route.path.replace(/\/$/, '')
    const title = auth.globalConfig.siteTitleName?.trim()
    if (title || path === ROUTE_PATHS.home) {
      document.title = title || home.value.title
      return
    }

    const menu = globalMenus.value.find(item => normalizeMenuPath(item.menuPath).split(/[?#]/u, 1)[0] === path)
    document.title = menu?.menuTipText ? `${auth.siteName} ${menu.menuTipText}` : auth.siteName
  })
}
