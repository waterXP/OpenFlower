<script setup lang="ts">
import { modelDisplayName } from '@/utils/modelDisplayName'
import { useBasicLayout } from '@/hooks/useBasicLayout'
const { isMobile } = useBasicLayout()
import { useIsDark } from '@/hooks/useIsDark'
import WishContrastImg from './WishContrastImg.vue'
import { downloadFileSimple } from '@/utils/wishCommon'
import { previewMediaUrl } from '@/utils/previewMediaUrl'

const isDrak = useIsDark()
withDefaults(
	defineProps<{
		progress?: number
		showTopRight?: boolean
		isError?: boolean
		isSuccess?: boolean
		isLoading?: boolean
		imgSrc?: string | null
		mosaic?: boolean
		priveiwImg?: string
		downloadUrl?: string
		failedReason?: string
		mode?:string
		// 修复后的图片
		fixedImgSrc?: string
		// 多图片数组
		imageUrls?: string[]

		delBtn?: boolean
		downBtn?: boolean

		priview?: boolean
		isDraw?:boolean
	}>(),
	{
		priview: true,
		isDraw:false
	}
)


const setOssImgUrl =  (ossImgUrl: string) => {
    if (/(?:\.gif|\.svg)(?:[?#]|$)/i.test(ossImgUrl) || /^data:image\/(?:gif|svg\+xml)/i.test(ossImgUrl)) return ossImgUrl;
    const processParam = "x-oss-process=image/resize,h_500,m_fill";

    // 只在符合条件的情况下处理
    if (ossImgUrl.includes('img.aiggc.com') || ossImgUrl.includes('mjcdn.googlec.cc')) {
        if (ossImgUrl.includes('?')) {
            return `${ossImgUrl}&${processParam}`;
        } else {
            return `${ossImgUrl}?${processParam}`;
        }
    }

    // 如果不符合条件，直接返回原始 URL
    return ossImgUrl;
}

const $emits = defineEmits<{
	(e: 'delTask'): any
	(e: 'touchImg'): any
}>()

const isHovered = ref(false)
</script>
<template>
	<div class="w-full h-[330px]" @mouseenter="isHovered = true" @mouseleave="isHovered = false">
		<div
			class="w-full relative h-full bg-[white] dark:bg-[#353944] primaryRadius"
			:class="`${isMobile ? 'p-[0px]' : 'p-[0px]'}`">
			<div class="w-full flex flex-col gap-1">
				<div  v-show="isHovered"  class="flex justify-between flex-wrap h-[34px] absolute z-10 top-[10px] left-[10px]">

					<div v-if="$props.isDraw" class="flex  bg-[#F4F5F5] dark:bg-[#353944] items-center justify-center primaryRadius px-[8px] ">
						模型来自 <span>{{ modelDisplayName(mode) }}</span>
					 </div>
					<div
						v-if="showTopRight"
						class="flex bg-[#F4F5F5] dark:bg-[#353944] items-center justify-center primaryRadius px-[8px]">

						<slot name="topRightContent" />
					</div>
				</div>
				<div
					class="imgBox flex text-[black] justify-center items-center flex-col relative">
					<div
					class="relative flex justify-center items-center w-full h-[330px]">
					<!-- 多图片平铺展示 -->
					<div v-if="imageUrls && imageUrls.length > 1" class="absolute inset-0 grid grid-cols-2 gap-[2px]">
						<div v-for="(url, index) in imageUrls.slice(0, 4)" :key="index"
							 class="group/image relative overflow-hidden">
							<img :src="previewMediaUrl(setOssImgUrl(url))"
								 class="w-full h-full object-cover cursor-pointer hover:scale-105 transition-transform duration-200"
								 @click="$emits('touchImg')"
								 draggable="false" />
							<slot name="imageAction" :url="url" :index="index" />
						</div>
					</div>
					<!-- 额外内容插槽 -->
					<slot name="extraContent" />
					<!-- loading盒子 -->
						<div
							class="flex flex-col justify-center items-center dark:text-[#fff] space-y-[20px] absolute left-1/2 top-1/2 transform -translate-x-1/2 -translate-y-1/2 w-full h-full"
							v-if="isLoading">
							<slot name="loading">
								<SvgIcon
									v-if="!priveiwImg"
									icon="svg-spinners:blocks-shuffle-2"
									class="text-[60px]" />
								<img
									class="h-[calc(100%-70px)]"
									v-if="priveiwImg"
									:src="previewMediaUrl(priveiwImg)"
									draggable="false"
									alt="" />
								<span
									class="h-[10px]"
									v-if="progress"
									>生成图片进度: {{ progress }}%</span
								>
							</slot>
						</div>
						<!-- 失败盒子 -->
						<errorSvg
							v-if="isError"
							:size="200"
							@click="$emits('touchImg')"
							class="cursor-pointer"
							:msg="failedReason" />
						<!-- 对比盒子 -->
						<WishContrastImg
							v-if="fixedImgSrc"
							:after-img="imgSrc"
							:before-img="fixedImgSrc" />
						<!-- 展示图片-->
						<div
							v-if="isSuccess && !(imageUrls && imageUrls.length > 1)"
							class="group/image relative h-full w-full"
						>
							<slot name="content">
								<n-image
									class="w-full h-[330px]"
									v-if="imgSrc && !fixedImgSrc"
									:img-props="{ style: { width: '100%' } }"
									:preview-disabled="!priview"
									@click="$emits('touchImg')"
									:style="[
										mosaic && {
										backgroundImage: `linear-gradient(45deg,${
											isDrak ? '#1C1E24' : '#fff'
										} 25%,transparent 0),linear-gradient(45deg,transparent 75%,${
											isDrak ? '#1C1E24' : '#fff'
										} 0),linear-gradient(45deg,${
											isDrak ? '#1C1E24' : '#fff'
										} 25%,transparent 0),linear-gradient(45deg,transparent 75%,${
											isDrak ? '#1C1E24' : '#fff'
										} 0)`,
										'background-position': '0 0,15px 15px,15px 15px,30px 30px',
										'background-size': '30px 30px',
									},
									]"
									:class="[
										mosaic && `bg-[#e7e7e7] dark:bg-[#353944]`,
										'cursor-pointer',
									]"
									lazy
									object-fit="cover"
									:src="previewMediaUrl(setOssImgUrl(imgSrc))" />
							</slot>
							<slot v-if="imgSrc" name="imageAction" :url="imgSrc" :index="0" />
						</div>
					</div>
				</div>
				<div v-show="isHovered" class="absolute bottom-[5px] left-[0px] z-10 w-full">
				<div class="flex justify-between items-center px-2 ">
					<div class="flex space-x-[15px]">
						<slot name="bottomLeftContent" />
					</div>
					<div class="flex space-x-[15px]">
						<slot name="bottomRightContent" />
						<n-button
							@click="downloadFileSimple(downloadUrl)"
							secondary
							v-if="downBtn && downloadUrl">
							<div class="flex items-center space-x-[5px]">
								<SvgIcon icon="mingcute:download-line" />
								<span>下载</span>
							</div>
						</n-button>
						<n-popconfirm
							v-if="delBtn"
							@positive-click="$emits('delTask')">
							<template #trigger>
								<n-button secondary>
									<div class="flex items-center space-x-[5px]">
										<SvgIcon icon="mingcute:delete-2-line" />
										<span>删除</span>
									</div>
								</n-button>
							</template>
							<div>确认删除吗?</div>
						</n-popconfirm>
					</div>
				</div>
			</div>
			<div v-show="isHovered" class="cursor-pointer absolute w-full h-[100px] left-0 bottom-0 z-1 bg-gradient-to-t from-gray-100 dark:from-gray-900 " @click="$emits('touchImg')"></div>
			</div>
		</div>
	</div>
</template>
<style scoped lang="less">

</style>
