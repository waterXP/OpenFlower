<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import UserInfo from './UserInfo.vue'
import OpenFlowerTopNav from './OpenFlowerTopNav.vue'
import { useAppStore, useAuthStore } from '@/store'
import { isPlatformPath, ROUTE_PATHS } from '@/router/paths'
import { useBasicLayout } from '@/hooks/useBasicLayout'
import lightDarkLogo from '@/components/lightDarkLogo.vue'
import { setLocale } from '@/locales'
import type { Language } from '@/store/modules/app/helper'
import { LANGUAGE_OPTIONS } from '@/locales/languages'
import { SvgIcon } from '@/components/common'
import { fetchQueryMenuAPI } from '@/api/config'
import { resolveOpenFlowerTopNavItems, type OpenFlowerTopNavItem } from './openFlowerTopNav'

const props = defineProps<{ showUser?: boolean }>()

const route = useRoute()
const appStore = useAppStore()
const authStore = useAuthStore()
const { isMobile } = useBasicLayout()

const showLangDropdown = ref(false)
const mobileMenuOpen = ref(false)
const allItems = ref<OpenFlowerTopNavItem[]>([])
const navigationItems = computed(() => authStore.userInfo?.km
  ? allItems.value.filter(item => !isPlatformPath(item.href))
  : allItems.value)
let menuRequest = 0
async function loadNavigation() {
  const request = ++menuRequest
  try {
    const response = await fetchQueryMenuAPI({ menuPlatform: 2 })
    if (request === menuRequest) allItems.value = resolveOpenFlowerTopNavItems(response.data)
  } catch {
    if (request === menuRequest) allItems.value = []
  }
}
onMounted(loadNavigation)
const currentLang = computed(() => appStore.language)
const langOptions: readonly { value: Language; label: string }[] = LANGUAGE_OPTIONS
const currentLangLabel = computed(() => (
  langOptions.find(lang => lang.value === currentLang.value)?.label || 'English'
))
watch(() => route.fullPath, () => {
  mobileMenuOpen.value = false
  void loadNavigation()
})

watch(isMobile, (mobile) => {
  if (!mobile)
    mobileMenuOpen.value = false
})

function switchLanguage(lang: Language) {
  appStore.setLanguage(lang)
  setLocale(lang)
  showLangDropdown.value = false
}
</script>

<template>
  <header class="openflower-header">
    <div class="openflower-header__inner">
      <div class="openflower-header__left">
        <component
          :is="authStore.isLogin ? 'span' : 'a'"
          :href="authStore.isLogin ? undefined : ROUTE_PATHS.home"
          class="openflower-header__brand"
          :aria-label="authStore.isLogin ? undefined : `返回 ${authStore.siteName} 首页`"
          :title="authStore.siteName"
        >
          <lightDarkLogo disable-link :h="32" />
          <span class="openflower-header__brand-name">{{ authStore.siteName }}</span>
        </component>

        <OpenFlowerTopNav v-if="!isMobile" :items="navigationItems" />
      </div>

      <div class="openflower-header__actions">
        <div
          v-if="!isMobile"
          class="language-menu"
          @mouseenter="showLangDropdown = true"
          @mouseleave="showLangDropdown = false"
        >
          <button
            type="button"
            class="header-action"
            :aria-expanded="showLangDropdown"
            aria-haspopup="menu"
            @click="showLangDropdown = !showLangDropdown"
          >
            <span>{{ currentLangLabel }}</span>
            <SvgIcon
              icon="mdi:chevron-down"
              class="text-base transition-transform"
              :class="showLangDropdown ? 'rotate-180' : ''"
            />
          </button>

          <Transition name="menu-fade">
            <div v-show="showLangDropdown" class="language-menu__panel" role="menu">
              <button
                v-for="lang in langOptions"
                :key="lang.value"
                type="button"
                class="language-menu__option"
                :class="currentLang === lang.value && 'language-menu__option--active'"
                role="menuitem"
                @click="switchLanguage(lang.value)"
              >
                <span>{{ lang.label }}</span>
                <SvgIcon v-if="currentLang === lang.value" icon="mdi:check" class="text-[#edcf83]" />
              </button>
            </div>
          </Transition>
        </div>

        <div class="openflower-header__user">
          <UserInfo :show-user="props.showUser" />
        </div>

        <button
          v-if="isMobile"
          type="button"
          class="mobile-menu-toggle"
          aria-label="切换主导航菜单"
          aria-controls="openflower-mobile-navigation"
          :aria-expanded="mobileMenuOpen"
          @click="mobileMenuOpen = !mobileMenuOpen"
        >
          <SvgIcon :icon="mobileMenuOpen ? 'mdi:close' : 'mdi:menu'" class="text-xl" />
        </button>
      </div>
    </div>

    <Transition name="mobile-menu">
      <div
        v-if="isMobile && mobileMenuOpen"
        id="openflower-mobile-navigation"
        class="mobile-menu-panel"
      >
        <OpenFlowerTopNav :items="navigationItems" mobile @select="mobileMenuOpen = false" />

        <div class="mobile-menu-panel__languages" aria-label="语言切换">
          <button
            v-for="lang in langOptions"
            :key="lang.value"
            type="button"
            class="mobile-language"
            :class="currentLang === lang.value && 'mobile-language--active'"
            @click="switchLanguage(lang.value)"
          >
            {{ lang.label }}
          </button>
        </div>
      </div>
    </Transition>
  </header>
</template>

<style scoped>
.openflower-header {
  position: fixed;
  inset: 0 0 auto;
  z-index: 100;
  height: 64px;
  border-bottom: 1px solid rgb(255 255 255 / 0.07);
  background: rgb(10 10 10 / 0.96);
  box-shadow: 0 1px 0 rgb(0 0 0 / 0.3);
  color: white;
  user-select: none;
  backdrop-filter: blur(16px);
}

.openflower-header__inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  height: 100%;
  padding: 0 24px;
}

.openflower-header__left,
.openflower-header__actions {
  display: flex;
  align-items: center;
}

.openflower-header__left {
  flex: 1;
  min-width: 0;
  gap: 28px;
}

.openflower-header__actions {
  flex: 0 0 auto;
  gap: 10px;
}

.openflower-header__brand {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 9px;
  padding: 2px 4px 2px 0;
  border: 0;
  background: transparent;
}

a.openflower-header__brand {
  cursor: pointer;
  transition: opacity 160ms ease;
}

.openflower-header__brand-name {
  max-width: min(18vw, 240px);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: rgb(250 250 250);
  font-size: 16px;
  font-weight: 650;
  letter-spacing: -0.02em;
  line-height: 1;
}

a.openflower-header__brand:hover,
a.openflower-header__brand:focus-visible {
  opacity: 0.82;
  outline: none;
}

.openflower-header__user {
  display: flex;
  align-items: center;
  min-height: 32px;
}

.language-menu {
  position: relative;
}

.header-action,
.mobile-menu-toggle {
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0;
  color: rgb(212 212 216);
  background: transparent;
  cursor: pointer;
  transition: color 160ms ease, background-color 160ms ease;
}

.header-action {
  gap: 6px;
  min-height: 32px;
  padding: 0 10px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 500;
}

.header-action:hover,
.header-action:focus-visible,
.mobile-menu-toggle:hover,
.mobile-menu-toggle:focus-visible {
  color: white;
  background: rgb(255 255 255 / 0.07);
  outline: none;
}

.language-menu__panel {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  width: 160px;
  overflow: hidden;
  padding: 5px;
  border: 1px solid rgb(255 255 255 / 0.1);
  border-radius: 10px;
  background: rgb(24 24 27 / 0.98);
  box-shadow: 0 18px 50px rgb(0 0 0 / 0.4);
}

.language-menu__option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 9px 10px;
  border: 0;
  border-radius: 7px;
  color: rgb(212 212 216);
  background: transparent;
  font-size: 13px;
  cursor: pointer;
}

.language-menu__option:hover,
.language-menu__option--active {
  color: white;
  background: rgb(255 255 255 / 0.07);
}

.mobile-menu-toggle {
  width: 36px;
  height: 36px;
  border-radius: 9px;
}

.mobile-menu-panel {
  position: absolute;
  top: 64px;
  right: 0;
  left: 0;
  max-height: calc(100dvh - 64px);
  overflow-y: auto;
  padding: 10px 14px 14px;
  border-bottom: 1px solid rgb(255 255 255 / 0.08);
  background: rgb(10 10 10 / 0.98);
  box-shadow: 0 18px 40px rgb(0 0 0 / 0.35);
  backdrop-filter: blur(16px);
}

.mobile-menu-panel__languages {
  display: flex;
  gap: 6px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid rgb(255 255 255 / 0.08);
}

.mobile-language {
  flex: 1;
  min-height: 34px;
  border: 1px solid rgb(255 255 255 / 0.08);
  border-radius: 8px;
  color: rgb(161 161 170);
  background: transparent;
  font-size: 12px;
}

.mobile-language--active {
  border-color: rgb(237 207 131 / 0.35);
  color: #edcf83;
  background: rgb(237 207 131 / 0.08);
}

.menu-fade-enter-active,
.menu-fade-leave-active,
.mobile-menu-enter-active,
.mobile-menu-leave-active {
  transition: opacity 160ms ease, transform 160ms ease;
}

.menu-fade-enter-from,
.menu-fade-leave-to,
.mobile-menu-enter-from,
.mobile-menu-leave-to {
  opacity: 0;
  transform: translateY(-5px);
}

@media (max-width: 767px) {
  .openflower-header__inner {
    padding: 0 14px;
  }

  .openflower-header__actions {
    gap: 6px;
  }
}
</style>
