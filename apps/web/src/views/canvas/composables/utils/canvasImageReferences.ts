import { isSeedance20CanvasMode, isSeedance25CanvasMode } from './seedance25Canvas'

export type ReferenceUpload = {
  files: File[]
  slot: 'ref' | 'head' | 'tail' | 'video' | 'audio'
  limit: number
}

// Keep ownership separate from the generation parameters, which are rebuilt on each run.
export function orderConnectedRefs(connected: string[], savedOrder: string[], uploaded: string[] = []) {
  const live = new Set([...connected, ...(Array.isArray(uploaded) ? uploaded : [])].map(u => String(u || '').trim()).filter(Boolean))
  const saved = Array.isArray(savedOrder) ? savedOrder.map(u => String(u || '').trim()).filter(u => live.has(u)) : []
  return [...new Set([...saved, ...live])]
}

type GenerationInfo = {
  mode?: string
  referenceImages?: string[]
  headImage?: string | null
  tailImage?: string | null
  videoInputType?: string
  [key: string]: unknown
}
type ReferenceNodeData = {
  uploadedReferenceImages?: string[]
  imgGenInfo?: GenerationInfo
  videoGenInfo?: GenerationInfo
}

export function uploadedReferenceUrl(value: string) {
  const result = String(value || '').trim()
  const url = result.startsWith('/service_file/') ? new URL(result, location.origin).href : result
  if (!/^https?:\/\//i.test(url)) throw new Error('上传未返回有效的素材地址')
  return url
}

export function isReferenceImageFile(type: string, name = '') {
  return type.startsWith('image/') || (!type && /\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(name))
}

export async function uploadReferenceFiles(files: File[], remaining: number, upload: (file: File) => Promise<string>) {
  if (!files.length || files.some(file => !isReferenceImageFile(file.type, file.name))) throw new Error('请选择图片文件')
  if (files.length > remaining) throw new Error(`当前还可上传 ${Math.max(0, remaining)} 张图片，请重新选择`)
  const urls: string[] = []
  for (const file of files) {
    urls.push(uploadedReferenceUrl(await upload(file)))
  }
  return [...new Set(urls)]
}

export function referenceUploadPatch(
  kind: 'image' | 'video', data: ReferenceNodeData, slot: 'ref' | 'head' | 'tail', urls: string[], limit: number,
) {
  const key = kind === 'image' ? 'imgGenInfo' : 'videoGenInfo'
  const info = { ...data[key] }
  if (slot === 'ref') {
    const refs = [...new Set([...(info.referenceImages || []), ...urls])]
    if (refs.length > limit) throw new Error(`当前模型最多支持 ${limit} 张参考图`)
    info.referenceImages = refs
  } else {
    const field = slot === 'head' ? 'headImage' : 'tailImage'
    if (info[field]) throw new Error('该帧已有图片，请先移除')
    info[field] = urls[0]
    info.videoInputType = 'head-tail'
  }
  const uploadedReferenceImages = [...new Set([...(data.uploadedReferenceImages || []), ...urls])]
  return kind === 'image'
    ? { uploadedReferenceImages, imgGenInfo: info }
    : { uploadedReferenceImages, videoGenInfo: info }
}

export function removeUploadedImage(data: ReferenceNodeData, url: string) {
  return (data.uploadedReferenceImages || []).filter(item => item !== url)
}

export function restoreVideoImages(connected: string[], data: ReferenceNodeData, inputType = data.videoGenInfo?.videoInputType) {
  const info = data.videoGenInfo || {}
  const saved = [info.headImage || '', info.tailImage || '', ...(info.referenceImages || [])]
  const all = orderConnectedRefs(connected, saved, data.uploadedReferenceImages)
  if (inputType !== 'head-tail') return { headImage: null, tailImage: null, referenceImages: all }

  // Only assign by order when switching modes. Reopening a tail-only node must leave its head empty.
  const switching = info.videoInputType !== 'head-tail'
  const headImage = switching ? all[0] || null : info.headImage && all.includes(info.headImage) ? info.headImage : null
  const tailImage = switching ? all[1] || null : info.tailImage && all.includes(info.tailImage) ? info.tailImage : null
  const referenceImages = isSeedance25CanvasMode(info.mode) || isSeedance20CanvasMode(info.mode) ? [] : all.filter(u => u !== headImage && u !== tailImage)
  return { headImage, tailImage, referenceImages }
}

// Reference lists wrap. Pick the nearest thumbnail on both axes and ignore the upload button.
export function getReferenceDropIndex(container: HTMLElement | null, x: number, y: number) {
  let nearest = -1
  let minDistance = Infinity
  container?.querySelectorAll<HTMLElement>('[data-ref-sort-item="true"]').forEach((item, index) => {
    const rect = item.getBoundingClientRect()
    const distance = Math.hypot(rect.left + rect.width / 2 - x, rect.top + rect.height / 2 - y)
    if (distance < minDistance) {
      nearest = index
      minDistance = distance
    }
  })
  return nearest
}
