import { gptImage } from '../defaults';

export default {
  scene: 'image', upstream: 'gpt-image-2.5-sunburst', model: 'gpt-image-2.5-sunburst',
  capabilities: { ...gptImage, outputFormats: ['png', 'jpeg', 'webp'] },
} as const;
