<script setup lang="ts">
import WishLayoutSilder from '@/components/common/WishLayoutSilder.vue'
import HotToast from '../image/components/HotToast.vue'
import { SvgIcon } from '@/components/common'
import WishScrollBar from '@/components/common/WishScrollBar.vue'
import { useBasicLayout } from '@/hooks/useBasicLayout'
import useWinInfo from '@/hooks/useWinInfo'
import { useAuthStoreWithout } from '@/store'
const useAuthStore = useAuthStoreWithout()
const globalConfig = computed(() => useAuthStore.globalConfig)
const { winWidth } = useWinInfo()
const { isMobile } = useBasicLayout()
</script>
<template>
	<WishLayoutSilder
		hideBorder
		:width="isMobile ? winWidth - 10 : 0">
		<template #slider>
			<div class="h-full bg-[#F7F7FA] dark:bg-[#18181C]">
				<div
					class="w-[96%] h-full overflow-hidden relative bg-[#fff] dark:bg-[#18181C] primaryRadius box-border px-[8px]">
					<div
						class="relative"
						:class="`h-[calc(100%-50px)]`">
						<WishScrollBar
							hide-bg
							ref="scrollRef">
							<div class="pt-[10px]">
								<HotToast :msg="globalConfig.pptNoticeInfo" />
							</div>
						</WishScrollBar>
					</div>
					<div
						class="flex flex-col w-[95%] items-center justify-center gap-[5px] absolute bottom-[0px] h-[48px] right-[50%] translate-x-[50%] border-t border-t-[#F7F7FA]">
						<n-button
							class="!w-full"
							type="primary">
							<div class="flex items-center justify-center">
								立即生成
								<SvgIcon icon="mingcute:navigation-fill" />
							</div>
						</n-button>
					</div>
				</div>
			</div>
		</template>
		<template #content> </template>
	</WishLayoutSilder>
</template>
<style lang="less" scoped></style>
