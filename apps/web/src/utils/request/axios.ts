import axios, { type AxiosResponse } from 'axios'
import { useAuthStore, useGlobalStore } from '@/store'
import { syncRequestToken } from '@/store/modules/auth/helper'
import { createDoubleFn } from '../wishCommon'
import { isTurnstileChallenge } from '@openflower/ui/auth-turnstile'

const goLogin = createDoubleFn(() => {
	const authStore = useAuthStore()
	if (!authStore.token) authStore.setLoginDialog(true)
}, 3)
const service = axios.create({
	baseURL: import.meta.env.VITE_GLOB_API_URL,
	timeout: 2400 * 1000,
})

service.interceptors.request.use(
	(config) => {
		const token = syncRequestToken(useAuthStore())
		const fingerprint = useGlobalStore()?.fingerprint
		const currentDomain = window.location.origin
		config.headers['X-Website-Domain'] = currentDomain
		fingerprint && (config.headers.Fingerprint = fingerprint)
		if (token) config.headers.Authorization = `Bearer ${token}`
		// else config.headers.Authorization = `Bearer `
		return config
	},
	(error) => {
		return Promise.reject(error.response)
	}
)

service.interceptors.response.use(
	(response: AxiosResponse): AxiosResponse => {
		if ([200, 201].includes(response.status)) return response
		throw new Error(response.status.toString())
	},
	(error) => {
		if (isTurnstileChallenge(error)) return Promise.reject(error)
		// The request wrapper handles 401s for the matching session immediately.
		// A second delayed prompt could interrupt a new login or reopen a dismissed dialog.
		if (error.response?.status === 401) return Promise.reject(error)
		// SSO and supplier screens handle their own authorization errors.
		const url = String(error.config?.url || '')
		if (url.startsWith('/auth/km/') || url.startsWith('/auth/modelsell/') || url === '/modelsell/suppliers' || url === '/modelsell/supplier') {
			return Promise.reject(error)
		}
		try {
			const msg =
				(error.response && error.response.data && error.response.data.message) ||
				error.message ||
				error
			console.log('response errorMsg', msg, error.request?.responseURL)
			if (!useAuthStore().loginDialog && /注册|设备|登录/.test(String(msg))) goLogin()
		} catch (error) {
			console.error('responseError', error)
		}
		return Promise.reject(error)
	}
)

export default service
