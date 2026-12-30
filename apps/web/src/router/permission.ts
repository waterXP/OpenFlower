import type { Router } from 'vue-router'
import { useAuthStoreWithout } from '@/store/modules/auth'
import { ss } from '@/utils/storage'
import { fetchInviteCodeAPI } from '@/api/user'
import { isPlatformPath, isHomePath, normalizeConfiguredRouteName, ROUTE_PATHS } from './paths'
import { loadWithStartupRetry } from './startupConfig'

function configuredMenuNames(value: unknown): string[] {
	if (!value) return []
	try {
		const names: unknown = typeof value === 'string' ? JSON.parse(value) : value
		if (Array.isArray(names))
			return names.filter((name): name is string => typeof name === 'string' && !!name.trim())
				.map(name => normalizeConfiguredRouteName(name.trim()))
	} catch {
		// A malformed optional menu must not abort the initial navigation.
	}
	return []
}

export function setupPageGuard(router: Router) {
	let startup: Promise<void> | undefined
	router.beforeEach(async (to, from) => {
		const { inVitecode } = to.query
		if (inVitecode) {
			const code = Array.isArray(inVitecode) ? inVitecode[0] : inVitecode
			if (code) {
				try { ss.set('invitedBy', code) } catch { /* 浏览器可能禁用本地存储 */ }
				// 只记录一次点击，统计接口不阻塞导航，也不随启动重试。
				void fetchInviteCodeAPI({ code }).catch(() => undefined)
			}
			return { path: to.path, query: { ...to.query, inVitecode: undefined }, hash: to.hash, replace: true }
		}
		window.$loadingBar?.start()
		const authStore = useAuthStoreWithout()
		const isHome = isHomePath(to.path)
		if (to.path.includes('accredit') || (from.path.includes('accredit') && !isHome)) return

		const protectedPrefixes = [ROUTE_PATHS.projects, '/explore', '/canvas', ROUTE_PATHS.chat, '/draw']
		const isProtected = to.meta.requiresAuth === true
			|| protectedPrefixes.some(path => to.path.startsWith(path))

		// 保留首次导航，避免配置已就绪但会话接口暂不可用时误跳转到登录页。
		if (to.matched.some(record => record.name === 'Layout') && (startup || authStore.globalConfigLoading)) {
			startup ??= loadWithStartupRetry(async () => {
				if (authStore.globalConfigLoading)
					await authStore.getglobalConfig(authStore.token ? '' : window.location.origin)
				if (!authStore.token || authStore.userInfo.username) return
				try {
					await authStore.getUserInfo(5000)
				} catch (error) {
					const failure = error as { status?: number; code?: number }
					const status = Number(failure?.status ?? failure?.code)
					// 失效会话由请求层处理。只重试网络故障、超时和服务端错误。
					if (authStore.token && (!status || status === 408 || status >= 500)) throw error
				}
			}).finally(() => { startup = undefined })
			await startup
		} else if (authStore.token && !authStore.userInfo.username) {
			try {
				await authStore.getUserInfo()
			} catch {
				// 非启动导航仍按访客处理。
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
		const openMenuList = configuredMenuNames(clientMenuList)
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
