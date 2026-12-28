import { AsyncLocalStorage } from 'node:async_hooks';
import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import type { KmGateway } from './km-gateway';
import type { AudioModelEntity } from '../audio/audioModel.entity';
import type { ModelDisplayConfigEntity, ModelDisplayScene } from '../modelDisplayConfig/modelDisplayConfig.entity';
import { kmAudioDefinitions, kmCapabilities, kmDefinition, kmDefinitions } from '../modelDisplayConfig/km';

type Profile = Awaited<ReturnType<KmGateway['read']>>;
export interface KmModelGrant {
  id: string;
  name: string;
  type: string;
  systemCode: string;
}

type KmModel = KmModelGrant & { localModel: string };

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

function unavailable(row: { enabled: number; visible: number }) {
  return !Number(row.enabled) || !Number(row.visible);
}

// Only grants from the current organization participate. A restriction on either
// the local alias or the upstream ID must also apply to the other spelling.
export function orderedKmModels(
  entries: KmModelGrant[],
  overrides: ModelDisplayConfigEntity[] = [],
  audioOverrides: AudioModelEntity[] = [],
): KmModel[] {
  const grants = new Map<string, KmModelGrant>();
  for (const entry of entries) {
    if (kmModelOrigins.has(entry.systemCode)) grants.set(entry.type + ':' + entry.id, entry);
  }
  const result: KmModel[] = [];
  for (const { scene, upstream, model } of kmDefinitions) {
    const grant = grants.get(scene + ':' + upstream);
    if (!grant) continue;
    if (overrides.some(row => (!row.scene || row.scene === scene)
      && (row.model === model || row.model === upstream) && unavailable(row))) continue;
    result.push({ ...grant, localModel: model });
  }
  for (const { model, mode } of kmAudioDefinitions) {
    const grant = grants.get('audio:' + model) ?? grants.get('speech:' + model);
    if (!grant || audioOverrides.some(row => row.mode === mode && row.model === model && unavailable(row))) continue;
    result.push({ ...grant, localModel: model });
  }
  return result;
}

export async function kmProfile(scope: KmScope) {
  scope.profile ??= scope.gateway.read(scope.jti);
  const profile = await scope.profile;
  if (profile.unavailable) throw new ServiceUnavailableException('AI-PaaS 模型目录暂不可用，请稍后重试');
  return profile;
}

export function kmCatalog(scene: ModelDisplayScene, entries: KmModelGrant[], overrides: ModelDisplayConfigEntity[]) {
  const byId = new Map(overrides.filter(row => !row.scene || row.scene === scene).map(row => [row.model, row]));
  const rows: ModelDisplayConfigEntity[] = [];
  for (const entry of orderedKmModels(entries, overrides)) {
    if (entry.type !== scene) continue;
    const definition = kmDefinition(scene, entry.id)!;
    const model = entry.localModel;
    const row = byId.get(model) || byId.get(entry.id);
    const name = entry.name && entry.name !== entry.id ? entry.name : definition.displayName || entry.id;
    rows.push({ ...row, id: row?.id ?? -(rows.length + 1), scene, model, displayName: row?.displayName || name,
      sort: rows.length + 1, enabled: 1, visible: 1, capabilities: kmCapabilities(definition, row?.capabilities),
      categoryId: row?.categoryId ?? 1 } as ModelDisplayConfigEntity);
  }
  return rows;
}

export async function kmConnection(scope: KmScope, owner: number, scene: ModelDisplayScene | 'audio', model: string) {
  if (Number(owner) !== scope.owner) throw new ForbiddenException('当前组织会话无法代表其他画布所有者付费');
  const { models } = await kmProfile(scope);
  const selected = orderedKmModels(models).find(entry => entry.localModel === model
    && (entry.type === scene || (scene === 'audio' && entry.type === 'speech')));
  if (!selected) throw new BadRequestException('当前组织未授权该模型或暂未适配，请重新选择模型');
  const apiKey = await scope.gateway.modelKey(scope.jti);
  return { enabled: true as const, apiKey, baseUrl: kmModelOrigins.get(selected.systemCode)!, ownerUserId: scope.owner,
    credentialId: 0, km: { scene, model, upstream: selected.id } };
}

export type KmConnection = Awaited<ReturnType<typeof kmConnection>>;
export const kmMediaContext = new AsyncLocalStorage<KmConnection & { binding: string }>();
