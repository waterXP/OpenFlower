import post from '@/utils/request'
import type { CanvasAgentAction } from '@/views/canvas/agent/canvasAgentCommands'

export interface CanvasAgentMention {
  token: string
  nodeId: string
}

export interface CanvasAgentContext {
  mentions?: CanvasAgentMention[]
  nodes: Array<{ id: string; type: string; title?: string; content?: string; position?: { x: number; y: number }; model?: string; status?: string }>
  edges: Array<{ id: string; source: string; target: string }>
  selectedNodeIds: string[]
  totalNodes?: number
  totalEdges?: number
  truncated?: boolean
  models?: { text?: string[]; image?: string[]; video?: string[]; music?: string[] }
}

export interface CanvasAgentHistoryItem {
  role: 'user' | 'assistant' | 'tool'
  content: string
}

export interface CanvasAgentTurnRequest {
  canvasId: string
  prompt: string
  model?: string
  runId?: string
  context: CanvasAgentContext
  history?: CanvasAgentHistoryItem[]
}

export interface CanvasAgentTurnResponse {
  message: string
  actions: CanvasAgentAction[]
  done: boolean
  contextInfo?: { imageCount: number; visionEnabled: boolean }
}

export async function fetchCanvasAgentTurn(data: CanvasAgentTurnRequest, signal?: AbortSignal): Promise<CanvasAgentTurnResponse> {
  const response = await post<CanvasAgentTurnResponse>({ url: '/canvas/agent/turn', data, signal })
  return response.data
}

export async function fetchImagePlan(data: CanvasAgentTurnRequest & { count: number }, signal: AbortSignal) {
  const response = await post<{ prompts: string[] }>({
    url: '/canvas/agent/image-plan', data, signal, timeout: 30000,
  })
  return response.data.prompts
}
