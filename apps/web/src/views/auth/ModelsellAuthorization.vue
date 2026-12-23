<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { NModal } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import {
  fetchEmbeddedModelsellSsoExchangeAPI,
  fetchModelsellSsoConsentAPI,
  fetchModelsellSsoExchangeAPI,
  type ModelsellSsoConsent,
} from '@/api'
import { useAuthStore } from '@/store'
import { ss } from '@/utils/storage'

const props = defineProps<{ embedded?: boolean }>()
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const brand = computed(() => ({ siteName: authStore.siteName }))
const phase = ref<'preparing' | 'consent' | 'submitting' | 'cancelled' | 'error'>('preparing')
const pending = ref<ModelsellSsoConsent | null>(null)
const errorMessage = ref('')

function safeRedirect(value: unknown) {
  const path = String(value || '/home')
  return path.startsWith('/') && !path.startsWith('//') && !path.includes('\\') ? path : '/home'
}

onMounted(async () => {
  try {
    const code = String(route.query.code || '')
    const state = String(route.query.state || '')
    const siteOrigin = String(route.query.site_origin || '')
    const redirect = String(route.query.redirect || '/image')
    window.history.replaceState({}, document.title, route.path)
    if (!code || (props.embedded ? !siteOrigin : !state)) throw new Error(t('creation.embed.invalid'))
    const response = props.embedded
      ? await fetchEmbeddedModelsellSsoExchangeAPI({
        code, siteOrigin, redirect,
        callbackUrl: new URL('/auth/modelsell/callback', window.location.origin).toString(),
      })
      : await fetchModelsellSsoExchangeAPI({ code, state })
    if (response.data?.consentRequired === false) {
      phase.value = 'submitting'
      await finishLogin(response.data.token, response.data.redirect)
      return
    }
    if (response.data?.consentRequired !== true || !response.data.consentToken) throw new Error(t('creation.embed.failed'))
    pending.value = response.data
    phase.value = 'consent'
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : t('creation.embed.failed')
    phase.value = 'error'
  }
})

async function finishLogin(token: string | undefined, redirect?: string) {
  if (!token) throw new Error(t('creation.embed.failed'))
  authStore.setToken(token)
  await authStore.getUserInfo()
  ss.remove('loginRedirect')
  await router.replace(safeRedirect(redirect))
}

async function decide(consent: boolean) {
  if (phase.value !== 'consent' || !pending.value) return
  const consentToken = pending.value.consentToken
  pending.value = null
  phase.value = consent ? 'submitting' : 'cancelled'
  try {
    const response = await fetchModelsellSsoConsentAPI({ consentToken, consent })
    if (!consent) return
    await finishLogin(response.data.token, response.data.redirect)
  } catch (error) {
    // A failed cancellation still cannot create an account; the pending grant expires.
    if (!consent) return
    errorMessage.value = error instanceof Error ? error.message : t('creation.embed.failed')
    phase.value = 'error'
  }
}

function closeConsent(show: boolean) {
  if (!show) void decide(false)
}
</script>

<template>
  <main class="min-h-screen bg-[#0b0d10] text-white flex items-center justify-center px-6">
    <section class="max-w-md text-center" role="status" aria-live="polite">
      <div v-if="phase === 'preparing' || phase === 'submitting'" class="mx-auto mb-5 size-10 rounded-full border-2 border-white/20 border-t-white animate-spin" />
      <h1 class="text-xl font-semibold">{{ t('creation.consent.title', brand) }}</h1>
      <p v-if="phase === 'preparing' || phase === 'submitting'" class="mt-3 text-sm text-white/60">{{ t('creation.embed.entering') }}</p>
      <p v-else-if="phase === 'cancelled'" class="mt-3 text-sm text-white/60">{{ t('creation.consent.cancelled') }}</p>
      <template v-else-if="phase === 'error'">
        <p class="mt-3 text-sm text-white/80">{{ errorMessage }}</p>
        <p class="mt-3 text-sm text-white/60">{{ t('creation.consent.restart', brand) }}</p>
      </template>
    </section>
    <NModal
      :show="phase === 'consent'"
      preset="card"
      :title="t('creation.consent.title', brand)"
      :mask-closable="false"
      style="width: calc(100% - 32px); max-width: 480px"
      @update:show="closeConsent"
    >
      <p class="text-sm leading-6">{{ t('creation.consent.description', brand) }}</p>
      <div class="my-5 rounded-xl border border-current/10 bg-current/5 p-4 text-sm break-words">
        <p>{{ pending?.siteOrigin }}</p>
        <p v-if="pending?.username" class="mt-2">{{ pending.username }}</p>
        <p v-if="pending?.email" class="mt-1 opacity-70">{{ pending.email }}</p>
      </div>
      <ul class="list-disc pl-5 space-y-3 text-sm leading-6">
        <li>{{ t('creation.consent.identity') }}</li>
        <li>{{ t('creation.consent.account', brand) }}</li>
        <li>{{ t('creation.consent.credential', brand) }}</li>
        <li v-if="pending?.workspaceManagementRequired">{{ t('creation.consent.workspaceManagement', brand) }}</li>
      </ul>
      <div class="mt-6 flex justify-end gap-3">
        <button type="button" class="rounded-lg border border-current/20 px-4 py-2 text-sm" @click="decide(false)">{{ t('creation.consent.cancel') }}</button>
        <button type="button" class="rounded-lg bg-[#7c3aed] px-4 py-2 text-sm font-medium text-white" @click="decide(true)">{{ t('creation.consent.approve') }}</button>
      </div>
    </NModal>
  </main>
</template>
