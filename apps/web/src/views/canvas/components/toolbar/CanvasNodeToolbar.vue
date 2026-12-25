<script setup lang="ts">
import { useNodeId, useVueFlow } from '@vue-flow/core'
import { useElementSize } from '@vueuse/core'
import { computed, ref } from 'vue'

const id = useNodeId()
const { vueFlowRef, viewport, dimensions, getSelectedNodes } = useVueFlow()
const toolbar = ref<HTMLElement | null>(null)
const { width, height } = useElementSize(toolbar, undefined, { box: 'border-box' })

// Keep the header, left tool strip and bottom zoom controls reachable.
const insets = { top: 64, left: 66, bottom: 52 }
const margin = 8

// The toolbar lives in the unscaled Vue Flow root. Only the node bounds follow zoom.
const position = computed(() => {
  const [node] = getSelectedNodes.value
  if (getSelectedNodes.value.length !== 1 || node?.id !== id || node.hidden) return null
  if (!node.dimensions.width || !node.dimensions.height) return null

  const { zoom, x, y } = viewport.value
  const canvas = dimensions.value
  const left = x + node.computedPosition.x * zoom
  const top = y + node.computedPosition.y * zoom
  const right = left + node.dimensions.width * zoom
  const bottom = top + node.dimensions.height * zoom
  if (right <= 0 || left >= canvas.width || bottom <= insets.top || top >= canvas.height) return null

  const minLeft = insets.left + margin
  const minTop = insets.top + margin
  const maxTop = canvas.height - insets.bottom - height.value - margin
  const centered = (left + right - width.value) / 2
  // The editable node title starts 20 canvas pixels above the card.
  const above = top - 20 * zoom - margin - height.value
  const below = bottom + margin
  const target = above >= minTop || below > maxTop ? above : below
  return {
    left: `${Math.round(Math.max(minLeft, Math.min(centered, canvas.width - width.value - margin)))}px`,
    top: `${Math.round(Math.max(minTop, Math.min(target, maxTop)))}px`,
    maxWidth: `${Math.max(0, canvas.width - minLeft - margin)}px`,
  }
})
</script>

<template>
  <Teleport v-if="vueFlowRef && position" :to="vueFlowRef">
    <div
      ref="toolbar"
      class="canvas-node-toolbar nodrag nopan nowheel absolute z-50 w-max flex flex-nowrap items-center gap-1 px-2 py-1 bg-white dark:bg-[#181818] text-gray-700 dark:text-gray-200 border border-[#e5e7eb] dark:border-[#333] rounded-lg shadow-xl whitespace-nowrap animate-slide-up"
      :class="{ invisible: !width || !height }"
      :style="position"
      @mousedown.stop
      @mouseup.stop
      @click.stop
      @dblclick.stop
      @contextmenu.stop
    >
      <slot />
    </div>
  </Teleport>
</template>

<style scoped>
.canvas-node-toolbar {
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: thin;
}
.canvas-node-toolbar > :deep(*) {
  flex-shrink: 0;
}
</style>
