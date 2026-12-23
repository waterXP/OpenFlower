// KM Media packages/shared/src/{image,video,text}-models. Only expose controls
// implemented by the OpenFlower gateway adapter, not the broader official API.
const image = {
  supportsStyleRef: false, supportsCharacterRef: false, supportsOmniRef: false,
  supportsFocusEdit: false, supportsInpaint: false, supportsInteractiveEdit: false,
  supportsLayerDecomposition: false, supportsTransparentBackground: false,
  supportsWatermark: false, supportsNegativePrompt: false, supportsPromptExpansion: false,
  promptOptimizationModes: [], qualities: [], outputFormats: [],
};
const ratios = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9'];

export const seedream = {
  ...image, maxRefImages: 10, ratios, sizes: ['2K', '1K', '1.5K'],
  outputFormats: ['jpeg', 'png'], supportsWatermark: true,
};
export const gptImage = {
  ...image, maxRefImages: 10, ratios, sizes: ['1K', '2K'], qualities: ['medium', 'low', 'high'],
};
export const gptImage26 = {
  ...image, maxRefImages: 1, hideRatio: true, hideSize: true,
  qualities: ['medium', 'low', 'high', 'auto'], outputFormats: ['png', 'jpeg', 'webp'],
  backgrounds: ['auto', 'opaque', 'transparent'], supportsCustomSize: true,
  supportsOutputCompression: true, supportsTransparentBackground: true, maxOutputImages: 1,
};
export const qwen = {
  ...image, maxRefImages: 0, hideRatio: true, ratios: ['1:1'],
  supportsNegativePrompt: true, supportsPromptExpansion: true, supportsWatermark: true,
};
export const geminiPreview = {
  ...image, maxRefImages: 1, ratios: ['1:1', '4:3', '16:9', '9:16'], sizes: ['2K', '4K'],
};

export function seedance(seconds: number, images: number, media: number) {
  return {
    inputSchema: 'generic-video', runtimeMode: 'seedanceModel',
    ratios: ['adaptive', '16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
    durations: Array.from({ length: seconds - 3 }, (_, i) => i + 4),
    supportsRefImages: true, maxRefImages: images, supportsRefVideo: true, maxRefVideos: media,
    supportsAudio: true, maxRefAudios: media, supportsHeadImage: true, supportsTailImage: true,
    supportsGenerateAudio: true, supportsWatermark: false, supportsDraft: false,
    supportsAutomaticDuration: false, supportsReturnLastFrame: false, supportsWebSearch: false,
    supportsAudioOnly: false, taskTypes: [], outputFormats: [], presets: [],
  };
}

// Context and reply budgets are application defaults. Keep conservative limits
// for gateways that don't publish a context window or an output limit.
export const chat = {
  maxModelTokens: 128000, maxResponseTokens: 4096, maxRounds: 12, isArbitraryMultimodal: false,
};
export const deepSeek = {
  ...chat, maxModelTokens: 1_000_000, maxResponseTokens: 8192, supportsTools: true,
  supportsReasoning: true, reasoningType: 'reasoning_effort', reasoningLabel: '深度思考',
  reasoningEfforts: ['high', 'low', 'max'],
};
