<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useElementSize } from "@vueuse/core";
import { NLayoutContent, useMessage } from "naive-ui";
import { useRoute, useRouter } from "vue-router";
import SiderBar from "./siderBar/index.vue";
import FooterBar from "./footerBar/index.vue";
import Login from "./components/Login/ModernLogin.vue";
import PayDialog from "./components/PayDialog.vue";
import GoodsDialog from "./components/GoodsDialog.vue";
import NoticeDialog from "./components/NoticeDialog.vue";
import SignInDialog from "./components/SignInDialog.vue";
import ModelDialog from "./components/modelDialog.vue";
import ActivityDialog from "./components/ActivityDialog.vue";
import { useBasicLayout } from "@/hooks/useBasicLayout";
import { useAppStore, useAuthStore, useGlobalStoreWithOut } from "@/store";
import Loading from "@/components/base/Loading.vue";
import UserInfo from "./components/UserInfo.vue";
import Nav from "./components/Nav.vue";
import { resolveLayoutHeaderMode } from "./headerVisibility";
import { isHomePath, resolvePostLoginPath } from "@/router/paths";
import { ss } from "@/utils/storage";

const authStore = useAuthStore();
const route = useRoute();
const router = useRouter();
const useGlobalStore = useGlobalStoreWithOut();
const appStore = useAppStore();
const ms = useMessage();
const payDialog = computed(() => useGlobalStore.payDialog);
const goodsDialog = computed(() => useGlobalStore.goodsDialog);
const noticeDialog = computed(() => useGlobalStore.noticeDialog);
const signInDialog = computed(() => useGlobalStore.signInDialog);
const modelDialog = computed(() => useGlobalStore.modelDialog);
const activityDialog = computed(() => useGlobalStore.activityDialog);
const { isMobile } = useBasicLayout();
const loginDialog = computed(() => authStore.loginDialog);
const globalConfigLoading = computed(() => authStore.globalConfigLoading);
const theme = computed(() => appStore.theme);
const bgColor = computed(() => (theme.value === "dark" ? "#24272e" : "#fff"));
const authorizedLogin = computed(() => authStore.isAuthorizedLogin);

async function handleCheckOtherLoginByToken() {
  if (route.query.googleSignIn !== '1') return;
  await router.replace({ path: route.path, query: { ...route.query, googleSignIn: undefined } });
  try {
    const base = String(import.meta.env.VITE_GLOB_API_URL || '/api').replace(/\/$/, '');
    const response = await fetch(`${base}/auth/google/session`, { method: 'POST', credentials: 'include' });
    const result = await response.json();
    if (!response.ok || !result.success || typeof result.data !== 'string') return;
    authStore.setToken(result.data);
    await authStore.getUserInfo();
    if (isHomePath(route.path) && authStore.userInfo.username) {
      const target = ss.get('loginRedirect');
      ss.remove('loginRedirect');
      await router.replace(resolvePostLoginPath(target));
    }
    ms.success("账户登录成功、开始体验吧！");
  } catch {}

}

onMounted(handleCheckOtherLoginByToken);

const getMobileMainClass = computed(() => {
  if (isMobile.value) return ["rounded-none", "shadow-none"];
  return ["dark:border-neutral-800"];
});

const getMobileLayoutClass = computed(() => {
  if (isMobile.value) return ["flex-col"];
  return ["dark:border-neutral-800"];
});

const hideSideNav = computed(() => {
  const path = route.path;
  return (
    path.startsWith("/canvas") ||
    path.startsWith("/menu/") ||
    path === "/chat" ||
    path === "/creative-chat" ||
    path === "/image" ||
    path === "/video" ||
    path === "/music" ||
    path === "/audio" ||
    path === "/modeling" ||
    path === "/home" ||
    path === "/explore" ||
    path === "/projects"
  );
});

const headerMode = computed(() => resolveLayoutHeaderMode(route.path, authStore.isEmbeddedAuthorizedLogin));
const showTopNav = computed(() => headerMode.value === 'navigation');
const showAccountControl = computed(() => headerMode.value === 'account');
const accountControl = ref<HTMLElement | null>(null);
const { width: accountWidth } = useElementSize(accountControl, undefined, { box: 'border-box' });
</script>

<template>
  <div class="app-layout h-full dark:bg-[#24272e] transition-all" :class="{ 'app-layout--with-nav': showTopNav }">
    <Nav v-if="showTopNav" show-user />
    <div class="h-full overflow-hidden">
      <Loading v-if="globalConfigLoading" :bg-color="bgColor" />
      <div v-if="showAccountControl && !globalConfigLoading" ref="accountControl" class="layout-account-control">
        <UserInfo show-user account-only />
      </div>
      <div
        class="z-40 transition flex h-full relative"
        :class="getMobileLayoutClass"
        :style="showAccountControl ? { '--studio-account-space': `${accountWidth + 24}px` } : undefined"
      >
        <SiderBar v-if="!isMobile && !hideSideNav" />
        <NLayoutContent
          class="h-full"
          style="flex: 1"
          :class="getMobileMainClass"
        >
          <RouterView v-slot="{ Component, route }">
            <!-- <keep-alive> -->
            <component :is="Component" :key="route.fullPath" />
            <!-- </keep-alive> -->
          </RouterView>
        </NLayoutContent>
        <FooterBar v-if="isMobile && !hideSideNav" />
      </div>
      <Login v-if="!authorizedLogin" :visible="loginDialog" />
      <PayDialog :visible="payDialog" />
      <GoodsDialog :visible="goodsDialog" />
      <NoticeDialog :visible="noticeDialog" />
      <SignInDialog :visible="signInDialog" />
      <ModelDialog :visible="modelDialog" />
      <ActivityDialog :visible="activityDialog" />
    </div>
  </div>
</template>

<style scoped>
.app-layout {
  --app-header-height: 0px;
  box-sizing: border-box;
  padding-top: var(--app-header-height);
}
.app-layout--with-nav {
  --app-header-height: 64px;
}
.layout-account-control {
  position: fixed;
  top: 10px;
  right: 16px;
  /* Page content stays at 0-40; modal and image-preview layers start at 2000. */
  z-index: 100;
  display: flex;
  min-height: 44px;
  align-items: center;
  padding: 5px 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 8px;
  background: rgba(12, 12, 14, 0.92);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
  backdrop-filter: blur(12px);
}

@media (max-width: 720px) {
  .layout-account-control {
    top: 8px;
    right: 8px;
    max-width: calc(100vw - 16px);
  }
}
</style>
