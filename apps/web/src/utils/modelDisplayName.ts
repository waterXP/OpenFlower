import { kmDisplayNames } from '../../../api/src/modules/modelDisplayConfig/km/displayNames'

// Older tasks sometimes store the canvas alias without the upstream ID.
const aliases = new Map<string, keyof typeof kmDisplayNames>([
  ['dola-seedream-5-0-pro-260628', 'doubao-seedream-5-0-pro-260628'],
  ['dola-seedream-5-0-flash-260915', 'doubao-seedream-5-0-flash-260915'],
  ['nano-banana', 'gemini-3.1-flash-image-preview'],
  ['nano-banana-pro', 'gemini-3-pro-image-preview'],
  ['seedance-2.0', 'doubao-seedance-2-0-260128'],
  ['seedance-2.0-fast', 'doubao-seedance-2-0-fast-260128'],
  ['seedance-2.5', 'doubao-seedance-2-5-260628'],
  ['seedance-2.0-mini', 'doubao-seedance-2-0-mini-260615'],
  ['seedance-2.5-flash', 'doubao-seedance-2-5-flash-261115'],
])
const names = new Map<string, string>(Object.entries(kmDisplayNames))

export function modelDisplayName(id = '', name?: string) {
  if (name && name !== id) return name
  return names.get(aliases.get(id) || id) || id
}
