const base = () => (import.meta.env.VITE_GLOB_API_URL || '/api').replace(/\/$/, '')
export async function agentFetch(path: string, token: string, options: RequestInit = {}) {
  const response = await fetch(`${base()}${path}`, {
    ...options,
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Website-Domain': window.location.origin,
      ...options.headers,
    },
  })
  if (!response.ok) {
    const error = await response.json().catch(() => null)
    throw Object.assign(new Error(String(error?.message || `请求失败（${response.status}）`).slice(0, 500)), { status: response.status })
  }
  return response
}
export async function agentJson(path: string, token: string, body?: unknown, signal?: AbortSignal) {
  const response = await agentFetch(path, token, {
    method: body === undefined ? 'GET' : 'POST',
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal,
  })
  const json = await response.json()
  if (json.success === false || Number(json.code) >= 400)
    throw Object.assign(new Error(String(json.message || '请求未成功').slice(0, 500)), { status: Number(json.code) })
  return json.data ?? json
}
const MAX_CHAT_RECORD_BYTES = 2_000_000

/** The chat endpoint emits NDJSON snapshots and marks billing completion with is_end. */
export async function readChatStream(response: Response, signal: AbortSignal, onText?: (text: string) => void) {
  if (!response.body) throw new Error('对话未返回内容')
  const reader = response.body.getReader(),
    decoder = new TextDecoder()
  let buffer = '',
    text = '',
    ended = false,
    recordBytes = 0
  const consume = (raw: string) => {
    const line = raw.trim().replace(/^data:\s*/, '')
    if (!line || line === '[DONE]' || line.startsWith('event:')) return
    const value = JSON.parse(line)
    if (Number(value.code) === 503)
      throw new Error('对话模型暂时不可用（HTTP 503），请切换对话模型或稍后重试。')
    if (value.code >= 400 || value.success === false)
      throw new Error(String(value.message || '对话模型调用失败').slice(0, 500))
    if (typeof value.text === 'string') {
      text = value.text
      onText?.(text)
    }
    if (value.is_end === true) ended = true
  }
  try {
    while (true) {
      if (signal.aborted) throw new DOMException('已停止', 'AbortError')
      const { value, done } = await reader.read()
      if (done) break
      // Each snapshot repeats earlier content. Count bytes up to each LF across arbitrary network chunks.
      let start = 0
      while (start < value.byteLength) {
        const newline = value.indexOf(0x0a, start)
        const end = newline < 0 ? value.byteLength : newline
        recordBytes += end - start
        if (recordBytes > MAX_CHAT_RECORD_BYTES) throw new Error('模型返回的单条响应过大，请减少单次输出内容')
        buffer += decoder.decode(value.subarray(start, end), { stream: newline < 0 })
        if (newline < 0) break
        consume(buffer)
        buffer = ''
        recordBytes = 0
        start = newline + 1
      }
    }
    buffer += decoder.decode()
    if (buffer.trim()) consume(buffer)
    if (!ended || !text.trim()) throw new Error('模型响应中断，未自动重复调用；请重试对话')
    return text
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}
export async function callChat(
  model: string,
  prompt: string,
  systemMessage: string,
  token: string,
  signal: AbortSignal,
  images: string[] = [],
  onText?: (text: string) => void,
) {
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal.addEventListener('abort', abort, { once: true })
  if (signal.aborted) controller.abort()
  const timeout = setTimeout(abort, 240000)
  try {
    const response = await agentFetch('/chatgpt/chat-process', token, {
      method: 'POST',
      signal: controller.signal,
      body: JSON.stringify({
        model,
        prompt,
        systemMessage,
        options: { model, enableTools: false, usingNetwork: false },
        ...(images.length ? { file_url: images.slice(0, 4) } : {}),
      }),
    })
    return await readChatStream(response, controller.signal, onText)
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener('abort', abort)
  }
}
