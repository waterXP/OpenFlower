import { seedance } from '../defaults';

export default {
  scene: 'video', upstream: 'doubao-seedance-2-5-260628', model: 'seedance-2.5',
  capabilities: { ...seedance(30, 30, 10), resolutions: ['720p', '1080p'] },
} as const;
