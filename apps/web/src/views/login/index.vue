<script setup lang="ts">
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/store'
import KmLogin from './KmLogin.vue'

const authStore = useAuthStore()
const router = useRouter()

onMounted(() => {
  if (authStore.isLogin) void router.push('/')
})
</script>

<template>
  <KmLogin />
</template>
