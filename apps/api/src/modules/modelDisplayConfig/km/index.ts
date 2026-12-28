import type { ModelDisplayScene } from '../modelDisplayConfig.entity';
import doubaoSeedream50Pro260628 from './image/doubao-seedream-5-0-pro-260628';
import doubaoSeedream50Flash260915 from './image/doubao-seedream-5-0-flash-260915';
import gptImage2 from './image/gpt-image-2';
import gptImage25Sunburst from './image/gpt-image-2.5-sunburst';
import gptImage25Flare from './image/gpt-image-2.5-flare';
import gptImage26Sunburst from './image/gpt-image-2.6-sunburst';
import gptImage26Flare from './image/gpt-image-2.6-flare';
import qwenImage20 from './image/qwen-image-2.0';
import qwenImage20Pro from './image/qwen-image-2.0-pro';
import gemini31FlashImagePreview from './image/gemini-3.1-flash-image-preview';
import gemini3ProImagePreview from './image/gemini-3-pro-image-preview';
import geminiNanoBanana21 from './image/gemini-nano-banana-2.1';
import doubaoSeedance20Fast260128 from './video/doubao-seedance-2-0-fast-260128';
import doubaoSeedance20Mini260615 from './video/doubao-seedance-2-0-mini-260615';
import doubaoSeedance20260128 from './video/doubao-seedance-2-0-260128';
import doubaoSeedance25260628 from './video/doubao-seedance-2-5-260628';
import doubaoSeedance25Flash261115 from './video/doubao-seedance-2-5-flash-261115';
import deepseekFlashOfficial from './chat/deepseek-flash-official';
import deepseekV4Pro from './chat/deepseek-v4-pro';
import deepseekV4ProGa260813 from './chat/deepseek-v4-pro-ga-260813';
import claudeOpus46 from './chat/claude-opus-4-6';
import kimiK31Pro from './chat/kimi-k3.1-pro';

interface Definition {
  scene: ModelDisplayScene;
  upstream: string;
  model: string;
  displayName?: string;
  referenceUpload?: 'all' | 'images' | 'none';
  capabilities: Record<string, any>;
}

const definitions: Definition[] = [
  doubaoSeedream50Pro260628, doubaoSeedream50Flash260915, gptImage2, gptImage25Sunburst, gptImage25Flare,
  gptImage26Sunburst, gptImage26Flare, qwenImage20, qwenImage20Pro,
  gemini31FlashImagePreview, gemini3ProImagePreview, geminiNanoBanana21,
  doubaoSeedance20Fast260128, doubaoSeedance20260128, doubaoSeedance25260628,
  doubaoSeedance20Mini260615, doubaoSeedance25Flash261115,
  deepseekFlashOfficial, deepseekV4Pro, deepseekV4ProGa260813, claudeOpus46, kimiK31Pro,
];

// Registry lookup never grants access. The caller still intersects the signed
// KM profile with supported origins and the user's model preferences.
export function kmDefinition(scene: string, upstream: string) {
  return definitions.find(item => item.scene === scene && item.upstream === upstream);
}

export function kmDefinitionForModel(scene: ModelDisplayScene, model: string) {
  return definitions.find(item => item.scene === scene && (item.model === model || item.upstream === model));
}

export function kmPresets(scene: ModelDisplayScene) {
  return definitions.filter(item => item.scene === scene).map(item => ({
    model: item.model, upstream: item.upstream, capabilities: kmCapabilities(item),
  }));
}

export function kmCapabilities(item: Definition, override: Record<string, any> = {}) {
  const result = structuredClone(item.capabilities);
  result.channel = 'km';
  // Never mutate a shared preset or copy a runtime model from a local override.
  for (const [key, value] of Object.entries(override ?? {})) {
    const limit = item.capabilities[key];
    if (typeof limit === 'boolean' && key !== 'hideRatio' && key !== 'hideSize') result[key] = limit && value !== false;
    if (typeof limit === 'number' && Number.isSafeInteger(value) && (value > 0 || (value === 0 && key.startsWith('maxRef'))))
      result[key] = Math.min(limit, value);
    if (Array.isArray(limit) && Array.isArray(value) && value.length) {
      const allowed = [...new Set(value.filter(v => limit.includes(v)))];
      if (allowed.length) result[key] = allowed;
    }
  }
  if (item.scene === 'video') {
    result.runtimeModel = item.upstream;
    for (const [flag, count] of [['supportsRefImages', 'maxRefImages'], ['supportsRefVideo', 'maxRefVideos'], ['supportsAudio', 'maxRefAudios']]) {
      if (!result[flag] || !result[count]) {
        result[flag] = false;
        result[count] = 0;
      }
    }
  }
  if (item.scene === 'image') {
    result.hideRatio = Boolean(result.hideRatio || override?.hideRatio);
    result.hideSize = Boolean(result.hideSize || override?.hideSize);
    if (override?.supportsRefImages === false) result.maxRefImages = 0;
    result.supportsRefImages = result.maxRefImages > 0;
  }
  if (item.scene === 'chat') {
    if (!result.supportsReasoning) result.reasoningType = 'none';
    if (typeof override?.reasoningLabel === 'string' && override.reasoningLabel.trim()) {
      result.reasoningLabel = override.reasoningLabel.trim();
    }
  }
  return result;
}
