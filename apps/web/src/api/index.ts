import { submitWithTurnstile, type AuthVerificationAction } from '@openflower/ui/auth-turnstile'
import '@openflower/ui/auth-turnstile.css'
import type { AxiosProgressEvent, GenericAbortSignal } from "axios"
import { get, post } from "@/utils/request"

/* 流失对话聊天 */
export function fetchChatAPIProcess<T = any>(params: {
  prompt: string
  appId?: number
  file_url?: string | string[]
  systemMessage?: string
  references?: any[]
  options?: {
    conversationId?: string
    parentMessageId?: string
    temperature: number
    model: string
    groupId?: number
    usingNetwork?: boolean
    enableTools?: boolean
    thinkingEnabled?: boolean
    reasoningEffort?: string
    thinkingBudget?: number
  }
  canvasId?: string
  signal?: GenericAbortSignal
  onDownloadProgress?: (progressEvent: AxiosProgressEvent) => void
}) {
  const data: any = {
    prompt: params.prompt,
    appId: params?.appId,
    options: params.options,
    file_url: params.file_url,
    systemMessage: params.systemMessage,
    references: params.references,
  }
  if (params.canvasId) data.canvasId = params.canvasId
  if (params.options) {
    data.model = params.options.model
    // delete data.options.model
  }
  return post<T>({
    url: "/chatgpt/chat-process",
    data,
    signal: params.signal,
    onDownloadProgress: params.onDownloadProgress,
  })
}

export function fetchPromptOptimizeAPI<T = any>(params: {
  prompt: string
  scene: "text" | "image" | "video"
  canvasId?: string
  model?: string
}): Promise<T> {
  return post<T>({
    url: "/chatgpt/prompt-optimize",
    data: params,
  }) as Promise<T>
}

/* 获取个人信息 */
export function fetchGetInfo<T>(timeout?: number) {
  return get<T>({ url: "/auth/getInfo", timeout })
}

function verifiedPost<T>(action: AuthVerificationAction, url: string, data: object) {
  return submitWithTurnstile(action, import.meta.env.VITE_GLOB_API_URL || '/api', data, payload => post<T>({ url, data: payload }))
}

export function kmRequest<T>(endpoint: 'start' | 'login', data: object) {
  return verifiedPost<T>('login', '/auth/km/' + endpoint, data)
}

/* 注册 */
export function fetchRegisterAPI<T>(data: {
  username: string
  password: string
  email: string
}): Promise<T> {
  return verifiedPost<T>('register', '/auth/register', data) as Promise<T>
}

/* 注册 */
export function fetchRegisterByPhoneAPI<T>(data: {
  username: string
  password: string
  phone: string
  phoneCode: string
}): Promise<T> {
  return verifiedPost<T>('register', '/auth/registerByPhone', data) as Promise<T>
}

/* 登录 */
export function fetchLoginAPI<T>(data: {
  username: string
  password: string
}): Promise<T> {
  return verifiedPost<T>('login', '/auth/login', data) as Promise<T>
}

export interface ModelsellSsoConsent {
  consentRequired: true
  consentToken: string
  siteOrigin: string
  username: string
  email: string
  expiresIn: number
  workspaceManagementRequired?: boolean
}

export interface ModelsellSsoSession {
  consentRequired: false
  token: string
  redirect: string
}

export type ModelsellSsoExchange = ModelsellSsoConsent | ModelsellSsoSession

export function fetchModelsellSsoExchangeAPI(data: { code: string; state: string }) {
  return post<ModelsellSsoExchange>({ url: '/auth/modelsell/exchange', data })
}

export function fetchEmbeddedModelsellSsoExchangeAPI(data: {
  code: string
  siteOrigin: string
  redirect?: string
  callbackUrl: string
}) {
  return verifiedPost<ModelsellSsoExchange>('sso_embed', '/auth/modelsell/embed/exchange', data)
}

export function fetchModelsellSsoConsentAPI(data: { consentToken: string; consent: boolean }) {
  return post<{ token?: string; redirect?: string; cancelled?: true }>({ url: '/auth/modelsell/consent', data })
}

/* 手机号登录 */
export function fetchLoginByPhoneAPI<T>(data: {
  phone: string
  password: string
}): Promise<T> {
  return verifiedPost<T>('login', '/auth/loginByPhone', data) as Promise<T>
}

/* 手机号验证码登录 */
export function fetchLoginByPhoneVerifyAPI<T>(data: {
  phone: string
  phoneCode: string
}): Promise<T> {
  return verifiedPost<T>('login', '/auth/LoginByPhoneVerify', data) as Promise<T>
}

/* 修改个人信息 */
export function fetchUpdateInfoAPI<T>(data: {
  username?: string
  avatar?: string
}): Promise<T> {
  return post<T>({ url: "/user/update", data }) as Promise<T>
}

/* 获取个人绘画记录 */
export function fetchGetChatLogDraw<T>(data: { model: string }): Promise<T> {
  return get<T>({ url: "/chatLog/draw", data }) as Promise<T>
}

/* 获取所有绘画记录 */
export function fetchGetAllChatLogDraw<T>(data: {
  size: number
  rec: number
  model: string
}): Promise<T> {
  return get<T>({ url: "/chatLog/drawAll", data }) as Promise<T>
}

/* chatgpt的dall-e2绘画 */
export function fetchChatDraw<T>(data: {
  prompt: string
  n: number
  size: string
}): Promise<T> {
  return post<T>({ url: "/chatgpt/chat-draw", data }) as Promise<T>
}

/* 修改密码 */
export function fetchUpdatePasswordAPI<T>(data: {
  oldPassword?: string
  password?: string
}): Promise<T> {
  return post<T>({ url: "/auth/updatePassword", data }) as Promise<T>
}

export const updateUserPhone = async (data: {
  phone: string
  oldPassword: string
  phoneCode: string
}) => {
  return post({ url: "/auth/updateUserPhone", data })
}

/* 同步对话 */
export function fetchGetchatSyncApi<T = any>(params: {
  prompt: string
  options?: {
    conversationId?: string
    parentMessageId?: string
    temperature: number
  }
  signal?: GenericAbortSignal
  onDownloadProgress?: (progressEvent: AxiosProgressEvent) => void
}) {
  return post<T>({
    url: "/chatgpt/chat-sync",
    data: { prompt: params.prompt, options: params.options },
    signal: params.signal,
    onDownloadProgress: params.onDownloadProgress,
  })
}

/* 获取mind绘画联想词 */
export function fetchGetchatMindApi<T = any>(params: {
  prompt: string
  options?: {
    conversationId?: string
    parentMessageId?: string
    temperature: number
  }
  signal?: GenericAbortSignal
  onDownloadProgress?: (progressEvent: AxiosProgressEvent) => void
}) {
  return post<T>({
    url: "/chatgpt/chat-mind",
    data: { prompt: params.prompt, options: params.options },
    signal: params.signal,
    onDownloadProgress: params.onDownloadProgress,
  })
}

/* 获取MJ绘画联想词 */
export function fetchGetMjPromptAssociateApi<T>(data: {
  prompt: string
}): Promise<T> {
  return post<T>({ url: "/chatgpt/mj-associate", data }) as Promise<T>
}

/* 获取MJ绘画联想词 */
export function fetchGetMjPromptFanyiApi<T>(data: {
  prompt: string
}): Promise<T> {
  return post<T>({ url: "/chatgpt/mj-fy", data }) as Promise<T>
}

/* 获取我得绘制列表 */
export function fetchMidjourneyDrawList<T>(data: {
  page?: number
  size?: number
}): Promise<T> {
  return get<T>({ url: "/midjourney/drawList", data }) as Promise<T>
}

/* 获取Mj提示词 */
export function fetchMidjourneyPromptList<T>(): Promise<T> {
  return get<T>({ url: "/midjourney/queryPrompts" }) as Promise<T>
}

/* 获取Mj完整提示词 */
export function fetchMidjourneyFullPrompt<T>(data: any): Promise<T> {
  return get<T>({ url: "/midjourney/getFullPrompt", data }) as Promise<T>
}

/* 删除MJ绘画记录 */
export function fetchDownloadImg<T>(data: { id: number }): Promise<T> {
  return post<T>({ url: "/midjourney/delete", data }) as Promise<T>
}

/* 获取我得绘制列表 */
export function fetchMidjourneyGetList<T>(data: {
  page?: number
  size?: number
  rec: number
}): Promise<T> {
  return get<T>({ url: "/midjourney/getList", data }) as Promise<T>
}

/* 推荐图片 */
export function fetchRecDraw<T>(data: { id: number }): Promise<T> {
  return post<T>({ url: "/midjourney/rec", data }) as Promise<T>
}

/* 获取图片验证码 */
export function fetchCaptchaImg<T>(data: { color: string }): Promise<T> {
  return post<T>({ url: "/auth/captcha", data }) as Promise<T>
}

/* 邀请码激活 */
export function fetchActivateByInviteCode<T>(data: { code: string }): Promise<T> {
  return post<T>({ url: "/auth/activateByInviteCode", data }) as Promise<T>
}

/* 生成任务激活码 */
export function fetchGenTaskCode<T>(link: string): Promise<T> {
  return post<T>({ url: "/activationCode/genTaskCode", data: { link } }) as Promise<T>
}

export const sendBindPhoneCode = (data: { phone: string; captchaVerifyParam?: string }) =>
  post({ url: '/auth/send-bind-phone-code', data })

/* 发送手机验证码 */
export function fetchSendSms<T>(data: {
  phone: string
  captchaVerifyParam?: string
}): Promise<T> {
  return verifiedPost<T>('sms_code', '/auth/sendPhoneCode', data) as Promise<T>
}

/* 获取九宫格设置 */
export function fetchGetChatBoxList<T>() {
  return get<T>({ url: "/chatgpt/queryChatBoxFrontend" })
}

/* 获取快问设置 */
export function fetchGetChatPreList<T>() {
  return get<T>({ url: "/chatgpt/queryChatPreList" })
}

/**
 * @description:获取默认key
 */
export function fetchGetDefaultModel() {
  return get({
    url: "/models/defaultModel",
  })
}

export * from "./mjsave"
export * from "./mjapi"
export * from "./openapi"
export * from "./units"
export * from "./mic"
export * from "./chat"
export * from "./sse/fetchsse"
export * from "./Recognition"
export * from "./aiMusic"
export * from "./replicate"
