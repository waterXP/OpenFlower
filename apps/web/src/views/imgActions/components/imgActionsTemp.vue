<script setup lang="ts">
import WishLayoutSilder from "@/components/common/WishLayoutSilder.vue"
import { useAuthStore } from "@/store"
import { useRoute } from "vue-router"
import WishGridLayout from "@/components/common/WishGridLayout.vue"
import WishGridCard from "@/components/common/WishGridCard.vue"
import ImgActionsApi from "@/api/imgActions"
import useLoading from "@/useHooks/useLoading"
import { SvgIcon } from "@/components/common"
import { downloadFileSimple } from "@/utils/wishCommon"
import { useToRefsAppStore } from "@/store/wishAppStore"
import { sliderNumProvideKey, defaultSliderNum } from "../provideKeys"
import WishsliderTemplate from "@/components/WishsliderTemplate.vue"

provide(sliderNumProvideKey, defaultSliderNum)

const authStore = useAuthStore()
const globalConfig = computed(() => authStore.globalConfig)
const route = useRoute()
const { globalMenus } = useToRefsAppStore()

defineProps<{
  showFixedImg?: boolean
}>()

type pageArrayTp = {
  path: ImgActions.actionsTypes | "background-removal" | "style" | "upscale"
  actionLabel?: string
  hostMsg?: string
}

const pageArray: pageArrayTp[] = [
  {
    path: "background-removal",
    hostMsg: globalConfig.value.segmentationNotice,
  },
  {
    path: "enhance",
    hostMsg: globalConfig.value.enhanceNotice,
  },
  {
    path: "colorize",
    hostMsg: globalConfig.value.colorizeNotice,
  },
  {
    path: "style",
    hostMsg: globalConfig.value.imgStyleNotice,
  },
  {
    path: "upscale",
    hostMsg: globalConfig.value.scaleNotice,
  },
  {
    path: "poster",
    hostMsg: globalConfig.value.imgposterNotice,
  },
  {
    path: "inpaint",
  },
  {
    path: "r-background",
  },
  {
    path: "idphoto",
    actionLabel: "生成证件照",
  },
  {
    path: "colorization",
    actionLabel: "立即上色",
  },
]

function historyType(path?: pageArrayTp["path"]): ImgActions.actionsTypes | undefined {
  if (path === "background-removal") return "segmentation"
  if (path === "upscale") return "scale"
  if (path === "style") return "imgStyle"
  if (path === "colorization") return "colorize"
  return path
}

const pageInfo = computed(() => {
  const menu = globalMenus.value.find(item => item.menuPath.includes(route.path))
  const page = pageArray.find(item => route.path.split('/').includes(item.path))
  return {
    ...page,
    isShow: menu?.isToolbox ?? false,
    img: menu?.menuImg,
    name: menu?.menuTipText,
    text: (page?.actionLabel || menu?.menuTipText || "立即生成") + "（限会员）",
  }
})

const listArr = ref<WishRsp.Matting[]>([])
const page = ref(1)
const pageSize = ref(10)
const total = ref(0)
const { startLoading, closeLoading } = useLoading()
const findList = async (isLoading: boolean = true) => {
  startLoading(
    "请求列表中...",
    async () => {
      const resp = (
        await ImgActionsApi.list({
          page: page.value,
          size: pageSize.value,
          type: historyType(pageInfo.value.path),
        })
      ).data
      const { count, rows } = resp
      total.value = count
      listArr.value = rows
      hasUnfinishedTask()
      !isLoading && closeLoading("success", "请求列表成功!")
    },
    isLoading
  )
}
const touchEnd = () => {
  if (total.value > listArr.value.length) {
    pageSize.value += 10
    findList()
  }
}
// 判断是否有没有完成的任务
let hasUnfinishedTaskTimer: NodeJS.Timeout | null = null
const hasUnfinishedTask = () => {
  const is = listArr.value.some(
    (item) => (item.status > 1 || item.status == 0) && item.status != 1
  )
  if (is) {
    hasUnfinishedTaskTimer = setTimeout(() => findList(true), 1000 * 2)
  } else {
    clearTimeout(hasUnfinishedTaskTimer as NodeJS.Timeout)
    //刷新列表
    findList()
  }
}
const delTask = async (id: number) => {
  await ImgActionsApi.del(id)
  findList()
}

onMounted(() => {
  findList()
})
onUnmounted(() => {
  hasUnfinishedTaskTimer && clearTimeout(hasUnfinishedTaskTimer)
})

const $emits = defineEmits<{
  (e: "createTask"): () => void
}>()


// 没有数据选中新手教程
const demoTab = ref("demo")
defineExpose({ findList, demoTab })
const manuallySelected = ref(false)

watch(listArr, (newVal) => {
  if (newVal.length > 0 && !manuallySelected.value) {
    demoTab.value = "all"
  } else if (pageInfo.value.path !== 'poster') {
    demoTab.value = "all"
  }
}, { immediate: true })

const demoChangeTab = (e: string) => {
  manuallySelected.value = true
  demoTab.value = e
}

const posterExamples = ref([
  {
    id: 1,
    imageUrl: 'https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/8949386271/p849338.png',
    prompt: '中国龙，梅花，云朵',
    title: '中国刺绣风格'
  },
  {
    id: 2,
    imageUrl: 'https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/8949386271/p849343.png',
    prompt: '抽象艺术，几何形状，流动线条，极简主义，明亮色彩',
    title: '2D插画风格'
  },
  {
    id: 3,
    imageUrl: 'https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/8949386271/p849389.png',
    prompt: '朦胧远山，柳树，雨水，2D插画',
    title: '清新插画风格'
  },
  {
    id: 4,
    imageUrl: 'https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/8949386271/p849353.png',
    prompt: '灯笼，小猫，梅花',
    title: '童话油画风格'
  },
  {
    id: 5,
    imageUrl: 'https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/8949386271/p849345.png',
    prompt: '创意海报生成，自由设计，瞬间点亮创意生活',
    title: '浅蓝抽象风格'
  },
  {
    id: 6,
    imageUrl: 'https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/8949386271/p849351.png',
    prompt: 'uminous Particles, Streamlined, holography, Particles, Abstract, Blue and Purple, Tech Style',
    title: '深蓝抽象风格'
  },
  {
    id: 7,
    imageUrl: 'https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/8949386271/p849357.png',
    prompt: '闪亮的星星，月亮，银河，卫星',
    title: '剪纸工艺风格'
  },
  {
    id: 8,
    imageUrl: 'https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/8949386271/p849359.png',
    prompt: '黑色背景上的色彩爆炸，精细渲染的纹理，简单曲线，创新的页面设计，高速胶片，流线型的形式',
    title: '浓郁色彩风格'
  }
])

</script>
<template>
  <WishLayoutSilder>
    <template #slider>
      <WishsliderTemplate
        @create-task="$emits('createTask')"
        :host-msg="pageInfo.hostMsg"
        :isShow="pageInfo.isShow"
        :img="pageInfo.img"
        :name="pageInfo.name"
        :text="pageInfo.text"
      >
        <slot name="slider"></slot>
      </WishsliderTemplate>
    </template>
    <template #content>
      <n-tabs
        type="line"
        animated
        :tabs-padding="10"
        tab-style="padding: 12px 15px;"
        pane-style="overflow:scroll; height:100%;"
        v-bind:value="demoTab"
        :on-update:value="demoChangeTab"
      >
        <n-tab-pane
          v-if="pageInfo.path === 'poster'"
          name="demo"
          tab="海报示例"
        >
          <div class="grid grid-cols-3 gap-4 p-4">
            <div v-for="example in posterExamples"
                 :key="example.id"
                 class="flex flex-col items-center">
              <n-card hoverable class="w-full">
                <div class="flex">
                  <!-- 左侧图片 -->
                  <div class="w-2/3">
                    <n-image
                      :src="example.imageUrl"
                      class="w-full object-cover rounded"
                    />
                  </div>
                  <!-- 右侧内容 -->
                  <div class="w-1/3 flex flex-col pl-4">
                    <h3 class="text-lg font-bold mb-2">{{ example.title }}</h3>
                    <div class="text-sm text-gray-400">
                      <div class="mb-2">
                        <div class="font-medium">提示词：</div>
                        <div class="">{{ example.prompt }}</div>
                      </div>
                    </div>
                  </div>
                </div>
              </n-card>
            </div>
          </div>
        </n-tab-pane>
        <n-tab-pane name="all" tab="我的创作">
          <WishGridLayout :items="listArr" @touchEnd="touchEnd">
            <template #default="{ item }">
          <WishGridCard
            :isError="item.status < 0"
            :isSuccess="item.status == 1"
            :isLoading="item.status > 1 || item.status == 0"
            :imgSrc="item.modifyImageUrl"
            :fixed-img-src="showFixedImg ? item.originalImageUrl : undefined"
            mosaic
          >
            <template #bottomLeftContent>
              <slot name="bottomLeftContent" :item="item">
                <n-tooltip display-directive="show">
                  <template #trigger>
                    <n-button secondary>
                      <div class="flex items-center space-x-[5px]">
                        <SvgIcon icon="mingcute:pic-line" />
                        <span>{{ pageInfo.path === 'poster' ? '背景图' : '原图' }}</span>
                      </div>
                    </n-button>
                  </template>
                  <n-image class="w-[200px]" :src="item.originalImageUrl" />
                </n-tooltip>
              </slot>
            </template>
            <template #bottomRightContent>
              <slot name="bottomRightContent" :item="item"> </slot>
              <n-button
                v-if="item.modifyImageUrl"
                secondary
                @click="downloadFileSimple(item.modifyImageUrl)"
              >
                <div class="flex items-center space-x-[5px]">
                  <SvgIcon icon="mingcute:download-line" />
                  <span>下载</span>
                </div></n-button
              >
              <n-popconfirm @positive-click="delTask(item.id)">
                <template #trigger>
                  <n-button secondary
                    ><div class="flex items-center space-x-[5px]">
                      <SvgIcon icon="mingcute:delete-2-line" />
                      <span>删除</span>
                    </div></n-button
                  >
                </template>
                <div>确认删除吗?</div>
                </n-popconfirm>
              </template>
            </WishGridCard>
          </template>
          </WishGridLayout>
        </n-tab-pane>
      </n-tabs>
    </template>
  </WishLayoutSilder>
</template>
