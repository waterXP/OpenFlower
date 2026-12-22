import { defineStore } from 'pinia'
import { store } from '@/store'
import { listCommentThreads, listCommentsByThread, listCommentsByCanvas, createCommentThread, updateCommentThread, deleteCommentThread, createCommentItem, updateCommentItem, deleteCommentItem } from '@/api/canvasComments'

type Mention = { userId: number; username?: string; avatar?: string }
type CommentItem = { id: number | string; threadId: number | string; author: { id: number; username?: string; avatar?: string }; content: string; mentions?: Mention[]; replyToCommentId?: number | string; createdAt?: string; updatedAt?: string }
type CommentThread = { id: number | string; canvasId: string; nodeId?: string | null; x: number; y: number; resolved: boolean; createdBy?: { id: number; username?: string; avatar?: string }; commentsCount?: number; latest?: CommentItem }

export const useCanvasCommentsStore = defineStore('canvas-comments-store', {
  state: () => ({
    threads: [] as CommentThread[],
    commentsByThread: {} as Record<string, CommentItem[]>,
    loading: false,
  }),
  getters: {
    // Placing a pin creates a thread before anyone sends the first comment.
    threadsWithComments: state => state.threads.filter(thread => state.commentsByThread[thread.id]?.length),
    unresolvedNodeIds(): Set<string> {
      const ids = new Set<string>()
      for (const thread of this.threadsWithComments) {
        if (thread.nodeId && !thread.resolved) ids.add(String(thread.nodeId))
      }
      return ids
    },
  },
  actions: {
    async fetchThreads(canvasId: string) {
      this.loading = true
      try { const rsp: any = await listCommentThreads({ canvasId }); const rows = rsp?.data?.rows || rsp?.rows || rsp?.data || []; this.threads = Array.isArray(rows) ? rows : [] } finally { this.loading = false }
    },
    async fetchAll(canvasId: string) {
      this.loading = true
      try {
        const rsp: any = await listCommentsByCanvas({ canvasId })
        const data = rsp?.data || rsp
        const threads = Array.isArray(data?.threads) ? data.threads : []
        const items = Array.isArray(data?.comments) ? data.comments : []
        this.threads = threads
        const byThread: Record<string, CommentItem[]> = {}
        for (const it of items) { const tid = String(it.threadId); if (!byThread[tid]) byThread[tid] = []; byThread[tid].push(it) }
        this.commentsByThread = byThread
      } finally { this.loading = false }
    },
    async fetchThreadComments(threadId: number | string, share?: string) {
      const rsp: any = await listCommentsByThread(threadId, { share })
      const rows = rsp?.data?.rows || rsp?.rows || rsp?.data || []
      this.commentsByThread[String(threadId)] = Array.isArray(rows) ? rows : []
    },
    async createThread(canvasId: string, x: number, y: number, nodeId?: string) {
      const rsp: any = await createCommentThread({ canvasId, x, y, nodeId })
      const t: CommentThread = rsp?.data || rsp
      this.threads = [t, ...this.threads]
      return t
    },
    async updateThread(threadId: number | string, data: { resolved?: boolean; x?: number; y?: number }) {
      const rsp: any = await updateCommentThread(threadId, data)
      const saved: CommentThread = rsp?.data || rsp
      this.threads = this.threads.map(t => (String(t.id) === String(threadId) ? { ...t, ...saved } : t))
      return saved
    },
    async deleteThread(threadId: number | string) {
      await deleteCommentThread(threadId)
      this.threads = this.threads.filter(t => String(t.id) !== String(threadId))
      try { delete this.commentsByThread[String(threadId)] } catch {}
    },
    async createComment(threadId: number | string, content: string, mentions?: Mention[], replyToCommentId?: number | string) {
      const rsp: any = await createCommentItem({ threadId, content, mentions, replyToCommentId })
      const item: CommentItem = rsp?.data || rsp
      const tid = String(threadId)
      const list = this.commentsByThread[tid] || []
      const exists = list.some(x => String(x.id) === String(item.id))
      if (!exists) {
        this.commentsByThread[tid] = [...list, item]
        const idx = this.threads.findIndex(t => String(t.id) === tid)
        if (idx >= 0) { const t = { ...this.threads[idx] }; t.latest = item; t.commentsCount = (t.commentsCount || 0) + 1; this.threads.splice(idx, 1, t) }
      }
      return item
    },
    async updateComment(commentId: number | string, data: { content?: string; mentions?: Mention[] }) {
      const rsp: any = await updateCommentItem(commentId, data)
      const saved: CommentItem = rsp?.data || rsp
      for (const k of Object.keys(this.commentsByThread)) {
        const arr = this.commentsByThread[k] || []
        const idx = arr.findIndex(x => String(x.id) === String(commentId))
        if (idx >= 0) { const next = { ...arr[idx], ...saved } as any; arr.splice(idx, 1, next); this.commentsByThread[k] = arr; break }
      }
      return saved
    },
    async deleteComment(commentId: number | string) {
      await deleteCommentItem(commentId)
      for (const k of Object.keys(this.commentsByThread)) {
        const arr = this.commentsByThread[k] || []
        this.commentsByThread[k] = arr.filter(x => String(x.id) !== String(commentId))
      }
    },
    applySseEvent(evt: any) {
      const t = String(evt?.type || '')
      const p = evt?.payload || {}
      if (t === 'comment/thread:create') {
        const th: CommentThread = p?.thread
        if (!th) return
        const exists = this.threads.some(x => String(x.id) === String(th.id))
        if (!exists) this.threads = [th, ...this.threads]
      } else if (t === 'comment/thread:update') {
        const th: CommentThread = p?.thread
        if (!th) return
        this.threads = this.threads.map(x => (String(x.id) === String(th.id) ? { ...x, ...th } : x))
      } else if (t === 'comment/thread:delete') {
        const th: CommentThread = p?.thread
        if (!th) return
        this.threads = this.threads.filter(x => String(x.id) !== String(th.id))
        try { delete this.commentsByThread[String(th.id)] } catch {}
      } else if (t === 'comment/item:create') {
        const it: CommentItem = p?.comment
        if (!it) return
        const tid = String(it.threadId)
        const list = this.commentsByThread[tid] || []
        const exists = list.some(x => String(x.id) === String(it.id))
        this.commentsByThread[tid] = exists ? list : [...list, it]
        const idx = this.threads.findIndex(x => String(x.id) === tid)
        if (idx >= 0) { const th = { ...this.threads[idx] }; th.latest = it; th.commentsCount = (th.commentsCount || 0) + 1; this.threads.splice(idx, 1, th) }
      } else if (t === 'comment/item:update') {
        const it: CommentItem = p?.comment
        if (!it) return
        const tid = String(it.threadId)
        const list = this.commentsByThread[tid] || []
        const idx = list.findIndex(x => String(x.id) === String(it.id))
        if (idx >= 0) { const next = { ...list[idx], ...it } as any; list.splice(idx, 1, next); this.commentsByThread[tid] = list }
      } else if (t === 'comment/item:delete') {
        const it: CommentItem = p?.comment
        if (!it) return
        const tid = String(it.threadId)
        const list = this.commentsByThread[tid] || []
        this.commentsByThread[tid] = list.filter(x => String(x.id) !== String(it.id))
      }
    },
  }
})

export function useCanvasCommentsStoreWithOut() { return useCanvasCommentsStore(store) }
