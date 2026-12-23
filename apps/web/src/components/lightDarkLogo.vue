<script setup lang="ts">
import { brandDefaults, brandImage } from '@openflower/ui/home'
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { computed, ref, watch } from 'vue'
import { useIsDark } from '@/hooks/useIsDark'
import { useAuthStore } from '@/store'

withDefaults(
  defineProps<{
    h?: number
    disableLink?: boolean
  }>(),
  {
    h: 30,
    disableLink: false,
  },
)

const isDark = useIsDark()
const authStore = useAuthStore()
const homePage = computed(() => authStore.globalConfig.clientHomePath || '/')
const logoKey = computed(() => isDark.value ? 'darkClientLogoPath' : 'clientLogoPath')
const configuredLogoSrc = computed(() => previewMediaUrl(brandImage(logoKey.value, authStore.globalConfig)))
const logoSrc = ref('')
watch(configuredLogoSrc, (src) => {
  logoSrc.value = src || brandDefaults[logoKey.value]
}, { immediate: true })
function handleLogoError() {
  logoSrc.value = brandDefaults[logoKey.value]
}
</script>

<template>
  <img
    v-if="disableLink || authStore.isLogin"
    draggable="false"
    :src="logoSrc"
    alt=""
    class="h-[30px] !rounded-none"
    :style="{ height: `${h}px` }"
    @error="handleLogoError"
  >
  <RouterLink v-else :to="homePage">
    <img
      draggable="false"
      :src="logoSrc"
      alt=""
      class="h-[30px] !rounded-none"
      :style="{ height: `${h}px` }"
      @error="handleLogoError"
    >
  </RouterLink>
</template>
