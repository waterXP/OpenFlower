const localHosts = new Set(['localhost', '127.0.0.1'])

// Local files require same-origin embedding. Keep stored URLs intact for generation requests.
export function previewMediaUrl(value?: string) {
  if (!value || !localHosts.has(location.hostname)) return value
  try {
    const url = new URL(value)
    if (
      localHosts.has(url.hostname) &&
      url.protocol === location.protocol &&
      url.port === location.port &&
      !url.username && !url.password &&
      url.pathname.startsWith('/service_file/')
    ) {
      url.hostname = location.hostname
      return url.href
    }
  } catch {
    // Relative paths already use the page origin.
  }
  return value
}
