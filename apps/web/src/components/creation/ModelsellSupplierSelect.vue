<script setup lang="ts">
import { computed, h, inject, watch } from 'vue'
import { NButton, NSelect, useMessage, type SelectFilter, type SelectRenderLabel } from 'naive-ui'
import type { ModelsellRoutingStrategy } from '@/api/modelsell'
import { modelsellSupplierEditableKey, useModelsellSuppliers } from '@/composables/useModelsellSuppliers'

const props = withDefaults(defineProps<{ model?: string | number | null; disabled?: boolean; dark?: boolean; inline?: boolean }>(), { model: null, disabled: false, dark: false, inline: false })
const message = useMessage()
const editable = inject(modelsellSupplierEditableKey, computed(() => true))
const { status, suppliers, selectedGroup, selectedRoutingStrategy, routingStrategies, loaded, loading, switching, error, loadSuppliers, selectSupplier } = useModelsellSuppliers()
const visible = computed(() => status.value?.executionMode === 'modelsell_key')
const supported = computed(() => Boolean(status.value?.supplierSelectionSupported))
const model = computed(() => String(props.model ?? '').trim())
const modelSuppliers = computed(() => {
  if (!model.value) return []
  const matching = suppliers.value.filter(item => item.models.some(price => price.model === model.value))
  // Auto routing has no price list of its own. Offer it when the catalog has
  // a route for this model, preserving the server's option order.
  return matching.length ? suppliers.value.filter(item => item.group === 'auto' || matching.includes(item)) : []
})
const supplierOptions = computed(() => modelSuppliers.value.filter(item => item.group !== 'auto').map(item => ({
  value: item.group,
  label: item.group,
  description: item.description?.trim() || '',
  group: item.group,
})))
const routingOptions = computed(() => modelSuppliers.value.some(item => item.group === 'auto') ? routingStrategies.value.map((item, index) => ({
  // Numeric option IDs cannot collide with provider group names, which are strings.
  value: index,
  label: item.name,
  description: item.description,
  group: 'auto',
  routingStrategy: item.strategy,
})) : [])
const legacyAutoOption = { value: 'auto', label: '智能路由', description: '自动选择可用供应商，按实际供应商结算。', group: 'auto' }
const selectableOptions = computed(() => routingOptions.value.length
  ? [...routingOptions.value, ...supplierOptions.value]
  : [...(modelSuppliers.value.some(item => item.group === 'auto') ? [legacyAutoOption] : []), ...supplierOptions.value])
const options = computed(() => routingOptions.value.length ? [
  { type: 'group' as const, key: 'smart-routing', label: '智能路由', children: routingOptions.value },
  ...(supplierOptions.value.length ? [{ type: 'group' as const, key: 'fixed-suppliers', label: '供应商', children: supplierOptions.value }] : []),
] : selectableOptions.value)
const renderSupplierLabel: SelectRenderLabel = option => h('span', { class: 'model-supplier-option' }, [
  h('span', { class: 'model-supplier-option__name' }, String(option.label || '')),
  option.description ? h('span', { class: 'model-supplier-option__description' }, String(option.description)) : null,
])
const filterSupplier: SelectFilter = (pattern, option) => `${option.label || ''} ${option.description || ''}`.toLocaleLowerCase().includes(pattern.trim().toLocaleLowerCase())
const fallbackOption = (value: string | number) => value === 'auto' ? legacyAutoOption : { value, label: String(value) }
const selectedValue = computed(() => {
  if (!loaded.value || !selectableOptions.value.length) return null
  // Older auto keys keep their existing policy until the user chooses a strategy.
  const value = selectedGroup.value === 'auto' && selectedRoutingStrategy.value
    ? routingOptions.value.find(item => item.routingStrategy === selectedRoutingStrategy.value)?.value ?? null
    : selectedGroup.value
  return selectableOptions.value.some(item => item.value === value) || (value === 'auto' && routingOptions.value.length) ? value : null
})
const unavailable = computed(() => Boolean(model.value && loaded.value && selectedGroup.value && selectedValue.value === null))
const selectionWarning = computed(() => {
  if (!unavailable.value) return ''
  if (!selectableOptions.value.length) return '当前模型暂无可用供应商'
  return suppliers.value.some(item => item.group === selectedGroup.value)
    ? '当前供应商不支持此模型，请重新选择。'
    : '当前供应商已不可用，请重新选择。'
})
const placeholder = computed(() => {
  if (loading.value) return '正在加载供应商…'
  if (!model.value) return '请先选择模型'
  if (loaded.value && !selectableOptions.value.length) return '当前模型暂无可用供应商'
  return selectionWarning.value || '选择供应商'
})

watch(() => [editable.value, status.value?.executionMode, status.value?.supplierSelectionSupported, status.value?.baseUrl, status.value?.managementWorkspaceId], () => {
  if (editable.value && visible.value && supported.value) void loadSuppliers()
}, { immediate: true })

async function select(value: string | number) {
  if (props.disabled || !editable.value || switching.value || loading.value || !selectableOptions.value.some(item => item.value === value)) return
  // Read the mapped option instead of interpreting provider names as route IDs.
  const selected = selectableOptions.value.find(item => item.value === value)
  if (!selected) return
  if (await selectSupplier(selected.group, 'routingStrategy' in selected ? selected.routingStrategy as ModelsellRoutingStrategy : undefined)) message.success('供应商已切换')
}
</script>

<template>
  <div v-if="visible" class="model-supplier" :class="{ 'model-supplier--dark': dark, 'model-supplier--inline': inline }" :title="inline ? error || selectionWarning || '供应商：切换后应用于当前 Key 的所有新请求' : undefined" @pointerdown.stop @click.stop>
    <div v-if="!inline" class="model-supplier__heading">
      <span>供应商</span>
      <NButton v-if="editable && supported" text size="tiny" :disabled="loading || switching || disabled" aria-label="刷新供应商" @click="loadSuppliers(true)">刷新</NButton>
    </div>
    <template v-if="!editable">
      <p class="model-supplier__help">当前画布使用所有者的供应商配置，请联系所有者切换。</p>
    </template>
    <template v-else-if="supported">
      <NSelect
        :value="selectedValue"
        :options="options" :placeholder="placeholder" filterable size="small"
        :render-label="renderSupplierLabel" :filter="filterSupplier"
        :fallback-option="fallbackOption"
        :menu-props="{ class: 'model-supplier-menu' }"
        :theme-overrides="{ peers: { InternalSelectMenu: { height: 'min(420px, calc(100vh - 120px))' } } }"
        :loading="loading || switching" :disabled="disabled || loading || switching || !selectableOptions.length"
        :consistent-menu-width="false" :show-checkmark="true" aria-label="供应商"
        @update:value="select"
      />
      <NButton v-if="inline && error" text size="tiny" :disabled="loading || switching || disabled" aria-label="重试加载供应商" @click="loadSuppliers(true)">重试</NButton>
      <p v-else-if="error" class="model-supplier__error" role="alert">{{ error }}</p>
      <p v-else-if="unavailable && !inline" class="model-supplier__error" role="alert">{{ selectionWarning }}</p>
      <p v-else-if="!inline" class="model-supplier__help">{{ loaded && !selectedGroup ? '当前为自定义路由。' : '' }}切换后应用于当前 Key 的所有新请求。</p>
    </template>
    <p v-else class="model-supplier__help">{{ inline ? '需 ModelSell 授权' : status?.supplierAuthorizationRequired ? '请重新通过 ModelSell 授权登录后选择供应商。' : '通过 ModelSell 授权登录后可选择供应商。' }}</p>
  </div>
</template>

<style scoped>
.model-supplier { display: flex; min-width: 0; width: 100%; flex-direction: column; gap: 6px; margin-top: 10px; }
.model-supplier--inline { width: auto; flex-direction: row; align-items: center; margin-top: 0; }
.model-supplier--inline :deep(.n-select) { min-width: 0; flex: 1; }
.model-supplier__heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 12px; font-weight: 600; }
.model-supplier__help, .model-supplier__error { margin: 0; font-size: 11px; line-height: 1.6; }
.model-supplier__help { color: #80818a; }
.model-supplier__error { color: #d84a4a; }
.model-supplier--dark { color: rgba(255, 255, 255, .9); }
.model-supplier--dark :deep(.n-base-selection) { --n-color: rgba(255, 255, 255, .08); --n-color-active: #242424; --n-text-color: rgba(255, 255, 255, .9); --n-border: 1px solid rgba(255, 255, 255, .12); }
:global(.model-supplier-option) { display: flex; min-width: 0; flex-direction: column; }
:global(.model-supplier-option__name) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* NSelect uses the same label renderer in the trigger and teleported menu. */
:global(.model-supplier-option__description) { display: none; }
:global(.model-supplier-menu) { width: 300px; max-width: calc(100vw - 24px); }
:global(.model-supplier-menu .n-base-select-option__content) { flex: 1; min-width: 0; }
:global(.model-supplier-menu .model-supplier-option) { gap: 3px; padding: 7px 0; }
:global(.model-supplier-menu .model-supplier-option__name) { font-size: 13px; font-weight: 600; line-height: 20px; white-space: normal; overflow-wrap: anywhere; }
:global(.model-supplier-menu .model-supplier-option__description) { display: block; color: var(--n-option-text-color); font-size: 12px; line-height: 18px; white-space: normal; overflow-wrap: anywhere; opacity: .6; }
</style>
