<script setup lang="ts">
import { brandImage } from '@openflower/ui/home'
import { useResizeObserver } from '@vueuse/core'
import { computed, h, nextTick, onMounted, ref, watch } from 'vue'
import { NDropdown, NSelect } from 'naive-ui'
import { v4 as newId } from 'uuid'
import { useAuthStore } from '@/store'
import SpeechImageQuestion from './SpeechImageQuestion.vue'
import CreationPicker from './CreationPicker.vue'
import { transcriptionWave } from '@/views/audio/transcriptionWave'
import { MAX_SPEECH_MS } from './speechCuts'
import { audioDataUrl, referenceKey, MAX_REFERENCES, MAX_SPEECH_BYTES } from './assetReferences'
import { uploadFileDirect } from '@/api/directUpload'
import { resolveCreativeUserId } from '../identity'
import { safeMediaUrl } from '../generation'
import Icon from '../CreativeIcon.vue'
import AgentArtifact from './AgentArtifact.vue'
import { modelDisplayName } from '@/utils/modelDisplayName'
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { choosePlanner, loadAgentCatalog } from './catalog'
import { useReferenceMentions } from './useReferenceMentions'
import { referenceMentions } from './referenceMentions'
import { canChangePlanner, useCreativeAgent, type PreviewAction } from './useCreativeAgent'
import { canRejoinSpeech, speechRetry, speechSeconds } from './speechVideo'
import { TOOL_LABELS, type AgentAsset, type AgentModel, type AgentRun, type AgentStep } from './types'
import '../creativeChat.css'
import './agent.css'
const auth = useAuthStore()
const userId = () => resolveCreativeUserId(auth.token)
const models = ref<AgentModel[]>([]),
  catalogLoading = ref(true),
  catalogError = ref('')
const agent = useCreativeAgent({
  userId,
  token: () => auth.token || '',
  models: () => models.value,
  refreshBalance: () => auth.getUserInfo(),
})
const { sessions, activeId, activeSession, busy, runningId, loading, storageError } = agent
const planner = ref(''),
  pinnedModel = ref(''),
  prompt = ref(''),
  review = ref(false),
  error = ref('')
const references = ref<AgentAsset[]>([]),
  uploading = ref(false),
  uploadProgress = ref(0)
const sidebarOpen = ref(false),
  search = ref(''),
  timeline = ref<HTMLElement>(),
  conversation = ref<HTMLElement>(),
  input = ref<HTMLTextAreaElement>(),
  fileInput = ref<HTMLInputElement>()
const mentions = useReferenceMentions(input, prompt, references)
const { range: mentionRange, items: mentionItems, options: mentionOptions,
  active: activeMention, activeId: activeMentionId } = mentions
const following = ref(true)
const chatModels = computed(() =>
  models.value
    .filter((model) => model.tool === 'create_text' && !model.disabledReason)
    .map((model) => ({ label: model.name, value: model.model })),
)
const modelOptions = computed(() => [
  { label: '自动选择创作模型', value: '' },
  ...Object.entries(TOOL_LABELS).map(([tool, label]) => ({
    type: 'group' as const,
    label,
    key: tool,
    children: models.value
      .filter((model) => model.tool === tool)
      .map((model) => ({
        value: model.key,
        label: `${model.name}${model.disabledReason ? ` · ${model.disabledReason}` : ''}`,
        disabled: !!model.disabledReason,
      })),
  })).filter(group => group.children.length),
])
function modelLabel(id: string | undefined, tool: AgentStep['tool']) {
  if (!id) return ''
  const model = models.value.find(item => item.tool === tool && (item.model === id || item.capabilities.runtimeModel === id))
  return modelDisplayName(id, model?.name)
}
const modelCount = computed(() => models.value.filter((model) => !model.disabledReason).length)
const filteredSessions = computed(() =>
  [...sessions.value]
    .filter((session) => session.runs.length && session.title.toLowerCase().includes(search.value.toLowerCase()))
    .sort((a, b) => b.updatedAt - a.updatedAt),
)
const pending = computed(() =>
  activeSession.value?.runs.find((run) => ['planning', 'review', 'running', 'paused'].includes(run.state)),
)
const canSend = computed(
  () =>
    !!prompt.value.trim() &&
    !!planner.value &&
    !busy.value &&
    !loading.value &&
    !uploading.value &&
    !catalogLoading.value &&
    !pending.value,
)
const outputCount = computed(
  () => activeSession.value?.runs.flatMap(run => run.speech ? [run.speech.output || run.speech.preview].filter(Boolean) : run.steps.flatMap(step => step.outputs)).length || 0,
)
const readyToMerge = (run: AgentRun) => run.speech && run.steps.every(step => step.state === 'completed')
const starters = [
  {
    icon: 'layout',
    title: '做一套品牌内容',
    desc: '从文案到主视觉，一起完成',
    prompt:
      '为一家名叫「慢花」的花店创作开业文案，并生成一张奶油白和鼠尾草绿配色的宣传海报。先写文案，再根据文案生成图片。',
  },
  {
    icon: 'movie',
    title: '把灵感拍成短片',
    desc: '先有画面，再让它动起来',
    prompt: '先生成一张雨后森林中发光小屋的电影感画面，再用这张图制作一段镜头缓缓推进的视频，保持主体和色调一致。',
  },
  {
    icon: 'microphone',
    title: '制作口播视频',
    desc: '多段原声自动拼接，最长 15 分钟',
    prompt: '请根据我提供的人物图和口播内容制作单人口播视频。讲者全程出镜，正视镜头，表情和手势自然，保持机位和背景不变，不穿插其他画面。缺少素材时请先向我确认。',
  },
  {
    icon: 'flower',
    title: '写一段有声音的故事',
    desc: '写作、配音，让文字被听见',
    prompt: '写一段不超过100字的温暖睡前故事，再把这段故事合成为配音。',
  },
  {
    icon: 'plus',
    title: '探索更多创作',
    desc: '音乐、转录、3D，聊聊就开始',
    prompt: '你能帮我完成哪些创作？请根据当前可用工具简短介绍，并给我3个组合创作的例子。',
  },
]
const runLabel = (run: AgentRun) =>
  ({
    planning: '正在理解与规划',
    review: run.imageQuestion ? '等待你确认图片用途' : '等待你确认方案',
    running: '正在创作',
    paused: '已暂停',
    completed: runningId.value === run.id && canRejoinSpeech(run) ? '正在重新合成' : '本轮完成',
    cancelled: '已结束执行',
    failed: '本轮未完成',
    uncertain: '提交结果待核对',
    limited: '已达到本轮执行上限',
  })[run.state]
const stepLabel = (step: AgentStep) =>
  ({
    planned: '待执行',
    submitting: '正在提交',
    running: `生成中${step.progress ? ` · ${step.progress}%` : ''}`,
    completed: '已完成',
    failed: '未完成',
    uncertain: '待核对',
  })[step.state]
const historyPath = (step: AgentStep) =>
  ({
    create_text: '/chat',
    create_image: '/image',
    create_video: '/video',
    create_music: '/music',
    synthesize_speech: '/audio',
    transcribe_audio: '/audio',
    create_3d: '/modeling',
  })[step.tool]
let catalogVersion = 0
async function loadModels() {
  const version = ++catalogVersion
  catalogLoading.value = true
  catalogError.value = ''
  try {
    await auth.getglobalConfig()
    const result = await loadAgentCatalog(auth.globalConfig, !!auth.userInfo.km)
    if (version !== catalogVersion) return
    models.value = result.models
    if (result.errors.length) catalogError.value = `${result.errors.join('、')}模型目录暂时不可用，可以点击重试`
    planner.value = choosePlanner(chatModels.value, planner.value, !!auth.userInfo.km)
    if (pinnedModel.value && !models.value.some((model) => model.key === pinnedModel.value && !model.disabledReason))
      pinnedModel.value = ''
  } catch {
    if (version === catalogVersion) catalogError.value = '模型目录加载失败，请重试'
  } finally {
    if (version === catalogVersion) catalogLoading.value = false
  }
}
function chooseStarter(value: string) {
  mentions.close()
  prompt.value = value
  input.value?.focus()
}
function selectSession(id: string) {
  agent.selectSession(id)
  sidebarOpen.value = false
}
function newSession() {
  if (uploading.value) return
  agent.newSession()
  sidebarOpen.value = false
  input.value?.focus()
}
const showCreations = ref(false)
const recordings = computed(() => references.value.filter(asset => asset.kind === 'audio'))
function moveRecording(asset: AgentAsset, direction: number) {
  const target = recordings.value[recordings.value.indexOf(asset) + direction]
  if (!target) return
  const a = references.value.indexOf(asset), b = references.value.indexOf(target)
  references.value.splice(a, 1, target)
  references.value.splice(b, 1, asset)
}
const sourceMenu = [
  { key: 'upload', label: '本地上传', icon: () => h(Icon, { icon: 'upload' }) },
  { key: 'creations', label: '我的创作', icon: () => h(Icon, { icon: 'photo-spark' }) },
]
function chooseSource(key: string) {
  if (uploading.value) return
  if (!userId()) return auth.setLoginDialog(true)
  if (references.value.length >= MAX_REFERENCES) {
    error.value = '每轮最多添加 8 个参考素材'
    return
  }
  error.value = ''
  if (key === 'upload') fileInput.value?.click()
  else if (key === 'creations') showCreations.value = true
}
function addReferences(items: AgentAsset[]) {
  const seen = new Set(references.value.map(referenceKey))
  const additions: AgentAsset[] = []
  for (const item of items) {
    const key = referenceKey(item)
    if (seen.has(key)) continue
    seen.add(key)
    additions.push({ ...item })
  }
  if (additions.length + references.value.length > MAX_REFERENCES) {
    error.value = '每轮最多添加 8 个参考素材'
    return
  }
  references.value.push(...additions)
  nextTick(() => input.value?.focus())
}
function addCreations(items: AgentAsset[]) {
  if (!showCreations.value || !userId()) return
  showCreations.value = false
  addReferences(items)
}
async function send() {
  if (!userId()) {
    auth.setLoginDialog(true)
    return
  }
  if (!canSend.value) return
  const original = prompt.value,
    sessionId = activeId.value
  error.value = ''
  following.value = true
  try {
    if (
      (await agent.send(original, planner.value, references.value, review.value, pinnedModel.value)) &&
      sessionId === activeId.value
    ) {
      prompt.value = ''
      references.value = []
      await nextTick()
      scrollToBottom()
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '暂时无法开始创作'
  }
}
function handleKey(event: KeyboardEvent) {
  if (mentions.keydown(event)) return
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault()
    void send()
  }
}
function resumeLabel(run: AgentRun) {
  if (speechRetry(run)) return '自动分段制作'
  if (run.speech?.previewOnly) return '继续首段预览'
  if (run.speech?.ends.length === 1 && run.state === 'review') return '确认制作口播视频'
  if (run.speech?.preview && run.state === 'review') return `继续生成剩余 ${run.speech.ends.length - 1} 段并拼接`
  if (run.speech && run.state === 'review') return `确认生成 ${run.speech.ends.length} 段并拼接`
  if (readyToMerge(run)) return '继续合成成片'
  if (run.speech) return '继续制作口播'
  if (run.state === 'review') return '按方案开始创作'
  if (!canChangePlanner(run)) return '继续执行 / 查询结果'
  const selection = chatModels.value.find(model => model.value === planner.value)
  return selection && selection.value !== run.model ? `改用 ${selection.label} 继续` : '继续执行'
}
async function resume(run: AgentRun, action: PreviewAction = false) {
  error.value = ''
  try {
    await agent.resume(run, canChangePlanner(run) ? planner.value : undefined, action)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '暂时无法继续'
  }
}
async function finish(run: AgentRun) {
  try {
    await agent.finish(run)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '暂时无法保存'
  }
}
async function upload(files: FileList | null) {
  if (!files?.length || uploading.value) return
  if (!userId()) {
    auth.setLoginDialog(true)
    return
  }
  const owner = userId(),
    sessionId = activeId.value
  const current = () => owner === userId() && sessionId === activeId.value
  uploading.value = true
  error.value = ''
  try {
    if (files.length + references.value.length > MAX_REFERENCES) throw new Error('每轮最多添加 8 个参考素材')
    for (const file of Array.from(files)) {
      if (!current()) break
      const audio = /\.(mp3|wav)$/i.test(file.name) && (file.type.startsWith('audio/') || !file.type)
      const kind = audio
        ? 'audio'
        : file.type.startsWith('image/')
          ? 'image'
          : file.type.startsWith('video/')
            ? 'video'
            : ''
      if (!kind) throw new Error('支持图片、视频以及 MP3 / WAV 音频')
      const limit = kind === 'video' ? 100 : kind === 'audio' ? 180 : 20
      if (file.size > limit * 1024 * 1024) throw new Error(`${file.name} 超过单个文件 ${limit} MB 的限制`)
      uploadProgress.value = 0
      let asset: AgentAsset
      if (kind === 'audio') {
        const audioFile = file.size > MAX_SPEECH_BYTES ? await transcriptionWave(file, MAX_SPEECH_MS / 1000) : file
        const dataUrl = await audioDataUrl(audioFile, file.name, MAX_SPEECH_BYTES)
        asset = { id: newId(), kind, name: file.name, dataUrl }
      } else {
        const result = await uploadFileDirect(file, {
          dir: 'creative-chat',
          onProgress: (percent) => {
            if (current()) uploadProgress.value = percent
          },
        })
        const url = safeMediaUrl(result.data)
        if (!url) throw new Error('上传未返回可用地址')
        asset = { id: newId(), kind, name: file.name, url }
      }
      if (current()) references.value.push(asset)
    }
  } catch (cause) {
    if (current()) error.value = cause instanceof Error ? cause.message : '上传未完成'
  } finally {
    uploading.value = false
    if (fileInput.value) fileInput.value.value = ''
  }
}
let lastScrollTop = 0
function onScroll() {
  const el = timeline.value
  // A queued scroll event can arrive after media has already increased scrollHeight.
  if (!el || el.scrollTop === lastScrollTop) return
  lastScrollTop = el.scrollTop
  following.value = el.scrollHeight - el.scrollTop - el.clientHeight < 120
}
function scrollToBottom() {
  const el = timeline.value
  if (!el || !following.value) return
  el.scrollTop = activeSession.value?.runs.length ? el.scrollHeight : 0
  lastScrollTop = el.scrollTop
}
useResizeObserver([timeline, conversation], () => {
  if (conversation.value) scrollToBottom()
})
watch(
  () => [
    activeSession.value?.runs.length,
    activeSession.value?.runs.at(-1)?.state,
    activeSession.value?.runs.at(-1)?.steps.filter((step) => step.state === 'completed').length,
  ],
  async () => {
    await nextTick()
    scrollToBottom()
  },
)
watch(activeId, () => {
  showCreations.value = false
  prompt.value = ''
  references.value = []
  error.value = ''
  following.value = true
  nextTick(scrollToBottom)
})
watch(
  () => auth.token,
  (token, previous) => {
    if (resolveCreativeUserId(token) !== resolveCreativeUserId(previous)) {
      showCreations.value = false
      prompt.value = ''
      references.value = []
      planner.value = ''
      void loadModels()
    }
  },
)
watch(() => auth.userInfo.km?.models?.map(model => model.type + ':' + model.id).join(','), loadModels)
onMounted(loadModels)
</script>
<template>
  <div class="creative-chat creative-agent" @keydown.esc="sidebarOpen = false">
    <button v-if="sidebarOpen" class="ca-backdrop" aria-label="关闭创作历史" @click="sidebarOpen = false" />
    <aside id="agent-history" class="ca-sidebar" :class="{ 'is-open': sidebarOpen }">
      <div class="ca-brand">
        <img :src="previewMediaUrl(brandImage('darkClientLogoPath', auth.globalConfig))" alt="" /><strong>创作空间</strong><span>AGENT</span
        ><button class="ca-mobile" aria-label="关闭历史" @click="sidebarOpen = false"><Icon icon="x" /></button>
      </div>
      <button class="ca-new" :disabled="uploading" @click="newSession">
        <Icon icon="plus" /> 新的创作 <span>＋</span>
      </button>
      <label class="ca-search"
        ><Icon icon="search" /><input v-model="search" placeholder="搜索创作" aria-label="搜索创作历史"
      /></label>
      <p class="ca-side-label">最近创作</p>
      <nav class="ca-history">
        <button
          v-for="session in filteredSessions"
          :key="session.id"
          :class="{ selected: activeId === session.id }"
          @click="selectSession(session.id)"
        >
          <Icon icon="square-pen" /><span>{{ session.title }}</span
          ><i v-if="session.runs.some((run) => run.id === runningId)" />
        </button>
        <p v-if="!filteredSessions.length" class="ca-empty-history">
          {{ search ? '没有找到相关创作' : '每个想法，都从这里生长' }}
        </p>
      </nav>
      <div class="ca-side-footer">
        <small>对话记录保存在当前浏览器<br />登录账号之间相互独立</small>
      </div>
    </aside>
    <section class="ca-main" aria-labelledby="creative-chat-title">
      <header class="ca-header">
        <div>
          <button
            class="ca-mobile ca-icon-button"
            aria-label="打开创作历史"
            :aria-expanded="sidebarOpen"
            aria-controls="agent-history"
            @click="sidebarOpen = true"
          >
            <Icon icon="layout-sidebar-left-expand" />
          </button>
          <h1 id="creative-chat-title">对话创作</h1>
          <span class="ca-agent-label">Agent</span>
        </div>
        <div>
          <span v-if="outputCount" class="ca-output-count">{{ outputCount }} 件作品</span
          ><button class="ca-catalog-status" :disabled="catalogLoading" @click="loadModels">
            <span />{{ catalogLoading ? '加载模型中' : `${modelCount} 个可用模型` }}</button
          ><button class="ca-mobile ca-icon-button" aria-label="新的创作" :disabled="uploading" @click="newSession">
            <Icon icon="plus" />
          </button>
        </div>
      </header>
      <div ref="timeline" class="ca-timeline" :class="{ 'is-empty': !activeSession?.runs.length }" @scroll="onScroll">
        <section v-if="!activeSession?.runs.length" class="ca-welcome">
          <div class="ca-welcome-mark"><Icon icon="flower" /></div>
          <p class="ca-eyebrow">YOUR IDEA, EVERY POSSIBILITY</p>
          <h2>说出想法，<br />让创作<em>接着发生。</em></h2>
          <p class="ca-intro">一起想、一起做。从第一句话，到最后一件作品。</p>
          <div class="ca-capabilities">
            <span>文字</span><span>图片</span><span>视频</span><span>音乐</span><span>配音</span><span>转录</span
            ><span>3D</span>
          </div>
          <div class="ca-starters">
            <button v-for="starter in starters" :key="starter.title" @click="chooseStarter(starter.prompt)">
              <Icon :icon="starter.icon" /><strong>{{ starter.title }}</strong
              ><span>{{ starter.desc }}</span
              ><Icon icon="arrow-up-right" />
            </button>
          </div>
        </section>
        <div v-else ref="conversation" class="ca-conversation">
          <section v-for="run in activeSession?.runs" :key="run.id" class="ca-run" :data-run-state="run.state">
            <div class="ca-user">
              <p>{{ run.prompt }}</p>
              <div v-if="run.references.length" class="ca-user-refs">
                <span v-for="{ asset, token } in referenceMentions(run.references)" :key="asset.id"
                  ><img v-if="asset.kind === 'image'" :src="previewMediaUrl(asset.url)" alt="" />{{ token }} {{ asset.name }}</span
                >
              </div>
            </div>
            <div class="ca-response">
              <div class="ca-response-heading">
                <img :src="previewMediaUrl(brandImage('robotAvatar', auth.globalConfig))" width="20" height="20" alt="" /><strong>{{ auth.siteName }}</strong
                ><span :class="{ 'is-working': runningId === run.id }">{{ runLabel(run) }}</span>
              </div>
              <p v-for="(message, index) in run.messages" :key="index" class="ca-message">{{ message }}</p>
              <p v-if="run.state === 'planning'" class="ca-thinking"><i />正在整理需求与下一步…</p>
              <div v-if="run.steps.length" class="ca-plan">
                <div class="ca-plan-heading">
                  <strong>{{ run.speech ? '原声口播 · ' + speechSeconds(run.speech.ends) + ' 秒' : '创作步骤' }}</strong
                  ><span
                    >{{ run.steps.filter((step) => step.state === 'completed').length }} / {{ run.steps.length }}</span
                  >
                </div>
                <details v-for="(step, index) in run.steps" :key="step.id" class="ca-step" :data-state="step.state">
                  <summary>
                    <span class="ca-step-number"
                      ><Icon v-if="step.state === 'completed'" icon="circle-check" /><template v-else>{{
                        index + 1
                      }}</template></span
                    ><span class="ca-step-title"
                      ><strong>{{ step.title }}</strong
                      ><small>{{ TOOL_LABELS[step.tool] }} · {{ modelLabel(step.model, step.tool) }}</small></span
                    ><span class="ca-step-status">{{ stepLabel(step) }}</span>
                  </summary>
                  <div class="ca-step-detail">
                    <p>{{ step.prompt }}</p>
                    <dl v-if="Object.keys(step.parameters).length">
                      <template v-for="(value, key) in step.parameters" :key="key"
                        ><dt>
                          {{
                            (
                              {
                                ratio: '比例',
                                resolution: '分辨率',
                                duration: '时长（秒）',
                                title: '名称',
                                style: '风格',
                                instrumental: '纯音乐',
                                voice: '音色',
                                format: '格式',
                                language: '语言',
                              } as any
                            )[key]
                          }}
                        </dt>
                        <dd>{{ value === true ? '是' : value === false ? '否' : value }}</dd></template
                      >
                    </dl>
                    <small v-if="step.task">任务编号：{{ step.task.id }}</small>
                    <a v-if="run.speech && step.outputs[0]?.url" :href="previewMediaUrl(step.outputs[0].url)" target="_blank" rel="noopener noreferrer">查看校时前的原片 ↗</a>
                    <p v-if="run.speech && step.outputs[0]?.text">{{ step.outputs[0].text }}</p>
                    <p v-if="step.error" class="ca-error">{{ step.error }}</p>
                    <RouterLink :to="historyPath(step)">查看生成记录 ↗</RouterLink>
                  </div>
                </details>
                <div v-if="run.speech" class="ca-speech-merge">
                  <Icon icon="movie" />
                  <span>校准画面节奏 · {{ run.speech.ends.length > 1 ? '自动拼接 · ' : '' }}保留完整原声</span>
                  <small>{{ run.speech.output ? '已完成' : readyToMerge(run) && run.state === 'running' ? '正在合成…' : run.state === 'cancelled' ? '已取消' : '待合成' }}</small>
                </div>
              </div>
              <div v-if="run.speech?.output" class="ca-results">
                <AgentArtifact :asset="run.speech.output" :model-name="modelLabel(run.speech.output.model, 'create_video')" @reference="asset => addReferences([asset])" />
              </div>
              <div v-else-if="run.speech?.preview" class="ca-results">
                <AgentArtifact :asset="run.speech.preview" :model-name="modelLabel(run.speech.preview.model, 'create_video')" @reference="asset => addReferences([asset])" />
              </div>
              <div v-for="step in run.speech ? [] : run.steps" :key="`outputs-${step.id}`" class="ca-results">
                <p v-if="step.previewText" class="ca-stream-text">{{ step.previewText }}</p>
                <AgentArtifact v-for="asset in step.outputs" :key="asset.id" :asset="asset" :model-name="modelLabel(asset.model, step.tool)" @reference="asset => addReferences([asset])" />
              </div>
              <p v-if="run.error" class="ca-run-error" role="status">{{ run.error }}</p>
              <div v-if="canRejoinSpeech(run)" class="ca-run-actions">
                <button :disabled="busy || !!pending" title="沿用原声和已有片段，不重新调用生成模型" @click="resume(run, 'rejoin')">
                  {{ runningId === run.id ? '正在重新合成…' : '用首尾帧重新合成' }}
                </button>
              </div>
              <SpeechImageQuestion v-else-if="run.imageQuestion && run.state === 'review'" :images="run.imageQuestion" :busy="busy"
                @confirm="roles => resume(run, { roles })" @cancel="finish(run)" />
              <div v-else-if="['review', 'paused'].includes(run.state) || (speechRetry(run) && !pending && activeSession?.runs.at(-1) === run)" class="ca-run-actions">
                <button v-if="run.speech && run.speech.ends.length > 1 && !run.speech.preview && run.state === 'review'" :disabled="busy || !models.length" @click="resume(run, true)">只生成第 1 段</button>
                <button v-if="run.speech?.preview && !run.speech.previewTimingVersion && run.state === 'review'"
                  :disabled="busy" title="只处理已有首段，不调用视频生成模型" @click="resume(run, 'realign')">重新对齐首段原声</button>
                <button class="ca-primary" :disabled="busy || !models.length || (canChangePlanner(run) && !planner)" @click="resume(run)">
                  {{ resumeLabel(run) }}</button
                ><button v-if="!speechRetry(run)" :disabled="busy" @click="finish(run)">
                  {{ run.speech?.preview ? '保留首段，结束本轮' : run.state === 'review' ? '取消方案，重新描述' : '结束本轮' }}
                </button>
              </div>
              <p v-if="run.speech && run.state === 'review'" class="ca-run-note">
                <template v-if="run.speech.ends.length === 1">将调用 1 次视频生成。原声校时不额外调用模型。</template>
                <template v-else-if="run.speech.preview">继续将调用 {{ run.speech.ends.length - 1 }} 次视频生成，首段不会重复计费。</template>
                <template v-else>首段预览只调用 1 次视频生成，跳过转录。完整方案将调用 {{ run.speech.ends.length }} 次视频生成{{ run.steps.length > run.speech.ends.length ? '和 1 次语音识别' : '' }}。</template>
                按各模型实际调用计费。制作期间请保留此页面，中断后可继续。
              </p>
              <p v-else-if="run.state === 'review' && !run.imageQuestion" class="ca-run-note">
                确认后按上述模型执行，沿用模型原有计费。最多 6 次创作调用。
              </p>
              <p v-if="run.state === 'uncertain'" class="ca-run-note">
                未自动重试。请展开相关步骤，到生成记录核对后再发起新创作。
              </p>
            </div>
          </section>
        </div>
      </div>
      <div class="ca-composer-area">
        <div v-if="catalogError || storageError || error" class="ca-notice" role="alert">
          {{ error || storageError || catalogError
          }}<button v-if="catalogError && !error && !storageError" @click="loadModels">重试</button>
        </div>
        <div
          class="ca-composer"
          :class="{ 'is-busy': busy }"
          @dragover.prevent
          @drop.prevent="upload($event.dataTransfer?.files || null)"
        >
          <div v-if="references.length" class="ca-reference-chips">
            <div v-for="{ asset, token } in mentionItems" :key="asset.id">
              <img v-if="asset.kind === 'image'" :src="previewMediaUrl(asset.url)" alt="" />
              <Icon v-else :icon="asset.kind === 'audio' ? 'microphone' : 'layout'" />
              <strong>{{ token }}</strong>
              <span :title="asset.name">{{ asset.name }}</span>
              <template v-if="asset.kind === 'audio' && recordings.length > 1">
                <button :aria-label="`前移 ${asset.name}`" :disabled="recordings[0] === asset" @click="moveRecording(asset, -1)">←</button>
                <button :aria-label="`后移 ${asset.name}`" :disabled="recordings.at(-1) === asset" @click="moveRecording(asset, 1)">→</button>
              </template>
              <button
                :aria-label="`移除 ${asset.name}`"
                @click="references = references.filter((item) => item.id !== asset.id)"
              >
                <Icon icon="x" />
              </button>
            </div>
          </div>
          <div v-if="mentionRange" :ref="mentions.menu" :id="mentions.menuId" class="ca-mention-menu"
            role="listbox" aria-label="引用已添加的素材" @mousedown.prevent>
            <p v-if="!mentionOptions.length">先点「素材」添加图片、音频等，再输入 @ 引用。</p>
            <button v-for="(item, index) in mentionOptions" :id="`${mentions.menuId}-${index}`" :key="item.asset.id"
              role="option" type="button" tabindex="-1" :aria-selected="activeMention === index"
              @mousemove="activeMention = index" @click="mentions.insert(item)">
              <img v-if="item.asset.kind === 'image' || item.asset.cover" :src="previewMediaUrl(item.asset.cover || item.asset.url)" alt="" />
              <Icon v-else :icon="item.asset.kind === 'audio' ? 'microphone' : item.asset.kind === 'video' ? 'movie' : 'layout'" />
              <strong>{{ item.token }}</strong>
              <span>{{ item.asset.name }}</span>
            </button>
          </div>
          <textarea
            ref="input"
            v-model="prompt"
            :placeholder="
              pending
                ? '先继续或结束当前任务，再开始下一轮创作…'
                : '描述你想创作的内容，输入 @ 引用已添加的素材…'
            "
            aria-label="创作要求"
            maxlength="8000"
            rows="2"
            aria-autocomplete="list"
            :aria-controls="mentionRange ? mentions.menuId : undefined"
            :aria-activedescendant="mentionRange ? activeMentionId : undefined"
            @input="mentions.update"
            @compositionend="mentions.update"
            @click="mentions.close"
            @blur="mentions.close"
            @keydown="handleKey"
          />
          <div class="ca-composer-tools">
            <div class="ca-composer-left">
              <NDropdown trigger="click" placement="top-start" :options="sourceMenu" :disabled="uploading" @select="chooseSource">
                <button class="ca-attach" :disabled="uploading" aria-label="添加参考素材" aria-haspopup="menu">
                  <Icon :icon="uploading ? 'loader-2' : 'plus'" />
                  <span>{{ uploading ? `上传 ${uploadProgress}%` : '素材' }}</span>
                </button>
              </NDropdown>
              <button class="ca-mention-trigger" type="button" aria-label="引用素材" aria-haspopup="listbox"
                :aria-expanded="!!mentionRange" :aria-controls="mentionRange ? mentions.menuId : undefined"
                :disabled="!references.length" :title="references.length ? '引用素材 (@)' : '请先添加素材'"
                @mousedown.prevent @click="mentions.toggle">@</button>
              <NSelect
                v-model:value="pinnedModel"
                class="ca-model-select"
                :options="modelOptions"
                filterable
                :disabled="catalogLoading"
                aria-label="创作模型"
                placeholder="自动选择创作模型"
              /><label class="ca-review-toggle"><input v-model="review" type="checkbox" />先看方案</label>
            </div>
            <button v-if="busy" class="ca-stop" aria-label="暂停后续步骤" @click="agent.stop"><span />暂停</button
            ><button v-else class="ca-send" aria-label="发送创作要求" :disabled="!canSend" @click="send">
              <Icon icon="arrow-up" />
            </button>
          </div>
        </div>
        <div class="ca-composer-foot">
          <label
            >对话模型<NSelect
              v-model:value="planner"
              size="tiny"
              :options="chatModels"
              filterable
              :disabled="busy || catalogLoading"
              aria-label="Agent 对话模型" /></label
          ><span>普通创作每轮最多 6 次 · 原声口播最长 15 分钟 · 按模型计费</span>
        </div>
        <CreationPicker
          v-if="showCreations"
          :sessions="sessions"
          :references="references"
          @close="showCreations = false"
          @confirm="addCreations"
        />
        <input
          ref="fileInput"
          type="file"
          accept="image/*,video/*,audio/mpeg,audio/wav,.mp3,.wav"
          multiple
          hidden
          @change="upload(($event.target as HTMLInputElement).files)"
        />
      </div>
    </section>
  </div>
</template>
