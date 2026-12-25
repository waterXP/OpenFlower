<script setup lang="ts">
import type { Ref } from 'vue'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { NButton, NModal, useDialog, useMessage } from 'naive-ui'
// import drawAiModeDreaw from './components/drawAiModeDreaw.vue'
import html2canvas from 'html2canvas'
import { useRoute } from 'vue-router'
import { Message } from './components'
import { useScroll } from './hooks/useScroll'
import { useCopyCode } from './hooks/useCopyCode'
import { useChat } from './hooks/useChat'
import { useUsingContext } from './hooks/useUsingContext'
import { useUsingNetwork } from './hooks/useUsingNetwork'
import HeaderComponent from './components/Header/index.vue'
import AiBotComponent from './components/AiBot/index.vue'
import AppTips from './components/AppTips/index.vue'
import { SvgIcon } from '@/components/common'
import { useBasicLayout } from '@/hooks/useBasicLayout'
import { fetchQueryModelsListAPI } from '@/api/models'
import { fetchCustomChatCredential, type CustomChatCredentialStatus } from '@/api/customChatCredential'
import { fetchModelsellCredential } from '@/api/modelsell'
import { fetchUpdateGroupAPI } from '@/api/group'
import chatInputComp from './components/chatInputComp.vue'
import CustomChatApi from '@/components/common/Setting/CustomChatApi.vue'
import {
	useAppStore,
	useAuthStore,
	useChatStore,
	useGlobalStoreWithOut,
} from '@/store'
import { fetchQueryOneCatAPI } from '@/api/appStore'
import { fetchChatAPIProcess } from '@/api'
import { t } from '@/locales'
import { router } from '@/router'
import { clearUpAllModeData } from '@/utils/wishCommon'
const props = defineProps<{
	isEmbedded?: boolean
    extraMentionList?: any[]
    activeReferences?: { label: string; content: string; count: number; type?: string; id?: string | number }[]
    referenceWordCount?: number
    referenceData?: {
        chapters: any[];
        episodes: any[];
        outlines: any[];
        inspirations: any[];
    }
}>()
const emit = defineEmits<{
	(e: 'toggleHistory'): void
	(e: 'newChat'): void
    (e: 'insertContent', text: string): void
    (e: 'saveInspiration', text: string): void
    (e: 'handleMentionSelect', item: any): void
    (e: 'handleReferenceConfirm', payload: any): void
    (e: 'removeReference', index: number): void
    (e: 'close'): void
}>()
const useGlobalStore = useGlobalStoreWithOut()
const authStore = useAuthStore()
const route = useRoute()
let controller = new AbortController()

const dialog = useDialog()
const ms = useMessage()
const appStore = useAppStore()
const bottomContainer = ref()
const chatStore = useChatStore()
const isStreamIn = ref(false)
const typingStatusEnd = ref(true) // 打字效果是否完成
const appDetail = ref<Tp.oneQueryModelInfo>()
const showCustomApiSetup = ref(false)
const customChatCredentialReady = ref<boolean | null>(null)
// const chatPreVal = ref('')
// const chatPreRef = ref(null)
// const isShowChatPre = ref(false)

const { addGroupChat, updateGroupChat, updateGroupChatSome } = useChat()
const tradeStatus = computed(() => route.query.trade_status as string)
const token = computed(() => route.query.token as string)
useCopyCode()

const isLogin = computed(() => authStore.isLogin)
const { isMobile } = useBasicLayout()
const scroll = useScroll()
const { scrollToBottom, scrollToBottomIfAtBottom } = scroll
const { usingContext, toggleUsingContext, setUsingContext } = useUsingContext()
const { usingNetwork, setUsingNetwork } = useUsingNetwork()
const dataSources = computed(() => chatStore.chatList)
watch(
	() => usingContext.value,
	(val) => {
		if (val) {
			setUsingNetwork(false)
		}
	},
	{ immediate: true }
)
watch(
	() => usingNetwork.value,
	(val) => {
		if (val) {
			setUsingContext(false)
		}
	}
)

/* 当前所有的ai回复信息列表 方便拿到上下文 */
const conversationList = computed(() =>
	dataSources.value.filter((item) => !item.inversion && !item.error)
)

/* 当前上下文有id的最后一条 防止停止回答的时候 上一条的id是空 接不上上下文 */
const lastContext = computed(() => {
	const hasIdCoversationList = conversationList.value.filter(
		(item) => item.conversationOptions?.parentMessageId
	)
	// console.log('hasIdCoversationList', hasIdCoversationList[hasIdCoversationList.length - 1].conversationOptions.parentMessageId);
	return hasIdCoversationList[hasIdCoversationList.length - 1]
		?.conversationOptions
})

const prompt = ref<string>('')
const uploadUrls = ref<string[]>([])
// Keep the composer layout state defined before the first render. The active
// group and its model config are loaded asynchronously.
const isColumn = ref(false)
const loading = ref<boolean>(false)
const inputRef = ref<Ref | null>(null)
const firstScroll = ref<boolean>(true)
// const tipsRef = ref<any>(null)
const tipText = ref('')
// const tipsHeight = ref<any>(null)

/* 当前选中的对话组 */
const activeGroupId = computed(() => chatStore.active)
// Define these sources before any computed capability reads them during setup.
const activeConfig = computed(() => chatStore.activeConfig || { modelInfo: {} })
const modelMapsCache: any = ref({})
/* 当前对话组的详细信息 */
const activeGroupInfo = computed(() => {
	const info = chatStore.groupList.find(
		(item: any) => item.uuid === chatStore.active
	)
	// console.log('activeGroupInfo', info)
	return info
})
/* 当前选用的模型的类型 1： openai  2: 百度  */
const activeModelKeyType = computed(() => Number(chatStore?.activeModelKeyType))

/* 当前对话组是否是应用 */
const activeAppId = computed(() =>
	activeGroupInfo?.value ? activeGroupInfo.value.appId : 0
)

/* 粘贴板的文字 */
const clipboardText = computed(() => useGlobalStore.clipboardText)

watch(clipboardText, (val) => {
	prompt.value = val
	inputRef.value?.focus()
	inputRef.value.scrollTop = inputRef.value.scrollHeight
})
/**
 * @description:选中模型的详情
 */
const activeModelInfo = computed<undefined | Tp.ModelActiveInfoType>(() => {
	const modelInfo = activeConfig.value?.modelInfo || {}
	const { modelName, model } = modelInfo
	let arr: any = []
	let info: undefined | Tp.ModelActiveInfoType = undefined
	Object.values(modelMapsCache.value).map((item: any) => {
		arr.push(...item)
	}),
		arr.some((item: any) => {
			if (item.model == model && item.modelName == modelName) {
				info = item as Tp.ModelActiveInfoType
			}
		})
	return info
})

const thinkingEnabled = ref(false)
const reasoningEffort = ref('medium')
const thinkingBudget = ref(4096)
const supportsReasoning = computed(() => Boolean(activeModelInfo.value?.supportsReasoning))
const reasoningType = computed(() => activeModelInfo.value?.reasoningType || 'none')
watch(() => [activeModelInfo.value?.model, supportsReasoning.value], () => {
	if (!supportsReasoning.value) thinkingEnabled.value = false
	const efforts = activeModelInfo.value?.reasoningEfforts
	if (efforts?.length && !efforts.includes(reasoningEffort.value)) reasoningEffort.value = efforts[0]
}, { immediate: true })

// 是否多模态
const isMultimodal = computed(() => {
	const { modelInfo = {} } = activeConfig.value || {}
	const { modelName, model } = modelInfo
	let is = false
	let arr: any = []
	Object.values(modelMapsCache.value).map((item: any) => {
		arr.push(...item)
	}),
		arr.some((item: any) => {
			if (
				item.model == model &&
				item.isMultimodal &&
				item.modelName == modelName
			) {
				is = item.isMultimodal
				return true
			}
		})
	return is
})
watch(
	activeAppId,
	(val) => {
		if (val) queryAppDetail(val)
		else appDetail.value = undefined
	},
	{ immediate: true }
)

watch(
	activeGroupId,
	(val) => {
		prompt.value = ''
		if (val) firstScroll.value = true
		if (inputRef.value && !isMobile.value) inputRef.value?.focus()
	},
	{ immediate: true }
)

watch(
	dataSources,
	(val) => {
		if (val.length === 0) return
		if (firstScroll.value) {
			firstScroll.value = false
			scrollToBottom()
		}
	},
	{ immediate: true }
)

// function openChatPre() {
// 	isShowChatPre.value = true
// }

// function updateChatPreData(val: string) {
// 	tipText.value = val
// 	tipsHeight.value = 'auto'
// 	isShowChatPre.value = false
// 	nextTick(() => getTipsRefHeight())
// }

/* 查询当前app详情提示用户使用 */
async function queryAppDetail(id: number) {
	const res = await fetchQueryOneCatAPI({ id })
	appDetail.value = res.data
}

/* 点击快速对话话题直接对话 */
function handlePrompt(val: string) {
	prompt.value = val
	handleSubmit()
}

function handleScrollBtm() {
	bottomContainer.value.scrollIntoView({ behavior: 'smooth' })
}

/* 新增对话 */
async function handleNewChat() {
	try {
		await chatStore.addNewChatGroup()
		await chatStore.queryMyGroup()
		if (isMobile.value) appStore.setSiderCollapsed(true)
	} catch (error) {
		console.error(error)
	}
}
/* 发送消息 */
const handleSubmit = async (index?: number | undefined | MouseEvent) => {
	const hasUpload = uploadUrls.value.length > 0
	if (
		(!hasUpload && prompt.value.trim() === '') ||
		chatStore.groupList.length === 0 ||
		loading.value ||
		!typingStatusEnd.value
	)
		return
	if (!(await ensureSelectedModelCredential())) return
	let message = ``

	/* 如果有index就是重新生成 */
	if (index && typeof index === 'number') {
		const { requestOptions } = dataSources.value[index]
		message = requestOptions?.prompt ?? ''
	}
	await onConversation(message)
	uploadUrls.value = []
}
// 重新回答
async function handleRegenerate(index: number) {
	if (!(await ensureSelectedModelCredential())) return
	const { requestOptions } = dataSources.value[index]
	const { prompt } = requestOptions
	await onConversation(prompt)
	uploadUrls.value = []
}

// Each line is a cumulative snapshot. A progress event may end partway through the next line.
function readLatestChatSnapshot(responseText: string) {
	let end = responseText.endsWith('\n') ? responseText.length - 1 : responseText.length
	for (let attempt = 0; attempt < 2 && end > 0; attempt++) {
		const start = responseText.lastIndexOf('\n', end - 1) + 1
		const line = responseText.slice(start, end)
		try {
			return JSON.parse(line)
		} catch {
			if (line.includes('OpenAI timed out waiting for response')) ms.warning('会话超时了、告知管理员吧~~~')
			end = start - 1
		}
	}
}

/* 按钮发送消息 */
async function onConversation(msg?: string) {
	let message = msg || prompt.value
	if (tipText.value && !message.includes(tipText.value))
		message = `${tipText.value}\n${message}`

	if (loading.value) return

	const hasUpload = uploadUrls.value.length > 0
	if ((!message || message.trim() === '') && !hasUpload) return

    // References are handled by backend now
    let actualMessage = message


	controller = new AbortController()
	// 判断上传的是否是图片 如果是图片则拼接图片标签 如果不是则不处理
	// let isImg = false
	// if (uploadUrl.value) {
	// 	const imgReg = /\.(png|jpg|jpeg|gif|webp|svg|bmp|tiff|ico)$/
	// 	isImg = imgReg.test(uploadUrl.value)
	// }

	const fileUrls =
		(activeModelInfo.value?.isMultimodal || activeModelInfo.value?.isArbitraryMultimodal)
			? uploadUrls.value.filter(Boolean)
			: []

	/* 虚拟增加一条用户记录 */
	addGroupChat({
		dateTime: new Date().toLocaleString(),
		text: message, // Display the original message with tag
		inversion: true,
		error: false,
		conversationOptions: null,
		requestOptions: { prompt: actualMessage, options: null, references: props.activeReferences },
        references: props.activeReferences,
		fileContent: fileUrls.length ? fileUrls : undefined,
	})
	// console.log('addGroupChat', dataSources.value)
	scrollToBottom()

	loading.value = true
	prompt.value = ''

	let options: any = {
		groupId: +activeGroupId.value,
		usingNetwork: usingNetwork.value,
		enableTools: activeModelKeyType.value === 1 && (!authStore.userInfo?.km || activeModelInfo.value?.supportsTools !== false),
		thinkingEnabled: supportsReasoning.value && thinkingEnabled.value,
		reasoningEffort: reasoningType.value === 'reasoning_effort' ? reasoningEffort.value : undefined,
		thinkingBudget: ['thinking', 'thinking_config'].includes(reasoningType.value) ? thinkingBudget.value : undefined,
	}
	if (lastContext.value && usingContext.value && !usingNetwork.value) {
		options = { ...lastContext.value, ...options }
	}
	// return console.log('lastContext', lastContext.value, options)

	/* 虚拟增加一条ai记录 */
	addGroupChat({
		dateTime: new Date().toLocaleString(),
		text: 'AI思考中',
		loading: true,
		inversion: false,
		error: false,
		conversationOptions: null,
		requestOptions: { prompt: actualMessage, options: { ...options }, references: props.activeReferences },
	})

	scrollToBottom()
	const requestController = controller
	let animationFrame: number | undefined
	let cacheResText = ''
	let data: any = null
	isStreamIn.value = true
	let userBanance: any = {}
	// Use the selection immediately; persisting the conversation config may still be in flight.
	options.model = modeActive.value || activeConfig.value.modelInfo.model

	if (appDetail.value && appDetail.value.isGpts) {
		const { gptsId } = appDetail.value
		options.model = `gpt-4-gizmo-${gptsId}`
	}
	// return console.log('options', options)
	useGlobalStore.updateIsChatIn(true)
	/* 匀速输出 */
	try {
		const fetchChatAPIOnce = async () => {
			let i = 0
			let shouldContinue = true
			let currentText = ''
			let reasoning = ''
			let reasoningTarget = ''
			let reasoningFrom = 0
			let reasoningStarted = 0
			// Spread each cumulative download update over at most one progress interval.
			// Keep the answer on its own cursor so it never waits for reasoning.
			function advanceReasoning() {
				const remaining = reasoningTarget.length - reasoningFrom
				const elapsed = performance.now() - reasoningStarted
				// Axios reports downloads roughly every 333 ms, even for short batches.
				const fraction = isStreamIn.value ? Math.min(1, elapsed / 320) : 1
				let end = reasoningFrom + Math.max(1, Math.ceil(remaining * fraction))
				if (end < reasoningTarget.length && /[\uD800-\uDBFF]/.test(reasoningTarget[end - 1])) end++
				reasoning = reasoningTarget.slice(0, end)
			}
			function scheduleUpdate() {
				if (shouldContinue && animationFrame === undefined) animationFrame = requestAnimationFrame(update)
			}
			function update() {
				animationFrame = undefined
				if (shouldContinue && !requestController.signal.aborted && requestController === controller) {
					const previousReasoning = reasoning
					if (reasoning !== reasoningTarget) advanceReasoning()
					if (cacheResText && cacheResText[i]) {
						typingStatusEnd.value = false
						/* 如果缓存字数太多则一次全加了 */
						if (cacheResText.length - i > 150) {
							currentText += cacheResText.substring(i, i + 10)
							i += 10
						} else if (cacheResText.length - i > 200) {
							currentText += cacheResText.substring(i)
							i += cacheResText.length - i
						} else {
							currentText += cacheResText[i]
							i++
						}
						updateGroupChat(dataSources.value.length - 1, {
							dateTime: new Date().toLocaleString(),
							text: currentText,
							inversion: false,
							usage: data?.detail?.usage,
							error: false,
							loading: true,
							reasoningContent: reasoning || undefined,
							conversationOptions: {
								conversationId: data?.conversationId,
								parentMessageId: data?.id,
							},
							requestOptions: { prompt: actualMessage, options: { ...options } },
						})
						scrollToBottomIfAtBottom()
					} else if (previousReasoning !== reasoning) {
						updateGroupChatSome(dataSources.value.length - 1, { reasoningContent: reasoning })
						nextTick(scrollToBottomIfAtBottom)
					}
					const curLen = currentText ? currentText.length : 0
					const cacheResLen = cacheResText ? cacheResText.length : 0
					if (!isStreamIn.value && curLen === cacheResLen) {
						typingStatusEnd.value = true
						updateGroupChatSome(dataSources.value.length - 1, {
							loading: false,
							reasoningContent: reasoningTarget || undefined,
							conversationOptions: {
								conversationId: data?.conversationId,
								parentMessageId: data?.id,
							},
							requestOptions: { prompt: actualMessage, options: { ...options } },
						})
						useGlobalStore.updateIsChatIn(false)
						if (Object.keys(userBanance).length)
							authStore.updateUserBanance(userBanance)

						if (
							dataSources.value.length === 2 &&
							!activeGroupInfo?.value?.appId
						) {
							const title =
								dataSources.value[1].text.length > 15
									? dataSources.value[1].text.slice(0, 15)
									: dataSources.value[1].text
							chatStore
								.updateGroupInfo({ groupId: +activeGroupId.value, title })
								.then(() => {
									chatStore.queryMyGroup()
								})
						}
						shouldContinue = false // 结束动画循环
					}

					// Sleep until new data arrives if the displayed text has caught up.
					if (cacheResText.length > currentText.length || reasoning !== reasoningTarget) scheduleUpdate()
				}
			}
			await fetchChatAPIProcess<Chat.ConversationResponse>({
				// 传参
				prompt: actualMessage,
                references: props.activeReferences,
				appId: activeGroupInfo.value ? activeGroupInfo.value.appId : 0,
				options,
				signal: controller.signal,
				file_url: fileUrls.length ? fileUrls : undefined,
				onDownloadProgress: ({ event }) => {
					if (requestController.signal.aborted || requestController !== controller) return
					const { responseText } = event.target
					if (activeModelKeyType.value === 1) {
						const snapshot = readLatestChatSnapshot(responseText)
						if (!snapshot) return
						const reasoningContent = snapshot.reasoning_content || snapshot.reasoningContent || snapshot.reasoning_summary
						data = snapshot
						const index = dataSources.value.length - 1
						const message = dataSources.value[index]
						if (typeof reasoningContent === 'string' && reasoningContent && message && !message.inversion && reasoningTarget !== reasoningContent) {
							reasoningTarget = reasoningContent
							reasoningFrom = reasoning.length
							reasoningStarted = performance.now()
							if (!reasoningTarget.startsWith(reasoning) || reasoningTarget.length - reasoningFrom <= 3) {
								reasoning = reasoningTarget
							} else {
								advanceReasoning()
								scheduleUpdate()
							}
							updateGroupChatSome(index, {
								reasoningContent: reasoning,
								...(message.text === 'AI思考中' ? { text: '' } : {}),
							})
							nextTick(scrollToBottomIfAtBottom)
						}
					}

					/* 处理和百度一样格式的模型消息解析 */
					if ([2, 3].includes(activeModelKeyType.value)) {
						const lines = responseText
							.toString()
							.split('\n')
							.filter((line: string) => line.trim() !== '')

						let cacheResult = '' // 拿到本轮传入的所有字段信息
						let tem: any = {}
						for (const line of lines) {
							try {
								const parseData = JSON.parse(line)
								cacheResult += parseData.result
								tem = parseData
							} catch (error) {
								console.log('Json parse 2 3 type error: ')
							}
						}
						tem.result = cacheResult
						data = tem

					}

					if (activeModelKeyType.value === 1) {
						if (typeof data.text === 'string') cacheResText = data.text
					} else if ([2, 3].includes(activeModelKeyType.value)) {
						cacheResText = data.result
						isStreamIn.value = !data.is_end
					}
					if (data?.userBanance) userBanance = data.userBanance
					if (cacheResText.length > currentText.length) scheduleUpdate()
				},
			})
			isStreamIn.value = false
			scheduleUpdate()
		}
		await fetchChatAPIOnce()
	} catch (error: any) {
		useGlobalStore.updateIsChatIn(false)
		if (animationFrame !== undefined) cancelAnimationFrame(animationFrame)
		typingStatusEnd.value = true
		isStreamIn.value = false
		if (
			error.code === 402 ||
			error?.message.includes('余额不足') ||
			error?.message.includes('免费额度已经使用完毕')
		) {
			if (!isLogin.value) authStore.setLoginDialog(true)
			else if (!authStore.userInfo?.km) useGlobalStore.updateGoodsDialog(true)
		}

		let errorMessage = error?.message ?? t('common.wrong')
		if (errorMessage === 'Request failed with status code 401')
			errorMessage = '非法操作、请先登录后再进行问答使用！'

		if (error?.message.includes('canceled')) {
			updateGroupChatSome(dataSources.value.length - 1, { loading: false })
			scrollToBottomIfAtBottom()
			setTimeout(() => {
				authStore.getUserBalance()
			}, 200)
			return
		}

		const currentChat = dataSources.value[dataSources.value.length - 1]

		if (currentChat?.text && currentChat.text !== '') {
			updateGroupChatSome(dataSources.value.length - 1, {
				text: `${
					currentChat.text === 'AI思考中' ? '' : currentChat.text
				}\n[${errorMessage}]`,
				error: false,
				loading: false,
			})
			return
		}
		updateGroupChat(dataSources.value.length - 1, {
			dateTime: new Date().toLocaleString(),
			text: errorMessage,
			inversion: false,
			error: true,
			loading: false,
			conversationOptions: null,
			requestOptions: { prompt: actualMessage, options: { ...options } },
		})
		scrollToBottomIfAtBottom()
	} finally {
		loading.value = false
		isStreamIn.value = false
	}
}

/* 处理三方对接跳转 */
async function otherLoginByToken(token: string) {
	authStore.setToken(token)
	router.replace({ name: 'Chat', query: {} })
	ms.success('账户登录成功、开始体验吧！')
	authStore.getUserInfo()
}

/* 支付回调处理 */
function handleRefresh() {
	if (tradeStatus.value.toLowerCase().includes('success')) {
		ms.success('感谢你的购买、祝您使用愉快~', { duration: 5000 })
		authStore.getUserInfo()
		router.replace({ name: 'Chat', query: {} })
	} else {
		ms.error('您还没有购买成功哦~')
	}
}

/* 导出 */
function handleExport() {
	if (loading.value) return

	const d = dialog.warning({
		title: t('chat.exportImage'),
		content: t('chat.exportImageConfirm'),
		positiveText: t('common.yes'),
		negativeText: t('common.no'),
		onPositiveClick: async () => {
			try {
				d.loading = true
				const ele = document.getElementById('image-wrapper')
				const canvas = await html2canvas(ele as HTMLDivElement, {
					useCORS: true,
				})
				const imgUrl = canvas.toDataURL('image/png')
				const tempLink = document.createElement('a')
				tempLink.style.display = 'none'
				tempLink.href = imgUrl
				tempLink.setAttribute('download', 'chat-shot.png')
				if (typeof tempLink.download === 'undefined')
					tempLink.setAttribute('target', '_blank')

				document.body.appendChild(tempLink)
				tempLink.click()
				document.body.removeChild(tempLink)
				window.URL.revokeObjectURL(imgUrl)
				d.loading = false
				ms.success(t('chat.exportSuccess'))
				Promise.resolve()
			} catch (error: any) {
				ms.error(t('chat.exportFailed'))
			} finally {
				d.loading = false
			}
		},
	})
}
const modelName = computed(() => {
	const selected = modeMapsOpt.value.find((item: any) => item.value === modeActive.value)
	return selected?.childInfo?.modelName || selected?.label || chatStore.activeConfig?.modelInfo?.modelName
})
/* 删除 */
function handleDelete({ chatId }: Chat.Chat) {
	if (loading.value) return

	dialog.warning({
		title: t('chat.deleteMessage'),
		content: t('chat.deleteMessageConfirm'),
		positiveText: t('common.yes'),
		negativeText: t('common.no'),
		onPositiveClick: () => {
			chatStore.deleteChatById(chatId)
		},
	})
}

function handleClear() {
	if (loading.value) return

	dialog.warning({
		title: t('chat.clearChat'),
		content: t('chat.clearChatConfirm'),
		positiveText: t('common.yes'),
		negativeText: t('common.no'),
		onPositiveClick: async () => {
			await chatStore.clearChatByGroupId()
			ms.success('删除当前页面对话完成')
		},
	})
}

function handleEnter(event: KeyboardEvent) {
	handleSubmit()
}

function handleStop() {
	if (loading.value) {
		controller.abort()
		loading.value = false
		isStreamIn.value = false
		typingStatusEnd.value = true
	}
}

// const placeholder = computed(() => {
// 	if (isMobile.value) return t('chat.placeholderMobile')
// 	return t('chat.placeholder')
// })

const buttonDisabled = computed(() => {
	// console.log(
	// 	"buttonDisabled",
	// 	loading.value,
	// 	!prompt.value,
	// 	prompt.value.trim() === "",
	// 	!typingStatusEnd.value
	// );

	return (
		loading.value ||
		!prompt.value ||
		prompt.value.trim() === '' ||
		!typingStatusEnd.value
	)
})

// function getTipsRefHeight() {
// 	if (tipsRef.value)
// 		tipsHeight.value = `${tipsRef.value.getBoundingClientRect()?.height}px`
// }

// function onInputeTip() {
// 	tipsHeight.value = 'auto'
// 	if (!tipText.value) tipsHeight.value = 0

// 	nextTick(() => getTipsRefHeight())
// }

onMounted(async () => {
	chatStore.queryChatPre()

	if (token.value) otherLoginByToken(token.value)

	if (tradeStatus.value) handleRefresh()

	nextTick(async () => {
		await chatStore.queryActiveChatLogList()
		scrollToBottom()
		if (inputRef.value && !isMobile.value) inputRef.value?.focus()
		await queryModelsList()
	})
})
const darkMode = computed(() => appStore.theme === 'dark')

let modelTypeListCache: any = ref([])
// const activeGroupAppId = computed(() => chatStore.activeGroupAppId)
// interface ModelType {
// 	label: string
// 	val: number
// }

const modelTypes = ref<Tp.ModelListRspType['modelTypeList']>([])
/* 应用只可以使用openai模型 */
// const modeOptions = computed(() => {
// 	const data = !activeGroupAppId.value
// 		? modelTypeListCache
// 		: modelTypeListCache.filter((item: any) => Number(item.val) === 1)
// 	console.log('modeOpt', data.value)

// 	return Array.isArray(data)
// 		? data.map((item: any) => {
// 				const { label, val } = item
// 				return {
// 					label,
// 					value: val,
// 					children: modelMapsCache[val].map((item: any) => {
// 						const { model, modelName } = item
// 						return {
// 							label: modelName,
// 							value: `${val}----${model}`,
// 						}
// 					}),
// 				}
// 		  })
// 		: []
// })
const modeMapsOpt = ref<Tp.ModelLabelInfo[]>([])
const modeActive = ref('')

async function ensureSelectedModelCredential() {
	const selected = modeMapsOpt.value.find((item: any) => item.value === modeActive.value)
	if (!selected?.childInfo?.requiresCustomCredential) return true
	if (!isLogin.value) {
		authStore.setLoginDialog(true)
		return false
	}
	try {
		const [customResponse, modelsellResponse] = await Promise.all([
			fetchCustomChatCredential(),
			fetchModelsellCredential(),
		])
		const customStatus = customResponse.data
		const modelsellStatus = modelsellResponse.data
		customChatCredentialReady.value = Boolean(
			(customStatus.enabled && customStatus.hasApiKey && customStatus.baseUrl) ||
			(modelsellStatus.executionMode === 'modelsell_key' && modelsellStatus.hasApiKey) ||
			modelsellStatus.executionMode === 'platform_subscription'
		)
	} catch {
		customChatCredentialReady.value = false
	}
	if (customChatCredentialReady.value) return true
	showCustomApiSetup.value = true
	ms.warning('当前模型需要先配置并启用自定义 API')
	return false
}

function handleCustomChatCredentialSaved(status: CustomChatCredentialStatus) {
	customChatCredentialReady.value = Boolean(status.enabled && status.hasApiKey && status.baseUrl)
	if (customChatCredentialReady.value) showCustomApiSetup.value = false
}

function syncActiveModelSelection() {
	const configuredModel = String(activeConfig.value?.modelInfo?.model || '')
	const configuredOption = modeMapsOpt.value.find((item: any) => item.value === configuredModel)
	const firstModel = modeMapsOpt.value.find((item: any) => item.label && !item.disabled)
	modeActive.value = String(configuredOption?.value || firstModel?.value || configuredModel)
}

watch(activeGroupId, syncActiveModelSelection)

// 渲染label
// const renderLabel = renderModeLabel

async function queryModelsList() {
	try {
		const res = await fetchQueryModelsListAPI()
		const { modelMaps, modelTypeList } = res.data
		// console.log('queryModelsList res.data:', res.data)
		// console.log('modelMaps:', modelMaps)
		// console.log('modelTypeList:', modelTypeList)

		modelMapsCache.value = modelMaps
		modelTypeListCache.value = modelTypeList

		// modeMapsOpt.value = modeLists
		modeMapsOpt.value = clearUpAllModeData(res.data)
		syncActiveModelSelection()
		// console.log('clearUpAllModeData result:', modeMapsOpt.value)
		// console.log('modeMapsOpt.length:', modeMapsOpt.value.length)

		// options.value = modelTypeList.map((item: any) => {
		// 	const { label, val } = item
		// 	return {
		// 		label,
		// 		value: val,
		// 		children: modelMaps[val].map((item: any) => {
		// 			const { model, modelName } = item
		// 			return {
		// 				label: modelName,
		// 				value: `${val}----${model}`
		// 			}
		// 		})
		// 	}
		// })
		modelTypes.value = modelTypeList
		// console.log('modelTypeList', res.data)

		// const typeValue = modelTypes.value[0].val
		/* 设置默认为第一项 使用 ---- 分割  前面是 模型类型 后面是模型的名称  */
		// model.value = `${modelTypes.value[0].val}----${modelMaps[typeValue][0].model}`
	} catch (error) {
		console.log('error: ', error)
	}
}
/* 获取模型名称 */
function getModelDetailInfo(type: any, model: any) {
	// console.log('getModelDetailInfo', modelMapsCache.value, type, model)
	return modelMapsCache.value[type].find((item: any) => item.model === model)
}
/* 获取模型的单项信息 */
function getModelTypeInfo(type: any) {
	return modelTypeListCache.value.find((item: any) => item.val === type)
}
const formState = reactive({
	title: '',
})
/* 当前的对话组id */
const chatGroupId = computed(() => chatStore.active)
watch(chatGroupId, () => {
	const info = chatStore.getChatByGroupInfo() as any
	if (info) {
		formState.title = info.title
	}
})
async function updateGroupInfo(params: any) {
	const { uuid, title } = params
	params.isEdit = false
	await chatStore.updateGroupInfo({ groupId: uuid, title })
	await chatStore.queryMyGroup()
}
const changeAppId = async (appId: number) => {
	const o = {
		updateAppId: appId,
		groupId: activeGroupId.value,
	}
	await chatStore.updateGroupInfo(o)
	await chatStore.queryMyGroup()
	ms.success('修改当前对话组应用成功！')
}
const upModeCall = async (val: string) => {
	const find = modeMapsOpt.value.find((item: any) => item.value == val)
	if (!find) return
	// Update before awaiting the group-config request so a quick send uses this model.
	modeActive.value = val
	if (!find) return
	const { parentInfo, childInfo } = find
	const { maxModelTokens, maxResponseTokens, systemMessage, topN, rounds } =
		activeConfig.value.modelInfo
	if (!parentInfo || !childInfo)
		return console.log('parentInfo childInfo没找到')
	const { val: type } = parentInfo
	const selectModelInfo = getModelDetailInfo(type, val)
	const { modelName, deductType, deduct, maxRounds } = selectModelInfo
	const { isMultimodal } = childInfo
	const config = {
		modelInfo: {
			keyType: type,
			modelName,
			model: val,
			maxModelTokens: maxModelTokens,
			maxResponseTokens: maxResponseTokens,
			systemMessage: systemMessage,
			topN: topN,
			deductType,
			deduct,
			maxRounds,
			rounds: rounds,
			isMultimodal,
		},
		modelTypeInfo: getModelTypeInfo(type),
	}
	const params = {
		groupId: chatGroupId.value,
		config: JSON.stringify(config),
	}
	const findItem = dataSources.value.find(
		(item: any) => item.uuid === chatGroupId.value
	) as any
	if (findItem) {
		findItem.title = formState.title
		await updateGroupInfo(findItem)
	}

	try {
		loading.value = true
		await fetchUpdateGroupAPI(params)
		loading.value = false
		ms.success('修改当前对话组自定义模型配置成功！')
		await chatStore.queryMyGroup()
		useGlobalStore.updateModelDialog(false)
	} catch (error) {
		loading.value = false
	}
}
// uploadUrls defined above

function appendPrompt(text: string) {
    prompt.value += text
}

defineExpose({ appendPrompt })

onUnmounted(() => {
	if (loading.value) controller.abort()
})
</script>

<template>
	<div class="chat-conversation h-full flex flex-col">
		<HeaderComponent
			:using-context="usingContext"
			:dark-mode="darkMode"
			:is-embedded="isEmbedded"
			@export="handleExport"
			@toggle-using-context="toggleUsingContext"
			@clear="handleClear"
			@scroll-btn="handleScrollBtm"
			@toggle-history="emit('toggleHistory')"
			@new-chat="handleNewChat"
            @close="emit('close')" />
		<main class="chat-conversation__main flex-1 overflow-hidden w-full">
			<div
				id="scrollRef"
				:ref="scroll.scrollRef"
				class="relative overflow-hidden overflow-y-auto scroll-smooth h-full">
				<div
					id="image-wrapper"
					class="chat-thread w-full m-auto h-full"
					:class="[isMobile ? 'p-2' : 'p-4']">
					<!-- 非应用欢迎 -->
					<div v-if="!dataSources.length && !activeAppId">
						<div
							class="flex justify-center items-center text-center"
							:class="[isMobile ? 'h-full' : 'h-4/5 ']">
							<AiBotComponent @prompt="handlePrompt" />
						</div>
					</div>
					<!-- 应用欢迎 -->
					<div v-if="!dataSources.length && activeAppId">
						<div class="flex justify-center items-center">
							<AppTips
								:app-info="appDetail"
								@prompt="handlePrompt" />
						</div>
					</div>
					<!-- 聊天信息 -->
					<div
						v-if="dataSources.length"
						class="">
						<div>
							<Message
								v-for="(item, index) of dataSources"
								:info="item"
								:key="item.chatId"
								:date-time="item.dateTime"
								:text="item.text"
								:inversion="item.inversion"
								:error="item.error"
								:loading="item.loading"
								@regenerate="handleRegenerate(index)"
								@delete="handleDelete(item)"
                            />
							<div class="sticky bottom-0 left-0 flex justify-center">
								<NButton
									v-if="loading"
									@click="handleStop">
									<template #icon>
										<SvgIcon icon="ri:stop-circle-line" />
									</template>
									停止输出
								</NButton>
							</div>
							<div
								ref="bottomContainer"
								class="bottom" />
						</div>
					</div>
				</div>
			</div>
		</main>
		<!-- 输入框 -->
		<chatInputComp
			:activeModelInfo="activeModelInfo"
			:thinking-enabled="thinkingEnabled"
			:reasoning-effort="reasoningEffort"
			:thinking-budget="thinkingBudget"
			@update:thinking-enabled="thinkingEnabled = $event"
			@update:reasoning-effort="reasoningEffort = $event"
			@update:thinking-budget="thinkingBudget = $event"
			v-model:is-column="isColumn"
			v-model:prompt="prompt"
			v-model:uploadUrls="uploadUrls"
			:app-detail="appDetail"
			:is-multimodal="isMultimodal"
			:modelName="modelName"
			:modelKey="modeActive"
			:button-disabled="buttonDisabled"
			:is-generating="loading || !typingStatusEnd"
			:mode-maps-opt="modeMapsOpt"
			:activeAppId="activeAppId"
            :extra-mention-list="extraMentionList"
            :reference-word-count="referenceWordCount"
            :active-references="activeReferences"
            :reference-data="referenceData"
			@handleSubmit="handleSubmit"
			@handleEnter="handleEnter"
			@upModeCall="upModeCall"
			@changeAppId="changeAppId"
            @handle-mention-select="emit('handleMentionSelect', $event)"
            @handle-reference-confirm="emit('handleReferenceConfirm', $event)"
            @remove-reference="emit('removeReference', $event)"
        />
		<NModal
			v-model:show="showCustomApiSetup"
			preset="card"
			title="配置自定义对话 API"
			:auto-focus="false"
			style="width: 95%; max-width: 640px"
		>
			<CustomChatApi @saved="handleCustomChatCredentialSaved" />
		</NModal>
		<!-- <div
			v-if="isSetBeian && !isMobile"
			class="w-full flex justify-center items-center  text-xs text-[#aeaeae]">
			<Copyright class="h-[35px]" />
		</div> -->
	</div>
</template>
<style lang="less">
.n-popselect-menu {
	min-height: 600px;

	/* adjust this value to your needs */
	.n-scrollbar {
		min-height: 600px !important;
	}
}

.n-base-select-menu .n-base-select-option.n-base-select-option--show-checkmark {
	padding-right: 12px;
}

.n-base-select-menu .n-base-select-option.n-base-select-option--selected {
	background-color: var(--n-option-color-pending);
}

.n-base-select-menu .n-base-select-option .n-base-select-option__content {
	width: calc(100%);
}

.n-base-select-option__check {
	display: none;
}

@media screen and (max-width: 768px) {
	.n-popselect-menu {
		min-height: 400px;
		max-width: 350px;

		/* adjust this value to your needs */
		.n-scrollbar {
			min-height: 400px !important;
		}
	}
}
</style>
