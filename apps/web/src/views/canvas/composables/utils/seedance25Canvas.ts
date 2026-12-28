export type Seedance25CanvasOptions = {
  taskType: 'auto' | 'reference' | 'edit' | 'extend'
  outputFormat: 'mp4' | 'mov'
  returnLastFrame: boolean
  webSearch: boolean
  watermark: boolean
  draft: boolean
}

export function isSeedance20CanvasMode(model: unknown): boolean {
  return model === 'seedance-2.0' || model === 'seedance-2.0-fast' || model === 'seedance-2.0-mini'
}

export function isSeedance25CanvasMode(model: unknown): boolean {
  return /(?:^|-)seedance[-.]2[-.]5(?:$|-)/i.test(String(model || '').trim())
}

export function normalizeSeedance25Options(raw?: Partial<Seedance25CanvasOptions> | null): Seedance25CanvasOptions {
  return {
    taskType: ['auto', 'reference', 'edit', 'extend'].includes(String(raw?.taskType)) ? raw!.taskType! : 'auto',
    outputFormat: raw?.outputFormat === 'mov' ? 'mov' : 'mp4',
    returnLastFrame: raw?.returnLastFrame === true,
    webSearch: raw?.webSearch === true,
    watermark: raw?.watermark === true,
    draft: raw?.draft === true,
  }
}

/** Keep uploaded references while replacing or removing references owned by canvas edges. */
export function mergeConnectedSeedance25References(connected: string[], saved: string[], previouslyLinked: string[] = []): string[] {
  const live = [...new Set(connected.filter(Boolean))]
  const retained = saved.filter(url => live.includes(url) || !previouslyLinked.includes(url))
  return [...new Set([...retained, ...live])]
}
