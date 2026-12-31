// IDs from https://docs.volcengine.com/docs/doubao-voice/tone-list-3?lang=zh
// Keep the existing four choices and their order for saved projects.
const speakers = [
  ['female_vv', 'Vivi', '日常'],
  ['female_xiaohe', '小何', '日常'],
  ['male_ruyayichen', '儒雅逸辰', '日常'],
  ['male_xuanyijieshuo', '悬疑解说', '解说'],
  ['female_zhixingnv', '知性女声', '解说'],
  ['male_cixingjieshuonan', '磁性解说男声', '解说'],
  ['female_liuchangnv', '流畅女声', '解说'],
  ['male_jieshuoxiaoming', '解说小明', '解说'],
  ['female_cancan', '知性灿灿', '解说'],
  ['male_shenyeboke', '深夜播客', '播客'],
  ['female_wenrouxiaoya', '温柔小雅', '播客'],
  ['male_yuanboxiaoshu', '渊博小叔', '播客'],
  ['female_wenjingmaomao', '文静毛毛', '播客'],
  ['male_wennuanahu', '温暖阿虎', '播客'],
  ['female_shaoergushi', '少儿故事', '故事'],
  ['male_qingcang', '擎苍', '故事'],
  ['female_wenroumama', '温柔妈妈', '故事'],
  ['male_youyoujunzi', '悠悠君子', '故事'],
  ['female_linjianvhai', '邻家女孩', '日常'],
  ['male_yangguangqingnian', '阳光青年', '日常'],
  ['female_shuangkuaisisi', '爽快思思', '日常'],
  ['male_kailangxuezhang', '开朗学长', '日常'],
  ['female_qingxinnvsheng', '清新女声', '日常'],
  ['male_linjiananhai', '邻家男孩', '日常'],
];
const voiceLabels: Record<string, string> = {};
const voiceCategories: Record<string, string> = {};
for (const [speaker, name, category] of speakers) {
  const id = `zh_${speaker}_uranus_bigtts`;
  voiceLabels[id] = name + (speaker.startsWith('female_') ? ' · 女声' : ' · 男声');
  voiceCategories[id] = category;
}

export default {
  id: -1, provider: 'Doubao',
  capabilities: {
    protocol: 'openai_speech', maxTextLength: 2000,
    voices: Object.keys(voiceLabels), voiceLabels, voiceCategories, defaultVoice: 'zh_female_vv_uranus_bigtts',
    outputFormats: ['wav', 'mp3'], defaultFormat: 'wav',
    options: { speed: { type: 'number', label: '语速（倍）', min: 0.5, max: 2, step: 0.1, default: 1 } },
  },
};
