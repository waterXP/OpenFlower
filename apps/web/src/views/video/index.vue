<script setup lang="ts">
import { showErrorOnce } from '@/utils/request/feedback'
import { isModelsellSupplierSwitching } from '@/composables/useModelsellSuppliers'
import { useCreationSubmit } from '@/composables/useCreationSubmit'
import { accountFeatures } from '@/constants/accountFeatures'
import { ref, watchEffect, computed, reactive, watch, provide } from 'vue'
import CreationStudioShell from '@/components/creation/CreationStudioShell.vue'
import CreationFieldSelect from '@/components/creation/CreationFieldSelect.vue'
import CreationModelSelect, { type CreationModelOption } from '@/components/creation/CreationModelSelect.vue'
import { fetchModelDisplayConfig, type ModelDisplayConfig } from '@/api/modelDisplayConfig'
import { resolveVideoModelOptions, resolveVideoModelSubmission } from './videoModelCatalog'
import GenericVideoPanel from './components/GenericVideoPanel.vue'
import { buildGenericVideoPayload, createGenericVideoForm, normalizeGenericVideoCapabilities, validateGenericVideoForm } from './genericVideoPanel'
import { buildSeedanceDraftFinalPayload, getSeedanceDraftEligibility, isSeedance25Model, readSeedanceDraftTask } from './seedanceDraft'
import {
  sliderNumProvideKey,
  defaultSliderNum,
} from "../imgActions/provideKeys"
import WishUpload from "@/components/common/WishUpload.vue"
import AiLumaVideoApi from "@/api/aiVideo"
import { useBasicLayout } from '@/hooks/useBasicLayout'
const { isMobile } = useBasicLayout()
const videoGridColumns = computed(() => isMobile.value ? 1 : 2)
const videoAssetBaseUrl = 'https://cdn.aiznt.com'
const videoInspirationAssetBaseUrl = 'https://cdn.modelsp.com/static/video'
const sliderNum = ref(defaultSliderNum)
provide(sliderNumProvideKey, sliderNum)
import WishGridLayout from "@/components/common/WishGridLayout.vue"
import WishVideo from "@/components/common/WishVideo.vue"
import { sleep } from "@/utils/wishCommon"
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import videoCard from "./components/videoCard.vue"
import { useIsDark } from '@/hooks/useIsDark'
const isDark = useIsDark()

const tabsArr = ref([
  {
    text: "文生视频",
    type: "text",
  },
  {
    text: "图生视频",
    type: "img",
  },
])
const activeTab = ref<"text" | "img">("text")
const advancedOpen = ref(false)
const selectedVideoModelId = ref('')
const remoteModelConfigs = ref<ModelDisplayConfig[]>([])
const videoModelOptions = computed<CreationModelOption[]>(() => resolveVideoModelOptions(remoteModelConfigs.value))
const selectedVideoConfig = computed(() => remoteModelConfigs.value.find(config => config.model === selectedVideoModelId.value))
const genericVideoCapabilities = computed(() => normalizeGenericVideoCapabilities({
  ...selectedVideoConfig.value?.capabilities,
  supportsDraft: selectedVideoConfig.value?.capabilities?.supportsDraft ?? isSeedance25Model(resolveVideoModelSubmission(selectedVideoModelId.value, false, selectedVideoConfig.value?.capabilities).model),
}))
const usesGenericVideoPanel = computed(() => genericVideoCapabilities.value.inputSchema === 'generic-video')
const genericVideoForm = ref(createGenericVideoForm(genericVideoCapabilities.value))

watch(genericVideoCapabilities, (capabilities) => {
  genericVideoForm.value = createGenericVideoForm(capabilities)
}, { deep: true })

const createSizes = [
  {
    size: "16:9",
  },
  {
    size: "9:16",
  },
  {
    size: "1:1",
  },
  {
    size: "5:2",
  },
  {
    size: "4:5",
  },
  {
    size: "4:3",
  },
]

const createSeconds: {
  [key: string]: number[]
} = {
  lumaRunwayModel: [5, 10],
  lumaOther: [5],
  keling:[5, 10],
  pika:[5, 10],
  sora2Model:[10, 15]
}

const formState = reactive<Omit<lumaVideo.lumaBody, 'cnPrompt' | 'enPrompt' | 'model'>>({
  aspect_ratio: "16:9",
  user_prompt: "",
  image_url: "",
  image_tail:'',
  style: "",
  sfx: false,
  frameRate: 24,
  motion:2,
  guidanceScale:12,
  seconds: 5,
  mode: "lumaPikaModel",
  negative_prompt: "",
  kelingMode: 'std',
  cfg_scale:0.0,
  hd: false,
  camera_control: {
    type:'',
    config:{
      horizontal:1,
      vertical:1,
      pan:1,
      tilt:1,
      roll:1,
      zoom:1,
    }
  }

})
const { submitting, submitDisabled, submitError, submit, markAccepted } = useCreationSubmit<'video'>()
const createTask = () => submit('video', submitVideo, '视频任务提交失败，请稍后重试')

async function submitVideo() {
  if (isModelsellSupplierSwitching()) return window.$message?.warning('请等待供应商切换完成')

  if (!selectedVideoModelId.value) {
    return window.$message?.error("暂无可用的视频模型，请先在后台配置")
  }
  const type = activeTab.value
  if (!usesGenericVideoPanel.value && type === "img") {
    if (!formState.image_url) {
      return window.$message?.error("请上传图片")
    }
  }
  if (usesGenericVideoPanel.value) {
    const error = validateGenericVideoForm(genericVideoCapabilities.value, genericVideoForm.value, formState.user_prompt || '')
    if (error) return window.$message?.error(error)
  } else if (!formState.user_prompt) {
    return window.$message?.error("请输入创意描述")
  }
  const submission = resolveVideoModelSubmission(selectedVideoModelId.value, !!formState.image_url, selectedVideoConfig.value?.capabilities)
  const submitModel = submission.mode === 'sora2Model' ? sora2ModelVersion.value : submission.model
  const genericPayload = usesGenericVideoPanel.value
    ? buildGenericVideoPayload(genericVideoCapabilities.value, genericVideoForm.value)
    : {}
  const payload = {
    ...formState,
    ...(usesGenericVideoPanel.value ? { image_url: undefined, image_tail: undefined } : {}),
    ...genericPayload,
    enPrompt: formState.user_prompt,
    cnPrompt: formState.user_prompt,
    video_url: usesGenericVideoPanel.value ? undefined : pageState.activeVideo?.video_url,
    task_id: pageState.activeVideo?.luma_video_id,
    expand_prompt: usesGenericVideoPanel.value ? undefined : pageState.activeVideo?.user_prompt,
    mode: submission.mode,
    model: submitModel,
    catalogModel: selectedVideoModelId.value,
  }
  // Users can edit the next prompt while the previous task is entering the queue.
  let edited = false
  const stop = watch([formState, genericVideoForm, selectedVideoModelId, activeTab, () => pageState.activeVideo], () => {
    edited = true
  }, { deep: true, flush: 'sync', once: true })
  try {
    await AiLumaVideoApi.add(payload)
  } finally {
    stop()
  }
  markAccepted()
  window.$message?.success("添加任务成功!")
  demoTab.value = "all"
  void getList(false)
  if (edited) return
  formState.user_prompt = ""
  formState.negative_prompt = ""
  formState.image_url = ""
  formState.image_tail = ""
  genericVideoForm.value.referenceImages = []
  genericVideoForm.value.referenceVideoUrl = ''
  genericVideoForm.value.referenceAudioUrl = ''
  genericVideoForm.value.referenceVideoUrls = []
  genericVideoForm.value.referenceAudioUrls = []
  genericVideoForm.value.headImage = ''
  genericVideoForm.value.tailImage = ''
  pageState.activeVideo = undefined
}

const queryState = reactive({
  page: 1,
  pageSize: 10,
})
const pageState = reactive<{
  count: number
  videos: lumaVideo.lumaInfo[]
  activeVideo?: lumaVideo.lumaInfo
}>({
  count: 0,
  videos: [],
})

// 没有数据选中新手教程
const demoTab = ref("demo")
const isCollapse = ref(false)
const creationWorkspace = computed<'generations' | 'examples'>({
  get: () => demoTab.value === 'all' ? 'generations' : 'examples',
  set: value => { demoTab.value = value === 'generations' ? 'all' : 'demo' },
})
const demoChangeTab = (e: string | number) => {
	demoTab.value = String(e)
}
const getList = async (isReturn = true) => {
  if (
    pageState.videos.length >= pageState.count &&
    pageState.count != 0 &&
    isReturn
  )
    return
  const resp = await AiLumaVideoApi.list(queryState)
  pageState.count = resp.count
  pageState.videos = resp.rows
  const isHashEnd = pageState.videos.find(
    (item) => item.status === "processing" || item.status === "pending"
  )
  if (isHashEnd) {
    await sleep(1)
    await getList(false)
  }
  if (pageState.videos.length >= 1) {
    demoTab.value = "all";
  }

}
const getProgress = (item: any) => {
  try {
    const p = (item?.video_info as any)?.progress
    if (!p) return undefined
    const num = typeof p === 'string' ? parseInt(p) : Number(p)
    return isNaN(num) ? undefined : num
  } catch (e) {
    return undefined
  }
}
const touchEnd = () => {
  queryState.pageSize = queryState.pageSize + 10
  getList(false)
}

const delTask = async (id: number) => {
  try {
    await AiLumaVideoApi.del(id)
    pageState.videos = pageState.videos.filter(item => item.id !== id)
    pageState.count = Math.max(0, pageState.count - 1)
    window.$message?.success('删除成功')
  } catch {
    window.$message?.error('删除失败，请稍后重试')
  }
}

const finalizingDraftIds = ref<number[]>([])
const finalizeDraft = async (item: lumaVideo.lumaInfo) => {
  if (finalizingDraftIds.value.includes(item.id)) return
  const draft = readSeedanceDraftTask(item)
  const eligibility = getSeedanceDraftEligibility(draft)
  if (!eligibility.allowed) return window.$message?.error(eligibility.reason)
  finalizingDraftIds.value.push(item.id)
  try {
    const catalogModel = draft.catalogModel || remoteModelConfigs.value.find(config =>
      resolveVideoModelSubmission(config.model, false, config.capabilities).model === draft.model,
    )?.model || draft.model
    await AiLumaVideoApi.add(buildSeedanceDraftFinalPayload({
      model: draft.model,
      catalogModel,
      draftTaskId: draft.taskId,
      outputFormat: draft.outputFormat,
      returnLastFrame: draft.returnLastFrame,
      watermark: draft.watermark,
    }))
    window.$message?.success('已创建 1080p 正式视频任务，草稿预览仍保留')
    void getList(false)
  } catch (error: any) {
    showErrorOnce(error?.message || '创建正式视频失败，请稍后重试')
  } finally {
    finalizingDraftIds.value = finalizingDraftIds.value.filter(id => id !== item.id)
  }
}

watch(videoModelOptions, (options) => {
  if (!options.some(option => option.value === selectedVideoModelId.value))
    selectedVideoModelId.value = String(options[0]?.value || '')
}, { immediate: true })

watch(selectedVideoModelId, (modelId) => {
  if (modelId)
    formState.mode = resolveVideoModelSubmission(modelId, !!formState.image_url, selectedVideoConfig.value?.capabilities).mode
})
const sora2ModelVersion = ref<'sora-2'|'sora-2-pro'>('sora-2')

onMounted(() => {
  fetchModelDisplayConfig('video')
    .then((res: any) => {
      const list = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : [])
      remoteModelConfigs.value = list
    })
    .catch(() => { remoteModelConfigs.value = [] })
  getList()
})
const videoMod = ref([
  { title:'高性能',val:'std'},
{ title:'高表现',val:'pro'}])
const yjControlOpts: { label: string; value: lumaVideo.camera_control['type'] }[] = [
  { label:'请选择',value:''},
  { label:'简单运镜',value:'simple'},
  { label:'镜头下压并后退->下移拉远',value:'down_back'},
  { label:'镜头前进并上仰->推进上移',value:'forward_up'},
  { label:'先右旋转后前进->右旋推进',value:'right_turn_forward'},
  { label:'先左旋并前进左->旋推进',value:'left_turn_forward'},
]

const handleCameraControlOpts = (value: string | number | null) => {
  const option = yjControlOpts.find(item => item.value === value)
  if (!option) return
  formState.camera_control.type = option.value
  // 运镜控制仅支持 5 秒视频。
  if (option.value) formState.seconds = 5
  createSeconds.keling = option.value ? [5] : [5, 10]
}
// 'horizontal'|'vertical'|"pan"|"tilt"|"roll"|"zoom"
const yjTypeOpts=([
  { label:'水平运镜',value:'horizontal'},
  { label:'垂直运镜',value:'vertical'},
  { label:'水平摇镜',value:'pan'},
  { label:'垂直摇镜',value:'tilt'},
  { label:'旋转运镜',value:'roll'},
  { label:'拉远/推进',value:'zoom'},
])

const camera_data = ref(1)
const yjTypeVal=ref('')

watchEffect(() => {
     if(yjTypeVal.value=='horizontal'){
      formState.camera_control.config.horizontal=camera_data.value
    }else if(yjTypeVal.value=='vertical'){
      formState.camera_control.config.vertical=camera_data.value
    }else if(yjTypeVal.value=='pan'){
      formState.camera_control.config.pan=camera_data.value
    }else if(yjTypeVal.value=='tilt'){
      formState.camera_control.config.tilt=camera_data.value
    } else if (yjTypeVal.value == 'roll') {
      formState.camera_control.config.roll=camera_data.value
    } else if (yjTypeVal.value == 'zoom') {
      formState.camera_control.config.zoom=camera_data.value
    }

})
const handleyjTypeOpts = (val: string) => {
      yjTypeVal.value=val

}

//纵横比
const aspectRatio = ref([
  { label: "横屏视频", value: "16:9" },
  { label: "竖屏视频", value: "9:16" },
  { label: "方形", value: "1:1" },
])

//pike 风格选择

const selectedStyleId = ref(0)
const selectStyle = (id: number, key: string) => {
  // 如果当前选中项是同一个，则取消选中
  if (selectedStyleId.value === id) {
    selectedStyleId.value = 0 // 取消选中
    formState.style = '' // 可选：清空样式，视需求而定
  } else {

// 使用正则表达式替换 it 前面的所有内容以及 it
const regex = /(.*?)( it )/; // 匹配 it 前面的所有内容
formState.user_prompt = formState.user_prompt.replace(regex, ``);


    formState.user_prompt = key + " it " + formState.user_prompt;
    formState.style = key;
    selectedStyleId.value = id;
  }
}



const pikaStyles = ref([
  {
    id:1,
    key:'Inflate',
    name: "膨胀",
    url: `${videoAssetBaseUrl}/website/pikaffect/inflate.webm`,
  },
  {
    id:2,
    key:'Melt',
    name: "融化",
    url: `${videoAssetBaseUrl}/website/pikaffect/melt.webm`,
  },
  {
    id:3,
    key:'Explode',
    name: "爆炸",
    url: `${videoAssetBaseUrl}/website/pikaffect/explode.webm`,
  },
  {
    id:4,
    key:'Squish',
    name: "压扁",
    url: `${videoAssetBaseUrl}/website/pikaffect/squish.webm`,
  },
  {
    id:5,
    key:'Crush',
    name: "压碎",
    url: `${videoAssetBaseUrl}/website/pikaffect/crush.webm`,
  },
  {
    id:6,
    key:'Cake-ify',
    name: "蛋糕化",
    url: `${videoAssetBaseUrl}/website/pikaffect/cake-ify.webm`,
  },
  {
    id:7,
    key:'Deflate',
    name: "放气",
    url: `${videoAssetBaseUrl}/website/pikaffect/deflate.webm`,
  },
  {
    id:8,
    key:'Crumble',
    name: "碎裂",
    url: `${videoAssetBaseUrl}/website/pikaffect/crumble.webm`,
  },
  {
    id:9,
    key:'Dissolve',
    name: "溶解",
    url: `${videoAssetBaseUrl}/website/pikaffect/dissolve.webm`,
  },
  {
    id:10,
    key:'Levitate',
    name: "悬浮",
    url: `${videoAssetBaseUrl}/website/pikaffect/levitate.webm`,
  },
  {
    id:11,
    key:'Decapitate',
    name: "斩首",
    url: `${videoAssetBaseUrl}/website/pikaffect/decapitate.webm`,
  },
  {
    id:12,
    key:'Eye-pop',
    name: "眼球爆炸",
    url: `${videoAssetBaseUrl}/website/pikaffect/eye-pop.webm`,
  },
])


const playVideo = (event: Event) => {
  const video = event.currentTarget as HTMLVideoElement
  video.controls = true
  video.muted = false
  video.volume = 1
  void video.play().catch(() => undefined)
}

const pauseVideo = (event: Event) => {
  const video = event.currentTarget as HTMLVideoElement
  video.pause()
  video.controls = false
}

const toggleVideo = (event: Event) => {
  const video = event.currentTarget as HTMLVideoElement
  if (video.paused)
    void video.play().catch(() => undefined)
  else
    video.pause()
}

const scrollVideoInspiration = (event: WheelEvent) => {
  if (event.ctrlKey)
    return

  const container = (event.currentTarget as HTMLElement).closest<HTMLElement>('.video-inspiration')
  if (!container || container.scrollHeight <= container.clientHeight)
    return

  event.preventDefault()
  container.scrollTop += event.deltaY
}

const demoVideos = ref([
  {
    src: `${videoInspirationAssetBaseUrl}/pika.mp4`,
    title: "Pika 创意影像",
    description: "Pika是一个将创意转化为AI视频的平台，只需一句话，即可生成一段精彩的视频，上传一张图，就可以让图片马上活起来，可以广泛应用于短视频创作、电影短剧分镜制作、电商视频、广告宣传片、小说推文视频等领域。 AI生成短视频的时代已经到来，赶快开始体验吧！"
  },
  {
    src: `${videoInspirationAssetBaseUrl}/keling001.mp4`,
    title: "可灵动态叙事",
    description: "可灵图生视频模型以卓越的图像理解能力为基础，将静态图像转化为生动的5秒精彩视频。配上创作者不同的文本输入，即生成多种多样的运动效果，让您的视觉创意无限延展。"
  },
  {
    src: `${videoInspirationAssetBaseUrl}/luma.webm`,
    title: "Luma 电影质感",
    description: "Luma生成的视频的表现相当惊艳，无论是画质、美学表现、运动幅度、概念组合等等，绝对是电影级表现。"
  },
  {
    src: `${videoInspirationAssetBaseUrl}/runway.mp4`,
    title: "Runway 风格实验",
    description: "Runway是一款基于人工智能的视频生成系统，它可以根据用户的输入生成具有独特风格的视频。它可以生成具有独特风格的视频，包括摄影、动画、游戏、科幻、恐怖、纪录片等等。"
  },
  {
    src: `${videoInspirationAssetBaseUrl}/vidu001.mp4`,
    title: "Vidu 公路追逐",
    description: "镜头跟随一辆带有黑色车顶行李架的白色老式SUV，它在陡峭的山坡上一条被松树环绕的陡峭土路上加速行驶，轮胎扬起灰尘，阳光照射在SUV上行驶土路，给整个场景投射出温暖的光芒。土路缓缓地蜿蜒延伸至远方，看不到其他汽车或车辆。道路两旁都是红杉树，零星散落着一片片绿意。从后面看，这辆车轻松地沿着曲线行驶，看起来就像是在崎岖的地形上行驶。土路周围是陡峭的丘陵和山脉，上面是清澈的蓝天和缕缕云彩。"
  },
  {
    src: `${videoInspirationAssetBaseUrl}/vidu002.mp4`,
    title: "Vidu 艺术肖像",
    description: "这是一只蓝眼睛的橙色猫的肖像，慢慢地旋转，灵感来自维米尔的《戴珍珠耳环的女孩》，画面上戴着珍珠耳环，棕色头发像荷兰帽一样，黑色背景，工作室灯光。"
  },
  {
    src: `${videoInspirationAssetBaseUrl}/vidu003.mp4`,
    title: "Vidu 海边幻境",
    description: "在一个古色古香的海边小屋里，阳光沐浴着房间，镜头缓慢过渡到一个阳台，俯瞰着宁静的大海，最后镜头定格在漂浮着大海、帆船和倒影般的云彩。"
  },
  {
    src: `${videoInspirationAssetBaseUrl}/keling002.mp4`,
    title: "可灵羽毛特写",
    description: "特写镜头下，一只亮蓝色鹦鹉的羽毛在光线下闪闪发光，展示出其独特的羽毛和鲜艳的色彩"
  },
  {
    src: `${videoInspirationAssetBaseUrl}/keling003.mp4`,
    title: "可灵咖啡时刻",
    description: "一只手将牛奶从钢制打奶壶倒入桌上一杯咖啡中，背景为模糊的厨房"
  },
  {
    src: `${videoInspirationAssetBaseUrl}/pika15-006.mp4`,
    title: "Pika 樱花漫舞",
    description: "The cherry blossoms are fluttering in the air."
  },
  {
    src: `${videoInspirationAssetBaseUrl}/pika15-005.mp4`,
    title: "Pika 逆风航行",
    description: "At that time, the Austrian princess Sissi had herself tied to the top of the mast of her sailboat and steered the boat against the wind and waves."
  },
  {
    src: `${videoInspirationAssetBaseUrl}/pika15-004.mp4`,
    title: "Pika Squish",
    description: "Squish it"
  }
])

</script>

<template>
  <CreationStudioShell
    v-model:collapsed="isCollapse"
    v-model:active-workspace="creationWorkspace"
    title="视频生成器">
    <template #slider>
      <div class="wavespeed-video-panel flex flex-col px-[5px]">
          <div class="flex relative" v-if="pageState.activeVideo">
            <WishVideo :height="150" :src="previewMediaUrl(pageState.activeVideo.video_url || undefined)" />
            <div class="absolute top-[10px] right-[10px]" @click.stop="pageState.activeVideo = undefined">
              <SvgIcon class="text-[24px] hover:text-[--primaryColor] transition-all duration-200 cursor-pointer"
                icon="ic:sharp-cancel" />
            </div>
          </div>
          <div class="creation-model-select">
            <div class="creation-field-label">模型</div>
            <CreationModelSelect
              :model-value="selectedVideoModelId"
              :options="videoModelOptions"
              placeholder="选择视频模型"
              @update:model-value="value => selectedVideoModelId = String(value)"
            />
          </div>
          <n-tabs v-if="!usesGenericVideoPanel" v-model:value="activeTab" class="video-mode-tabs" type="segment" animated>
            <n-tab-pane v-for="tab in tabsArr" :key="tab.type" :name="tab.type">
              <template #tab>{{ tab.text }}</template>
            </n-tab-pane>
          </n-tabs>
          <div class="video-panel-section video-panel-section--prompt flex flex-col gap-[10px]">
            <div class="video-section-heading">
              <span>PROMPT <b>*</b></span>
            </div>
            <div class="flex flex-col gap-[5px]">
              <div class="video-prompt-field relative">
                <n-input class="!bg-[transparent]" :bordered="false" placeholder="请输入创意描述，包含内容主体+动作/场景，一键生成视频" type="textarea"
                  v-model:value="formState.user_prompt" :autosize="{ minRows: 4, maxRows: 4 }" />
              </div>
            </div>
            <div class="video-prompt-footer">
              <span>{{ formState.user_prompt.length }} 字</span>
              <button type="button" @click="formState.user_prompt = ''">清空</button>
            </div>
          </div>

          <GenericVideoPanel
            v-if="usesGenericVideoPanel"
            v-model="genericVideoForm"
            :capabilities="genericVideoCapabilities"
          />

          <div v-if="!usesGenericVideoPanel && activeTab === 'img'" class="video-panel-section video-panel-section--references">
            <div class="video-section-title"><span>REFERENCE IMAGES</span><em>{{ formState.image_url ? 1 : 0 }}/2</em></div>
            <div class="flex flex-col gap-[5px]">
              <div class="font-bold">上传图片</div>
              <div class="primaryRadius">
                <WishUpload v-model:url="formState.image_url" :max="1" />
              </div>
            </div>
            <div class="flex flex-col gap-[5px]" v-if="activeTab == 'img'&& formState.mode == 'keling'">
              <div class="font-bold">尾帧参考图片</div>
              <div class="primaryRadius">
                <WishUpload v-model:url="formState.image_tail" :max="1" />
              </div>
            </div>
            <p>可选 — 上传首帧或尾帧以启用图生视频</p>
          </div>

          <div v-if="!usesGenericVideoPanel" class="video-panel-section video-panel-section--settings flex flex-col gap-[12px]">
            <div class="video-section-title"><span>SETTINGS</span></div>

            <!-- pika配置项目 -->
            <div class="flex flex-col gap-[10px]" v-if="formState.mode == 'lumaPikaModel'">
              <div class="font-bold">风格选择（可选）</div>
              <n-grid x-gap="2" y-gap="2" :cols="2">
                <n-gi
                  class="cursor-pointer border-[3px] primaryRadius overflow-hidden flex justify-center items-center relative h-[88px]"
                  @click=selectStyle(tar.id,tar.key) :class="[
                  selectedStyleId  == tar.id
                    ? 'border-[--primaryColor]'
                    : 'border-[transparent]',
                ]" v-for="(tar, i) in pikaStyles" :key="i">
                  <video
                    :src="tar.url"
                    loop
                    muted
                    @mouseover="playVideo($event)"
                    @mouseleave="pauseVideo($event)"
                  ></video>
                  <span
                    class="absolute bottom-0 left-0 right-0 text-center h-[25px] text-[white] overflow-hidden primaryRadius">
                    <span
                      class="backdrop-blur-[30px] bg-opacity-20 bg-[#fff] absolute left-0 right-0 bottom-0 top-0 overflow-hidden primaryRadius"></span>
                    <span class="absolute left-0 right-0 bottom-0 top-0">
                      {{ tar.name }}</span>
                  </span>
                </n-gi>
              </n-grid>
            </div>

            <div class="flex flex-col gap-[10px]" v-if="formState.mode == 'sora2Model'">
              <div class="font-bold">模型版本</div>
              <n-grid :x-gap="12" :y-gap="8" :cols="2">
                <n-grid-item @click="sora2ModelVersion = 'sora-2'"
                  class="primaryRadius dark:bg-[#303033] font-bold h-[40px] cursor-pointer flex justify-center items-center"
                  :class="{
                    'text-[--primaryColor] bg-[#ffeff4]': sora2ModelVersion === 'sora-2',
                    'bg-[#EFF0F2]': sora2ModelVersion !== 'sora-2',
                  }">
                  <span>sora-2</span>
                </n-grid-item>
                <n-grid-item @click="sora2ModelVersion = 'sora-2-pro'"
                  class="primaryRadius dark:bg-[#303033] font-bold h-[40px] cursor-pointer flex justify-center items-center"
                  :class="{
                    'text-[--primaryColor] bg-[#ffeff4]': sora2ModelVersion === 'sora-2-pro',
                    'bg-[#EFF0F2]': sora2ModelVersion !== 'sora-2-pro',
                  }">
                  <span>sora-2-pro</span>
                </n-grid-item>
              </n-grid>
            <div class="flex items-center justify-between">
              <div class="font-bold">高清</div>
              <n-switch v-model:value="formState.hd" size="small" />
            </div>
            <div class="flex flex-col gap-[10px]">
              <div class="font-bold">纵横比</div>
              <n-grid :x-gap="12" :y-gap="8" :cols="2">
                <n-grid-item @click="formState.aspect_ratio = '16:9'"
                  class="primaryRadius dark:bg-[#303033] font-bold h-[40px] cursor-pointer flex justify-center items-center"
                  :class="{
                    'text-[--primaryColor] bg-[#ffeff4]': formState.aspect_ratio === '16:9',
                    'bg-[#EFF0F2]': formState.aspect_ratio !== '16:9',
                  }">
                  <span>16:9 横屏</span>
                </n-grid-item>
                <n-grid-item @click="formState.aspect_ratio = '9:16'"
                  class="primaryRadius dark:bg-[#303033] font-bold h-[40px] cursor-pointer flex justify-center items-center"
                  :class="{
                    'text-[--primaryColor] bg-[#ffeff4]': formState.aspect_ratio === '9:16',
                    'bg-[#EFF0F2]': formState.aspect_ratio !== '9:16',
                  }">
                  <span>9:16 竖屏</span>
                </n-grid-item>
              </n-grid>
            </div>
          </div>


            <div class="flex flex-col gap-[10px]" v-if="formState.mode == 'lumaPikaModel' && formState.image_url == ''">
              <div class="font-bold">生成尺寸</div>
              <!-- 栅格布局 -->
              <n-grid :x-gap="12" :y-gap="8" :cols="4">
                <n-grid-item v-for="(tar, i) in createSizes" @click="formState.aspect_ratio = tar.size"
                  class="primaryRadius dark:bg-[#303033] font-bold h-[40px] cursor-pointer flex justify-center items-center"
                  :class="{
                    'text-[--primaryColor] bg-[#ffeff4]':
                      formState.aspect_ratio === tar.size,
                    'bg-[#EFF0F2]': formState.aspect_ratio !== tar.size,
                  }" :key="i">
                  <span>{{ tar.size }}</span>
                </n-grid-item>
              </n-grid>
            </div>




            <template v-if="formState.mode == 'keling'">

              <div class="flex flex-col space-y-[15px]">
                <div class="flex justify-between font-[600] items-start">
                  <div class="flex items-center gap-[5px]">
                    <div>自由度</div>
                    <NPopover trigger="hover" :arrow-class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`"
                      :class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`" style="width: 300px">
                      <template #trigger>
                        <SvgIcon class="" icon="tabler:message-report" />
                      </template>
                      <div class="text text-[white] dark:text-[#000]">
                        值越大，模型自由度越小，与用户输入的提示词相关性越强
                      </div>
                    </NPopover>
                  </div>
                  <div class="flex">
                    <n-input-number v-model:value="formState.cfg_scale" clearable size="small" class="w-[115px]"
                      placeholder="请输入" :min="0" :max="2" />
                  </div>
                </div>
                <n-slider v-model:value="formState.cfg_scale" :max="1" :min="0" :step="0.1" />
              </div>
              <div class="flex flex-col gap-[10px]">
                <div class="font-bold">模式</div>
                <n-grid :x-gap="12" :y-gap="8" :cols="2">
                  <n-grid-item v-for="(mod, i) in videoMod" @click="formState.kelingMode = mod.val"
                    class="primaryRadius dark:bg-[#303033] font-bold h-[40px] cursor-pointer flex justify-center items-center"
                    :class="{
                        'text-[--primaryColor] bg-[#ffeff4]':
                          formState.kelingMode === mod.val,
                        'bg-[#EFF0F2]': formState.kelingMode !== mod.val,
                      }" :key="i">
                    <span>{{mod.title}}</span>
                  </n-grid-item>
                </n-grid>
              </div>
              <div class="flex flex-col gap-[10px]">
                <div class="font-bold">运镜控制</div>
                <CreationFieldSelect placeholder="请选择" :value="formState.camera_control.type" :options="yjControlOpts"
                  @update:value="handleCameraControlOpts" />
              </div>
              <template v-if="formState.camera_control.type === 'simple'">
                <div class="flex flex-col gap-[10px]">
                  <div class="font-bold">运镜类型</div>
                  <CreationFieldSelect placeholder="请选择" :value="yjTypeVal" :options="yjTypeOpts" @update:value="value => handleyjTypeOpts(String(value))" />
                </div>
                <div class="flex flex-col space-y-[15px]">
                  <div class="flex justify-between font-[600] items-start">
                    <div class="flex items-center gap-[5px]">
                      <div>运镜数值</div>
                      <NPopover trigger="hover" :arrow-class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`"
                        :class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`" style="width: 300px">
                        <template #trigger>
                          <SvgIcon class="" icon="tabler:message-report" />
                        </template>
                        <div class="text text-[white] dark:text-[#000]">
                          数值不能为0,若为0则自动传递数值1
                        </div>
                      </NPopover>
                    </div>
                    <div class="flex">
                      <n-input-number v-model:value="camera_data" clearable size="small" class="w-[115px]"
                        placeholder="请输入" :min="-10" :max="10" />
                    </div>
                  </div>
                  <n-slider v-model:value="camera_data" :max="10" :min="-10" :step="1" />
                </div>
              </template>
              <div class="flex flex-col gap-[10px]">
                <div class="font-bold">纵横比</div>
                <n-grid :x-gap="12" :y-gap="8" :cols="3">
                  <n-grid-item v-for="(mod, i) in aspectRatio" @click="formState.aspect_ratio = mod.value"
                    class="primaryRadius dark:bg-[#303033] py-[5px] h-[50px] cursor-pointer flex justify-center items-center text-[12px]"
                    :class="{
                        'text-[--primaryColor] bg-[#ffeff4]':
                          formState.aspect_ratio === mod.value,
                        'bg-[#EFF0F2]': formState.aspect_ratio !== mod.value,
                      }" :key="i">
                    <div class="flex flex-col items-center justify-center">
                      <span>{{mod.value}}</span>
                      <span>{{mod.label}}</span>

                    </div>
                  </n-grid-item>
                </n-grid>
              </div>
              <div class="flex flex-col gap-[5px]">
                <div class="font-bold">负向描述</div>
                <div class="bg-[#F5F6F8] dark:bg-[#353944] primaryRadius">
                  <n-input class="!bg-[transparent]" :bordered="false" placeholder="负向文本提示,描述画面中不想出现的内容" type="textarea"
                    max-length="200" v-model:value="formState.negative_prompt" :autosize="{
                      minRows: 4,
                      maxRows: 4,
                    }" />
                </div>
              </div>
            </template>


            <!-- Pika可选参数配置 -->

            <div v-if="formState.mode == 'lumaPikaModel' && advancedOpen" class="flex flex-col gap-[12px]">
              <div class="font-bold">高级参数（可选）</div>
<!--
              <div class="flex flex-col">
                <div class="flex justify-between font-[600] items-start">
                  <div class="flex items-center">
                    <div class="font-bold">开启音效</div>
                    <NPopover trigger="hover" :arrow-class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`"
                      :class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`" style="width: 300px">
                      <template #trigger>
                        <SvgIcon class="" icon="tabler:message-report" />
                      </template>
                      <div class="text text-[white] dark:text-[#000]">
                        开启音效后，视频会自动配音效
                      </div>
                    </NPopover>
                  </div>
                  <div class="flex">
                    <n-switch v-model:value="formState.sfx" size="small" />
                  </div>
                </div>
              </div> -->


              <div class="flex flex-col space-y-[5px]">
                <div class="flex justify-between font-[600] items-start">
                  <div class="flex items-center gap-[5px]">
                    <div>每秒帧数</div>
                    <NPopover trigger="hover" :arrow-class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`"
                      :class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`" style="width: 300px">
                      <template #trigger>
                        <SvgIcon class="" icon="tabler:message-report" />
                      </template>
                      <div class="text text-[white] dark:text-[#000]">
                        帧数越高，视频越流畅
                      </div>
                    </NPopover>
                  </div>
                  <div class="flex w-[40px]">
                    <n-input :value="String(formState.frameRate)" disabled />
                  </div>
                </div>
                <n-slider v-model:value="formState.frameRate" :max="24" :min="8" :step="1" />
              </div>

              <div class="flex flex-col space-y-[5px]">
                <div class="flex justify-between font-[600] items-start">
                  <div class="flex items-center gap-[5px]">
                    <div>运动幅度</div>
                    <NPopover trigger="hover" :arrow-class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`"
                      :class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`" style="width: 300px">
                      <template #trigger>
                        <SvgIcon class="" icon="tabler:message-report" />
                      </template>
                      <div class="text text-[white] dark:text-[#000]">
                        数值越大，画面变化幅度越大
                      </div>
                    </NPopover>
                  </div>
                  <div class="flex w-[40px]">
                    <n-input :value="String(formState.motion)" disabled />
                  </div>
                </div>
                <n-slider v-model:value="formState.motion" :max="4" :min="0" :step="1" />
              </div>

              <div class="flex flex-col space-y-[5px]">
                <div class="flex justify-between font-[600] items-start">
                  <div class="flex items-center gap-[5px]">
                    <div>文案一致性</div>
                    <NPopover trigger="hover" :arrow-class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`"
                      :class="`${isDark ? `!bg-[#fff]` : `!bg-[#000]`}`" style="width: 300px">
                      <template #trigger>
                        <SvgIcon class="" icon="tabler:message-report" />
                      </template>
                      <div class="text text-[white] dark:text-[#000]">
                        更接近你的提示词描述
                      </div>
                    </NPopover>
                  </div>
                  <div class="flex w-[40px]">
                    <n-input :value="String(formState.guidanceScale)" disabled />
                  </div>
                </div>
                <n-slider v-model:value="formState.guidanceScale" :max="25" :min="5" :step="1" />
              </div>

              <div class="flex flex-col gap-[5px]">
                <div class="font-bold">负向描述</div>
                <div class="bg-[#F5F6F8] dark:bg-[#353944] primaryRadius">
                  <n-input class="!bg-[transparent]" :bordered="false" placeholder="负向文本提示,描述画面中不想出现的内容" type="textarea"
                    max-length="200" v-model:value="formState.negative_prompt" :autosize="{
                      minRows: 4,
                      maxRows: 4,
                    }" />
                </div>
              </div>
            </div>
            <div class="flex flex-col gap-[10px]" v-if="createSeconds[formState.mode]">
              <div class="font-bold">视频时长</div>
              <n-grid :x-gap="12" :y-gap="8" :cols="4">
                <n-grid-item v-for="(tar, i) in (formState.mode=='sora2Model' && sora2ModelVersion=='sora-2-pro' ? [...createSeconds[formState.mode], 25] : createSeconds[formState.mode])" @click="formState.seconds = tar"
                  class="primaryRadius dark:bg-[#303033] font-bold h-[40px] cursor-pointer flex justify-center items-center"
                  :class="{
                    'text-[--primaryColor] bg-[#ffeff4]':
                      formState.seconds === tar,
                    'bg-[#EFF0F2]': formState.seconds !== tar,
                  }" :key="i">
                  <span>{{ tar }}秒</span>
                </n-grid-item>
              </n-grid>
            </div>
          </div>

          <div v-if="!usesGenericVideoPanel" class="video-panel-section video-panel-section--advanced">
            <button type="button" class="video-advanced-trigger" :aria-expanded="advancedOpen" @click="advancedOpen = !advancedOpen">
              <span><small>OPTIONAL</small><strong>ADVANCED SETTINGS</strong></span>
              <SvgIcon :icon="advancedOpen ? 'tabler:chevron-up' : 'tabler:chevron-down'" />
            </button>
            <div v-if="advancedOpen" class="video-advanced-content">
              <div class="flex items-center justify-between">
                <div><strong>生成音效</strong><p>支持的模型会同步生成视频音效</p></div>
                <n-switch v-model:value="formState.sfx" size="small" />
              </div>
              <div class="flex flex-col gap-[6px]">
                <strong>负向描述</strong>
                <n-input v-model:value="formState.negative_prompt" type="textarea" placeholder="描述不希望出现在视频中的内容" :autosize="{ minRows: 2, maxRows: 4 }" />
              </div>
            </div>
          </div>
      </div>
    </template>
    <template #action>
      <p v-if="submitError" class="video-submit-error" role="alert">{{ submitError }}</p>
      <div class="video-actions">
        <button type="button" class="video-action" :disabled="submitDisabled" :aria-busy="!!submitting" @click="createTask">
          <span v-if="submitting">提交中…</span>
          <template v-else>
            <SvgIcon icon="tabler:sparkles" />
            <span>{{ pageState.activeVideo ? '续长视频' : (usesGenericVideoPanel && genericVideoForm.draft ? '生成 480p 草稿' : '生成视频') }}</span>
            <small v-if="accountFeatures.personalKey">使用自有KEY</small>
          </template>
        </button>
      </div>
    </template>
    <template #content>
      <!-- 切换引导 -->
				<n-tabs class="legacy-workspace-tabs"
					type="line"
					animated
					:tabs-padding="10"
					tab-style="padding: 12px 15px;"
					pane-style="overflow:hidden; height:100%;"
					v-bind:value="demoTab"
					:on-update:value="demoChangeTab"
          >
          <n-tab-pane name="demo" tab="视频广场">
                <section class="video-inspiration">
                  <n-grid
                    class="video-inspiration__grid"
                    x-gap="12"
                    y-gap="12"
					:cols="videoGridColumns">
                    <n-gi v-for="video in demoVideos" :key="video.src">
                      <article class="video-inspiration-card">
                        <div class="video-inspiration-card__media">
                          <video
                            :src="video.src"
                            :aria-label="`播放示例：${video.title}`"
                            preload="metadata"
                            loop
                            playsinline
                            @mouseenter="playVideo"
                            @mouseleave="pauseVideo"
                            @click="toggleVideo"
                            @wheel="scrollVideoInspiration"
                          />
                        </div>
                        <div class="video-inspiration-card__info">
                          <strong>{{ video.title }}</strong>
                          <span>{{ video.description }}</span>
                        </div>
                      </article>
                    </n-gi>
                  </n-grid>
                </section>
          </n-tab-pane>
          <n-tab-pane name="all" tab="我的创作">
            <section class="video-creations">
              <WishGridLayout
                v-if="pageState.videos.length"
                class="video-creations__grid"
                :fixed="videoGridColumns"
                :items="pageState.videos"
                @touchEnd="touchEnd"
              >
                <template v-slot="{ item }">
                  <videoCard
                    :item="item"
                    :models="remoteModelConfigs"
                    :progress="getProgress(item)"
                    :finalizing-draft="finalizingDraftIds.includes(item.id)"
                    @delete="delTask(item.id)"
                    @finalize-draft="finalizeDraft(item)"
                  />
                </template>
              </WishGridLayout>
              <div v-else class="video-creations__empty">
                <span><SvgIcon icon="tabler:movie" /></span>
                <small>YOUR FIRST FRAME STARTS HERE</small>
                <h3>还没有视频作品</h3>
                <p>在左侧写下画面描述，第一支 AI 视频会出现在这里。</p>
              </div>
            </section>
          </n-tab-pane>
        </n-tabs>

    </template>
  </CreationStudioShell>
</template>

<style scoped>
:deep(.creation-panel__scroll) { padding-right: 12px; padding-left: 12px; }
:deep(.creation-panel .n-tabs-rail),
:deep(.creation-panel .n-card),
:deep(.creation-panel .n-input),
:deep(.creation-panel .n-base-selection) { background: #141414 !important; border-color: rgba(255,255,255,.08) !important; }
:deep(.creation-panel .n-tabs-tab) { color: #999; }
:deep(.creation-panel .n-tabs-tab--active) { color: #fff; }
:deep(.creation-panel .font-bold) { color: #f5f5f5; font-size: 12px; letter-spacing: .03em; }
:deep(.creation-panel .bg-\[\#F5F6F8\]),
:deep(.creation-panel .dark\:bg-\[\#353944\]),
:deep(.creation-panel .dark\:bg-\[\#303033\]) { background: #141414 !important; }
:deep(.creation-panel .text-\[--primaryColor\]) { color: #edcf83 !important; }
:deep(.creation-panel .border-\[--primaryColor\]) { border-color: #edcf83 !important; }
:deep(.creation-panel [class*="bg-[#ffeff4]"]) { background: rgba(237,207,131,.08) !important; }
.creation-model-select { display: flex; flex-direction: column; gap: 7px; }
.creation-field-label { color: #f5f5f5; font-size: 11px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; }
:deep(.creation-library-button) { color: #d8d8d8; background: #242424; border-color: rgba(255,255,255,.08); }
.wavespeed-video-panel { gap: 0; }
.video-actions { display: flex; gap: 8px; }
.video-action { display: flex; width: 100%; min-height: 46px; align-items: center; justify-content: center; gap: 7px; padding: 0 12px; border: 0; border-radius: 6px; color: #080808; background: #edcf83; font-size: 12px; font-weight: 750; cursor: pointer; transition: filter 160ms ease, transform 160ms ease; }
.video-action:disabled { cursor: default; opacity: .72; }
.video-action:enabled:hover { filter: brightness(1.06); }
.video-action:enabled:active { transform: scale(.985); }
.video-submit-error { margin: 0 0 8px; color: #ffaaa3; font-size: 12px; overflow-wrap: anywhere; }
.video-action small { font-size: 9px; font-weight: 600; opacity: .62; }
.creation-model-select { padding: 2px 0 12px; border-bottom: 1px solid rgba(255,255,255,.07); }
.video-mode-tabs { padding: 10px 0; border-bottom: 1px solid rgba(255,255,255,.07); }
.video-panel-section { padding: 12px 0; border-bottom: 1px solid rgba(255,255,255,.07); }
.video-section-heading,.video-section-title { display: flex; min-height: 24px; align-items: center; justify-content: space-between; gap: 12px; }
.video-section-heading > span,.video-section-title span { color: #f5f5f5; font-size: 10px; font-weight: 600; letter-spacing: .09em; }
.video-section-heading b { color: #edcf83; }
.video-section-title em { color: #777; font-size: 10px; font-style: normal; }
.video-prompt-field { overflow: hidden; border: 1px solid rgba(255,255,255,.08); border-radius: 6px; background: #141414; transition: border-color 180ms ease, box-shadow 180ms ease; }
.video-prompt-field:focus-within { border-color: #edcf83; box-shadow: 0 0 0 2px rgba(237,207,131,.12); }
.video-prompt-footer { display: flex; align-items: center; justify-content: flex-end; gap: 10px; color: #666; font-size: 10px; }
.video-prompt-footer button { border: 0; color: #8f8f8f; background: transparent; cursor: pointer; }
.video-prompt-footer button:hover { color: #fff; }
.video-panel-section--references { display: flex; flex-direction: column; gap: 10px; }
.video-panel-section--references > p { margin: 0; color: #666; font-size: 10px; line-height: 1.45; }
.video-advanced-trigger { display: flex; width: 100%; min-height: 40px; align-items: center; justify-content: space-between; padding: 0; border: 0; color: #8f8f8f; background: transparent; text-align: left; cursor: pointer; }
.video-advanced-trigger span { display: flex; flex-direction: column; }
.video-advanced-trigger small { color: #555; font-size: 8px; letter-spacing: .12em; }
.video-advanced-trigger strong { color: #bdbdbd; font-size: 10px; letter-spacing: .08em; }
.video-advanced-content { display: flex; flex-direction: column; gap: 14px; padding-top: 12px; }
.video-advanced-content strong { color: #d4d4d4; font-size: 11px; }
.video-advanced-content p { margin: 2px 0 0; color: #666; font-size: 9px; }
:deep(.legacy-workspace-tabs) { height: 100%; min-height: 0; }
:deep(.legacy-workspace-tabs > .n-tabs-nav) { display: none; }
:deep(.legacy-workspace-tabs .n-tabs-pane-wrapper),
:deep(.legacy-workspace-tabs .n-tab-pane) { height: 100%; min-height: 0; }
:deep(.legacy-workspace-tabs .n-tabs-pane-wrapper) { min-height: 0; overflow: hidden; background: #141414; }
:deep(.legacy-workspace-tabs .bg-\[white\]),
:deep(.legacy-workspace-tabs .dark\:bg-\[\#1C1E24\]) { background: #1e1e1e !important; }
.video-inspiration { height: 100%; min-height: 0; overflow-x: hidden; overflow-y: auto; overscroll-behavior-y: contain; padding: clamp(10px, 1.4vw, 18px); background: #141414; scrollbar-gutter: stable; scrollbar-width: thin; }
.video-inspiration-card { overflow: hidden; height: 100%; border-radius: 8px; background: #080808; }
.video-inspiration-card__media { position: relative; overflow: hidden; aspect-ratio: 16 / 9; background: #080808; }
.video-inspiration-card__media video { display: block; width: 100%; height: 100%; object-fit: cover; cursor: pointer; transition: filter 180ms ease; }
.video-inspiration-card__media video:hover { filter: brightness(1.04); }
.video-inspiration-card__info { display: flex; height: 38px; min-width: 0; align-items: center; justify-content: space-between; gap: 14px; padding: 0 11px; border-top: 1px solid rgba(255,255,255,.055); }
.video-inspiration-card__info strong { flex: 0 0 auto; color: #bdbdbd; font-size: 10px; font-weight: 500; white-space: nowrap; }
.video-inspiration-card__info span { overflow: hidden; color: #555; font-size: 8px; text-overflow: ellipsis; white-space: nowrap; }
.video-creations { position: relative; height: 100%; min-height: 0; overflow: hidden; background: #141414; }
:deep(.video-creations__grid) { padding: 0 !important; }
:deep(.video-creations__grid > div) { height: 100% !important; }
:deep(.video-creations__grid .n-scrollbar-content) { padding: clamp(18px, 2.2vw, 32px); }
:deep(.video-creations__grid .n-grid-item) { min-width: 0; }
.video-creations__empty { position: absolute; inset: 0; z-index: 2; display: flex; align-items: center; justify-content: center; flex-direction: column; padding: 30px; text-align: center; }
.video-creations__empty::before { position: absolute; width: min(620px, 84vw); aspect-ratio: 1; border-radius: 50%; content: ''; background: radial-gradient(circle, rgba(237,207,131,.075), transparent 63%); pointer-events: none; }
.video-creations__empty > * { position: relative; }
.video-creations__empty > span { display: grid; width: 70px; height: 70px; place-items: center; margin-bottom: 18px; border: 1px solid rgba(237,207,131,.22); border-radius: 50%; color: #edcf83; background: rgba(237,207,131,.055); box-shadow: 0 0 50px rgba(237,207,131,.07); font-size: 30px; }
.video-creations__empty small { color: #676767; font-size: 8px; font-weight: 700; letter-spacing: .18em; }
.video-creations__empty h3 { margin: 8px 0 0; color: #f5f5f3; font-size: clamp(20px, 2vw, 28px); font-weight: 600; letter-spacing: -.035em; }
.video-creations__empty p { max-width: 360px; margin: 8px 0 0; color: #6f6f6f; font-size: 11px; line-height: 1.65; }
@media (max-width: 720px) {
  .video-inspiration { padding: 8px; }
  :deep(.video-creations__grid .n-scrollbar-content) { padding: 8px; }
  .video-creations__empty { padding: 24px; }
}
</style>
