import { gptImage } from '../defaults';

export default {
  scene: 'image', upstream: 'gpt-image-2', model: 'gpt-image-2',
  capabilities: { ...gptImage, outputFormats: [] },
} as const;
