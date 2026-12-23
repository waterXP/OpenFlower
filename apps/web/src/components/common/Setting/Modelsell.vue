<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { NAlert, NButton, NInput, NPopconfirm, NSpin, useMessage } from 'naive-ui'
import {
  deleteModelsellCredential,
  saveModelsellCredential,
  testModelsellConnection,
  type ModelsellCredentialStatus,
  type ModelsellExecutionMode,
} from '@/api/modelsell'
import { useModelsellMode } from '@/composables/useModelsellMode'
import { useAuthStore } from '@/store'
import { accountFeatures } from '@/constants/accountFeatures'
import ModelsellSuppliers from './ModelsellSuppliers.vue'
import KmModelCatalog from './KmModelCatalog.vue'

const message = useMessage()
const auth = useAuthStore()
const loading = ref(false)
const saving = ref(false)
const testing = ref(false)
const configuringKey = ref(false)
const apiKey = ref('')
const baseUrl = ref('https://www.modelsell.com')
const { status: sharedStatus, applyStatus, loadModelsellMode, switchModelsellMode, switching } = useModelsellMode()
const status = ref<ModelsellCredentialStatus>({
  baseUrl: 'https://www.modelsell.com',
  enabled: false,
  hasApiKey: false,
  maskedApiKey: '',
  updatedAt: null,
  executionMode: 'platform_subscription',
})

const keyPlaceholder = computed(() => status.value.maskedApiKey || '输入自有KEY')
const showCredentialConfig = computed(() => status.value.executionMode === 'modelsell_key' || configuringKey.value)

watch(sharedStatus, (next) => {
  if (next) status.value = next
})

async function loadStatus() {
  loading.value = true
  try {
    const next = await loadModelsellMode(true)
    status.value = next
    baseUrl.value = next.baseUrl || 'https://www.modelsell.com'
    configuringKey.value = false
  } finally {
    loading.value = false
  }
}

async function save() {
  if (!baseUrl.value.trim()) {
    message.warning('请先填写 API 服务地址')
    return
  }
  if (!status.value.hasApiKey && !apiKey.value.trim()) {
    message.warning('请先填写自有KEY')
    return
  }
  saving.value = true
  try {
    const response = await saveModelsellCredential({
      baseUrl: baseUrl.value.trim(),
      apiKey: apiKey.value.trim() || undefined,
      enabled: status.value.executionMode === 'modelsell_key' || configuringKey.value,
    })
    status.value = response.data
    applyStatus(response.data)
    baseUrl.value = response.data.baseUrl
    apiKey.value = ''
    message.success('自有KEY配置已保存')
  } finally {
    saving.value = false
  }
}

async function selectMode(mode: ModelsellExecutionMode) {
  if (mode === status.value.executionMode) {
    if (mode === 'platform_subscription') configuringKey.value = false
    return
  }
  if (mode === 'modelsell_key' && !status.value.hasApiKey) {
    if (!apiKey.value.trim()) {
      configuringKey.value = true
      return
    }
    saving.value = true
    try {
      const response = await saveModelsellCredential({
        baseUrl: baseUrl.value.trim(),
        apiKey: apiKey.value.trim(),
        enabled: true,
      })
      status.value = response.data
      applyStatus(response.data)
      apiKey.value = ''
      configuringKey.value = false
      message.success('自有KEY已保存并启用')
      return
    } finally {
      saving.value = false
    }
  }
  const next = await switchModelsellMode(mode)
  status.value = next
  configuringKey.value = false
  message.success(mode === 'modelsell_key' ? '已切换为自有KEY模式' : '已切换为平台订阅模式')
}

async function testConnection() {
  testing.value = true
  try {
    const response = await testModelsellConnection()
    message.success(`连接成功，耗时 ${response.data.latencyMs} ms`)
  } finally {
    testing.value = false
  }
}

async function remove() {
  const response = await deleteModelsellCredential()
  status.value = response.data
  applyStatus(response.data)
  apiKey.value = ''
  message.success('自有KEY已删除')
}

onMounted(() => {
  if (accountFeatures.personalKey || !auth.userInfo.km) return loadStatus()
})
</script>

<template>
  <NSpin :show="loading">
    <div v-if="accountFeatures.personalKey" class="modelsell-panel">
      <div class="modelsell-heading">
        <div>
          <div class="modelsell-title">模型使用模式</div>
          <div class="modelsell-subtitle">选择使用自有KEY，或由平台订阅额度统一结算</div>
        </div>
        <div class="modelsell-status" :class="{ active: status.executionMode === 'modelsell_key' }">
          {{ status.executionMode === 'modelsell_key' ? '自有KEY' : '平台订阅' }}
        </div>
      </div>

      <div class="mode-grid" :class="{ switching }">
        <button
          type="button"
          class="mode-card"
          :class="{ selected: status.executionMode === 'modelsell_key' }"
          :aria-pressed="status.executionMode === 'modelsell_key'"
          @click="selectMode('modelsell_key')"
        >
          <span class="mode-card__icon key">K</span>
          <span class="mode-card__copy">
            <strong>自有KEY</strong>
            <small>使用你的 Key，调用不扣平台额度</small>
          </span>
          <span class="mode-card__check">✓</span>
        </button>
        <button
          type="button"
          class="mode-card"
          :class="{ selected: status.executionMode === 'platform_subscription' }"
          :aria-pressed="status.executionMode === 'platform_subscription'"
          @click="selectMode('platform_subscription')"
        >
          <span class="mode-card__icon platform">P</span>
          <span class="mode-card__copy">
            <strong>平台订阅</strong>
            <small>使用平台通道，按订阅额度结算</small>
          </span>
          <span class="mode-card__check">✓</span>
        </button>
      </div>

      <div v-if="showCredentialConfig" class="modelsell-card">
        <div class="modelsell-field">
          <div class="modelsell-label">服务地址</div>
          <NInput v-model:value="baseUrl" placeholder="https://api.example.com" />
          <div class="modelsell-help">图片、视频和其他模型请求都会使用此地址；可填写服务根地址或以 /v1 结尾的地址。</div>
        </div>

        <div class="modelsell-field">
          <div class="modelsell-label">API Key</div>
          <NInput v-model:value="apiKey" type="password" show-password-on="click" :placeholder="keyPlaceholder" autocomplete="new-password" />
          <div class="modelsell-help">保存后仅显示末四位；留空保存不会替换现有 Key。</div>
        </div>

        <div v-if="accountFeatures.teamSettings" class="modelsell-help">团队画布使用团队所有者选择的模式与凭据。</div>
      </div>

      <ModelsellSuppliers v-if="status.supplierSelectionSupported && status.executionMode === 'modelsell_key'" :key="status.baseUrl" />
      <NAlert v-if="status.supplierAuthorizationRequired && status.executionMode === 'modelsell_key'" type="info" :bordered="false">选择供应商需要重新通过 ModelSell 授权登录，授权范围仅限你的 {{ auth.siteName }} 工作区 API Key。</NAlert>

      <NAlert v-if="showCredentialConfig" type="warning" :bordered="false">
        自有KEY模式下，图片、视频和画布会严格使用你配置的地址和 Key，失败不会回退平台；平台订阅模式则使用平台通道并正常扣除订阅额度。
      </NAlert>

      <NAlert v-else type="info" :bordered="false">
        当前使用平台订阅模式，模型请求通过平台通道执行并按订阅额度结算。
      </NAlert>

      <div v-if="showCredentialConfig" class="modelsell-actions">
        <NButton type="primary" :loading="saving" @click="save">保存配置</NButton>
        <NButton :loading="testing" :disabled="!status.hasApiKey" @click="testConnection">测试 LLM 连接</NButton>
        <NPopconfirm v-if="status.hasApiKey" @positive-click="remove">
          <template #trigger><NButton tertiary type="error">删除 Key</NButton></template>
          删除后将关闭自有KEY模式，是否继续？
        </NPopconfirm>
      </div>

      <KmModelCatalog />
    </div>
    <div v-else class="modelsell-panel">
      <KmModelCatalog v-if="auth.userInfo.km" />
      <template v-else>
        <div class="modelsell-title">模型使用模式</div>
        <div v-if="!loading" class="modelsell-subtitle">
          {{ status.executionMode === 'platform_subscription' ? '当前使用平台提供的模型服务。' : '当前沿用已保存的模型配置。' }}
        </div>
      </template>
    </div>
  </NSpin>
</template>

<style scoped>
.modelsell-panel { min-height: 300px; padding: 20px 16px 12px; display: flex; flex-direction: column; gap: 18px; }
.modelsell-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.modelsell-title { font-size: 18px; font-weight: 650; letter-spacing: -.02em; }
.modelsell-subtitle, .modelsell-help { color: var(--n-text-color-3); font-size: 12px; line-height: 1.6; }
.modelsell-status { flex: 0 0 auto; border-radius: 999px; padding: 4px 10px; background: rgba(120,120,128,.12); font-size: 12px; }
.modelsell-status.active { color: #087f5b; background: rgba(18,184,134,.14); }
.modelsell-card { display: flex; flex-direction: column; gap: 16px; padding: 16px; border: 1px solid var(--n-border-color); border-radius: 12px; background: rgba(127,127,127,.035); }
.modelsell-field { display: flex; flex-direction: column; gap: 7px; }
.modelsell-label { font-size: 13px; font-weight: 600; }
.mode-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.mode-grid.switching { pointer-events: none; opacity: .7; }
.mode-card { display: flex; align-items: center; gap: 12px; min-height: 82px; padding: 14px; color: inherit; text-align: left; border: 1px solid var(--n-border-color); border-radius: 14px; background: rgba(127,127,127,.035); transition: border-color .2s, background .2s, transform .2s; }
.mode-card:hover { border-color: rgba(237,207,131,.55); transform: translateY(-1px); }
.mode-card.selected { border-color: #edcf83; background: rgba(237,207,131,.1); box-shadow: inset 0 0 0 1px rgba(237,207,131,.16); }
.mode-card__icon { display: grid; place-items: center; width: 34px; height: 34px; flex: 0 0 34px; border-radius: 10px; color: #fff; font-weight: 750; }
.mode-card__icon.key { color: #171610; background: linear-gradient(135deg, #edcf83, #d7b667); }
.mode-card__icon.platform { color: #171610; background: linear-gradient(135deg, #edcf83, #b59753); }
.mode-card__copy { display: flex; min-width: 0; flex: 1; flex-direction: column; gap: 3px; }
.mode-card__copy strong { font-size: 13px; }
.mode-card__copy small { color: var(--n-text-color-3); font-size: 11px; line-height: 1.45; }
.mode-card__check { color: transparent; font-weight: 800; }
.mode-card.selected .mode-card__check { color: #edcf83; }
.modelsell-actions { display: flex; flex-wrap: wrap; gap: 10px; }
@media (max-width: 640px) {
  .modelsell-panel { padding: 12px 0; gap: 12px; }
  .modelsell-status { display: none; }
  .mode-grid { grid-template-columns: 1fr; gap: 8px; }
  .mode-card { padding: 10px; gap: 8px; min-height: 70px; }
}
</style>
