import { resolveMentionPrompt, type MentionedMaterial } from './canvasAgentMentions'
import { createGptImage26Options, isGptImage26Model, isGptImage26ReferenceUrl, validateGptImage26Options } from '../../image/gptImage26Options'
import { getDefaultSizeForMode } from '../composables/useCanvasImageRefs'
import { compileReferencePrompt } from '../composables/useReferenceMentions'
import { createSeedreamImageOptions, getSeedream55Background, isDolaSeedreamModel, isSeedream55, validateLatestImageReferences } from '../../image/imageModelCatalog'

function mediaUrls(value: unknown, allowDataUri = false): string[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map(item => {
    if (typeof item !== 'string') throw new Error('图片引用无效，请在节点面板中重新选择')
    if (allowDataUri && isGptImage26ReferenceUrl(item)) return item
    try {
      const url = new URL(item)
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error()
      return item
    } catch { throw new Error('图片引用尚未上传或地址无效，请在节点面板中重新选择') }
  }))]
}

export function buildCanvasAgentImageRequest(input: { nodeId: string; model: string; prompt: string; nodeData: Record<string, any>; imageRefs: string[]; mentioned?: MentionedMaterial[]; maxRefImages?: number }) {
  const { nodeData: data, model, mentioned = [] } = input
  if (mentioned.some(ref => ref.type === 'video' || ref.type === 'music')) throw new Error('生成图片不支持参考视频或音频，请调整引用后重试')
  const info = data.imgGenInfo || {}
  const images = mentioned.filter(ref => ref.type === 'image').map(ref => ref.content)
  const references = mediaUrls([...(info.referenceImages || []), ...input.imageRefs, ...images], isGptImage26Model(model))
  if (images.length && input.maxRefImages !== undefined && references.length > input.maxRefImages) {
    throw new Error(input.maxRefImages ? `当前模型最多支持 ${input.maxRefImages} 张参考图，请减少引用` : '当前模型不支持参考图，请更换模型')
  }
  const prompt = resolveMentionPrompt(input.prompt, mentioned, references)
  if (data.inpaintState?.area || data.focusRefs?.length || info.focusRefs?.length || prompt.includes('⟪chip:')) throw new Error('该节点包含局部重绘或焦点选区，请在图片节点面板中生成')
  const seedreamOptions = createSeedreamImageOptions(model, isSeedream55(info.mode) ? undefined : info)
  const referenceError = validateLatestImageReferences(model, references, seedreamOptions)
  if (referenceError) throw new Error(referenceError)
  const gptImage26Options = createGptImage26Options(model === info.mode ? info.gptImage26Options : undefined)
  if (isGptImage26Model(model)) {
    const error = validateGptImage26Options(gptImage26Options, references, prompt)
    if (error) throw new Error(error)
  }
  const compiled = compileReferencePrompt({ prompt, imageUrls: references })
  if (compiled.invalidTokens.length) throw new Error('提示词引用了不存在的素材，请检查 @图N 编号')
  return {
    prompt: compiled.prompt,
    scale: String(info.scale || '1:1'),
    size: model === info.mode && info.size ? String(info.size) : getDefaultSizeForMode(model),
    referenceImages: compiled.imageUrls,
    options: {
      ...(isDolaSeedreamModel(model) ? seedreamOptions : {}),
      ...(isSeedream55(model) ? { background: getSeedream55Background(model === info.mode ? info.background : undefined) } : {}),
      ...(isGptImage26Model(model) ? { gptImage26Options } : {}),
      canvasNodeId: input.nodeId,
      styleRefs: mediaUrls(info.styleReferenceImages), charRefs: mediaUrls(info.characterReferenceImages), omniRefs: mediaUrls(info.omniReferenceImages),
      weights: { iw: info.refWeightIw, sw: info.styleWeightSw, cw: info.characterWeightCw, ow: info.omniWeightOw },
      rawPrompt: prompt, compiledPrompt: compiled.prompt, referenceMap: compiled.referenceMap,
    },
  }
}
