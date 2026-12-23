import { chat } from '../defaults';

export default {
  scene: 'chat', upstream: 'claude-opus-4-6', model: 'claude-opus-4-6',
  capabilities: { ...chat, maxModelTokens: 1_000_000, maxResponseTokens: 8192, isMultimodal: true,
    supportsTools: true, supportsReasoning: true, reasoningType: 'thinking', reasoningLabel: '扩展思考' },
} as const;
