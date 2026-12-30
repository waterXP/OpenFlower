<script setup lang="ts">
import { ref } from 'vue'
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import type { AgentRun, SpeechImageRole } from './types'
import { validImageRoles } from './speechVideo'

defineProps<{ images: NonNullable<AgentRun['imageQuestion']>; busy: boolean }>()
defineEmits<{ confirm: [roles: SpeechImageRole[]]; cancel: [] }>()
const roles = ref<SpeechImageRole[]>([])
const choices = { speaker: '讲者', background: '背景', reference: '风格参考' } as const
</script>

<template>
  <div class="ca-image-roles">
    <div v-for="(image, i) in images" :key="image.id" class="ca-image-role">
      <img :src="previewMediaUrl(image.url)" :alt="image.name" />
      <div>
        <strong>图{{ i + 1 }}</strong>
        <div class="ca-role-options" role="group" :aria-label="`图${i + 1}的用途`">
          <button v-for="(title, key) in choices" :key="key" :disabled="busy" :aria-pressed="roles[i] === key"
            @click="roles[i] = key">{{ title }}</button>
        </div>
      </div>
    </div>
  </div>
  <div class="ca-run-actions">
    <button class="ca-primary" :disabled="busy || !validImageRoles(roles, images.length)" @click="$emit('confirm', [...roles])">确认用途，查看方案</button>
    <button :disabled="busy" @click="$emit('cancel')">重新描述</button>
  </div>
  <p class="ca-run-note">确认用途后先查看制作方案，暂不生成视频。</p>
</template>

<style scoped>
.ca-image-roles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 276px), 1fr));
  gap: 10px;
}
.ca-image-role {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px;
  border: 1px solid var(--cc-line);
  background: var(--cc-surface);
  border-radius: 12px;
  font-size: 13px;
}
.ca-image-role img {
  width: 68px;
  height: 76px;
  object-fit: contain;
  border-radius: 8px;
  background: var(--cc-bg);
}
.ca-role-options {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
  margin-top: 8px;
}
.ca-role-options button {
  border: 1px solid var(--cc-line);
  border-radius: 7px;
  padding: 6px 9px;
  font-size: 12px;
}
.ca-role-options button:hover:not(:disabled) {
  border-color: var(--cc-accent);
}
.ca-role-options button[aria-pressed='true'] {
  color: var(--cc-bg);
  background: var(--cc-accent);
}
</style>
