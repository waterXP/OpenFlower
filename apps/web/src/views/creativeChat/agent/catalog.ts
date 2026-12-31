import { fetchModelDisplayConfig, fetchAudioModels, type AudioModelConfig } from '@/api/modelDisplayConfig'
import { musicFeatures } from '@/constants/musicFeatures'
import { isEnabled, modelSettings } from '../generation'
import { canvasAgentVideoUnavailableReason } from '../../canvas/agent/canvasAgentVideo'
import { REFERENCE_VOICE_MODEL, type AgentModel, type ToolName } from './types'

export function choosePlanner(choices: { value: string }[], current: string, km: boolean) {
  if (choices.some(({ value }) => value === current)) return current
  // The API returns available KM models in project order.
  if (km) return choices[0]?.value || ''
  return choices.find(({ value }) => /gpt-5.*mini/i.test(value))?.value ||
    choices.find(({ value }) => /gemini.*flash|deepseek.*chat|gpt-4o-mini/i.test(value))?.value ||
    choices[0]?.value || ''
}

export async function loadAgentCatalog(
  config: Record<string, any>,
  km = false,
): Promise<{ models: AgentModel[]; errors: string[] }> {
  const scenes = ['chat', 'image', 'video'] as const
  const responses = await Promise.allSettled([
    ...scenes.map(fetchModelDisplayConfig),
    fetchAudioModels(),
  ])
  const models: AgentModel[] = [],
    errors: string[] = []
  responses.forEach((result, index) => {
    if (result.status === 'rejected') {
      errors.push(['对话', '图片', '视频', '音频'][index])
      return
    }
    let preferred = km
    for (const row of result.value.data || []) {
      if (!isEnabled(row.enabled) || !isEnabled(row.visible)) continue
      const audio = index === 3 ? row as AudioModelConfig : undefined
      if (audio && km) {
        const supported = (audio.mode === 'asr' && audio.model === 'muse-voice-transcribe-1.0')
          || (audio.mode === 'tts' && audio.model === 'seed-tts-2.0' && audio.capabilities?.voices?.length)
          || (audio.mode === 'voice_clone' && audio.model === REFERENCE_VOICE_MODEL && audio.capabilities?.supportsReferenceAudio)
        if (audio.billingSource !== 'ai_paas' || !supported) continue
      }
      const tool: ToolName =
        index === 0
          ? 'create_text'
          : index === 1
            ? 'create_image'
            : index === 2
              ? 'create_video'
              : audio?.mode === 'asr'
                ? 'transcribe_audio'
                : 'synthesize_speech'
      let disabledReason = row.disabledReason || ''
      if (!disabledReason && index === 2 && !isKlingCatalog(row))
        disabledReason = canvasAgentVideoUnavailableReason(row as any) ? '该协议暂未适配，请使用视频工作台' : ''
      if (
        audio && !km &&
        !(audio.mode === 'tts' && row.model === 'mimo-v2.5-tts') &&
        !(audio.mode === 'asr' && row.model === 'mimo-v2.5-asr')
      )
        disabledReason = '服务端尚未开放该模型的调用通道'
      models.push({
        key: `${tool}:${row.model}`,
        model: row.model,
        name: row.displayName || row.model,
        tool,
        ...(preferred && !disabledReason ? { preferred: true } : {}),
        description: row.description,
        disabledReason,
        capabilities: {
          ...(row.capabilities || {}),
          ...(index === 1
            ? { ratios: modelSettings(row as any).ratios, sizes: modelSettings(row as any).resolutions }
            : {}),
          ...(index === 2
            ? {
                ratios: modelSettings(row as any).ratios,
                resolutions: modelSettings(row as any).resolutions,
                durations: modelSettings(row as any).durations,
                ...(isKlingCatalog(row) ? { maxRefImages: 2, maxRefVideos: 0, supportsRefVideo: false } : {}),
              }
            : {}),
        },
        ...(index < 3 ? { config: row as any } : {}),
      })
      if (!disabledReason) preferred = false
    }
  })
  if (km) return { models, errors }
  // These are the versioned adapters actually exposed by the site's existing workbenches.
  models.push({
    key: 'create_music:suno-v6',
    model: 'suno-v6',
    name: 'Suno v6',
    tool: 'create_music',
    disabledReason: musicFeatures.sunoV6 ? '' : '暂未开放',
    capabilities: { version: 'v6', mv: 'chirp-hawk', instrumental: true },
    description: '歌曲、歌词与纯音乐',
  })
  for (const version of ['v2.0-20240919', 'v1.4-20240625', 'v1.3-20240522'])
    models.push({
      key: `create_3d:${version}`,
      model: version,
      name: `Tripo 3D · ${version}`,
      tool: 'create_3d',
      capabilities: { maxRefImages: 1 },
      disabledReason: String(config.tripo3dStatus) === '1' ? '' : '管理员尚未开启 3D 生成',
    })
  return { models, errors }
}
export const isKlingCatalog = (row: { model: string; capabilities?: Record<string, any> }) =>
  row.capabilities?.runtimeMode === 'keling' || /^kling[-_]/i.test(row.model)
export function findAgentModel(models: AgentModel[], tool: ToolName, model: string): AgentModel {
  const entry = models.find((item) => item.tool === tool && item.model === model && !item.disabledReason)
  if (!entry && tool === 'transcribe_audio') {
    const available = models.filter(item => item.tool === tool && !item.disabledReason)
    throw new Error(available.length
      ? `当前语音识别模型不可用，可用模型为${available.map(item => item.name).join('、')}。请重新选择。`
      : '当前账号没有可用的语音识别模型，请检查模型授权或直接提供口播文案。')
  }
  if (!entry) throw new Error('所选模型当前不可用，请刷新模型目录或换一个模型')
  return entry
}
