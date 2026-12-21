<script setup lang="ts">
import { isModelsellSupplierSwitching } from '@/composables/useModelsellSuppliers'
import { useAuthStoreWithout } from '@/store/modules/auth'
import { useIsDark } from '@/hooks/useIsDark'
import { ModelingApi } from '@/api/modeling'
import { downloadFileSimple, sleep } from '@/utils/wishCommon'
import { debounce } from '@/utils/functions/debounce'
import { ChevronUp, ChevronDown } from "@vicons/ionicons5";
import emptyDataSvg from "@/components/common/emptyDataSvg.vue"
import HotToast from "@/views/image/components/HotToast.vue"
import CreationStudioShell from '@/components/creation/CreationStudioShell.vue'
import CreationFieldSelect from '@/components/creation/CreationFieldSelect.vue'
import CreationModelSelect, { type CreationModelOption } from '@/components/creation/CreationModelSelect.vue'
import { vue3dLoader } from "vue-3d-loader";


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
const defaultFormData: Modeling.BaseProps = {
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
}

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
// 私有参数
const itemData = reactive<Modeling.BaseProps>(defaultFormData)
const initData = (val?: Modeling.Tripo3dType) => {
  if (val) {
    itemData[val] = defaultFormData[val] as any
  }
  else {
    itemData.text_to_model = defaultFormData.text_to_model as any
    itemData.image_to_model = defaultFormData.image_to_model as any
    itemData.multiview_to_model = defaultFormData.multiview_to_model as any
  }

  publicData.model_seed = null
  publicData.model_version = 'v1.4-20240625'
}

const changeTab = (val: Modeling.Tripo3dType) => {
  activeTab.value = val
  initData(val)
}

// 内容
const dataList = reactive<{ list: Modeling.ModelingInfo[]; count: number }>({
  list: [],
  count: 0
})
const pageInfo = reactive({
  page: 1,
  pageSize: 10,
})
const getList = async (page?: number) => {
  const res = await ModelingApi.list({
    page: page || pageInfo.page,
    pageSize: pageInfo.pageSize,
  })
  if (!currentSelectItem.value) {
    // 如果没有选中的默认选第一个
    currentSelectItem.value = res?.rows[0]
  }
  dataList.list = res.rows
  dataList.count = res.count
  // 如果当前选中的是生成中的,及时复制改变生成状态
  const hasCurrent = res.rows.find(item => item.id === currentSelectItem.value?.id)
  if (hasCurrent && ['queued', 'running', null].includes(currentSelectItem.value.status)) {
    currentSelectItem.value = hasCurrent
  }
  // 如果存在生成中的就轮询
  if (res.rows.find(item => ['queued', 'running', null].includes(item.status))) {
    await sleep(1)
    await getList(page)
  }
}

// 全局变量
const isDark = useIsDark()
const authStore = useAuthStoreWithout()
const globalConfig = computed(() => authStore.globalConfig)

const isCollapse = ref(false)


const loading = ref(false)
const createTask = async () => {
  if (isModelsellSupplierSwitching()) return ms.warning('请等待供应商切换完成')

  const type = activeTab.value

  if (type === "text_to_model") {
    if (!itemData.text_to_model.prompt) {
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
  await ModelingApi.addModelingTask(resData).finally(()=>{
    loading.value = false
  })

  initData()
  ms.success('模型开始生成')
  await getList(1)
}

const currentSelectItem = ref<Modeling.ModelingInfo | null>(null)
const currentIndex = computed(() => {
  return dataList.list.findIndex(item => item.id === currentSelectItem.value?.id)
})
const selectCurrent = (value: Modeling.ModelingInfo) => {
  currentSelectItem.value = value
}
const handleLoad = debounce(async () => {
  if (dataList.count <= dataList?.list?.length)
    return
  pageInfo.page = pageInfo.page + 1
  const res = await ModelingApi.list({
    page: pageInfo.page,
    pageSize: pageInfo.pageSize,
  })

  dataList.list.push(...res.rows)
  dataList.count = res.count

}, 600)

// 删除
const del = async () => {
  if (!currentSelectItem.value)
    return
  await ModelingApi.delete(currentSelectItem.value?.id)
  dataList.list = dataList.list.filter(item => item.id !== currentSelectItem.value?.id)
  currentSelectItem.value = dataList.list[0]
  ms.success('删除成功')
}

const divContent = ref<HTMLElement | null>(null)
const width = ref<number>()
const height = ref<number>()

// 滚动
const changeCurrent = (value: 1 | -1) => {
  if (currentIndex.value === 0 && value === -1)
    return
  if (currentIndex.value === dataList.list.length - 1 && value === 1)
    return
  currentSelectItem.value = dataList.list[currentIndex.value + value]
}

let resizeObserver;
onMounted(() => {
  if (divContent.value) {
    resizeObserver = new ResizeObserver(entries => {
      for (const entry of entries) {
        width.value = entry.contentRect.width;
        height.value = entry.contentRect.height;

      }
    });
    resizeObserver.observe(divContent.value);
  }
  getList()
})
</script>

<template>
  <CreationStudioShell
    v-model:collapsed="isCollapse"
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
      <n-button type="primary" :loading="loading" @click="createTask">
        生成模型
      </n-button>
    </template>
    <template #content>
      <div v-if="!dataList.list.length" class="w-full h-full p-4">
          <div
            class="h-full flex bg-[#F7F7FA] dark:bg-[#353944] primaryRadius items-center justify-center"
          >
            <emptyDataSvg />
          </div>
        </div>
      <div class="w-full flex h-full justify-between p-6">
        <div class="w-full p-10 h-full gap-5 grid grid-cols-4">
          <div class="bg-[#f1f5f9] dark:bg-[#1c1e24] h-full w-full primaryRadius col-span-3">
            <div ref="divContent" class="w-full h-full flex relative overflow-hidden  cursor-all-scroll">
              <!-- loading盒子 -->
              <div class="flex flex-col justify-center items-center  w-full h-full"
                v-if="currentSelectItem && ['queued', 'running', null].includes(currentSelectItem?.status)">
                <slot name="loading">
                  <SvgIcon icon="svg-spinners:blocks-shuffle-2" class="text-[60px]" />
                  <span class="h-[10px]" v-if="currentSelectItem.progress">生成进度: {{ currentSelectItem.progress
                    }}%</span>
                </slot>
              </div>
              <!-- 失败盒子 -->
              <errorSvg v-else-if="!currentSelectItem?.filePath" :size="300" msg="模型缺失" />
              <!-- 模型盒子 -->
              <vue3dLoader
                :key="width" v-else :filePath="currentSelectItem.filePath" :backgroundColor="0x000000"
                :cameraPosition="{ x: 2, y: 0, z: 0 }" :width="width" :height="height"/>
            </div>
          </div>
          <div class="min-w-[200px] bg-[#f1f5f9] dark:bg-[#1c1e24] p-4 flex flex-col gap-3  primaryRadius">
            <div class=" py-4 flex gap-4">
              <n-button v-if="currentSelectItem?.filePath"
                type="primary"
                class=""
                @click="downloadFileSimple(currentSelectItem?.filePath)">
                下载
              </n-button>
              <n-popconfirm @positive-click="del">
                <template #trigger>
                  <n-button
                    class="">
                    删除
                  </n-button>
                </template>
                <div>确认删除吗?</div>
              </n-popconfirm>
            </div>
            <div v-if="currentSelectItem?.model_version !== null" class="space-y-[15px]">
              <div class="font-[600]">
                模型版本
              </div>
              <div>
                {{ currentSelectItem?.model_version }}
              </div>
            </div>
            <div v-if="currentSelectItem?.prompt !== null" class="space-y-[15px]">
              <div class="font-[600]">
                描述
              </div>
              <div>
                {{ currentSelectItem?.prompt }}
              </div>
            </div>
            <div v-if="currentSelectItem?.negative_prompt !== null" class="space-y-[15px]">
              <div class="font-[600]">
                反向描述
              </div>
              <div>
                {{ currentSelectItem?.negative_prompt }}
              </div>
            </div>
            <div v-if="currentSelectItem?.text_seed !== null" class="space-y-[15px]">
              <div class="font-[600]">
                文字种子
              </div>
              <div>
                {{ currentSelectItem?.text_seed }}
              </div>
            </div>
            <div v-if="currentSelectItem?.model_seed !== null" class="space-y-[15px]">
              <div class="font-[600]">
                模型种子
              </div>
              <div>
                {{ currentSelectItem?.model_seed }}
              </div>
            </div>
            <div v-if="currentSelectItem?.mode !== null" class="space-y-[15px]">
              <div class="font-[600]">
                视图方向
              </div>
              <div>
                {{ currentSelectItem?.mode === "LEFT" ? "左" : "右" }}
              </div>
            </div>
            <div v-if="currentSelectItem?.texture !== null" class="space-y-[15px]">
              <div class="font-[600]">
                纹理
              </div>
              <div>
                {{ currentSelectItem?.texture ? "开启纹理" : "关闭纹理" }}
              </div>
            </div>
            <div v-if="currentSelectItem?.texture_seed !== null" class="space-y-[15px]">
              <div class="font-[600]">
                纹理种子
              </div>
              <div>
                {{ currentSelectItem?.texture_seed }}
              </div>
            </div>
            <div v-if="currentSelectItem?.pbr !== null" class="space-y-[15px]">
              <div class="font-[600]">
                pbr
              </div>
              <div>
                {{ currentSelectItem?.pbr ? "开启pbr" : "关闭pbr" }}
              </div>
            </div>
            <div v-if="currentSelectItem?.face_limit !== null" class="space-y-[15px]">
              <div class="font-[600]">
                最大面数
              </div>
              <div>
                {{ currentSelectItem?.face_limit }}
              </div>
            </div>
            <div v-if="currentSelectItem?.orginFiles" class="space-y-[15px]">
              <div class="font-[600]">
                参考图片
              </div>
              <div class="flex gap-3">
                <div v-for="item in JSON.parse(currentSelectItem?.orginFiles as unknown as any) " :key="item"
                  class="border border-1 box-border cursor-pointer mb-2 rounded-md border-[#e5e7e9]">
                  <img class="w-[7rem] h-[7rem]" :src="item">
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="h-full w-[8rem] bg-[#f1f5f9] dark:bg-[#1c1e24] px-2 h-[calc(100%-1.5rem)] rounded-xl">
          <div @click="changeCurrent(-1)"
            :class="`h-[5%] flex items-center justify-center ${currentIndex === 0 ? 'cursor-not-allowed' : 'cursor-pointer'} `">
            <NIcon size="16" :class="`${currentIndex === 0 ? 'text-zinc-500' : 'text-primary'}`">
              <ChevronUp />
            </NIcon>
          </div>
          <n-infinite-scroll style="height:90%" :distance="10" size="0" @load="handleLoad">
            <div v-for="item in dataList.list" :key="item.id" @click="selectCurrent(item)">
              <div class="w-[7rem] h-[7rem]"
                :class="`${currentSelectItem === item ? 'border-[--darkPrimaryColor]' : 'border-[#e5e7e9]'} border border-1 box-border cursor-pointer mb-2 rounded-md`">
                <!-- loading盒子 -->
                <div class="flex flex-col justify-center items-center  w-[7rem] h-[7rem]"
                  v-if="item && ['queued', 'running', null].includes(item?.status)">
                  <slot name="loading">
                    <SvgIcon icon="svg-spinners:blocks-shuffle-2" class="text-[30px]" />
                    <span class="h-[10px]" v-if="item.progress">生成进度: {{ item.progress }}%</span>
                  </slot>
                </div>
                <!-- 展示盒子 -->
                <img v-else-if="item?.imagePath" class="w-[7rem] h-[7rem]" :src="item.imagePath">
                <!-- 错误盒子 -->
                <errorSvg v-else :size="80" msg="预览图缺失" />
              </div>
            </div>
          </n-infinite-scroll>
          <div @click="changeCurrent(1)"
            :class="`h-[5%] flex items-center justify-center ${currentIndex === dataList.list.length - 1 ? 'cursor-not-allowed' : 'cursor-pointer'}`">
            <NIcon size="16" :class="`${currentIndex === dataList.list.length - 1 ? 'text-zinc-500' : 'text-primary'}`">
              <ChevronDown />
            </NIcon>
          </div>
        </div>
      </div>
    </template>
  </CreationStudioShell>
</template>

<style scoped>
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
:deep(.creation-workspace__content .bg-\[\#f1f5f9\]),
:deep(.creation-workspace__content .dark\:bg-\[\#1c1e24\]) { background: #1e1e1e !important; }
:deep(.creation-workspace__content .bg-\[\#F7F7FA\]),
:deep(.creation-workspace__content .dark\:bg-\[\#353944\]) { background: #141414 !important; }
</style>
