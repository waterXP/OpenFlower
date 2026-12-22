import { enableAutoUnmount, flushPromises, shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { listCommentsByCanvas } from '@/api/canvasComments'
import { useCanvasCommentsStoreWithOut } from '@/stores/canvasComments'
import CommentsPanel from '@/views/canvas/components/panels/CommentsPanel.vue'

vi.mock('@/store', async () => ({ store: (await import('pinia')).createPinia() }))
vi.mock('@/api/canvasComments', () => ({ listCommentsByCanvas: vi.fn() }))
vi.mock('@/locales', () => ({ t: (key: string) => key }))

enableAutoUnmount(afterEach)
beforeEach(() => useCanvasCommentsStoreWithOut().$reset())

const thread = { id: 1, nodeId: 'pin', canvasId: 'canvas', x: 0, y: 0, resolved: false }
const comment = { id: 10, threadId: 1, author: { id: 2 }, content: '检查画布预览' }

it('keeps an empty pin out of the badge and shows the empty state until a message arrives', async () => {
  const store = useCanvasCommentsStoreWithOut()
  vi.mocked(listCommentsByCanvas).mockResolvedValueOnce({
    data: { threads: [thread], comments: [] },
  } as Awaited<ReturnType<typeof listCommentsByCanvas>>)
  const panel = shallowMount(CommentsPanel, {
    props: { show: true, canvasId: 'canvas', existingNodeIds: ['pin'] },
    global: { renderStubDefaultSlot: true },
  })
  await flushPromises()
  expect(panel.text()).toContain('canvas.commentsPanel.noComments')
  expect(store.unresolvedNodeIds.size).toBe(0)

  store.applySseEvent({ type: 'comment/item:create', payload: { comment } })
  await flushPromises()
  expect([...store.unresolvedNodeIds]).toEqual(['pin'])
  expect(panel.text()).toContain(comment.content)
  expect(panel.text()).not.toContain('canvas.commentsPanel.noComments')

  store.applySseEvent({ type: 'comment/item:delete', payload: { comment } })
  await flushPromises()
  expect(store.unresolvedNodeIds.size).toBe(0)
  expect(panel.text()).toContain('canvas.commentsPanel.noComments')
})

it('counts the same pin once and stops counting it when all populated threads are resolved', () => {
  const store = useCanvasCommentsStoreWithOut()
  store.threads = [thread, { ...thread, id: 2 }, { ...thread, id: 3 }, { ...thread, id: 4, nodeId: null }]
  store.commentsByThread = { 1: [comment], 2: [{ ...comment, id: 11, threadId: 2 }], 4: [{ ...comment, id: 12, threadId: 4 }] }
  expect(store.unresolvedNodeIds).toEqual(new Set(['pin']))
  for (const id of [1, 2]) {
    store.applySseEvent({ type: 'comment/thread:update', payload: { thread: { id, resolved: true } } })
  }
  expect(store.unresolvedNodeIds.size).toBe(0)
  expect(store.threadsWithComments.map(item => item.id)).toEqual([1, 2, 4])
})
