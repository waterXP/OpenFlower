import type { ModelDisplayConfig } from '@/api/modelDisplayConfig'
export type ToolName =
  | 'create_text'
  | 'create_image'
  | 'create_video'
  | 'create_music'
  | 'synthesize_speech'
  | 'transcribe_audio'
  | 'create_3d'
export type AssetKind = 'text' | 'image' | 'video' | 'audio' | 'model3d'
export interface AgentAsset {
  id: string
  audioGenerationId?: number
  audioDuration?: number
  localAudio?: boolean
  sentenceEndsMs?: number[]
  kind: AssetKind
  name: string
  url?: string
  text?: string
  cover?: string
  model?: string
  sourceStep?: string
  dataUrl?: string
}
export interface AgentModel {
  key: string
  model: string
  name: string
  tool: ToolName
  preferred?: boolean
  description?: string
  disabledReason?: string
  config?: ModelDisplayConfig
  capabilities: Record<string, any>
}
export interface AgentCall {
  id: string
  tool: ToolName
  model: string
  title: string
  prompt: string
  assetIds: string[]
  inputSteps: string[]
  parameters: Record<string, string | number | boolean>
}
export type StepState = 'planned' | 'submitting' | 'running' | 'completed' | 'failed' | 'uncertain'
export interface AgentTask {
  kind: 'image' | 'video' | 'music' | 'model3d'
  id: string
  by?: 'id' | 'message'
}
export interface AgentStep extends AgentCall {
  state: StepState
  task?: AgentTask
  outputs: AgentAsset[]
  progress?: number
  error?: string
  fingerprint?: string
  previewText?: string
}
export interface AgentPlan {
  requiresReview?: boolean
  message: string
  calls: AgentCall[]
  done: boolean
}
export type RunState =
  'planning' | 'review' | 'running' | 'paused' | 'completed' | 'failed' | 'uncertain' | 'limited' | 'cancelled'
export type SpeechImageRole = 'speaker' | 'background' | 'reference'
export interface SpeechPlan {
  audioId: string
  audioIds?: string[]
  digest: string
  maxMs: number
  ends: number[]
  previewOnly?: boolean
  preview?: AgentAsset
  previewTimingVersion?: number
  outputTimingVersion?: number
  output?: AgentAsset
}
export const REFERENCE_VOICE_MODEL = 'seed-audio-1.0'
export interface SpeechBrief {
  mode: 'original' | 'script'
  content: 'topic' | 'text'
  text: string
  speakerId?: string
  character?: string
  backgroundId?: string
  background?: string
  direction?: string
  ratio?: '16:9' | '9:16'
  duration?: string
  personalVoice?: boolean
  voice?: { model: string; id: string; name: string }
}
export interface SpeechSubmission {
  brief: SpeechBrief
  references: AgentAsset[]
}
export interface VoiceOverPlan {
  sampleId?: string
  visualPrompt?: string
  sampleDigest?: string
  draft?: AgentAsset
  previewOnly: boolean
  videoModel?: string
  roles: SpeechImageRole[]
  // Keep these separate from the video steps, which may be rebuilt for a first-clip preview.
  narration?: AgentAsset[]
}
export interface AgentRun {
  brief?: SpeechBrief
  voiceOver?: VoiceOverPlan
  speech?: SpeechPlan
  imageQuestion?: Pick<AgentAsset, 'id' | 'name' | 'url'>[]
  revision?: number
  id: string
  prompt: string
  model: string
  pinnedModel?: string
  createdAt: number
  state: RunState
  messages: string[]
  steps: AgentStep[]
  references: AgentAsset[]
  rounds: number
  review: boolean
  error?: string
}
export interface AgentSession {
  id: string
  title: string
  updatedAt: number
  runs: AgentRun[]
}
export const TOOL_LABELS: Record<ToolName, string> = {
  create_text: '文字创作',
  create_image: '图片创作',
  create_video: '视频创作',
  create_music: '音乐创作',
  synthesize_speech: '配音',
  transcribe_audio: '语音转文字',
  create_3d: '3D 创作',
}
export const TOOL_KINDS: Record<ToolName, AssetKind> = {
  create_text: 'text',
  create_image: 'image',
  create_video: 'video',
  create_music: 'audio',
  synthesize_speech: 'audio',
  transcribe_audio: 'text',
  create_3d: 'model3d',
}
export const MAX_TOOL_CALLS = 6
export const MAX_AGENT_ROUNDS = 4
