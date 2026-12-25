import { shallowRef, watch, type InjectionKey, type ShallowRef } from 'vue'
import { fetchModelDisplayConfig, type ModelDisplayConfig } from '@/api/modelDisplayConfig'
import { kmImageOptions } from '@/views/image/kmImageOptions'

export const canvasImageModelsKey: InjectionKey<ShallowRef<ModelDisplayConfig[]>> = Symbol('canvasImageModels')

export function useCanvasImageModels(identity: () => string) {
  const models = shallowRef<ModelDisplayConfig[]>([])
  watch(identity, async (key, _, onCleanup) => {
    models.value = []
    if (!key) return
    let current = true
    onCleanup(() => { current = false })
    try {
      const res = await fetchModelDisplayConfig('image')
      if (!current) return
      models.value = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : []
    } catch {}
  }, { immediate: true, flush: 'sync' })
  return models
}

type ImageModel = Pick<ModelDisplayConfig, 'model' | 'enabled' | 'visible' | 'capabilities'>

const nanoBananaPrompt = `/* SYSTEM: UNIVERSAL OUTPAINTING ENGINE */
/* TASK: CONTEXT-AWARE EXTENSION ONLY */
[INSTRUCTION: Analyze the pixel data at the boundary of the unmasked area. Detect style, lighting, perspective, and texture automatically. Extend the scene logically into the masked area.]
Seamlessly extend the image, high coherence, invisible transition.
1. Geometry & Perspective: Auto-detect vanishing points. Extend existing lines (walls, floors, horizons, structures) naturally into the empty space. Maintain the exact scale and proportion of the source image.
2. Texture Matching: Clone and generate adjacent textures. If the edge is concrete, extend concrete. If sky, extend sky. Match the ISO noise and film grain of the source.
3. Lighting Consistency: Calculate the light source direction and temperature from the original image. Apply consistent shadows and highlights to the new area.
4. Style Preservation: Strictly adhere to the aesthetic of the input image (whether photorealistic, anime, or artistic). Do not introduce new art styles.
/* QUALITY BOOSTERS */
Masterpiece, 8k resolution, highest fidelity, raw photo, seamless blending, perfect composition, sharp focus, hyper-detailed.
--no borders, no frames, no vignettes, no color shift, no distortion, no text, no watermarks, no altering source pixels.`

const expansionRatios = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9']

export function resolveImageExpansion(models: ImageModel[]) {
  // 支持参考图不代表能保留原图并补全扩展区域。
  const model = 'nano-banana-pro'
  const config = models.find(item => item.model === model && Number(item.enabled) === 1 && Number(item.visible) === 1)
  const caps = config?.capabilities
  if (!caps || caps.supportsRefImages === false || !(Number(caps.maxRefImages) >= 1)) return null
  const qualities = ['2K', '4K'].filter(size => Array.isArray(caps.sizes) && caps.sizes.includes(size))
  const ratios = expansionRatios.filter(ratio => !Array.isArray(caps.ratios) || caps.ratios.includes(ratio))
  if (!qualities.length || !ratios.length) return null
  return { model, prompt: nanoBananaPrompt, qualities, ratios, kmOptions: caps.channel === 'km' ? kmImageOptions(caps) : undefined }
}
