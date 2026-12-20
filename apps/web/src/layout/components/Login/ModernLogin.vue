<script setup lang="ts">
import KmLogin from "@/views/login/KmLogin.vue";
import { NModal, NTabPane, NTabs, TabsInst } from "naive-ui";
import { computed, ref, nextTick, onMounted, watch } from "vue";
import Email from "@/views/login/components/Login/Email.vue";
import Phone from "@/views/login/components/Login/Phone.vue";
import InputCode from "@/views/login/components/Login/InputCode.vue";
import loginBackdrop from "@openflower/ui/home/assets/flower-bloom.jpg";
import { useAuthStore } from "@/store";
import { useBasicLayout } from "@/hooks/useBasicLayout";
import { resolveLoginMethods } from "@/views/login/components/Login/loginMethods";
import OtherLoginMethods from "@/views/login/components/Login/OtherLoginMethods.vue";

const authStore = useAuthStore();
const { isMobile } = useBasicLayout();
const props = defineProps<{ leftVideoSrc?: string; leftVideoPoster?: string }>();
const tabsRef = ref<TabsInst | null>(null);
const tabName = ref("email");
const isCheck = ref(true);

// Localization Logic
const isInternational = ref(false);

onMounted(() => {
  // Simple check for non-Chinese locale
  if (navigator.language && !navigator.language.toLowerCase().includes('zh')) {
    isInternational.value = true;
  }
});

// 已取消邀请码验证机制，保留代码供后续恢复
// watch(() => authStore.loginDialog, (val) => {
//   if (val && authStore.isLogin && authStore.userInfo?.status === 0) {
//     tabName.value = "activate";
//   }
// });

function handleCloseDialog() {
  authStore.setLoginDialog(false);
}

function changeLoginType(type: string) {
    tabName.value = type === "activate" || renderTabs.value.some(tab => tab.name === type)
      ? type
      : renderTabs.value[0]?.name || "";
    nextTick(() => {
      tabsRef.value?.syncBarPosition();
    });
}

const formComponents = { email: Email, phoneVerify: Phone };
const renderTabs = computed(() => resolveLoginMethods(authStore.globalConfig, isInternational.value)
  .map(method => ({ ...method, component: formComponents[method.name] })));

const currentTab = computed(() => renderTabs.value.find(t => t.name === tabName.value));

watch(renderTabs, (tabs) => {
  if (tabName.value !== "activate" && !tabs.some(t => t.name === tabName.value)) {
    tabName.value = tabs[0]?.name || "";
  }
}, { immediate: true });

</script>

<template>
  <NModal
    v-model:show="authStore.loginDialog"
    :style="{ width: isMobile ? '95%' : '900px', maxWidth: '900px' }"
    :mask-closable="true"
    :on-after-leave="handleCloseDialog"
  >
    <KmLogin v-if="authStore.globalConfig.kmLogin?.enabled" modal :video="props.leftVideoSrc" @close="handleCloseDialog" />
    <div v-else class="flex bg-white dark:bg-[#1e1e20] rounded-2xl overflow-hidden shadow-2xl min-h-[550px]">

      <!-- Left Side: Branding (Hidden on Mobile) -->
      <div v-if="!isMobile" class="w-5/12 bg-cover bg-center relative hidden md:flex flex-col justify-between p-8"
           :style="{ backgroundImage: `url(${loginBackdrop})` }">
        <video v-if="props.leftVideoSrc" :src="props.leftVideoSrc" :poster="props.leftVideoPoster" autoplay muted loop playsinline preload="auto" class="absolute inset-0 w-full h-full object-cover"></video>
        <div class="absolute inset-0 bg-black/30 backdrop-blur-[2px]"></div>

        <div class="relative z-10">
           <!-- Logo placeholder -->
           <div class="text-white font-bold text-2xl tracking-wide">OpenFlower</div>
        </div>

        <div class="relative z-10 text-white">
            <h2 class="text-3xl font-bold mb-4">Unleash Your Creativity</h2>
            <p class="text-gray-200 text-sm leading-relaxed">
                Join thousands of creators using AI to generate art, text, and more.
            </p>
        </div>
      </div>

      <!-- Right Side: Login Form -->
      <div class="flex-1 flex flex-col p-8 md:p-12 relative">
        <!-- Close Button -->
        <button class="close-btn" @click="handleCloseDialog">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <path d="M18 6L6 18M6 6l12 12"></path>
          </svg>
        </button>

        <div class="flex-1 flex flex-col justify-center max-w-[400px] mx-auto w-full">

            <h3 class="text-2xl font-bold text-gray-900 dark:text-white mb-2">
                {{ isInternational ? 'Welcome Back' : '欢迎回来' }}
            </h3>
            <p class="text-gray-500 dark:text-gray-400 mb-8 text-sm">
                {{ isInternational ? 'Please enter your details to sign in.' : '请填写您的详细信息以登录。' }}
            </p>

            <!-- Tabs -->
            <!-- Activation Code Input & Login Tabs -->
              <div v-if="tabName === 'activate'" key="activate">
                  <InputCode :isInternational="isInternational" @changeLoginType="changeLoginType" />
              </div>

              <div v-else key="login">
                <NTabs
                  v-if="renderTabs.length"
                  ref="tabsRef"
                  type="segment"
                  v-model:value="tabName"
                  :animated="false"
                  class="mb-6 custom-tabs"
                >
                  <NTabPane
                    v-for="tab in renderTabs"
                    :key="tab.name"
                    :name="tab.name"
                  >
                    <template #tab>{{ tab.label }}</template>
                  </NTabPane>
                </NTabs>

                <!-- Form Component -->
                <div v-if="currentTab" class="min-h-[320px]">
                    <component
                        :is="currentTab.component"
                        v-model:is-check="isCheck"
                        :isInternational="isInternational"
                        :allow-login="currentTab.allowLogin"
                        :allow-register="currentTab.allowRegister"
                        @changeLoginType="changeLoginType"
                    />
                </div>
              </div>

            <OtherLoginMethods class="mt-8" :is-international="isInternational" />

        </div>
      </div>
    </div>
  </NModal>
</template>

<style scoped>
/* Close Button style from ActivityDialog */
.close-btn {
  position: absolute;
  top: 20px;
  right: 20px;
  width: 32px;
  height: 32px;
  background: rgba(255, 255, 255, 0.05);
  border: none;
  border-radius: 50%;
  color: #666;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.2s;
  z-index: 50;
}

.close-btn:hover {
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
  transform: rotate(90deg);
}

/* Add any specific overrides if needed */
:deep(.n-tabs-nav--segment-type) {
    background-color: transparent;
}
:deep(.n-tabs-nav-scroll-content) {
    background-color: #f3f4f6;
    border-radius: 8px;
    padding: 4px;
}
:deep(.dark .n-tabs-nav-scroll-content) {
    background-color: #2c2c2e;
}
:deep(.n-tabs-tab--active) {
    background-color: var(--brand-accent) !important;
    color: var(--brand-on-accent) !important;
    box-shadow: 0 1px 3px rgba(0,0,0,0.1);
    font-weight: 600;
}
:deep(.dark .n-tabs-tab--active) {
    background-color: var(--brand-accent) !important;
    color: var(--brand-on-accent) !important;
}

</style>
