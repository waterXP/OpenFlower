<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import modelDisplayConfigApi from '@/api/modules/modelDisplayConfig'
import { aiCateApi } from '@/api/modules/ai'
import { isLobeIconIdentifier, resolveLobeIconUrl } from '@/utils/lobeIcon'

type Scene = 'chat' | 'image' | 'video'

const props = defineProps<{ scene: Scene }>()

const loading = ref(false)
const saving = ref(false)
const dialogVisible = ref(false)
const rows = ref<any[]>([])
const chatCategories = ref<any[]>([])
const editingId = ref<number | null>(null)
const imageIconExamples = ['ByteDance.Color', 'Google.Color', 'Gemini.Color', 'OpenAI', 'Qwen.Color', 'Midjourney']
const videoIconExamples = ['ByteDance.Color', 'Bailian.Color', 'XAI.Color', 'OpenAI', 'Google.Color', 'Minimax.Color', 'Kling.Color', 'Luma', 'Pika', 'Runway', 'Vidu.Color']
const chatIconExamples = ['OpenAI', 'Anthropic.Color', 'Google.Color', 'Gemini.Color', 'Qwen.Color', 'DeepSeek.Color', 'Moonshot.Color', 'Minimax.Color']

const imageRatioOptions = ['1:1', '3:2', '2:3', '3:4', '4:3', '9:16', '16:9', '21:9']
const imageSizeOptions = ['1K', '2K', '3K', '4K']
const videoRatioOptions = ['adaptive', '16:9', '9:16', '1:1', '2:3', '3:2', '4:3', '3:4', '21:9']
const videoDurationOptions = [-1, ...Array.from({ length: 30 }, (_, i) => i + 1)]
const videoResolutionOptions = ['480p', '720p', '1080p', '480P', '720P', '1080P', '540p', '768P', '4k']

function defaultCapabilities(scene: Scene) {
  if (scene === 'chat') {
    return {
      maxModelTokens: 128000,
      maxResponseTokens: 4096,
      maxRounds: 12,
      isMultimodal: false,
      isArbitraryMultimodal: false,
      supportsTools: false,
      supportsReasoning: false,
      reasoningType: 'none',
      reasoningEfforts: ['low', 'medium', 'high'],
      thinkingBudgets: [1024, 4096, 8192],
      reasoningLabel: '',
    }
  }
  if (scene === 'image') {
    return {
      ratios: ['1:1', '3:4', '4:3', '9:16', '16:9'],
      sizes: ['1K', '2K', '4K'],
      maxRefImages: 3,
      supportsStyleRef: false,
      supportsCharacterRef: false,
      supportsOmniRef: false,
      supportsFocusEdit: true,
      supportsInpaint: true,
      hideRatio: false,
      hideSize: false,
    }
  }
  return {
    inputSchema: 'legacy',
    runtimeMode: 'lumaOther',
    runtimeModel: '',
    ratios: ['16:9', '9:16', '1:1'],
    durations: [5, 10],
    resolutions: ['720p', '1080p'],
    presets: [],
    supportsHeadImage: true,
    supportsTailImage: true,
    supportsRefImages: true,
    maxRefImages: 3,
    supportsRefVideo: false,
    maxRefVideos: 0,
    supportsAudio: false,
    maxRefAudios: 0,
    supportsGenerateAudio: false,
    supportsWatermark: false,
    taskTypes: [],
    supportsAutomaticDuration: false,
    outputFormats: [],
    supportsReturnLastFrame: false,
    supportsWebSearch: false,
    supportsAudioOnly: false,
  }
}

const form = reactive<any>({
  id: undefined,
  scene: props.scene,
  model: '',
  categoryId: undefined,
  displayName: '',
  icon: '',
  description: '',
  sort: 0,
  visible: true,
  enabled: true,
  disabledReason: '',
  capabilities: defaultCapabilities(props.scene),
})

type KmPreset = { model: string, upstream: string, displayName: string, capabilities: Record<string, any> }
const presets = ref<KmPreset[]>([])
const currentPreset = computed(() => presets.value.find(p => p.model === form.model || p.upstream === form.model))

function applyPreset(model: string) {
  const preset = presets.value.find(p => p.model === model || p.upstream === model)
  if (!preset) return
  if (!editingId.value) {
    const row = rows.value.find(r => r.model === preset.model || r.model === preset.upstream)
    if (row) return openEdit(row)
    if (form.model !== preset.model || !form.displayName) form.displayName = preset.displayName || preset.upstream
    form.model = preset.model
  }
  form.capabilities = { ...defaultCapabilities(props.scene), ...JSON.parse(JSON.stringify(preset.capabilities)) }
}

const scene = computed(() => props.scene)
const title = computed(() => props.scene === 'chat' ? '对话模型展示与能力' : (props.scene === 'image' ? '生图模型展示与能力' : '生视频模型展示与能力'))
const hint = computed(() => props.scene === 'chat'
  ? '可维护对话模型分类、展示和能力。模型图标留空时使用所属分类图标。'
  : '选择 KM 能力预设即可调整前台选项和参考素材上限。价格仍在原配置中维护。')
const iconExamples = computed(() => props.scene === 'chat' ? chatIconExamples : (props.scene === 'image' ? imageIconExamples : videoIconExamples))
const formIcon = computed(() => form.icon || (props.scene === 'chat' ? chatCategories.value.find(item => Number(item.id) === Number(form.categoryId))?.icon : ''))

function normalizeBool(v: any) {
  return v === true || v === 1 || v === '1'
}

function resetForm(row?: any) {
  const caps = row?.capabilities && typeof row.capabilities === 'object'
    ? row.capabilities
    : defaultCapabilities(props.scene)
  Object.assign(form, {
    id: row?.id,
    scene: props.scene,
    model: row?.model || '',
    categoryId: row?.categoryId ? Number(row.categoryId) : undefined,
    displayName: row?.displayName || '',
    icon: row?.icon || '',
    description: row?.description || '',
    sort: Number(row?.sort || 0),
    visible: row ? normalizeBool(row.visible) : true,
    enabled: row ? normalizeBool(row.enabled) : true,
    disabledReason: row?.disabledReason || '',
    capabilities: { ...defaultCapabilities(props.scene), ...caps },
  })
  editingId.value = row?.id || null
}

async function loadList() {
  loading.value = true
  try {
    const res: any = await modelDisplayConfigApi.list({ scene: props.scene })
    rows.value = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : [])
    const defaults: any = await modelDisplayConfigApi.kmPresets(props.scene)
    presets.value = Array.isArray(defaults) ? defaults : defaults?.data || []
    if (props.scene === 'chat') {
      const categoryRes: any = await aiCateApi.list()
      chatCategories.value = Array.isArray(categoryRes?.data) ? categoryRes.data : []
    }
  } finally {
    loading.value = false
  }
}

function openCreate() {
  resetForm()
  dialogVisible.value = true
}

function openEdit(row: any) {
  resetForm(row)
  dialogVisible.value = true
}

async function submit() {
  if (!form.model || !form.displayName || (props.scene === 'chat' && !form.categoryId)) {
    ElMessage.warning(props.scene === 'chat' ? '模型标识、展示名称和分类不能为空' : '模型标识和展示名称不能为空')
    return
  }
  if (form.icon && !isLobeIconIdentifier(form.icon)) {
    ElMessage.warning('图标标识格式错误，请填写如 ByteDance.Color')
    return
  }
  saving.value = true
  try {
    const payload = {
      ...form,
      visible: form.visible ? 1 : 0,
      enabled: form.enabled ? 1 : 0,
      capabilities: { ...form.capabilities },
    }
    if (props.scene === 'image' && payload.capabilities.channel === 'km') {
      payload.capabilities.supportsRefImages = payload.capabilities.maxRefImages > 0
    }
    if (editingId.value) await modelDisplayConfigApi.update(payload)
    else await modelDisplayConfigApi.create(payload)
    ElMessage.success('保存成功')
    dialogVisible.value = false
    await loadList()
  } finally {
    saving.value = false
  }
}

async function remove(row: any) {
  await ElMessageBox.confirm(`确认删除模型配置「${row.displayName || row.model}」？`, '删除确认', { type: 'warning' })
  await modelDisplayConfigApi.delete(row.id)
  ElMessage.success('删除成功')
  await loadList()
}

function capabilitySummary(row: any) {
  const c = row.capabilities || {}
  if (props.scene === 'chat') {
    return `上下文 ${Number(c.maxModelTokens || 0).toLocaleString()}；回复 ${Number(c.maxResponseTokens || 0).toLocaleString()}；${c.isMultimodal ? '多模态' : '文本'}`
  }
  if (props.scene === 'image') {
    const parts = []
    if (Array.isArray(c.ratios) && !c.hideRatio) parts.push(`比例 ${c.ratios.join('/')}`)
    if (Array.isArray(c.sizes) && !c.hideSize) parts.push(`尺寸 ${c.sizes.join('/')}`)
    parts.push(`参考图 ${Number(c.maxRefImages || 0)} 张`)
    return parts.join('；')
  }
  const parts = []
  if (Array.isArray(c.ratios)) parts.push(`比例 ${c.ratios.join('/')}`)
  if (Array.isArray(c.durations)) parts.push(`时长 ${c.durations.map((v: number) => v === -1 ? '自动' : `${v}s`).join('/')}`)
  if (Array.isArray(c.resolutions) && c.resolutions.length) parts.push(`清晰度 ${c.resolutions.join('/')}`)
  parts.push(`参考图 ${Number(c.maxRefImages || 0)} 张`)
  if (c.supportsRefVideo) parts.push(`参考视频 ${Number(c.maxRefVideos || 1)} 个`)
  if (c.supportsAudio) parts.push(`参考音频 ${Number(c.maxRefAudios || 1)} 个`)
  return parts.join('；')
}

onMounted(loadList)
</script>

<template>
  <div class="model-display-config">
    <div class="toolbar">
      <div>
        <div class="title">{{ title }}</div>
        <div class="hint">{{ hint }}</div>
      </div>
      <el-button type="primary" @click="openCreate">新增模型配置</el-button>
    </div>

    <el-table v-loading="loading" :data="rows" border>
      <el-table-column label="排序" prop="sort" width="80" />
      <el-table-column label="图标" width="76">
        <template #default="{ row }">
          <el-avatar v-if="resolveLobeIconUrl(row.icon || chatCategories.find(item => Number(item.id) === Number(row.categoryId))?.icon)" shape="square" :size="32" :src="resolveLobeIconUrl(row.icon || chatCategories.find(item => Number(item.id) === Number(row.categoryId))?.icon)" />
          <span v-else class="muted">无</span>
        </template>
      </el-table-column>
      <el-table-column label="展示名称" prop="displayName" min-width="160" />
      <el-table-column label="模型标识" prop="model" min-width="170" />
      <el-table-column v-if="scene === 'chat'" label="分类" min-width="120">
        <template #default="{ row }">{{ chatCategories.find(item => Number(item.id) === Number(row.categoryId))?.name || '未分类' }}</template>
      </el-table-column>
      <el-table-column label="状态" width="150">
        <template #default="{ row }">
          <div class="status-line">
            <el-tag :type="normalizeBool(row.visible) ? 'success' : 'info'" size="small">{{ normalizeBool(row.visible) ? '展示' : '隐藏' }}</el-tag>
            <el-tag :type="normalizeBool(row.enabled) ? 'success' : 'danger'" size="small">{{ normalizeBool(row.enabled) ? '可调用' : '禁用' }}</el-tag>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="描述" prop="description" min-width="220" show-overflow-tooltip />
      <el-table-column label="能力摘要" min-width="260" show-overflow-tooltip>
        <template #default="{ row }">{{ capabilitySummary(row) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="150" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
          <el-button link type="danger" @click="remove(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog v-model="dialogVisible" :title="editingId ? '编辑模型配置' : '新增模型配置'" width="760px" destroy-on-close>
      <el-form label-width="120px" :model="form">
        <el-form-item v-if="presets.length" label="KM 能力预设">
          <el-select v-if="!editingId" :model-value="currentPreset?.model" filterable placeholder="选择模型，填入默认能力" style="width: 320px" @change="applyPreset">
            <el-option v-for="preset in presets" :key="preset.model" :value="preset.model" :label="preset.displayName || preset.upstream" :title="preset.upstream" />
          </el-select>
          <el-button v-if="currentPreset" link type="primary" @click="applyPreset(form.model)">恢复模型默认能力</el-button>
          <div class="icon-tip">KM 已授权的模型自动使用预设。保存此配置可限制可用选项，删除配置后恢复预设。</div>
        </el-form-item>
        <el-row :gutter="16">
          <el-col :span="12">
            <el-form-item label="模型标识" required>
              <el-input v-model="form.model" @change="value => { if (!editingId && currentPreset) applyPreset(value) }" placeholder="如 nano-banana-pro / wan2.6" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="展示名称" required>
              <el-input v-model="form.displayName" />
            </el-form-item>
          </el-col>
        </el-row>
        <el-form-item :label="scene === 'chat' ? '模型图标（选填）' : 'LobeHub 图标'">
          <div class="icon-field">
            <el-avatar v-if="resolveLobeIconUrl(formIcon)" shape="square" :size="56" :src="resolveLobeIconUrl(formIcon)" />
            <div v-else class="icon-placeholder">ICON</div>
            <div class="icon-url">
              <el-input v-model="form.icon" placeholder="如 ByteDance.Color" clearable />
              <div class="icon-examples">
                <el-button v-for="item in iconExamples" :key="item" link type="primary" @click="form.icon = item">{{ item }}</el-button>
              </div>
              <div class="icon-tip">填写 LobeHub React 图标标识，例如 ByteDance.Color。对话模型留空时默认展示所属分类图标。</div>
            </div>
          </div>
        </el-form-item>
        <el-form-item label="描述">
          <el-input v-model="form.description" type="textarea" :rows="2" />
        </el-form-item>
        <el-form-item v-if="scene === 'chat'" label="模型分类" required>
          <el-select v-model="form.categoryId" placeholder="请选择对话模型分类" style="width: 100%">
            <el-option v-for="item in chatCategories" :key="item.id" :label="item.name" :value="Number(item.id)" />
          </el-select>
        </el-form-item>
        <el-row :gutter="16">
          <el-col :span="8">
            <el-form-item label="排序">
              <el-input-number v-model="form.sort" :min="0" :step="1" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="前台展示">
              <el-switch v-model="form.visible" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="允许调用">
              <el-switch v-model="form.enabled" />
            </el-form-item>
          </el-col>
        </el-row>
        <el-form-item label="禁用原因">
          <el-input v-model="form.disabledReason" placeholder="enabled=false 时返回给用户的提示" />
        </el-form-item>

        <template v-if="scene !== 'image' || currentPreset">
        <el-divider content-position="left">能力配置</el-divider>

        <template v-if="scene === 'chat'">
          <el-row :gutter="16">
            <el-col :span="8"><el-form-item label="上下文 Token"><el-input-number v-model="form.capabilities.maxModelTokens" :min="1" :step="1024" /></el-form-item></el-col>
            <el-col :span="8"><el-form-item label="最大回复 Token"><el-input-number v-model="form.capabilities.maxResponseTokens" :min="1" :step="256" /></el-form-item></el-col>
            <el-col :span="8"><el-form-item label="最大轮次"><el-input-number v-model="form.capabilities.maxRounds" :min="1" :max="100" /></el-form-item></el-col>
            <el-col v-if="!currentPreset || currentPreset.capabilities.isMultimodal" :span="8"><el-form-item label="多模态"><el-switch v-model="form.capabilities.isMultimodal" /></el-form-item></el-col>
            <el-col v-if="!currentPreset || currentPreset.capabilities.isArbitraryMultimodal" :span="8"><el-form-item label="任意多模态"><el-switch v-model="form.capabilities.isArbitraryMultimodal" /></el-form-item></el-col>
            <el-col v-if="!currentPreset || currentPreset.capabilities.supportsTools" :span="8"><el-form-item label="工具调用"><el-switch v-model="form.capabilities.supportsTools" /></el-form-item></el-col>
            <el-col v-if="!currentPreset || currentPreset.capabilities.supportsReasoning" :span="8"><el-form-item label="支持思考"><el-switch v-model="form.capabilities.supportsReasoning" /></el-form-item></el-col>
            <el-col :span="8">
              <el-form-item label="思考协议">
                <el-select v-model="form.capabilities.reasoningType" :disabled="!!currentPreset" style="width: 100%">
                  <el-option label="无" value="none" />
                  <el-option label="GPT reasoning_effort" value="reasoning_effort" />
                  <el-option label="Claude thinking" value="thinking" />
                  <el-option label="Gemini thinkingConfig" value="thinking_config" />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :span="8"><el-form-item label="思考文案"><el-input v-model="form.capabilities.reasoningLabel" placeholder="如 推理过程" /></el-form-item></el-col>
          </el-row>
        </template>
        <template v-else-if="scene === 'image'">
          <el-form-item v-if="!currentPreset?.capabilities.hideRatio" label="比例">
            <el-checkbox-group v-model="form.capabilities.ratios" :min="currentPreset ? 1 : 0">
              <el-checkbox v-for="item in currentPreset?.capabilities.ratios || imageRatioOptions" :key="item" :label="item" />
            </el-checkbox-group>
          </el-form-item>
          <el-form-item v-if="!currentPreset?.capabilities.hideSize" label="尺寸">
            <el-checkbox-group v-model="form.capabilities.sizes" :min="currentPreset ? 1 : 0">
              <el-checkbox v-for="item in currentPreset?.capabilities.sizes || imageSizeOptions" :key="item" :label="item" />
            </el-checkbox-group>
          </el-form-item>
          <el-form-item v-if="currentPreset?.capabilities.qualities?.length" label="图片质量">
            <el-checkbox-group v-model="form.capabilities.qualities" :min="1">
              <el-checkbox v-for="q in currentPreset.capabilities.qualities" :key="q" :label="q" />
            </el-checkbox-group>
          </el-form-item>
          <el-form-item v-if="currentPreset?.capabilities.outputFormats?.length" label="输出格式">
            <el-checkbox-group v-model="form.capabilities.outputFormats" :min="1">
              <el-checkbox v-for="format in currentPreset.capabilities.outputFormats" :key="format" :label="format" />
            </el-checkbox-group>
          </el-form-item>
          <el-form-item v-if="currentPreset?.capabilities.supportsWatermark" label="水印开关">
            <el-switch v-model="form.capabilities.supportsWatermark" />
          </el-form-item>
          <el-form-item v-if="currentPreset?.capabilities.supportsNegativePrompt" label="反向提示词">
            <el-switch v-model="form.capabilities.supportsNegativePrompt" />
          </el-form-item>
          <el-form-item v-if="currentPreset?.capabilities.supportsPromptExpansion" label="提示词改写">
            <el-switch v-model="form.capabilities.supportsPromptExpansion" />
          </el-form-item>
          <el-form-item label="参考图上限">
            <el-input-number v-model="form.capabilities.maxRefImages" :min="0" :max="currentPreset?.capabilities.maxRefImages ?? 30" />
          </el-form-item>
          <el-row :gutter="16">
            <el-col v-if="!currentPreset || currentPreset.capabilities.supportsStyleRef" :span="8"><el-form-item label="风格参考"><el-switch v-model="form.capabilities.supportsStyleRef" /></el-form-item></el-col>
            <el-col v-if="!currentPreset || currentPreset.capabilities.supportsCharacterRef" :span="8"><el-form-item label="角色参考"><el-switch v-model="form.capabilities.supportsCharacterRef" /></el-form-item></el-col>
            <el-col v-if="!currentPreset || currentPreset.capabilities.supportsOmniRef" :span="8"><el-form-item label="全能参考"><el-switch v-model="form.capabilities.supportsOmniRef" /></el-form-item></el-col>
            <el-col v-if="!currentPreset || currentPreset.capabilities.supportsFocusEdit" :span="8"><el-form-item label="焦点编辑"><el-switch v-model="form.capabilities.supportsFocusEdit" /></el-form-item></el-col>
            <el-col v-if="!currentPreset || currentPreset.capabilities.supportsInpaint" :span="8"><el-form-item label="局部重绘"><el-switch v-model="form.capabilities.supportsInpaint" /></el-form-item></el-col>
            <el-col v-if="!currentPreset?.capabilities.hideRatio" :span="8"><el-form-item label="隐藏比例"><el-switch v-model="form.capabilities.hideRatio" /></el-form-item></el-col>
            <el-col v-if="!currentPreset?.capabilities.hideSize" :span="8"><el-form-item label="隐藏尺寸"><el-switch v-model="form.capabilities.hideSize" /></el-form-item></el-col>
          </el-row>
        </template>

        <template v-else>
          <el-row :gutter="16">
            <el-col :span="12">
              <el-form-item label="运行通道">
                <el-select v-model="form.capabilities.runtimeMode" :disabled="!!currentPreset" style="width: 100%">
                  <el-option label="Luma / 默认视频" value="lumaOther" />
                  <el-option label="Seedance" value="seedanceModel" />
                  <el-option label="Veo" value="veoModel" />
                  <el-option label="Grok" value="grokModel" />
                  <el-option label="Wan" value="wanModel" />
                  <el-option label="Vidu" value="viduModule" />
                  <el-option label="MiniMax" value="minimaxModel" />
                  <el-option label="Kling" value="keling" />
                  <el-option label="Sora" value="sora2Model" />
                  <el-option label="Pika" value="lumaPikaModel" />
                  <el-option label="Runway" value="lumaRunwayModel" />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="提交模型">
                <el-input v-model="form.capabilities.runtimeModel" :disabled="!!currentPreset" placeholder="留空则使用模型标识" />
              </el-form-item>
            </el-col>
          </el-row>
          <el-form-item label="用户操作面板">
            <el-select v-model="form.capabilities.inputSchema" :disabled="!!currentPreset" style="width: 240px">
              <el-option label="历史模型面板" value="legacy" />
              <el-option label="通用视频面板" value="generic-video" />
            </el-select>
          </el-form-item>
          <el-form-item v-if="!currentPreset?.capabilities.hideRatio" label="比例">
            <el-checkbox-group v-model="form.capabilities.ratios" :min="currentPreset ? 1 : 0">
              <el-checkbox v-for="item in currentPreset?.capabilities.ratios || videoRatioOptions" :key="item" :label="item">{{ item === 'adaptive' ? '自适应' : item }}</el-checkbox>
            </el-checkbox-group>
          </el-form-item>
          <el-form-item label="时长">
            <el-checkbox-group v-model="form.capabilities.durations" :min="currentPreset ? 1 : 0">
              <el-checkbox v-for="item in currentPreset?.capabilities.durations || videoDurationOptions" :key="item" :label="item">{{ item === -1 ? '自动时长' : `${item}s` }}</el-checkbox>
            </el-checkbox-group>
          </el-form-item>
          <el-form-item label="清晰度">
            <el-checkbox-group v-model="form.capabilities.resolutions" :min="currentPreset ? 1 : 0">
              <el-checkbox v-for="item in currentPreset?.capabilities.resolutions || videoResolutionOptions" :key="item" :label="item" />
            </el-checkbox-group>
          </el-form-item>
          <el-form-item v-if="!currentPreset" label="任务能力">
            <el-checkbox-group v-model="form.capabilities.taskTypes">
              <el-checkbox label="auto">自动识别</el-checkbox><el-checkbox label="reference">参考生成</el-checkbox><el-checkbox label="edit">视频编辑</el-checkbox><el-checkbox label="extend">视频延长</el-checkbox>
            </el-checkbox-group>
          </el-form-item>
          <el-form-item v-if="!currentPreset" label="输出格式"><el-checkbox-group v-model="form.capabilities.outputFormats"><el-checkbox label="mp4">MP4</el-checkbox><el-checkbox label="mov">MOV</el-checkbox></el-checkbox-group></el-form-item>
          <el-form-item v-if="!currentPreset" label="风格预设">
            <el-checkbox-group v-model="form.capabilities.presets">
              <el-checkbox v-for="item in ['fun', 'normal', 'spicy', 'custom']" :key="item" :label="item" />
            </el-checkbox-group>
          </el-form-item>
          <el-form-item label="参考图上限">
            <el-input-number v-model="form.capabilities.maxRefImages" :min="0" :max="currentPreset?.capabilities.maxRefImages ?? 30" />
          </el-form-item>
          <el-row :gutter="16">
            <el-col v-if="!currentPreset || currentPreset.capabilities.supportsHeadImage" :span="8"><el-form-item label="首帧"><el-switch v-model="form.capabilities.supportsHeadImage" /></el-form-item></el-col>
            <el-col v-if="!currentPreset || currentPreset.capabilities.supportsTailImage" :span="8"><el-form-item label="尾帧"><el-switch v-model="form.capabilities.supportsTailImage" /></el-form-item></el-col>
            <el-col v-if="!currentPreset || currentPreset.capabilities.supportsRefImages" :span="8"><el-form-item label="参考图"><el-switch v-model="form.capabilities.supportsRefImages" /></el-form-item></el-col>
            <el-col v-if="!currentPreset || currentPreset.capabilities.supportsRefVideo" :span="8"><el-form-item label="参考视频"><el-switch v-model="form.capabilities.supportsRefVideo" /></el-form-item></el-col>
            <el-col v-if="!currentPreset || currentPreset.capabilities.supportsAudio" :span="8"><el-form-item label="音频输入"><el-switch v-model="form.capabilities.supportsAudio" /></el-form-item></el-col>
            <el-col v-if="!currentPreset || currentPreset.capabilities.supportsGenerateAudio" :span="8"><el-form-item label="生成音频"><el-switch v-model="form.capabilities.supportsGenerateAudio" /></el-form-item></el-col>
            <el-col v-if="!currentPreset || currentPreset.capabilities.supportsWatermark" :span="8"><el-form-item label="水印开关"><el-switch v-model="form.capabilities.supportsWatermark" /></el-form-item></el-col>
            <el-col v-if="!currentPreset || currentPreset.capabilities.supportsAutomaticDuration" :span="8"><el-form-item label="自动时长"><el-switch v-model="form.capabilities.supportsAutomaticDuration" /></el-form-item></el-col>
            <el-col v-if="!currentPreset || currentPreset.capabilities.supportsReturnLastFrame" :span="8"><el-form-item label="返回尾帧"><el-switch v-model="form.capabilities.supportsReturnLastFrame" /></el-form-item></el-col>
            <el-col v-if="!currentPreset || currentPreset.capabilities.supportsWebSearch" :span="8"><el-form-item label="联网搜索"><el-switch v-model="form.capabilities.supportsWebSearch" /></el-form-item></el-col>
            <el-col v-if="!currentPreset || currentPreset.capabilities.supportsAudioOnly" :span="8"><el-form-item label="纯音频参考"><el-switch v-model="form.capabilities.supportsAudioOnly" /></el-form-item></el-col>
          </el-row>
          <el-row :gutter="16">
            <el-col :span="8"><el-form-item label="参考视频上限"><el-input-number v-model="form.capabilities.maxRefVideos" :min="0" :max="currentPreset?.capabilities.maxRefVideos ?? 10" /></el-form-item></el-col>
            <el-col :span="8"><el-form-item label="参考音频上限"><el-input-number v-model="form.capabilities.maxRefAudios" :min="0" :max="currentPreset?.capabilities.maxRefAudios ?? 10" /></el-form-item></el-col>
          </el-row>
        </template>
        </template>
      </el-form>

      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="submit">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.model-display-config {
  width: 100%;
}

.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 16px;
}

.title {
  font-size: 16px;
  font-weight: 600;
  color: #303133;
}

.hint,
.muted {
  color: #909399;
  font-size: 12px;
}

.status-line {
  display: flex;
  gap: 6px;
}

.icon-field {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  width: 100%;
}

.icon-placeholder {
  display: grid;
  width: 56px;
  height: 56px;
  flex: 0 0 56px;
  place-items: center;
  border: 1px dashed #dcdfe6;
  border-radius: 6px;
  color: #c0c4cc;
  font-size: 10px;
}

.icon-url {
  flex: 1;
  min-width: 0;
}

.icon-tip {
  margin-top: 6px;
  color: #909399;
  font-size: 12px;
  line-height: 1.4;
}

.icon-examples {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 8px;
  margin-top: 4px;
}
</style>
