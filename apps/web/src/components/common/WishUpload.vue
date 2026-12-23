<script setup lang="ts">
import { NUpload, UploadFileInfo, UploadInst, useMessage } from 'naive-ui'
import type { ListType } from 'naive-ui/es/upload/src/interface'
import type { UploadCustomRequestOptions } from 'naive-ui'
import { uploadFileDirect } from '@/api/directUpload'
import { previewMediaUrl } from '@/utils/previewMediaUrl'

const uploadRef = ref<UploadInst>()
const props = withDefaults(
	defineProps<{
		max?: number
		listType?: ListType
		msg?: string
		customStyle?: boolean
		showUpload?: boolean
		fileSize?: number
		astrictTypes?: string[]
		accept?: string
		isBase64Img?: boolean
		isBase64File?: boolean
	}>(),
	{
		max: 1,
		listType: 'image-card',
		msg: '',
		customStyle: false,
		showUpload: true,
		fileSize: 5,
		astrictTypes: () => ['image/png', 'image/jpg', 'image/jpeg', 'image/bmp'],
		accept: undefined,
		isBase64Img: false,
		isBase64File: false,
	}
)

const astrictMsg = computed(() => {
	if (!props.astrictTypes.length) return ''
	const arr = props.astrictTypes.map((item) => {
		if (item.endsWith('/*')) return item.replace('/*', '')
		if (item.includes('/')) return item.split('/')[1]
		return item
	})
	return arr.join('/')
})

const resolvedAccept = computed(() => {
	if (props.accept) return props.accept
	if (!props.astrictTypes.length) return undefined
	return props.astrictTypes.join(',')
})

const ms = useMessage()
const useBase64 = computed(() => props.isBase64Img || props.isBase64File)
const urlList = defineModel('urlList', {
	type: Array as PropType<string[]>,
	default: () => [],
})
const url = defineModel('url', {
	type: String,
	default: '',
})

const defaultFileList = ref<UploadFileInfo[]>([])
let updatingUrlListFromUpload = false

// NUpload uses url for the full preview and thumbnailUrl for the card.
// Keep the original URL in fullPath for reference matching and submission.
function fileUrls(source: string) {
	const preview = previewMediaUrl(source) || source
	return { fullPath: source, url: preview, thumbnailUrl: preview }
}

function createFinishedFile(url: string, index: number): UploadFileInfo {
	const existing = defaultFileList.value.find(item => (item.fullPath || item.url) === url)
	return {
		...(existing || { id: `remote-image-${index}-${url}`, name: url }),
		...fileUrls(url),
		status: 'finished',
	}
}

watch(() => [...urlList.value], (urls) => {
	if (updatingUrlListFromUpload) return
	const normalizedUrls = urls.filter(Boolean)
	const displayedUrls = defaultFileList.value
		.map(item => item.fullPath || item.url || '')
		.filter(Boolean)
	if (
		normalizedUrls.length === displayedUrls.length
		&& normalizedUrls.every((item, index) => item === displayedUrls[index])
	) return
	defaultFileList.value = normalizedUrls.map(createFinishedFile)
}, { immediate: true })

watch(url, (value, previous) => {
	if (!value && previous) urlList.value = []
})
watchEffect(() => {
	const urls = urlList.value.filter(Boolean)
	const href = urls[urls.length - 1]
	url.value = href ? href : ''
})
watchEffect(() => {
	if (props.max == 1 && !url.value) {
		defaultFileList.value = []
		urlList.value = []
	}
})

/* 文件列表改变 */
async function handleUpdateFileList(val: UploadFileInfo[]) {
	const nextList = props.max === 1 && val.length > 1 ? [val[val.length - 1]] : val
	defaultFileList.value = nextList

	const arr: string[] = []
	if (useBase64.value) {
		for (const iterator of nextList) {
			const { file } = iterator
			if (!file) continue
			const base64 = await new Promise<string>((resolve) => {
				const reader = new FileReader()
				reader.onload = (e) => {
					resolve(e.target?.result as string)
				}
				reader.readAsDataURL(file)
			})
			arr.push(base64)
		}
	} else {
		for (const item of nextList) {
			if (item.url) arr.push(item.fullPath || item.url)
		}
	}
	updatingUrlListFromUpload = true
	urlList.value = arr
	await nextTick()
	updatingUrlListFromUpload = false
}

async function handleBeforeUpload(options: {
	file: UploadFileInfo
	fileList: UploadFileInfo[]
}): Promise<boolean> {
	const file = options.file.file
	if (!file) return false
	const mimeType = file.type || ''
	const accepted = !props.astrictTypes.length || props.astrictTypes.some(item =>
		item === mimeType || (item.endsWith('/*') && mimeType.startsWith(item.replace('/*', '/')))
	)
	if (!accepted) {
		ms.error(`只能上传${astrictMsg.value}格式!`)
		return false
	}
	if (file.size > props.fileSize * 1024 * 1024) {
		ms.error(`大小不能超过${props.fileSize}MB`)
		return false
	}
	return true
}
const handleFinish = ({
	file,
	event,
}: {
	file: UploadFileInfo
	event?: any
}) => {
	if (event && event.target && event.target.response) {
		let url = JSON.parse(event.target.response).data as string
		const https = 'https://'
		if (url.replace(https, '').includes(https)) {
			url = url.replace(https, '')
		}
		const http = 'http://'
		if (url.includes(http) && url.replace(http, '').includes(http)) {
			url = url.replace(http, '')
		}
		Object.assign(file, fileUrls(url))
	}
	ms.success('上传成功')
	return file
}
async function handleCustomRequest(options: UploadCustomRequestOptions) {
  const rawFile = options.file.file
  if (!rawFile) return options.onError()
  try {
    const response = await uploadFileDirect(rawFile, {
      onProgress: percent => options.onProgress({ percent }),
    })
    Object.assign(options.file, fileUrls(response.data))
    options.onFinish()
  } catch {
    options.onError()
  }
}
const uploadFn = () => {
	defaultFileList.value = []
	uploadRef.value?.openOpenFileDialog()
}
const removeUrl = () => {
	urlList.value = []
	ms.success('删除成功')
}
const onTriggerClick = (handleClick: () => void) => {
	if (props.max === 1) {
		defaultFileList.value = []
		urlList.value = []
	}
	handleClick()
}
</script>
<template>
	<div
		v-show="!customStyle"
		class="flex w-full h-full">
	<NUpload
			ref="uploadRef"
			multiple
			:on-before-upload="handleBeforeUpload"
			:on-update:file-list="handleUpdateFileList"
			:max="props.max || 1"
			:custom-request="useBase64 ? undefined : handleCustomRequest"
			:default-file-list="defaultFileList"
			:list-type="customStyle ? 'text' : listType || 'image-card'"
			:accept="resolvedAccept"
			@finish="handleFinish"
			:abstract="customStyle || listType === 'text'"
			:file-list="defaultFileList">
			<div
				class="flex flex-col items-center gap-2 text-[#7B7D80]"
				v-if="listType != 'text' && !customStyle">
				<SvgIcon
					class="text-[25px]"
					icon="tabler:cloud-upload" />
				<div v-if="msg">{{ msg }}</div>
			</div>
			<n-upload-trigger
				v-if="listType == 'text' || customStyle"
				#="{ handleClick }"
				abstract>
				<div
					@click="onTriggerClick(handleClick)"
					class="w-full h-full">
					<slot></slot>
				</div>
			</n-upload-trigger>
		</NUpload>
	</div>
	<div
		class="h-full w-full"
		v-if="showUpload && customStyle"
		@click="uploadFn">
		<slot name="content"></slot>
	</div>
	<div
		class="h-full w-full relative group"
		v-if="!showUpload && customStyle">
		<slot name="priview"></slot>
		<SvgIcon
			@click.stop="removeUrl"
			class="opacity-0 group-hover:opacity-100 transition-all duration-300 ease-linear absolute text-[50px] left-1/2 top-1/2 transform -translate-x-1/2 -translate-y-1/2 text-[--primaryColor]"
			icon="mingcute:delete-2-line" />
	</div>
</template>
<style scoped lang="less">
/*  */
</style>
