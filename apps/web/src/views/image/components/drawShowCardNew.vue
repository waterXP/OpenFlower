<script setup lang="ts">
import {} from 'vue'
// import avatarImg from "@/assets/avatar.png";
import { drawReImg, fetchDownloadImg, getSeedFromText ,translateChina } from '@/api'
import type { ResData } from '@/api/types'
import { downloadFileSimple } from '@/utils/wishCommon'
import {
  useMessage,
  useDialog,
  NInput,
  NInputNumber,
  NGrid,
  NButton,
  NGridItem,
} from 'naive-ui'
import { copyText } from '@/utils/format'
import CanvasMask from '@/components/common/CanvasMask/index.vue'
import { useBasicLayout } from '@/hooks/useBasicLayout'
// import { removeImgUrl } from '@/utils/wishCommon'
import { removeImgUrl, removeSrefCref } from '@/utils/wishCommon'
import WishGridCard from '@/components/common/WishGridCard.vue'
import useModelWidth from '@/useHooks/useModelWidth'
import useLoading from '@/useHooks/useLoading'
import drawerPriview from './drawerPriview.vue'
import {
  getSeedInfo,
  getCateBtns as wishGetCateBtns,
} from '../common/drawDataDospe'
import { useRouter } from 'vue-router'
const router = useRouter()

const width = document.documentElement.clientWidth - 50 //获取屏幕宽度
const dialog = useDialog()
const { isMobile } = useBasicLayout()
const ms = useMessage()
const props = defineProps<{
	avatar?: string
	prompt?: string
	engPrompt?: string
	img?: string
	info: Tp.DrawImgInfo
	list: Tp.DrawImgInfo[]
  viewType?:boolean
}>()
const $emits = defineEmits<{
	(e: 'touchImg', info: Tp.DrawImgInfo): void
	(e: 'queryData'): void
	(e: 'parseOptions', str: string): void
  (e: 'imgUrlOptions', value: [string, string] | string): void
}>()
/* 删除图片 */
async function handleDeleteDraw(item?: Tp.DrawImgInfo) {
	const { id } = item || props.info
	const res: ResData = await fetchDownloadImg({ id })
	if (!res.success) return ms.error(res.message || '删除绘制记录失败，请重试')
	ms.success('删除绘制记录成功！')
	$emits('queryData')
}
const statusType = computed(() => {
	const { status } = props.info
	if (status === 2 || status == 1) return 'info'
	if (status === 3) return 'primary'
	if (status === 4) return 'error'
	if (status === 5) return 'error'
	return 'info'
})

const priveiwImg = computed(() => {
	return ''
	return imgSeedInfo.value?.imageUrl
})
const fileImg = computed(() => {
	let fileInfo = props.info.fileInfo
  try {
		fileInfo = JSON.parse(fileInfo as string)
  } catch (error) {}
	return typeof fileInfo == 'object' ? fileInfo?.cosUrl : ''
})

// 处理多张图片
const imageUrls = computed(() => {
	// 优先使用后端返回的imageUrls数组
	if (props.info.imageUrls && Array.isArray(props.info.imageUrls) && props.info.imageUrls.length > 0) {
		return props.info.imageUrls.map(item => item.url).filter(url => url)
	}

	// 兼容旧格式，使用fileImg
	if (fileImg.value) {
		return [fileImg.value]
	}

	return []
})

// 主要显示的图片（第一张）
const primaryImg = computed(() => {
	return imageUrls.value[0] || fileImg.value
})

const isGetImg = computed(() => {
	return Boolean(primaryImg.value)
})

const imgSeedInfo = ref<Tp.GetSeed | null>(null)
const promptEnArr = ref<string[]>([])
type cateBtnName = '变幻' | '扩展' | '平移' | '放大' | '微调' | '未知' | '重绘'
const cateBtnNames: cateBtnName[] = [
	'变幻',
	'扩展',
	'平移',
	'放大',
	'微调',
	'重绘',
	'未知',
]
type CateMenuBtn = {
	icon: string
	cate: cateBtnName
	btns?: Tp.Button[]
}
const renderCateMenus: CateMenuBtn[] = [
  {
		cate: '变幻',
		icon: 'mingcute:magic-2-line',
  },
  {
		cate: '扩展',
		icon: 'mingcute:artboard-line',
  },
  {
		cate: '平移',
		icon: 'mingcute:direction-arrow-line',
  },
  {
		cate: '放大',
		icon: 'mingcute:fullscreen-line',
  },
  {
		cate: '微调',
		icon: 'mingcute:magic-1-line',
  },
  {
		cate: '重绘',
		icon: 'mingcute:repeat-line',
  },
]
const computedCateMenus = computed(() => {
	const menu: CateMenuBtn[] = []
  cateBtnNames.map((cate) => {
		const btns = cateBtns.value[cate].btns
		const find = renderCateMenus.find((item) => item.cate == cate)
    if (find && btns.length > 0) {
			find.btns = btns
			menu.push(find)
    }
	})
	return menu
})
// 渲染按钮
interface cateBtn {
	title: cateBtnName
	key: string | string[]
	btns: Tp.Button[]
}

const keysToChinese: any = {
	U1: 'U1 左上',
	U2: 'U2 右上',
	U3: 'U3 左下',
	U4: 'U4 右下',
	V1: 'V1 左上',
	V2: 'V2 右上',
	V3: 'V3 左下',
	V4: 'V4 右下',
	'🔄': '重绘',
	'Upscale (2x)': '2倍',
	'Upscale (4x)': '4倍',
	'Upscale (Subtle)': '2倍',
	'Upscale (Creative)': '4倍',
	'Vary (Subtle)': '微弱',
	'Vary (Strong)': '强烈',
	'Vary (Region)': '局部重绘',
	'Zoom Out 2x': '扩展2.0',
	'Zoom Out 1.5x': '扩展1.5',
	'Custom Zoom': '自定义扩展',
	'⬅️': '向左',
	'➡️': '向右',
	'⬆️': '向上',
	'⬇️': '向下',
	'Make Square': '正方形',
	'Redo Upscale (Subtle)': '微妙',
	'Redo Upscale (Creative)': '创意',
}
const cateBtns = ref<{
	[key in cateBtnName]: cateBtn
}>({
  变幻: {
		title: '变幻',
		key: ['Upscale', 'Vary'],
    btns: [],
  },
  扩展: {
		title: '扩展',
    key: [
			'Zoom Out 1.5x',
			'Zoom Out 2x',
      // "Custom Zoom"
    ],
    btns: [],
  },
  平移: {
		title: '平移',
		key: ['⬅️', '➡️', '⬆️', '⬇️', 'Make Square'],
    btns: [],
  },
  放大: {
		title: '放大',
		key: ['U1', 'U2', 'U3', 'U4'],
    btns: [],
  },
  微调: {
		title: '微调',
		key: ['V1', 'V2', 'V3', 'V4'],
    btns: [],
  },
  未知: {
		title: '未知',
    key: [
      // "❤️"
    ],
    btns: [],
  },
  重绘: {
		title: '重绘',
		key: ['🔄'],
    btns: [],
  },
})
const templateCateBtns = ref(cateBtns.value)
const getSeed = async () => {
  // 变成json对象
	if (typeof props.info.messageInfo == 'object') {
		imgSeedInfo.value = props.info.messageInfo
  } else {
    try {
			imgSeedInfo.value = JSON.parse(props.info.messageInfo as string)
    } catch (error) {
			console.error('getSeed error', error)
    }
  }

  // 处理提示词
  try {
    if (imgSeedInfo.value) {
			const { promptEn } = imgSeedInfo.value
			const isCludes = imgSeedInfo.value?.promptEn.includes('\n\n')
			const arr = promptEn.split('\n\n')
      if (isCludes && arr.length > 3) {
				promptEnArr.value = arr
      }
    }
  } catch (error) {}
  cateBtns.value = getCateBtns(
    imgSeedInfo.value ? imgSeedInfo.value.buttons : []
	)
}

const getCateBtns = (buttons: any[]) => {
	const cateBtnsCopy: cateBtn[] = []
  // 按钮置空
  Object.values(templateCateBtns.value).map((item) => {
		item.btns = []
		cateBtnsCopy.push(item)
	})
	const unknownArr: Tp.Button[] = []
  // 按钮进行分类
  if (buttons) {
    // console.log(
    // 	'imgSeedInfo.value.buttons',
    // 	imgSeedInfo.value.buttons,
    // 	cateBtnsCopy
    // )
    cateBtnsCopy.map((item) => {
			const { key } = item
      if (Array.isArray(key)) {
        key.map((k) => {
          buttons.map((btn) => {
            // console.log('btn.label', btn.label.toLocaleLowerCase())
            // console.log('key', k.toLocaleLowerCase())
            if (btn.label.includes(k) || btn.emoji.includes(k)) {
							item.btns.push(btn)
            } else {
              // push进未知
							unknownArr.push(btn)
            }
					})
				})
      } else {
        buttons.map((btn) => {
          if (btn.label.includes(key) || btn.emoji.includes(key)) {
						item.btns.push(btn)
          } else {
            // push进未知
						unknownArr.push(btn)
          }
				})
      }
		})
  }
	const objCateBtnsCopy = { ...cateBtns.value }
  cateBtnsCopy.map((item: cateBtn) => {
		objCateBtnsCopy[item.title].btns = item.btns
	})
	return objCateBtnsCopy
}
watch(
  () => props.info,
  () => {
		getSeed()
  },
  {
    deep: true,
    immediate: true,
  }
)
const pageState = reactive({
  isShow: false,
	uri_base64: '',
})
// 局部重绘的customId
const customId = ref('')
const customState = reactive({
  // 自定义扩展val
  customZoomVal: 0,
})
const resetDraw = async (info: Tp.Button | null) => {
  if (!props.info || !imgSeedInfo.value || !info)
		return console.log('没有获取到操作信息!')
	const actionName = getKeysToChinese(info)
	console.log('actionName', actionName)
	if (actionName == '局部重绘') {
		pageState.isShow = true
		customId.value = info.customId
		return console.log('局部重绘')
  }
	if (actionName == '自定义重绘') {
		return
  }
	if (actionName == '自定义扩展') {
    dialog.info({
			title: '自定义扩展',
      content: () =>
        h(NInputNumber, {
					placeholder: '请输入扩展倍数,1.0到2.0之间',
          max: 2,
          min: 1,
          precision: 2,
          onChange: (val) => {
						val && (customState.customZoomVal = val)
          },
        }),
			positiveText: '确认',
			negativeText: '取消',
      onPositiveClick: () => {
				console.log('确认')
      },
		})
		return
  }
	if (actionName.includes('自定义')) {
		return ms.info('暂未开放!')
  }
  const data = {
		operation: 'action',
    taskId: props.info.message_id,
    // type,
    action: info.customId,
    model:props.info.model
	}
	await drawReImg(data)
	$emits('queryData')
	ms.success('操作成功!')
}
const updateFileInfo = () => {
	console.log('updateFileInfo')
}
const speedCode = ref(0)
const isGetSeedNow = ref(false)
const { startLoading, closeLoading } = useLoading()

const getDrawSeed = async (id: string | undefined, text?: string) => {
  if (text) {
    copyText({
      text,
		})
		ms.success('已复制种子码到剪切板!')
		return text
  }
	await startLoading('正在获取种子中...', async () => {
    if (id) {
      try {
				const resp = await getSeedFromText(id)
				text = resp.data.result
				if (typeof Number(text) == 'number' && !Array.isArray(text) && text) {
					closeLoading('success', '获取种子成功!')
          copyText({
            text,
					})
					closeLoading('success', '已复制种子码到剪切板!')
					$emits('queryData')
        } else {
					throw new Error()
        }
      } catch (error) {
				closeLoading('error', '获取种子失败!')
      }
    }
	})
	closeLoading()
	return text
}

const sendGetSeed = async () => {
	copyText(props.info.seed_id || '')
  if (speedCode.value || props.info.seed_id) {
    copyText({
      text: speedCode.value || props.info.seed_id,
		})
		return ms.success('已复制种子码到剪切板!')
  }
	if (isGetSeedNow.value) return ms.info('正在获取种子中...')
	isGetSeedNow.value = true
	const loading = ms.loading('获取种子中...', {
    duration: 0,
	})
  try {
		const resp = await getSeedFromText(props.info.message_id)
		const text = resp.data.result
		if (typeof Number(text) == 'number' && !Array.isArray(text) && text) {
			speedCode.value = resp.data.result
			ms.success('获取种子成功!')
      copyText({
				text: speedCode.value + '',
			})
			ms.success('已复制种子码到剪切板!')
			$emits('queryData')
    } else {
			throw new Error()
    }
  } catch (error) {
		ms.error('获取种子失败!')
	}
	loading.destroy()
  }
const getKeysToChinese = (info: Tp.Button) => {
	const { label, emoji } = info
	const str = keysToChinese[label || emoji]
	return str || label || emoji
}
const canvasRef = ref()
const resetDrawVal = ref('')
const canvasActions = async (type: String) => {
  switch (type) {
		case 'clear':
			canvasRef.value.clear()
			break
		case 'undo':
			canvasRef.value.undo()
			break
		case 'ok':
      const data = {
        action: customId.value,
				operation: 'action',
        taskId: props.info.message_id,
        maskBase64: await canvasRef.value.getBase(),
        prompt: await translateChina(resetDrawVal.value),
        model:props.info.model
  }
			pageState.isShow = false
			await drawReImg(data)
			$emits('queryData')
			ms.success('操作成功!')
			break
	}
}
onMounted(() => {
	getSeed()
})
const renderFn = (tar: CateMenuBtn) => {
	const { cate: name } = tar
	const btns = cateBtns.value[name].btns
	if (btns.length == 0) return h('div', {}, '暂无' + name)
  const btnsArr = btns.map((btn) => {
    return h(
      NGridItem,
      {},
      {
        default: () =>
          h(
            NButton,
            {
              secondary: true,
							class: '!w-[100px]',
              onClick: () => resetDraw(btn),
            },
            {
              default: () => getKeysToChinese(btn),
            }
          ),
      }
		)
	})
  return h(
		'div',
    {
			class: 'flex flex-col space-y-2 p-4',
    },
    [
      h('div', { class: 'text-[12px] font-bold' }, name),
      h(
        NGrid,
        {
          xGap: 12,
          yGap: 12,
          cols: 2,
          itemResponsive: true,
        },
        {
          default: () => btnsArr,
        }
      ),
    ]
	)
}

const promptModal = ref(false)
const copDStr = (text: string) => {
  copyText({
    text,
	})
	ms.success('复制成功!')
}
const modelWidth = useModelWidth(545)

const drawState = reactive<{
	show: boolean
	info: Tp.DrawImgInfo | null
}>({
  show: false,
  info: null,
})

const activeImgSeedInfo = computed(
  () => (drawState.info && getSeedInfo(drawState.info)) || undefined
)
const activeComputedCateMenus = computed(() => {
  const d = wishGetCateBtns(
    activeImgSeedInfo.value?.buttons || [],
		drawState.info?.channelType == 'fast'
	)
	return d.menu
})
const touchImg = (info: Tp.DrawImgInfo) => {
	drawState.info = info
	drawState.show = true
}
const cvOptions = () => {
	if (!activeImgSeedInfo.value) return
	const { promptEn } = activeImgSeedInfo.value
	$emits('parseOptions', promptEn)
	drawState.show = false
}

const closeDraw = () => {
  drawState.show = false
}



// 编辑操作
const editImgBtnGroup = (url: string) => {
  if (!url) {
    console.error("错误：未提供有效的图片URL");
    return h('div', {}, '错误：未提供有效的图片URL');
  }

  const createButton = (label: string, type: string , tab?: string)  => {
    return h(NButton, {
      secondary: true,
      onClick: () => editImgBtn(url, type,tab),
    }, label);
  };

  return h(
    'div',
    { class: 'flex flex-col space-y-2 p-4' },
    [
      // 标题部分
      h('div', { class: 'flex items-center text-[12px] font-bold' }, [
        h('div', {}, `使用该图片进行`)
      ]),
      // 按钮组
      h('div', { class: 'grid grid-cols-2 items-center gap-2' }, [
        createButton('一键抠图', 'segmentation'),
        createButton('背景替换', 'replicate' , '2'),
      ]),
    ]
  );
}


// 编辑操作
const editImgBtn = (url: string, type: string, tab?: string) => {
  const query = {
    imageUrl: url,
    tab: tab
  };

  router.push({
    path: type,
    query: query
  });
}

const addReferenceImage = (url: string) => {
  if (!url) return
  $emits('imgUrlOptions', url)
}





</script>
<template>
  <!-- 列表展示 -->
  <WishGridCard :is-error="(statusType == 'error' && !isGetImg) || info.status == 5"
    :is-loading="(info.status == 2 || info.status == 1) && !isGetImg" :is-success="isGetImg && info.status != 5"
    :img-src="primaryImg" :image-urls="imageUrls" :progress="info.progress" :show-top-right="false"
    :priveiwImg="priveiwImg" :priview="false" :mode="info.model" @touch-img="touchImg(info)"
    :failedReason="info.failedReason" :isDraw="false">

    <template #topRightContent>
      <div v-for="(tar, i) in computedCateMenus" :key="i">
        <div class="flex items-center justify-center" v-if="cateBtns[tar.cate].btns.length > 0">
          <n-dropdown trigger="click" :options="[
              {
                key: 'render',
                type: 'render',
                render: () => renderFn(tar),
              },
						]">
            <div class="flex items-center font-bold space-x-[8px] cursor-pointer">
              <SvgIcon :icon="tar.icon" class="text-[16px] pt-[1px]" />
              <span>{{ tar.cate }}</span>
            </div>
          </n-dropdown>
          <n-divider vertical v-if="i != computedCateMenus.length - 1"></n-divider>
        </div>
      </div>
    </template>
    <template #bottomLeftContent>
      <NTooltip placement="top">
        <template #trigger>
          <button
            type="button"
            class="image-result-action"
            aria-label="添加到参考图"
            @click.stop="addReferenceImage(primaryImg)"
          >
            <SvgIcon icon="tabler:plus" />
          </button>
        </template>
        添加到参考图
      </NTooltip>
      <div v-if="imgSeedInfo && imgSeedInfo.promptEn && isGetImg"
        class="flex items-center">
        <NTooltip>
          <template #trigger>
            <button
              type="button"
              class="image-result-action"
              aria-label="查看并复制提示词"
              @click.stop="promptModal = true"
            >
              <SvgIcon icon="tabler:copy" />
            </button>
          </template>
          查看并复制提示词
        </NTooltip>
        <NModal :style="{
            width: modelWidth,
          }" v-model:show="promptModal" preset="card" title="提示词" @close="promptModal = false"
          class="!w-[545px] h-[670px] relative">
          <div class="h-[600px] relative pb-[20px]">
            <WishScrollBar hideBg>
              <blockquote class="w-full overflow-hidden flex-col flex space-y-[15px]" v-if="
                  promptEnArr.length == 0 && imgSeedInfo && imgSeedInfo.promptEn
								">
                <span>{{
                  removeSrefCref(removeImgUrl(imgSeedInfo.promptEn))
                  }}</span>
                <n-button @click="copDStr(imgSeedInfo.promptEn)" secondary>复制</n-button>
              </blockquote>
              <span v-else class="flex flex-col space-y-[10px]">
                <span class="flex flex-col" v-for="(str, i) in promptEnArr" :key="i">
                  <span>
                    {{ str }}
                  </span>
                  <n-button @click="copDStr(str)" secondary>复制</n-button>
                </span>
              </span>
            </WishScrollBar>
          </div>
        </NModal>
      </div>
      <!-- <div class="flex space-x-[5px] cursor-pointer" v-if="info.message_id && isGetImg && !promptEnArr.length"
        @click="sendGetSeed">
        <span> Seed </span>
        <span class="text-[#7A808A]" v-if="sliderNum < 3 || isMobile">{{ speedCode || info.seed_id || '获取种子' }}
        </span>
      </div> -->
    </template>
    <template #bottomRightContent>
      <n-popconfirm @positive-click="() => handleDeleteDraw()">
        <template #trigger>
          <button
            type="button"
            class="image-result-action"
            aria-label="删除图片记录"
            @click.stop
          >
            <SvgIcon icon="tabler:trash" />
          </button>
        </template>
        <span class="text-[black] dark:text-[white]">确认删除吗?</span>
      </n-popconfirm>
    </template>
  </WishGridCard>

  <!-- 详情弹窗 -->
  <NModal v-model:show="pageState.isShow" preset="card" :title="$t('mjchat.redrawEditing')"
    @close="pageState.isShow = false" class="!max-w-[545px] h-[670px]">
    <div class="flex flex-col gap-3">
      <div class="min-w-[300px]" :class="{
          ' min-h-[500px]': !isMobile,
          ' min-h-[450px]': isMobile,
        }" v-if="isGetImg && pageState.isShow">
        <CanvasMask class="m-auto" ref="canvasRef" :updateFileInfo="updateFileInfo" :max="isMobile ? width : 500"
          :src="fileImg" />
      </div>
      <div class="">
        <n-input v-model:value="resetDrawVal" placeholder="选填 在此输入选中区域要改变的描述" />
      </div>
      <div class="flex justify-between">
        <div class="flex flex-wrap gap-2">
          <n-button @click="canvasActions(`clear`)">清除</n-button>
          <n-button @click="canvasActions(`undo`)">撤回</n-button>
        </div>
        <n-button @click="canvasActions(`ok`)" type="primary">确认</n-button>
      </div>
    </div>
  </NModal>


  <!-- 详情抽屉 -->
  <drawerPriview :list="list" :item="drawState.info" v-model:show="drawState.show" @parseOptions="cvOptions"
    @getImgSeed="getDrawSeed" @delTask="handleDeleteDraw" emitOptions showDel showSeed>
    <template #topRight>
      <!-- 操作按钮组 -->
      <div class="grid gap-2 grid-cols-3 !mt-0">
				<div
          class=""
					v-for="(tar, i) in activeComputedCateMenus"
					:key="i">
          <div
            class="flex items-center justify-center"
						v-if="cateBtns[tar.cate].btns.length > 0">
            <n-dropdown
              trigger="click"
              :options="[
                {
                  key: 'render',
                  type: 'render',
                  render: () => renderFn(tar),
                },
							]">
              <div
								class="flex items-center justify-center primaryRadius h-[36px] font-bold space-x-[8px] cursor-pointer w-full  bg-[#2e33380d] dark:bg-[#ffffff14] ">
								<SvgIcon
									:icon="tar.icon"
									class="text-[16px] pt-[1px]" />
                <span>{{ tar.cate }}</span>
              </div>
            </n-dropdown>
          </div>
        </div>





          <n-dropdown trigger="click"
          :options="[
            {
              key: 'render',
              type: 'render',
              render: () => editImgBtnGroup(fileImg)
            }
            ]">
            <n-button secondary class="flex !w-full font-bold">
              <div class="flex">
                <SvgIcon icon="basil:edit-outline" class="text-[18px] mr-1" />
                <span>编辑</span>
              </div>
            </n-button>
          </n-dropdown>


          <n-button class="flex font-bold space-x-[8px] " v-if="info.message_id && isGetImg && !promptEnArr.length" secondary  @click="sendGetSeed">
            <SvgIcon icon="tabler:mail" class="text-[18px]" />
            <span class="ml-[6px]">Seed</span>
          </n-button>

      </div>


    </template>

    <template #downloadClose="{ currentImage }">
        <!-- 下载和删除 -->
        <div class="absolute right-[10px] top-[5px] z-50 space-x-[5px] ">
        <n-button @click="downloadFileSimple(currentImage)" secondary v-if="statusType == 'primary'">
          <div class="flex items-center  cursor-pointer text-[black] dark:text-[white]">
            <SvgIcon icon="mingcute:download-line" class="text-[18px]" />
          </div>
        </n-button>

        <n-popconfirm @positive-click="() => handleDeleteDraw()">
          <template #trigger>
            <n-button secondary>
              <div class="flex items-center cursor-pointer text-[black] dark:text-[white]">
                <SvgIcon icon="mingcute:delete-2-line" class="text-[18px]" />
              </div>
            </n-button>
          </template>
          <span class="text-[black] dark:text-[white]">确认删除吗?</span>
        </n-popconfirm>

        <n-button @click="closeDraw()" secondary>
          <div class="flex items-center  cursor-pointer text-[black] dark:text-[white]">
            <SvgIcon icon="mingcute:close-fill" class="text-[18px]" />
          </div>
        </n-button>
      </div>
    </template>

  </drawerPriview>

</template>
<style lang="less">
.image-result-action {
  display: inline-flex;
  width: 28px;
  height: 28px;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  color: #f3f3f3;
  background: rgba(255, 255, 255, 0.08);
  cursor: pointer;
  transition: color 140ms ease, background 140ms ease, border-color 140ms ease, transform 140ms ease;
}

.image-result-action svg {
  font-size: 15px;
}

.image-result-action:hover {
  border-color: rgba(255, 255, 255, 0.22);
  color: #fff;
  background: rgba(255, 255, 255, 0.16);
  transform: translateY(-1px);
}

</style>
