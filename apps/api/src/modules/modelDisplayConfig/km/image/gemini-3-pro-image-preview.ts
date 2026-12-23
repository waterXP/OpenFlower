import { geminiPreview } from '../defaults';

export default {
  scene: 'image', upstream: 'gemini-3-pro-image-preview', model: 'nano-banana-pro',
  capabilities: { ...geminiPreview },
} as const;
