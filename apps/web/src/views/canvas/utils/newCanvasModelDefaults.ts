import { getDefaultSizeForMode } from '../composables/useCanvasImageRefs'
import { DEFAULT_TEXT_MODEL } from './textModel'

// Only initialize new nodes here. Saved nodes keep their own model and dimensions.
export function newCanvasModelDefaults(
  models: { type: string; localModel?: string }[] | undefined,
  image: { mode: string; scale: string; size: string },
  video: string,
) {
  const first = (type: string) => models?.find(model => model.type === type)?.localModel
  const mode = first('image')
  const keepVideo = models?.some(model => model.type === 'video' && model.localModel === video)
  return {
    text: first('chat') || DEFAULT_TEXT_MODEL,
    image: mode && mode !== image.mode ? { mode, scale: '1:1', size: getDefaultSizeForMode(mode) } : image,
    video: keepVideo ? video : first('video') || video,
  }
}
