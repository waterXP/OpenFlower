import { computed, shallowRef, watch } from 'vue'
import { parseGenerationEvent, type GenerationUpdate } from '../generation'
import { agentFetch } from './api'
import { readEvents } from './tools'
import type { AgentRun, AgentStep } from './types'

interface Notice {
  title: string
  detail: string
  step?: AgentStep
  label?: string
  status?: 'failed' | 'completed'
}

function interruption(run: AgentRun, update?: GenerationUpdate): Notice | undefined {
  if (!run.speech || !['paused', 'failed', 'uncertain'].includes(run.state)) return
  const videos = run.steps.filter(step => step.tool === 'create_video')
  const step = (run.speech.previewOnly ? videos.slice(0, 1) : run.steps).find(item => item.state !== 'completed')
  if (!step) return {
    title: run.speech.previewOnly ? '首段预览合成已中断' : '合成已中断',
    detail: '继续时会复用已有片段，无需重新生成视频。',
  }
  const name = step.tool === 'create_video' ? `第 ${videos.indexOf(step) + 1} 段` : '语音识别'
  if (step.state === 'uncertain' || run.state === 'uncertain')
    return { step, label: '待核对', title: name + '提交结果待核对', detail: '上次提交未收到确认。请先核对生成记录，避免重复计费。' }
  if (update?.status === 'failed') {
    const restart = /系统重启/.test(update.error || '')
    return {
      step, status: 'failed', label: '本地失败', title: '本地记录显示' + name + '失败',
      detail: restart ? '服务重启中断了进度跟踪。点击继续会查询原任务，不会重复提交这一段。'
        : update?.error || '请先核对生成记录，后续步骤已停止。',
    }
  }
  if (run.state === 'failed' || step.state === 'failed')
    return { step, status: 'failed', label: '生成失败', title: name + '生成失败', detail: step.error || run.error || '后续步骤已停止，请检查本段的生成记录。' }
  if (step.state === 'planned')
    return { step, label: '未提交', title: '制作已暂停，' + name + '尚未提交', detail: '点击继续后从这里开始，已完成的步骤会保留。' }
  if (update?.status === 'completed')
    return { step, status: 'completed', label: '已生成', title: name + '已生成，制作已暂停', detail: '点击继续会复用原片，再执行后续步骤。' }
  if (update?.status === 'disconnected' && update.error)
    return { step, label: '待核对', title: name + '结果待核对', detail: update.error }
  if (update?.status === 'running' || update?.status === 'queued')
    return { step, label: '已提交', title: name + '已提交，后续制作已暂停', detail: '点击继续后会跟踪原任务，成功后再执行后续步骤。' }
  return { step, label: '待核对', title: '上次制作中断，' + name + '结果待核对', detail: '点击继续会先查询原任务，不会重复提交这一段。' }
}

// Restoring the page pauses execution but keeps task IDs for explicit resume. Only
// read one progress event here. Never advance the plan or persist a snapshot.
export function useSpeechNotices(runs: () => AgentRun[], token: () => string, runningId: () => string) {
  const snapshot = shallowRef<{ step: AgentStep; update: GenerationUpdate }>()
  const pausedStep = computed(() => {
    const run = runs().find(item => item.speech && item.state === 'paused' && item.id !== runningId())
    return run?.steps.find(step => step.state === 'running' && step.task?.kind === 'video')
  })
  watch([pausedStep, token], async ([step, key], _, cleanup) => {
    snapshot.value = undefined
    if (!step?.task?.id || !key) return
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 10000)
    cleanup(() => controller.abort())
    try {
      const response = await agentFetch('/luma_video/stream/' + encodeURIComponent(step.task.id), key, { signal: controller.signal })
      await readEvents(response, controller.signal, event => {
        if (String(event.id ?? event.data?.id) !== String(step.task?.id)) return false
        const update = parseGenerationEvent('video', event)
        if (!update || !(event.state || event.data?.state)) return false
        if (!controller.signal.aborted) snapshot.value = { step, update }
        return true
      })
    } catch {
      // A disconnected progress stream says nothing about the provider's result.
    } finally {
      clearTimeout(timer)
    }
  }, { immediate: true })
  return computed(() => {
    const notices: Record<string, Notice> = {}
    for (const run of runs()) {
      if (run.id === runningId()) continue
      const current = snapshot.value
      const notice = interruption(run, current && run.steps.includes(current.step) ? current.update : undefined)
      if (notice) notices[run.id] = notice
    }
    return notices
  })
}

// Only the tab actually executing this run may show a live indicator.
// Synchronous narration stays in "submitting" until the audio comes back.
export function useSpeechProgress(current: () => AgentRun | undefined) {
  const activity = computed(() => {
    const run = current()
    if (!run || run.state !== 'running' || (!run.voiceOver && !run.speech && run.steps[0]?.id !== 'speech-speaker')) return
    const step = run.steps.find(s => s.state !== 'completed')
    const phase = step?.tool
    const sameKind = run.steps.filter(s => s.tool === phase)
    const index = step ? sameKind.indexOf(step) + 1 : 0
    const count = sameKind.length
    let label: string
    if (run.error?.startsWith('正在暂停')) label = '正在暂停后续步骤'
    else if (phase === 'synthesize_speech') label = count === 1 ? '正在合成配音' : '正在合成第 ' + index + ' 段配音'
    else if (phase === 'create_text') label = '正在撰写口播稿'
    else if (phase === 'create_image') label = '正在生成出镜角色'
    else if (phase === 'transcribe_audio') label = '正在识别语句并调整切点'
    else if (phase === 'create_video') label = run.speech?.previewOnly ? '正在生成首段预览' : count === 1 ? '正在生成口播视频' : '正在生成第 ' + index + ' 段视频'
    else if (run.speech) label = run.speech.previewOnly ? '正在校准首段音画' : '正在校准音画并合成视频'
    else label = '正在整理口播素材'
    return { run, step, label, count, index }
  })
  const elapsed = shallowRef('00:00')
  watch(() => activity.value?.step || activity.value?.run, (active, _, cleanup) => {
    if (!active) return
    const start = Date.now()
    elapsed.value = '00:00'
    const timer = setInterval(() => {
      const seconds = Math.floor((Date.now() - start) / 1000)
      elapsed.value = [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':')
    }, 1000)
    cleanup(() => clearInterval(timer))
  })
  return { activity, elapsed }
}
