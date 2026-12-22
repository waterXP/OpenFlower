import { BadRequestException, BadGatewayException } from '@nestjs/common';
import { kmAudioModes, kmProfile, KmScope, localModel } from '../auth/km-models';
import type { AudioModelEntity } from './audioModel.entity';
import { AudioProviderResult, parseAudioData } from './audioProvider.client';

const voiceLabels = {
  zh_female_vv_uranus_bigtts: 'Vivi · 女声',
  zh_female_xiaohe_uranus_bigtts: '小何 · 女声',
  zh_male_ruyayichen_uranus_bigtts: '儒雅逸辰 · 男声',
  zh_male_xuanyijieshuo_uranus_bigtts: '悬疑解说 · 男声',
};

const descriptors = {
  tts: {
    id: -1, displayName: '豆包 Seed TTS 2.0', provider: 'Doubao',
    capabilities: {
      protocol: 'openai_speech', maxTextLength: 2000,
      voices: Object.keys(voiceLabels), voiceLabels, defaultVoice: 'zh_female_vv_uranus_bigtts',
      outputFormats: ['wav', 'mp3'], defaultFormat: 'wav',
      options: { speed: { type: 'number', label: '语速（倍）', min: 0.5, max: 2, step: 0.1, default: 1 } },
    },
  },
  asr: {
    id: -2, displayName: 'Muse Voice Transcribe 1.0', provider: 'Meta',
    capabilities: {
      protocol: 'openai_transcription', inputFormats: ['wav', 'mp3', 'm4a', 'flac', 'ogg', 'webm'],
      supportsAudioUrl: false, maxUploadMB: 24, maxDuration: 480, convertToMonoWav: true,
    },
  },
};

// Only presentation and availability can be overridden locally. KM owns the protocol and billing.
export async function kmAudioCatalog(scope: KmScope, overrides: AudioModelEntity[], mode?: string) {
  const { models } = await kmProfile(scope);
  const seen = new Set<string>();
  return models.flatMap(entry => {
    if (entry.type !== 'audio' && entry.type !== 'speech') return [];
    const model = localModel(entry);
    if (!model) return [];
    const kind = kmAudioModes.get(model);
    if (!kind || (mode && kind !== mode) || seen.has(model)) return [];
    seen.add(model);
    const row = overrides.find(item => item.model === model && item.mode === kind);
    if (row && (!Number(row.visible) || !Number(row.enabled))) return [];
    const descriptor = descriptors[kind];
    return [{
      ...descriptor, model, mode: kind, displayName: row?.displayName || descriptor.displayName,
      icon: row?.icon, description: row?.description, visible: 1, enabled: 1, sort: row?.sort ?? 0,
      price: 0, billingSource: 'ai_paas',
    }];
  }).sort((a, b) => a.sort - b.sort);
}

export function kmSpeechInput(body: any) {
  const caps = descriptors.tts.capabilities;
  const voice = body.voice || caps.defaultVoice;
  if (body.voicePresetId || !caps.voices.includes(voice)) throw new BadRequestException('请选择当前模型支持的系统音色');
  if (typeof body.text !== 'string' || !body.text.trim()) throw new BadRequestException('合成文本不能为空');
  return { text: body.text, voice, format: body.format || caps.defaultFormat, speed: body.speed ?? caps.options.speed.default };
}

export function kmSpeechResult(result: AudioProviderResult) {
  const { audio, format } = result;
  if (!audio?.length) throw new BadGatewayException('语音合成未返回音频');
  if (format === 'wav') finalizeWave(audio);
  else if (audio.toString('ascii', 0, 3) !== 'ID3' && !(audio[0] === 0xff && (audio[1] & 0xe0) === 0xe0)) {
    throw new BadGatewayException('语音合成未返回有效的 MP3 音频');
  }
  return result;
}

// Streaming WAV responses can leave RIFF and data lengths at 0xffffffff.
// Finalize these before saving the file so players can seek and it can be transcribed.
function finalizeWave(buffer: Buffer, input = false) {
  const invalid = () => {
    if (input) throw new BadRequestException('请上传 16 或 24 kHz 的单声道 16 位 PCM WAV 音频');
    throw new BadGatewayException('语音合成未返回有效的 WAV 音频');
  };
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') invalid();
  let sampleRate = 0;
  for (let offset = 12; offset + 8 <= buffer.length;) {
    const chunk = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    offset += 8;
    if (chunk === 'fmt ' && size >= 16 && offset + size <= buffer.length) {
      sampleRate = buffer.readUInt32LE(offset + 4);
      if (input && (buffer.readUInt16LE(offset) !== 1 || buffer.readUInt16LE(offset + 2) !== 1
        || ![16000, 24000].includes(sampleRate) || buffer.readUInt16LE(offset + 14) !== 16)) invalid();
    }
    if (chunk === 'data') {
      const length = size === 0xffffffff ? buffer.length - offset : size;
      if (!sampleRate || !length || offset + length > buffer.length || (input && length % 2)) invalid();
      if (input && length / (sampleRate * 2) > descriptors.asr.capabilities.maxDuration) {
        throw new BadRequestException('音频不能超过 8 分钟');
      }
      buffer.writeUInt32LE(buffer.length - 8, 4);
      buffer.writeUInt32LE(length, offset - 4);
      return;
    }
    offset += size + (size % 2);
  }
  invalid();
}

export function kmTranscriptionInput(body: any) {
  if (!body.audioData || body.audioUrl) throw new BadRequestException('请上传待识别的音频文件');
  const audio = parseAudioData(body.audioData, ['wav'], descriptors.asr.capabilities.maxUploadMB);
  finalizeWave(audio.buffer, true);
  return { audio };
}
