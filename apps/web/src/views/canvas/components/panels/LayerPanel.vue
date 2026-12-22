<script setup lang="ts">
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { ref, watch } from 'vue'
import { VueDraggableNext } from 'vue-draggable-next'
import {
  ImageOutline,
  VideocamOutline,
  DocumentTextOutline,
  FolderOutline,
  AlbumsOutline,
  ChatbubbleEllipsesOutline,
  MusicalNotesOutline,
  EyeOutline,
  EyeOffOutline,
  LayersOutline,
  CloseOutline,
  PlayOutline,
} from '@vicons/ionicons5'

const props = defineProps<{
  show: boolean
  nodes: any[]
}>()

const emit = defineEmits<{
  (e: 'update:show', val: boolean): void
  (e: 'select', id: string): void
  (e: 'toggle-visibility', id: string, hidden: boolean): void
  (e: 'reorder', orderedIds: string[]): void
  (e: 'hover', id: string | null): void
}>()

const list = ref<any[]>([])

const typeIconMap: Record<string, any> = {
  image: ImageOutline,
  video: VideocamOutline,
  text: DocumentTextOutline,
  group: FolderOutline,
  note: AlbumsOutline,
  comment: ChatbubbleEllipsesOutline,
  music: MusicalNotesOutline,
}

const typeLabelMap: Record<string, string> = {
  image: '图片',
  video: '视频',
  text: '文本',
  group: '组合',
  note: '便签',
  comment: '评论',
  music: '音乐',
}

/** Strip HTML tags to extract plain text */
function stripHtml(html: string): string {
  if (!html) return ''
  return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Get a display label for the node */
function getDisplayLabel(n: any): string {
  const type = String(n.type || '')
  const data = n.data || {}

  // For text/note nodes: show partial content text
  if (type === 'text' || type === 'note') {
    const content = data.content || data.text || data.title || ''
    const plain = stripHtml(content)
    if (plain) return plain.length > 30 ? plain.slice(0, 30) + '…' : plain
  }

  // Use title if available
  if (data.title) return data.title

  return typeLabelMap[type] || 'Node'
}

/** Get a thumbnail URL for the node */
function getThumbUrl(n: any): string {
  const data = n.data || {}
  const type = String(n.type || '')
  // Video nodes: use coverUrl (the frame thumbnail)
  if (type === 'video') {
    return String(data.coverUrl || data.cover_url || '').trim()
  }
  // Image nodes: use content (the image URL) or url
  if (type === 'image') {
    return String(data.content || data.url || '').trim()
  }
  return ''
}

watch(() => props.nodes, (newNodes) => {
  const items = (newNodes || []).map(n => {
    const type = String(n.type || '')
    const thumbUrl = getThumbUrl(n)
    return {
      id: String(n.id || ''),
      type,
      label: getDisplayLabel(n),
      thumbUrl: thumbUrl && /^(https?:|data:|blob:)/i.test(thumbUrl) ? thumbUrl : '',
      hidden: !!(n.data?.ui?.isHidden),
      selected: !!n.selected,
      zIndex: Number(n.style?.zIndex ?? n.zIndex ?? 0),
    }
  })
  items.sort((a, b) => {
    if (a.type === 'group' && b.type !== 'group') return 1
    if (b.type === 'group' && a.type !== 'group') return -1
    return b.zIndex - a.zIndex
  })
  list.value = items
}, { immediate: true, deep: true })

function onSort() {
  const nonGroup = list.value.filter(i => i.type !== 'group')
  const groups = list.value.filter(i => i.type === 'group')
  emit('reorder', [...nonGroup, ...groups].map(i => i.id))
}

function handleSelect(item: any) { emit('select', item.id) }
function handleToggleVisibility(item: any, e: MouseEvent) { e.stopPropagation(); emit('toggle-visibility', item.id, !item.hidden) }
function handleHover(id: string | null) { emit('hover', id) }
</script>

<template>
  <Transition name="layer-slide">
    <div v-if="show" class="layer-panel">
      <!-- Header -->
      <div class="layer-header">
        <div class="layer-header-title">
          <n-icon size="16" color="#888"><LayersOutline /></n-icon>
          <span>图层</span>
        </div>
        <n-button quaternary circle size="tiny" @click="emit('update:show', false)">
          <n-icon size="16"><CloseOutline /></n-icon>
        </n-button>
      </div>

      <!-- List -->
      <div class="layer-list">
        <VueDraggableNext
          v-model="list"
          item-key="id"
          handle=".layer-row"
          ghost-class="layer-ghost"
          :animation="180"
          @end="onSort"
        >
          <div
            v-for="item in list"
            :key="item.id"
            class="layer-row"
            :class="{ 'layer-row--active': item.selected, 'layer-row--dim': item.hidden }"
            @click="handleSelect(item)"
            @mouseenter="handleHover(item.id)"
            @mouseleave="handleHover(null)"
          >
            <!-- Thumbnail area -->
            <div class="layer-thumb" :class="{ 'layer-thumb--media': !!item.thumbUrl }">
              <!-- Image/Video thumbnail -->
              <template v-if="item.thumbUrl">
                <img :src="previewMediaUrl(item.thumbUrl)" class="layer-thumb-img" />
                <div v-if="item.type === 'video'" class="layer-thumb-play">
                  <n-icon size="12" color="#fff"><PlayOutline /></n-icon>
                </div>
              </template>
              <!-- Text type: show "T" icon -->
              <template v-else-if="item.type === 'text' || item.type === 'note'">
                <span class="layer-thumb-letter">T</span>
              </template>
              <!-- Other types -->
              <template v-else>
                <n-icon size="14" color="#999">
                  <component :is="typeIconMap[item.type] || DocumentTextOutline" />
                </n-icon>
              </template>
            </div>

            <!-- Label -->
            <div class="layer-label">
              {{ item.label }}
            </div>

            <!-- Action buttons (hover) -->
            <div class="layer-actions" :class="{ 'layer-actions--show': item.hidden }">
              <span class="layer-action-btn" @click="(e: MouseEvent) => handleToggleVisibility(item, e)">
                <n-icon size="13" :color="item.hidden ? '#bbb' : '#888'">
                  <EyeOffOutline v-if="item.hidden" />
                  <EyeOutline v-else />
                </n-icon>
              </span>
            </div>
          </div>
        </VueDraggableNext>

        <div v-if="!list.length" class="layer-empty">暂无图层</div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
/* Panel: positioned to the right of the left toolbar */
.layer-panel {
  position: absolute;
  left: 60px; /* right side of the 48px-wide toolbar + gap */
  top: 50%;
  transform: translateY(-50%);
  width: 220px;
  max-height: 70vh;
  display: flex;
  flex-direction: column;
  background: rgba(255,255,255,0.95);
  backdrop-filter: blur(16px);
  border: 1px solid rgba(0,0,0,0.06);
  border-radius: 14px;
  box-shadow: 0 6px 24px rgba(0,0,0,0.10);
  z-index: 10000;
  overflow: hidden;
}
.dark .layer-panel {
  background: rgba(20,20,20,0.95);
  border-color: rgba(255,255,255,0.06);
  box-shadow: 0 6px 24px rgba(0,0,0,0.35);
}

/* Header */
.layer-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border-bottom: 1px solid rgba(0,0,0,0.05);
}
.dark .layer-header { border-color: rgba(255,255,255,0.05); }
.layer-header-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: #333;
}
.dark .layer-header-title { color: #ddd; }

/* Scrollable list */
.layer-list {
  flex: 1;
  overflow-y: auto;
  max-height: calc(70vh - 42px);
  padding: 6px;
}

/* Row */
.layer-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 6px;
  border-radius: 8px;
  cursor: grab;
  transition: background 0.12s;
  border: 1px solid transparent;
  min-height: 40px;
}
.layer-row:hover { background: rgba(0,0,0,0.03); }
.dark .layer-row:hover { background: rgba(255,255,255,0.04); }
.layer-row--active {
  background: rgba(59,130,246,0.08) !important;
  border-color: rgba(59,130,246,0.2);
}
.dark .layer-row--active {
  background: rgba(59,130,246,0.14) !important;
  border-color: rgba(59,130,246,0.25);
}
.layer-row--dim { opacity: 0.5; }
.layer-ghost { opacity: 0.35; }

/* Thumbnail */
.layer-thumb {
  width: 36px;
  height: 36px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  background: rgba(0,0,0,0.04);
  overflow: hidden;
  position: relative;
}
.dark .layer-thumb { background: rgba(255,255,255,0.06); }
.layer-thumb--media {
  background: #000;
}
.layer-thumb-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.layer-thumb-play {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0,0,0,0.3);
  border-radius: 6px;
}
.layer-thumb-letter {
  font-size: 16px;
  font-weight: 700;
  color: #999;
  font-family: serif;
}
.dark .layer-thumb-letter { color: #666; }

/* Label */
.layer-label {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: #444;
  line-height: 1.4;
  user-select: none;
}
.dark .layer-label { color: #bbb; }

.layer-row--active .layer-label { font-weight: 500; }

/* Actions */
.layer-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  opacity: 0;
  transition: opacity 0.12s;
  flex-shrink: 0;
}
.layer-row:hover .layer-actions,
.layer-actions--show { opacity: 1; }
.layer-action-btn {
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 4px;
  transition: background 0.1s;
}
.layer-action-btn:hover { background: rgba(0,0,0,0.06); }
.dark .layer-action-btn:hover { background: rgba(255,255,255,0.08); }

/* Empty */
.layer-empty {
  padding: 24px 0;
  text-align: center;
  color: #aaa;
  font-size: 12px;
}

/* Transition */
.layer-slide-enter-active,
.layer-slide-leave-active {
  transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}
.layer-slide-enter-from,
.layer-slide-leave-to {
  transform: translateY(-50%) translateX(-12px);
  opacity: 0;
}
</style>
