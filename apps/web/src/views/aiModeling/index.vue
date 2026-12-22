<script setup lang="ts">
import { isModelsellSupplierSwitching } from '@/composables/useModelsellSuppliers'
import { useAuthStoreWithout } from '@/store/modules/auth'
import { useIsDark } from '@/hooks/useIsDark'
import { ModelingApi } from '@/api/modeling'
import { useBasicLayout } from '@/hooks/useBasicLayout'
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import ModelPreview from './component/ModelPreview.vue'
import HotToast from '@/views/image/components/HotToast.vue'
import CreationStudioShell from '@/components/creation/CreationStudioShell.vue'
import CreationFieldSelect from '@/components/creation/CreationFieldSelect.vue'
import CreationModelSelect, { type CreationModelOption } from '@/components/creation/CreationModelSelect.vue'

const fileType = ['image/png', 'image/jpeg']

const ms = useMessage()

const highVersionProp = [
  'face_limit',
  'texture_seed',
  'texture',
  'pbr',
]

const versions: NonNullable<Modeling.Tripo3dVersion>[] = [
  'v1.4-20240625',
  'v1.3-20240522',
  'v2.0-20240919',
]
const modelOptions: CreationModelOption[] = [
  {
    label: 'Tripo 3D',
    value: 'tripo3d',
    description: '根据文字、单张图片或多视图图片生成可编辑的 3D 模型。',
    icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/tripo.png',
    provider: 'Tripo AI',
  },
]
const selectedModel = ref('tripo3d')
// 表单状态
const itemData = reactive<Modeling.BaseProps>({
  text_to_model: {
    type: 'text_to_model',
    prompt: '',
    negative_prompt: '',
    texture: true,
    pbr: true,
  },
  image_to_model: {
    type: 'image_to_model',
    fileList: [],
    texture: true,
    pbr: true,
  },
  multiview_to_model: {
    type: 'multiview_to_model',
    fileList: [],
    orthographic_projection: false,
    viewMode: 'LEFT',
  },
})

const tabsArr = ref([
  {
    text: '文生模型',
    type: 'text_to_model',
  },
  {
    text: '图生模型',
    type: 'image_to_model',
  },
  {
    text: '视图模型',
    type: 'multiview_to_model',
  },
])

// 公用参数
const publicData = reactive<Modeling.PublicProps>({
  model_version: 'v1.4-20240625',
  model_seed: null,
})
const activeTab = ref<Modeling.Tripo3dType>('text_to_model')
const version = computed(() => activeTab.value === 'multiview_to_model' ? versions.slice(0, 1) : versions)

const changeTab = (val: Modeling.Tripo3dType) => {
  activeTab.value = val
  publicData.model_seed = null
  publicData.model_version = 'v1.4-20240625'
}

const isDark = useIsDark()
const authStore = useAuthStoreWithout()
const globalConfig = computed(() => authStore.globalConfig)
const enabled = computed(() => String(globalConfig.value.tripo3dStatus) === '1')
const { isSmallLg } = useBasicLayout()
const isCollapse = ref(false)
watch(() => isSmallLg.value, compact => { isCollapse.value = compact })
const activeWorkspace = ref<'generations' | 'examples'>('generations')
const loading = ref(false)
const submitError = ref('')

const models = ref<Modeling.ModelingInfo[]>([])
const selectedId = ref<number>()
const current = computed(() => models.value.find(item => item.id === selectedId.value) ?? models.value[0])
const currentIndex = computed(() => models.value.findIndex(item => item.id === current.value?.id))
const page = ref(1)
const pageSize = 12
const count = ref(0)
const listLoading = ref(false)
const listError = ref(false)
let pollTimer: ReturnType<typeof setTimeout> | undefined
let requestId = 0
let disposed = false

function isPending(item: Modeling.ModelingInfo) {
  return item.status == null || item.status === 'queued' || item.status === 'running'
}

function statusLabel(item: Modeling.ModelingInfo) {
  if (item.status === 'running') return `生成中 ${item.progress ?? 0}%`
  if (isPending(item)) return '排队中'
  if (item.status === 'success') return item.filePath ? '已完成' : '模型文件缺失'
  if (item.status === 'cancelled') return '已取消'
  if (item.status === 'expired') return '已过期'
  return '生成失败'
}

async function getList(targetPage = page.value, submittedId?: number) {
  const id = ++requestId
  clearTimeout(pollTimer)
  listLoading.value = true
  try {
    const result = await ModelingApi.list({ page: targetPage, pageSize })
    if (id !== requestId) return
    // The first history response can predate the newly acknowledged task.
    if (submittedId && !result.rows.some(item => item.id === submittedId)) return
    models.value = result.rows
    count.value = result.count
    page.value = targetPage
    selectedId.value = current.value?.id
    listError.value = false
  } catch {
    if (id === requestId) listError.value = true
  } finally {
    if (id === requestId) {
      listLoading.value = false
      if (models.value.some(isPending) && !listError.value)
        pollTimer = setTimeout(() => getList(), 3000)
    }
  }
}

function openPreview(item: Modeling.ModelingInfo) {
  selectedId.value = item.id
  activeWorkspace.value = 'examples'
}

const createTask = async () => {
  if (loading.value || !enabled.value) return
  submitError.value = ''
  if (isModelsellSupplierSwitching()) return ms.warning('请等待供应商切换完成')

  const type = activeTab.value

  if (type === "text_to_model") {
    if (!itemData.text_to_model.prompt.trim()) {
      ms.error('请输入描述')
      return
    }
  } else if (type === "image_to_model") {
    if (!itemData.image_to_model.fileList.length) {
      ms.error('请上传图片')
      return
    }
  } else if (type === "multiview_to_model") {
    if (itemData.multiview_to_model.fileList.length !== 3) {
      ms.error('请上传完整三张图片')
      return
    }
  }

  const resData = {
    mode: 'tripo3d',
    ...itemData[type],
    ...publicData,
  }

  // 如果是文本到模型，检查 negative_prompt 是否为空
  if (type === "text_to_model" && !itemData.text_to_model.negative_prompt) {
    Reflect.deleteProperty(resData, 'negative_prompt')
  }

  // 如果不是高版本要删除高版本属性
  if (resData.model_version !== 'v2.0-20240919') {
    highVersionProp.forEach((item) => {
      Reflect.deleteProperty(resData, item)
    })
  }
  loading.value = true
  try {
    const task = await ModelingApi.addModelingTask(resData)
    if (disposed) return
    if (!task?.id) {
      submitError.value = '未返回任务编号，请刷新「我的模型」确认提交结果。'
      return
    }
    if (page.value !== 1) models.value = []
    page.value = 1
    listError.value = false
    models.value = [task, ...models.value.filter(item => item.id !== task.id)].slice(0, pageSize)
    openPreview(task)
    if (isSmallLg.value) isCollapse.value = true
    ms.success('建模任务已提交')
    void getList(1, task.id)
  } catch (error) {
    submitError.value = error instanceof Error ? error.message : '模型提交失败，请稍后重试'
  } finally {
    loading.value = false
  }
}

async function del() {
  const item = current.value
  if (!item) return
  try {
    await ModelingApi.delete(item.id)
    if (disposed) return
    models.value = models.value.filter(model => model.id !== item.id)
    count.value--
    ms.success('删除成功')
    void getList(models.value.length ? page.value : Math.max(1, page.value - 1))
  } catch {
    ms.error('模型删除失败，请稍后重试')
  }
}

onMounted(() => getList())
onBeforeUnmount(() => {
  disposed = true
  requestId++
  clearTimeout(pollTimer)
})
</script>

<template>
  <CreationStudioShell
    v-model:collapsed="isCollapse"
    v-model:active-workspace="activeWorkspace"
    title="3D 生成器"
    generation-label="我的模型"
    examples-label="模型预览"
  >
    <template #slider>
      <div class="creation-form modeling-creation-form">
        <section class="creation-form__section">
          <div class="creation-form__heading"><span>模型</span><em>3D 生成</em></div>
          <CreationModelSelect v-model="selectedModel" :options="modelOptions" />
        </section>
        <section class="creation-form__section">
          <div class="creation-form__heading"><span>INPUT TYPE</span><em>Tripo 3D</em></div>
        <n-tabs :value="activeTab" type="segment" animated @update:value="changeTab">
          <n-tab-pane v-for="(tab, i) in tabsArr" :key="i" :name="tab.type" :tab="tab.text" ><template #tab>{{ tab.text }}</template></n-tab-pane>
        </n-tabs>
        </section>
        <div v-if="globalConfig.tripo3d_notice">
          <HotToast :msg="globalConfig.tripo3d_notice" />
        </div>
        <!-- 文生模型 -->
        <template v-if="activeTab === 'text_to_model'">
          <!-- 描述 -->
          <div class="flex bg-[#F5F6F8] dark:bg-[#353944] flex-col primaryRadius">
            <n-input v-model:value="itemData.text_to_model.prompt" type="textarea" placeholder="请输入描述" round clearable
              :bordered="false" maxlength="2000" class="min-h-[70px] !bg-[transparent]"
              :autosize="{ minRows: 1, maxRows: 3 }" />
            <WishDrivider />
            <div class="flex items-center text-[#757B86] p-[10px] pt-[0] justify-between text-[12px]">
              <div class="flex items-center space-x-[15px]" />
              <div class="flex items-center space-x-[15px]">
                <span class="flex items-center space-x-[5px]">
                  {{ itemData.text_to_model.prompt.length }}/2000
                </span>
                <span class="flex items-center space-x-[5px] cursor-pointer"
                  @click="itemData.text_to_model.prompt = ''">
                  清空
                </span>
              </div>
            </div>
          </div>
          <!-- 否定描述 -->
          <div class="flex bg-[#F5F6F8] dark:bg-[#353944] flex-col primaryRadius">
            <n-input v-model:value="itemData.text_to_model.negative_prompt" type="textarea" placeholder="请输入否定描述" round
              clearable :bordered="false" maxlength="2000" class="min-h-[60px] !bg-[transparent]"
              :autosize="{ minRows: 1, maxRows: 3 }" />
          </div>
          <!-- 文字种子 -->
          <div class="flex justify-between font-[600] items-start">
            <div class="flex items-center gap-[5px]">
              <div>text_seed</div>
              <NPopover trigger="hover" :arrow-class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`"
                :class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`" style="width: 300px">
                <template #trigger>
                  <SvgIcon class="" icon="tabler:message-report" />
                </template>
                <div class="text text-[white] dark:text-[#000]">
                  种子数是为每个建模随机生成的，如果
                  您使用相同的种子号和提示，您将获得 相似的最终建模。
                  范围为0–4294967295的整数。 您可以在右侧找到喜欢的建模获取到此
                  值！
                </div>
              </NPopover>
            </div>
            <div class="flex">
              <n-input-number v-model:value="itemData.text_to_model.text_seed" clearable size="small" class="w-[170px]"
                placeholder="seed" :min="0" :max="4294967295" />
            </div>
          </div>
          <template v-if="publicData.model_version === 'v2.0-20240919'">
            <!-- 最大面数 -->
            <div class="flex justify-between font-[600] items-start">
              <div class="flex items-center gap-[5px]">
                <div>最大面数</div>
                <NPopover trigger="hover" :arrow-class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`"
                  :class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`">
                  <template #trigger>
                    <SvgIcon class="" icon="tabler:message-report" />
                  </template>
                  <div class="text text-[white] dark:text-[#000]">
                    生成模型的最大面数
                  </div>
                </NPopover>
              </div>
              <div class="flex">
                <n-input-number v-model:value="itemData.text_to_model.face_limit" clearable size="small"
                  class="w-[170px]" placeholder="最大面数" :min="0" :max="4294967295" />
              </div>
            </div>
            <!-- pbr -->
            <div class="flex flex-col space-y-[15px]">
              <div class="flex justify-between font-[600] items-start">
                <div class="flex items-center gap-[5px]">
                  <div>pbr</div>
                  <NPopover trigger="hover" :arrow-class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`"
                    :class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`" style="width: 300px">
                    <template #trigger>
                      <SvgIcon class="" icon="tabler:message-report" />
                    </template>
                    <div class="text text-[white] dark:text-[#000]">
                      启用 pbr 的布尔选项
                    </div>
                  </NPopover>
                </div>
                <div class="flex">
                  <n-switch v-model:value="itemData.text_to_model.pbr" size="small" />
                </div>
              </div>
            </div>
            <!-- 启用纹理 -->
            <div class="flex flex-col space-y-[15px]">
              <div class="flex justify-between font-[600] items-start">
                <div class="flex items-center gap-[5px]">
                  <div>启用纹理</div>
                  <NPopover trigger="hover" :arrow-class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`"
                    :class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`" style="width: 300px">
                    <template #trigger>
                      <SvgIcon class="" icon="tabler:message-report" />
                    </template>
                    <div class="text text-[white] dark:text-[#000]">
                      启用纹理的布尔选项。
                    </div>
                  </NPopover>
                </div>
                <div class="flex">
                  <n-switch v-model:value="itemData.text_to_model.texture" size="small" />
                </div>
              </div>
            </div>
            <!-- 纹理种子 -->
            <div class="flex justify-between font-[600] items-start">
              <div class="flex items-center gap-[5px]">
                <div>纹理种子</div>
                <NPopover trigger="hover" :arrow-class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`"
                  :class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`" style="width: 300px">
                  <template #trigger>
                    <SvgIcon class="" icon="tabler:message-report" />
                  </template>
                  <div class="text text-[white] dark:text-[#000]">
                    纹理生成的随机种子。使用相同的种子将产生相同的纹理。此参数是一个整数，如果未设置，则随机选择。
                  </div>
                </NPopover>
              </div>
              <div class="flex">
                <n-input-number v-model:value="itemData.text_to_model.texture_seed" clearable size="small"
                  class="w-[170px]" placeholder="seed" :min="0" :max="4294967295" />
              </div>
            </div>
          </template>
        </template>

        <!-- 图生模型 -->
        <template v-if="activeTab === 'image_to_model'">
          <div class="flex flex-col gap-[5px]">
            <div class="font-bold">
              上传图片
            </div>
            <div class="primaryRadius">
              <WishUpload v-model:urlList="itemData.image_to_model.fileList" :astrict-types="fileType" :max="1" />
            </div>
          </div>
          <template v-if="publicData.model_version === 'v2.0-20240919'">
            <!-- 最大面数 -->
            <div class="flex justify-between font-[600] items-start">
              <div class="flex items-center gap-[5px]">
                <div>最大面数</div>
                <NPopover trigger="hover" :arrow-class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`"
                  :class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`">
                  <template #trigger>
                    <SvgIcon class="" icon="tabler:message-report" />
                  </template>
                  <div class="text text-[white] dark:text-[#000]">
                    生成模型的最大面数
                  </div>
                </NPopover>
              </div>
              <div class="flex">
                <n-input-number v-model:value="itemData.image_to_model.face_limit" clearable size="small"
                  class="w-[170px]" placeholder="最大面数" :min="0" :max="4294967295" />
              </div>
            </div>
            <!-- pbr -->
            <div class="flex flex-col space-y-[15px]">
              <div class="flex justify-between font-[600] items-start">
                <div class="flex items-center gap-[5px]">
                  <div>pbr</div>
                  <NPopover trigger="hover" :arrow-class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`"
                    :class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`" style="width: 300px">
                    <template #trigger>
                      <SvgIcon class="" icon="tabler:message-report" />
                    </template>
                    <div class="text text-[white] dark:text-[#000]">
                      启用 pbr 的布尔选项
                    </div>
                  </NPopover>
                </div>
                <div class="flex">
                  <n-switch v-model:value="itemData.image_to_model.pbr" size="small" />
                </div>
              </div>
            </div>
            <!-- 启用纹理 -->
            <div class="flex flex-col space-y-[15px]">
              <div class="flex justify-between font-[600] items-start">
                <div class="flex items-center gap-[5px]">
                  <div>启用纹理</div>
                  <NPopover trigger="hover" :arrow-class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`"
                    :class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`" style="width: 300px">
                    <template #trigger>
                      <SvgIcon class="" icon="tabler:message-report" />
                    </template>
                    <div class="text text-[white] dark:text-[#000]">
                      启用纹理的布尔选项。
                    </div>
                  </NPopover>
                </div>
                <div class="flex">
                  <n-switch v-model:value="itemData.image_to_model.texture" size="small" />
                </div>
              </div>
            </div>
            <!-- 纹理种子 -->
            <div class="flex justify-between font-[600] items-start">
              <div class="flex items-center gap-[5px]">
                <div>纹理种子</div>
                <NPopover trigger="hover" :arrow-class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`"
                  :class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`" style="width: 300px">
                  <template #trigger>
                    <SvgIcon class="" icon="tabler:message-report" />
                  </template>
                  <div class="text text-[white] dark:text-[#000]">
                    纹理生成的随机种子。使用相同的种子将产生相同的纹理。此参数是一个整数，如果未设置，则随机选择。
                  </div>
                </NPopover>
              </div>
              <div class="flex">
                <n-input-number v-model:value="itemData.image_to_model.texture_seed" clearable size="small"
                  class="w-[170px]" placeholder="seed" :min="0" :max="4294967295" />
              </div>
            </div>
          </template>
        </template>

        <!-- 视图模型 -->
        <template v-if="activeTab === 'multiview_to_model'">
          <div class="flex flex-col gap-[5px]">
            <div class="font-bold">
              上传视角图片（依次是：前，{{ itemData.multiview_to_model.viewMode === 'LEFT' ? '左' : '右' }}，后）
            </div>
            <div class="primaryRadius">
              <WishUpload v-model:urlList="itemData.multiview_to_model.fileList" :astrict-types="fileType" :max="3" />
            </div>
          </div>
          <div class="flex flex-col space-y-[15px]">
            <div class="flex justify-between font-[600]">
              <div>侧边视图方向</div>
              <div />
            </div>
            <div class="flex flex-wrap gap-[12px]">
              <div v-for="(tar, i) in ['LEFT', 'RIGHT']" :key="i">
                <div :class="{
                  'bg-[--buttonTeritaryColor] dark:bg-[--darkPrimaryColor]':
                    itemData.multiview_to_model.viewMode === tar,
                  'bg-[#F5F6F8]  dark:bg-[#353944]':
                    itemData.multiview_to_model.viewMode !== tar,
                }"
                  class="primaryRadius flex px-4 items-center justify-center h-[35px] cursor-pointer hover:bg-[--buttonTeritaryColor] dark:hover:bg-[--darkPrimaryColor] transition-all ease-linear duration-200 select-none"
                  @click="itemData.multiview_to_model.viewMode = tar as Modeling.ViewProp['viewMode']">
                  {{ tar=== 'LEFT' ? '左' : '右' }}
                </div>
              </div>
            </div>
          </div>
        </template>

        <!-- 通用参数 -->
        <template v-if="true">
          <div class="flex flex-col space-y-[15px]">
            <div class="flex justify-between font-[600]">
              <div>版本</div>
              <div />
            </div>
            <CreationFieldSelect :value="publicData.model_version ?? null" :options="version.map(value => ({ label: value, value }))" @update:value="value => publicData.model_version = value as Modeling.Tripo3dVersion" />
          </div>
          <div class="flex justify-between font-[600] items-start">
            <div class="flex items-center gap-[5px]">
              <div>模型种子</div>
              <NPopover trigger="hover" :arrow-class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`"
                :class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`" style="width: 300px">
                <template #trigger>
                  <SvgIcon class="" icon="tabler:message-report" />
                </template>
                <div class="text text-[white] dark:text-[#000]">
                  种子数是为每个建模随机生成的，如果
                  您使用相同的种子号和提示，您将获得 相似的最终建模。
                  范围为0–4294967295的整数。 您可以在右侧找到喜欢的建模获取到此
                  值！
                </div>
              </NPopover>
            </div>
            <div class="flex">
              <n-input-number v-model:value="publicData.model_seed" clearable size="small" class="w-[170px]"
                placeholder="模型种子" :min="0" :max="4294967295" />
            </div>
          </div>
        </template>
      </div>
    </template>
    <template #action>
      <p v-if="!enabled" class="model-notice" role="status">
        {{ authStore.globalConfigLoading ? '正在获取生成配置…' : '3D 生成尚未开启，请联系管理员。' }}
      </p>
      <p v-else-if="submitError" class="model-notice is-error" role="alert">{{ submitError }}</p>
      <n-button type="primary" :loading="loading" :disabled="!enabled || loading" @click="createTask">
        {{ loading ? '提交中…' : '生成模型' }}
      </n-button>
    </template>
    <template #content>
      <div class="model-workspace">
        <p v-if="listError" class="model-notice is-error" role="alert">
          模型列表刷新失败
          <button type="button" @click="getList()">重新加载</button>
        </p>
        <div v-if="!current" class="model-empty">
          <SvgIcon :icon="activeWorkspace === 'generations' ? 'tabler:box' : 'tabler:cube'" />
          <strong v-if="listLoading">正在加载模型…</strong>
          <template v-else-if="!listError">
            <strong>{{ activeWorkspace === 'generations' ? '暂无模型' : '暂无可预览的模型' }}</strong>
            <span v-if="!enabled">3D 生成尚未开启，已有模型仍可预览。</span>
            <span v-else-if="activeWorkspace === 'generations'">输入描述或上传参考图，生成第一个 3D 模型。</span>
            <span v-else>模型生成后，可在这里旋转、缩放和下载。</span>
          </template>
        </div>
        <template v-else-if="activeWorkspace === 'generations'">
          <div :key="page" class="model-history">
            <div class="model-grid">
              <button
                v-for="item in models" :key="item.id" type="button" class="model-card"
                :class="{ 'is-selected': selectedId === item.id }"
                @click="openPreview(item)"
              >
                <span class="model-cover">
                  <SvgIcon v-if="isPending(item)" icon="svg-spinners:blocks-shuffle-2" />
                  <img v-else-if="item.imagePath" :src="previewMediaUrl(item.imagePath)" alt="">
                  <SvgIcon v-else :icon="item.filePath ? 'tabler:cube' : 'tabler:alert-circle'" />
                </span>
                <strong>{{ item.prompt || (item.type === 'image_to_model' ? '图生模型' : '多视图模型') }}</strong>
                <span :class="{ 'is-error': !isPending(item) && !item.filePath }">{{ statusLabel(item) }}</span>
              </button>
            </div>
          </div>
          <n-pagination
            v-if="count > pageSize" :page="page" :page-size="pageSize" :item-count="count"
            :page-slot="5" @update:page="getList"
          />
        </template>
        <ModelPreview
          v-else :key="current.id" :item="current" :pending="isPending(current)" :status-label="statusLabel(current)"
          :has-previous="currentIndex > 0" :has-next="currentIndex < models.length - 1"
          @previous="openPreview(models[currentIndex - 1])" @next="openPreview(models[currentIndex + 1])"
          @delete="del"
        />
      </div>
    </template>
  </CreationStudioShell>
</template>

<style scoped>
.model-workspace { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.model-notice { margin: 0 0 10px; color: #c8c8c8; font-size: 12px; overflow-wrap: anywhere; }
.model-workspace .model-notice { margin: 14px 20px 0; }
.model-notice button { color: var(--studio-accent); margin-left: 8px; }
.model-empty { display: grid; flex: 1; place-items: center; align-content: center; gap: 8px; padding: 20px; text-align: center; font-size: 13px; color: #a0a0a0; }
.model-empty svg { margin-bottom: 8px; color: #747474; font-size: 48px; }
.model-empty strong { color: #e3e3e3; font-size: 16px; }
.model-history { flex: 1; overflow: auto; padding: 20px; }
.model-grid { display: grid; gap: 16px; grid-template-columns: repeat(auto-fill, minmax(min(200px, 100%), 1fr)); }
.model-card { overflow: hidden; text-align: left; border: 1px solid var(--studio-border); border-radius: 10px; background: #1e1e1e; color: #aaa; font-size: 12px; padding-bottom: 12px; }
.model-card:hover, .model-card:focus-visible, .model-card.is-selected { border-color: var(--studio-accent); }
.model-cover { display: grid; place-items: center; aspect-ratio: 4/3; background: #242424; font-size: 38px; }
.model-cover img { width: 100%; height: 100%; object-fit: cover; min-height: 0; }
.model-card strong, .model-card > span:last-child { display: block; margin: 0 12px; }
.model-card strong { color: #eee; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin: 10px 12px 4px; }
.is-error { color: #ffa798; }
.model-workspace :deep(.n-pagination) { margin: 12px auto; }
.modeling-creation-form { color: #d4d4d4; }
.modeling-creation-form > :deep(*) { margin-top: 0 !important; }
.modeling-creation-form :deep(> template + *),
.modeling-creation-form :deep(> div:not(:first-child)) { padding: 13px 0; border-bottom: 1px solid rgba(255,255,255,.07); }
.modeling-creation-form :deep(.bg-\[\#F5F6F8\]),
.modeling-creation-form :deep(.dark\:bg-\[\#353944\]) { background: #141414 !important; }
.modeling-creation-form :deep(.bg-\[--buttonTeritaryColor\]),
.modeling-creation-form :deep(.dark\:bg-\[--darkPrimaryColor\]) { color: #090909 !important; background: #edcf83 !important; border-color: #edcf83 !important; }
.modeling-creation-form :deep(.font-\[600\]),
.modeling-creation-form :deep(.font-bold) { color: #d8d8d8; font-size: 12px; }
.modeling-creation-form :deep(.w-\[170px\]) { width: 132px !important; }
.modeling-creation-form :deep(.primaryRadius) { border-radius: 6px; }
:deep(.creation-panel__action .n-button) { width: 100%; min-height: 48px; border: 0; border-radius: 0; color: #080808; background: #edcf83; font-weight: 800; }
:deep(.creation-workspace__content) { background: #141414; }
</style>
