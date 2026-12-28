import { AsyncLocalStorage } from 'node:async_hooks';
import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import type { KmGateway } from './km-gateway';
import type { ModelDisplayConfigEntity, ModelDisplayScene } from '../modelDisplayConfig/modelDisplayConfig.entity';
import { kmCapabilities, kmDefinition } from '../modelDisplayConfig/km';

type Profile = Awaited<ReturnType<KmGateway['read']>>;
type Entry = Profile['models'][number];
export interface KmScope {
  gateway: KmGateway;
  jti: string;
  owner: number;
  profile?: Promise<Profile>;
}
export const kmContext = new AsyncLocalStorage<KmScope>();

export const kmModelOrigins: ReadonlyMap<string, string> = new Map([
  ['model-api', 'https://model-api.forwe.store'],
  ['model-info', 'https://model-info.forwe.store'],
]);

export const kmAudioModes = new Map<string, 'tts' | 'asr'>([
  ['seed-tts-2.0', 'tts'],
  ['muse-voice-transcribe-1.0', 'asr'],
]);

export function localModel(entry: Entry) {
  if (!kmModelOrigins.has(entry.systemCode)) return;
  if (entry.type === 'chat') return entry.id;
  if (entry.type === 'image' || entry.type === 'video') return kmDefinition(entry.type, entry.id)?.model;
  if ((entry.type === 'audio' || entry.type === 'speech') && kmAudioModes.has(entry.id)) return entry.id;
}

export async function kmProfile(scope: KmScope) {
  scope.profile ??= scope.gateway.read(scope.jti);
  const profile = await scope.profile;
  if (profile.unavailable) throw new ServiceUnavailableException('AI-PaaS 模型目录暂不可用，请稍后重试');
  return profile;
}

function preference(scene: ModelDisplayScene, id: string) {
  const priorities = scene === 'chat' ? ['deepseek-flash-official', 'deepseek']
    : scene === 'image' ? ['doubao-seedream-5-0', 'doubao-seedream', 'qwen', 'gpt-image-2']
    : ['doubao-seedance-2-0-260128', 'doubao-seedance-2-0-fast', 'doubao-seedance'];
  const index = priorities.findIndex(prefix => id.toLowerCase().startsWith(prefix));
  return index < 0 ? priorities.length : index;
}

export function kmCatalog(scene: ModelDisplayScene, entries: Entry[], overrides: ModelDisplayConfigEntity[], hasModelPreferences = false) {
  const byId = new Map(overrides.map(item => [item.model, item]));
  const rows: ModelDisplayConfigEntity[] = [];
  for (const entry of entries) {
    if (entry.type !== scene) continue;
    const model = localModel(entry);
    if (!model) continue;
    const row = byId.get(model) || byId.get(entry.id);
    if (row && (!Number(row.enabled) || !Number(row.visible))) continue;
    const definition = kmDefinition(scene, entry.id);
    const capabilities = definition ? kmCapabilities(definition, row?.capabilities) : { ...row?.capabilities };
    const name = entry.name && entry.name !== entry.id ? entry.name : definition?.displayName || entry.id;
    rows.push({ ...row, id: row?.id ?? -(rows.length + 1), scene, model, displayName: row?.displayName || name,
      sort: row?.sort ?? (10000 + (hasModelPreferences ? rows.length : preference(scene, entry.id))), enabled: 1, visible: 1, capabilities,
      categoryId: row?.categoryId ?? 1 } as ModelDisplayConfigEntity);
  }
  return rows.sort((a,b) => a.sort - b.sort);
}

export async function kmConnection(scope: KmScope, owner: number, scene: ModelDisplayScene | 'audio', model: string) {
  if (Number(owner) !== scope.owner) throw new ForbiddenException('当前组织会话无法代表其他画布所有者付费');
  const { models } = await kmProfile(scope);
  const selected = models.find(entry => (entry.type === scene || (scene === 'audio' && entry.type === 'speech')) && model && localModel(entry) === model);
  if (!selected) throw new BadRequestException('当前组织未授权该模型或暂未适配，请重新选择模型');
  const apiKey = await scope.gateway.modelKey(scope.jti);
  return { enabled: true as const, apiKey, baseUrl: kmModelOrigins.get(selected.systemCode)!, ownerUserId: scope.owner,
    credentialId: 0, km: { scene, model, upstream: selected.id } };
}

export type KmConnection = Awaited<ReturnType<typeof kmConnection>>;
export const kmMediaContext = new AsyncLocalStorage<KmConnection & { binding: string }>();
