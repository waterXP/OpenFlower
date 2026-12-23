import { chat } from '../defaults';

export default {
  scene: 'chat', upstream: 'kimi-k3.1-pro', model: 'kimi-k3.1-pro',
  capabilities: { ...chat, isMultimodal: true, supportsTools: true, supportsReasoning: false, reasoningType: 'none' },
} as const;
