<script setup lang="ts">
import {} from "vue"
import WishSliderGirdCardLayout from "@/components/common/WishSliderGirdCardLayout.vue"
import drawerMusic from "./components/drawMusic.vue"
import { musicStateProvideKey, musicStateType } from "./provideKeys/provideKeys"
import { styleMode, songMoodList } from "@/utils/all"
import { downloadFileSimple } from '@/utils/wishCommon'
import { isModelsellSupplierSwitching } from '@/composables/useModelsellSuppliers'

import { useAuthStore } from "@/store"
import { useMessage } from "naive-ui"

import affatus from "./components/affatus.vue"
import major from "./components/major.vue"
import musicVersion from "./components/musicVersion.vue"
import MusicPlayer from "./components/MusicPlayer.vue"
import MusicDetails from "./components/MusicDetails.vue"

import aiMusicApi from "@/api/aiMusic"
import useLoading from "@/useHooks/useLoading"
import { translateChina } from "@/api"

const message = useMessage()
const authStore = useAuthStore()
const globalConfig = computed(() => authStore.globalConfig)
type musicTabType = "affatus" | "major"
const tabs: {
  name: musicTabType
  tab: string
  component: any
}[] = [
  {
    name: "major",
    tab: "专业模式",
    component: major,
  },
  {
    name: "affatus",
    tab: "灵感模式",
    component: affatus,
  },
]
const activeTab = ref<musicTabType>("major")

// Current playing music
const currentMusic = ref<Tp.MusicInfo | null>(null)
const lyricsMusic = ref<Tp.MusicInfo | null>(null)
const showMusicDetails = ref(false)
const deletingMusicId = ref<number | null>(null)

const musicState = reactive<musicStateType>({
  // 歌名
  title: "",
  // 歌词
  prompt: "",
  // 是否纯音乐
  instrumental: false,
  // 心情
  // 转英文
  songMood: songMoodList[0].engTitle,
  category: styleMode[0].engTitle,
  modelVersion: "v6",
  singerGender: "random",

  moodId: 0,
  styleId: 0,

  customStyleState: false,
  customStyle: "",

  customMoodState: false,
  customMood: "",
})
provide(musicStateProvideKey, musicState)

const listState = reactive({
  size: 10,
  page: 1,
})
const listArr = ref<Tp.MusicInfo[]>([])
const pageCount = ref(0)
const { startLoading, closeLoading } = useLoading()

let touchEndTimer: NodeJS.Timeout
const getList = async (isHide?: boolean) => {
  startLoading(
    "请求列表中...",
    async () => {
      console.log("getList")
      const resp = await aiMusicApi.getMusicList(listState)
      // Keep the page compatible with both the standard response wrapper and
      // deployments that return the list payload directly.
      const payload = (resp as any)?.data?.rows
        ? (resp as any).data
        : ((resp as any)?.rows ? resp : (resp as any)?.data)
      listArr.value = Array.isArray(payload?.rows) ? payload.rows : []
      // drawerState.value.item = listArr.value[0]
      pageCount.value = Number(payload?.count || 0)
      console.log("resp.data", listArr.value)
      !isHide && closeLoading("success", "请求成功!")

      const isHasLoading = listArr.value.find(
        (item) => item.status == 1 || item.status == 2
      )
      if (isHasLoading) {
        touchEndTimer = setTimeout(() => getList(true), 1000 * 10)
      }
    },
    isHide
  )
}
const touchEnd = async () => {
  if (listState.size >= pageCount.value) return
  listState.size += 10
  await getList()
}
const createTask = async () => {
  if (isModelsellSupplierSwitching()) return message.warning('请等待供应商切换完成')

  const {
    instrumental,
    prompt,
    title,
    songMood,
    category,
    continueClipId,
    modelVersion,
  } = {
    ...musicState,
  }
  let errMsg = undefined
  if (activeTab.value == "affatus") {
    !prompt && (errMsg = "描述")
    if (errMsg) {
      message.error(`${errMsg}不能为空!`)
      return
    }
    const o: any = {
      instrumental,
      prompt,
      modelVersion,
      mv: 'chirp-hawk',
    }
    continueClipId && (o.continueClipId = continueClipId)
    const resp = await aiMusicApi.createMusic(o)
    console.log("resp", resp)
  } else {
    const styleId = musicState.styleId
    const moodId = musicState.moodId
    const o: any = {
      title,
      prompt,
      songMood,
      category: musicState.customStyle || category,
      chnCatName: musicState.customStyle || category,
      modelVersion,
      mv: 'chirp-hawk',
      customStyle: musicState.customStyle
        ? await translateChina(musicState.customStyle)
        : null,
      customMood: musicState.customMood
        ? await translateChina(musicState.customMood)
        : null,
    }
    styleId && (o.styleId = styleId)
    moodId && (o.moodId = moodId)
    continueClipId && (o.continueClipId = continueClipId)
    !title && (errMsg = "歌名")
    !prompt && (errMsg = "描述")
    if (errMsg) {
      message.error(`${errMsg}不能为空!`)
      return
    }
    const resp = await aiMusicApi.createMusic(o)
    console.log("resp", resp)
  }
  musicState.title = ""
  musicState.prompt = ""
  musicState.instrumental = false
  musicState.songMood = songMoodList[0].engTitle
  musicState.category = styleMode[0].engTitle
  musicState.modelVersion = "v6"
  musicState.singerGender = "random"
  musicState.continueClipId = undefined
  musicState.customMood = ""
  musicState.customStyle = ""
  message.success("创建成功!")
  getList(true)
}
onMounted(() => {
  getList()
})

onBeforeUnmount(() => {
  touchEndTimer && clearTimeout(touchEndTimer)
})

const drawerState = ref<{
  show: boolean
  item: Tp.MusicInfo | undefined
}>({
  show: false,
  item: undefined,
})
const touchImg = (item: Tp.MusicInfo) => {
  // Only play music if it's ready
  if (item.status === 3 && item.musicUrl) {
    currentMusic.value = item
    lyricsMusic.value = item
    showMusicDetails.value = true
  } else {
    drawerState.value.item = item
    drawerState.value.show = true
  }
}

// Change current playing music
const changeMusic = (music: Tp.MusicInfo) => {
  currentMusic.value = music
}

const parseData = (data: Tp.MusicInfo) => {
  drawerState.value.show = false
  console.log("data", data)
  const {
    prompt,
    instrumental,
    title,
    categoryName,
    songMood,
  } = data
  title && (musicState.title = title)
  prompt && (musicState.prompt = prompt)
  instrumental && (musicState.instrumental = instrumental)
  musicState.modelVersion = 'v6'
  categoryName && (musicState.category = categoryName)
  songMood && (musicState.songMood = songMood)
  message.success("已填充数据!")
  if (songMood) {
    activeTab.value = "major"
  }
}

const delTask = async (data: Tp.MusicInfo) => {
  drawerState.value.show = false
  deletingMusicId.value = data.id
  try {
    await aiMusicApi.deleteMusic({ id: data.id })
    listArr.value = listArr.value.filter(item => item.id !== data.id)
    pageCount.value = Math.max(0, pageCount.value - 1)
    if (currentMusic.value?.id === data.id || lyricsMusic.value?.id === data.id) closeMusicDrawer()
    if (drawerState.value.item?.id === data.id) drawerState.value.item = undefined
    message.success("已删除!")
  } finally {
    deletingMusicId.value = null
  }
}

const downloadMusic = (url: string) => {
  downloadFileSimple(url)
}

const isPlayable = (item: Tp.MusicInfo) => item.status === 3 && Boolean(item.musicUrl)
const hasLyrics = (item: Tp.MusicInfo) => Boolean(
  !item.instrumental && (item.lyrics || '').trim()
)

const showLyrics = (item: Tp.MusicInfo) => {
  currentMusic.value = item
  lyricsMusic.value = item
  showMusicDetails.value = true
}

const closeMusicDrawer = () => {
  showMusicDetails.value = false
  currentMusic.value = null
  lyricsMusic.value = null
}

const statusLabel = (status: number) => {
  if (status === 1) return '排队中'
  if (status === 2) return '生成中'
  if (status === 3) return '已完成'
  return '生成失败'
}

const statusIcon = (status: number) => {
  if (status === 1) return 'tabler:clock-hour-4'
  if (status === 2) return 'svg-spinners:blocks-shuffle-2'
  if (status === 3) return 'tabler:circle-check-filled'
  return 'tabler:alert-circle-filled'
}

</script>
<template>
  <div class="flex h-full">
    <!-- Main Content -->
    <div class="music-page-main" :class="{ 'has-lyrics-panel': showMusicDetails }">
      <drawerMusic
        v-model:show="drawerState.show"
        :item="drawerState.item"
        :list="listArr"
        @parse-data="parseData"
        @del-task="delTask"
      >
      </drawerMusic>
      <WishSliderGirdCardLayout
        :host-msg="globalConfig.sunoNoticeInfo"
        @touchEnd="touchEnd"
        :items="listArr"
        target-menu="aiMusic"
        @createTask="createTask"
        :panel-width="336"
      >
        <template #slider>
          <musicVersion />
          <n-tabs v-model:value="activeTab" type="segment" animated>
            <n-tab-pane
              v-for="(tar, i) in tabs"
              :key="i"
              :name="tar.name"
              :tab="tar.tab"
            >
              <component ref="tabComponents" :is="tar.component" :list="listArr">
              </component>
            </n-tab-pane>
          </n-tabs>
        </template>


        <template #content="{ item }">
          <div
            class="music-track-card"
            :class="{
              'is-processing': item.status == 1 || item.status == 2,
              'is-active': currentMusic && currentMusic.id === item.id,
              'is-unavailable': item.status !== 3,
            }"
            @click="touchImg(item)"
          >
            <div class="music-track-art">
              <img
                v-if="item.imageUrl && item.status == 3"
                :src="item.imageUrl"
                class="music-track-art__image"
                alt=""
              />
              <div v-else-if="item.status == 1 || item.status == 2" class="music-track-art__placeholder is-loading">
                <SvgIcon icon="svg-spinners:blocks-shuffle-2" class="text-[22px]" />
              </div>
              <div v-else class="music-track-art__placeholder">
                <SvgIcon icon="mingcute:music-line" class="text-[24px]" />
              </div>
              <div v-if="isPlayable(item)" class="music-track-art__play" aria-hidden="true">
                <SvgIcon
                  :icon="currentMusic && currentMusic.id === item.id ? 'mingcute:pause-fill' : 'mingcute:play-fill'"
                  class="text-[15px]"
                />
              </div>
            </div>

            <div class="music-track-main">
              <div class="music-track-heading">
                <div class="min-w-0">
                  <h3 class="music-track-title">{{ item.title || '无标题' }}</h3>
                  <p class="music-track-tags">
                    {{ item.songMood || '氛围' }}<span>·</span>{{ item.categoryName || item.chnCatName || '音乐' }}
                  </p>
                </div>
                <span class="music-status" :class="`status-${item.status}`">
                  <SvgIcon :icon="statusIcon(item.status)" />
                  {{ statusLabel(item.status) }}
                </span>
              </div>
              <div class="music-track-meta">
                <span><SvgIcon icon="tabler:disc" />{{ item.majorModelVersion || musicState.modelVersion }}</span>
              </div>
            </div>

            <div class="music-track-actions">
              <button v-if="hasLyrics(item)" class="music-lyrics-button" aria-label="查看歌词" @click.stop="showLyrics(item)">
                <SvgIcon icon="tabler:microphone-2" />
                <span>歌词</span>
              </button>
              <button v-if="isPlayable(item)" class="music-action-button" aria-label="下载" @click.stop="downloadMusic(item.musicUrl)">
                <SvgIcon icon="mingcute:download-line" />
              </button>
              <button v-if="isPlayable(item) && item.modelName == 'chirp-v3' && !item.isContinue" class="music-continue-button" @click.stop="musicState.continueClipId = item.sunoId">
                <SvgIcon icon="mingcute:microphone-line" />
                <span>续唱</span>
              </button>
            </div>
            <n-popconfirm positive-text="删除" negative-text="取消" @positive-click="delTask(item)">
              <template #trigger>
                <button class="music-delete-button" type="button" aria-label="删除音乐记录" :disabled="deletingMusicId === item.id" @click.stop>
                  <SvgIcon :icon="deletingMusicId === item.id ? 'svg-spinners:ring-resize' : 'tabler:trash'" />
                </button>
              </template>
              删除后无法恢复，确认删除这首音乐？
            </n-popconfirm>
          </div>
        </template>
        <template #empty>
          <div class="music-empty-state">
            <div class="music-empty-state__icon">
              <SvgIcon icon="mingcute:music-2-line" />
            </div>
            <h2>还没有生成音乐</h2>
            <p>在左侧填写描述并点击生成，作品会显示在这里。</p>
          </div>
        </template>
      </WishSliderGirdCardLayout>
      </div>

      <!-- Music Details Panel -->
      <div
        v-if="showMusicDetails"
        class="music-details-panel"
      >
        <div class="music-drawer">
          <div class="music-drawer__lyrics">
            <MusicDetails :current-music="lyricsMusic || currentMusic" @close="closeMusicDrawer" />
          </div>
          <div class="music-drawer__player">
            <MusicPlayer
              v-if="currentMusic"
              :current-music="currentMusic"
              :music-list="listArr.filter(item => item.status === 3 && item.musicUrl)"
              @change-music="changeMusic"
              @show-lyrics="showLyrics"
            />
          </div>
        </div>
      </div>

    </div>
</template>
<style scoped lang="less">
.music-page-main { position: relative; display: flex; width: 100%; min-width: 0; flex-direction: column; transition: width 220ms ease; }
.music-page-main.has-lyrics-panel { width: calc(100% - 360px); }
.music-details-panel { position: fixed; top: 64px; right: 0; bottom: 0; z-index: 55; width: 360px; transition: transform 220ms ease; }
.music-drawer { display: flex; width: 100%; height: 100%; flex-direction: column; background: #181818; }
.music-drawer__lyrics { min-height: 0; flex: 1; }
.music-drawer__player { flex: 0 0 auto; padding: 10px; border-top: 1px solid rgba(255,255,255,.1); background: #141414; }
.music-drawer__player :deep(.compact-player) { grid-template-columns: 1fr; min-height: 0; gap: 8px; padding: 10px; border: 0; border-radius: 8px; box-shadow: none; }
.music-drawer__player :deep(.compact-player__track) { padding: 0 2px; }
.music-drawer__player :deep(.compact-player__center) { display: grid; grid-template-columns: auto 1fr; align-items: center; gap: 12px; }
.music-drawer__player :deep(.compact-player__timeline) { margin-top: 0; }
.music-drawer__player :deep(.compact-player__volume) { display: none; }
.music-drawer__player :deep(.compact-player__lyrics) { display: none; }
.music-track-card {
  position: relative;
  display: flex;
  width: 100%;
  height: 100%;
  min-height: 0;
  flex-direction: column;
  align-items: stretch;
  overflow: hidden;
  padding: 7px;
  border: 1px solid rgba(255, 255, 255, .075);
  border-radius: 12px;
  color: #fff;
  background: linear-gradient(145deg, #1c1c1c 0%, #161616 100%);
  cursor: pointer;
  transition: border-color 180ms ease, background 180ms ease, transform 180ms ease, box-shadow 180ms ease;
}
.music-empty-state { display: flex; width: min(420px, 90%); height: 100%; min-height: 280px; flex-direction: column; align-items: center; justify-content: center; margin: 0 auto; color: #8b8b8b; text-align: center; }
.music-empty-state__icon { display: flex; width: 72px; height: 72px; align-items: center; justify-content: center; margin-bottom: 20px; border: 1px solid rgba(237,207,131,.22); border-radius: 20px; color: #edcf83; background: rgba(237,207,131,.06); }
.music-empty-state__icon :deep(svg) { font-size: 34px; }
.music-empty-state h2 { margin: 0 0 8px; color: #f2f2f2; font-size: 18px; font-weight: 700; }
.music-empty-state p { margin: 0; color: #777; font-size: 12px; }
.music-track-card:hover { border-color: rgba(237,207,131, .28); background: #1d1d1d; transform: translateY(-2px); box-shadow: 0 10px 24px rgba(0, 0, 0, .24); }
.music-track-card.is-active { border-color: rgba(237,207,131, .75); box-shadow: 0 0 0 1px rgba(237,207,131, .16), 0 12px 30px rgba(0, 0, 0, .24); }
.music-track-card.is-processing { border-style: dashed; }
.music-track-card.is-unavailable { color: #b2b2b2; }
.music-track-art { position: relative; width: 100%; aspect-ratio: 1; overflow: hidden; border-radius: 8px; background: #252525; }
.music-track-art__image { display: block; width: 100%; height: 100%; object-fit: cover; }
.music-track-art__placeholder { display: flex; width: 100%; height: 100%; align-items: center; justify-content: center; color: #747474; background: radial-gradient(circle at 30% 20%, #393939, #1b1b1b 70%); }
.music-track-art__placeholder.is-loading { color: #edcf83; }
.music-track-art__play { position: absolute; right: 7px; bottom: 7px; display: flex; width: 30px; height: 30px; align-items: center; justify-content: center; border: 0; border-radius: 50%; color: #101010; background: #edcf83; box-shadow: 0 4px 12px rgba(0,0,0,.4); transition: transform 160ms ease; }
.music-track-card:hover .music-track-art__play { transform: scale(1.08); }
.music-track-main { min-width: 0; flex: 1; padding: 10px 3px 7px; }
.music-track-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.music-track-title { margin: 0; overflow: hidden; color: #f2f2f2; font-size: 13px; font-weight: 650; line-height: 1.35; text-overflow: ellipsis; white-space: nowrap; }
.music-track-tags { display: flex; gap: 7px; margin: 5px 0 0; overflow: hidden; color: #8a8a8a; font-size: 11px; line-height: 1.3; text-overflow: ellipsis; white-space: nowrap; }
.music-track-tags span { color: #4d4d4d; }
.music-track-prompt { display: none; }
.music-track-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; color: #707070; font-size: 10px; }
.music-track-meta span { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.music-track-meta :deep(svg) { font-size: 13px; }
.music-status { position: absolute; top: 13px; right: 13px; z-index: 2; display: inline-flex; flex: 0 0 auto; align-items: center; gap: 4px; padding: 4px 6px; border: 1px solid rgba(255,255,255,.08); border-radius: 999px; color: #b7b7b7; background: rgba(15,15,15,.76); font-size: 9px; line-height: 1; backdrop-filter: blur(8px); }
.music-status :deep(svg) { font-size: 12px; }
.music-status.status-2 { color: #edcf83; background: rgba(237,207,131,.1); }
.music-status.status-3 { color: #9ed32b; background: rgba(158,211,43,.1); }
.music-status.status-4 { color: #ff8d8d; background: rgba(255,86,86,.1); }
.music-delete-button { position: absolute; top: 13px; left: 13px; z-index: 3; display: flex; visibility: hidden; width: 28px; height: 28px; align-items: center; justify-content: center; border: 1px solid rgba(255,255,255,.1); border-radius: 7px; color: #aaa; background: rgba(15,15,15,.8); opacity: 0; pointer-events: none; cursor: pointer; transition: opacity 160ms ease, color 160ms ease, background 160ms ease; backdrop-filter: blur(8px); }
.music-delete-button:hover { color: #ff8585; background: rgba(66,25,25,.9); }
.music-delete-button:disabled { opacity: .5; cursor: wait; }
.music-track-card:hover .music-delete-button, .music-track-card:focus-within .music-delete-button { visibility: visible; opacity: 1; pointer-events: auto; }
.music-track-actions { position: absolute; right: 9px; bottom: 8px; display: flex; flex: 0 0 auto; align-items: center; gap: 3px; opacity: 0; transition: opacity 180ms ease; }
.music-track-card:hover .music-track-actions, .music-track-card.is-active .music-track-actions { opacity: 1; }
.music-action-button { display: inline-flex; width: 26px; height: 26px; align-items: center; justify-content: center; border: 0; border-radius: 7px; color: #aaa; background: #292929; cursor: pointer; transition: color 160ms ease, background 160ms ease; }
.music-action-button:hover { color: #fff; background: rgba(255,255,255,.09); }
.music-action-button :deep(svg) { font-size: 17px; }
.music-lyrics-button { display: inline-flex; height: 26px; align-items: center; gap: 4px; padding: 0 8px; border: 1px solid rgba(255,255,255,.09); border-radius: 7px; color: #aaa; background: #292929; font-size: 10px; cursor: pointer; }
.music-lyrics-button:hover { color: #edcf83; border-color: rgba(237,207,131,.32); }
.music-lyrics-button :deep(svg) { font-size: 13px; }
.music-continue-button { display: inline-flex; height: 26px; align-items: center; gap: 4px; padding: 0 8px; border: 1px solid rgba(237,207,131,.25); border-radius: 7px; color: #edcf83; background: #292929; font-size: 10px; cursor: pointer; }
.music-continue-button:hover { background: rgba(237,207,131,.16); }
.music-continue-button :deep(svg) { font-size: 14px; }

@media (max-width: 760px) {
  .music-page-main.has-lyrics-panel { width: 100%; }
  .music-details-panel { top: 64px; left: 0; width: 100%; }
  .music-drawer__player { padding: 8px; }
  .music-track-card { min-height: 0; padding: 6px; }
  .music-track-art__play { width: 28px; height: 28px; }
  .music-track-actions { position: static; min-height: 28px; padding: 2px 2px 0; opacity: 1; }
  .music-continue-button { display: none; }
  .music-track-meta { font-size: 9px; }
}

@media (hover: none) {
  .music-delete-button { visibility: visible; opacity: 1; pointer-events: auto; }
}

:deep(.n-scroll-container) {
  padding-bottom: 100px;
}
</style>
