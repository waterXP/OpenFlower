<script setup lang="ts">
import { useAuthStore } from '@/store'
import { ResData } from '@/api/types'
import WishAvatar from '@/layout/components/WishAvatar.vue'
import WishUploadImgs from '@/components/common/WishUpload.vue'
import { fetchUpdateInfoAPI } from '@/api'
import { useMessage } from 'naive-ui'
import { t } from '@/locales'
const ms = useMessage()
const authStore = useAuthStore()
const username = computed(() => authStore.userInfo.username ?? t('userCenter.notLoggedIn'))
const avatarUri = ref('')
const btnDisabled = ref(false)
async function updateUserInfo(options: {
	avatar?: string
	username?: string
	sign?: string
}) {
	try {
		btnDisabled.value = true
		const res: ResData = await fetchUpdateInfoAPI(options)
		btnDisabled.value = false
		if (!res.success) return ms.error(res.message || '操作失败，请重试')
		ms.success(`更新成功`)
		authStore.getUserInfo()
	} catch (error) {
		btnDisabled.value = false
	}
}
watch(
	() => avatarUri.value,
	(val) => {
		console.log(val, 'val')
		updateUserInfo({ avatar: val })
	}
)
</script>
<template>
	<div class="flex items-start gap-6 p-4 bg-[#1c1c1e] rounded-2xl border border-white/5">
		<!-- Avatar Section -->
		<div class="relative group shrink-0">
			<WishUploadImgs
				listType="text"
				v-model:url="avatarUri"
				:max="999"
				class="block"
			>
				<div class="relative w-[100px] h-[100px] rounded-full overflow-hidden border-2 border-white/10 group-hover:border-teal-500/50 transition-colors cursor-pointer">
					<WishAvatar :round="false" :size="100" class="w-full h-full" />
					<!-- Hover Overlay -->
					<div class="absolute inset-0 bg-black/60 flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200">
						<SvgIcon icon="mingcute:camera-line" class="text-white text-2xl mb-1" />
						<span class="text-[10px] text-white/90">{{ t('setting.avatarLink') }}</span>
					</div>
				</div>
			</WishUploadImgs>
		</div>

		<!-- Info Section -->
		<div class="flex flex-col flex-1 min-w-0 pt-2">
			<div class="flex flex-col mb-2">
				<span class="text-sm text-gray-400 mb-1">{{ t('userCenter.welcome') }}</span>
				<h2 class="text-xl font-bold text-white truncate max-w-[200px]" :title="username">{{ username }}</h2>
			</div>

		</div>
	</div>
</template>

<style scoped>
/* No extra styles needed, using Tailwind */
</style>
