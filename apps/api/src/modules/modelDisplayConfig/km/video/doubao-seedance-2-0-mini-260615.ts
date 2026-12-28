import { seedance } from '../defaults';

export default {
  scene: 'video', upstream: 'doubao-seedance-2-0-mini-260615', model: 'seedance-2.0-mini',
  displayName: 'Seedance 2.0 Mini', referenceUpload: 'all',
  capabilities: { ...seedance(15, 9, 1), resolutions: ['480p', '720p'] },
} as const;
