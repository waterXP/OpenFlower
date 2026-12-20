<script setup lang="ts">
import KmLogin from './KmLogin.vue'
import { computed, onMounted, ref, watch } from 'vue'
import { NTabs, NTabPane } from 'naive-ui'
import useWinInfo from '@/hooks/useWinInfo'
import Email from './components/Login/Email.vue'
import Phone from './components/Login/Phone.vue'
import OtherLoginMethods from './components/Login/OtherLoginMethods.vue'
import blackBg from '@/assets/black-bg.png'
import lightBg from '@/assets/bg.png'
import { useIsDark } from '@/hooks/useIsDark'
import { resolveLoginMethods } from './components/Login/loginMethods'

const isDark = useIsDark()

import { useAuthStore } from '@/store'
import { useRouter } from 'vue-router'
const authStore = useAuthStore()

const formComponents = { email: Email, phoneVerify: Phone }
const loginMethods = computed(() => resolveLoginMethods(authStore.globalConfig))
const tabName = ref('')
const isCheck = ref(true)
const currentMethod = computed(() => loginMethods.value.find(method => method.name === tabName.value))
watch(loginMethods, (methods) => {
	if (!methods.some(method => method.name === tabName.value)) {
		tabName.value = methods[0]?.name || ''
	}
}, { immediate: true })
const isLogin = computed(() => authStore.isLogin)
const $router = useRouter()
onMounted(() => {
	if (isLogin.value) {
		$router.push('/')
	}
})

const { winHeight, winWidth } = useWinInfo()
</script>

<template>
  <KmLogin v-if="authStore.globalConfig.kmLogin?.enabled" />
  <div v-else-if="!authStore.globalConfigLoading"
    class="loginBox"
		:style="{
			minHeight: `${winHeight}px`,
			minWidth: `${winWidth}px`,
			backgroundImage: `url(${isDark ? blackBg : lightBg})`,
		}">
		<!-- 登录窗口 -->
		<div
			id="loginModal"
			class="flex flex-col items-center bg-[white] dark:bg-[#1C1E24] pt-[10px] justify-center">
			<div class="wish-title pt-[15px]">
				{{ currentMethod && !currentMethod.allowLogin ? '欢迎注册!' : '您好,欢迎登录!' }}
			</div>
			<div v-if="loginMethods.length" class="flex w-[80%]">
				<n-tabs
					v-model:value="tabName"
					class="tabs py-4"
					type="segment"
					animated>
					<n-tab-pane
						v-for="method in loginMethods"
						:key="method.name"
						:name="method.name"
						:tab="method.label">
						<component
							:is="formComponents[method.name]"
							v-model:is-check="isCheck"
							:allow-login="method.allowLogin"
							:allow-register="method.allowRegister" />
					</n-tab-pane>
				</n-tabs>
			</div>
			<p v-else-if="authStore.globalConfigLoading" class="pb-6 text-sm text-gray-500">正在加载其他登录方式</p>
			<OtherLoginMethods class="w-[80%] mt-6 mb-6" />
		</div>
	</div>
</template>
<style lang="less" scoped>
.loginBox {
	background: url('../../assets/bg.png') no-repeat center center;
	background-size: cover;

	#loginModal {
		position: fixed;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		border-radius: 20px;
		text-align: center;
		width: 580px;
		min-height: 65%;
		overflow: hidden;

		.wish-title {
			font-weight: 600;
			font-size: 30px;
		}
	}
}

@media (max-width: 888px) {
	.loginBox {
		#loginModal {
			width: 94%;
			overflow: hidden;
		}
	}
}
</style>
