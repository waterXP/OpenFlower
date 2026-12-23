<script lang="ts" setup>
import { computed, ref, onMounted, nextTick } from 'vue'
import { useMessage } from 'naive-ui'
import { useAuthStore } from '@/store'
import { fetchActivateByInviteCode, fetchGenTaskCode } from '@/api'
import { useRouter } from 'vue-router'
import { t } from '@/locales'
import { ss } from '@/utils/storage'

const emit = defineEmits(['changeLoginType'])
const authStore = useAuthStore()
const ms = useMessage()
const router = useRouter()
const loading = ref(false)

// 视图切换状态
const mode = ref<'input' | 'task'>('input')
const currentStep = ref(1)

// 输入码逻辑
const code = ref('')
const inputRef = ref<HTMLInputElement | null>(null)

// 任务流逻辑
const taskLink = ref('')
const taskLoading = ref(false)
const generatedCode = ref('')
const isFocused = ref(false)

const promoTexts = computed(() => {
    const name = authStore.siteName
    const tag = name.replace(/\s+/g, '')
    return [
        `【重构你的创作直觉：为什么我把 AI 绘图实验室搬进了 ${name}】\n最近大家都在聊“无限画布”这种创作新范式。如果说传统的 AI 工具是在“抽卡”，那么 ${name} 的出现，更像是给了创作者一整套“视觉 IDE”。\n01 像导演一样思考\n以前用 AI 是单点作战，但在 ${name}，我可以利用无限画布进行故事剧本的全局编排。从灵感分镜到叙事逻辑，这种直观输出模式，让创作者能像管理工程项目一样管理视觉资产。\n02 超强模型适配与性价比\n它适配了全网超多主流模型，且做到了模型调用极低的价格。对于高频创作者来说，这不仅是工具的升级，更是创作成本的降维打击。如果你也想体验这种沉浸式的协作创作，现在内测中，快冲！\n#${tag} #AI创作 #无限画布 #内测邀请`,
        `【别再把 AI 当成纯画笔：聊聊创作环境的“工程化”革命】\n在 AI 时代，创作者的身份正在从“执行者”转变为“管理者”。${name} 的多人协作模式与直观的工作流输出，正是这种转变的最好体现。\n故事剧本创作新模式：利用画布的连贯性，让 AI 真正理解你的一连串创作意图。\n全网模型最低价：打破昂贵的算力壁垒，让创意真正自由生长。\n这才是我们这个时代的创作者需要的“超级工具”。\n#${tag} #AI绘图 #创作效率 #内测`,
        `【发现一个可以“无限生长”的灵感空间：${name} 实测】\n作为一个深度用户，我一直在寻找能打破“输入-等待-输出”这种呆板循环的产品。${name} 给了我这种通透感：全网模型适配 + 全局无限画布。\n不管是写实还是概念设计，都能在同一个画布中流转。更重要的是，它实现了全网模型最低价的覆盖，真正让 AI 创作不再贵。快来和我一起加入这场创作新模式！\n#${tag} #AI实验室 #邀请码分享`,
        `【创作者的“心流”IDE：${name} 为什么让我停不下来？】\n好的工具应该改变工作范式。${name} 的故事剧本创作模式，让我第一次感觉到手中的 AI 不仅仅是生成器，而是能跟我一起思考、进行多人协作的创意搭档。\n在这里，你可以用最直观的方式管理复杂度，适配各种专业模型。这不仅是技术的红利，更是思维的解放。内测福利派送中，名额有限！\n#${tag} #创意引擎 #AI协作 #内测福利`
    ]
})
const promoIndex = ref(0)
const displayPromoText = computed(() => promoTexts.value[promoIndex.value])

function focusInput() {
    inputRef.value?.focus()
}

function handleInput(e: Event) {
    const val = (e.target as HTMLInputElement).value
    if (val.length > 8) {
        code.value = val.slice(0, 8)
    }
}

async function handleSubmit(overrideCode?: string) {
    const finalCode = overrideCode || code.value
    if (finalCode.length < 1) return ms.error(t('auth.enterCodeTip'))

    loading.value = true
    try {
        await fetchActivateByInviteCode({ code: finalCode })
        ms.success(t('auth.unlockSuccess'))
        await authStore.getUserInfo()
        authStore.setLoginDialog(false)
        const redirect = ss.get('loginRedirect') as any
        if (redirect) ss.remove('loginRedirect')
        router.push((redirect as string) || '/projects')
    } catch (error: any) {
        ms.error(error.message || t('auth.verifyFailed'))
    } finally {
        loading.value = false
    }
}

function handleBackToLogin() {
    authStore.setToken('')
    authStore.removeToken()
    emit('changeLoginType', 'phoneVerify')
}

// 切换到任务模式
function enterTaskMode() {
    mode.value = 'task'
    currentStep.value = 1
    // 随机选择一个文案展示
    promoIndex.value = Math.floor(Math.random() * promoTexts.value.length)
}

// 切换回输入模式
function backToInput() {
    mode.value = 'input'
    nextTick(() => {
        focusInput()
    })
}

onMounted(() => {
    focusInput()
})

// 任务 Step 1: 随机复制推荐文案
function handleStep1() {
    navigator.clipboard.writeText(displayPromoText.value).then(() => {
        ms.success(t('auth.copied'))
        setTimeout(() => {
            currentStep.value = 2
        }, 800)
    })
}

// 任务 Step 2: 验证链接
async function handleStep2() {
    taskLoading.value = true
    try {
        const res: any = await fetchGenTaskCode(taskLink.value)
        const claim = res.data || res
        if (claim.status === 'approved') {
            generatedCode.value = claim.code
            currentStep.value = 3
        } else {
            ms.info(claim.status === 'pending' ? '作品已提交审核，稍后可再次查看审核结果。' : '此申请已结束，请联系运营人员。')
        }
    } catch (error: any) {
        ms.error(error.message || '无法提交任务审核')
    } finally {
        taskLoading.value = false
    }
}

function handleCopyCode(val: string) {
    navigator.clipboard.writeText(val).then(() => {
        ms.success(t('auth.copied'))
    })
}

</script>

<template>
  <div class="activation-container z-50">
     <transition name="fade-slide-view" mode="out-in">
        <!-- 模式一：手动输入激活码 -->
        <div v-if="mode === 'input'" key="input-view" class="view-wrapper">
             <h2 class="activation-title">{{ t('auth.activationTitle') }}</h2>
             <p class="activation-subtitle">{{ t('auth.activationSubtitle') }}</p>

             <div class="code-input-wrapper mb-10" @click="focusInput">
                <div class="code-box-container">
                    <div
                      v-for="i in 8"
                      :key="i"
                      class="code-box"
                      :class="{ 'active': isFocused && code.length === i - 1, 'filled': code.length >= i }"
                    >
                        {{ code[i-1] || '' }}
                    </div>
                </div>
                <input
                    ref="inputRef"
                    v-model="code"
                    type="text"
                    class="hidden-input"
                    maxlength="8"
                    @input="handleInput"
                    @focus="isFocused = true"
                    @blur="isFocused = false"
                />
             </div>

             <div class="button-container">
                 <button
                    class="action-btn"
                    :class="{ 'opacity-50 pointer-events-none': loading }"
                    @click="handleSubmit()"
                 >
                    <span v-if="!loading" class="btn-text">{{ t('auth.verifyCode') }}</span>
                    <span v-else class="btn-text">{{ t('auth.verifying') }}</span>
                 </button>
             </div>

             <div class="footer-links">
                <button class="link-item" @click="handleBackToLogin">{{ t('auth.backToLogin') }}</button>
                <span class="separator">|</span>
                <button class="link-item highlight" @click="enterTaskMode">{{ t('auth.getInviteCode') }}</button>
             </div>
        </div>

        <!-- 模式二：获取资格任务流 -->
        <div v-else key="task-view" class="view-wrapper task-view">
             <h2 class="activation-title">{{ t('auth.getTaskTitle') }}</h2>

             <!-- Stepper Indicator -->
             <div class="stepper-bar">
                 <div class="step-dot" :class="{ active: currentStep >= 1 }">1</div>
                 <div class="step-line" :class="{ active: currentStep >= 2 }"></div>
                 <div class="step-dot" :class="{ active: currentStep >= 2 }">2</div>
                 <div class="step-line" :class="{ active: currentStep >= 3 }"></div>
                 <div class="step-dot" :class="{ active: currentStep >= 3 }">3</div>
             </div>

             <div class="task-content">
                 <!-- Step 1 Content -->
                 <transition name="fade" mode="out-in">
                    <div v-if="currentStep === 1" key="step1" class="step-inner">
                        <h4 class="step-title">{{ t('auth.step1Title') }}</h4>
                        <p class="step-desc">{{ t('auth.step1Desc') }}</p>
                        <div class="copy-box">
                            "{{ displayPromoText }}"
                        </div>
                        <button class="task-btn" @click="handleStep1">
                            {{ t('auth.copyAndDownload') }}
                        </button>
                    </div>

                    <!-- Step 2 Content -->
                    <div v-else-if="currentStep === 2" key="step2" class="step-inner">
                        <h4 class="step-title">{{ t('auth.step2Title') }}</h4>
                        <div class="input-group">
                            <input
                                v-model="taskLink"
                                type="text"
                                class="task-input"
                                :placeholder="t('auth.step2Placeholder')"
                                :disabled="taskLoading"
                            />
                            <button
                                class="task-btn verify-btn"
                                :class="{ loading: taskLoading }"
                                @click="handleStep2"
                            >
                                <span v-if="!taskLoading">{{ t('auth.verifyLink') }}</span>
                                <span v-else class="loading-text">
                                    <span class="dot-ani"></span> {{ t('auth.verifyingLink') }}
                                </span>
                            </button>
                        </div>
                    </div>

                    <!-- Step 3 Content -->
                    <div v-else key="step3" class="step-inner success-step">
                        <div class="success-icon">✓</div>
                        <h4 class="step-title">{{ t('auth.step3Title') }}</h4>
                        <p class="step-desc">{{ t('auth.step3Desc') }}</p>

                        <div class="result-code-card">
                            <div class="code-display">
                                <span class="val">{{ generatedCode }}</span>
                            </div>
                            <button class="copy-icon-btn" @click="handleCopyCode(generatedCode)">
                                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
                            </button>
                        </div>
                    </div>
                 </transition>
             </div>

             <div class="footer-links">
                <button class="link-item" @click="backToInput">{{ t('auth.backToVerify') }}</button>
             </div>
        </div>
     </transition>
  </div>
</template>

<style scoped>
.activation-container {
    padding: 10px 0;
    min-height: 380px;
    display: flex;
    flex-direction: column;
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}

.view-wrapper {
    width: 100%;
}

.activation-title {
    font-size: 24px;
    font-weight: 600;
    text-align: center;
    margin-bottom: 8px;
    color: #fff;
}

.activation-subtitle {
    color: #888;
    text-align: center;
    margin-bottom: 40px;
    font-size: 14px;
}

/* Code Input Styles */
.code-input-wrapper { position: relative; cursor: text; }
.code-box-container { display: flex; justify-content: space-between; gap: 8px; }
.code-box {
    width: 42px; height: 52px; background: #111; border: 1px solid #222; border-radius: 6px;
    display: flex; align-items: center; justify-content: center; font-size: 20px; color: #edcf83;
    transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}
.code-box.active { border-color: #edcf83; box-shadow: 0 0 12px rgba(237,207,131, 0.15); }

.hidden-input { position: absolute; top: 0; left: 0; width: 100%; height: 100%; opacity: 0; cursor: text; }

/* Button Styles */
.action-btn {
    width: 100%; height: 52px; background-color: #edcf83; color: #000; border: none; border-radius: 6px;
    font-weight: 600; font-size: 16px; cursor: pointer; transition: all 0.3s ease;
    box-shadow: 0 4px 20px rgba(237,207,131, 0.2); position: relative; overflow: hidden;
}
.action-btn:hover { background-color: #00EBA9; box-shadow: 0 0 30px rgba(237,207,131, 0.35); }

/* Task View Stepper */
.stepper-bar {
    display: flex; align-items: center; justify-content: center; margin: 20px 0 30px; gap: 8px;
}
.step-dot {
    width: 24px; height: 24px; border-radius: 50%; background: #221a1a; color: #444;
    display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 600;
    transition: all 0.3s; border: 1px solid #333;
}
.step-dot.active { background: #edcf83; color: #000; border-color: #edcf83; box-shadow: 0 0 10px rgba(237,207,131, 0.3); }
.step-line { width: 40px; height: 2px; background: #222; transition: all 0.3s; }
.step-line.active { background: #edcf83; }

/* Step Content Styles */
.step-inner { text-align: center; padding: 0 10px; }
.step-title { font-size: 18px; color: #fff; margin-bottom: 12px; }
.step-desc { font-size: 14px; color: #888; margin-bottom: 20px; line-height: 1.5; }

.copy-box {
    background: #0a0a0a; border: 1px solid #1a1a1a; padding: 16px; border-radius: 8px;
    font-size: 13px; color: #888; margin-bottom: 24px; text-align: left;
    max-height: 180px; overflow-y: auto; white-space: pre-wrap; line-height: 1.6;
}

.result-code-card {
    display: flex; align-items: center; background: #111; border: 1px solid #222;
    border-radius: 10px; padding: 16px 20px; gap: 16px; margin-top: 20px;
    box-shadow: inset 0 0 20px rgba(237,207,131, 0.05);
}
.code-display { flex: 1; text-align: left; display: flex; flex-direction: column; }
.code-display .label { font-size: 10px; color: #555; letter-spacing: 1px; margin-bottom: 4px; }
.code-display .val { font-size: 24px; font-weight: 700; color: #edcf83; font-family: 'JetBrains Mono', monospace; letter-spacing: 2px; }

.copy-icon-btn {
    width: 52px; height: 52px; background: #222; border: 1px solid #333; border-radius: 8px;
    color: #fff; display: flex; align-items: center; justify-content: center; cursor: pointer;
    transition: all 0.2s;
}
.copy-icon-btn:hover { background: #333; border-color: #444; color: #edcf83; transform: translateY(-2px); }
.copy-icon-btn:active { transform: translateY(0); scale: 0.95; }

.task-btn {
    width: 100%; height: 48px; background: #1a1a1a; color: #fff; border: 1px solid #333;
    border-radius: 6px; font-weight: 500; cursor: pointer; transition: all 0.2s;
}
.task-btn:hover { background: #252525; border-color: #444; }

.task-input {
    width: 100%; height: 48px; background: #111; border: 1px solid #222; border-radius: 6px;
    padding: 0 16px; color: #fff; margin-bottom: 16px; transition: border-color 0.2s;
}
.task-input:focus { border-color: #edcf83; outline: none; }

.verify-btn.loading { background: #111; border-color: #222; color: #555; cursor: wait; }

.success-icon {
    width: 50px; height: 50px; background: #edcf83; color: #000; border-radius: 50%;
    display: flex; align-items: center; justify-content: center; font-size: 24px;
    margin: 0 auto 16px; box-shadow: 0 0 20px rgba(237,207,131, 0.4);
}

/* Footer Links */
.footer-links { margin-top: 32px; display: flex; justify-content: center; align-items: center; gap: 16px; }
.link-item { color: #666; background: none; border: none; cursor: pointer; font-size: 13px; transition: color 0.2s; }
.link-item:hover { color: #fff; }
.link-item.highlight { color: #edcf83; font-weight: 500; }
.separator { color: #333; }

/* Animations */
.fade-slide-view-enter-active, .fade-slide-view-leave-active { transition: all 0.3s ease; }
.fade-slide-view-enter-from { opacity: 0; transform: translateX(20px); }
.fade-slide-view-leave-to { opacity: 0; transform: translateX(-20px); }

.fade-enter-active, .fade-leave-active { transition: opacity 0.2s ease; }
.fade-enter-from, .fade-leave-to { opacity: 0; }

.loading-text { display: flex; align-items: center; justify-content: center; gap: 10px; }
.dot-ani::after {
  content: '';
  animation: dots 1.5s infinite;
}
@keyframes dots {
  0% { content: '.'; }
  33% { content: '..'; }
  66% { content: '...'; }
}
</style>
