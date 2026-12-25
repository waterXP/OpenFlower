<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRouter, useRoute } from "vue-router";
import Wallet from "./components/wallet.vue";
import Invite from "./components/invite.vue";
import { useBasicLayout } from "@/hooks/useBasicLayout";
import { useAuthStore } from "@/store";
import user from "./components/user.vue";
import userCenterMenu from "./components/userCenterMenu.vue";
import userInfoCard from "./components/userInfoCard.vue";
import userCenterNav from "./components/userCenterNav.vue";
import WishLayoutSilder from "@/components/common/WishLayoutSilder.vue";
import SignIng from "./components/SignIng.vue";
import ModelsellSettings from '@/components/common/Setting/Modelsell.vue'
import { useModelsellMode } from '@/composables/useModelsellMode'
import { accountFeatures } from '@/constants/accountFeatures'
import { t } from "@/locales";

const authStore = useAuthStore();
const route = useRoute();
const router = useRouter();
const loading = ref(true);
const isLogin = computed(() => authStore.isLogin);
const { status: modelsellStatus, loadModelsellMode } = useModelsellMode()
const isApiMode = computed(() => modelsellStatus.value?.executionMode === 'modelsell_key')

const globalConfig = computed(() => authStore.globalConfig);

const { isMobile } = useBasicLayout();
function checkRoute() {
  if (isLogin.value) return;
  authStore.setLoginDialog(true);
}

setTimeout(() => {
  loading.value = false;
}, 500);
const activeMenu = ref<MenuType>("user");
const mobileActiveMenu = ref<MenuType | undefined>();
watch(
  () => mobileActiveMenu.value,
  (val) => {
    activeMenu.value = val ?? "user";
  }
);
const mobileActiveMenuTitle = computed(() => {
  const menu = menuList.value.find(
    (menu) => menu.key === mobileActiveMenu.value
  );
  return menu?.title;
});
const changeMenu = (menu: MenuType) => {
  router.push({ query: { tab: menu } });
  activeMenu.value = menu;
  if (isMobile) {
    mobileActiveMenu.value = menu;
  }
};

export type MenuType =
  | "user"
  // 钱包
  | "wallet"
  | "modelsell"
  // 邀请好友
  | "invite"
  | "signing";
const menuList = computed(() => [
  {
    key: "user" as MenuType,
    title: t('userCenter.accountSettings'),
    icon: "ion:people",
    component: user,
    show: true,
  },
  {
    key: "modelsell" as MenuType,
    title: "模型配置",
    icon: "ri:key-2-line",
    component: ModelsellSettings,
    show: true,
  },
  {
    key: "wallet" as MenuType,
    title: t('userCenter.myWallet'),
    icon: "material-symbols:wallet",
    component: Wallet,
    show: !authStore.userInfo?.km && accountFeatures.rights && !isApiMode.value && globalConfig.value.packageStatus == "1",
  },
  {
    key: "signing" as MenuType,
    title: t('userCenter.signInReward'),
    icon: "mingcute:calendar-line",
    component: SignIng,
    show: !authStore.userInfo?.km && !isApiMode.value && globalConfig.value.signInStatus == "1",
  },
  {
    key: "invite" as MenuType,
    title: t('userCenter.personalCenter'),
    icon: "fluent:people-team-48-filled",
    component: Invite,
    show: true,
  },
]);
const rendermenuList = computed(() => {
  return menuList.value.filter((menu) => menu.show);
});
const activeComponent = computed(() => {
  const menu = menuList.value.find((menu) => menu.key === activeMenu.value);
  return menu?.show ? menu?.component : undefined;
});

onMounted(() => {
  checkRoute();
  if (isLogin.value) loadModelsellMode().catch(() => undefined)
  const tab = rendermenuList.value.find(menu => menu.key === route.query.tab)
  activeMenu.value = tab?.key ?? 'user'
  mobileActiveMenu.value = isMobile.value ? tab?.key : undefined
});
watch(isApiMode, (apiMode) => {
  if (apiMode && !['user', 'modelsell'].includes(activeMenu.value)) changeMenu('modelsell')
})
</script>

<template>
  <WishLayoutSilder v-if="!isMobile && isLogin" :width="230">
    <template v-slot:slider>
      <div class="div p-[20px]">
        <div
          class="flex flex-col font-bold gap-4 justify-center items-center text-[12px]"
        >
          <div
            class="flex primaryRadius gap-[5px] items-center cursor-pointer transition-all ease-linear duration-500 hover:bg-[--buttonTeritaryColor] dark:hover:bg-[--darkPrimaryColor] px-[15px] py-[8px] w-[100%]"
            :class="
              activeMenu === menu.key
                ? 'bg-[--buttonTeritaryColor] dark:bg-[--darkPrimaryColor] text-[--primaryColor] dark:text-[#fff]'
                : ''
            "
            @click="changeMenu(menu.key)"
            v-for="menu in rendermenuList"
            :key="menu.key"
          >
            <SvgIcon :icon="menu.icon" />
            <span>{{ menu.title }}</span>
          </div>
        </div>
      </div>
    </template>

      <template v-slot:content>
      <div class="flex w-full h-full bg-[#F7F7FA] dark:bg-[#353944]">
          <component :is="activeComponent" />
      </div>
    </template>

  </WishLayoutSilder>
  <div
    class="w-full h-full flex justify-center items-center"
    v-if="!isLogin && !isMobile"
  >
    <n-button @click="authStore.setLoginDialog(true)" type="primary">
      去登录
    </n-button>
  </div>
  <div class="flex w-full h-full" v-if="isMobile">
    <div
      class="w-full h-full flex justify-center items-center"
      v-if="isMobile && !isLogin"
    >
      <n-button @click="authStore.setLoginDialog(true)" type="primary">
        去登录
      </n-button>
    </div>
    <div
      class="flex w-full p-4 bg-[#F7F7FA] dark:bg-[#353944]"
      v-if="isMobile && !mobileActiveMenu && isLogin"
    >
      <div
        class="flex bg-[#fff] dark:bg-[#1C1E24] primaryRadius p-4 w-full flex-col"
      >
        <userInfoCard />
        <div class="flex flex-col py-3">
          <userCenterMenu
            :menuList="rendermenuList"
            :activeMenu="activeMenu"
            @changeMenu="changeMenu"
          />
        </div>
      </div>
    </div>
    <div
      class="w-full bg-[#F8F8FF] dark:bg-[#353944] overflow-y-auto"
      v-if="isMobile && mobileActiveMenu && isLogin"
    >
      <div class="flex flex-col bg-[#fff] dark:bg-[#353944] w-full h-full p-4">
        <userCenterNav
          v-model:active-menu="mobileActiveMenu"
          :title="mobileActiveMenuTitle"
        />
        <component :is="activeComponent" />
      </div>
    </div>
  </div>
</template>
