import { qwen } from '../defaults';

export default {
  scene: 'image', upstream: 'qwen-image-2.0', model: 'qwen-image-2.0',
  capabilities: {
    ...qwen, sizes: ['2K', '1K'], maxRefImages: 3, maxRefImageMB: 10,
    referenceImageTypes: ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'],
  },
} as const;
