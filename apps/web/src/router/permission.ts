import type { Router } from 'vue-router'
import { useAuthStoreWithout } from '@/store/modules/auth'
import { ss } from '@/utils/storage'
import { fetchInviteCodeAPI } from '@/api/user'
import { isPlatformPath, isHomePath, normalizeConfiguredRouteName, ROUTE_PATHS } from './paths'

export function setupPageGuard(router: Router) {
	router.beforeEach(async (to, from) => {
		const { inVitecode } = to.query
		if (inVitecode) {
			ss.set('invitedBy', inVitecode as string)
			await fetchInviteCodeAPI({ code: inVitecode as string })
			return { path: to.path, query: { ...to.query, inVitecode: undefined }, hash: to.hash, replace: true }
		}
		window.$loadingBar?.start()
		const authStore = useAuthStoreWithout()
		const isHome = isHomePath(to.path)
		if (to.path.includes('accredit') || (from.path.includes('accredit') && !isHome)) return

		const protectedPrefixes = [ROUTE_PATHS.projects, '/explore', '/canvas', ROUTE_PATHS.chat, '/draw']
		const isProtected = to.meta.requiresAuth === true
			|| protectedPrefixes.some(path => to.path.startsWith(path))

		// 刷新时先恢复会话，避免失效的 token 导致首页与受保护页面循环跳转。
		if (authStore.token && !authStore.userInfo.username) {
			try {
				await authStore.getUserInfo()
			} catch {
				// 会话未恢复时按访客处理。
			}
		}
		const signedIn = Boolean(authStore.token && authStore.userInfo.username)
		if (authStore.userInfo.km && isPlatformPath(to.path)) {
			window.$message?.info('暂未开放')
			return { path: ROUTE_PATHS.projects, replace: true }
		}

		if (isHome && signedIn)
			return { path: ROUTE_PATHS.projects, query: to.query, replace: true }

		if (isProtected && !signedIn) {
			authStore.setLoginDialog(true)
			try {
				ss.set('loginRedirect', to.fullPath)
			} catch {
				// 存储不可用时仍允许登录。
			}
			return { path: ROUTE_PATHS.home }
		}

		if (!signedIn) {
			if (authStore.globalConfigLoading) {
				try {
					await authStore.getglobalConfig(window.location.origin)
					if (authStore.globalConfig.clientHomePath && import.meta.env.MODE !== 'development' && to.path === '/')
						return { path: authStore.globalConfig.clientHomePath }
					return
				} catch {
					// 配置加载失败时保留原有的错误页回退。
				}
			}
			if (to.path === '/500') return { path: '/' }
			return
		}

		const clientMenuList = (authStore.globalConfig as any)?.clientMenuList
		const openMenuList = clientMenuList
			? JSON.parse(clientMenuList).map((name: string) => normalizeConfiguredRouteName(name))
			: []
		const routeName = normalizeConfiguredRouteName(to.name as string)
		if (openMenuList.length && !openMenuList.includes(routeName) && ['Chat', 'Draw', 'Image'].includes(routeName)) {
			if (authStore.globalConfig.clientHomePath && !window.location.href.includes('accredit'))
				return { path: authStore.globalConfig.clientHomePath }
		}
	})

	router.afterEach(() => {
		window.$loadingBar?.finish()
	})
}
