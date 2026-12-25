import { computed, nextTick, ref, useId, watch, type Ref } from 'vue'

/** Keep focus and the insertion point in the editor while navigating its listbox. */
export function useMentionMenuNavigation<T>(
  menu: Ref<HTMLElement | null>,
  options: Readonly<Ref<readonly T[]>>,
  insert: (option: T) => void,
  close: () => void,
) {
  const menuId = useId()
  const active = ref(-1)
  const activeId = computed(() => active.value < 0 ? undefined : `${menuId}-${active.value}`)

  // Do not carry an index over to a different set of search results.
  watch(() => menu.value && options.value, () => { active.value = -1 })

  function handleKey(event: KeyboardEvent) {
    const { key } = event
    if (!menu.value || event.shiftKey || !['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(key)) return false
    event.preventDefault()
    event.stopPropagation()

    const items = options.value
    if (key === 'Escape' || !items.length) {
      close()
    } else if (key === 'Enter') {
      const item = items[active.value]
      if (item === undefined) close()
      else insert(item)
    } else {
      const down = key === 'ArrowDown'
      active.value = active.value < 0
        ? (down ? 0 : items.length - 1)
        : (active.value + (down ? 1 : -1) + items.length) % items.length
      void nextTick(() => menu.value?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' }))
    }
    return true
  }

  return { menuId, active, activeId, handleKey }
}
