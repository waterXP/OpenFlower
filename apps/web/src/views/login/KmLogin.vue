<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/store'
import { resolvePostLoginPath } from '@/router/paths'
import { ss } from '@/utils/storage'
import { kmRequest } from '@/api'
import backdrop from '@openflower/ui/home/assets/flower-bloom.jpg'

defineProps<{ modal?: boolean; video?: string; poster?: string }>()
const emit = defineEmits<{ close: [] }>()
const auth = useAuthStore()
const router = useRouter()
const config = computed(() => auth.globalConfig.kmLogin)
type Choice = { ticket: string; preferred: string; organizations: { corpId: string; corpName: string }[] }
const choice = ref<Choice>()
const mobile = ref('')
const password = ref('')
const corpId = ref('')
const busy = ref(false)
const error = ref('')
const waiting = ref(false)
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
let popup: Window | null = null
let timer = 0
let active = true
let attempt: { state: string; proof: string } | undefined
const storageKey = 'km.oauth'
function stop() {
  clearInterval(timer)
  popup?.close()
  popup = null
  waiting.value = false
  attempt = undefined
}
function reset() {
  choice.value = undefined
  password.value = ''
  error.value = ''
  stop()
}
async function login(data: object) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const { data: result } = await kmRequest<Choice | { token: string }>('login', data)
    if (!active) return
    password.value = ''
    if ('ticket' in result) {
      choice.value = result
      corpId.value =
        result.organizations.find((o) => o.corpId === result.preferred)?.corpId || result.organizations[0].corpId
      return
    }
    auth.setToken(result.token)
    try {
      await auth.getUserInfo()
    } catch (e) {
      if (auth.token === result.token) auth.removeToken()
      throw e
    }
    if (auth.token !== result.token) return
    const target = ss.get('loginRedirect')
    ss.remove('loginRedirect')
    auth.setLoginDialog(false)
    await router.replace(resolvePostLoginPath(target))
  } catch (e) {
    choice.value = undefined
    error.value = e instanceof Error ? e.message : '登录失败，请重试'
  } finally {
    busy.value = false
  }
}
function submit() {
  if (waiting.value) return
  return login(
    choice.value
      ? { ticket: choice.value.ticket, corpId: corpId.value }
      : { mobile: mobile.value.trim(), password: password.value },
  )
}
async function scan() {
  if (busy.value || waiting.value) return
  error.value = ''
  busy.value = true
  popup = window.open('about:blank', '_blank', 'popup,width=500,height=720')
  try {
    const { data } = await kmRequest<{ url: string; state: string; proof: string }>('start', {})
    if (!active) return
    attempt = { state: data.state, proof: data.proof }
    if (!popup) {
      sessionStorage.setItem(storageKey, JSON.stringify(attempt))
      window.location.assign(data.url)
      return
    }
    popup.location.replace(data.url)
    waiting.value = true
    const expires = Date.now() + 300000
    timer = window.setInterval(() => {
      if (popup?.closed || Date.now() > expires) {
        error.value = popup?.closed ? '已取消扫码，可再次登录' : '扫码超时，请重试'
        stop()
      }
    }, 500)
  } catch (e) {
    stop()
    error.value = e instanceof Error ? e.message : '无法打开钉钉'
  } finally {
    busy.value = false
  }
}
function receive(event: MessageEvent) {
  if (
    !popup ||
    event.origin !== location.origin ||
    event.source !== popup ||
    event.data?.state !== attempt?.state ||
    !attempt
  )
    return
  const proof = attempt.proof
  stop()
  if (event.data.code) void login({ state: event.data.state, proof, code: event.data.code })
  else error.value = '授权已取消，请重试'
}
function hasSameOriginOpener() {
  try {
    return window.opener.location.origin === location.origin
  } catch {
    // Browsers disallow reading the opener's location across origins.
    return false
  }
}
onMounted(() => {
  window.addEventListener('message', receive)
  const callback = location.pathname === '/auth/dingtalk/callback'
  if (!callback && location.pathname !== '/login') return
  const loopback = location.hash.startsWith('#kmState=')
  const params = new URLSearchParams(loopback ? location.hash.slice(1) : location.search)
  const state = params.get(loopback ? 'kmState' : 'state')
  if (!state || !/^[a-f0-9]{64}$/.test(state)) return
  const code = params.get('authCode') || params.get('code')
  history.replaceState(history.state, '', '/login')
  const saved = !window.opener && sessionStorage.getItem(storageKey)
  const pending = saved && JSON.parse(saved)
  // The local DingTalk app returns to 127.0.0.1 even when login began on localhost.
  // Return to the original origin before accessing its sessionStorage or posting the code.
  if (import.meta.env.DEV && callback && location.origin === 'http://127.0.0.1:12002'
    && !(window.opener ? hasSameOriginOpener() : pending?.state === state)) {
    const hash = new URLSearchParams({ kmState: state, code: code || '' })
    location.replace('http://localhost:12002/login#' + hash)
    return
  }
  if (window.opener) {
    window.opener.postMessage({ state, code }, location.origin)
    waiting.value = true
    return
  }
  sessionStorage.removeItem(storageKey)
  if (pending?.state === state && code) void login({ state, proof: pending.proof, code })
  else error.value = '授权已取消或过期，请重试'
})
onBeforeUnmount(() => {
  active = false
  window.removeEventListener('message', receive)
  stop()
})
</script>

<template>
  <!-- Naive UI's focus trap looks for a div as the dialog root. -->
  <component
    :is="modal ? 'div' : 'main'"
    class="km"
    :class="{ compact: modal }"
    :role="modal ? 'dialog' : undefined"
    :aria-modal="modal || undefined"
    aria-labelledby="km-login-title"
  >
    <section class="brand" :style="{ backgroundImage: 'url(' + backdrop + ')' }">
      <video v-if="video && !reduced" :src="video" :poster="poster" autoplay muted loop playsinline />
      <div class="identity"><b>KM</b> 新媒体平台</div>
      <div>
        <h1>让每一个灵感，<br />成为好内容。</h1>
        <p>在同一张画布上，创作文字、图片和视频。</p>
      </div>
      <small>KM MEDIA &nbsp; / &nbsp; CREATIVE WORKSPACE</small>
    </section>
    <section class="entry">
      <button v-if="modal" class="close" type="button" aria-label="关闭登录" @click="emit('close')">×</button>
      <form @submit.prevent="submit">
        <h2 id="km-login-title">{{ choice ? '选择组织' : '登录新媒体平台' }}</h2>
        <p>{{ choice ? '进入对应组织的工作台' : '使用注册手机号和密码登录' }}</p>
        <template v-if="choice">
          <label
            >当前组织<select v-model="corpId" required>
              <option v-for="o in choice.organizations" :key="o.corpId" :value="o.corpId">{{ o.corpName }}</option>
            </select></label
          >
        </template>
        <template v-else>
          <label
            >手机号<input
              v-model="mobile"
              type="tel"
              maxlength="11"
              pattern="1[0-9]{10}"
              autocomplete="username"
              placeholder="请输入手机号"
              required
          /></label>
          <label
            >密码<input
              v-model="password"
              type="password"
              autocomplete="current-password"
              placeholder="请输入密码"
              required
          /></label>
        </template>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <button class="primary" :disabled="busy || waiting">
          {{ busy ? '正在验证…' : choice ? '进入工作台' : '登录' }}
        </button>
        <button v-if="choice || waiting" type="button" :disabled="busy" @click="reset">
          {{ choice ? '返回登录' : '取消扫码' }}
        </button>
        <button v-else-if="config?.dingtalk" type="button" :disabled="busy" @click="scan">钉钉扫码登录</button>
        <p v-if="waiting" role="status">请在钉钉窗口中扫码并确认登录。</p>
        <footer v-if="!choice">
          <a v-if="config?.register" :href="config.register" target="_blank" rel="noopener noreferrer">注册账号</a>
          <a v-if="config?.reset" :href="config.reset" target="_blank" rel="noopener noreferrer">忘记密码</a>
        </footer>
      </form>
    </section>
  </component>
</template>

<style scoped>
.km {
  display: grid;
  grid-template-columns: 1.1fr 1fr;
  min-height: 100dvh;
  background: white;
  color: #172238;
  font-size: 14px;
}
.compact {
  min-height: min(550px, 94dvh);
  border-radius: 20px;
  overflow: hidden;
  max-height: 94dvh;
  overflow-y: auto;
}
.brand,
.entry {
  position: relative;
  display: flex;
  padding: clamp(28px, 5vw, 88px);
}
.brand {
  flex-direction: column;
  justify-content: space-between;
  background-size: cover;
  background-position: center;
  color: white;
  isolation: isolate;
}
.brand video,
.brand:after {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  z-index: -2;
}
.brand:after {
  content: '';
  z-index: -1;
  background: linear-gradient(160deg, #0a1c4566, #112752a8 65%, #071844db);
}
.identity {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 20px;
  font-weight: 600;
}
.identity b {
  background: white;
  color: #204fc1;
  border-radius: 11px;
  padding: 8px;
  letter-spacing: -1px;
}
h1 {
  font-size: clamp(32px, 4vw, 72px);
  line-height: 1.3;
  letter-spacing: -0.04em;
  font-weight: 700;
}
.brand p {
  margin-top: 20px;
  font-size: 16px;
}
small {
  letter-spacing: 0.15em;
}
.entry {
  align-items: center;
  justify-content: center;
}
.compact .brand,
.compact .entry {
  padding: 42px;
}
.compact h1 {
  font-size: clamp(32px, 4vw, 48px);
}
form {
  width: 100%;
  max-width: 370px;
}
h2 {
  font-size: 28px;
  font-weight: 650;
}
form p {
  margin: 6px 0 24px;
  color: #68748b;
}
label {
  display: block;
  margin-bottom: 18px;
  font-weight: 500;
}
input,
select,
button {
  display: block;
  width: 100%;
  border: 1px solid #dae0e9;
  border-radius: 10px;
  height: 46px;
  padding: 0 14px;
  background: white;
  color: inherit;
  margin-top: 8px;
}
input:focus,
select:focus {
  outline: 2px solid #3267eb;
}
button {
  cursor: pointer;
  margin-top: 12px;
  font-weight: 600;
}
button:hover {
  border-color: #3267eb;
}
button:disabled {
  opacity: 0.6;
  cursor: wait;
}
.primary {
  background: #2259db;
  color: white;
  border: none;
}
.close {
  position: absolute;
  right: 10px;
  top: 4px;
  width: 38px;
  height: 38px;
  padding: 0;
  border: 0;
  font-size: 24px;
}
footer {
  display: flex;
  justify-content: space-between;
  color: #245bd3;
  margin-top: 22px;
}
.error {
  color: #b33127;
  margin: 10px 0;
}
@media (max-width: 760px) {
  .km {
    grid-template-columns: 1fr;
  }
  .brand {
    display: none;
  }
  .compact .entry {
    padding: 38px 24px;
  }
}
</style>
