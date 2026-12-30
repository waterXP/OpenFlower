const fs = require('fs')
const path = require('path')

const root = path.resolve(__dirname, '..')
const menu = fs.readFileSync(path.join(root, 'src/views/canvas/components/overlays/CanvasContextMenus.vue'), 'utf8')
const canvas = fs.readFileSync(path.join(root, 'src/views/canvas/index.vue'), 'utf8')

if (!menu.includes("label: t('canvas.leftToolbar.audioNode'), icon: 'mdi:music-note-outline'")) {
  throw new Error('audio node menu item must use a stable music-note icon')
}

if (!canvas.includes('const canvasUploadInputRef = ref<HTMLInputElement | null>(null)')) {
  throw new Error('canvas upload must use a local hidden file input')
}

if (!canvas.includes('canvasUploadInputRef.value?.click()')) {
  throw new Error('upload menu action must directly open the file picker')
}

if (!canvas.includes('async function onCanvasUploadFileFromMenu')) {
  throw new Error('canvas upload must handle selected files directly')
}

const uploadHandler = canvas.split('async function onCanvasUploadFileFromMenu')[1].split('\n}')[0]
if (/\b(addAsset|saveSelectedNodesToAssets)\s*\(/.test(uploadHandler)) {
  throw new Error('direct canvas uploads should not add a library asset')
}

if (!uploadHandler.includes("const type = mime.startsWith('audio/') ? 'music' : mime.startsWith('video/') ? 'video' : 'image'")) {
  throw new Error('canvas upload must map audio files to existing music nodes')
}

if (!uploadHandler.includes('uploadBlobToConfiguredStorage(file, file.name ||')) {
  throw new Error('canvas upload must upload the file without saving an asset')
}

if (!uploadHandler.includes("startedCanvasId || 'unknown'")) {
  throw new Error('canvas upload must upload under the canvas active when the action started')
}

if (!uploadHandler.includes('const flowPos = screenToFlowCoordinate({ x: base.x, y: base.y })')) {
  throw new Error('canvas upload must lock the menu position before awaiting upload')
}

if (!uploadHandler.includes("if (String(currentCanvasId.value || '') !== startedCanvasId) return")) {
  throw new Error('canvas upload must not save into a different canvas after async upload')
}

if (!uploadHandler.includes('const nodeId = createNodeAt(type as any, { title, content: url }, { flowPos })')) {
  throw new Error('canvas upload must create a node at the original menu position')
}

if (!uploadHandler.includes('const patch: any = { title, content: url, isObjectUrl: false }')) {
  throw new Error('canvas upload must persist a stable uploaded URL on the node')
}

const assets = fs.readFileSync(path.join(root, 'src/views/canvas/composables/useCanvasAssets.ts'), 'utf8')
const metadata = assets.split('async function uploadedAudioMetadata(')[1]?.split('\n}')[0]
if (!uploadHandler.includes("const audioMeta = type === 'music' ? await uploadedAudioMetadata(file) : undefined")
    || !uploadHandler.includes("if (type === 'music') patch.musicGenInfo = { musicUrl: url, musicUrls: [url], ...audioMeta, time: Date.now() }")
    || !metadata?.includes('const duration = await readMediaDuration(file)')
    || !metadata.includes('const waveform = await readAudioWaveform(file, duration)')
    || !metadata.includes('return { duration, waveform, size: file.size, mimeType: file.type, name: file.name }')) {
  throw new Error('canvas upload must preserve music metadata for audio nodes')
}

if (!uploadHandler.includes("safeSendCanvasCollabEvent('node_update', { id: nodeId, patch: { data: patch } })")) {
  throw new Error('canvas upload must broadcast the stable node data to collaborators')
}

console.log('canvas context menu tests passed')
