import { deepSeek } from '../defaults';

export default {
  scene: 'chat', upstream: 'deepseek-v4-pro-ga-260813', model: 'deepseek-v4-pro-ga-260813',
  capabilities: { ...deepSeek, isMultimodal: false },
} as const;
