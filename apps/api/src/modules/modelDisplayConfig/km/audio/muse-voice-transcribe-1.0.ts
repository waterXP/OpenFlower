export default {
  id: -2, provider: 'Meta',
  capabilities: {
    protocol: 'openai_transcription', inputFormats: ['wav', 'mp3', 'm4a', 'flac', 'ogg', 'webm'],
    supportsAudioUrl: false, maxUploadMB: 24, maxDuration: 480, convertToMonoWav: true,
  },
};
