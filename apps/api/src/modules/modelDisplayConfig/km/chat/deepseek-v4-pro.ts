import { deepSeek } from '../defaults';

export default {
  scene: 'chat', upstream: 'deepseek-v4-pro', model: 'deepseek-v4-pro',
  capabilities: { ...deepSeek, isMultimodal: false },
} as const;
