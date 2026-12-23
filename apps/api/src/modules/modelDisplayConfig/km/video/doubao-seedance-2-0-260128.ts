import { seedance } from '../defaults';

export default {
  scene: 'video', upstream: 'doubao-seedance-2-0-260128', model: 'seedance-2.0',
  capabilities: { ...seedance(15, 9, 1), resolutions: ['480p', '720p', '1080p', '4k'] },
} as const;
