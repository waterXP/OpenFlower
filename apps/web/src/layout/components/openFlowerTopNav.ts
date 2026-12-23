import { isHiddenMenuPath, normalizeMenuPath } from '@/router/paths'

export interface OpenFlowerTopNavItem {
  id: number
  label: string
  icon: string
  href: string
  iframeUrl?: string
  newWindow: boolean
  requiresLogin: boolean
  order: number
  badge: string
  badgeColor: string
}

const enabled = (value: unknown) => value === true || value === 1 || value === '1'

/** Keep the backend's top-menu list, including custom labels and destinations. */
export function resolveOpenFlowerTopNavItems(data: unknown): OpenFlowerTopNavItem[] {
  if (!Array.isArray(data)) return []
  return data.flatMap((menu) => {
    if (!menu || Number(menu.menuPlatform) !== 2 || !enabled(menu.isShow)) return []
    const label = String(menu.menuTipText || menu.menuName || '').trim()
    const path = String(menu.menuPath || '').trim()
    const iframeUrl = String(menu.menuIframeUrl || '').trim()
    const id = Number(menu.id)
    if (!label || !Number.isSafeInteger(id) || id <= 0) return []

    let href: string
    if (path) {
      if (!/^\/(?!\/)/.test(path) || /[\\\u0000-\u0020]/.test(path)) return []
      href = normalizeMenuPath(path)
      if (isHiddenMenuPath(href)) return []
    } else {
      try {
        if (!['https:', 'http:'].includes(new URL(iframeUrl).protocol)) return []
      } catch { return [] }
      href = enabled(menu.isJump) ? iframeUrl : `/menu/${id}`
    }

    return [{
      id, label, href,
      icon: String(menu.menuIcon || ''),
      iframeUrl: path ? undefined : iframeUrl,
      newWindow: !path && enabled(menu.isJump),
      requiresLogin: enabled(menu.isNeedAuth),
      order: Number(menu.order) || 0,
      badge: String(menu.badge || ''),
      badgeColor: String(menu.badgeColor || '#ffffff'),
    }]
  }).sort((a, b) => a.order - b.order)
}

export function isOpenFlowerTopNavActive(item: OpenFlowerTopNavItem, fullPath: string): boolean {
  if (item.newWindow) return false
  const path = item.href.split(/[?#]/, 1)[0].replace(/\/+$/, '') || '/'
  const currentPath = fullPath.split(/[?#]/, 1)[0].replace(/\/+$/, '') || '/'
  if (/[?#]/.test(item.href)) return item.href === fullPath
  return currentPath === path || (path !== '/' && currentPath.startsWith(`${path}/`))
}
