import type { CanvasAgentAction } from './canvasAgentCommands'
import { plainMentionText } from '../utils/mentionText'

// A discussion must not fall through to the image panel's ordinary single submission.
export function imageSeriesIntent(input: string, assistant = false) {
  const ordinary = { count: 0, discussionOnly: false }
  const text = input.replace(/\s+/g, '')
  const match = /(?:生成|制作|设计|绘制|画出|画|出图|做|来|给我|输出)(?:一组|一套|共|出)?([2-8二两三四五六七八])(?:张|幅|个版本)(.*)/.exec(text)
  if (!match || (assistant && !/图|海报|写真|照片|插画|壁纸|分镜|头像|封面|画作|logo/i.test(text))) return ordinary
  const prefix = text.slice(0, match.index)
  const suffix = match[2]
  const question = /请问|需要多少|多久|多长时间|多少(?:时间|秒|分钟|小时|钱|积分)|想知道|能不能|能否|是否|吗|可以么|为什么|如何|怎么|[?？]|解释|教程|费用|积分/
  const planning = /(?:只|先)(?:要|列出?|写|给我?|提供|输出|讨论|做|出)(?:一下|一份|个)?(?:方案|思路|创意|文案|计划)|等我?确认|提示词|脚本/
  const writing = /写|起草|拟定|构思|策划|润色/.test(prefix) && /文案|方案|计划|思路|创意/.test(suffix)
  // Match a pause on the action itself, not a style constraint such as “不要生成水印”.
  const postponed = /(?:不要|别|不用|无需|先不|暂不|禁止|取消)(?:再|直接|实际|马上|帮我|给我)*(?:生成|出图|生图|画图?|绘制|执行|提交)(?:图片|图像|海报|任务)?了?(?:[，,。；;！!]|$)/
  const negated = /(?:不要|不用|无需|禁止|暂不|先不|别|不需要|不想|不必|不)(?:再|直接|帮我|给我)*$/.test(prefix)
  const revised = /(?:只|改成|改为|换成|实际|最后|还是|而是|但)[^，。；]*[一二两三四五六七八九十\d]+(?:张|幅|个版本)/.test(suffix)
  if (question.test(text) || planning.test(text) || writing || postponed.test(suffix) || (negated && !revised))
    return { count: 0, discussionOnly: true }

  if (revised || /不要|不用|无需|禁止|暂不|先不|之前|上次|已经|曾经|[“「『"'‘`]/.test(prefix)) return ordinary
  if (/失败|无法|只会|如果|假如|分割|拼接|合成一|拼成一|生成一张|生成1张/.test(text)) return ordinary
  if (assistant && /分析|示例|举例|视频|文案撰写|文字节点|翻译|改写|总结/.test(text)) return ordinary
  if (/^(?:参考图|素材图|输入图)|(?:另|再|合成|拼成|改为|生成|制作|输出)[一二三四五六七八九十\d]张/.test(suffix)) return ordinary
  const count = match[1] === '两' ? 2 : Number(match[1]) || '零一二三四五六七八'.indexOf(match[1])
  return { count, discussionOnly: false }
}

export function imageSeriesCount(input: string, assistant = false) {
  return imageSeriesIntent(input, assistant).count
}

function tokens(text: string) {
  return [...new Set(text.match(/@(?:图片?|视频|音频|文本|便签|Image)\d+/g))].sort().join(',')
}

function signature(text: string) {
  return text.toLowerCase().replace(/第?[一二三四五六七八九十\d]+[张幅号]?/g, '').replace(/[\s\p{P}\p{S}]/gu, '')
}

// Reject cosmetic rewrites (e.g. a long identical prompt with a different trailing label).
function nearDuplicate(a: string, b: string) {
  if (a === b) return true
  const length = Math.min(a.length, b.length)
  if (length < 24) return false
  let prefix = 0
  while (prefix < length && a[prefix] === b[prefix]) prefix++
  let suffix = 0
  while (prefix + suffix < length && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++
  return Math.max(a.length, b.length) - prefix - suffix <= 3
}

export function validateSeries(input: string, count: number, result: unknown): string[] | undefined {
  if (!Array.isArray(result) || result.length !== count || count < 2 || count > 8) return
  const prompts: string[] = []
  const seen: string[] = []
  for (const item of result) {
    if (typeof item !== 'string' || item.length > 8000 || tokens(item) !== tokens(input) || imageSeriesCount(item)) return
    const key = signature(item)
    if (!key || seen.some(other => nearDuplicate(key, other))) return
    seen.push(key)
    prompts.push(item.trim())
  }
  return prompts
}

export async function planImageSeries(input: string, count: number, request: () => Promise<unknown>, signal: AbortSignal) {
  try {
    const result = await request()
    signal.throwIfAborted()
    return validateSeries(plainMentionText(input), count, result)
  } catch (error) {
    signal.throwIfAborted()
    const failure = error as { status?: number; code?: number | string; response?: { status?: number }; message?: string }
    const status = Number(failure?.response?.status ?? failure?.status ?? failure?.code)
    if (status === 401 || status === 403 || status === 404)
      throw error instanceof Error ? error : new Error(failure.message || (status === 404 ? '画布不存在' : '没有权限提交组图任务'))
    return undefined
  }
}

export function seriesActions(prompts: string[], runId: string, sources: string[], model?: string): CanvasAgentAction[] {
  return prompts.flatMap((prompt, i): CanvasAgentAction[] => {
    const nodeId = 'series-' + runId + '-' + i
    return [
      { id: 'create-' + i, type: 'create_node', nodeType: 'image', nodeId },
      ...sources.map((source, j) => ({ id: 'link-' + i + '-' + j, type: 'connect_nodes' as const, source, target: nodeId })),
      { id: 'generate-' + i, type: 'generate', nodeId, prompt, ...(model ? { model } : {}) },
    ]
  })
}
