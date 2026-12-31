// A serialized draft must distinguish the chip 图1 followed by "2" from the chip 图12.
// The word joiner exists only at ambiguous boundaries, never in editable text.
export const mentionBoundary = '\u2060'

export function plainMentionText(text: string) {
  return text.replace(/(@(?:图片?|视频|音频|文本|便签|3D)\d+)\u2060(?=\d)/g, '$1 ')
}

function join(left: string, right: string) {
  return /^\d/.test(right) && /@(?:图片?|视频|音频|文本|便签|3D)\d+$/.test(left)
    ? left + mentionBoundary + right
    : left + right
}

export function replacePromptRange(text: string, start: number, end: number, insertion: string) {
  const prefix = text.slice(0, start).replace(/\u2060$/, '')
  const suffix = text.slice(end).replace(/^\u2060/, '')
  const before = join(prefix, insertion)
  return { text: join(before, suffix), caret: before.length }
}
