export const DEFAULT_TEXT_MODEL = 'deepseek-flash-official'

export function defaultTextModel(available: string[], km = false): string {
  if (km) return available[0] || ''
  return available.includes(DEFAULT_TEXT_MODEL)
    ? DEFAULT_TEXT_MODEL
    : available.find(model => /^deepseek/i.test(model)) || available[0] || ''
}
