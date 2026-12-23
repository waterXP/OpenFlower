import { BRAND_THEME } from '@/theme/brand'

export interface CreationNavItem {
  label: string
  labelKey: string
  path: string
  icon: string
}

export const CREATION_NAV_ITEMS: CreationNavItem[] = [
  { label: '对话', labelKey: 'creation.nav.chat', path: '/chat', icon: 'tabler:message-circle' },
  { label: '对话创作', labelKey: 'creation.nav.creativeChat', path: '/creative-chat', icon: 'tabler:sparkles' },
  { label: '图片', labelKey: 'creation.nav.image', path: '/image', icon: 'tabler:photo' },
  { label: '视频', labelKey: 'creation.nav.video', path: '/video', icon: 'tabler:video' },
  { label: '画布', labelKey: 'creation.nav.canvas', path: '/projects', icon: 'tabler:layout-board' },
  { label: '音乐', labelKey: 'creation.nav.music', path: '/music', icon: 'tabler:music' },
  { label: '音频', labelKey: 'creation.nav.audio', path: '/audio', icon: 'tabler:wave-sine' },
  { label: '3D', labelKey: 'creation.nav.modeling', path: '/modeling', icon: 'tabler:cube' },
]

export const CREATION_COMPACT_BREAKPOINT = 1024
export const CREATION_PANEL_SECTIONS = ['model', 'prompt', 'references', 'settings', 'advanced'] as const
export const CREATION_STUDIO_ROUTES = ['/chat', '/creative-chat', '/image', '/video', '/music', '/audio', '/modeling'] as const

export function isCreationStudioRoute(path: string): boolean {
  return CREATION_STUDIO_ROUTES.some(route => path === route || path.startsWith(`${route}/`))
}

export const CREATION_CONTROL_THEME = {
  common: {
    primaryColor: BRAND_THEME.primary,
    primaryColorHover: BRAND_THEME.hover,
    primaryColorPressed: BRAND_THEME.pressed,
    primaryColorSuppl: BRAND_THEME.primary,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    inputColor: '#141414',
    cardColor: '#1e1e1e',
    modalColor: '#1e1e1e',
    popoverColor: '#242424',
    textColorBase: '#ffffff',
    textColor1: '#ffffff',
    textColor2: '#d4d4d4',
    textColor3: '#8f8f8f',
    placeholderColor: '#707070',
    borderRadius: '6px',
  },
  Input: {
    color: '#141414',
    colorFocus: '#141414',
    colorDisabled: '#181818',
    border: '1px solid rgba(255, 255, 255, 0.08)',
    borderHover: '1px solid rgba(255, 255, 255, 0.18)',
    borderFocus: '1px solid #edcf83',
    boxShadowFocus: '0 0 0 2px rgba(237,207,131, 0.12)',
    borderRadius: '6px',
    heightMedium: '40px',
    heightLarge: '44px',
    textColor: '#ffffff',
    placeholderColor: '#707070',
    caretColor: '#edcf83',
  },
  Select: {
    peers: {
      InternalSelection: {
        color: '#141414',
        colorActive: '#141414',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        borderHover: '1px solid rgba(255, 255, 255, 0.18)',
        borderActive: '1px solid #edcf83',
        borderFocus: '1px solid #edcf83',
        boxShadowActive: '0 0 0 2px rgba(237,207,131, 0.12)',
        boxShadowFocus: '0 0 0 2px rgba(237,207,131, 0.12)',
        borderRadius: '6px',
        heightMedium: '40px',
        heightLarge: '44px',
        textColor: '#ffffff',
        placeholderColor: '#707070',
        arrowColor: '#a3a3a3',
      },
      InternalSelectMenu: {
        color: '#242424',
        optionTextColor: '#d4d4d4',
        optionTextColorActive: BRAND_THEME.primary,
        optionTextColorPressed: BRAND_THEME.primary,
        optionColorPending: 'rgba(255, 255, 255, 0.06)',
        optionColorActive: 'rgba(237,207,131, 0.10)',
        optionCheckColor: '#edcf83',
        borderRadius: '8px',
      },
    },
  },
  Switch: {
    railColor: '#3a3a3a',
    railColorActive: '#edcf83',
    buttonColor: '#ffffff',
    buttonBoxShadow: 'none',
    railHeightSmall: '18px',
    railWidthSmall: '34px',
    buttonHeightSmall: '14px',
    buttonWidthSmall: '14px',
  },
  Slider: {
    railColor: '#3a3a3a',
    railColorHover: '#474747',
    fillColor: '#edcf83',
    fillColorHover: '#f6dda0',
    handleColor: '#edcf83',
    handleBoxShadow: '0 0 0 3px rgba(237,207,131, 0.16)',
    handleBoxShadowHover: '0 0 0 5px rgba(237,207,131, 0.18)',
    dotColor: '#edcf83',
  },
  Tabs: {
    tabColorSegment: '#141414',
    tabTextColorSegment: '#8f8f8f',
    tabTextColorActiveSegment: BRAND_THEME.primary,
    tabTextColorHoverSegment: BRAND_THEME.hover,
    paneTextColor: '#d4d4d4',
    barColor: BRAND_THEME.primary,
  },
  Button: {
    colorPrimary: BRAND_THEME.primary,
    colorHoverPrimary: BRAND_THEME.hover,
    colorPressedPrimary: BRAND_THEME.pressed,
    textColorPrimary: BRAND_THEME.onPrimary,
    textColorHoverPrimary: BRAND_THEME.onPrimary,
    textColorPressedPrimary: BRAND_THEME.onPrimary,
    borderRadiusMedium: '6px',
    borderRadiusLarge: '6px',
    heightMedium: '40px',
    heightLarge: '44px',
    colorSecondary: '#242424',
    colorSecondaryHover: '#2d2d2d',
    textColorSecondary: '#d4d4d4',
    borderSecondary: '1px solid rgba(255, 255, 255, 0.08)',
  },
  InputNumber: {
    peers: {
      Input: {
        color: '#141414',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        borderFocus: '1px solid #edcf83',
        borderRadius: '6px',
      },
    },
  },
} as const

export function creationGridColumns(compact: boolean) {
  return compact ? 1 : 4
}

export function resolveAvailableModel<T extends string>(selected: T, available: readonly T[]) {
  if (!available.length || available.includes(selected))
    return selected
  return available[0]
}
