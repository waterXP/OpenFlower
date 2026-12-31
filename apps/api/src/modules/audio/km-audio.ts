import { BadRequestException, BadGatewayException } from '@nestjs/common';
import { kmProfile, KmScope, orderedKmModels } from '../auth/km-models';
import type { AudioModelEntity } from './audioModel.entity';
import { AudioProviderResult, parseAudioData } from './audioProvider.client';
import { matchSpeechLoudness } from './speechLoudness';

import { kmAudioDefinitions } from '../modelDisplayConfig/km';
import seedAudio from '../modelDisplayConfig/km/audio/seed-audio-1.0';
import asr from '../modelDisplayConfig/km/audio/muse-voice-transcribe-1.0';

// Only presentation and availability can be overridden locally. KM owns the protocol and billing.
export async function kmAudioCatalog(scope: KmScope, overrides: AudioModelEntity[], mode?: string) {
  const { models } = await kmProfile(scope);
  const available = orderedKmModels(models, [], overrides);
  return kmAudioDefinitions.flatMap((descriptor, index) => {
    if (mode && descriptor.mode !== mode) return [];
    const grant = available.find(entry => (entry.type === 'audio' || entry.type === 'speech') && entry.id === descriptor.model);
    if (!grant) return [];
    const row = overrides.find(item => item.model === descriptor.model && item.mode === descriptor.mode);
    return [{
      ...descriptor, displayName: grant.name,
      icon: row?.icon, description: row?.description, visible: 1, enabled: 1, sort: index + 1,
      price: 0, billingSource: 'ai_paas',
    }];
  });
}

export function kmSpeechInput(body: any, caps: AudioModelEntity['capabilities']) {
  const voice = body.voice || caps.defaultVoice;
  if (body.voicePresetId || !caps.voices?.includes(voice)) throw new BadRequestException('请选择当前模型支持的系统音色');
  if (typeof body.text !== 'string' || !body.text.trim()) throw new BadRequestException('合成文本不能为空');
  const speed = caps.options?.speed;
  const supportsSpeed = speed === undefined ? caps.controls?.includes('speed') : !!speed;
  return {
    text: body.text, voice, format: body.format || caps.defaultFormat,
    ...(supportsSpeed ? { speed: body.speed ?? speed?.default ?? 1 } : {}),
  };
}

export function kmVoiceSample(data: string) {
  const caps = seedAudio.capabilities;
  const referenceAudio = parseAudioData(data, caps.inputFormats, caps.maxUploadMB);
  finalizeWave(referenceAudio.buffer, caps.maxReferenceDuration);
  referenceAudio.base64 = referenceAudio.buffer.toString('base64');
  return referenceAudio;
}

export function kmVoiceInput(body: any) {
  if (typeof body.text !== 'string' || !body.text.trim()) throw new BadRequestException('请提供朗读文案');
  const name = typeof body.referenceAudioName === 'string' ? body.referenceAudioName.trim() : '';
  const voiceLabel = name && !/^(?:data:|blob:|private-audio:|https?:|\/api\/)/i.test(name)
    ? Array.from(name.replace(/\s+/g, ' ')).slice(0, 128).join('') : '';
  return { text: body.text.trim(), format: 'wav', referenceAudio: kmVoiceSample(body.referenceAudioData),
    ...(voiceLabel ? { voiceLabel } : {}) };
}

export async function kmSpeechResult(result: AudioProviderResult) {
  const { audio, format } = result;
  if (!audio?.length) throw new BadGatewayException('语音合成未返回音频');
  if (format === 'wav') finalizeWave(audio);
  else if (audio.toString('ascii', 0, 3) !== 'ID3' && !(audio[0] === 0xff && (audio[1] & 0xe0) === 0xe0)) {
    throw new BadGatewayException('语音合成未返回有效的 MP3 音频');
  }
  if (format === 'wav' || format === 'mp3') result.audio = await matchSpeechLoudness(audio, format);
  return result;
}

// Streaming WAV responses can leave RIFF and data lengths at 0xffffffff.
// Finalize these before saving the file so players can seek and it can be transcribed.
function finalizeWave(buffer: Buffer, inputLimit?: number) {
  const input = inputLimit !== undefined;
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
      if (input && length / (sampleRate * 2) > inputLimit) {
        if (inputLimit === seedAudio.capabilities.maxReferenceDuration) throw new BadRequestException('音色参考不能超过 30 秒');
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
  const audio = parseAudioData(body.audioData, ['wav'], asr.capabilities.maxUploadMB);
  finalizeWave(audio.buffer, asr.capabilities.maxDuration);
  return { audio };
}
