import { qwen } from '../defaults';

export default {
  scene: 'image', upstream: 'qwen-image-2.0-pro', model: 'qwen-image-2.0-pro',
  capabilities: { ...qwen, sizes: ['2K', '1K'] },
} as const;
