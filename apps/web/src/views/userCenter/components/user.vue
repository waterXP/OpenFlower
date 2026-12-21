<script setup lang="ts">
import { ref } from 'vue'
import PhoneVerify from '@/layout/components/Login/PhoneVerify.vue'
import { post } from '@/utils/request'
import { useAuthStore } from '@/store'
import { accountFeatures } from '@/constants/accountFeatures'
import { fetchUpdateInfoAPI, fetchUpdatePasswordAPI, updateUserPhone } from '@/api/index'
import { FormInst, FormItemRule, FormRules, useMessage } from 'naive-ui'
import type { ResData } from '@/api/types'
import userInfoCard from './userInfoCard.vue'
import { t } from '@/locales'

const ms = useMessage()
const authStore = useAuthStore()
const userInfo = computed(() => {
	return authStore.userInfo
})
const username = ref(authStore.userInfo.username ?? t('userCenter.notLoggedIn'))
const sign = ref(
	authStore.userInfo.sign ??
	t('userCenter.defaultSign')
)
watch(
	[sign, username],
	() => {
		userForm.username = username.value
		userForm.sign = sign.value
	},
	{
		deep: true,
	}
)

const btnDisabled = ref(false)
async function updateUserInfo(options: {
	avatar?: string
	username?: string
	sign?: string
}) {
	try {
		btnDisabled.value = true
		const res: ResData = await fetchUpdateInfoAPI(options)
		btnDisabled.value = false
		if (!res.success) return ms.error(res.message || '操作失败，请重试')
		ms.success(t('userCenter.updateSuccess'))
		authStore.getUserInfo()
	} catch (error) {
		btnDisabled.value = false
	}
}
const avatarUri = ref('')
watch(
	() => avatarUri.value,
	(val) => {
		console.log(val, 'val')
		updateUserInfo({ avatar: val })
	}
)

const userFormRef = ref<FormInst | undefined>()
const userForm = reactive({
	username: username.value,
	sign: sign.value,
})
const userRules = computed<FormRules>(() => ({
	username: [{ required: true, message: t('userCenter.usernameRequired'), trigger: 'blur' }],
	// sign: [{ required: true, message: '请输入个性签名', trigger: 'blur' }],
}))
const upUserInfo = async () => {
	userFormRef.value && (await userFormRef.value.validate())
	updateUserInfo({
		username: userForm.username,
		sign: userForm.sign,
	})
}

const safeFormRef = ref<FormInst | undefined>()
const safeForm = reactive({
	// 原密码
	oldPassword: '',
	password: '',
	reenteredPassword: '',
})
function validatePasswordStartWith(rule: FormItemRule, value: string): boolean {
	return (
		!!safeForm.password &&
		safeForm.password.startsWith(value) &&
		safeForm.password.length >= value.length
	)
}
function validatePasswordSame(rule: FormItemRule, value: string): boolean {
	return value === safeForm.password
}
const safeRules = computed<FormRules>(() => ({
	oldPassword: [
		{
			required: true,
			min: 6,
			message: t('userCenter.passwordMinLength'),
			trigger: ['blur'],
		},
		{
			required: true,
			max: 30,
			message: t('userCenter.passwordMaxLength'),
			trigger: ['blur'],
		},
	],
	password: [
		{
			required: true,
			message: t('userCenter.enterPassword'),
		},
	],
	reenteredPassword: [
		{
			required: true,
			message: t('userCenter.reenterPassword'),
			trigger: ['input', 'blur'],
		},
		{
			validator: validatePasswordStartWith,
			message: t('userCenter.passwordMismatch'),
			trigger: 'input',
		},
		{
			validator: validatePasswordSame,
			message: t('userCenter.passwordMismatch'),
			trigger: ['blur', 'password-input'],
		},
	],
	phone: [
		{
			required: true,
			message: t('userCenter.enterPhoneNumber'),
			trigger: 'blur',
		},
		{
			pattern: /^1[3456789]\d{9}$/,
			message: t('userCenter.invalidPhoneFormat'),
			trigger: 'blur',
		},
	],
}))
const upSafeInfo = async () => {
	safeFormRef.value && (await safeFormRef.value.validate())
	const res: ResData = await fetchUpdatePasswordAPI({
		oldPassword: safeForm.oldPassword,
		password: safeForm.password,
	})
	if (res.success) ms.success(t('userCenter.passwordUpdateSuccess'))
	authStore.updatePasswordSuccess()
}

const currentPassword = ref('')
const phoneConsent = ref(true)
async function bindVerifiedPhone(phone: string, phoneCode: string) {
 if (!currentPassword.value) { ms.error(t('userCenter.enterOldPassword')); return }
 const res = await updateUserPhone({ phone, phoneCode, oldPassword: currentPassword.value }) as unknown as ResData
 if (!res.success) { ms.error(res.message || '操作失败，请重试'); return }
 currentPassword.value = ''
 ms.success(t('userCenter.modifySuccess'))
 authStore.updatePasswordSuccess()
}
const emailProofPassword = ref('')
const verifyingEmail = ref(false)
async function verifyLocalEmail() {
 if (emailProofPassword.value.length < 6 || emailProofPassword.value.length > 30) {
   ms.error('请设置 6 至 30 位的新密码')
   return
 }
 const res = await post({ url: '/auth/verify-local-email', data: { password: emailProofPassword.value } }) as unknown as ResData
 if (res.success) {
   emailProofPassword.value = ''
   verifyingEmail.value = false
   ms.success('请在此浏览器打开验证邮件，完成后使用新密码重新登录')
 }
 else ms.error(res.message || '操作失败，请重试')
}
</script>
<template>
	<div class="w-full h-full bg-transparent relative z-0">
		<div class="flex flex-col gap-6">
			<!-- User Info Card (Already refactored to dark) -->
			<userInfoCard />
      <template v-if="userInfo.email">
        <n-button v-if="!verifyingEmail" @click="verifyingEmail = true">验证本地邮箱</n-button>
        <form v-else @submit.prevent="verifyLocalEmail">
          <label>邮箱验证成功后的新密码<n-input type="password" autocomplete="new-password" v-model:value="emailProofPassword" /></label>
          <n-button attr-type="submit">发送验证邮件</n-button>
          <n-button @click="verifyingEmail = false; emailProofPassword = ''">取消</n-button>
        </form>
      </template>

			<!-- Tabs Section -->
			<div class="bg-[#1c1c1e] rounded-2xl border border-white/5 p-6 min-h-[400px]">
				<n-tabs
					type="line"
					animated
					pane-class="pt-6"
					:tab-style="{ color: '#9ca3af', '--n-tab-text-color-active': '#fff', '--n-bar-color': '#14b8a6' }"
				>
					<n-tab-pane name="a" :tab="t('userCenter.basicInfo')">
						<n-form ref="formRef" :model="userForm" :rules="userRules" label-placement="left" label-width="80" require-mark-placement="right-hanging">
							<n-form-item path="username" :label="t('userCenter.nickname')">
								<n-input v-model:value="userForm.username" @keydown.enter.prevent :placeholder="t('userCenter.enterNickname')" class="dark-input" />
							</n-form-item>
							<n-form-item>
								<n-button type="primary" :disabled="btnDisabled" @click="upUserInfo" class="dark-button">{{ t('userCenter.saveChanges') }}</n-button>
							</n-form-item>
						</n-form>
					</n-tab-pane>
					<n-tab-pane v-if="accountFeatures.security" name="b" :tab="t('userCenter.accountSecurity')">
						<n-form ref="safeFormRef" :model="safeForm" :rules="safeRules" label-placement="left" label-width="80" require-mark-placement="right-hanging">
							<n-form-item path="oldPassword" :label="t('userCenter.oldPassword')">
								<n-input type="password" show-password-on="click" v-model:value="safeForm.oldPassword" @keydown.enter.prevent :placeholder="t('userCenter.enterOldPassword')" class="dark-input" />
							</n-form-item>
							<n-form-item path="password" :label="t('userCenter.newPassword')">
								<n-input type="password" show-password-on="click" v-model:value="safeForm.password" @keydown.enter.prevent :placeholder="t('userCenter.enterNewPassword')" class="dark-input" />
							</n-form-item>
							<n-form-item path="reenteredPassword" :label="t('userCenter.confirmPassword')">
								<n-input type="password" show-password-on="click" v-model:value="safeForm.reenteredPassword" @keydown.enter.prevent :placeholder="t('userCenter.reenterNewPassword')" class="dark-input" />
							</n-form-item>
							<n-form-item>
								<n-button type="primary" :disabled="btnDisabled" @click="upSafeInfo" class="dark-button">{{ t('userCenter.changePassword') }}</n-button>
							</n-form-item>
						</n-form>
					</n-tab-pane>
					<n-tab-pane name="c" :tab="t('userCenter.phoneNumber')" v-if="accountFeatures.phone && !userInfo.pwdIsNull">
            <n-input type="password" autocomplete="current-password" v-model:value="currentPassword" :placeholder="t('userCenter.enterOldPassword')" />
            <PhoneVerify v-model:isCheck="phoneConsent" :bind-phone="bindVerifiedPhone" />
          </n-tab-pane>
				</n-tabs>
			</div>
		</div>
	</div>
</template>

<style scoped>
:deep(.n-form-item-label) {
	color: #9ca3af !important;
}
:deep(.dark-input) {
	background-color: rgba(0, 0, 0, 0.2) !important;
	border: 1px solid rgba(255, 255, 255, 0.1) !important;
	border-radius: 8px;
}
:deep(.dark-input:hover), :deep(.dark-input.n-input--focus) {
	border-color: rgba(20, 184, 166, 0.5) !important;
	background-color: rgba(0, 0, 0, 0.3) !important;
}
:deep(.dark-input .n-input__input-el) {
	color: #fff !important;
}
:deep(.dark-button) {
	background-color: #14b8a6;
	border: none;
	color: #fff;
	padding: 0 24px;
	border-radius: 8px;
}
:deep(.dark-button:hover) {
	background-color: #0d9488;
}
:deep(.n-tabs-nav-scroll-content) {
	border-bottom: 1px solid rgba(255, 255, 255, 0.1);
}
</style>
