<script lang="ts" setup>
import { userAvatar } from '@openflower/ui/home'
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { computed } from 'vue'
import { NAvatar } from 'naive-ui'
import { useAuthStore } from '@/store'

import { isString } from '@/utils/is'
import defaultAvatar from '@/assets/avatar.png'
import { useBasicLayout } from '@/hooks/useBasicLayout'

const { isMobile } = useBasicLayout()
const authStore = useAuthStore()

const avatar = computed(() => previewMediaUrl(userAvatar(authStore.userInfo.avatar)))
defineProps({
	size: {
		type: Number,
		default: 32,
	},
	round: {
		type: Boolean,
		default: true,
	},
})
</script>

<template>
	<NAvatar
		v-if="isString(avatar) && avatar.length > 0"
		:size="size ? size : isMobile ? 32 : 42"
		:src="avatar"
		:fallback-src="defaultAvatar"
		:round="round" />
	<NAvatar
		v-else
		:size="size ? size : isMobile ? 32 : 42"
		:src="defaultAvatar"
		:round="round" />
</template>
