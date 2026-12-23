<!-- OpenFlower -->
<script setup lang="ts">
import { brandDefaults, brandImage } from '@openflower/ui/home'
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { NConfigProvider, NGlobalStyle } from "naive-ui"
import { computed, onMounted, watch } from "vue"
import { useRouter, useRoute } from "vue-router"
import { ClientJS } from "clientjs"
import { ss } from "./utils/storage"
import { NaiveProvider } from "@/components/common"
import { useTheme } from "@/hooks/useTheme"
import { useLanguage } from "@/hooks/useLanguage"
import { resolveBaiduAnalyticsScript } from "@/utils/baiduAnalytics"
import {
  useAuthStore,
  useGlobalStoreWithOut,
  useChatStore,
  useAppStore,
} from "@/store"

const route = useRoute()
const client = new ClientJS()
const chatStore = useChatStore()
// Get the client's fingerprint id
const fingerprint = client.getFingerprint()
const authStore = useAuthStore()
const useGlobalStore = useGlobalStoreWithOut()
const router = useRouter()
useGlobalStore.updateFingerprint(fingerprint)
const { theme, themeOverrides } = useTheme()
const { dateLocale, language } = useLanguage()

const homePath = computed(() => authStore.globalConfig?.clientHomePath)
const faviconPath = computed(
  () => previewMediaUrl(brandImage("clientFavoIconPath", authStore.globalConfig)) || brandDefaults.clientFavoIconPath
)
const isAutoOpenNotice = computed(
  () => Number(authStore.globalConfig?.isAutoOpenNotice) === 1
)

function loadBaiduAnalytics() {
  const source = resolveBaiduAnalyticsScript(authStore.globalConfig?.baiduCode)
  if (!source) return

  const analyticsWindow = window as Window & { _hmt?: unknown[] }
  analyticsWindow._hmt ??= []
  const script = document.createElement("script")
  script.src = source
  script.async = true
  document.head.appendChild(script)
}

// const themeOverrides = computed(() => {
// 	const config = !theme.value ? lightThemeOverrides : darkThemeOverrides
// 	return config
// })

function goHome() {
  if (import.meta.env.MODE === "development" || authStore.isLogin) return
  homePath.value && router.push(homePath.value)
}

function noticeInit() {
  const showNotice = ss.get("showNotice")
  if (!showNotice && isAutoOpenNotice.value) {
    useGlobalStore.updateNoticeDialog(true)
  } else {
    if (Date.now() > Number(showNotice) && isAutoOpenNotice.value)
      useGlobalStore.updateNoticeDialog(true)
  }
}

/* 动态设置网站ico svg格式 */
const faviconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]') || document.createElement("link")
faviconLink.rel = "icon"
watch(faviconPath, (path) => {
  faviconLink.removeAttribute("type")
  faviconLink.href = path
}, { immediate: true })
if (!faviconLink.isConnected) document.head.appendChild(faviconLink)

onMounted(async () => {
  try {
    const code = (route.query as any).tab.split("invite?inVitecode=")[1]
    code && ss.set("invitedBy", code)
  } catch (error) {}
  await goHome()
  await chatStore.getBaseModelConfig()
  loadBaiduAnalytics()
  await noticeInit()
  // 强制设置主题为 dark，不读取本地缓存或系统设置
  const appStore = useAppStore()
  appStore.setTheme('dark')
})

</script>

<template>
  <NConfigProvider
    class="h-full"
    :theme="theme"
    :theme-overrides="themeOverrides"
    :locale="language"
    :date-locale="dateLocale"
    preflight-style-disabled
  >
    <NaiveProvider>
      <RouterView />
    </NaiveProvider>
    <NGlobalStyle />
  </NConfigProvider>
</template>
<style lang="less">
#translate {
  display: none !important;
}
:root {
  --textGray: #7a808a;
}

img {
  border-radius: var(--borderRadius);
}
.n-image,
.primaryRadius {
  border-radius: var(--borderRadius);
}
.primaryColor {
  color: var(--primaryColor);
}
.primaryBgColor {
  background-color: var(--primaryColor);
}
.linearBgColor {
  background: linear-gradient(
    to right,
    var(--primaryColor),
    var(--tertiaryColor)
  );
}
.ellipsis {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  -o-text-overflow: ellipsis;
  position: relative;
  &:after {
    content: "...";
    position: absolute;
    top: 0;
    right: 0;
  }
}

ol,
menu {
  list-style: auto !important;
}

ul {
  list-style: unset !important;
}

// 组件样式覆写
.n-modal-mask {
  // 磨砂
  backdrop-filter: blur(10px);
}
.n-calendar
  .n-calendar-cell.n-calendar-cell--current
  .n-calendar-date
  .n-calendar-date__date {
  border-radius: inherit;
  border-radius: var(--borderRadius);
  /* margin: 10px 0 0 10px;
	width: 1.6rem !important;
	height: 1.6rem !important; */
}

.n-tag.n-tag--round {
  border-radius: var(--borderRadius) !important;
}
.n-calendar .n-calendar-cell {
  padding: 15px !important;
}
.github-markdown-body {
  padding: 0 !important;
}
.n-image img {
  border-radius: var(--borderRadius) !important;
}
.n-base-select-option__content {
  width: 100% !important;
}
</style>
<!-- OpenFlower -->
