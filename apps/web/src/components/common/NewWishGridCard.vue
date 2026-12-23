<script setup lang="ts">
import { userAvatar } from '@openflower/ui/home'
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { computed } from 'vue'
import { useBasicLayout } from '@/hooks/useBasicLayout'
import { useIsDark } from '@/hooks/useIsDark'
import { downloadFileSimple } from '@/utils/wishCommon'
import { useAppStore, useAuthStore } from '@/store'
withDefaults(
	defineProps<{
		progress?: number
		showTopRight?: boolean
		isError?: boolean
		type?: string
		isSuccess?: boolean
		isLoading?: boolean
		imgSrc?: string | null
		mosaic?: boolean
		priveiwImg?: string
		downloadUrl?: string
		failedReason?: string
		newitem?: {
			user_prompt?: string
			aspect_ratio?: string
			mode?: string
			updatedAt?: string
			createdAt?: string
			originalImageUrl?: string
			chinese_prompt?: string
			fullPrompt?: string
		}

		// 修复后的图片
		fixedImgSrc?: string

		delBtn?: boolean
		downBtn?: boolean

		priview?: boolean
	}>(),
	{
		priview: true,
		newitem: () => ({}),
	}
)
const $emits = defineEmits<{
	(e: 'delTask'): any
	(e: 'touchImg'): any
}>()
const appStore = useAppStore()
const darkMode = computed(() => appStore.theme === 'light')
// console.log('当前模式', darkMode, appStore.theme)
const authStore = useAuthStore()
const logoPath = computed(() => previewMediaUrl(authStore.globalConfig.clientFavoIconPath))
const avatar = computed(() => previewMediaUrl(userAvatar(authStore.userInfo.avatar)))
const { isMobile } = useBasicLayout()
const regex = /^(.*?)(?=\s--)/
function beforeDash(e = '') {
	const match = e.match(regex)
	if (match) {
		const beforeDash = match[1]
		return beforeDash
	} else {
		return '无'
	}
}
function afterDash(e = '') {
	const match = e.match(regex)
	if (match) {
		const afterDash = e.slice(match[1].length)
		return afterDash
	} else {
		return '无'
	}
}
const isDrak = useIsDark()
function DateTime(e?: string) {
	if (!e) return ''
	const date = new Date(e)
	const year = date.getFullYear()
	const month = (date.getMonth() + 1).toString().padStart(2, '0') // 月份是从0开始的
	const day = date.getDate().toString().padStart(2, '0')
	const hour = date.getHours().toString().padStart(2, '0')
	const minute = date.getMinutes().toString().padStart(2, '0')
	const second = date.getSeconds().toString().padStart(2, '0')

	return `${year}-${month}-${day} ${hour}:${minute}:${second}`
}
</script>

<template>
	<!-- h-[33.75rem] -->
	<div
		class="w-full h-full"
		:class="[isMobile ? 'mb-[2.5rem]' : 'mb-[1.875rem]']">
		<div
			style="height: calc(100% - 9.375rem)"
			class="w-full relative bg-[#FEFEFE] dark:bg-[#222425] primaryRadius"
			:class="`${isMobile ? 'p-[.625rem]' : 'p-[0rem]'}`">
			<div class="w-full flex flex-col gap-1">
				<!-- <div v-if="showTopRight" class="flex justify-between h-[2.125rem]">
          <div />
          <div
            class="flex bg-[#F4F5F5] dark:bg-[#353944] items-center justify-center primaryRadius px-[.9375rem]"
          >
            <slot name="topRightContent" />
          </div>
        </div> -->
				<div
					class="imgBox flex text-[black] justify-center items-center flex-col relative">
					<!-- !overflow-hidden -->
					<div
						class="relative flex flex-col primaryRadius w-full"
						:class="[isMobile ? 'h-[15rem]' : '']">
						<!-- {{ newitem }} -->
						<div
							v-if="type === 'aiVideo'"
							class="flex justify-end">
							<div class="relative mb-[2.5rem]">
								<n-avatar
									style="position: absolute"
									class="right-[2rem] w-[3rem] h-[3rem] bottom-[0]"
									:src="avatar" />
								<div
									class="p-[2rem] rounded-[.625rem] flex flex-col items-end border border-solid  dark:bg-[#2D2F32] border-[fefefe] dark:border-[#2D2F32]"
									>
									<div class="text-[#1C1E24] dark:text-[#FEFEFE] font-bold">
										{{ newitem?.user_prompt }}
									</div>
									<div class="text-[#6C7275]">
										--{{ newitem?.aspect_ratio }} --{{ newitem.mode }} --5s
									</div>
								</div>
								<div class="mt-4 pr-[5.625rem] text-[#6C7275]">
									{{ DateTime(newitem.updatedAt) }}
								</div>
							</div>
						</div>
						<!-- {{ type }} -->
						<div
							v-if="type === 'segmentation' || type === 'scale' || type === 'colorize' || type === 'imgstyle'"
							class="flex justify-end">
							<div class="relative mb-[2.5rem]">
								<n-avatar
									style="position: absolute"
									class="right-[2rem] w-[3rem] h-[3rem] bottom-[0]"
									:src="avatar" />
								<div
									class="p-[2rem] rounded-[.625rem] text-end border border-solid dark:bg-[#2D2F32] border-[fefefe] dark:border-[#2D2F32]">
									<n-image
										class="ml-[5rem]"
										width="163"
										:src="newitem.originalImageUrl" />

									<div
										class="fontFang text-[.875rem] font-medium dark:text-[#FEFEFE] text-[#1C1E24]">
										{{ type === 'scale' ? '图片修复' : '抠图22' }} 申请已提交成功
									</div>
								</div>
								<div class="mt-4 pr-[5.625rem] text-[#6C7275]">
									{{ newitem.createdAt }}
								</div>
							</div>
						</div>
						<div
							v-if="type === 'midjourney'"
							class="flex justify-end">
							<div class="relative mb-[2.5rem]">
								<n-avatar
									style="position: absolute"
									class="right-[2rem] w-[3rem] h-[3rem] bottom-[0]"
									:src="avatar" />
								<div
									class="p-[2rem] flex flex-col items-end rounded-[.625rem] border border-solid dark:bg-[#2D2F32] border-[fefefe] dark:border-[#2D2F32]"
									:class="isMobile ? 'max-h-[150px] overflow-y-scroll' : ''">
									<div
										class="text-[#1C1E24] fontFang font-bold dark:text-[#FEFEFE]">
										<!-- 卡通可爱的中国女孩 -->
										{{ newitem.chinese_prompt }}
									</div>
									<div
										class="text-[#7C7D80] dark:text-[rgba(232,236,239,0.75)] mt-[.375rem]">
										{{
											newitem.fullPrompt != 'unundefined'
												? beforeDash(newitem.fullPrompt)
												: '无'
										}}
									</div>
									<div
										class="text-[#7C7D80] dark:text-[rgba(232,236,239,0.75)]">
										{{
											newitem.fullPrompt != 'unundefined'
												? afterDash(newitem.fullPrompt)
												: '无'
										}}
									</div>
								</div>
								<div
									class="mt-[.25rem] flex pr-[5.625rem] items-baseline text-[#1F2124] dark:text-[#FEFEFE]">
									<span class="mr-[.875rem] text-[.75rem] text-[#6C7275]">
										{{ newitem.updatedAt }}
									</span>
									<slot name="TopContents" />
								</div>
							</div>
						</div>
						<!-- loading盒子 -->
						<!-- {{ fixedImgSrc }}--{{ imgSrc }} -->
						<!-- 对比盒子 -->

						<!-- 展示图片 -->
					</div>
				</div>
				<div
					:style="type === 'aiVideo' ? 'align-items: flex-start;' : ''"
					:class="
						type === 'midjourney' ? 'flex flex-col' : 'flex-col items-center'
					"
					class="flex justify-between mb-[1.25rem]">
					<errorSvg
						v-if="isError"
						class="bg-[#F3F5F7]  dark:bg-[#151819] p-[2rem] rounded-[.625rem]"
						:msg="failedReason" />
					<div
						v-else
						:class="
							type === 'midjourney'
								? 'flex-col rounded-[.625rem] p-[2rem] bg-[#F3F5F7] dark:bg-[#151819] items-start'
								: 'w-full bg-[#F3F5F7] w-full p-[2rem] rounded-[.625rem] dark:bg-[#141718]'
						">
						<div
							v-if="type === 'midjourney'"
							class="flex mb-4">
							<!-- <span v-if="!isLoading" class="text-[#7C7D80] mr-[.625rem]">midjourneymidjourney</span> -->
							<slot
								v-if="!isLoading"
								name="bottomLeftContents" />
							<span
								v-if="isLoading"
								class="mb-[.3125rem] text-[#7C7D80]" />
						</div>
						<div v-if="!isLoading">
							<WishContrastImg
								v-if="fixedImgSrc"
								style="height: 25rem"
								class="bg-[#F3F5F7]"
								:after-img="imgSrc"
								:before-img="fixedImgSrc" />
						</div>

						<!-- 失败了 -->

						<slot
							v-if="isSuccess"
							class=""
							name="content" />
						<n-image
							v-if="imgSrc && !fixedImgSrc"
							:preview-disabled="!priview"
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
									'background-position':
										'0 0,.9375rem .9375rem,.9375rem .9375rem,1.875rem 1.875rem',
									'background-size': '1.875rem 1.875rem',
								},
							]"
							class="cursor-pointer w-[23.75rem]"
							:class="[mosaic && `bg-[#e7e7e7] dark:bg-[#353944]`]"
							:height="isMobile ? 200 : 400"
							object-fit="contain"
							:src="imgSrc"
							@click="$emits('touchImg')" />

						<div class="flex justify-between h-[2.125rem]">
							<div
								v-if="showTopRight"
								class="flex bg-[#F4F5F5] dark:bg-[#151819] items-center space-x-[1rem] mt-4 justify-center primaryRadius">
								<slot name="topRightContent" />
								<n-button
									style="width: 5.5rem; height: 2.5rem"
									:style="
											[
												darkMode
												? 'background: #fefefe'
													: 'background:rgba(108,114,117,0.15)',
												isMobile?'width: 2.75rem': 'width: 5.5rem'
											]"
									secondary
									@click="imgSrc && downloadFileSimple(imgSrc)">
									<div
										class="flex items-center text-[#141718] space-x-[.625rem]">
										<SvgIcon
											class="text-[1rem] dark:text-[#E8ECEF] text-[#141718]"
											icon="mingcute:download-line" />
										<span v-if="!isMobile"  class="dark:text-[#E8ECEF] text-[#141718]">下载</span>
									</div>
								</n-button>
							</div>
						</div>
					</div>
					<div class="flex relative w-full h-full flex-1 space-x-[.9375rem]">
						<!-- 视频聊天左侧 -->

						<n-avatar
							style="position: absolute"
							:class="
								type === 'midjourney'
									? 'bottom-[-2.0625rem]'
									: 'bottom-[-2.25rem]'
							"
							class="left-[2rem] w-[3rem] h-[3rem]"
							:src="logoPath" />
						<slot
							v-if="type !== 'midjourney'"
							name="bottomLeftContent" />
					</div>
					<div
						:class="
							type === 'midjourney'
								? 'flex mt-[.25rem] justify-end'
								: 'mt-[.3125rem] w-full justify-end'
						"
						class="flex space-x-[.625rem]">
						<div
							v-if="type === 'aiVideo'"
							class="flex items-end">
							{{ DateTime(newitem.updatedAt) }}
						</div>
						<div
							v-if="type === 'midjourney'"
							class="flex text-[.75rem] text-[#1C1E24] text-[#6C7275] items-end">
							{{ newitem.updatedAt }}
						</div>
						<div
							v-if="type === 'segmentation' || type === 'scale' || type === 'colorize' || type === 'imgstyle'"
							class="flex text-[.75rem] text-[#1C1E24] text-[#6C7275] items-end">
							{{ newitem.updatedAt }}
						</div>

						<slot
							v-if="type === 'midjourney'"
							name="bottomRightContents" />
						<slot
							v-else
							name="bottomRightContent" />

						<n-button
							v-if="downBtn && downloadUrl"
							secondary
							class="flex justify-center items-center"
							style="width: 3.5rem; padding: 0; height: 1.75rem"
							@click="downloadFileSimple(downloadUrl)">
							<div class="flex items-center space-x-[.3125rem]">
								<SvgIcon icon="mingcute:download-line" />
								<span>下载</span>
							</div>
						</n-button>

						<n-popconfirm
							v-if="delBtn"
							@positive-click="$emits('delTask')">
							<template #trigger>
								<n-button
									class="flex justify-center items-center"
									style="width: 3.5rem; padding: 0; height: 1.75rem"
									secondary>
									<div class="flex items-center space-x-[.3125rem]">
										<SvgIcon icon="mingcute:delete-2-line" />
										<span>删除</span>
									</div>
								</n-button>
							</template>
							<div>确认删除吗?</div>
						</n-popconfirm>
					</div>
				</div>

				<div
					v-if="isLoading"
					class="flex flex-col bg-[#F3F5F7] justify-center items-center dark:text-[#fff] space-y-[1.25rem] absolute left-1/2 top-1/2 transform -translate-x-1/2 -translate-y-1/2 w-full h-full">
					<slot name="loading">
						<SvgIcon
							v-if="!priveiwImg"
							icon="svg-spinners:blocks-shuffle-2"
							class="text-[3.75rem]" />
						<img
							v-if="priveiwImg"
							class="h-[calc(100%-4.375rem)]"
							:src="priveiwImg"
							draggable="false"
							alt="" />
						<span
							v-if="progress"
							class="h-[.625rem]"
							>生成图片进度: {{ progress }}%</span
						>
					</slot>
				</div>

				<!-- 失败盒子 -->
				<!-- <div v-if="isError">
              v-if="isError"
            </div> -->
			</div>
		</div>
	</div>
</template>

<style scoped lang="less">
//
</style>
