<script setup lang="ts">
import WishScrollBar from '@/components/common/WishScrollBar.vue'
import { escapeHtml } from '@openflower/ui/home'
import { computed, ref } from 'vue'
import { useAuthStore, useAppStore } from '@/store'
import useModelWidth from '@/useHooks/useModelWidth'
const authStore = useAuthStore()
const appStore = useAppStore()
const siteName = computed(() => escapeHtml(authStore.siteName))
const globalConfig = computed(() => authStore.globalConfig)
const modelWidth = useModelWidth(900)
const isCheck = defineModel('isCheck', {
	required: true,
	type: Boolean,
})

type AgreementType = 'user' | 'privacy'
const showModal = ref(false)
const activeAgreement = ref<AgreementType>('user')

// 根据 appStore 中的语言设置判断是否为国际版
const isInternational = computed(() => {
	const lang = appStore.language || 'zh-CN'
	return !lang.toLowerCase().includes('zh')
})

// 中文默认协议内容
const agreementInfoZh = {
	user: {
		title: '用户协议',
		desc: () => `本用户协议（以下简称"协议"）是用户（以下简称"您"或"用户"）与 ${siteName.value}（以下简称"我们"或"公司"）之间就您使用 ${siteName.value} 的AI助手软件（以下简称"软件"）所达成的协议。在使用软件之前，请您仔细阅读本协议的所有条款。

1. 授权许可
1.1 使用软件：我们授予您有限的、非排他的、非转让的、个人使用软件的权利。您可以将软件安装在您的设备上，并通过软件获得其提供的功能和服务。
1.2 软件更新：为了改进和优化软件体验，我们可能会不时提供软件更新。您同意接受这些更新，并理解新版本可能会在一定程度上修改或替换旧版本的功能。

2. 使用规则
2.1 合法用途：您同意在使用软件时遵守适用的法律法规，并保证使用软件仅用于合法目的。您不得利用软件从事非法活动或侵犯他人权益的行为。
2.2 用户责任：您应对您在软件中的行为和提交的内容负责。您不得利用软件传播或发布违法、不道德、煽动性、诽谤性、侮辱性或其他违反公序良俗的内容。您也不得干扰软件的正常运行或通过软件收集其他用户的个人信息。
2.3 保密原则：您同意对您在软件中获得的任何商业机密或机构信息保密，并严禁将其用于任何商业或非商业目的。

3. 免责声明
3.1 功能保证：我们将尽力确保软件的正常运行和功能的稳定性，但无法保证软件始终无错误或不受干扰。
3.2 第三方链接：软件可能包含指向第三方网站或资源的链接。这些链接仅供您参考，我们对这些链接的内容或安全性不承担责任。
3.3 风险承担：您使用软件时存在一定的风险，包括但不限于因软件使用导致的设备损坏、数据丢失等。您应自行承担这些风险。

4. 知识产权
4.1 保留权利：软件及其相关内容（包括但不限于文字、图标、标识、图像、音频、视频、软件代码等）是公司或其关联方所有的知识产权。
4.2 使用限制：除非获得公司另外的书面许可，您不得复制、修改、发布、出售、转让、展示或以其他方式利用软件的任何部分或全部内容。

5. 终止与修订
5.1 终止协议：如果您违反本协议的任何条款，公司有权立即终止向您提供软件的授权，并可能追究您的法律责任。
5.2 协议修订：公司有权随时对本协议进行修改。公司将通过适当的方式通知您，您继续使用软件将视为您接受修订后的协议。

6. 适用法律与管辖
本协议的效力、解释和履行均适用于中华人民共和国的法律。如发生任何纠纷，双方应友好协商解决；协商不成的，任何一方均可以向本协议签订地的人民法院提起诉讼。
`,
	},
	privacy: {
		title: '隐私政策',
		desc: () => `欢迎您使用 ${siteName.value} 的AI助手软件（以下简称"软件"）。在使用软件之前，请仔细阅读本隐私政策以了解我们如何收集、使用和保护您的个人信息。

信息收集与使用
1.1 我们可能会收集和处理以下类型的个人信息：
设备信息：包括设备型号、操作系统版本、唯一设备标识符和网络信息。
使用信息：包括您与软件的交互记录、使用习惯和偏好。
位置信息：如果您授权我们访问设备的位置信息，我们可能会收集和使用您的地理位置信息。
用户提交的信息：当您与软件交互时，您可能会提交个人信息，例如搜索查询、语音录音等。
1.2 信息用途：
我们收集的个人信息将用于以下用途：
向您提供和改进软件的功能和服务。
处理您的请求和反馈。
向您发送有关软件更新、优惠活动和其他相关信息。
分析和统计使用数据，以理解用户需求和改善用户体验。
1.3 信息共享：
我们将采取必要的措施保护您的个人信息的安全性。我们不会向第三方出售、出租或共享您的个人信息，除非满足以下任何一种情况：
经您同意：在获得您的明确同意之后，我们可能会与第三方共享您的个人信息。
法律要求：如法律法规、法院命令或政府监管要求，我们可能会披露您的个人信息。

信息保护与存储
我们将采取合理的技术和组织安全措施，以保护您的个人信息免遭未经授权的访问、使用、修改、披露或损失。我们仅在必要时保留您的个人信息，并将在不再需要时进行删除。

Cookie和类似技术
我们使用cookie和类似技术来提高软件的功能和性能。您可以根据自己的偏好管理或禁用cookie，但可能影响软件的某些功能和服务。

第三方链接
软件可能包含第三方链接或服务，但我们对这些链接的内容、隐私政策和数据保护措施不负责。我们建议您在离开我们的软件后查看第三方网站的隐私政策。

未成年人隐私保护
我们非常重视对未成年人个人信息的保护。请您确保在使用软件时得到法定监护人的同意。

隐私权行使
您享有访问、更正、删除、限制使用和提出异议等权利，您可以通过与我们联系来行使这些权利。

隐私政策的修订
我们有权随时修改本隐私政策。我们将通过适当的方式通知您对隐私政策进行的任何更改。
如有任何关于隐私政策的疑问或意见，您可以随时与我们联系。请注意，在使用软件之前，您应仔细阅读并理解本隐私政策。通过开始使用软件，即表示您同意本隐私政策的内容。
`,
	},
}

// 英文默认协议内容
const agreementInfoEn = {
	user: {
		title: 'Terms of Service',
		desc: () => `This User Agreement (hereinafter referred to as the "Agreement") is an agreement between the user (hereinafter referred to as "you" or "user") and ${siteName.value} (hereinafter referred to as "we" or "Company") regarding your use of ${siteName.value}'s AI assistant software (hereinafter referred to as the "Software"). Please read all terms of this Agreement carefully before using the Software.

1. License Grant
1.1 Use of Software: We grant you a limited, non-exclusive, non-transferable, personal right to use the Software. You may install the Software on your device and access its features and services.
1.2 Software Updates: To improve and optimize the Software experience, we may provide updates from time to time. You agree to accept these updates and understand that new versions may modify or replace features of older versions.

2. Usage Rules
2.1 Lawful Use: You agree to comply with applicable laws and regulations when using the Software and ensure that the Software is used only for lawful purposes. You shall not use the Software for illegal activities or infringe upon the rights of others.
2.2 User Responsibility: You are responsible for your actions and content submitted through the Software. You shall not use the Software to transmit or publish content that is illegal, immoral, inflammatory, defamatory, insulting, or otherwise violates public order and morals. You shall not interfere with the normal operation of the Software or collect personal information of other users.
2.3 Confidentiality: You agree to keep confidential any trade secrets or institutional information obtained through the Software and shall not use it for any commercial or non-commercial purposes.

3. Disclaimer
3.1 Functionality: We will make every effort to ensure the normal operation and stability of the Software, but cannot guarantee that the Software will always be error-free or uninterrupted.
3.2 Third-Party Links: The Software may contain links to third-party websites or resources. These links are for your reference only, and we are not responsible for the content or security of these links.
3.3 Risk Assumption: There are certain risks associated with using the Software, including but not limited to device damage or data loss. You assume these risks.

4. Intellectual Property
4.1 Rights Reserved: The Software and its related content (including but not limited to text, icons, logos, images, audio, video, software code, etc.) are the intellectual property of the Company or its affiliates.
4.2 Usage Restrictions: Unless otherwise permitted in writing by the Company, you may not copy, modify, publish, sell, transfer, display, or otherwise exploit any part or all of the Software content.

5. Termination and Amendment
5.1 Termination: If you violate any terms of this Agreement, the Company has the right to immediately terminate your authorization to use the Software and may pursue legal liability.
5.2 Amendment: The Company has the right to modify this Agreement at any time. The Company will notify you through appropriate means, and your continued use of the Software will be deemed acceptance of the revised Agreement.

6. Applicable Law and Jurisdiction
The validity, interpretation, and performance of this Agreement shall be governed by the laws of the People's Republic of China. In the event of any dispute, both parties shall resolve it through friendly negotiation; if negotiation fails, either party may file a lawsuit with the people's court at the place where this Agreement was signed.
`,
	},
	privacy: {
		title: 'Privacy Policy',
		desc: () => `Welcome to ${siteName.value}'s AI assistant software (hereinafter referred to as the "Software"). Before using the Software, please read this Privacy Policy carefully to understand how we collect, use, and protect your personal information.

Information Collection and Use
1.1 We may collect and process the following types of personal information:
Device Information: Including device model, operating system version, unique device identifiers, and network information.
Usage Information: Including your interaction records with the Software, usage habits, and preferences.
Location Information: If you authorize us to access your device's location information, we may collect and use your geographic location information.
User-Submitted Information: When you interact with the Software, you may submit personal information such as search queries, voice recordings, etc.

1.2 Information Use:
The personal information we collect will be used for the following purposes:
To provide and improve the functionality and services of the Software.
To process your requests and feedback.
To send you information about software updates, promotions, and other related information.
To analyze and compile usage data to understand user needs and improve user experience.

1.3 Information Sharing:
We will take necessary measures to protect the security of your personal information. We will not sell, rent, or share your personal information with third parties unless one of the following conditions is met:
With Your Consent: After obtaining your explicit consent, we may share your personal information with third parties.
Legal Requirements: We may disclose your personal information as required by laws, court orders, or government regulations.

Information Protection and Storage
We will take reasonable technical and organizational security measures to protect your personal information from unauthorized access, use, modification, disclosure, or loss. We will retain your personal information only as necessary and will delete it when no longer needed.

Cookies and Similar Technologies
We use cookies and similar technologies to improve the functionality and performance of the Software. You can manage or disable cookies according to your preferences, but this may affect certain features and services of the Software.

Third-Party Links
The Software may contain third-party links or services, but we are not responsible for the content, privacy policies, and data protection measures of these links. We recommend that you review the privacy policies of third-party websites after leaving our Software.

Protection of Minors' Privacy
We attach great importance to the protection of minors' personal information. Please ensure that you have obtained the consent of your legal guardian when using the Software.

Exercise of Privacy Rights
You have the right to access, correct, delete, restrict use, and object. You can exercise these rights by contacting us.

Revision of Privacy Policy
We have the right to modify this Privacy Policy at any time. We will notify you of any changes to this Privacy Policy through appropriate means.
If you have any questions or comments about this Privacy Policy, please feel free to contact us. Please note that before using the Software, you should carefully read and understand this Privacy Policy. By starting to use the Software, you agree to the content of this Privacy Policy.
`,
	},
}

const showModel = (type: 'user' | 'privacy') => {
	activeAgreement.value = type
	showModal.value = true
}

// 根据语言获取用户协议内容
const userAgreementContent = computed(() => {
	if (isInternational.value) {
		// 英文：优先使用数据库配置，否则使用默认英文内容
		return globalConfig.value?.userAgreement_en?.trim() || agreementInfoEn.user.desc()
	}
	// 中文：优先使用数据库配置，否则使用默认中文内容
	return globalConfig.value?.userAgreement?.trim() || agreementInfoZh.user.desc()
})

// 根据语言获取隐私政策内容
const privacyAgreementContent = computed(() => {
	if (isInternational.value) {
		// 英文：优先使用数据库配置，否则使用默认英文内容
		return globalConfig.value?.privacyAgreement_en?.trim() || agreementInfoEn.privacy.desc()
	}
	// 中文：优先使用数据库配置，否则使用默认中文内容
	return globalConfig.value?.privacyAgreement?.trim() || agreementInfoZh.privacy.desc()
})

// 根据语言获取弹窗标题
const modalTitle = computed(() => {
	if (activeAgreement.value === 'user') {
		return isInternational.value ? agreementInfoEn.user.title : agreementInfoZh.user.title
	}
	return isInternational.value ? agreementInfoEn.privacy.title : agreementInfoZh.privacy.title
})
</script>

<template>
	<div class="deal flex justify-center align-center flex-wrap">
		<div class="pr-[5px]">
			<n-checkbox v-model:checked="isCheck"> </n-checkbox>
		</div>
		<div>
			{{
				isInternational
					? 'I have read and agree to the'
					: '已阅读并同意'
			}}
		</div>
		<div
			class="text-[--primaryColor] cursor-pointer"
			@click="showModel('user')">
			{{ isInternational ? 'Terms of Service' : '《用户协议》' }}
		</div>
		<div>{{ isInternational ? 'and' : '和' }}</div>
		<div
			class="text-[--primaryColor] cursor-pointer"
			@click="showModel('privacy')">
			{{ isInternational ? 'Privacy Policy' : '《隐私政策》' }}
		</div>
		<n-modal
			:style="[
				{
					width: modelWidth,
				},
			]"
			v-model:show="showModal"
			preset="dialog"
			:title="modalTitle">
			<div class="relative h-[500px]">
				<WishScrollBar>
					<div
						class="whitespace-pre-wrap text-[18px] tracking-[0.5px] leading-[24px] px-2"
						v-safe-html="
							activeAgreement == 'user'
								? userAgreementContent
								: privacyAgreementContent
						"></div>
				</WishScrollBar>
			</div>
		</n-modal>
	</div>
</template>

<style lang="scss" scoped></style>
