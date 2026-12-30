// The first navigation finishes before Vue mounts, so the retry control lives in index.html.
function waitForRetry() {
  const app = document.getElementById('app')!
  const error = document.getElementById('startup-error')!
  const button = document.getElementById('startup-retry')!
  app.hidden = true
  error.hidden = false
  button.focus()
  return new Promise<void>(resolve => {
    button.addEventListener('click', () => {
      error.hidden = true
      app.hidden = false
      resolve()
    }, { once: true })
  })
}

export async function loadWithStartupRetry(load: () => Promise<void>) {
  for (;;) {
    const start = performance.now()
    // Skip missed slots if a slow request already used part of the retry window.
    for (const offset of [0, 1000, 3000, 6000, 10000, 15000]) {
      const delay = start + offset - performance.now()
      if (offset && delay < 0) continue
      if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay))
      try {
        await load()
        return
      } catch {
        // Keep the original navigation pending so its URL and login target survive a retry.
      }
    }
    await waitForRetry()
  }
}
