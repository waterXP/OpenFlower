import { deepSeek } from '../defaults';

export default {
  scene: 'chat', upstream: 'deepseek-flash-official', model: 'deepseek-flash-official',
  capabilities: { ...deepSeek, isMultimodal: true },
} as const;
