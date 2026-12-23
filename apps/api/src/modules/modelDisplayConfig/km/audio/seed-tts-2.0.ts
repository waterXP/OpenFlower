const voiceLabels = {
  zh_female_vv_uranus_bigtts: 'Vivi · 女声',
  zh_female_xiaohe_uranus_bigtts: '小何 · 女声',
  zh_male_ruyayichen_uranus_bigtts: '儒雅逸辰 · 男声',
  zh_male_xuanyijieshuo_uranus_bigtts: '悬疑解说 · 男声',
};

export default {
  id: -1, displayName: '豆包 Seed TTS 2.0', provider: 'Doubao',
  capabilities: {
    protocol: 'openai_speech', maxTextLength: 2000,
    voices: Object.keys(voiceLabels), voiceLabels, defaultVoice: 'zh_female_vv_uranus_bigtts',
    outputFormats: ['wav', 'mp3'], defaultFormat: 'wav',
    options: { speed: { type: 'number', label: '语速（倍）', min: 0.5, max: 2, step: 0.1, default: 1 } },
  },
};
