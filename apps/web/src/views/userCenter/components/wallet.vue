<script setup lang="ts">
import {
  NButton,
  NCard,
  NDataTable,
  NDrawer,
  NDrawerContent,
  NGrid,
  NGridItem,
  NInput,
  NSelect,
  useMessage,
  NTabs,
  NTabPane,
} from "naive-ui"
import { computed, h, onMounted, reactive, ref } from "vue"
import { useBasicLayout } from "@/hooks/useBasicLayout"
import { useAuthStore, useAppStore, useGlobalStore } from "@/store"
import { fetchGetRechargeLogAPI, fetchGetUsageLogAPI, fetchGetUsageSummaryAPI, exportUsageLogAPI } from "@/api/balance"
import { fetchGetPackageAPI, fetchUseCramiAPI } from "@/api/crami"
import type { ResData } from "@/api/types"
import { formatDate } from "@/utils/date"
import { t } from '@/locales'
import { accountFeatures } from '@/constants/accountFeatures'

const { isSmallMd } = useBasicLayout()
const authStore = useAuthStore()
const appStore = useAppStore()
const globalStore = useGlobalStore()
const ms = useMessage()

// 获取当前语言
const isEnglish = computed(() => appStore.language === 'en-US')

// 获取多语言套餐名称
function getPkgName(item: any) {
  if (isEnglish.value && item?.name_en) return item.name_en
  return item?.name || ''
}
// 获取多语言套餐描述
function getPkgDes(item: any) {
  if (isEnglish.value && item?.des_en) return item.des_en
  return item?.des || ''
}

interface RechargeLog {
  uid: string
  rechargeType: number
  usesLeft: number
  paintCount: number
  balance: number
  createdAt: Date
}

interface UsageLog {
  id: number
  type: string
  amount: number
  balanceType: string
  remark: string
  createdAt: string
}

interface Rkg {
  name: string
  coverImg: string
  des: string
  rechargeType: number
  model3Count: number
  model4Count: number
  drawMjCount: number
  createdAt: Date
  price: number
}

const userBalance = computed(() => authStore.userBalance)
const currentPackageId = computed(() => Number((userBalance.value as any)?.packageId) || 0)
const loading = ref(false)
const code = ref("")
const showDrawer = ref(false)
const packageList = ref<Rkg[]>([])
const rechargeLoading = ref(false)
const usageLoading = ref(false)
const activeTab = ref<'recharge' | 'usage'>('recharge')
const usageOperatorName = ref('')
const exportLoading = ref(false)

type Dimension = 'detail' | 'project' | 'canvas' | 'operator'
type Period = 'today' | 'week' | 'month' | 'all'
const dimension = ref<Dimension>('detail')
const period = ref<Period>('month')
const summary = ref<{ totalCallCount: number; totalAmount: number }>({ totalCallCount: 0, totalAmount: 0 })

const paginationReg = reactive({
  page: 1,
  pageSize: 10,
  itemCount: 0,
  showSizePicker: true,
  pageSizes: [10, 20, 50],
  onChange: (page: number) => {
    paginationReg.page = page
    queryRechargeLog()
  },
  onUpdatePageSize: (pageSize: number) => {
    paginationReg.pageSize = pageSize
    paginationReg.page = 1
    queryRechargeLog()
  },
})

const paginationUsage = reactive({
  page: 1,
  pageSize: 10,
  itemCount: 0,
  showSizePicker: true,
  pageSizes: [10, 20, 50],
  onChange: (page: number) => {
    paginationUsage.page = page
    queryUsageLog()
  },
  onUpdatePageSize: (pageSize: number) => {
    paginationUsage.pageSize = pageSize
    paginationUsage.page = 1
    queryUsageLog()
  },
})

const rechargeColumns = computed(() => {
  return [
    {
      title: t('userCenter.orderId'),
      key: "uid",
    },
    {
      title: t('userCenter.rechargeType'),
      key: "rechargeType",
      render(row: RechargeLog) {
        return t(`userCenter.rechargeTypes.${row.rechargeType}`)
      },
    },

    {
      title: t('userCenter.creditsAmount'),
      key: "drawMjCount",
    },
    {
      title: t('userCenter.rechargeTime'),
      key: "createdAt",
      render(row: RechargeLog) {
        return formatDate(row.createdAt)
      },
    },
  ]
})

const usageColumns = computed(() => {
  if (dimension.value === 'project') {
    return [
      { title: t('userCenter.summaryProjectName'), key: 'name', render: (row: any) => row.name || '未归类' },
      { title: t('userCenter.summaryCallCount'), key: 'callCount' },
    ]
  }
  if (dimension.value === 'canvas') {
    return [
      { title: t('userCenter.summaryCanvasName'), key: 'name', render: (row: any) => row.name || '未归类' },
      { title: t('userCenter.summaryBelongsTo'), key: 'extra', render: (row: any) => row.extra || '-' },
      { title: t('userCenter.summaryCallCount'), key: 'callCount' },
    ]
  }
  if (dimension.value === 'operator') {
    return [
      { title: t('userCenter.operator'), key: 'name', render: (row: any) => row.name || '-' },
      { title: t('userCenter.summaryCallCount'), key: 'callCount' },
    ]
  }
  // 明细模式
  return [
    {
      title: t('userCenter.time'),
      key: "createdAt",
      width: 180,
      render(row: UsageLog) {
        return h('span', { style: { whiteSpace: 'nowrap' } }, formatDate(row.createdAt))
      },
    },
    {
      title: t('userCenter.operator'),
      key: "operatorName",
      width: 100,
      render(row: any) {
        return row.operatorName || '-'
      },
    },
    {
      title: t('userCenter.type'),
      key: "type",
      width: 100,
      render(row: UsageLog) {
        return t(`userCenter.usageTypes.${row.type}`) || row.type
      },
    },
    {
      title: t('userCenter.remark'),
      key: "remark",
      render(row: UsageLog) {
        return formatRemark(row.remark)
      }
    },
  ]
})

function formatRemark(remark: string) {
  if (!remark) return '-'
  return remark
    .replace(/【对话】/g, `[${t('userCenter.usageTypes.CHAT')}] `)
    .replace(/【画布:(.*?)】/g, `[${t('userCenter.usageTypes.CANVAS')}: $1] `)
    .replace(/【应用:(.*?)】/g, `[${t('userCenter.usageTypes.AGENT')}: $1] `)
    .replace(/【绘图】/g, `[${t('userCenter.usageTypes.PAINT')}] `)
    .replace(/【视频】/g, `[${t('userCenter.usageTypes.VIDEO')}] `)
    .replace(/【音乐】/g, `[${t('userCenter.usageTypes.MUSIC')}] `)
    .replace(/ \(团队成员操作\)/g, ` (${t('userCenter.teamActions.operator')})`)
}

const rechargeData = ref([])
const usageData = ref([])

async function queryRechargeLog() {
  rechargeLoading.value = true
  try {
  const res: ResData = await fetchGetRechargeLogAPI({
    page: paginationReg.page,
    size: paginationReg.pageSize,
  })
  const { rows, count } = res.data
    rechargeData.value = rows
    paginationReg.itemCount = count
  } finally {
    rechargeLoading.value = false
  }
}

async function queryUsageLog() {
  usageLoading.value = true
  try {
    const params: any = {
      page: paginationUsage.page,
      size: paginationUsage.pageSize,
      period: period.value,
    }
    if (usageOperatorName.value) params.operatorName = usageOperatorName.value

    if (dimension.value === 'detail') {
      const res: ResData = await fetchGetUsageLogAPI(params)
      const { rows, count, summary: sum } = res.data
      usageData.value = rows
      paginationUsage.itemCount = count
      summary.value = sum || { totalCallCount: 0, totalAmount: 0 }
    } else {
      const res: ResData = await fetchGetUsageSummaryAPI({ ...params, groupBy: dimension.value })
      const { rows, total, summary: sum } = res.data
      usageData.value = rows
      paginationUsage.itemCount = total
      summary.value = sum || { totalCallCount: 0, totalAmount: 0 }
    }
  } finally {
    usageLoading.value = false
  }
}

function handleUsageSearch() {
  paginationUsage.page = 1
  queryUsageLog()
}

function handleDimensionChange(val: Dimension) {
  dimension.value = val
  paginationUsage.page = 1
  queryUsageLog()
}

function handlePeriodChange(val: Period) {
  period.value = val
  paginationUsage.page = 1
  queryUsageLog()
}

async function handleExportUsageLog() {
  try {
    exportLoading.value = true
    const params: any = { period: period.value, mode: dimension.value === 'detail' ? 'detail' : 'summary' }
    if (usageOperatorName.value) params.operatorName = usageOperatorName.value
    if (dimension.value !== 'detail') params.groupBy = dimension.value

    const res: ResData = await exportUsageLogAPI(params)
    const rows = res.data?.rows || []

    let header = ''
    let csvRows: string[] = []
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`

    if (dimension.value === 'detail') {
      header = `${t('userCenter.time')},${t('userCenter.operator')},${t('userCenter.type')},${t('userCenter.changeAmount')},${t('userCenter.remark')}`
      csvRows = rows.map((r: any) => {
        const time = r.createdAt ? formatDate(r.createdAt) : ''
        const operator = r.operatorName || '-'
        const type = t(`userCenter.usageTypes.${r.type}`) || r.type || ''
        const amount = r.amount ?? ''
        const remark = formatRemark(r.remark || '')
        return [time, operator, type, amount, remark].map(esc).join(',')
      })
    } else if (dimension.value === 'project') {
      header = `${t('userCenter.summaryProjectName')},${t('userCenter.summaryCallCount')},${t('userCenter.summaryTotalAmount')}`
      csvRows = rows.map((r: any) => [r.name || t('userCenter.noProjectName'), r.callCount, r.totalAmount].map(esc).join(','))
    } else if (dimension.value === 'canvas') {
      header = `${t('userCenter.summaryCanvasName')},${t('userCenter.summaryBelongsTo')},${t('userCenter.summaryCallCount')},${t('userCenter.summaryTotalAmount')}`
      csvRows = rows.map((r: any) => [r.name || t('userCenter.noCanvasName'), r.extra || t('userCenter.noProject'), r.callCount, r.totalAmount].map(esc).join(','))
    } else {
      header = `${t('userCenter.operator')},${t('userCenter.summaryCallCount')},${t('userCenter.summaryTotalAmount')}`
      csvRows = rows.map((r: any) => [r.name || '-', r.callCount, r.totalAmount].map(esc).join(','))
    }

    const bom = '\uFEFF'
    const csv = bom + header + '\n' + csvRows.join('\n')

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `usage_${dimension.value}_${period.value}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
    ms.success(t('userCenter.exportSuccess'))
  } catch (error) {
    console.error('Export failed:', error)
    ms.error(t('common.failed'))
  } finally {
    exportLoading.value = false
  }
}

async function useCrami() {
  if (!code.value) return ms.warning(t('userCenter.pleaseEnterCode'))
  try {
    loading.value = true
    await fetchUseCramiAPI({ code: code.value })
    ms.success(t('userCenter.redeemSuccess'))
    queryRechargeLog()
    authStore.getUserInfo()
    loading.value = false
  } catch (error) {
    loading.value = false
  }
}

function openDrawer() {
  window.dispatchEvent(new Event('open-subscribe'))
}

async function openDrawerAfter() {
  const res: ResData = await fetchGetPackageAPI({ status: 1, size: 30 })
  packageList.value = res.data.rows
}

async function queryPackages() {
  const res: ResData = await fetchGetPackageAPI({ status: 1, size: 50 })
  packageList.value = res.data.rows
}

const currentPackageName = computed(() => {
  const id = currentPackageId.value
  if (!id) return t('userCenter.notActivated')
  const pkg = packageList.value.find((p: any) => p.id === id)
  if (!pkg) return `#${id}`
  return getPkgName(pkg)
})

// const buyCramiAddress = computed(() => authStore.globalConfig?.buyCramiAddress)

// function buyPackage() {
//   window.open(buyCramiAddress.value)
// }
function buyPackage(item: any) {
  globalStore.updateOrderInfo({ pkgInfo: item })
  globalStore.updatePayDialog(true)
}

function handleTabChange(value: 'recharge' | 'usage') {
  activeTab.value = value
  if (value === 'recharge') {
    queryRechargeLog()
  } else {
    queryUsageLog()
  }
}

onMounted(() => {
  queryRechargeLog()
  queryPackages()
})
</script>

<template>
  <div class="pb-[10px] flex flex-col h-full bg-transparent">
    <!-- Top Stats Cards -->
    <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
      <!-- MJ Balance -->
      <div class="bg-[#1c1c1e] rounded-2xl border border-white/5 p-5 flex items-center justify-between relative overflow-hidden group">
        <div class="absolute right-0 top-0 p-4 opacity-5 group-hover:opacity-10 transition-opacity">
          <SvgIcon icon="mingcute:lightning-fill" class="text-[80px]" />
        </div>
        <div class="flex flex-col z-10">
          <span class="text-gray-400 text-sm mb-1">{{ t('userCenter.creditsBalance') }}</span>
          <div class="flex items-baseline gap-1">
            <span class="text-3xl font-bold text-teal-400">{{ userBalance.sumDrawMjCount ?? 0 }}</span>
            <span class="text-xs text-gray-500">{{ t('userCenter.points') }}</span>
          </div>
        </div>
        <div class="w-12 h-12 rounded-full bg-teal-500/10 flex items-center justify-center text-teal-400 z-10">
          <SvgIcon icon="mingcute:lightning-fill" class="text-2xl" />
        </div>
      </div>

      <!-- Package Info -->
      <div class="bg-[#1c1c1e] rounded-2xl border border-white/5 p-5 flex items-center justify-between relative overflow-hidden group">
        <div class="absolute right-0 top-0 p-4 opacity-5 group-hover:opacity-10 transition-opacity">
          <SvgIcon icon="mingcute:vip-2-fill" class="text-[80px]" />
        </div>
        <div class="flex flex-col z-10">
          <span class="text-gray-400 text-sm mb-1">{{ t('userCenter.currentPlanExpiry') }}</span>
          <div class="flex flex-col">
            <span class="text-xl font-bold text-white mb-1">{{ currentPackageName }}</span>
            <span class="text-xs text-gray-500">{{ userBalance.expirationTime ?? t('userCenter.notActivated') }}</span>
          </div>
        </div>
        <div class="w-12 h-12 rounded-full bg-purple-500/10 flex items-center justify-center text-purple-400 z-10">
          <SvgIcon icon="mingcute:vip-2-fill" class="text-2xl" />
        </div>
      </div>
    </div>

    <!-- Redeem Section -->
    <div class="bg-[#1c1c1e] rounded-2xl border border-white/5 p-5 mb-6 flex flex-col md:flex-row items-center gap-4">
      <div class="flex-1 w-full">
        <n-input-group>
          <NInput
            v-model:value="code"
            :placeholder="t('userCenter.enterRedeemCode')"
            class="dark-input !bg-black/20"
          />
          <NButton
            type="primary"
            :loading="loading"
            @click="useCrami"
            class="dark-button !rounded-r-lg !h-[34px]"
          >
            {{ t('userCenter.redeemNow') }}
          </NButton>
        </n-input-group>
      </div>
      <NButton v-if="accountFeatures.subscriptions" type="primary" secondary class="!bg-teal-500/10 !text-teal-400 border border-teal-500/20" @click="openDrawer">
        <template #icon><SvgIcon icon="mingcute:vip-1-line" /></template>
        {{ t('userCenter.subscribe') }}
      </NButton>
    </div>

    <!-- Records Tabs -->
    <div class="bg-[#1c1c1e] rounded-2xl border border-white/5 p-6 flex-1 min-h-[300px]">
      <NTabs
        type="line"
        animated
        :value="activeTab"
        @update:value="handleTabChange"
        :tab-style="{ color: '#9ca3af', '--n-tab-text-color-active': '#fff', '--n-bar-color': '#14b8a6' }"
      >
        <NTabPane name="recharge" :tab="t('userCenter.rechargeRecords')">
          <NDataTable
            :columns="rechargeColumns"
            :loading="rechargeLoading"
            :data="rechargeData"
            :pagination="paginationReg"
            remote
            class="dark-table"
            :bordered="false"
          />
        </NTabPane>
        <NTabPane name="usage" :tab="t('userCenter.usageRecords')">
          <!-- 第一行：维度/时间 Select + 操作人搜索 + 导出 -->
          <div class="flex flex-wrap items-center gap-2 mb-4">
            <!-- 维度 -->
            <NSelect
              :value="dimension"
              size="small"
              :options="[
                { label: t('userCenter.dimensionDetail'), value: 'detail' },
                { label: t('userCenter.dimensionByProject'), value: 'project' },
                { label: t('userCenter.dimensionByCanvas'), value: 'canvas' },
                { label: t('userCenter.dimensionByOperator'), value: 'operator' },
              ]"
              class="!w-[120px]"
              :consistent-menu-width="false"
              @update:value="handleDimensionChange"
            />
            <!-- 时间 -->
            <NSelect
              :value="period"
              size="small"
              :options="[
                { label: t('userCenter.periodToday'), value: 'today' },
                { label: t('userCenter.periodWeek'), value: 'week' },
                { label: t('userCenter.periodMonth'), value: 'month' },
                { label: t('userCenter.periodAll'), value: 'all' },
              ]"
              class="!w-[90px]"
              :consistent-menu-width="false"
              @update:value="handlePeriodChange"
            />
            <!-- 操作人搜索 -->
            <NInput
              v-model:value="usageOperatorName"
              :placeholder="t('userCenter.operatorFilterPlaceholder')"
              class="dark-input !max-w-[180px]"
              size="small"
              clearable
              @keyup.enter="handleUsageSearch"
            />
            <NButton type="primary" size="small" @click="handleUsageSearch" class="!bg-teal-500/80 !border-none">
              {{ t('userCenter.search') }}
            </NButton>
            <div class="flex-1" />
            <NButton type="primary" secondary size="small" :loading="exportLoading" @click="handleExportUsageLog" class="!bg-teal-500/10 !text-teal-400 !border-teal-500/20">
              <template #icon><SvgIcon icon="mingcute:download-2-line" /></template>
              {{ t('userCenter.exportRecords') }}
            </NButton>
          </div>
          <!-- Summary Cards：全维度常驻 -->
          <div class="flex items-center gap-8 mb-4 px-1">
            <div class="flex items-baseline gap-2">
              <span class="text-sm text-gray-400">{{ t('userCenter.summaryTotalCalls') }}：</span>
              <span class="text-2xl font-bold text-teal-400">{{ summary.totalCallCount }}</span>
            </div>
          </div>
          <NDataTable
            :columns="usageColumns"
            :loading="usageLoading"
            :data="usageData"
            :pagination="paginationUsage"
            remote
            class="dark-table"
            :bordered="false"
          />
        </NTabPane>
      </NTabs>
    </div>

    <!-- Drawer (Keep original logic but maybe style later) -->
    <NDrawer
      v-model:show="showDrawer"
      :width="isSmallMd ? '100%' : 502"
      :on-after-enter="openDrawerAfter"
    >
      <NDrawerContent :title="t('userCenter.purchasePackage')" closable>
        <NGrid :x-gap="15" :y-gap="15" :cols="isSmallMd ? 1 : 2" class="mt-3">
          <NGridItem v-for="(item, index) in packageList" :key="index">
            <NCard size="small" embedded>
              <template #header>
                <div class="relative">
                  <b>{{ getPkgName(item) }}</b>
                </div>
              </template>
              <template #cover>
                <img :src="item.coverImg" />
              </template>
              <div>
                <p>{{ getPkgDes(item) }}</p>
                <div class="flex justify-between items-end min-h-28">
                  <span class="text-sm font-bold mr-1">{{ t('userCenter.basicModelQuota') }}</span>
                  <span class="font-bold">{{ item.model3Count }}</span>
                </div>
                <div class="flex justify-between items-end min-h-28">
                  <span class="text-sm font-bold mr-1">{{ t('userCenter.advancedModelQuota') }}</span>
                  <span class="font-bold">{{ item.model4Count }}</span>
                </div>
                <div class="flex justify-between items-end min-h-28">
                  <span class="text-sm font-bold mr-1">{{ t('userCenter.artQuota') }}</span>
                  <span class="font-bold">{{ item.drawMjCount }}</span>
                </div>
                <div class="flex justify-between items-end mt-5">
                  <i class="text-xl text-[red] font-bold">{{
                    `￥${item.price}`
                  }}</i>
                  <NButton
                    type="primary"
                    dashed
                    size="small"
                    @click="buyPackage(item)"
                  >
                    {{ t('userCenter.buyPackage') }}
                  </NButton>
                </div>
              </div>
            </NCard>
          </NGridItem>
        </NGrid>
      </NDrawerContent>
    </NDrawer>
  </div>
</template>

<style scoped>
:deep(.dark-input) {
  background-color: rgba(0, 0, 0, 0.2) !important;
  border: 1px solid rgba(255, 255, 255, 0.1) !important;
  color: #fff !important;
}
:deep(.dark-input:hover), :deep(.dark-input.n-input--focus) {
  border-color: rgba(20, 184, 166, 0.5) !important;
}
:deep(.dark-button) {
  background-color: #14b8a6;
  border: none;
}
:deep(.dark-button:hover) {
  background-color: #0d9488;
}

/* Dark Table Styles */
:deep(.dark-table .n-data-table-th) {
  background-color: rgba(255, 255, 255, 0.05) !important;
  color: #9ca3af !important;
  border-bottom: 1px solid rgba(255, 255, 255, 0.05) !important;
}
:deep(.dark-table .n-data-table-td) {
  background-color: transparent !important;
  color: #e5e7eb !important;
  border-bottom: 1px solid rgba(255, 255, 255, 0.05) !important;
}
:deep(.dark-table .n-data-table-td--hover) {
  background-color: rgba(255, 255, 255, 0.05) !important;
}
:deep(.n-pagination .n-pagination-item) {
  color: #9ca3af !important;
  background: transparent !important;
  border: 1px solid rgba(255, 255, 255, 0.1) !important;
}
:deep(.n-pagination .n-pagination-item--active) {
  color: #14b8a6 !important;
  border-color: #14b8a6 !important;
}
</style>
