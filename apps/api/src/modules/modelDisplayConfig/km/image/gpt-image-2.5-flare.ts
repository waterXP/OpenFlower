import { gptImage } from '../defaults';

export default {
  scene: 'image', upstream: 'gpt-image-2.5-flare', model: 'gpt-image-2.5-flare',
  capabilities: { ...gptImage, outputFormats: ['png', 'jpeg', 'webp'] },
} as const;
