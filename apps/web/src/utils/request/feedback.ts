// A batch can fail with the same response for several nodes at once.
const visibleErrors = new Set<string>()

export function showErrorOnce(message: string, target = window.$message) {
  if (!target || visibleErrors.has(message)) return
  visibleErrors.add(message)
  setTimeout(() => visibleErrors.delete(message), 2500)
  target.error(message)
}
