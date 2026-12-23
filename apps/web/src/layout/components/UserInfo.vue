<script setup lang="ts">
import { defineAsyncComponent, ref } from "vue";
import { useBasicLayout } from "@/hooks/useBasicLayout";
import { useAppStore, useGlobalStoreWithOut } from "@/store";
import { SvgIcon } from "@/components/common";
import { useAuthStore } from "@/store";
import { useIsDark } from "@/hooks/useIsDark";
import WishAvatar from "./WishAvatar.vue";
import { useRouter } from "vue-router";
import PayModal from "./PayModal.vue";
import { useToRefsAppStore } from "@/store/wishAppStore";
import { NBadge, NModal, NMenu, NButton, useMessage } from "naive-ui";
import { fetchGetPackageAPI } from "@/api/crami";
import Wallet from '@/views/userCenter/components/wallet.vue'
import UserCenter from '@/views/userCenter/index.vue'
import AccountSettings from '@/views/userCenter/components/user.vue'
import ModelsellSettings from '@/components/common/Setting/Modelsell.vue'
import type { ModelsellExecutionMode } from '@/api/modelsell'
import { useModelsellMode } from '@/composables/useModelsellMode'
import { accountFeatures } from '@/constants/accountFeatures'

import { t } from '@/locales';

const TeamSettings = defineAsyncComponent(() => import('@/views/team/settings.vue'))

// 获取当前语言
const currentLang = computed(() => appStore.language)
const isEnglish = computed(() => currentLang.value === 'en-US')

// 获取多语言套餐名称
function getPkgName(item: any) {
  if (isEnglish.value && item?.name_en) return item.name_en
  return item?.name || ''
}
// 获取多语言套餐描述
function getPkgDes(item: any) {
  if (isEnglish.value && item?.des_en) return item.des_en
  return item?.des || ''
}

const { todayIsSign } = useToRefsAppStore();
const authStore = useAuthStore();
const globalConfig = computed(() => authStore.globalConfig);
const { isMobile } = useBasicLayout();
const useGlobalStore = useGlobalStoreWithOut();
const props = defineProps<{
  showUser?: boolean;
  accountOnly?: boolean;
}>();
const isDark = useIsDark();
const router = useRouter();
const appStore = useAppStore();
const userInfo = computed(() => authStore.userInfo);
const userBalance = computed(() => authStore.userBalance);
const sumMjCount = computed(() => userBalance.value.sumDrawMjCount);
const currentPackageId = computed(() => Number((userBalance.value as any)?.packageId) || 0)
// viewer

const isLogin = computed(() => authStore.isLogin);
const {
  status: modelsellStatus,
  executionMode,
  loading: modelsellModeLoading,
  switching: modelsellModeSwitching,
  loadModelsellMode,
  resetModelsellMode,
  switchModelsellMode,
} = useModelsellMode()
const executionModeLabel = computed(() => {
  if (!modelsellStatus.value) return '模式加载中'
  return executionMode.value === 'modelsell_key' ? '自有KEY' : '平台订阅'
})
const isApiMode = computed(() => modelsellStatus.value?.executionMode === 'modelsell_key')
const isPlatformMode = computed(() => modelsellStatus.value?.executionMode === 'platform_subscription')
const showSubscriptions = computed(() => accountFeatures.subscriptions && isPlatformMode.value)
const showRights = computed(() => accountFeatures.rights && isPlatformMode.value)
const showTeamSettings = computed(() => accountFeatures.teamSettings && isPlatformMode.value)
const payModalShow = ref(false);
const walletModalShow = ref(false);
const userCenterModalShow = ref(false);
const accountModalShow = ref(false);
const accountTab = ref<'subscribe' | 'personal' | 'modelsell' | 'team' | 'rights'>('personal')
const accountMenuOptions = computed(() => [
  { label: t('userCenter.accountManagement'), key: 'personal' },
  { label: '模型配置', key: 'modelsell' },
  { label: t('userCenter.subscription'), key: 'subscribe', show: showSubscriptions.value },
  { label: t('userCenter.myRights'), key: 'rights', show: showRights.value },
  { label: t('userCenter.teamSettings'), key: 'team', show: showTeamSettings.value },
].filter(item => item.show !== false))

const packageList = ref<any[]>([])
async function queryPackages() {
  const res: any = await fetchGetPackageAPI({ status: 1, size: 30 })
  packageList.value = res?.data?.rows || []
}
const subscribePeriod = ref<'monthly' | 'yearly' | 'recharge'>('monthly')
const filteredPackageList = computed(() => {
  if (!packageList.value?.length) return []
  const days = (p: any) => Number(p.days)
  if (subscribePeriod.value === 'monthly') {
    return packageList.value.filter((p: any) => days(p) > 0 && days(p) <= 35)
  }
  if (subscribePeriod.value === 'yearly') {
    const list = packageList.value.filter((p: any) => days(p) > 35)
    const enterprisePkg = {
      name: t('userCenter.enterpriseCustom'),
      price: t('userCenter.customPrice'),
      days: 365,
      drawMjCount: t('userCenter.asNeeded'),
      model3Count: 0,
      model4Count: 0,
      des: `<ul class="space-y-2"><li>${t('userCenter.dedicatedCreditsPool')}</li><li>${t('userCenter.apiIntegration')}</li><li>${t('userCenter.privateDeployment')}</li><li>${t('userCenter.enterpriseSLA')}</li></ul>`,
      isEnterprise: true
    }
    return [...list, enterprisePkg]
  }
  return packageList.value.filter((p: any) => days(p) === -1)
})
const maxTabDrawMj = computed(() => {
  const nums = filteredPackageList.value
    .map((p: any) => Number(p.drawMjCount))
    .filter((n: number) => !Number.isNaN(n))
  return nums.length ? Math.max(...nums) : 0
})
function progressPercent(item: any) {
  const num = Number(item.drawMjCount)
  const max = maxTabDrawMj.value
  if (!max || Number.isNaN(num) || item.isEnterprise) return '100%'
  const pct = Math.min(100, Math.max(0, (num / max) * 100))
  return `${pct}%`
}
watch(accountTab, (v) => {
  if (v === 'subscribe' && showSubscriptions.value) queryPackages()
})
watch(isApiMode, (apiMode) => {
  if (!apiMode) return
  if (['subscribe', 'rights', 'team'].includes(accountTab.value)) accountTab.value = 'modelsell'
  payModalShow.value = false
  walletModalShow.value = false
})

// 头像菜单相关
const showAvatarMenu = ref(false)

const message = useMessage()
async function selectExecutionMode(mode: ModelsellExecutionMode) {
  if (!accountFeatures.personalKey) return
  if (mode === executionMode.value) return
  if (mode === 'modelsell_key' && !modelsellStatus.value?.hasApiKey) {
    accountTab.value = 'modelsell'
    accountModalShow.value = true
    showAvatarMenu.value = false
    message.warning('请先配置自有KEY')
    return
  }
  await switchModelsellMode(mode)
  message.success(mode === 'modelsell_key' ? '已切换为自有KEY模式' : '已切换为平台订阅模式')
}
function handleMyMessages() {
  showAvatarMenu.value = false
  message.info(t('userCenter.featureInDevelopment') || '功能正在开发中')
}

function handleLogout() {
  authStore.logOut()
  window.location.reload()
}
const iconSize = 18;
const renderMenus = computed(() => [
  // {
  // 	show: () => true,
  // 	// tooltip: '切换语言',
  // 	bgColor: '#F5F6F8',
  // 	darkBgColor: '#353944',
  // 	componet: () =>
  // 		h(
  // 			NPopselect,
  // 			{
  // 				class: 'translatePopSelect',
  // 				value: globalLanguage.value,
  // 				options: language.map((item) => {
  // 					return {
  // 						label: item.title,
  // 						value: item.value,
  // 					}
  // 				}),
  // 				scrollable: true,
  // 				onUpdateValue: (value: Translate.language) => {
  // 					changeLanguage(value)
  // 				},
  // 			},
  // 			{
  // 				default: () =>
  // 					h(
  // 						'div',
  // 						{
  // 							class: 'flex items-center justify-center gap-[8px]',
  // 						},
  // 						[
  // 							h(SvgIcon, {
  // 								icon: 'fa-language',
  // 								class: '',
  // 								style: {
  // 									'font-size': iconSize + 'px',
  // 								},
  // 							}),
  // 							!isMobile.value &&
  // 								h(
  // 									'span',
  // 									{
  // 										class: 'text-[11px] font-bold',
  // 									},
  // 									{
  // 										default: () => globalZhLanguage.value,
  // 									}
  // 								),
  // 						]
  // 					),
  // 			}
  // 		),
  // },
  {
    icon: globalConfig.value.customButton3Icon,
    iconSize,
    text: globalConfig.value.customButton3,
    show: () =>
      !isMobile.value &&
      globalConfig.value.customButton3
      ,
    event: () => {
      window.open(globalConfig.value.customButton3Url);
    },
  },
  {
    icon: globalConfig.value.customButton2Icon,
    iconSize,
    text: globalConfig.value.customButton2,
    show: () =>
      !isMobile.value &&
      globalConfig.value.customButton2
      ,
    event: () => {
      window.open(globalConfig.value.customButton2Url);
    }
  },
  {
    icon: globalConfig.value.customButton1Icon,
    iconSize,
    text: globalConfig.value.customButton1,
    show: () =>
      !isMobile.value &&
      globalConfig.value.customButton1
    ,
    event: () => {
      window.open(globalConfig.value.customButton1Url);
    }
  },
  {
    icon: "mingcute:wechat-line",
    iconSize,
    text: t('userCenter.contactService'),
    show: () =>
     !isMobile.value &&
     globalConfig.value.contactStatus == "1"
    ,
    tooltip: t('userCenter.joinCommunity'),
    // bgColor: 'linear-gradient(291deg, #D889FF 22%, #FF7C6D 101%)',
    // darkBgColor: '#353944',
    // textColor: '#d84493',
    event: () => window.open(globalConfig.value.contactUrl),
  },
  {
    icon: "mingcute:calendar-line",
    tooltip: t('userCenter.signInReward'),
    iconSize,
    show: () =>
      props.showUser &&
      isLogin.value &&
      showRights.value &&
      globalConfig.value.signInStatus == "1",
    event: () => router.push("/user-center?tab=signing"),
    componet: () =>
      h(
        NBadge,
        {
          dot: !todayIsSign.value,
          offset: [-2, 5],
          type: "warning",
        },
        {
          default: () =>
            h(SvgIcon, {
              icon: "mingcute:calendar-line",
              style: { "font-size": iconSize + "px" },
            }),
        }
      ),
  },
  /*{
    icon: "mingcute:bell-ringing-line",
    iconSize,
    // text: '公告',
    show: () => true,
    tooltip: t('userCenter.notification'),
    // bgColor: '#F7F7FA',
    // darkBgColor: '#353944',
    event: () => useGlobalStore.updateNoticeDialog(true),
  },*/
  {
    icon: "material-symbols:cloud-download",
    iconSize,
    text: t('userCenter.downloadClient'),
    show: () =>
      props.showUser &&
      isLogin.value &&
      !isMobile.value &&
      globalConfig.value.downStatus == "1",
    tooltip: undefined,
    bgColor: "#f9e5c5",
    darkBgColor: "#f9e5c5",
    textColor: "#613018",
    event: () => {
      window.open(globalConfig.value.downUrl);
    },
  },
  //套餐积分余额
  {
    icon: "lets-icons:lightning-fill",
    iconSize,
    text: sumMjCount.value ? String(sumMjCount.value) : '0',
    show: () =>
      props.showUser &&
      isLogin.value &&
      isPlatformMode.value &&
      !isMobile.value &&
      globalConfig.value.packageStatus == "1",
    tooltip: `${sumMjCount.value ?? 0} ${t('userCenter.credits')}${userBalance.value.expirationTime ? `, ${t('userCenter.creditsExpire').replace('{count}', String(userBalance.value.memberDrawMjCount)).replace('{date}', String(userBalance.value.expirationTime))}` : ''}`,
    bgColor: "#F5F6F8",
    darkBgColor: "#353944",
    event: () => { accountTab.value = 'rights'; accountModalShow.value = true },
  },
  {
    icon: "mingcute:vip-2-line",
    iconSize,
    text: t('userCenter.openMembership'),
    show: () => false,
    tooltip: undefined,
    bgColor: "#f9e5c5",
    darkBgColor: "#f9e5c5",
    textColor: "#613018",
    event: () => router.push("/pay"),
  },
  ] as any[]);

const openTeamHandler = () => {
  if (!showTeamSettings.value) return
  accountTab.value = 'team'
  accountModalShow.value = true
}
const openSubscribeHandler = () => {
  if (!showSubscriptions.value) return
  accountTab.value = 'subscribe'
  accountModalShow.value = true
}
onMounted(() => {
  if (isLogin.value) loadModelsellMode().catch(() => undefined)
  window.addEventListener('open-team-settings', openTeamHandler as any)
  window.addEventListener('open-subscribe', openSubscribeHandler as any)
});
watch(isLogin, (loggedIn) => {
  if (loggedIn) loadModelsellMode(true).catch(() => undefined)
  else resetModelsellMode()
})
onBeforeUnmount(() => {
  window.removeEventListener('open-team-settings', openTeamHandler as any)
  window.removeEventListener('open-subscribe', openSubscribeHandler as any)
});
</script>
<template>
  <div class="userInfo flex items-center cursor-pointer">
    <button
      v-if="!isLogin"
      type="button"
      class="header-login-button ml-2"
      @click="authStore.setLoginDialog(true)"
    >
      {{ t('userCenter.login') }}
    </button>

    <blockquote v-for="(item, i) in renderMenus" v-show="!props.accountOnly" :key="i" @click="item.event">
      <div
        v-if="item.show()"
        class="p-1 px-2 primaryRadius flex items-center justify-center !h-[32px] ml-[8px]"
        :style="{
          'background-color': isDark ? item.darkBgColor : item.bgColor,
        }"
      >
        <NTooltip
          v-if="item.tooltip"
          display-directive="show"
          trigger="hover"
          placement="bottom"
        >
          <template #trigger>
            <div
              class="flex items-center justify-center gap-[8px] cursor-pointer"
              v-if="!item.componet"
            >
              <SvgIcon
                class=""
                :class="`text-[${item.iconSize}px]`"
                :style="{
                  color: item.textColor,
                }"
                :icon="typeof item.icon == 'function' ? item.icon() : item.icon"
              />
              <span
                class="font-bold"
                :style="{
                  color: item.textColor,
                }"
                v-if="item.text && !isMobile"
                >{{ item.text }}
              </span>
            </div>
            <component v-else :is="item.componet" />
          </template>
          {{ item.tooltip || item.text }}
        </NTooltip>
        <div v-if="!item.tooltip">
          <div
            class="flex items-center justify-center gap-[8px] cursor-pointer"
            v-if="!item.componet"
          >
            <SvgIcon
              class=""
              :class="`text-[${item.iconSize}px]`"
              :style="{
                color: item.textColor,
              }"
              :icon="typeof item.icon == 'function' ? item.icon() : item.icon"
            />
            <span
              class="font-bold"
              :style="{
                color: item.textColor,
              }"
              v-if="item.text && !isMobile"
              >{{ item.text }}
            </span>
          </div>
          <component v-else :is="item.componet" />
        </div>
      </div>
    </blockquote>
    <!-- 头像下拉菜单 -->
    <div v-if="isLogin" class="relative ml-2" @mouseenter="showAvatarMenu = true" @mouseleave="showAvatarMenu = false">
      <div class="avatar-mode-trigger cursor-pointer">
        <WishAvatar :round="false" />
        <span v-if="userInfo.km || accountFeatures.personalKey" class="header-mode-badge" :class="!userInfo.km && executionMode === 'modelsell_key' && modelsellStatus ? 'is-key' : 'is-platform'">
          <span class="header-mode-badge__dot"></span>
          {{ userInfo.km ? 'KM' : executionModeLabel }}
        </span>
      </div>
      <!-- 下拉菜单 -->
      <Transition name="menu-fade">
        <div
          v-show="showAvatarMenu"
          class="avatar-menu absolute right-0 top-full mt-2 bg-[#1c1c1e] rounded-xl shadow-xl border border-white/10 overflow-hidden z-50"
        >
          <div class="avatar-menu__profile">
            <WishAvatar :size="38" :round="false" />
            <div class="avatar-menu__identity">
              <strong>{{ userInfo.username || userInfo.email || '用户' }}</strong>
              <span v-if="userInfo.km">{{ userInfo.km.corpName || userInfo.km.corpId }}</span>
              <span v-else-if="accountFeatures.personalKey">当前：{{ executionModeLabel }}</span>
            </div>
          </div>

          <div v-if="accountFeatures.personalKey && !userInfo.km" class="avatar-menu__mode">
            <div class="avatar-menu__mode-title">
              <span>使用模式</span>
              <span v-if="modelsellModeLoading || modelsellModeSwitching">同步中...</span>
            </div>
            <div class="avatar-menu__mode-options">
              <button
                type="button"
                class="avatar-menu__mode-option"
                :class="{ selected: modelsellStatus && executionMode === 'modelsell_key' }"
                :disabled="!modelsellStatus || modelsellModeLoading || modelsellModeSwitching"
                @click.stop="selectExecutionMode('modelsell_key')"
              >
                <span class="avatar-menu__mode-icon key">K</span>
                <span><strong>自有KEY</strong><small>使用自己的 Key</small></span>
                <SvgIcon v-if="modelsellStatus && executionMode === 'modelsell_key'" icon="mdi:check-circle" class="avatar-menu__mode-check" />
              </button>
              <button
                type="button"
                class="avatar-menu__mode-option"
                :class="{ selected: modelsellStatus && executionMode === 'platform_subscription' }"
                :disabled="!modelsellStatus || modelsellModeLoading || modelsellModeSwitching"
                @click.stop="selectExecutionMode('platform_subscription')"
              >
                <span class="avatar-menu__mode-icon platform">P</span>
                <span><strong>平台订阅</strong><small>使用平台订阅额度</small></span>
                <SvgIcon v-if="modelsellStatus && executionMode === 'platform_subscription'" icon="mdi:check-circle" class="avatar-menu__mode-check" />
              </button>
            </div>
          </div>

          <div class="border-t border-white/10"></div>
          <!-- 账号管理 -->
          <button
            class="w-full flex items-center px-4 py-3 text-white hover:bg-white/5 transition-colors"
            @click="accountTab = 'personal'; accountModalShow = true; showAvatarMenu = false"
          >
            <span class="text-[15px]">{{ t('userCenter.accountManagement') }}</span>
          </button>

          <button
            class="w-full flex items-center px-4 py-3 text-white hover:bg-white/5 transition-colors"
            @click="accountTab = 'modelsell'; accountModalShow = true; showAvatarMenu = false"
          >
            <span class="text-[15px]">模型配置<span v-if="accountFeatures.personalKey && isApiMode && modelsellStatus?.supplierSelectionSupported"> · {{ modelsellStatus.supplierGroup === 'auto' ? '智能路由' : modelsellStatus.supplierGroup || '供应商与价格' }}</span></span>
          </button>

          <!-- 订阅套餐 -->
          <button
            v-if="showSubscriptions"
            class="w-full flex items-center px-4 py-3 text-white hover:bg-white/5 transition-colors"
            @click="accountTab = 'subscribe'; accountModalShow = true; showAvatarMenu = false"
          >
            <span class="text-[15px]">{{ t('userCenter.subscription') }}</span>
          </button>

          <!-- 团队设置 -->
          <button
            v-if="showTeamSettings"
            class="w-full flex items-center px-4 py-3 text-white hover:bg-white/5 transition-colors"
            @click="accountTab = 'team'; accountModalShow = true; showAvatarMenu = false"
          >
            <span class="text-[15px]">{{ t('userCenter.teamSettings') }}</span>
          </button>

          <!-- 我的消息 -->
          <button
            v-if="accountFeatures.messages"
            class="w-full flex items-center px-4 py-3 text-white hover:bg-white/5 transition-colors"
            @click="handleMyMessages"
          >
            <span class="text-[15px]">{{ t('userCenter.myMessages') }}</span>
          </button>

          <!-- 分隔线 -->
          <div class="border-t border-white/10 my-1"></div>

          <!-- 退出登录 -->
          <button
            class="w-full flex items-center px-4 py-3 text-gray-400 hover:text-white hover:bg-white/5 transition-colors"
            @click="handleLogout"
          >
            <span class="text-[15px]">{{ t('userCenter.logout') }}</span>
          </button>
        </div>
      </Transition>
    </div>

  <PayModal v-if="showSubscriptions" v-model:show="payModalShow" />
  <NModal v-if="showRights" v-model:show="walletModalShow" preset="card" :title="t('userCenter.myWallet')" :mask-closable="true" style="width: min(1100px, 92vw)">
    <div style="max-height: 80vh; overflow: auto">
      <Wallet />
    </div>
  </NModal>
  <NModal v-model:show="userCenterModalShow" preset="card" :title="t('userCenter.personalCenter')" :mask-closable="true" style="width: min(1100px, 92vw)">
    <div style="max-height: 80vh; overflow: auto">
      <UserCenter />
    </div>
  </NModal>
  <NModal v-model:show="accountModalShow" :mask-closable="true" :style="{ width: '1200px', borderRadius: '16px', overflow: 'hidden' }">
    <div class="flex account-modal-body" style="height: 620px; overflow: hidden; position: relative">
      <button class="account-close" @click="accountModalShow = false">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
          <path d="M18 6L6 18M6 6l12 12"></path>
        </svg>
      </button>
      <div class="account-sidebar text-center pt-[20px]">
        <NMenu :options="accountMenuOptions" :value="accountTab" @update:value="(v:any)=>accountTab=v" />
        <div class="absolute bottom-4 left-0 w-full flex flex-col items-center gap-2">
          <div class="text-[12px] text-gray-400">v0.2.0</div>
          <NButton quaternary type="error" size="small" @click="handleLogout">{{ t('userCenter.logout') }}</NButton>
        </div>
      </div>
      <div class="flex-1 account-right">
        <div v-if="accountTab==='personal'">
          <AccountSettings />
        </div>
        <div v-else-if="accountTab==='modelsell'">
          <ModelsellSettings />
        </div>
        <div v-else-if="showSubscriptions && accountTab==='subscribe'" class="flex flex-col gap-4">
          <div class="flex flex-col items-center gap-3">
            <div class="flex flex-col md:flex-row items-center justify-start w-full max-w-[920px] mb-4 gap-6">
              <span class="text-base font-medium text-white">{{ t('userCenter.chooseYourPlan') }}</span>
              <div class="bg-[#111] p-1 rounded-full border border-white/10 flex items-center">
                <button
                  class="px-5 py-1.5 rounded-full text-xs font-bold transition-all flex items-center gap-2 focus:outline-none"
                  :class="subscribePeriod === 'monthly' ? 'bg-[#2c2c2e] text-white shadow-lg border border-white/10' : 'text-gray-400 hover:text-white border border-transparent'"
                  @click="subscribePeriod = 'monthly'"
                >
                  {{ t('userCenter.monthly') }}
                  <span class="text-[10px] bg-[#333] text-gray-300 px-1.5 py-0.5 rounded-md border border-white/10 transform scale-90">{{ t('userCenter.discount60') }}</span>
                </button>
                <button
                  class="px-5 py-1.5 rounded-full text-xs font-bold transition-all flex items-center gap-2 focus:outline-none"
                  :class="subscribePeriod === 'yearly' ? 'bg-[#2c2c2e] text-white shadow-lg border border-white/10' : 'text-gray-400 hover:text-white border border-transparent'"
                  @click="subscribePeriod = 'yearly'"
                >
                  {{ t('userCenter.yearly') }}
                  <span class="text-[10px] bg-gradient-to-r from-red-500 to-pink-600 text-white px-1.5 py-0.5 rounded-md transform scale-90">{{ t('userCenter.discount50') }}</span>
                </button>
                <button
                  class="px-5 py-1.5 rounded-full text-xs font-bold transition-all focus:outline-none"
                  :class="subscribePeriod === 'recharge' ? 'bg-[#2c2c2e] text-white shadow-lg border border-white/10' : 'text-gray-400 hover:text-white border border-transparent'"
                  @click="subscribePeriod = 'recharge'"
                >
                  {{ t('userCenter.buyCredits') }}
                </button>
              </div>
            </div>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
            <div
              v-for="(item, index) in filteredPackageList"
              :key="index"
              class="relative flex flex-col p-6 rounded-[24px] bg-[#1c1c1e] border border-[#2c2c2e] hover:border-[#edcf83]/30 transition-all duration-300 group"
            >
              <!-- Header -->
              <div class="flex items-center gap-3 mb-6">
                <div class="text-[#edcf83]">
                  <SvgIcon icon="mingcute:star-fill" class="text-xl" />
                </div>
                <h3 class="font-bold text-lg text-white">{{ getPkgName(item) }}</h3>
                <span v-if="index === filteredPackageList.length - 1 && !item.isFree && !item.isEnterprise && item.id !== currentPackageId" class="ml-auto bg-[#2c2c2e] text-[#ccc] text-xs font-medium px-2 py-1 rounded border border-white/10">
                  {{ t('userCenter.bestValue') }}
                </span>
                <span v-if="item.isFree" class="ml-auto bg-[#2c2c2e] text-[#ccc] text-xs font-medium px-2 py-1 rounded border border-white/10">
                  {{ t('userCenter.currentVersion') }}
                </span>
                <span v-if="item.id === currentPackageId" class="ml-auto bg-[#edcf83] text-[#171610] text-xs font-medium px-2 py-1 rounded border border-white/10">
                  {{ t('userCenter.activated') }}
                </span>
                <span v-if="item.isEnterprise" class="ml-auto bg-[#2c2c2e] text-[#ccc] text-xs font-medium px-2 py-1 rounded border border-white/10">
                  {{ t('userCenter.premiumService') }}
                </span>
              </div>

              <!-- Price -->
              <div class="flex items-baseline mb-2">
                <span class="text-lg text-gray-400 mr-1" v-if="!item.isEnterprise">￥</span>
                <span class="text-[42px] font-extrabold text-white tracking-tight leading-none">{{ item.price }}</span>
                <span class="text-gray-500 text-sm ml-2" v-if="item.days !== -1 && !item.isEnterprise">{{ item.days > 35 ? t('userCenter.perYear') : t('userCenter.perMonth') }}</span>
              </div>
              <div class="text-xs text-gray-500 mb-2 pl-1" v-if="!item.isEnterprise && (item.isFree || item.days <= 0)">
                {{ item.isFree ? t('userCenter.freeBasicFeatures') : t('userCenter.permanentValid') }}
              </div>

              <!-- Action Button -->
              <button
                class="w-full py-3.5 rounded-full font-bold text-sm transition-all mb-8 flex items-center justify-center gap-2"
                :class="[(item.isFree ? 'bg-[#333] cursor-not-allowed text-gray-400' : (index === filteredPackageList.length - 1 && !item.isEnterprise ? 'bg-[#edcf83] hover:bg-[#f6dda0] text-[#171610] shadow-[0_0_20px_rgba(237,207,131,0.3)]' : 'bg-white hover:bg-gray-100 text-black')), 'mt-3']"
                :disabled="item.isFree"
                @click="!item.isFree && !item.isEnterprise && (useGlobalStore.updateOrderInfo({ pkgInfo: item }), useGlobalStore.updatePayDialog(true))"
              >
                <span>{{ item.isEnterprise ? t('userCenter.contactUs') : (item.id === currentPackageId ? t('userCenter.renew') : t('userCenter.selectPlan')) }}</span>
              </button>

              <!-- Points Box -->
              <div class="bg-[#252529] rounded-2xl p-5 mb-8 border border-white/5">
                <div class="flex items-center justify-between mb-3">
                <div class="flex items-center gap-2 text-white font-bold">
                  <SvgIcon icon="mingcute:lightning-fill" class="text-[#edcf83]" />
                  <span>{{ item.drawMjCount }} {{ typeof item.drawMjCount === 'number' ? (item.days > 35 ? t('userCenter.yearlyCredits') : t('userCenter.monthlyCredits')) : '' }}</span>
                </div>
                </div>
                <div class="w-full bg-gray-700/50 h-1.5 rounded-full overflow-hidden mb-3">
                  <div class="bg-[#edcf83] h-full rounded-full" :style="{ width: progressPercent(item) }"></div>
                </div>
                <div v-if="item.isEnterprise" class="text-[11px] text-gray-500">
                  {{ t('userCenter.customCreditsPool') }}
                </div>
              </div>

               <!-- Team Limit -->
              <div class="flex items-center gap-2 text-gray-400 text-xs mb-4 px-1" v-if="showTeamSettings && !item.isEnterprise">
                 <SvgIcon icon="mingcute:group-line" class="text-base" />
                 <span>{{ t('userCenter.teamMembersLimit', { count: item.teamMembersLimit || 1 }) }}</span>
              </div>

              <!-- Package Description (from backend HTML) -->
              <div class="mt-2 pt-4 border-t border-gray-800 text-[13px] text-gray-300 leading-relaxed" v-safe-html="getPkgDes(item)"></div>
            </div>
          </div>
        </div>
        <div v-else-if="showRights && accountTab==='rights'" class="flex flex-col gap-3">
          <Wallet />
        </div>
        <div v-else-if="showTeamSettings && accountTab==='team'" class="flex flex-col gap-3">
          <TeamSettings />
        </div>
      </div>
    </div>
  </NModal>
</div>
</template>
<style lang="less">
.account-modal-body {
  background: #151518;
  color: #fff;
  padding-top: 12px;
}
.account-modal-body .account-sidebar { width: 180px; flex-shrink: 0; position: relative; height: 100%; }
.account-modal-body .account-right { min-width: 0; height: 100%; overflow: auto; padding: 16px; }
@media (max-width: 640px) {
  .account-modal-body .account-sidebar { width: 104px; }
  .account-modal-body .account-sidebar .n-menu-item-content { padding-inline: 6px !important; }
  .account-modal-body .account-right { margin-top: 44px; height: calc(100% - 44px); padding: 0 12px 12px; }
}
.account-modal-body .account-close {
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
  z-index: 1000;
}

.account-modal-body .account-close:hover {
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
  transform: rotate(90deg);
}

.avatar-mode-trigger {
  display: flex;
  align-items: center;
  gap: 9px;
}

.header-mode-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 10px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 999px;
  color: #d4d4d8;
  background: rgba(255, 255, 255, 0.045);
  font-size: 11px;
  font-weight: 650;
  white-space: nowrap;
}

.header-mode-badge__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #edcf83;
  box-shadow: 0 0 8px rgba(237,207,131, 0.8);
}

.header-mode-badge.is-key {
  color: #f6dda0;
  border-color: rgba(237,207,131, 0.28);
  background: rgba(237,207,131, 0.1);
}

.header-mode-badge.is-key .header-mode-badge__dot {
  background: #edcf83;
  box-shadow: 0 0 8px rgba(237,207,131, 0.8);
}

.avatar-menu { width: 292px; }
.avatar-menu__profile { display: flex; align-items: center; gap: 11px; padding: 14px; background: rgba(255, 255, 255, 0.025); }
.avatar-menu__identity { display: flex; min-width: 0; flex-direction: column; gap: 2px; }
.avatar-menu__identity strong { overflow: hidden; color: #fff; font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
.avatar-menu__identity span { color: #8b8b93; font-size: 11px; }
.avatar-menu__mode { padding: 12px; }
.avatar-menu__mode-title { display: flex; justify-content: space-between; margin: 0 2px 8px; color: #8b8b93; font-size: 11px; }
.avatar-menu__mode-options { display: grid; gap: 7px; }
.avatar-menu__mode-option { display: grid; grid-template-columns: 30px minmax(0, 1fr) 18px; align-items: center; gap: 10px; width: 100%; padding: 9px; color: #d4d4d8; text-align: left; border: 1px solid transparent; border-radius: 10px; background: rgba(255, 255, 255, 0.035); transition: .18s ease; }
.avatar-menu__mode-option:hover { background: rgba(255, 255, 255, 0.07); }
.avatar-menu__mode-option.selected { color: #fff; border-color: rgba(237,207,131, .35); background: rgba(237,207,131, .1); }
.avatar-menu__mode-option > span:nth-child(2) { display: flex; min-width: 0; flex-direction: column; gap: 1px; }
.avatar-menu__mode-option strong { font-size: 12px; font-weight: 650; }
.avatar-menu__mode-option small { color: #8b8b93; font-size: 10px; }
.avatar-menu__mode-icon { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 9px; color: #fff; font-size: 11px; font-weight: 750; }
.avatar-menu__mode-icon.key { color: #171610; background: linear-gradient(135deg, #edcf83, #d7b667); }
.avatar-menu__mode-icon.platform { color: #171610; background: linear-gradient(135deg, #edcf83, #b59753); }
.avatar-menu__mode-check { color: #edcf83; font-size: 17px; }

@media (max-width: 720px) {
  .header-mode-badge { max-width: 96px; overflow: hidden; text-overflow: ellipsis; }
  .avatar-menu { width: min(292px, calc(100vw - 24px)); }
}

.header-login-button {
  --accent: #edcf83;
  --accent-glow: rgba(237,207,131, 0.4);
  position: relative;
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
  padding: 6px 16px;
  background: rgba(0,0,0,0.6);
  border: 1px solid var(--accent);
  border-radius: 100px;
  color: var(--accent);
  font-size: 13px;
  font-weight: 600;
  text-decoration: none;
  overflow: hidden;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  backdrop-filter: blur(10px);
  cursor: pointer;
  height: 32px;
}

.header-login-button::before {
  content: '';
  position: absolute;
  top: 0;
  left: -100%;
  width: 50%;
  height: 100%;
  background: linear-gradient(
    90deg,
    transparent,
    rgba(237,207,131, 0.4),
    transparent
  );
  transform: skewX(-20deg);
  animation: electricShimmer 3s infinite;
}

.header-login-button:hover {
  background: var(--accent);
  color: #000;
  box-shadow: 0 0 20px var(--accent-glow);
}

.header-login-button:hover::before {
  opacity: 0;
}

@keyframes electricShimmer {
  0% { left: -100%; opacity: 0; }
  50% { opacity: 1; }
  100% { left: 200%; opacity: 0; }
}

/* 头像下拉菜单动画 */
.menu-fade-enter-active,
.menu-fade-leave-active {
  transition: all 0.2s ease;
}
.menu-fade-enter-from,
.menu-fade-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}
</style>
