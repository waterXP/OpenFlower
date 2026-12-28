<script setup lang="ts">
import { computed, ref } from 'vue'
import { NIcon, useMessage } from 'naive-ui'
import { ChatbubblesOutline, ImageOutline, MicOutline, MusicalNotesOutline, RefreshOutline, VideocamOutline } from '@vicons/ionicons5'
import { useAuthStore } from '@/store'

const auth = useAuthStore()
const message = useMessage()
const km = computed(() => auth.userInfo.km)
const refreshing = ref(false)
const categories = [
  { type: 'chat', label: '对话', icon: ChatbubblesOutline },
  { type: 'image', label: '图片', icon: ImageOutline },
  { type: 'video', label: '视频', icon: VideocamOutline },
  { type: 'audio', label: '音频', icon: MusicalNotesOutline },
  { type: 'speech', label: '语音', icon: MicOutline },
]
const groups = computed(() => categories.map(category => ({
  ...category,
  models: km.value?.models.filter(model => model.type === category.type) ?? [],
})).filter(group => group.models.length))

// Some catalog entries use the API identifier as their display name.
const labels: Record<string, string> = {
  'deepseek-flash-official': 'DeepSeek Flash',
  'deepseek-v4-pro-ga-260813': 'DeepSeek V4 Pro GA',
  'deepseek-v4-pro': 'DeepSeek V4 Pro',
  'claude-opus-4-6': 'Claude Opus 4.6',
  'kimi-k3.1-pro': 'Kimi K3.1 Pro',
  'doubao-seedream-5-0-pro-260628': 'Seedream 5.0 Pro',
  'doubao-seedream-5-0-flash-260915': 'Seedream 5.0 Flash',
  'gpt-image-2.5-sunburst': 'GPT Image 2.5 Sunburst',
  'gpt-image-2.5-flare': 'GPT Image 2.5 Flare',
  'gpt-image-2': 'GPT Image 2',
  'qwen-image-2.0': 'Qwen Image 2.0',
  'doubao-seedance-2-0-fast-260128': 'Seedance 2.0 Fast',
  'doubao-seedance-2-0-mini-260615': 'Seedance 2.0 Mini',
  'doubao-seedance-2-0-260128': 'Seedance 2.0',
  'doubao-seedance-2-5-260628': 'Seedance 2.5',
  'doubao-seedance-2-5-flash-261115': 'Seedance 2.5 Flash',
}
function displayName(model: { id: string; name: string }) {
  if (model.name && model.name !== model.id) return model.name
  return labels[model.id] || model.id
}

async function refresh() {
  if (refreshing.value) return
  refreshing.value = true
  try {
    await auth.getUserInfo()
    if (km.value && !km.value.unavailable) message.success('模型列表已刷新')
  } catch {
    message.error('刷新失败，请稍后重试')
  } finally {
    refreshing.value = false
  }
}
</script>

<template>
  <section v-if="km" class="km-catalog" aria-label="可用模型" :aria-busy="refreshing">
    <div class="km-heading">
      <h3>可用模型</h3>
      <span v-if="!km.unavailable" class="km-count">{{ km.models.length }}</span>
      <button type="button" aria-label="刷新模型列表" :disabled="refreshing" @click="refresh">
        <NIcon :size="15" :component="RefreshOutline" />
        {{ refreshing ? '刷新中' : '刷新' }}
      </button>
    </div>
    <p v-if="km.unavailable" role="status">暂时无法获取模型列表，请稍后刷新。</p>
    <p v-else-if="!groups.length" role="status">当前账号暂无可用模型。</p>
    <template v-else>
      <div class="km-groups">
        <div v-for="group in groups" :key="group.type" class="km-group">
          <h4>
            <NIcon :size="17" :component="group.icon" />
            {{ group.label }}
            <span>{{ group.models.length }}</span>
          </h4>
          <ul :aria-label="group.label">
            <li v-for="model in group.models" :key="model.id" :title="model.id">{{ displayName(model) }}</li>
          </ul>
        </div>
      </div>
      <p>画布仅显示已适配并启用的模型。</p>
    </template>
  </section>
</template>

<style scoped>
.km-catalog { container-type: inline-size; margin-top: 6px; }
.km-heading, h4, button { display: flex; align-items: center; gap: 7px; }
.km-heading { margin-bottom: 12px; }
.km-catalog:first-child .km-heading { padding-right: 34px; }
.km-catalog:first-child h3 { font-size: 18px; }
.km-catalog:first-child .km-groups { padding-block: 22px; }
.km-catalog:first-child li { font-size: 14px; line-height: 34px; }
h3, h4, p, ul { margin: 0; }
h3 { font-size: 16px; font-weight: 650; }
.km-count { padding: 1px 7px; border-radius: 8px; background: rgba(127,127,137,.14); font-size: 12px; }
button { margin-left: auto; padding: 4px 0 4px 8px; gap: 4px; font-size: 13px; cursor: pointer; }
button, .km-count, h4 span, p { color: var(--n-text-color-3, #9c9ca6); }
button:hover:not(:disabled) { color: inherit; }
button:disabled { cursor: wait; opacity: .65; }
.km-groups {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
  row-gap: 20px;
  padding: 18px 0;
  border-radius: 12px;
  background: rgba(127,127,137,.055);
}
.km-group { min-width: 0; padding: 0 20px; }
.km-group + .km-group { border-left: 1px solid rgba(127,127,137,.17); }
h4 { font-size: 14px; font-weight: 600; margin-bottom: 9px; }
h4 :deep(.n-icon) { color: #c6a659; }
h4 span { font-size: 12px; font-weight: 400; }
ul { list-style: none; padding: 0; max-height: 232px; overflow-y: auto; scrollbar-width: thin; }
li { font-size: 13px; line-height: 29px; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; opacity: .85; }
p { margin-top: 10px; font-size: 12px; line-height: 1.6; }
@container (max-width: 659px) {
  .km-catalog:first-child .km-heading { padding-right: 0; }
  .km-catalog:first-child li { line-height: 1.5; }
  .km-groups { grid-template-columns: 1fr; padding: 16px; gap: 14px; }
  .km-group { padding: 0; }
  .km-group + .km-group { padding-top: 14px; border-left: none; border-top: 1px solid rgba(127,127,137,.17); }
  li { white-space: normal; overflow-wrap: anywhere; line-height: 1.5; padding-block: 4px; }
}
</style>
