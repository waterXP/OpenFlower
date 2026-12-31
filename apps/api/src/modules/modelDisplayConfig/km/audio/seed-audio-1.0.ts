// Per-request reference conditioning. This does not enroll a persistent voice.
export default {
  id: -3, provider: 'Doubao',
  capabilities: {
    protocol: 'openai_speech', voiceSource: 'reference', voiceLifecycle: 'generation',
    supportsReferenceAudio: true, maxReferenceDuration: 30, maxUploadMB: 2,
    inputFormats: ['wav'], outputFormats: ['wav'], defaultFormat: 'wav', maxTextLength: 400,
  },
};
