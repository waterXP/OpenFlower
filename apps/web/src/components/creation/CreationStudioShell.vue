<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import { CREATION_CONTROL_THEME, CREATION_NAV_ITEMS } from './creationStudio'
import { useBasicLayout } from '@/hooks/useBasicLayout'

const props = withDefaults(defineProps<{
  title: string
  panelWidth?: number
  activeWorkspace?: 'generations' | 'examples'
  showPanel?: boolean
  showToolbar?: boolean
  generationLabel?: string
  examplesLabel?: string
}>(), {
  panelWidth: 320,
  activeWorkspace: 'generations',
  showPanel: true,
  showToolbar: true,
})

const emit = defineEmits<{
  (event: 'update:activeWorkspace', value: 'generations' | 'examples'): void
}>()

const panelCollapsed = defineModel<boolean>('collapsed', { default: false })
const { isMobile, isSmallLg } = useBasicLayout()
const route = useRoute()
const router = useRouter()
const { t } = useI18n()

const compact = computed(() => isMobile.value || isSmallLg.value)
const generationLabel = computed(() => props.generationLabel || t('creation.shell.generations'))
const examplesLabel = computed(() => props.examplesLabel || t('creation.shell.examples'))

onMounted(() => {
  if (compact.value)
    panelCollapsed.value = true
})

function navigate(path: string) {
  if (path !== route.path)
    router.push(path)
  if (compact.value)
    panelCollapsed.value = true
}
</script>

<template>
  <n-config-provider class="creation-theme-provider" :theme-overrides="CREATION_CONTROL_THEME">
  <section
    class="creation-studio"
    :class="{ 'creation-studio--no-panel': !showPanel, 'creation-studio--no-toolbar': !showToolbar }"
    :style="{ '--studio-panel-width': `${panelWidth}px` }"
  >
    <nav class="creation-rail" :aria-label="t('creation.shell.navigation')">
      <button
        v-for="item in CREATION_NAV_ITEMS"
        :key="item.path"
        type="button"
        class="creation-rail__item"
        :class="{ 'is-active': route.path === item.path }"
        :aria-current="route.path === item.path ? 'page' : undefined"
        :aria-label="t(item.labelKey)"
        @click="navigate(item.path)"
      >
        <SvgIcon :icon="item.icon" class="creation-rail__icon" />
        <span>{{ t(item.labelKey) }}</span>
      </button>
    </nav>

    <button
      v-if="showPanel && compact && panelCollapsed"
      type="button"
      class="creation-panel-toggle"
      :aria-label="t('creation.shell.openPanel')"
      @click="panelCollapsed = false"
    >
      <SvgIcon icon="tabler:adjustments-horizontal" />
      <span>{{ title }}</span>
    </button>

    <Transition name="studio-panel">
      <aside v-if="showPanel" v-show="!panelCollapsed" class="creation-panel" :aria-label="t('creation.shell.panelLabel', { title })">
        <header class="creation-panel__header">
          <h1>{{ title }}</h1>
          <button
            v-if="compact"
            type="button"
            class="creation-icon-button"
            :aria-label="t('creation.shell.closePanel')"
            @click="panelCollapsed = true"
          >
            <SvgIcon icon="tabler:x" />
          </button>
        </header>
        <div class="creation-panel__scroll">
          <slot name="slider" />
        </div>
        <div v-if="$slots.action" class="creation-panel__action">
          <slot name="action" />
        </div>
      </aside>
    </Transition>

    <button
      v-if="showPanel && compact && !panelCollapsed"
      type="button"
      class="creation-panel-scrim"
      :aria-label="t('creation.shell.closePanel')"
      @click="panelCollapsed = true"
    />

    <main class="creation-workspace">
      <header v-if="showToolbar" class="creation-workspace__toolbar">
        <div class="creation-workspace__tabs" role="tablist" :aria-label="t('creation.shell.artworkViews')">
          <button
            type="button"
            role="tab"
            :aria-selected="activeWorkspace === 'generations'"
            :class="{ 'is-active': activeWorkspace === 'generations' }"
            @click="emit('update:activeWorkspace', 'generations')"
          >
            {{ generationLabel }}
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="activeWorkspace === 'examples'"
            :class="{ 'is-active': activeWorkspace === 'examples' }"
            @click="emit('update:activeWorkspace', 'examples')"
          >
            {{ examplesLabel }}
          </button>
        </div>
      </header>
      <div class="creation-workspace__content">
        <slot name="content" />
      </div>
    </main>
  </section>
  </n-config-provider>
</template>

<style scoped>
.creation-theme-provider { display: block; width: 100%; height: 100%; min-height: 0; overflow: hidden; }
.creation-studio {
  --studio-rail: 80px;
  --studio-accent: #edcf83;
  --studio-bg: #10100f;
  --studio-panel: #181816;
  --studio-control: #141414;
  --studio-border: rgba(255, 255, 255, 0.08);
  --primaryColor: #edcf83;
  --darkPrimaryColor: #edcf83;
  --buttonTeritaryColor: #edcf83;
  --primarySecondColor: rgba(237,207,131, 0.12);
  display: grid;
  grid-template-areas: "rail panel workspace";
  grid-template-rows: minmax(0, 1fr);
  grid-template-columns: var(--studio-rail) var(--studio-panel-width) minmax(0, 1fr);
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  color: #fff;
  background: var(--studio-bg);
  font-family: Inter, "PingFang SC", "Microsoft YaHei", sans-serif;
}
.creation-studio--no-panel { grid-template-areas: "rail workspace"; grid-template-columns: var(--studio-rail) minmax(0, 1fr); }

.creation-rail {
  grid-area: rail;
  z-index: 30;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 12px 8px;
  overflow-y: auto;
  background: #181818;
  border-right: 1px solid var(--studio-border);
}

.creation-rail__item {
  position: relative;
  display: flex;
  width: 64px;
  min-height: 60px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  border: 0;
  border-radius: 8px;
  color: #8f8f8f;
  background: transparent;
  font-size: 11px;
  cursor: pointer;
  transition: color 180ms ease, background-color 180ms ease, transform 180ms ease;
}

.creation-rail__item:hover { color: #fff; background: rgba(255, 255, 255, 0.05); }
.creation-rail__item:active { transform: scale(0.96); }
.creation-rail__item.is-active { color: var(--studio-accent); background: rgba(237,207,131,.10); }
.creation-rail__item.is-active::before {
  position: absolute;
  left: -8px;
  width: 3px;
  height: 24px;
  border-radius: 0 3px 3px 0;
  background: var(--studio-accent);
  content: "";
}
.creation-rail__icon { font-size: 22px; }

.creation-panel {
  position: relative;
  grid-area: panel;
  z-index: 25;
  display: flex;
  min-width: 0;
  flex-direction: column;
  overflow: hidden;
  background: var(--studio-panel);
  border-right: 1px solid var(--studio-border);
}
.creation-panel__header {
  display: flex;
  min-height: 64px;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
}
.creation-panel__header h1 { margin: 0; font-size: 16px; font-weight: 600; }
.creation-panel__scroll { min-height: 0; flex: 1; overflow: auto; padding: 0 16px 112px; scrollbar-width: thin; }
.creation-panel__scroll :deep(.n-layout),
.creation-panel__scroll :deep(.n-layout-scroll-container),
.creation-panel__scroll :deep(.n-layout-sider),
.creation-panel__scroll :deep(.n-layout-sider-scroll-container) { overflow: visible !important; background: transparent !important; }
.creation-panel__scroll :deep(.n-layout-sider) { width: 100% !important; max-width: none !important; }
.creation-panel__scroll :deep(.n-input),
.creation-panel__scroll :deep(.n-input-wrapper),
.creation-panel__scroll :deep(.n-base-selection),
.creation-panel__scroll :deep(.n-input-number) { transition: border-color 180ms ease, box-shadow 180ms ease, background-color 180ms ease; }
.creation-panel__scroll :deep(.n-input textarea),
.creation-panel__scroll :deep(.n-input input) { font-size: 12px; line-height: 1.55; }
.creation-panel__scroll :deep(.n-base-selection-label) { padding: 0 11px; }
.creation-panel__scroll :deep(.n-tabs-rail) { padding: 3px; border: 1px solid var(--studio-border); border-radius: 7px; }
.creation-panel__scroll :deep(.n-tabs-tab) { min-height: 34px; border-radius: 5px !important; font-size: 12px; }
.creation-panel__scroll :deep(.n-tabs-capsule) { border-radius: 5px !important; background: #343434 !important; box-shadow: none !important; }
.creation-panel__scroll :deep(.n-switch) { min-width: 34px; }
.creation-panel__scroll :deep(.n-slider) { padding: 8px 0; }
.creation-panel__scroll :deep(.n-slider-handle) { border: 2px solid #141414; }
.creation-panel__scroll :deep(.n-grid-item > .cursor-pointer),
.creation-panel__scroll :deep(.n-grid-item.cursor-pointer) {
  border: 1px solid var(--studio-border);
  border-radius: 6px !important;
  color: #a3a3a3;
  background: #141414 !important;
  transition: color 160ms ease, border-color 160ms ease, background-color 160ms ease, transform 160ms ease;
}
.creation-panel__scroll :deep(.n-grid-item > .cursor-pointer:hover),
.creation-panel__scroll :deep(.n-grid-item.cursor-pointer:hover) { color: #fff; border-color: rgba(255,255,255,.22); }
.creation-panel__scroll :deep(.n-grid-item > .cursor-pointer:active),
.creation-panel__scroll :deep(.n-grid-item.cursor-pointer:active) { transform: scale(.97); }
.creation-panel__scroll :deep(.n-upload-trigger),
.creation-panel__scroll :deep(.n-upload-dragger) {
  border: 1px dashed rgba(255,255,255,.16) !important;
  border-radius: 8px !important;
  color: #8f8f8f;
  background: #141414 !important;
}
.creation-panel__scroll :deep(.n-upload-dragger:hover) { border-color: #edcf83 !important; color: #fff; }
.creation-panel__scroll :deep(.n-collapse-item) { padding: 0 10px; border: 1px solid var(--studio-border); border-radius: 6px; background: #181818; }
.creation-panel__scroll :deep(.n-collapse-item__header-main) { min-height: 42px; color: #d4d4d4; font-size: 12px; }
.creation-panel__scroll :deep(.n-popover-shared) { border: 1px solid var(--studio-border); }
.creation-panel__action {
  position: absolute;
  bottom: 0;
  left: 0;
  z-index: 28;
  width: 100%;
  padding: 16px 16px 14px;
  background: linear-gradient(180deg, rgba(30, 30, 30, 0), #1e1e1e 22%);
  border-top: 1px solid var(--studio-border);
}
.creation-panel__scroll :deep(.wish-slider-layout) { min-height: 100%; }
.creation-panel__scroll :deep(.wish-slider-layout > :last-child) {
  position: fixed;
  bottom: 0;
  left: var(--studio-rail);
  z-index: 29;
  width: var(--studio-panel-width);
  min-height: 84px;
  padding: 14px 16px;
  background: linear-gradient(180deg, rgba(30,30,30,0), #1e1e1e 24%);
  border-top: 1px solid var(--studio-border);
}
.creation-panel__scroll :deep(.wish-slider-layout > :last-child .n-button) {
  width: 100% !important;
  min-height: 44px;
  border: 0;
  border-radius: 0;
  color: #080808;
  background: var(--studio-accent);
  font-weight: 700;
}

.creation-workspace { display: flex; min-width: 0; min-height: 0; flex-direction: column; background: var(--studio-bg); }
.creation-workspace { grid-area: workspace; }
.creation-workspace__toolbar {
  display: flex;
  min-height: 48px;
  align-items: flex-end;
  justify-content: space-between;
  padding: 0 20px;
  border-bottom: 1px solid var(--studio-border);
}
.creation-workspace__tabs { display: flex; align-self: stretch; gap: 16px; }
.creation-workspace__tabs button {
  position: relative;
  min-height: 48px;
  border: 0;
  color: #969696;
  background: transparent;
  font-size: 14px;
  cursor: pointer;
}
.creation-workspace__tabs button.is-active { color: var(--studio-accent); }
.creation-workspace__tabs button.is-active::after {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 2px;
  background: var(--studio-accent);
  content: "";
}
.creation-workspace__content { min-width: 0; min-height: 0; flex: 1; overflow: hidden; }
.creation-studio--no-toolbar .creation-workspace__content { height: 100%; }

/* Shared form primitives keep all creation panels aligned. */
.creation-panel__scroll :deep(.creation-form) { display: flex; flex-direction: column; gap: 0; }
.creation-panel__scroll :deep(.creation-form__section) { display: flex; flex-direction: column; gap: 10px; padding: 14px 0; border-bottom: 1px solid var(--studio-border); }
.creation-panel__scroll :deep(.creation-form__section:first-child) { padding-top: 2px; }
.creation-panel__scroll :deep(.creation-form__heading) { display: flex; min-height: 24px; align-items: center; justify-content: space-between; gap: 10px; color: #f5f5f5; font-size: 10px; font-weight: 700; letter-spacing: .09em; text-transform: uppercase; }
.creation-panel__scroll :deep(.creation-form__heading em) { color: #777; font-size: 10px; font-style: normal; font-weight: 500; letter-spacing: 0; text-transform: none; }
.creation-panel__scroll :deep(.creation-form__label) { color: #d8d8d8; font-size: 12px; font-weight: 600; }
.creation-panel__scroll :deep(.creation-form__help) { margin: -4px 0 0; color: #696969; font-size: 10px; line-height: 1.5; }
.creation-panel__scroll :deep(.creation-form__field) { overflow: hidden; border: 1px solid var(--studio-border); border-radius: 7px; background: #141414; transition: border-color 160ms ease, box-shadow 160ms ease; }
.creation-panel__scroll :deep(.creation-form__field:focus-within) { border-color: var(--studio-accent); box-shadow: 0 0 0 2px rgba(237,207,131,.12); }
.creation-panel__scroll :deep(.creation-form__row) { display: flex; min-height: 40px; align-items: center; justify-content: space-between; gap: 12px; }
.creation-panel__scroll :deep(.creation-form__choices) { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 6px; }
.creation-panel__scroll :deep(.creation-form__choice) { display: flex; min-height: 38px; align-items: center; justify-content: center; padding: 7px 8px; border: 1px solid var(--studio-border); border-radius: 6px; color: #999; background: #141414; font-size: 11px; cursor: pointer; }
.creation-panel__scroll :deep(.creation-form__choice.is-active) { border-color: var(--studio-accent); color: #0a0a0a; background: var(--studio-accent); font-weight: 700; }
.creation-panel__scroll :deep(.creation-form__footer) { display: flex; align-items: center; justify-content: flex-end; gap: 10px; padding: 0 10px 9px; color: #666; font-size: 10px; }
.creation-panel__scroll :deep(.creation-form__footer button) { border: 0; color: #8f8f8f; background: transparent; cursor: pointer; }
.creation-panel__scroll :deep(.creation-form__footer button:hover) { color: #fff; }

.creation-icon-button,
.creation-panel-toggle {
  min-width: 44px;
  min-height: 44px;
  border: 1px solid var(--studio-border);
  color: #fff;
  background: #242424;
  cursor: pointer;
}
.creation-icon-button { display: grid; place-items: center; border-radius: 8px; font-size: 20px; }
.creation-panel-toggle,
.creation-panel-scrim { display: none; }

:where(button, a, input, textarea, [role="button"]):focus-visible {
  outline: 2px solid var(--studio-accent);
  outline-offset: 2px;
}

@media (max-width: 1023px) {
  .creation-studio {
    grid-template-areas: "rail" "workspace";
    grid-template-rows: 64px minmax(0, 1fr);
    grid-template-columns: minmax(0, 1fr);
  }
  .creation-rail {
    position: relative;
    height: 64px;
    flex-direction: row;
    justify-content: safe center;
    gap: 2px;
    padding: 6px 8px;
    margin-right: 64px;
    overflow-x: auto;
    border-right: 0;
    border-bottom: 1px solid var(--studio-border);
  }
  .creation-studio--no-panel .creation-rail { margin-right: var(--studio-account-space, 0px); }
  .creation-rail__item { width: 54px; min-width: 36px; min-height: 50px; }
  .creation-rail__item span { display: none; }
  .creation-rail__item.is-active::before { right: 14px; bottom: -6px; left: 14px; width: auto; height: 2px; }
  .creation-panel {
    position: absolute;
    top: 64px;
    bottom: 0;
    left: 0;
    width: min(var(--studio-panel-width), calc(100vw - 28px));
    box-shadow: 24px 0 70px rgba(0, 0, 0, 0.55);
  }
  .creation-panel__action { position: absolute; left: 0; width: min(var(--studio-panel-width), calc(100vw - 28px)); }
  .creation-panel__scroll :deep(.wish-slider-layout > :last-child) { left: 0; width: min(var(--studio-panel-width), calc(100vw - 28px)); }
  .creation-panel-toggle {
    position: absolute;
    top: 10px;
    right: 12px;
    z-index: 40;
    display: inline-flex;
    width: 48px;
    align-items: center;
    justify-content: center;
    border-radius: 8px;
    font-size: 20px;
  }
  .creation-panel-toggle span { display: none; }
  .creation-panel-scrim { position: absolute; inset: 64px 0 0; z-index: 20; display: block; border: 0; background: rgba(0,0,0,.58); }
  .creation-workspace__toolbar { padding: 0 12px; }
}

.studio-panel-enter-active,
.studio-panel-leave-active { transition: transform 220ms ease-out, opacity 180ms ease; }
.studio-panel-enter-from,
.studio-panel-leave-to { transform: translateX(-18px); opacity: 0; }

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { scroll-behavior: auto !important; transition-duration: 0.01ms !important; }
}
</style>
