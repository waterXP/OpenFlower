import { seedream } from '../defaults';

export default {
  scene: 'image', upstream: 'doubao-seedream-5-0-flash-260915', model: 'dola-seedream-5-0-flash-260915',
  capabilities: { ...seedream, supportsTransparentBackground: true },
} as const;
