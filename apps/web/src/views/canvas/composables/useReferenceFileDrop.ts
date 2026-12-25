import { useTimeout } from '@vueuse/core'
import { computed, ref } from 'vue'
import { isReferenceImageFile, type ReferenceUpload } from './utils/canvasImageReferences'

type Slot = ReferenceUpload['slot']
export type ReferenceDropTarget = { slot: Slot; limit: number; count: number }
const labels = { ref: '参考图', head: '首帧', tail: '尾帧', video: '参考视频', audio: '参考音频' }

function fileKind(type: string, name = '') {
  if (isReferenceImageFile(type, name)) return 'image'
  if (type.startsWith('audio/') || (!type && /\.(mp3|wav)$/i.test(name))) return 'audio'
  if (type.startsWith('video/') || (!type && /\.(mp4|mov)$/i.test(name))) return 'video'
  return type || name ? 'unsupported' : ''
}

export function useReferenceFileDrop(
  targets: (event: DragEvent) => ReferenceDropTarget[],
  upload: (selection: ReferenceUpload) => void,
) {
  // Finder can cancel a drag without sending dragleave.
  const { isPending, start, stop } = useTimeout(1500, { controls: true, immediate: false })
  const hint = ref('')
  const draggingRefFiles = computed(() => isPending.value && hint.value)

  function onReferenceFileDrag(event: DragEvent) {
    const transfer = event.dataTransfer
    if (!transfer) return
    const items = Array.from(transfer.items || []).filter(item => item.kind === 'file')
    const files = Array.from(transfer.files || [])
    if (!transfer.types?.includes('Files') && !items.length && !files.length) return
    // Handle external files before individual slots, the prompt editor or the canvas can consume them.
    event.preventDefault()
    event.stopPropagation()
    const available = targets(event).filter(target => target.count < target.limit)
    const kinds = new Set(files.length
      ? files.map(file => fileKind(file.type, file.name))
      : items.map(item => fileKind(item.type)).filter(Boolean))
    const [kind] = kinds
    const target = available.find(({ slot }) => (slot === 'audio' || slot === 'video' ? slot : 'image') === kind)
    if (event.type === 'drop') {
      stop()
      if (kinds.size > 1 && available.length) {
        window.$message?.warning('请分别拖入图片、视频或音频')
      } else if (target && files.length) {
        upload({ files, slot: target.slot, limit: target.limit })
      } else if (files.length && available.length) {
        window.$message?.warning('当前无法添加这类素材，请检查文件类型和剩余数量')
      }
      return
    }
    // Some browsers hide file types until drop. Only show a generic hint in that case.
    if (!available.length || (kind && !target)) {
      transfer.dropEffect = 'none'
      stop()
      return
    }
    transfer.dropEffect = 'copy'
    hint.value = kinds.size > 1 ? '请分别拖入图片、视频或音频'
      : '松开即可添加' + (target ? labels[target.slot] : available.length === 1 ? labels[available[0].slot] : '参考素材')
    start()
  }

  function onReferenceDragLeave(event: DragEvent) {
    if (event.relatedTarget instanceof Node && (event.currentTarget as HTMLElement).contains(event.relatedTarget)) return
    stop()
  }

  return { draggingRefFiles, onReferenceFileDrag, onReferenceDragLeave }
}
