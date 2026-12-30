import type {
	AxiosError,
	AxiosProgressEvent,
	AxiosResponse,
	GenericAbortSignal,
} from 'axios'
import request from './axios'
import { showErrorOnce } from './feedback'
import { useAuthStore } from '@/store'
import { syncRequestToken } from '@/store/modules/auth/helper'
import { isTurnstileChallenge } from '@openflower/ui/auth-turnstile'

export interface HttpOption {
	url: string
	data?: any
	method?: string
	headers?: any
	onDownloadProgress?: (progressEvent: AxiosProgressEvent) => void
	signal?: GenericAbortSignal
	beforeRequest?: () => void
	afterRequest?: () => void
	timeout?: number
}

export interface Response<T = any> {
	code: number
	success: boolean
	data: T
	message: string | null
	status?: string
}

let last401ErrorTimestamp = 0
const homePagePath = ['/chatlog/chatList', '/group/query']

function hasWhitePath(path: string) {
	if (!path) return false
	return homePagePath.some((item) => path.includes(item))
}

// A guest request or an older session can finish after a successful login.
function shouldHandleUnauthorized(config: AxiosResponse['config'] | undefined, auth: ReturnType<typeof useAuthStore>) {
	const token = syncRequestToken(auth)
	// Guest requests can still fail while the sign-in dialog is handling authentication.
	if (!token && auth.loginDialog) return false
	return config?.headers?.Authorization === (token ? `Bearer ${token}` : undefined)
}

function http<T = any>({
	url,
	data,
	method,
	headers,
	onDownloadProgress,
	signal,
	beforeRequest,
	afterRequest,
	timeout,
}: HttpOption) {
	const successHandler = (res: AxiosResponse<Response<T>>) => {
		const authStore = useAuthStore()

		const { code } = res.data

		if ((code >= 200 && code < 300) || !code) return res.data

		if (code === 401 && shouldHandleUnauthorized(res.config, authStore)) {
			authStore.removeToken()
			window.location.reload()
		}

		return Promise.reject(res.data)
	}

	const failHandler = (error: AxiosError<{ message?: string; success?: boolean }>): never => {
		afterRequest?.()
		if (isTurnstileChallenge(error)) throw error
		const data = error.response?.data
		const requestError = (message: string) => Object.assign(new Error(message), { status: error.response?.status })
		if (url.startsWith('/auth/km/')) throw new Error(data?.message || '登录请求失败，请重试')
		if (error.response?.status === 401) {
			const authStore = useAuthStore()
			if (!shouldHandleUnauthorized(error.config ?? error.response.config, authStore))
				throw requestError(data?.message || error.message || 'Error')
			authStore.removeToken()
			if (!hasWhitePath(error.request?.responseURL)) {
				if (authStore.loadInit) authStore.setLoginDialog(true)
				if (Date.now() - last401ErrorTimestamp > 3000)
					window.$message?.error(data?.message || '请先登录后再进行使用！')
			}
			last401ErrorTimestamp = Date.now()
		} else if (data && !data.success) {
			const message = data.message || '请求接口错误！'
			showErrorOnce(message)
			throw requestError(message)
		}
		throw requestError(data?.message || error.message || 'Error')
	}

	beforeRequest?.()

	method = method || 'GET'

	const params = Object.assign(
		typeof data === 'function' ? data() : data ?? {},
		{}
	)

  if (method === 'GET') {
    return request
      .get(url, { params, signal, onDownloadProgress, timeout })
      .then(successHandler, failHandler)
  }
  if (method === 'DELETE') {
    return request
      .delete(url, { data: params, signal, onDownloadProgress })
      .then(successHandler, failHandler)
  }
  if (method === 'PUT') {
    return request
      .put(url, params, { headers, signal, onDownloadProgress, timeout })
      .then(successHandler, failHandler)
  }
  return request
    .post(url, params, { headers, signal, onDownloadProgress, timeout })
    .then(successHandler, failHandler)
}


export function del<T = any>({
	url,
	data,
	method = 'DELETE',
	onDownloadProgress,
	signal,
	beforeRequest,
	afterRequest,
}: HttpOption): Promise<Response<T>> {
	return http<T>({
		url,
		method,
		data,
		onDownloadProgress,
		signal,
		beforeRequest,
		afterRequest,
	})
}

export function get<T = any>({
	url,
	data,
	method = 'GET',
	onDownloadProgress,
	signal,
	timeout,
	beforeRequest,
	afterRequest,
}: HttpOption): Promise<Response<T>> {
	return http<T>({
		url,
		method,
		data,
		onDownloadProgress,
		signal,
		timeout,
		beforeRequest,
		afterRequest,
	})
}

export const wishGet = async <T>(opt: HttpOption) => {
	opt.method = 'GET'
	return (await get<T>(opt)).data
}

export const wishPost = async <T>(opt: HttpOption) => {
	opt.method = 'POST'
	return (await post<T>(opt)).data
}

export const wishDelete = async <T>(opt: HttpOption) => {
	opt.method = 'DELETE'
	return (await request<T>(opt)).data
}
export const wishPut = async <T>(opt: HttpOption) => {
	opt.method = 'PUT'
	return (await request<T>(opt)).data
}

export function post<T = any>({
	url,
	data,
	method = 'POST',
	headers,
	onDownloadProgress,
	signal,
	beforeRequest,
	afterRequest,
	timeout,
}: HttpOption): Promise<Response<T>> {
	return http<T>({
		url,
		method,
		data,
		headers,
		onDownloadProgress,
		signal,
		beforeRequest,
		afterRequest,
		timeout,
	})
}

export default post
