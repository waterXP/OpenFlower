import { computed, watch, type ComputedRef } from 'vue'
import { useAuthStore } from '@/store'
import { useFocusEdit } from './useFocusEdit'

export function usePanelFocusEdit(
  props: { activeId: string | null },
  capabilities: ComputedRef<Record<string, any>>,
  acceptsImages: () => boolean,
) {
  const auth = useAuthStore()
  const focus = useFocusEdit()
  const supportsFocusEdit = computed(() => {
    const { channel, supportsFocusEdit: supported } = capabilities.value
    if (auth.userInfo.km || channel === 'km') return supported === true && acceptsImages()
    return supported !== false && acceptsImages()
  })
  watch(supportsFocusEdit, (supported) => {
    if (!supported && focus.isPickingMode.value && focus.pickingSourceNodeId.value === props.activeId)
      focus.exitPickingMode()
  })
  return { ...focus, supportsFocusEdit }
}
