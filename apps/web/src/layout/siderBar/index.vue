<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch, onMounted, nextTick } from 'vue'
import { NTooltip, useMessage, NScrollbar } from 'naive-ui'
import { useRoute, useRouter } from 'vue-router'
import { SvgIcon } from '@/components/common'
import { newFetchQueryMenuAPI } from '@/api/config'
import { handleRouterData } from '@/utils/wishCommon'
import lightDarkLogo from '@/components/lightDarkLogo.vue'
import { useAppStore, useAuthStore, useGlobalStoreWithOut } from '@/store'
import { useBasicLayout } from '@/hooks/useBasicLayout'
import { useToRefsAppStore } from '@/store/wishAppStore'
import { normalizeMenuItems } from '@/router/paths'
import { accountFeatures } from '@/constants/accountFeatures'
const Setting = defineAsyncComponent(
	() => import('@/components/common/Setting/index.vue')
)
const { globalMenus } = useToRefsAppStore()

const appStore = useAppStore()
const authStore = useAuthStore()
const useGlobalStore = useGlobalStoreWithOut()
const message = useMessage()
const track = ref(null)
appStore.setEnv()
const route = useRoute()
const router = useRouter()
const show = ref(false)
const isLogin = computed(() => authStore.isLogin)
const darkMode = computed(() => appStore.theme === 'dark')
const globalConfig = computed(() => authStore.globalConfig);
defineProps<{
	showUser?: boolean
}>()
type MenuItem = Tp.MenuItem
const menuList = ref<MenuItem[]>([])

watch(() => !!authStore.userInfo?.km, queryMenu)
async function queryMenu() {
	const res = await newFetchQueryMenuAPI<{ rows: MenuItem[] }>({})
	if (!res.success) return
	const rows = res.data.rows.map(item => ({ ...item, menus: normalizeMenuItems(item.menus, !!authStore.userInfo?.km) }))
	globalMenus.value = rows.flatMap(item => item.menus)
	menuList.value = handleRouterData(rows).masterList
	await nextTick()
	calcExceededTotalWidth()
}

const isNeedScroll = ref(false)
// 操作
onMounted(() => {
	queryMenu()
})

let isAct = ref('dark')
function checkMode(type: string) {
	isAct.value = type
	const mode = darkMode.value ? 'light' : 'dark'
	console.log(mode)

	appStore.setTheme(mode)
}

const { isMobile } = useBasicLayout()

const activeRoutePath = computed(() => {
	return route.fullPath
})

const mobileSafeArea = computed(() => {
	if (isMobile.value) {
		return {
			paddingBottom: 'env(safe-area-inset-bottom)',
		}
	}
	return {}
})

const getMobileLayoutClass = computed(() => {
	if (isMobile.value) return ['flex-rol', 'w-full', 'border-0']
	return ['flex-col', 'W-[200px]', 'h-full']
})

const getIconMobileLayoutClass = computed(() => {
	if (isMobile.value)
		return ['flex', 'flex-rol', 'items-center', 'pt-0', 'w-full']
	return ['flex', 'flex-col', 'pt-1', 'items-center']
})

const activeMenu = ref(1)

function handleClickMenu(menu: MenuItem) {
	const { menuPath, isNeedAuth, id } = menu
	activeMenu.value = id

	if (isNeedAuth && !isLogin.value) {
		message.warning('请先登录后访问！')
		authStore.setLoginDialog(true)
		return
	}
	return router.push(menuPath)
}

function calcExceededTotalWidth() {
	if (!track.value) return
	const { clientHeight = 0, scrollHeight = 0 } = track.value
	isNeedScroll.value = scrollHeight > clientHeight
}

function isActive(item: MenuItem) {
	console.log('item', item)

	// 如果不在列表中
	const { menuPath } = item

	if (route.fullPath == menuPath) {
		return true
	}

	if (activeRoutePath.value == menuPath) {
		return true
	}

	// 如果是聊天页面 role 都归类到chat
	if (
		item.menuPath.includes('chat') &&
		activeRoutePath.value.includes('role')
	) {
		return true
	}

	// 排除的页面
	const excludePath = ['role', 'chat']
	if (
		!excludePath.some((path) => activeRoutePath.value.includes(path)) &&
		!menuList.value.find((menu) =>
			activeRoutePath.value.includes(menu.menuPath)
		)
	) {
		if (item.menuPath.includes('discover')) {
			return true
		}
	}

	if (menuPath) {
		return activeRoutePath.value.includes(menuPath)
	}
}
//侧边栏动作及数据
const isCollapse = ref(false)

const oprate = ref([
	{ id: 1, tit: '通知', icon: 'ep:bell' },
	...(accountFeatures.subscriptions ? [{ id: 3, tit: '会员', icon: 'icon-park-outline:vip-one' }] : []),
])
function otherClick(item: (typeof oprate.value)[number]) {

	if (item.tit == '通知') {
		useGlobalStore.updateNoticeDialog(true)
	} else if (item.tit == '会员') {
		router.push('/pay')
	}
}

function go_slider() {
	isCollapse.value = !isCollapse.value
}
//主题切换动作
const themeIcon = [
	{
		type: 'light',
		icon: 'mingcute:sun-line',
	},
	{
		type: 'dark',
		icon: 'mingcute:moon-stars-line',
	},
]

watch(
	isMobile,
	(val) => {
		appStore.setSiderCollapsed(val)
	},
	{
		immediate: true,
		flush: 'post',
	}
)
</script>

<template>
	<div
		class="flex min-w-[60px] pl-2 relative pb-2 border-r dark:!border-r-[#353944]"
		:class="[getMobileLayoutClass, isCollapse ? 'w-[30px]' : 'w-[200px]']"
		:style="mobileSafeArea"
		v-if="globalConfig.SiderBarStatus == '1'">
		<main
			:class="[
				'flex-1 flex-grow-1 mb-5 overflow-auto',
				getIconMobileLayoutClass,
			]"
			ref="track">
			<lightDarkLogo v-if="globalConfig.LogoSiderBarStatus == '1'"  class="pt-10 pb-10" />
			<NScrollbar
				:size="1"
				content-class="">
				<div class="flex h-full flex-col space-y-3">
					<div
						class="cursor-pointer absolute right-0 top-0 h-4 z-[100] flex justify-between px-2">
						<div></div>
						<!-- <lightDarkLogo v-show="!isCollapse" /> -->
						<SvgIcon
							class="w-[28px] my-[8px] text-[20px]"
							:class="[isCollapse ? 'mr-[18px] ' : '']"
							@click="go_slider"
							:icon="isCollapse ? 'ep:expand' : 'ep:fold'"></SvgIcon>
					</div>

					<div
						class="flex flex-col mt-[40px] pr-[16px] mb-[100px]"
						:class="[
							getMobileLayoutClass,
							isCollapse ? 'w-[60px]' : 'w-[200px]',
						]">
						<div v-for="item in menuList">
							<div
								class="border-b pb-[5px] mt-0 mb-[15px] text-[#999] dark:text-[#888] dark:border-[#353944]">
								<p class="ml-[10px]">{{ item.name }}</p>
							</div>
							<!-- :class="[
									isActive(items)
										? 'bg-[#343839] text-[#fff]'
										: 'border-transparent',
								]" -->
							<div
								class="flex items-center align-center cursor-pointer mb-[1px] h-[42px]  leading-[42px] rounded-md hover:bg-[#F4F4F9] hover:dark:bg-[#343839] pl-[13px] "
								:class="[
									isActive(items)
										? 'bg-[#F4F4F9] dark:bg-[#343839]'
										: 'border-transparent',
								]"
								v-for="items in item.menus"
								:key="items.menuName"
								@click="handleClickMenu(items)"
								v-show="items.isShow && !items.isToolTop && items.menuPlatform == 1">
								<NTooltip v-if="isCollapse  && items.menuPlatform" trigger="hover" placement="right">
									<template #trigger>
								<SvgIcon
									class="w-[38p0] text-[20px]"
									:icon="items.menuIcon"></SvgIcon>
								</template>
									{{ items.menuTipText }}
								</NTooltip>
								<SvgIcon
									v-if="!isCollapse && items.menuPlatform == 1"
									class="w-[38p0] text-[20px]"
									:icon="items.menuIcon"></SvgIcon>
								<span
									v-show="!isCollapse && items.menuPlatform == 1"
									class="ml-[8px] text-[14px] dark:text-[#fff] group"
									>{{ items.menuTipText }}</span
								>
								<n-badge class="ml-[5px]" v-show="items.badge && !isCollapse && items.menuPlatform == 1" :value="items.badge" :color="items.badgeColor" />
							</div>
						</div>

						<!-- 分割线 -->
						<div
							class="w-full h-[1px] boder-b-1 dark:border-[#353944] my-[10px]"></div>
						<div>
							<div
								class="flex items-center align-center cursor-pointer h-[48px] leading-[48px] hover:bg-[#F4F4F9] rounded-md dark:hover:bg-[#343839] group"
								v-for="item in oprate"
								:key="item.id"
								@click="otherClick(item)">
								<SvgIcon
									class="w-[34px]"
									:icon="item.icon"></SvgIcon>
								<span
									v-show="!isCollapse"
									class="ml-[8px] font-medium group"
									>{{ item.tit }}</span
								>
							</div>
						</div>
						<!-- 主题切换 -->
						<div v-if="globalConfig.LogoSiderBarStatus == '1'" class="absolute bottom-[0px] w-[99%]">
							<div
								class="flex items-center rounded-[4px] dark:bg-[#232627] bg-[#ffffff] p-[5px] mb-[10px] min-h-[45px]">
								<div class="relative">
									<img
										src="@/assets/avatar.png"
										alt=""
										class="w-[40px] rounded-[40px]" />
									<div
										class="w-[15px] h-[15px] bg-[#3FDD78] rounded-[10px] border-solid border-4 border-[#232627] absolute right-[-2px] bottom-0"></div>
								</div>
								<span
									v-show="!isCollapse"
									class="ml-[20px]"
									>我是用户名</span
								>
							</div>
							<template v-if="!isCollapse">
								<div class="flex dark:bg-[#232627] bg-[#ffffff] p-[4px] h-[49px] rounded-[4px]">
									<div
										class="flex flex-1 items-center justify-center cursor-pointer mx-[3px] rounded-[10px]"
										:class="{ act_theme: isAct == item.type }"
										v-for="item in themeIcon"
										:key="item.icon"
										@click="checkMode(item.type)">
										<SvgIcon
											:icon="item.icon"
											class="w-[30px]"></SvgIcon>
									</div>
								</div>
							</template>
							<template v-else>
								<div
									v-if="isAct == 'light'"
									class="flex bg-[#e9e9e9] p-[4px] h-[40px] rounded-[4px]">
									<div
										class="flex flex-1 items-center justify-center act_theme cursor-pointer mx-[3px] rounded-[10px]">
										<SvgIcon
											icon="mingcute:sun-line"
											class="w-[30px]"></SvgIcon>
									</div>
								</div>
								<div
									v-else
									class="flex bg-[#232627] p-[4px] h-[40px] rounded-[4px]">
									<div
										class="flex flex-1 items-center justify-center act_theme cursor-pointer mx-[3px] rounded-[10px]">
										<SvgIcon
											icon="mingcute:moon-stars-line"
											class="w-[30px]"></SvgIcon>
									</div>
								</div>
							</template>
						</div>
					</div>

					<!-- <div
						v-for="item in menuList"
						:key="item.menuName"
						class="flex justify-center flex-col items-center"
						:class="isMobile ? 'mt-0' : 'mt-3'"
						@click="handleClickMenu(item)">
						  <div
							class="w-[56px] h-[56px] cursor-pointer dark:bg-[#1C1E24] primaryRadius duration-300 flex  gap-[3px] justify-center items-center hover:bg-[#E5E7E9] dark:hover:bg-[--darkPrimaryColor]"
							:class="[
								isActive(item)
									? 'bg-[#E5E7E9] dark:bg-[--darkPrimaryColor]'
									: 'border-transparent',
							]">
							<SvgIcon
								:icon="item.menuIcon"
								class="text-[20px] transition-all"
								:class="[
									isActive(item) ? 'text-[#000] dark:text-[white] ' : '',
								]" />
							<span
								class="text-[10px] margin-auto whitespace-nowrap overflow- font-bold"
								:class="[
									isActive(item)
										? 'text-[black] dark:text-[white] '
										: 'text-[#848A93]',
								]"
								>{{ item.menuTipText }}</span
							>
						  </div>
					</div> -->
				</div>
			</NScrollbar>
		</main>

		<!-- <HoverButton tooltip="全局设置" :placement="isMobile ? 'bottom' : 'right'" :class="isMobile ? 'pb-0' : 'pb-1' " @click="setting">
      <NIcon size="20" color="#555">
        <SvgIcon class="text-2xl" icon="fluent:dark-theme-24-regular" />
      </NIcon>
    </HoverButton> -->
		<!-- <HoverButton v-if="isLogin" tooltip="个人中心" :placement="isMobile ? 'bottom' : 'right'" :class="isMobile ? 'pb-0' : 'pb-8' " @click="toPath('UserCenter')"> -->
		<!-- <SvgIcon icon="icon-park-twotone:personal-collection" /> -->
		<!-- h-[140px] -->
		<div class="flex flex-col justify-between items-center">
			 <!-- <NTooltip trigger="hover" placement="right">
				<template #trigger>
					<SvgIcon
						class="text-xl cursor-pointer mb-5"
						icon="mynaui:gift"
						@click="handleSignIn"
					/>
				</template>
				签到奖励
			</NTooltip>  -->
<!--
			 <NTooltip v-if="!isMobile" trigger="hover" placement="right">
				<template #trigger>
					<SvgIcon class="text-xl cursor-pointer mb-5" :icon="
							darkMode
								? 'line-md:sunny-outline-to-moon-transition'
								: 'line-md:moon-to-sunny-outline-transition'
						" @click="checkMode" />
				</template>
				主题切换
			</NTooltip>  -->

			 <!-- <NTooltip v-if="isLogin" trigger="hover" placement="right">
				<template #trigger>
					<NAvatar :size="42" :src="avatar" round bordered :fallback-src="defaultAvatar"
						class="cursor-pointer" @click="toPath('UserCenter')" />
				</template>
				个人中心
			</NTooltip>  -->

			<!-- <RouterLink to="" v-if="!isLogin">
				<HoverButton tooltip="登录账户" :placement="isMobile ? 'bottom' : 'right'"
					:class="isMobile ? 'mb-0' : 'mb-5'">
					<NIcon size="20" color="#555">
						<component :is="logInIcon" />
					</NIcon>
				</HoverButton>
			</RouterLink> -->
			<!-- <HoverButton v-if="!isLogin" tooltip="登录账户" :placement="isMobile ? 'bottom' : 'right'"
				:class="isMobile ? 'mb-0' : 'mb-5'" @click="toggleLogin">
				<NIcon size="20" color="#555">
					<component :is="logInIcon" />
				</NIcon>
			</HoverButton> -->
			<!-- <HoverButton
				v-if="!isLogin"
				tooltip="登录账户"
				:placement="isMobile ? 'bottom' : 'right'"
				:class="isMobile ? 'mb-0' : 'mb-5'"
				@click="toggleLogin"
			>
				<NIcon size="20" color="#555">
					<component :is="logInIcon" />
				</NIcon>
			</HoverButton> -->
		</div>
	</div>
	<Setting
		v-if="show"
		v-model:visible="show" />
</template>

<style>
.sidebar {
	overflow: hidden;
	width: calc(100% - 5px);
}

.sidebar:hover {
	width: 100%;
	overflow: overlay;
}

.overlay {
	overflow: hidden;
}

.overlay:hover {
	width: 100%;
	overflow: overlay;
}

.active_bar {
	border-width: 1px;
}
</style>
