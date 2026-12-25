/** Client-side session hints only. The API still verifies every token. */
function readActiveClaims(token: unknown): Record<string, unknown> | undefined {
  if (typeof token !== 'string') return
  const parts = token.split('.')
  if (parts.length !== 3) return
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const payload = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')))
    if (Number.isFinite(payload?.exp) && payload.exp > Date.now() / 1000) return payload
  } catch {
    return
  }
}

export function isAuthorizedLoginToken(token: unknown): boolean {
  return readActiveClaims(token)?.loginSource === 'authorized_site'
}

export function isKmTokenForUser(token: unknown, userId: number): boolean {
  const claims = readActiveClaims(token)
  return claims?.km === true && claims.id === userId
}

/** Only an authorized session inside an iframe uses the compact embedded layout. */
export function isEmbeddedAuthorizedLoginToken(
  token: unknown,
  isFramed = typeof window !== 'undefined' && window.self !== window.top,
): boolean {
  return isFramed && isAuthorizedLoginToken(token)
}
