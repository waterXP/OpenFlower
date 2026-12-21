<script setup lang="ts">
import { NModal } from 'naive-ui'
import { useAuthStore } from '@/store'
import KmLogin from '@/views/login/KmLogin.vue'

const authStore = useAuthStore()
defineProps<{ leftVideoSrc?: string; leftVideoPoster?: string }>()

function handleCloseDialog() {
  authStore.setLoginDialog(false)
}
</script>

<template>
  <NModal
    v-model:show="authStore.loginDialog"
    style="width: 95%; max-width: 900px"
    :mask-closable="true"
    :on-after-leave="handleCloseDialog"
  >
    <KmLogin modal :video="leftVideoSrc" :poster="leftVideoPoster" @close="handleCloseDialog" />
  </NModal>
</template>
