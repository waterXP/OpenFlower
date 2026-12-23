import { gptImage26 } from '../defaults';

export default {
  scene: 'image', upstream: 'gpt-image-2.6-sunburst', model: 'gpt-image-2.6-sunburst',
  capabilities: { ...gptImage26 },
} as const;
