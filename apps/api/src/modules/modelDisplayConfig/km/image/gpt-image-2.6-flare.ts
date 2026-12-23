import { gptImage26 } from '../defaults';

export default {
  scene: 'image', upstream: 'gpt-image-2.6-flare', model: 'gpt-image-2.6-flare',
  capabilities: { ...gptImage26 },
} as const;
