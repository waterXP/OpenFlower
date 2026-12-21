<script setup lang="ts">
import Wallet from '@/views/userCenter/components/wallet.vue'
import { accountFeatures } from '@/constants/accountFeatures'

const props = defineProps<{
  show: boolean
}>()

const emit = defineEmits<{
  (e: 'update:show', value: boolean): void
}>()
</script>

<template>
  <n-modal
    v-if="accountFeatures.rights"
    :show="props.show"
    preset="card"
    title="我的权益"
    :mask-closable="true"
    :style="{ width: 'min(1100px, 92vw)' }"
    @update:show="(v:boolean)=>emit('update:show', v)"
  >
    <div style="max-height: 80vh; overflow: auto">
      <Wallet />
    </div>
  </n-modal>
</template>
