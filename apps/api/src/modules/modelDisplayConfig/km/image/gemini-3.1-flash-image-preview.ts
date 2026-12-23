import { geminiPreview } from '../defaults';

export default {
  scene: 'image', upstream: 'gemini-3.1-flash-image-preview', model: 'nano-banana',
  capabilities: { ...geminiPreview },
} as const;
