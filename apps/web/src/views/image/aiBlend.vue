<script setup lang="ts">
import { computed, ref } from 'vue'
import { useMessage, NSelect } from 'naive-ui'
import { drawReImg } from '@/api'
import config from './draw.json'
import { t } from '@/locales'
import HotToast from './components/HotToast.vue'
import WishGetBase64Imgs from '@/components/common/WishGetBase64Imgs.vue'
import drawBtns from './components/drawBtns.vue'
defineProps<{
	mjDrawConfig: Tp.mjDrawConfig
}>()
const ms = useMessage()
const st = ref({ dimensions: 'SQUARE' })
const drawlocalized = computed(() => {
	let localizedConfig: any = {}
	Object.keys(config).forEach((key) => {
		localizedConfig[key] = ((config as any)[key] as any).map((option: any) => {
			// 假设 labelKey 如 "draw.qualityList.general"
			let path = option.labelKey // 直接使用 labelKey 作为路径
			return {
				...option,
				label: t(path), // 从 i18n 中获取本地化的标签
			}
		})
	})
	return localizedConfig
})
const base64List = ref<string[]>([])
const $emit = defineEmits(['drawCreate'])
const createImg = async (type: Tp.speedType) => {
	if (base64List.value.length < 2) return ms.warning('最少两张图片!')
	const data = {
		type,
		base64Array: base64List.value,
		operation: 'blend',
		model:"MJ"
	}
	await drawReImg(data)
	$emit('drawCreate', data)
	ms.success('操作成功!')
}
</script>
<template>
	<div class="flex flex-col space-y-[15px]">
		<HotToast :msg="mjDrawConfig.blendNoticeInfo" />
		<WishGetBase64Imgs
			v-model:base64-list="base64List"
			msg="上传混图"
			:max="4" />
		<section class="flex justify-between items-center">
			<div>{{ $t('mjchat.size') }}</div>
			<n-select
				v-model:value="st.dimensions"
				:options="drawlocalized.dimensionsList"
				size="small"
				class="!w-[70%]"
				:clearable="true" />
		</section>
		<drawBtns
			relax-name="常规合成"
			fast-name="快速合成"
			@create-img="createImg" />

		<ul class="text-[12px] text-[#7B7D80] flex flex-col gap-1">
			<div class="text-[black] font-bold text-[14px] dark:text-[#fff]">
				使用说明：
			</div>
			<li>- 混图需要2-6张图片、请注意张数</li>
			<li>- 单张图片大小不可大于5M</li>
			<li>- 图片顺序越前，权重越高</li>
			<li>- 建议把你最想融合的图片放在最前面</li>
		</ul>
	</div>
</template>
<style scoped>
.myblend {
	--my-blend-img-size: 80px;
}
</style>
