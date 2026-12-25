<template>
  <WishLayoutSilder
    hideBorder
    :width="isMobile ? winWidth - 10 : 0"
  >
    <template #slider>
      <div class="h-full bg-[#F7F7FA] dark:bg-[#18181C]">
        <div class="h-full overflow-hidden relative bg-[#fff] dark:bg-[#18181C] primaryRadius box-border">
          <div
            class="relative"
            :class="`h-[calc(100%-50px)]`"
          >
            <WishScrollBar
              hide-bg
            >
              <div class="text-[16px] font-[600] text-[#000] dark:text-[#fff] text-center pt-[20px] pb-[0px]">
                Midjourney批量创建任务
              </div>
              <div class="p-4 flex flex-col space-y-[10px]">
                <!-- 任务名称 -->
                <div class="step1 flex bg-[#F5F6F8] dark:bg-[#353944] flex-col primaryRadius overflow-hidden">
                  <NInput
                    v-model:value="formValue.name"
                    type="text"
                    placeholder="请输入任务名称"
                    round
                    clearable
                    :bordered="false"
                    class="!bg-[transparent]"
                  />
                </div>

                <NTabs v-model:value="activeTab" type="segment" class="">
                  <NTabPane name="ai-assist" tab="AI辅助生成">
                       <!-- 基础提示词 -->
                <div class="step2 flex bg-[#F5F6F8] dark:bg-[#353944] flex-col primaryRadius overflow-hidden">
                  <NInput
                    v-model:value="formValue.basePrompt"
                    type="textarea"
                    placeholder="请输入基础提示词"
                    round
                    clearable
                    :bordered="false"
                    :autosize="{ minRows: 5, maxRows: 8 }"
                    class="!bg-[transparent]"
                  />
                  <WishDrivider />
                  <div class="flex items-center text-[#757B86] pl-[10px] pt-[0] pb-[10px] justify-between text-[12px]">
                    <div class="flex items-center space-x-[15px]">
                      <NPopover
                        trigger="hover"
                        :arrow-class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`"
                        :class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`"
                      >
                        <template #trigger>
                          <SvgIcon icon="tabler:message-report" />
                        </template>
                        <div class="text text-[white] dark:text-[#000]">
                          基础提示词将作为每个任务的基础描述
                        </div>
                      </NPopover>
                    </div>
                    <div class="flex items-center pr-[10px]">
                      <span class="flex items-center space-x-[5px] cursor-pointer" @click="formValue.basePrompt = ''">
                        清空
                      </span>
                    </div>
                  </div>
                </div>

                <!-- 优化提示词 -->
                <div class="step3 flex bg-[#F5F6F8] dark:bg-[#353944] flex-col primaryRadius overflow-hidden mt-[10px]">
                  <NInput
                    v-model:value="formValue.optimizePrompt"
                    type="textarea"
                    placeholder="输入优化提示词，如：每个提示词替换一个风景的效果，如海滩，沙漠等"
                    round
                    clearable
                    :bordered="false"
                    :autosize="{ minRows: 5, maxRows: 8 }"
                    class="!bg-[transparent]"
                  />
                  <WishDrivider />
                  <div class="flex items-center text-[#757B86] pl-[10px] pt-[0] pb-[10px] justify-between text-[12px]">
                    <div class="flex items-center space-x-[15px]">
                      <NPopover
                        trigger="hover"
                        :arrow-class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`"
                        :class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`"
                      >
                        <template #trigger>
                          <SvgIcon icon="tabler:message-report" />
                        </template>
                        <div class="text text-[white] dark:text-[#000]">
                          输入优化提示词，会根据基础提示词和生成数量自动生成多个任务的提示词
                        </div>
                      </NPopover>
                    </div>
                    <div class="flex items-center pr-[10px]">
                      <span class="flex items-center space-x-[5px] cursor-pointer" @click="formValue.optimizePrompt = ''">
                        清空
                      </span>
                    </div>
                  </div>
                </div>


                <div class="step6 flex flex-col space-y-[10px] mt-[10px]">
                  <div class="flex justify-between font-[600] items-start">
                    <div class="flex items-center gap-[5px]">
                      <div>任务数量</div>
                      <NPopover
                        trigger="hover"
                        :arrow-class="`${isDark ? `!bg-[#fff]` : `!bg-[#333]`}`"
                        :class="`${isDark ? `!bg-[#fff]` : `!bg-[#333]`}`"
                      >
                        <template #trigger>
                          <SvgIcon icon="tabler:message-report" />
                        </template>
                        <div class="text text-[white] dark:text-[#000]">
                          每个任务默认生成4张图片, 任务数量不能超过{{ maxTasks }}个
                        </div>
                      </NPopover>
                    </div>
                    <NInputNumber
                      v-model:value="formValue.planCount"
                      :min="1"
                      :max="maxTasks"
                      class="!w-[120px] bg-[#F5F6F8] dark:bg-[#353944] primaryRadius"
                      placeholder="请输入数量"
                    />
                  </div>
                  <div class="text-[12px] pb-[10px]">
                    当前为 {{ formValue.aiModel === 'mj' ? 'Midjourney' : 'Niji' }}，预计生成 {{ formValue.planCount * 4 }} 张图片
                  </div>
                </div>


                  </NTabPane>
                  <NTabPane name="batch-import" tab="批量导入">
                    <div class="flex flex-col space-y-4">
                      <div class="flex flex-col space-y-2  bg-[#F5F6F8] dark:bg-[#353944] primaryRadius overflow-hidden">
                        <NInput
                          v-model:value="batchPrompts"
                          type="textarea"
                          placeholder="支持批量导入提示词，每行一条指令。可以直接输入或上传 txt 文件。"
                          :autosize="{ minRows: 10, maxRows: 20 }"
                        />
                        <WishDrivider />
                        <div class="flex items-center text-[#757B86] pl-[10px] pt-[0] pb-[10px] justify-between text-[12px]">
                          <div class="flex items-center space-x-[15px]">
                            <div>已输入 {{ validLinesCount }} 行有效提示词</div>
                          </div>
                          <div class="flex items-center pr-[10px]">
                            <span class="flex items-center space-x-[5px] cursor-pointer" @click="batchPrompts = ''">
                              清空
                            </span>
                          </div>
                        </div>
                      </div>

                      <div class="flex items-center space-x-4">
                        <NUpload
                          accept=".txt"
                          :max="1"
                          :custom-request="handleUpload"
                          @change="() => {}"
                        >
                          <NButton>上传 TXT 文件</NButton>
                        </NUpload>

                      </div>

                    </div>
                  </NTabPane>
                </NTabs>





                <div class="step5 flex flex-col space-y-[10px]">
                      <!-- AI 模型选择 -->
                      <div class="flex items-center mb-4">
                        <div class="font-[600] min-w-[80px]">模型</div>
                        <NRadioGroup
                          v-model:value="formValue.aiModel"
                          class="flex-1"
                        >
                          <NRadioButton
                            v-for="option in aiModelOptions"
                            :key="option.value"
                            :value="option.value"
                            class="flex-1 text-center"
                          >
                            {{ option.label }}
                          </NRadioButton>
                        </NRadioGroup>
                      </div>

                      <!-- 版本选择 - 根据选择的 AI 模型显示不同的版本选项 -->
                      <div class="flex items-center justify-between mb-4">
                        <div class="font-[600] min-w-[80px]">版本</div>
                        <div class="flex gap-[1px] primaryRadius overflow-hidden">
                          <div v-for="version in formValue.aiModel === 'mj'
                            ? ['6.1', '6', '5.2', '5']
                            : ['6', '5']"
                            :key="version"
                          >
                            <div
                              @click="formValue.version = version"
                              :class="{
                                'bg-[--buttonTeritaryColor] dark:bg-[--darkPrimaryColor]': formValue.version === version,
                                'bg-[#F5F6F8] dark:bg-[#353944]': formValue.version !== version
                              }"
                              class="flex px-3 items-center justify-center h-[30px] cursor-pointer hover:bg-[--buttonTeritaryColor] dark:hover:bg-[--darkPrimaryColor] transition-all ease-linear duration-200 select-none"
                            >
                              {{ formValue.aiModel === 'mj' ? 'v ' + version : 'niji ' + version }}
                            </div>
                          </div>
                        </div>
                      </div>

                      <!-- 图片比例 -->
                      <div class="flex flex-col space-y-[10px]">
                        <div class="flex justify-between font-[600]">
                          <div>生成图片比例</div>
                        </div>
                        <NGrid :x-gap="5" :y-gap="5" :cols="4">
                          <NGridItem v-for="(tar, i) in vf" :key="i">
                            <div
                              @click="formValue.scale = tar.label"
                              :class="{
                                'bg-[--buttonTeritaryColor] dark:bg-[--darkPrimaryColor]': formValue.scale === tar.label,
                                'bg-[#F5F6F8] dark:bg-[#353944]': formValue.scale !== tar.label
                              }"
                              class="hover:dark:bg-[--darkPrimaryColor] hover:bg-[--buttonTeritaryColor] primaryRadius flex items-center justify-center h-[35px] cursor-pointer transition-all ease-linear duration-200 select-none"
                            >
                              {{ tar.label }}
                            </div>
                          </NGridItem>
                        </NGrid>
                      </div>

                       <!-- 任务类型和计划数量 -->
                <div class="step4 flex flex-col space-y-[10px]">
                  <div class="flex items-center justify-between">
                    <div class="font-[600] min-w-[80px]">绘画模式</div>
                    <NRadioGroup
                      v-model:value="formValue.mjType"
                      class="flex-1"
                    >
                      <NRadioButton
                        v-for="option in mjTypeOptions"
                        :key="option.value"
                        :value="option.value"
                        class="flex-1 text-center"
                      >
                        {{ option.label }}
                      </NRadioButton>
                    </NRadioGroup>
                  </div>
                </div>

                      <!-- 画质选择 -->
                      <div class="flex items-center mt-4">
                        <div class="font-[600] min-w-[80px]">画质</div>
                        <NSelect
                          v-model:value="formValue.quality"
                          :options="qualityOptions"
                          class="flex-1"
                        />
                      </div>


                    <!-- 备注 -->
                    <div class="flex mt-4 bg-[#F5F6F8] dark:bg-[#353944] flex-col primaryRadius overflow-hidden">
                      <NInput
                        v-model:value="formValue.remark"
                        type="textarea"
                        placeholder="可选：输入任务备注信息"
                        round
                        clearable
                        :bordered="false"
                        :autosize="{ minRows: 2, maxRows: 3 }"
                        class="!bg-[transparent]"
                        />
                    </div>
                </div>



              </div>
            </WishScrollBar>
          </div>

          <div class="flex flex-col w-[95%] items-center justify-center gap-[5px] absolute bottom-[0px] h-[48px] right-[50%] translate-x-[50%]">
            <div class="flex w-full gap-2">
              <NButton
                class="flex-1"
                type="primary"
                :loading="loading"
                @click="handleSubmit"
              >
                创建任务
              </NButton>
            </div>
          </div>
        </div>
      </div>
    </template>

    <template #content>
      <div class="h-full p-4">
        <!-- 详情页头部 -->
        <template v-if="showDetail">
          <div class="flex items-center justify-between mb-4">
            <div class="flex items-center gap-2">
              <NButton size="small" @click="handleBackToList">
                <template #icon>
                  <SvgIcon icon="tabler:arrow-left" />
                </template>
                返回列表
              </NButton>
              <span class="text-lg font-semibold">{{ currentTask?.name }}</span>
            </div>
            <div class="flex items-center gap-2">
              <span>总进度: {{ currentTask?.finishedCount }}/{{ currentTask?.planCount }}</span>
              <NTag :type="currentTask?.status === 3 ? 'success' : 'warning'">
                {{ currentTask?.status === 3 ? '已完成' : '进行中' }}
              </NTag>
              <NButton size="small" :loading="detailLoading" @click="refreshDetail">
                <template #icon>
                  <SvgIcon icon="tabler:refresh" />
                </template>
                刷新
              </NButton>
              <NButton
                size="small"
                :loading="processingImages"
                @click="handleProcessImages"
                v-if="hasUnprocessedImages"
              >
                <template #icon>
                  <SvgIcon icon="tabler:photo" />
                </template>
                处理图片
              </NButton>
            </div>
          </div>

          <!-- 子任务表 -->
          <NDataTable
            :columns="detailColumns"
            :data="detailList"
            :loading="detailLoading"
            :scroll-x="1200"
          />
        </template>

        <!-- 主任务列表 -->
        <template v-else>
          <NDataTable
            :columns="columns"
            :data="taskList"
            :loading="tableLoading"
            :pagination="pagination"
            :scroll-x="1200"
            @update:page="handlePageChange"
            @update:page-size="handlePageSizeChange"
          />
        </template>
      </div>
    </template>
  </WishLayoutSilder>
</template>

<script setup lang="ts">
import { showErrorOnce } from '@/utils/request/feedback'
import { ref, computed, watch, onMounted } from 'vue'
import { useMessage } from 'naive-ui'
import type { FormInst } from 'naive-ui'
import { createTask, getBatchTaskList, downloadBatchTask, getBatchTaskDetail, type MjBatchTaskDetail, processTaskImages } from '@/api/mjBatch'
import type { MjBatchTask, MjBatchTaskItem } from '@/api/mjBatch'
import WishLayoutSilder from '@/components/common/WishLayoutSilder.vue'
import WishScrollBar from '@/components/common/WishScrollBar.vue'
import { useBasicLayout } from '@/hooks/useBasicLayout'
import useWinInfo from '@/hooks/useWinInfo'
import { useAuthStoreWithout } from '@/store'
import { SvgIcon } from '@/components/common'
import WishDrivider from '@/components/common/WishDrivider.vue'
import { useIsDark } from '@/hooks/useIsDark'
import { NRadioGroup, NRadioButton, NGrid, NGridItem, NSelect, NDataTable, NButton, NTag, type DataTableColumns, NImage, NUpload, NInput, type UploadFileInfo } from 'naive-ui'

const useAuthStore = useAuthStoreWithout()
const globalConfig = computed(() => useAuthStore.globalConfig)
const { winWidth } = useWinInfo()
const { isMobile } = useBasicLayout()
const isDark = useIsDark()

const message = useMessage()
const loading = ref(false)
const formRef = ref<FormInst | null>(null)
const activeTab = ref('ai-assist')

const qualityOptions = [
  { label: "0.5x", value: 0.5 },
  { label: "1x 默认质量", value: 1 },
  { label: "2x 高清", value: 2 },
]

const vf = [
  {
    s: "width: 100%; height: 100%;",
    label: "1:1",
    text: "头像",
    style: {
      width: "48px",
      height: "48px",
    },
  },
  {
    s: "width: 50%; height: 100%;",
    label: "3:2",
    text: "文章配图",
    style: {
      width: "54px",
      height: "48px",
    },
  },
  {
    s: "width: 100%; height: 75%;",
    label: "3:4",
    text: "小红书配图",
    style: {
      width: "54px",
      height: "48px",
    },
  },
  {
    s: "width: 75%; height: 100%;",
    label: "4:3",
    text: "公众号配图",
    style: {
      width: "68px",
      height: "48px",
    },
  },
  {
    s: "width: 50%; height: 100%;",
    label: "9:16",
    text: "海报图",
    style: {
      width: "68px",
      height: "48px",
    },
  },
  {
    s: "width: 100%; height: 50%;",
    label: "16:9",
    text: "电脑壁纸",
    style: {
      width: "48.6%",
      height: "52px",
    },
  },
]

const formValue = ref<MjBatchTask>({
  name: '',
  basePrompt: '',
  optimizePrompt: '',
  mjType: 'fast',
  moreParams: '',
  planCount: 1,
  remark: '',
  quality: 1,
  scale: '1:1',
  customW: '1',
  customH: '1',
  aiModel: 'mj',
  version: '6.1',
})

const mjTypeOptions = [
  { label: '快速模式', value: 'fast' },
  { label: '休闲模式', value: 'relax' },
]

// 添加 AI 模型选项
const aiModelOptions = [
  { label: 'Midjourney', value: 'mj' },
  { label: 'Niji', value: 'niji' },
]

// 任务列表相关
const taskList = ref<MjBatchTaskItem[]>([])
const tableLoading = ref(false)
const pagination = ref({
  page: 1,
  pageSize: 10,
  itemCount: 0,
  showSizePicker: true,
  pageSizes: [10, 20, 30, 40],
})

// 表格列定义
const columns: DataTableColumns<MjBatchTaskItem> = [
  {
    title: 'ID',
    key: 'id',
    width: 80,
  },
  {
    title: '任务名称',
    key: 'name',
    width: 120,
    ellipsis: {
      tooltip: true,
    },
  },
  {
    title: '提示词',
    key: 'prompts',
    width: 400,
    render(row) {
      return h('div', { class: 'flex flex-col gap-1 py-2' }, [
        h('div', { class: 'line-clamp-2 text-wrap break-all' }, [
          h('div', { class: 'flex items-center' }, [
            h(SvgIcon, { icon: 'tabler:message-report' }),
            h('div', { class: 'text-gray-500 text-sm mb-1 ml-1' }, row.basePrompt)
          ]),
        ]),
        h('div', { class: 'line-clamp-2 text-wrap break-all' }, [
          h('div', { class: 'flex items-center' }, [
            h(SvgIcon, { icon: 'tabler:star' }),
            h('div', { class: 'text-gray-500 text-sm mb-1 ml-1' }, row.optimizePrompt || '-')
          ]),
        ])
      ])
    },
  },
  {
    title: '进度',
    key: 'progress',
    width: 100,
    render(row) {
      return `${row.finishedCount}/${row.planCount}`
    },
  },
  {
    title: '状态',
    key: 'status',
    width: 100,
    render(row) {
      const statusMap: Record<number, { text: string; type: string }> = {
        1: { text: '等待中', type: 'info' },
        2: { text: '进行中', type: 'warning' },
        3: { text: '已完成', type: 'success' },
      }
      const status = statusMap[row.status] || { text: '未知', type: 'default' }
      return h(
        NTag,
        { type: status.type as 'info' | 'warning' | 'success' | 'default' },
        { default: () => status.text }
      )
    },
  },
  {
    title: '模式',
    key: 'mjType',
    width: 90,
    render(row) {
      return row.mjType === 'fast' ? '快速' : '休闲'
    },
  },
  {
    title: '创建时间',
    key: 'createdAt',
    width: 180,
    render(row) {
      return new Date(row.createdAt).toLocaleString()
    },
  },
  {
    title: '操作',
    key: 'actions',
    width: 100,
    fixed: 'right',
    render(row) {
      return h('div', { class: 'flex flex-col gap-2' }, [
        row.status === 2 && h(
          NButton,
          {
            size: 'small',
            onClick: () => handleRefreshTask(row),
            block: true,
          },
          {
            default: () => '刷新',
            icon: () => h(SvgIcon, { icon: 'tabler:refresh' })
          }
        ),
        h(
          NButton,
          {
            size: 'small',
            onClick: () => handleViewDetails(row),
            disabled: row.status === 1,
            block: true,
          },
          { default: () => '查看详情' }
        ),
        h(
          NButton,
          {
            size: 'small',
            onClick: () => handleDownload(row),
            disabled: row.status === 1,
            block: true,
          },
          { default: () => '打包下载' }
        ),
      ])
    },
  },
]

// 添加子任务列表的列定义
const detailColumns: DataTableColumns<MjBatchTaskDetail> = [
  {
    title: '序号',
    key: 'index',
    width: 80,
    render: (row, index) => index + 1
  },
  {
    title: '提示词',
    key: 'fullPrompt',
    width: 400,
    render(row) {
      return h('div', {
        class: 'whitespace-pre-wrap break-all line-clamp-5',
        style: {
          maxHeight: '100px',  // 约5行文字的高度
          overflow: 'auto'
        }
      }, row.fullPrompt)
    }
  },
  {
    title: '状态',
    key: 'status',
    width: 100,
    render(row) {
      const statusMap: Record<number, { text: string; type: string }> = {
        1: { text: '等待中', type: 'info' },
        2: { text: '生成中', type: 'warning' },
        3: { text: '已完成', type: 'success' },
        4: { text: '失败', type: 'error' },
        6: { text: '待处理', type: 'warning' }
      }
      const status = statusMap[row.status] || { text: '未知', type: 'default' }
      return h(
        NTag,
        { type: status.type as 'info' | 'warning' | 'success' | 'error' | 'default' },
        { default: () => status.text }
      )
    }
  },
  {
    title: '图片',
    key: 'processedImages',
    width: 450,
    render(row) {
      return h('div', { class: 'flex gap-2' },
        row.processedImages?.map((url: string) =>
          h(NImage, {
            src: `${url}?x-oss-process=image/resize,w_100`,
            width: 100,
            height: 100,
            objectFit: 'cover',
            class: 'rounded cursor-pointer',
            'preview-src': url,
            showToolbar: true,
            showToolbarTooltip: true,
          })
        ) || '暂无图片'
      )
    }
  },
  {
    title: '耗时',
    key: 'duration',
    width: 100,
    render(row) {
      return `${row.duration}秒`
    }
  },
  {
    title: '创建时间',
    key: 'createdAt',
    width: 180,
    render(row) {
      return new Date(row.createdAt).toLocaleString()
    }
  }
]

// 获取最大任务数限制
const maxTasks = computed(() => globalConfig.value?.mjBatchMaxTasks || 10)
console.log('maxTasks', maxTasks.value)

async function handleSubmit() {
  try {
    loading.value = true

    // 添加数量验证
    if (formValue.value.planCount > maxTasks.value) {
      message.error(`任务数量不能超过${maxTasks.value}个`)
      return
    }

    await formRef.value?.validate()

    // 检查是否有批量提示词
    if (activeTab.value === 'batch-import' && !batchPrompts.value.trim()) {
      message.error('请输入批量提示词')
      return
    }

    // 构建 moreParams 字符串
    let moreParamsStr = ''

    // 添加 AI 模型和版本参数
    if (formValue.value.aiModel === 'niji') {
      moreParamsStr += ` --niji ${formValue.value.version}`
    } else {
      moreParamsStr += ` --v ${formValue.value.version}`
    }

    // 添加图片比例参数
    if (formValue.value.scale === '自定义') {
      moreParamsStr += ` --ar ${formValue.value.customW}:${formValue.value.customH}`
    } else {
      moreParamsStr += ` --ar ${formValue.value.scale}`
    }

    // 添加画质参数
    if (formValue.value.quality !== 1) { // 只有非默认值时添加
      moreParamsStr += ` --q ${formValue.value.quality}`
    }

    // 更新 formValue 中的 moreParams
    const submitData = {
      ...formValue.value,
      moreParams: moreParamsStr.trim(),
      batchPrompts: activeTab.value === 'batch-import'
        ? batchPrompts.value
          .split('\n')
          .map(line => line.trim())
          .filter(line => line.length > 0)
        : undefined
    }

    // 移除不需要提交的字段
    delete submitData.aiModel
    delete submitData.version
    delete submitData.scale
    delete submitData.customW
    delete submitData.customH
    delete submitData.quality

    const { data } = await createTask(submitData)
    if (data) {
      message.success('创建成功')
      resetForm()
      await fetchTaskList()
    }
  }
  catch (error: any) {
    showErrorOnce(error.message || '创建失败', message)
  }
  finally {
    loading.value = false
  }
}

function resetForm() {
  formRef.value?.restoreValidation()
  batchPrompts.value = '' // 重置批量提示词
  formValue.value = {
    name: '',
    basePrompt: '',
    optimizePrompt: '',
    mjType: 'fast',
    moreParams: '',
    planCount: 1,
    remark: '',
    quality: 1,
    scale: '1:1',
    customW: '1',
    customH: '1',
    aiModel: 'mj',
    version: '6.1',
  }
}

// 获取任务列表
async function fetchTaskList() {
  try {
    tableLoading.value = true
    const params = {
      page: pagination.value.page,
      size: pagination.value.pageSize
    }
    const { data } = await getBatchTaskList(params)
    if (data) {
      taskList.value = data.items || []
      pagination.value.itemCount = data.total || 0
      console.log('当前分页信息:', pagination.value)
    }
  }
  catch (error: any) {
    console.error('获取列表错误:', error)
    showErrorOnce(error.message || '获取任务列表失败', message)
  }
  finally {
    tableLoading.value = false
  }
}

// 添加新的状态变量
const showDetail = ref(false)
const currentTaskId = ref<number | null>(null)
const detailList = ref<any[]>([])
const detailLoading = ref(false)
const currentTask = ref<MjBatchTaskItem | null>(null)

// 修改查看详情函数
async function handleViewDetails(row: MjBatchTaskItem) {
  try {
    showDetail.value = true
    currentTaskId.value = row.id
    currentTask.value = row
    detailLoading.value = true

    const response = await getBatchTaskDetail(row.id)

    if (response.code === 200 && response.data?.subTasks) {
      detailList.value = response.data.subTasks
    } else {
      console.warn('未获取到子任务数据')
    }
  }
  catch (error: any) {
    console.error('获取详情失败:', error)
    showErrorOnce(error.message || '获取详情失败', message)
  }
  finally {
    detailLoading.value = false
  }
}

// 添加返回列表函数
function handleBackToList() {
  showDetail.value = false
  currentTaskId.value = null
  currentTask.value = null
  detailList.value = []
}

// 下载任务
async function handleDownload(row: MjBatchTaskItem) {
  try {
    const response = await downloadBatchTask(row.id)
    // 理文件下载
    const url = response.data // Assuming response.data contains the URL
    const link = document.createElement('a')
    link.href = url
    link.download = `${row.name}-批量任务.zip`
    link.click()
  }
  catch (error: any) {
    showErrorOnce(error.message || '下载失败', message)
  }
}

// 分页变化
function handlePageChange(page: number) {
  pagination.value.page = page
  fetchTaskList()
}

// 添加分页大小变化处理
function handlePageSizeChange(pageSize: number) {
  pagination.value.page = 1
  pagination.value.pageSize = pageSize
  fetchTaskList()
}

// 监听创建任务成功后刷新列表
watch(() => loading.value, (newVal, oldVal) => {
  if (oldVal && !newVal) {
    fetchTaskList()
  }
})

// 初始化获取列表
onMounted(() => {
  fetchTaskList()
})

// 添加刷新详情函数
async function refreshDetail() {
  if (!currentTaskId.value || !currentTask.value) return

  try {
    detailLoading.value = true
    const response = await getBatchTaskDetail(currentTaskId.value)

    if (response.code === 200 && response.data) {
      // 更新当前任务信息
      currentTask.value = {
        ...currentTask.value,
        finishedCount: response.data.finishedCount,
        status: response.data.status,
      }
      // 更新子任务列表
      detailList.value = response.data.subTasks

      if (response.data.status === 3) {
        message.success('任务已完成')
      }
    }
  }
  catch (error: any) {
    showErrorOnce(error.message || '刷新失败', message)
  }
  finally {
    detailLoading.value = false
  }
}

// 添加刷新单个任务的函数
async function handleRefreshTask(row: MjBatchTaskItem) {
  try {
    const response = await getBatchTaskDetail(row.id)
    if (response.code === 200 && response.data) {
      // 更新任务列表中的对应任务
      const index = taskList.value.findIndex(task => task.id === row.id)
      if (index !== -1) {
        taskList.value[index] = {
          ...taskList.value[index],
          finishedCount: response.data.finishedCount,
          status: response.data.status,
        }

        if (response.data.status === 3) {
          message.success('任务已完成')
        }
      }
    }
  }
  catch (error: any) {
    showErrorOnce(error.message || '刷新失败', message)
  }
}

// 添加以下响应式变量
const batchPrompts = ref('')

// 添加以下函数来处理文件上传
function handleUpload(options: { file: UploadFileInfo; onFinish: (reason?: string) => void }) {
  const { file, onFinish } = options
  const reader = new FileReader()

  reader.onload = (e) => {
    const content = e.target?.result as string
    batchPrompts.value = content
    onFinish()
  }

  reader.onerror = () => {
    onFinish('读取文件失败')
  }

  reader.readAsText(file.file as File)
}

// 在 script setup 中添加计算属性
const validLinesCount = computed(() => {
  return batchPrompts.value
    .split('\n')
    .map(line => line.trim())
    .filter(line => line.length > 0)
    .length
})

// 添加处理图片相关的状态
const processingImages = ref(false)

// 计算是否有未处理的图片
const hasUnprocessedImages = computed(() => {
  return detailList.value.some(task => task.status === 6)
})

// 添加处理图片的方法
async function handleProcessImages() {
  if (!currentTaskId.value) return

  try {
    processingImages.value = true
    await processTaskImages(currentTaskId.value)
    message.success('开始处理图片')
    // 刷新详情
    await refreshDetail()
  }
  catch (error: any) {
    showErrorOnce(error.message || '处理图片失败', message)
  }
  finally {
    processingImages.value = false
  }
}

</script>

<style lang="less" scoped>
:deep(.n-card-header) {
  padding: 0 0 12px 0;
}

:deep(.n-card) {
  background: transparent;
}

:deep(.n-input) {
  background: transparent;
}

:deep(.n-radio-group) {
  display: flex;
  width: 100%;

  .n-radio-button {
    flex: 1;
    text-align: center;
  }
}

:deep(.n-collapse-item__header) {
  font-weight: 600;
}

:deep(.n-grid) {
  width: 100%;
}

:deep(.n-data-table) {
  background-color: transparent;
}
</style>
