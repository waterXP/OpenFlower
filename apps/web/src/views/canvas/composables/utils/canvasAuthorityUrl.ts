type TemporaryCanvasUrlHit = {
  path: string
  value: string
}

const MEDIA_NODE_TYPES = new Set(['image', 'video', 'music', 'audio'])

export function isTemporaryCanvasUrl(value: any): boolean {
  if (typeof value !== 'string') return false
  const url = value.trim().toLowerCase()
  if (!url) return false
  return (
    url.startsWith('blob:') ||
    url.startsWith('data:') ||
    url.startsWith('local-temp:') ||
    url.startsWith('local-temp://') ||
    url.startsWith('local:') ||
    url.startsWith('file:')
  )
}

function inspectValue(value: any, path: string): TemporaryCanvasUrlHit | null {
  if (isTemporaryCanvasUrl(value)) return { path, value: String(value) }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = inspectValue(value[i], `${path}[${i}]`)
      if (hit) return hit
    }
    return null
  }
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      const hit = inspectValue(value[key], `${path}.${key}`)
      if (hit) return hit
    }
  }
  return null
}

function inspectKnownUrlFields(data: any, prefix: string): TemporaryCanvasUrlHit | null {
  if (!data || typeof data !== 'object') return null

  const directFields = ['contentImages', 'coverUrl', 'resultUrl', 'uploadedReferenceImages', 'uploadedReferenceVideos', 'uploadedReferenceAudios']
  for (const field of directFields) {
    if (field in data) {
      const hit = inspectValue(data[field], `${prefix}.${field}`)
      if (hit) return hit
    }
  }

  const imgGenInfo = data.imgGenInfo
  if (imgGenInfo && typeof imgGenInfo === 'object') {
    for (const field of ['referenceImages', 'styleReferenceImages', 'characterReferenceImages', 'omniReferenceImages']) {
      if (field in imgGenInfo) {
        const hit = inspectValue(imgGenInfo[field], `${prefix}.imgGenInfo.${field}`)
        if (hit) return hit
      }
    }
  }

  const videoGenInfo = data.videoGenInfo
  if (videoGenInfo && typeof videoGenInfo === 'object') {
    for (const field of ['headImage', 'tailImage', 'referenceImages', 'referenceVideos', 'referenceVideoMetas', 'referenceAudioUrls', 'referenceAudioMetas', 'audioUrl', 'sourceVideoUrl', 'sourceAudioUrl']) {
      if (field in videoGenInfo) {
        const hit = inspectValue(videoGenInfo[field], `${prefix}.videoGenInfo.${field}`)
        if (hit) return hit
      }
    }
  }

  if (data.musicGenInfo && typeof data.musicGenInfo === 'object') {
    for (const field of ['musicUrl', 'musicUrls']) {
      if (field in data.musicGenInfo) {
        const hit = inspectValue(data.musicGenInfo[field], `${prefix}.musicGenInfo.${field}`)
        if (hit) return hit
      }
    }
  }

  return null
}

function isMediaNodeType(type: any): boolean {
  return MEDIA_NODE_TYPES.has(String(type || '').toLowerCase())
}

export function findTemporaryCanvasUrlInCollabPayload(type: string, payload: any): TemporaryCanvasUrlHit | null {
  if (type === 'node_add') {
    const node = payload?.node || payload
    const data = node?.data
    if (!data || typeof data !== 'object') return null
    if (isMediaNodeType(node?.type)) {
      const hit = inspectValue(data.content, 'node.data.content')
      if (hit) return hit
    }
    return inspectKnownUrlFields(data, 'node.data')
  }

  if (type === 'node_update') {
    const patch = payload?.patch || {}
    const data = patch?.data
    if (!data || typeof data !== 'object') return null
    if (isMediaNodeType(payload?.nodeType || patch?.type || data?.type)) {
      const hit = inspectValue(data.content, 'patch.data.content')
      if (hit) return hit
    }
    return inspectKnownUrlFields(data, 'patch.data')
  }

  return null
}
