import { geminiPreview } from '../defaults';

export default {
  scene: 'image', upstream: 'gemini-nano-banana-2.1', model: 'gemini-nano-banana-2.1',
  capabilities: { ...geminiPreview, sizes: ['2K', '1K', '4K'],
    ratios: ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'] },
} as const;
