import { seedream } from '../defaults';

export default {
  scene: 'image', upstream: 'doubao-seedream-5-0-pro-260628', model: 'dola-seedream-5-0-pro-260628',
  capabilities: { ...seedream, supportsTransparentBackground: false },
} as const;
