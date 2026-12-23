<script lang="ts" setup>
import { brandDefaults, brandImage, userAvatar } from '@openflower/ui/home'
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { computed } from 'vue'
import { NAvatar } from 'naive-ui'
import { useAuthStore, useChatStore } from '@/store'

import { isString } from '@/utils/is'
import defaultAvatar from '@/assets/avatar.png'
import { useBasicLayout } from '@/hooks/useBasicLayout'

const p = defineProps<Props>()

const chatStore = useChatStore()

const { isMobile } = useBasicLayout()
interface Props {
  image?: boolean
}
const authStore = useAuthStore()

const avatar = computed(() => previewMediaUrl(userAvatar(authStore.userInfo.avatar)))
const robotAvatar = computed(() => {
	return previewMediaUrl(activeGroupInfo.value?.appLogo || brandImage('robotAvatar', authStore.globalConfig))
})


const activeGroupInfo = computed(() => chatStore.groupList.find((item: any) => item.uuid === chatStore.active))

</script>

<template>
  <template v-if="image">
    <NAvatar v-if="isString(avatar) && avatar.length > 0" :size="isMobile ? 32 : 42" :src="avatar" :fallback-src="defaultAvatar" />
    <NAvatar v-else :size="isMobile ? 32 : 42" :src="defaultAvatar" />
  </template>
  <span v-else class="text-[28px] dark:text-white">
    <NAvatar style="background-color: transparent;" :size="32" :src="robotAvatar" :fallback-src="brandDefaults.robotAvatar" />
  </span>
</template>
