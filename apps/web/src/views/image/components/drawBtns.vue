<script setup lang="ts">
import { useAuthStore } from "@/store"
import { computed } from "vue"
defineProps<{
  relaxName: string
  fastName: string
}>()
const $emits = defineEmits(["createImg"])
const authStore = useAuthStore()
const globalConfig = computed(() => authStore.globalConfig)
</script>

<template>
  <div class="flex gap-1 items-center w-full justify-around">
    <n-button
      :bordered="false"
      type="primary"
      class="!w-[150px]"
      @click="$emit('createImg', 'relax')"
      v-if="
        Number(globalConfig.mjChannel || 0) == 2 ||
        Number(globalConfig.mjChannel || 0) == 1
      "
    >
      <div
        class="flex items-center w-[150px!important] m-auto justify-center text-[#fff]"
      >
        <div class="font-bold">{{ relaxName }}</div>
      </div>
    </n-button>
    <n-button
      :bordered="false"
      type="primary"
      class="!w-[150px]"
      @click="$emit('createImg', 'fast')"
      v-if="
        Number(globalConfig.mjChannel || 0) == 2 ||
        Number(globalConfig.mjChannel || 0) == 0
      "
    >
      <div
        class="flex items-center w-[150px!important] m-auto justify-center text-[#fff]"
      >
        <div class="font-bold">{{ fastName }}</div>
      </div>
    </n-button>
  </div>
</template>

<style scoped></style>
