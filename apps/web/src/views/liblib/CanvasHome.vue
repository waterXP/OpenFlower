<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useAppStore, useAuthStore } from '@/store'
import { setLocale } from '@/locales'
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { brandImage, homeCopy, mountHome, renderHome, resolveHomeLanguage } from '@openflower/ui/home'
import bloomUrl from '@openflower/ui/home/assets/flower-bloom.jpg'
import '@openflower/ui/home/styles.css'

const router = useRouter()
const appStore = useAppStore()
const authStore = useAuthStore()
const root = ref<HTMLElement | null>(null)
const language = computed(() => resolveHomeLanguage(appStore.language))
const copy = computed(() => homeCopy[language.value])
// The shared renderer escapes configured text and image attributes.
const content = computed(() => renderHome({
  language: language.value,
  siteName: authStore.siteName,
  imageUrl: bloomUrl,
  logoUrl: previewMediaUrl(brandImage('darkClientLogoPath', authStore.globalConfig)),
  robotUrl: previewMediaUrl(brandImage('robotAvatar', authStore.globalConfig)),
}))
let cleanup: (() => void) | undefined

function initialize() {
  cleanup?.()
  if (!root.value) return
  cleanup = mountHome(root.value, {
    navigate: (path: string) => { void router.push(path) },
    onLanguageChange: () => {
      const next = language.value === 'zh-CN' ? 'en-US' : 'zh-CN'
      appStore.setLanguage(next)
      setLocale(next)
    },
  })
}

onMounted(initialize)
watch(content, initialize, { flush: 'post' })
onBeforeUnmount(() => cleanup?.())
</script>

<template>
  <div ref="root" class="om-home" :lang="language">
    <a class="om-skip" href="#om-main">{{ copy.skip }}</a>
    <div v-html="content" />
  </div>
</template>
