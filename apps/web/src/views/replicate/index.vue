<script setup lang="ts">
import WishLayoutSilder from "@/components/common/WishLayoutSilder.vue"
import emptyDataSvg from "@/components/common/emptyDataSvg.vue"
import { ref, onMounted, computed } from "vue"
import type { ResData } from "@/api/types"
import drawShowCardNew from "./components/showCard.vue"
import HotToast from "@/views/image/components/HotToast.vue"
import {
  sliderNumProvideKey,
  defaultSliderNum,
} from "../imgActions/provideKeys"
import { useBasicLayout } from "@/hooks/useBasicLayout"
import cloth from "./components/cloth.vue"
import extendImage from "./components/extandImage.vue"
import { useRoute } from 'vue-router'
import { useRouter } from 'vue-router'
import { getReplicateApi } from "@/api"
import { useAuthStore } from "@/store"

const router = useRouter();
const { isMobile } = useBasicLayout()
const route = useRoute()
const authStore = useAuthStore()
const globalConfig = computed(() => authStore.globalConfig)
let timer: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => clearTimeout(timer))
const isCollapse = ref(false)
const size = ref(10)
const drawList = ref<Tp.ReplicateInfo[]>([])
const totalCount = ref(0)
const isMore = computed(() => totalCount.value > size.value)
const sliderNum = defaultSliderNum
provide(sliderNumProvideKey, defaultSliderNum)
const modelVal = ref(0)
const conType = ref("cloth")
const changeModel = (val: number) => {
  modelVal.value = val
  if (val == 0) {
    conType.value = "cloth"
  } else if (val == 1) {
    conType.value = "extend"
  } else {
    conType.value = "bg"
  }
}

const drawComp = ref<InstanceType<typeof cloth>>()
const extendComp = ref<InstanceType<typeof extendImage>>()
const dellDraw = () => {
  setTimeout(() => {
    getRepList()
  }, 1000 * 1.5)
}
const createImg = async (type: string) => {
  console.log(type)
  if (type == "cloth") {
    if (!drawComp.value) return
    await drawComp.value.createCloth()
  } else {
    if (!extendComp.value) return
    await extendComp.value.createExtend()
  }

  dellDraw()
}
//获取列表
async function getRepList() {
  clearTimeout(timer)
  const res: ResData = await getReplicateApi({
    page: 1,
    pageSize: size.value,
  })
  const { list, total } = res.data
  // console.log(54, list,total);
  totalCount.value = total
  drawList.value = list || []
  const curTask = drawList.value.filter((item: any) =>
    ["starting"].includes(item.status)
  )
  if (curTask.length)
    timer = setTimeout(() => {
      getRepList()
    }, 3000)
}

const touchEnd = () => {
  console.log("touchEnd")
  if (isMore.value) {
    size.value = size.value + 10
    getRepList()
  }
}

onMounted(() => {
  getRepList()
  const { tab } = route.query
  if (tab) {
    changeModel(Number(tab))
  }
})
</script>
<template>
  <WishLayoutSilder
    :width="345"
    v-model:collapsed="isCollapse"
    sliderPlacement="left"
  >
    <template v-slot:slider>
      <div
        class="bg-[white] dark:bg-[#18181C] py-3 axuBtns flex flex-col justify-center absolute right-[0] left-0 bottom-[0] z-[30]"
      >
        <div class="justify-center flex gap-[10px]" v-if="!isCollapse">
          <n-button
            :bordered="false"
            type="primary"
            @click="createImg(conType)"
          >
            <span class="text-white font-bold">立即生成</span>
          </n-button>
        </div>
        <!-- <div class="mt-3 flex justify-center items-center ">
                <Copyright  :isLeft='true' v-if='! isCollapse'/>
            </div> -->
      </div>
      <div class="flex flex-col m-2">
        <div
        class="flex bg-[#F5F6F8] dark:bg-[#353944] primaryRadius justify-between p-3 cursor-pointer"
        @click="router.push('/image')"
      >
        <div class="flex items-center font-bold space-x-[5px]">
          <SvgIcon class="text-[16px]" icon="mingcute:left-line" />
          <span>返回图片创作</span>
        </div>
        <!-- <img class="w-[65px]" src="" alt="" /> -->
      </div>
        <div class="pt-[10px]">
          <HotToast :msg="globalConfig.replicate_notice" />
        </div>
        <span class="font-bold mb-[10px] mt-[30px]">选择模型</span>
        <div
          class="flex justify-between speace-between flex-wrap gap-[4px] mb-[20px]"
        >
          <!-- <div  class="relative cursor-pointer mb-[8px] w-[calc(50%-4px)] h-[48px] overflow-hidden primaryRadius  transition-all duration-200 text-center leading-[25px] border-[2px] border-transparent"
					:class="modelVal == i && '!border-[--primaryColor] dark:border-[--darkPrimaryColor] '"
					@click="changeModel(i)"
					v-for="(tar,i) in modelList" :key='i'>
					<img class="w-full h-full !rounded-none" :src="tar.img" alt="" />
					<div
						class="absolute bottom-[0] text-[12px] text-[white] h-[20px] w-full flex justify-center items-center backdrop-blur-[6px]">
						<div class="w-[120px] text-[12px] text-center">{{tar.title}}</div>
					</div>
                </div> -->
          <div
            v-if="globalConfig.replicate_ecommerce_state == '1'"
            class="relative cursor-pointer mb-[8px] w-[calc(50%-4px)] h-[65px] overflow-hidden primaryRadius transition-all duration-200 text-center leading-[25px] border-[2px] border-transparent"
            :class="
              modelVal == 0 &&
              '!border-[--primaryColor] dark:border-[--darkPrimaryColor] '
            "
            @click="changeModel(0)"
          >
            <img
              class="w-full h-full !rounded-none"
              src="@/assets/cloth.png"
              alt=""
            />
            <div
              class="absolute bottom-[0] text-[12px] text-[white] h-[20px] w-full flex justify-center items-center backdrop-blur-[6px]"
            >
              <div class="w-[120px] text-[12px] text-center">虚拟试衣</div>
            </div>
          </div>
          <div
            v-if="globalConfig.replicate_realisticoutpainter_state == '1'"
            class="relative cursor-pointer mb-[8px] w-[calc(50%-4px)] h-[65px] overflow-hidden primaryRadius transition-all duration-200 text-center leading-[25px] border-[2px] border-transparent"
            :class="
              modelVal == 1 &&
              '!border-[--primaryColor] dark:border-[--darkPrimaryColor] '
            "
            @click="changeModel(1)"
          >
            <img
              class="w-full h-full !rounded-none"
              src="@/assets/rep_pic.png"
              alt=""
            />
            <div
              class="absolute bottom-[0] text-[12px] text-[white] h-[20px] w-full flex justify-center items-center backdrop-blur-[6px]"
            >
              <div class="w-[120px] text-[12px] text-center">图像扩展</div>
            </div>
          </div>
          <div
            v-if="globalConfig.replicate_realistic_state == '1'"
            class="relative cursor-pointer mb-[8px] w-[calc(50%-4px)] h-[65px] overflow-hidden primaryRadius transition-all duration-200 text-center leading-[25px] border-[2px] border-transparent"
            :class="
              modelVal == 2 &&
              '!border-[--primaryColor] dark:border-[--darkPrimaryColor] '
            "
            @click="changeModel(2)"
          >
            <img
              class="w-full h-full !rounded-none"
              src="@/assets/bg_change.png"
              alt=""
            />
            <div
              class="absolute bottom-[0] text-[12px] text-[white] h-[20px] w-full flex justify-center items-center backdrop-blur-[6px]"
            >
              <div class="w-[120px] text-[12px] text-center">背景替换</div>
            </div>
          </div>
        </div>

        <!-- 试衣 -->
        <cloth
          ref="drawComp"
          @clothCreate="$emit('clothCreate')"
          @draw-sent="createImg('cloth')"
          v-if="modelVal == 0 && globalConfig.replicate_ecommerce_state == '1'"
        ></cloth>
        <!-- 图像扩展 -->
        <template
          v-if="
            modelVal == 1 &&
            globalConfig.replicate_realisticoutpainter_state == '1'
          "
        >
          <extendImage
            type="extend"
            ref="extendComp"
            @extendCreate="dellDraw"
          ></extendImage>
        </template>
        <template
          v-if="modelVal == 2 && globalConfig.replicate_realistic_state == '1'"
        >
          <extendImage
            type="bgChange"
            ref="extendComp"
            @extendCreate="dellDraw"
          ></extendImage>
        </template>
      </div>
    </template>
    <template v-slot:content>
      <div
        class="flex w-full h-full bg-[#F7F7FA] dark:bg-[#353944] overflow-hidden"
      >
        <div v-if="!drawList.length" class="w-full h-full p-4">
          <div
            class="h-full flex bg-[#F7F7FA] dark:bg-[#353944] primaryRadius items-center justify-center"
          >
            <emptyDataSvg />
          </div>
        </div>
        <div class="w-full h-full" v-if="drawList.length">
          <div
            class="h-[30px] flex justify-between items-center"
            v-if="!isMobile"
          >
            <div></div>
            <WishSlider />
          </div>
          <div class="h-[calc(100%-30px)]">
            <WishScrollBar ref="scrollRef" @touch-end="touchEnd">
              <div
                class="min-h-full w-full overflow-hidden"
                :class="[isMobile ? '' : 'overflow-hidden']"
              >
                <div id="footer" ref="containerRef" />
                <div
                  class="dark:bg-[#353944] min-h-full"
                  v-if="drawList.length"
                >
                  <div class="h-50px" v-if="isMobile"></div>

                  <div
                    class="flex flex-col p-4 bg-[#F7F7FA] dark:bg-[#353944] min-h-full"
                  >
                    <n-grid
                      x-gap="12"
                      y-gap="12"
                      :cols="`1 s:1 m:2 l:2 xl:${sliderNum} 2xl:2`"
                      responsive="screen"
                    >
                      <n-gi v-for="(tar, i) in drawList" :key="i">
                        <drawShowCardNew
                          @query-data="getRepList"
                          :key="tar.id"
                          :info="tar"
                          :list="drawList"
                          :sliderNum="sliderNum"
                        />
                      </n-gi>
                    </n-grid>
                  </div>
                </div>
              </div>
            </WishScrollBar>
          </div>
        </div>
      </div>
    </template>
  </WishLayoutSilder>
</template>
