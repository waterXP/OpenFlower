import { AxiosError } from 'axios'
import { setActivePinia } from 'pinia'
import { afterEach, expect, it, vi } from 'vitest'
import { fetchImagePlan } from '@/api/canvasAgent'
import { store, useAuthStore } from '@/store'
import request from '@/utils/request/axios'
import { planImageSeries } from '@/views/canvas/agent/imageSeries'

vi.mock('@/components/common', () => ({ SvgIcon: {} }))
vi.mock('@/api/mjsave', () => ({}))

const original = request.defaults.adapter
afterEach(() => {
  request.defaults.adapter = original
  localStorage.clear()
})

it.each([401, 403, 404])('propagates HTTP %i through the request wrapper without falling back', async status => {
  setActivePinia(store)
  useAuthStore().$reset()
  const message = status === 404 ? '画布不存在' : '无编辑权限'
  request.defaults.adapter = async config => {
    throw new AxiosError('denied', undefined, config, undefined, {
      status, statusText: 'denied', headers: {}, config, data: { message },
    })
  }
  const signal = new AbortController().signal
  const prompt = '生成两张海报'
  const load = () => fetchImagePlan({
    canvasId: 'test', prompt, count: 2, context: { nodes: [], edges: [], selectedNodeIds: [] },
  }, signal)
  await expect(planImageSeries(prompt, 2, load, signal)).rejects.toThrow(message)
})
