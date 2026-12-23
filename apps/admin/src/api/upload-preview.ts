const loopback = new Set(['localhost', '127.0.0.1', '[::1]'])

// Only change the preview. Keep the original URL in the form for saving and other clients.
export function previewUpload(value: string, apiBase = import.meta.env.VITE_APP_API_BASEURL, page = window.location.href) {
  if (!value || !apiBase) return value
  try {
    const origin = new URL(page)
    const file = new URL(value, origin)
    const api = new URL(apiBase, origin)
    if (api.origin !== origin.origin || file.protocol !== origin.protocol || file.username || file.password) return value
    if (file.hostname !== origin.hostname && !(loopback.has(file.hostname) && loopback.has(origin.hostname))) return value
    if (!file.pathname.startsWith('/service_file/')) return value
    return api.pathname.replace(/\/+$/, '') + file.pathname + file.search + file.hash
  } catch {
    return value
  }
}
