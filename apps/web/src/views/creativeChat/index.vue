<script setup lang="ts">
import { watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import CreationStudioShell from '@/components/creation/CreationStudioShell.vue'
import AgentWorkspace from './agent/AgentWorkspace.vue'
const route = useRoute()
const router = useRouter()

// Old bookmarks resolve to the single Agent entry without reloading the workspace.
watch(
  () => route.query.mode,
  (mode) => {
    if (mode === undefined) return
    const query = { ...route.query }
    delete query.mode
    void router.replace({ path: route.path, query, hash: route.hash })
  },
  { immediate: true },
)
</script>

<template>
  <CreationStudioShell title="对话创作" :show-panel="false" :show-toolbar="false">
    <template #content>
      <AgentWorkspace />
    </template>
  </CreationStudioShell>
</template>
