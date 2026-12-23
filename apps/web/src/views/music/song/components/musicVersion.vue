<script setup lang="ts">
import { inject } from 'vue'

import CreationModelSelect, { type CreationModelOption } from '@/components/creation/CreationModelSelect.vue'
import { musicFeatures } from '@/constants/musicFeatures'
import {
  musicStateDefault,
  musicStateProvideKey,
} from '../provideKeys/provideKeys'

const musicModelOptions: CreationModelOption[] = [{
  label: 'Suno v6',
  value: 'v6',
  supplierModel: 'suno_music',
  description: '高质量人声、编曲与完整歌曲生成。',
  icon: 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/dark/suno.png',
  provider: 'Suno',
}]
const musicState = inject(musicStateProvideKey, musicStateDefault)
</script>

<template>
  <section class="model-section">
    <div class="section-heading">
      <label>模型</label>
      <span v-if="musicFeatures.sunoV6">{{ musicModelOptions.length }} 个模型</span>
      <span v-else>暂未开放</span>
    </div>
    <CreationModelSelect v-model="musicState.modelVersion" :options="musicModelOptions" :disabled="!musicFeatures.sunoV6" />
  </section>
</template>

<style scoped>
.model-section { padding: 4px 0 16px; border-bottom: 1px solid rgba(255,255,255,.08); }
.section-heading { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
.section-heading label { color: #f5f5f5; font-size: 12px; font-weight: 650; letter-spacing: .04em; }
.section-heading span { color: #777; font-size: 11px; }
</style>
