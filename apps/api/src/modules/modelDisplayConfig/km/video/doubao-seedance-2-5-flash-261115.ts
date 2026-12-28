import { seedance } from '../defaults';

export default {
  scene: 'video', upstream: 'doubao-seedance-2-5-flash-261115', model: 'seedance-2.5-flash',
  displayName: 'Seedance 2.5 Flash', referenceUpload: 'none',
  capabilities: { ...seedance(30, 30, 10), resolutions: ['720p', '1080p'] },
} as const;
