<script setup lang="ts">
import { showErrorOnce } from '@/utils/request/feedback'
import { ref } from "vue"
import imgActionsTemp from "./components/imgActionsTemp.vue"
import ImgActionsApi from "@/api/imgActions"
import { useMessage } from "naive-ui"

const message = useMessage()
const imgTemp = ref<InstanceType<typeof imgActionsTemp>>()


const formData = ref({
  title: "",
  sub_title: "",
  body_text: "",
  prompt_text_zh: "",
  prompt_text_en: "",
  wh_ratios: "横版" as "横版" | "竖版",
  lora_name: "",
  lora_weight: 0.8,
  ctrl_ratio: 0.7,
  ctrl_step: 0.7,
  creative_title_layout: true,
  generate_num: 4
})

// 预设的海报风格选项
const posterStyles = [
  { value: "2D插画1", label: "2D插画1", img: "https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/5391000271/p817373.jpeg" },
  { value: "2D插画2", label: "2D插画2", img: "https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/5391000271/p817371.jpeg" },
  { value: "浩瀚星云", label: "浩瀚星云", img: "https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/5391000271/p817370.jpeg" },
  { value: "浓郁色彩", label: "浓郁色彩", img: "https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/5391000271/p817378.jpeg" },
  { value: "光线粒子", label: "光线粒子", img: "https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/5391000271/p817368.jpeg" },
  { value: "透明玻璃", label: "透明玻璃", img: "https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/5391000271/p817374.jpeg" },
  { value: "剪纸工艺", label: "剪纸工艺", img: "https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/5391000271/p817376.jpeg" },
  { value: "折纸工艺", label: "折纸工艺", img: "https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/5391000271/p817380.jpeg" },
  { value: "中国水墨", label: "中国水墨", img: "https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/5391000271/p817377.jpeg" },
  { value: "中国刺绣", label: "中国刺绣", img: "https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/5391000271/p817372.jpeg" },
  { value: "真实场景", label: "真实场景", img: "https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/5391000271/p817382.jpeg" },
  { value: "2D卡通", label: "2D卡通", img: "https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/5391000271/p817384.png" },
  { value: "儿童水彩", label: "儿童水彩", img: "https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/5391000271/p817383.jpeg" },
  { value: "赛博背景", label: "赛博背景", img: "https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/5391000271/p817375.jpeg" },
  { value: "浅蓝抽象", label: "浅蓝抽象", img: "https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/5391000271/p817381.jpeg" },
  { value: "深蓝抽象", label: "深蓝抽象", img: "https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/5391000271/p817379.jpeg" },
  { value: "抽象点线", label: "抽象点线", img: "https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/5391000271/p817385.jpeg" },
  { value: "童话油画", label: "童话油画", img: "https://help-static-aliyun-doc.aliyuncs.com/assets/img/zh-CN/5391000271/p817369.jpeg" },
]

const createTask = async () => {
  if (!formData.value.title) {
    message.error("请输入主标题")
    return
  }

  if (!formData.value.prompt_text_zh) {
    message.error("请输入背景提示词")
    return
  }

  try {
    await ImgActionsApi.addPoster(formData.value)
    formData.value = {
      title: "",
      sub_title: "",
      body_text: "",
      prompt_text_zh: "",
      prompt_text_en: "",
      wh_ratios: "横版",
      lora_name: "",
      lora_weight: 0.8,
      ctrl_ratio: 0.7,
      ctrl_step: 0.7,
      creative_title_layout: false,
      generate_num: 4
    }
    imgTemp.value?.findList()
    if (imgTemp.value?.demoTab) {
      imgTemp.value.demoTab = "all"
    }
  } catch (error) {
    showErrorOnce(error instanceof Error ? error.message : '创建任务失败', message)
  }
}
</script>

<template>
  <imgActionsTemp ref="imgTemp" @createTask="createTask">
    <template #slider>
      <div class="flex flex-col space-y-[25px] w-full">
        <!-- 主标题 -->
        <div class="space-y-2">
          <div class="flex items-center text-[#828791] text-[12px] space-x-[5px]">
            <span>主标题（必填）</span>
            <n-tooltip>
              <template #trigger>
                <SvgIcon icon="tabler:message-report" />
              </template>
              <span>画面中最大的标题</span>
            </n-tooltip>
          </div>
          <n-input v-model:value="formData.title" maxlength="30" placeholder="例如：春节快乐" />
        </div>

        <!-- 副标题 -->
        <div class="space-y-2">
          <div class="flex items-center text-[#828791] text-[12px] space-x-[5px]">
            <span>副标题</span>
            <n-tooltip>
              <template #trigger>
                <SvgIcon icon="tabler:message-report" />
              </template>
              <span>画面中次要的标题</span>
            </n-tooltip>
          </div>
          <n-input v-model:value="formData.sub_title" maxlength="30" placeholder="例如：家庭团聚，共享天伦之乐" />
        </div>

        <!-- 正文 -->
        <div class="space-y-2">
          <div class="flex items-center text-[#828791] text-[12px] space-x-[5px]">
            <span>正文内容</span>
            <n-tooltip>
              <template #trigger>
                <SvgIcon icon="tabler:message-report" />
              </template>
              <span>画面中主要的文字内容、支持换行</span>
            </n-tooltip>
          </div>
          <n-input v-model:value="formData.body_text" type="textarea" maxlength="50" placeholder="支持换行，例如：春节是中国最重要的传统节日之一，它象征着新的开始和希望" />
        </div>

        <!-- 提示词 -->
        <div class="space-y-2">
          <div class="flex items-center text-[#828791] text-[12px] space-x-[5px]">
            <span>背景提示词（必填）</span>
            <n-tooltip>
              <template #trigger>
                <SvgIcon icon="tabler:message-report" />
              </template>
              <span>用于描述海报背景生成的提示词</span>
            </n-tooltip>
          </div>
          <div class="space-y-2">
            <n-input v-model:value="formData.prompt_text_zh" type="textarea" maxlength="50" placeholder="例如，小朋友画的可爱的龙，白色背景" />
          </div>
        </div>

        <!-- 版式选择 -->
        <div class="space-y-2">
          <div class="flex items-center text-[#828791] text-[12px]">
            <span>版式选择</span>
          </div>
          <n-radio-group v-model:value="formData.wh_ratios">
            <n-radio-button value="横版">横版</n-radio-button>
            <n-radio-button value="竖版">竖版</n-radio-button>
          </n-radio-group>
        </div>

        <!-- 生成张数 -->
        <div class="space-y-2">
          <div class="flex justify-between">
            <span class="text-[12px] text-[#828791]">生成张数</span>
            <span class="text-[12px] text-[#828791]">{{ formData.generate_num }}</span>
          </div>
          <n-slider v-model:value="formData.generate_num" :min="1" :max="4" :step="1" />
        </div>

        <!-- 海报风格 -->
        <div class="space-y-2">
          <div class="flex items-center text-[#828791] text-[12px]">
            <span>海报风格（可选）</span>
          </div>
          <div class="grid grid-cols-3 gap-4">
            <div
              v-for="style in posterStyles"
              :key="style.value"
              class="cursor-pointer relative rounded-lg overflow-hidden"
              :class="{'ring-2 ring-[--primaryColor]': formData.lora_name === style.value}"
              @click="formData.lora_name = style.value"
            >
              <img
                :src="style.img"
                :alt="style.label"
                class="w-full h-32 object-cover"
              />
              <div class="absolute bottom-0 left-0 right-0 bg-black/50 text-white text-xs p-1 text-center">
                {{ style.label }}
              </div>
            </div>
          </div>
        </div>

        <!-- 高级设置 -->
        <n-collapse>
          <n-collapse-item title="高级设置">
            <div class="space-y-4">

              <div class="space-y-2">
                <div class="flex justify-between">
                  <span class="text-[12px] text-[#828791]">风格权重</span>
                  <span class="text-[12px] text-[#828791]">{{ formData.lora_weight }}</span>
                </div>
                <n-slider v-model:value="formData.lora_weight" :min="0.01" :max="0.99" :step="0.1" />
              </div>

              <div class="space-y-2">
                <div class="flex justify-between">
                  <span class="text-[12px] text-[#828791]">留白效果</span>
                  <span class="text-[12px] text-[#828791]">{{ formData.ctrl_ratio }}</span>
                </div>
                <n-slider v-model:value="formData.ctrl_ratio" :min="0.01" :max="0.99" :step="0.1" />
              </div>

              <div class="space-y-2">
                <div class="flex justify-between">
                  <span class="text-[12px] text-[#828791]">留白步数</span>
                  <span class="text-[12px] text-[#828791]">{{ formData.ctrl_step }}</span>
                </div>
                <n-slider v-model:value="formData.ctrl_step" :min="0.01" :max="0.99" :step="0.1" />
              </div>

              <n-switch v-model:value="formData.creative_title_layout">
                <template #checked>启用创意排版</template>
                <template #unchecked>禁用创意排版</template>
              </n-switch>
            </div>
          </n-collapse-item>
        </n-collapse>
      </div>
    </template>
  </imgActionsTemp>
</template>