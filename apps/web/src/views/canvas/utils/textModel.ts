export const DEFAULT_TEXT_MODEL = 'deepseek-flash-official'

export function defaultTextModel(available: string[]): string {
  return available.includes(DEFAULT_TEXT_MODEL)
    ? DEFAULT_TEXT_MODEL
    : available.find(model => /^deepseek/i.test(model)) || available[0] || ''
}
