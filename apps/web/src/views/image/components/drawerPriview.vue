<script setup lang="ts">
import { computed } from 'vue'
import { useAuthStore } from '@/store'
import { modelDisplayName } from '@/utils/modelDisplayName'
import {
	getSeedInfo,
	getDrawImg,
	getFileInfo,
	getPromptRender,
	getPromptOptionsRender,
} from '../common/drawDataDospe'
import WishDrawCardLayout from '@/components/common/WishDrawCardLayout.vue'
import { useRouter } from 'vue-router'
import { copyText } from '@/utils/format'
import { useMessage } from 'naive-ui'
import { previewMediaUrl } from '@/utils/previewMediaUrl'

const message = useMessage()
const router = useRouter()

const show = defineModel('show', { type: Boolean })

const emits = defineEmits<{
	(e: 'delTask', item: Tp.DrawImgInfo): any
	(e: 'parseOptions', promptEn: string): any
	(e: 'getImgSeed', id: string): any
}>()
const props = withDefaults(
	defineProps<{
		list: Tp.DrawImgInfo[]
		showSeed?: boolean
		item?: Tp.DrawImgInfo | null
		showDel?: boolean
		emitOptions?: boolean
	}>(),
	{}
)
const item = computed(() =>
	props.list.find(entry => entry.id === props.item?.id) ?? props.item
)
const auth = useAuthStore()
const modelLabel = computed(() => {
  const id = item.value?.model
  const model = auth.userInfo?.km?.models?.find(row => row.type === 'image' && (row.id === id || row.localModel === id))
  return modelDisplayName(id, model?.name)
})
const imgSeedInfo = computed(() => item.value && getSeedInfo(item.value) || undefined)
const fileInfo = computed(() => item.value && getFileInfo(item.value))
const fileImg = computed(() => {
	const info = item.value
	if (!info) {
		return ''
	}
	const drawImg = fileInfo.value ? getDrawImg(fileInfo.value) : ''
	const sdTaskImg = info.imgUrl
	return drawImg || sdTaskImg
})

// 处理多张图片
const imageUrls = computed(() => {
	const info = item.value
	if (!info) {
		return []
	}

	// 优先使用后端返回的imageUrls数组
	if (info.imageUrls && Array.isArray(info.imageUrls) && info.imageUrls.length > 0) {
		return info.imageUrls.map(item => item.url).filter(url => url)
	}

	// 兼容旧格式，使用fileImg
	if (fileImg.value) {
		return [fileImg.value]
	}

	return []
})

// 当前显示的图片索引
const currentImageIndex = ref(0)

// 当前显示的图片
const currentImage = computed(() => {
	return previewMediaUrl(imageUrls.value[currentImageIndex.value] || fileImg.value) ?? ''
})

// 是否有多张图片
const hasMultipleImages = computed(() => {
	return imageUrls.value.length > 1
})

// 切换到下一张图片
const nextImage = () => {
	if (hasMultipleImages.value) {
		currentImageIndex.value = (currentImageIndex.value + 1) % imageUrls.value.length
	}
}

// 切换到上一张图片
const prevImage = () => {
	if (hasMultipleImages.value) {
		currentImageIndex.value = currentImageIndex.value === 0 ? imageUrls.value.length - 1 : currentImageIndex.value - 1
	}
}

// 监听item变化，重置图片索引
watch(() => item.value?.id, () => {
	currentImageIndex.value = 0
})
const propmptRender = computed(() => {
	const info = item.value
	if (!info) {
		return ''
	}
	const prompt = imgSeedInfo.value && getPromptRender(imgSeedInfo.value)
	const sdPrompt = info.prompt
	return sdPrompt || prompt
})
const OptionsRender = computed(() => getPromptOptionsRender(imgSeedInfo.value))

const copDStr = (str: string) => {
	copyText({ text: str })
	message.success('已复制到剪贴板')
}
const delTask = () => {
	item.value && emits('delTask', item.value)
}
const cvOptions = () => {
	if (!imgSeedInfo.value) return
	if (props.emitOptions) {
		const { promptEn } = imgSeedInfo.value
		emits('parseOptions', promptEn)
		show.value = false
	} else {
		router.push({
			path: '/image',
			query: {
				promptEn: imgSeedInfo.value.promptEn,
			},
		})
	}
}
</script>
<template>
	<WishDrawCardLayout
		v-model:show="show"
		:item="item"
		@del-task="delTask">
		<template #content>
			<div class="flex  justify-center items-center w-full" v-if="item?.failedReason">
				{{ item?.failedReason }}
			</div>

			<div class="flex h-full items-center justify-center relative">
				<n-image
					object-fit="contain"
					v-if="currentImage"
					:src="currentImage"
					alt="" />

				<!-- 多图片导航控件 -->
				<div v-if="hasMultipleImages" class="absolute inset-0 flex items-center justify-between px-4 pointer-events-none">
					<n-button
						@click="prevImage"
						class="pointer-events-auto"
						circle
						size="large"
						type="primary">
						<SvgIcon icon="mingcute:left-line" class="text-[18px]" />
					</n-button>
					<n-button
						@click="nextImage"
						class="pointer-events-auto"
						circle
						size="large"
						type="primary">
						<SvgIcon icon="mingcute:right-line" class="text-[18px]" />
					</n-button>
				</div>

				<!-- 图片指示器 -->
				<div v-if="hasMultipleImages" class="absolute bottom-4 left-1/2 transform -translate-x-1/2 bg-black bg-opacity-60 text-white text-sm px-3 py-1 rounded">
					{{ currentImageIndex + 1 }} / {{ imageUrls.length }}
				</div>
			</div>
			<slot name="downloadClose" :current-image="currentImage" :url="currentImage" />
		</template>
		<template #rightSlider>
			<div class="flex flex-col space-y-[15px] p-[10px] w-full">
				<div class="flex flex-col">
						<span class="font-bold">操作图片</span>
						<WishDrivider />
				</div>
			</div>

			<div
				class="flex flex-col space-y-[15px] p-[10px] w-full"
				v-if="propmptRender">
				<slot name="topRight" />
				<blockquote
					class="w-full overflow-hidden flex-col flex space-y-[25px] px-[10px] py-[10px]"
					v-if="!Array.isArray(propmptRender)">
					<div class="flex flex-col space-y-[10px]">
						<span class="text-[#757B86] font-bold">翻译描述</span>
						<span>{{ OptionsRender.desc || item?.prompt }}</span>
					</div>
					<div
						class="flex flex-col space-y-[10px]"
						v-if="item?.chinese_prompt ">
						<span class="text-[#757B86] font-bold">创意描述</span>
						<span>{{ item?.chinese_prompt }}</span>
						<WishDrivider />
					</div>
					<!-- chinese_prompt -->
					<div class="flex flex-col">
						<div class="w-full flex justify-between">
							<span class="text-[#757B86] font-bold">创意参数</span>
							<span class="w-[150px] text-right">{{
								OptionsRender.options
							}}</span>
						</div>
					</div>
					<slot name="rightSlider"></slot>

					<div class="flex flex-col">
						<n-button
							secondary
							@click="cvOptions"
							>复用参数</n-button
						>
					</div>
				</blockquote>
				<span
					v-else
					class="flex flex-col space-y-[10px]">
					<span
						class="flex flex-col"
						v-for="(str, i) in propmptRender"
						:key="i">
						<span>
							{{ str }}
						</span>
						<n-button
							@click="copDStr(str)"
							secondary
							>复制描述</n-button
						>
					</span>
				</span>

			</div>
			<div class="w-full flex justify-between px-5 mt-4">
				<span class="text-[#757B86] font-bold">模型来自</span>
				<span>{{ modelLabel }}</span>
			</div>
			<div class="w-full flex justify-between px-5 mt-4">
				<span class="text-[#757B86] font-bold">创建时间</span>
				<span>{{ item?.createdAt }}</span>
			</div>
		</template>
		<template #blurBg>
		<div class="w-full h-full"><img class="w-full h-full" :src="currentImage" alt=""></div>
		</template>
	</WishDrawCardLayout>
</template>
<style scoped lang="less">
//
</style>
