<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

import { fetchMidjourneyDrawList, fetchMidjourneyFullPrompt } from '@/api'
import type { ResData } from '@/api/types'
import CreationStudioShell from '@/components/creation/CreationStudioShell.vue'
import { creationGridColumns } from '@/components/creation/creationStudio'
import WishScrollBar from '@/components/common/WishScrollBar.vue'
import { useBasicLayout } from '@/hooks/useBasicLayout'
import { useAuthStore } from '@/store'
import { t } from '@/locales'
import { defaultSliderNum, sliderNumProvideKey } from '../imgActions/provideKeys'
import aiDrawInputItem from './aiDrawInputItem.vue'
import drawShowCardNew from './components/drawShowCardNew.vue'

const authStore = useAuthStore()
const route = useRoute()
const { isMobile } = useBasicLayout()
const globalConfig = computed(() => authStore.globalConfig)
const drawComp = ref<InstanceType<typeof aiDrawInputItem>>()
const drawList = ref<any[]>([])
const totalCount = ref(0)
const countQueue = ref(0)
const size = ref(12)
const loading = ref(false)
const submitting = ref<Tp.speedType>()
const justSubmitted = ref(false)
const submitDisabled = computed(() => !!submitting.value || justSubmitted.value)
const submitError = ref('')
const isCollapse = ref(false)
const currentAiMode = ref('')
const creationWorkspace = ref<'generations' | 'examples'>('generations')
let timer: ReturnType<typeof setTimeout> | undefined
let cooldownTimer: ReturnType<typeof setTimeout> | undefined
let listRequest = 0

const hasMore = computed(() => totalCount.value > size.value)
const isMidjourney = computed(() => currentAiMode.value === 'midjourney' || currentAiMode.value === 'niji')

provide(sliderNumProvideKey, defaultSliderNum)

async function queryDrawResult() {
  clearTimeout(timer)
  const request = ++listRequest
  if (!authStore.isLogin) return
  const res: ResData = await fetchMidjourneyDrawList({ page: 1, size: size.value })
  if (request !== listRequest) return
  const { rows, countQueue: queueCount, count } = res.data
  drawList.value = rows || []
  totalCount.value = count || 0
  countQueue.value = queueCount || 0
  if (drawList.value.some(item => [1, 2].includes(item.status)))
    timer = setTimeout(queryDrawResult, 3000)
}

function refreshAfterCreate() {
  // A fast queue acknowledgement can arrive between the clicks of a double click.
  justSubmitted.value = true
  cooldownTimer = setTimeout(() => { justSubmitted.value = false }, 600)
  creationWorkspace.value = 'generations'
  if (isMobile.value) isCollapse.value = true
  return queryDrawResult()
}

async function createImg(type: Tp.speedType) {
  if (!drawComp.value || submitDisabled.value) return
  submitting.value = type
  submitError.value = ''
  try {
    await drawComp.value.createImg(type)
  } catch (error) {
    submitError.value = error instanceof Error ? error.message : t('creation.image.submitFailed')
  } finally {
    submitting.value = undefined
  }
}

function parseOptions(prompt: string) {
  drawComp.value?.dospQuery(prompt)
  if (isMobile.value) isCollapse.value = false
}

function imgUrlOptions(input: [string, string] | string) {
  if (drawComp.value?.imgUrlQuery(input)) isCollapse.value = false
}

async function restoreRoutePrompt() {
  if (route.query.promptEn) drawComp.value?.dospQuery(String(route.query.promptEn))
  if (!route.query.mjId) return
  const res: ResData = await fetchMidjourneyFullPrompt({ id: route.query.mjId })
  if (res.success && res.data?.prompt) drawComp.value?.dospQuery(res.data.prompt)
}

async function loadMore() {
  if (!hasMore.value || loading.value) return
  loading.value = true
  size.value += 12
  try { await queryDrawResult() } finally { loading.value = false }
}

watch(() => authStore.isLogin, loggedIn => {
  if (loggedIn) queryDrawResult()
})

onMounted(async () => {
  await queryDrawResult()
  await restoreRoutePrompt()
})

onBeforeUnmount(() => {
  listRequest++
  clearTimeout(timer)
  clearTimeout(cooldownTimer)
})
</script>

<template>
  <CreationStudioShell
    v-model:collapsed="isCollapse"
    v-model:active-workspace="creationWorkspace"
    :panel-width="336"
    :title="t('creation.image.title')"
  >
    <template #slider>
      <aiDrawInputItem
        ref="drawComp"
        v-model="currentAiMode"
        @draw-create="refreshAfterCreate"
      />
    </template>

    <template #action>
      <p v-if="submitError" class="image-submit-error" role="alert">{{ submitError }}</p>
      <div v-if="isMidjourney" class="image-actions image-actions--split">
        <button
          v-if="Number(globalConfig.mjChannel || 0) !== 0"
          type="button"
          class="image-action image-action--secondary"
          :disabled="submitDisabled"
          :aria-busy="submitting === 'relax'"
          @click="createImg('relax')"
        >
          <span>{{ submitting === 'relax' ? t('creation.image.submitting') : t('creation.image.standardGeneration') }}</span>
        </button>
        <button
          v-if="Number(globalConfig.mjChannel || 0) !== 1"
          type="button"
          class="image-action"
          :disabled="submitDisabled"
          :aria-busy="submitting === 'fast'"
          @click="createImg('fast')"
        >
          <span>{{ submitting === 'fast' ? t('creation.image.submitting') : t('creation.image.fastGeneration') }}</span>
        </button>
      </div>
      <div v-else class="image-actions">
        <button type="button" class="image-action" :disabled="submitDisabled" :aria-busy="!!submitting" @click="createImg('fast')">
          <span v-if="submitting">{{ t('creation.image.submitting') }}</span>
          <template v-else>
            <SvgIcon icon="tabler:sparkles" />
            <span>{{ t('creation.image.generate') }}</span>
          </template>
        </button>
      </div>
    </template>

    <template #content>
      <section v-if="creationWorkspace === 'examples'" class="image-examples">
        <div class="image-examples__copy">
          <span>{{ t('creation.image.lab') }}</span>
          <h2>{{ t('creation.image.inspirationTitle') }}</h2>
          <p>{{ t('creation.image.inspirationDescription') }}</p>
          <button type="button" @click="creationWorkspace = 'generations'; isCollapse = false">{{ t('creation.image.startCreating') }}</button>
        </div>
        <div class="image-examples__grid">
          <img src="@/assets/image-examples/mountains.webp" :alt="t('creation.image.mountainsAlt')">
          <img src="@/assets/image-examples/window.webp" :alt="t('creation.image.windowAlt')">
          <img src="@/assets/image-examples/kitten.webp" :alt="t('creation.image.kittenAlt')">
          <img src="@/assets/image-examples/studio.webp" :alt="t('creation.image.studioAlt')">
        </div>
      </section>

      <section v-else class="image-results">
        <div v-if="countQueue" class="queue-status">
          <span class="queue-status__dot" />
          {{ t('creation.image.tasksGenerating', { count: countQueue }) }}
        </div>

        <div v-if="!drawList.length" class="empty-state">
          <div class="empty-state__icon"><SvgIcon icon="tabler:photo-spark" /></div>
          <h2>{{ t('creation.image.firstTitle') }}</h2>
          <p>{{ t('creation.image.firstDescription') }}</p>
          <button v-if="isMobile" type="button" @click="isCollapse = false">{{ t('creation.image.openPanel') }}</button>
        </div>

        <WishScrollBar v-else @touch-end="loadMore">
          <div class="result-grid" :style="{ '--result-columns': creationGridColumns(isMobile) }">
            <drawShowCardNew
              v-for="item in drawList"
              :key="item.id"
              :info="item"
              :list="drawList"
              @parse-options="parseOptions"
              @img-url-options="imgUrlOptions"
              @query-data="queryDrawResult"
            />
          </div>
          <div v-if="loading" class="loading-more">{{ t('creation.image.loadingMore') }}</div>
        </WishScrollBar>
      </section>
    </template>
  </CreationStudioShell>
</template>

<style scoped>
.image-actions { display: flex; gap: 8px; }
.image-actions--split .image-action { flex: 1; }
.image-action { display: flex; width: 100%; min-height: 46px; align-items: center; justify-content: center; gap: 7px; padding: 0 12px; border: 0; border-radius: 6px; color: #080808; background: #edcf83; font-size: 12px; font-weight: 750; cursor: pointer; transition: filter 160ms ease, transform 160ms ease; }
.image-action:enabled:hover { filter: brightness(1.06); }
.image-action:enabled:active { transform: scale(.985); }
.image-action:disabled { cursor: default; opacity: .72; }
.image-action[aria-busy="true"] { cursor: progress; }
.image-action[aria-busy="true"]::before { content: ''; width: 14px; height: 14px; border-radius: 50%; border: 2px solid currentColor; border-right-color: transparent; animation: image-spin .8s linear infinite; }
@keyframes image-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .image-action[aria-busy="true"]::before { animation: none; } }
.image-submit-error { margin: 0 0 8px; color: #ffaaa3; font-size: 12px; overflow-wrap: anywhere; }
.image-action--secondary { color: #eee; background: #303030; }
.image-results { position: relative; width: 100%; height: 100%; min-height: 0; overflow: hidden; background: #141414; }
.queue-status { position: absolute; z-index: 2; top: 12px; right: 18px; display: flex; align-items: center; gap: 7px; padding: 7px 10px; border: 1px solid rgba(255,255,255,.08); border-radius: 5px; color: #aaa; background: rgba(20,20,20,.88); font-size: 10px; backdrop-filter: blur(8px); }
.queue-status__dot { width: 6px; height: 6px; border-radius: 50%; background: #edcf83; box-shadow: 0 0 0 4px rgba(237,207,131,.1); }
.result-grid { display: grid; grid-template-columns: repeat(var(--result-columns), minmax(0, 1fr)); gap: 10px; min-height: 100%; padding: 16px; }
.loading-more { padding: 16px; color: #777; text-align: center; font-size: 11px; }
.empty-state { display: flex; width: 100%; height: 100%; min-height: 380px; align-items: center; justify-content: center; flex-direction: column; color: #fff; text-align: center; }
.empty-state__icon { display: grid; width: 60px; height: 60px; place-items: center; border: 1px solid rgba(255,255,255,.1); border-radius: 12px; color: #edcf83; background: #1e1e1e; font-size: 28px; }
.empty-state h2 { margin: 18px 0 6px; font-size: 18px; }
.empty-state p { margin: 0; color: #747474; font-size: 12px; }
.empty-state button, .image-examples button { margin-top: 18px; padding: 10px 16px; border: 0; border-radius: 5px; color: #080808; background: #edcf83; font-weight: 700; }
.image-examples { display: grid; container-type: inline-size; width: 100%; height: 100%; grid-template-columns: minmax(0, .7fr) minmax(0, 1.3fr); align-items: center; align-content: safe center; gap: 24px 40px; padding: clamp(24px, 6%, 80px); overflow: auto; background: #141414; }
.image-examples__copy > span { color: #edcf83; font-size: 10px; font-weight: 800; letter-spacing: .18em; }
.image-examples__copy h2 { max-width: 430px; margin: 12px 0; color: #fff; font-size: clamp(30px, 4vw, 56px); line-height: .98; letter-spacing: -.05em; }
.image-examples__copy p { max-width: 450px; color: #858585; line-height: 1.8; }
.image-examples__grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; transform: rotate(2deg); }
.image-examples__grid img { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 10px; }
.image-examples__grid img:nth-child(even) { transform: translateY(15%); }
@container (max-width: 680px) {
  .image-examples__copy, .image-examples__grid { grid-column: 1 / -1; }
  .image-examples__grid, .image-examples__grid img:nth-child(even) { transform: none; }
}
@container (max-width: 480px) { .image-examples__grid img { aspect-ratio: 4 / 3; } }
</style>
