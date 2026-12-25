import { computed, onScopeDispose, ref, shallowRef } from 'vue'

export function useCreationSubmit<Action extends string>() {
  const submitting = shallowRef<Action>()
  const submitError = ref('')
  const justSubmitted = ref(false)
  const submitDisabled = computed(() => !!submitting.value || justSubmitted.value)
  let timer: ReturnType<typeof setTimeout> | undefined

  // A fast queue acknowledgement can arrive between the clicks of a double click.
  function markAccepted() {
    justSubmitted.value = true
    clearTimeout(timer)
    timer = setTimeout(() => { justSubmitted.value = false }, 600)
  }
  onScopeDispose(() => clearTimeout(timer))

  async function submit(action: Action, create: () => Promise<unknown>, failureMessage: string) {
    if (submitDisabled.value) return
    submitting.value = action
    submitError.value = ''
    try {
      await create()
    } catch (error) {
      submitError.value = error instanceof Error && error.message ? error.message : failureMessage
    } finally {
      submitting.value = undefined
    }
  }

  return { submitting, submitDisabled, submitError, submit, markAccepted }
}
