<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { NAlert, NButton, NInput, NSelect, NSpin, useMessage } from 'naive-ui'
import { useModelsellSuppliers } from '@/composables/useModelsellSuppliers'
import { accountFeatures } from '@/constants/accountFeatures'

const message = useMessage()
const { loading, switching: saving, error, suppliers, selectedGroup, selectedRoutingStrategy, routingStrategies, loadSuppliers, selectSupplier } = useModelsellSuppliers()
const draftGroup = ref('')
const search = ref('')
const page = ref(1)
const pageSize = 12
const options = computed(() => suppliers.value.map(item => ({
  value: item.group,
  label: item.group === 'auto' ? '智能路由' : item.description ? `${item.description} · ${item.group}` : item.group,
})))
const currentLabel = computed(() => selectedGroup.value === 'auto'
  ? routingStrategies.value.find(item => item.strategy === selectedRoutingStrategy.value)?.name || '智能路由'
  : selectedGroup.value || '自定义路由')
const supplier = computed(() => suppliers.value.find(item => item.group === draftGroup.value))
const filteredModels = computed(() => (supplier.value?.models || []).filter(item => item.model.toLowerCase().includes(search.value.toLowerCase())))
const models = computed(() => filteredModels.value.slice((page.value - 1) * pageSize, page.value * pageSize))
const pageCount = computed(() => Math.max(1, Math.ceil(filteredModels.value.length / pageSize)))
const unavailable = computed(() => Boolean(selectedGroup.value && !suppliers.value.some(item => item.group === selectedGroup.value)))
function price(value?: number) {
  return typeof value === 'number' && Number.isFinite(value) ? `$${new Intl.NumberFormat('en-US', { maximumSignificantDigits: 6 }).format(value)}` : '—'
}

watch([selectedGroup, suppliers], () => {
  draftGroup.value = suppliers.value.some(item => item.group === selectedGroup.value) ? selectedGroup.value : ''
  page.value = 1
}, { immediate: true })

const load = () => loadSuppliers(true)

async function select() {
  if (saving.value || !supplier.value) return
  if (await selectSupplier(draftGroup.value)) {
    message.success('供应商已切换，新请求将按对应价格结算')
  }
}

onMounted(load)
</script>

<template>
  <section class="supplier-panel" aria-label="供应商与价格">
    <div class="supplier-heading">
      <div><strong>供应商与价格</strong><p>选择你在 ModelSell 账户中有权使用的分组</p></div>
      <NButton size="small" :disabled="loading || saving" @click="load">刷新</NButton>
    </div>
    <NAlert v-if="error" type="error" :bordered="false">{{ error }}</NAlert>
    <NSpin :show="loading">
      <div class="supplier-fields">
        <NAlert v-if="unavailable" type="warning" :bordered="false">当前分组 {{ selectedGroup }} 已不可用，请重新选择。</NAlert>
        <div class="supplier-control">
          <NSelect
            :value="draftGroup || null" :options="options" filterable placeholder="选择供应商分组"
            :disabled="loading || saving || !options.length" aria-label="供应商分组"
            @update:value="draftGroup = $event; page = 1; search = ''"
          />
          <NButton type="primary" :loading="saving" :disabled="loading || !supplier || draftGroup === selectedGroup" @click="select">使用此供应商</NButton>
        </div>
        <p class="supplier-help">当前使用：{{ currentLabel }}。切换保留原 Key 的配额和访问限制；排队中的旧分组任务可能需要重新提交。<span v-if="accountFeatures.teamSettings">团队画布沿用团队所有者的配置。</span></p>
        <template v-if="supplier && draftGroup !== 'auto'">
          <NInput :value="search" placeholder="搜索模型价格" aria-label="搜索模型价格" @update:value="search = $event; page = 1" />
          <div class="supplier-table-wrap">
            <table class="supplier-table">
              <thead><tr><th>模型</th><th>价格（美元）</th></tr></thead>
              <tbody>
                <tr v-for="model in models" :key="model.model">
                  <td>{{ model.model }}</td>
                  <td v-if="model.unit === 'USD/1M tokens'">输入 {{ price(model.input_price) }} / 输出 {{ price(model.output_price) }}<small>每百万 tokens</small></td>
                  <td v-else-if="model.unit === 'USD/request'">{{ price(model.request_price) }}<small>每次请求</small></td>
                  <td v-else-if="model.unit === 'USD/image'">{{ price(model.image_price) }}<small>每张图片</small></td>
                  <td v-else>按请求参数计价</td>
                </tr>
                <tr v-if="!models.length"><td colspan="2">没有匹配的模型</td></tr>
              </tbody>
            </table>
          </div>
          <div v-if="pageCount > 1" class="supplier-pagination">
            <NButton size="small" :disabled="page <= 1" @click="page--">上一页</NButton>
            <span>{{ page }} / {{ pageCount }}</span>
            <NButton size="small" :disabled="page >= pageCount" @click="page++">下一页</NButton>
          </div>
          <p class="supplier-help">已包含当前账户与模型对应的分组折扣。缓存、媒体用量和动态参数以 ModelSell 最终账单为准。</p>
        </template>
        <p v-else-if="draftGroup === 'auto'" class="supplier-help">自动路由的价格由实际选中的供应商决定；选择具体分组可查看对应模型价格。</p>
      </div>
    </NSpin>
  </section>
</template>

<style scoped>
.supplier-panel { display: flex; flex-direction: column; gap: 14px; padding: 16px; border: 1px solid var(--n-border-color); border-radius: 12px; }
.supplier-heading { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.supplier-heading strong { font-size: 14px; }
.supplier-heading p, .supplier-help, .supplier-pagination { color: var(--n-text-color-3); font-size: 12px; line-height: 1.7; }
.supplier-fields { display: flex; flex-direction: column; gap: 12px; }
.supplier-control { display: flex; align-items: center; gap: 10px; }
.supplier-control > :first-child { flex: 1; min-width: 0; }
.supplier-table-wrap { overflow-x: auto; }
.supplier-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.supplier-table th, .supplier-table td { padding: 9px 8px; text-align: left; border-bottom: 1px solid var(--n-border-color); overflow-wrap: anywhere; }
.supplier-table td:first-child { max-width: 210px; }
.supplier-table small { display: block; color: var(--n-text-color-3); }
.supplier-pagination { display: flex; justify-content: flex-end; align-items: center; gap: 12px; }
@media (max-width: 640px) { .supplier-control { flex-direction: column; align-items: stretch; } }
</style>
