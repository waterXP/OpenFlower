<script setup lang="ts">
import { ref } from 'vue'
import { useMessage } from 'naive-ui'
import { drawReImg } from '@/api'
import HotToast from './components/HotToast.vue'
import WishGetBase64Imgs from '@/components/common/WishGetBase64Imgs.vue'
import drawBtns from './components/drawBtns.vue'
defineProps<{
	mjDrawConfig: Tp.mjDrawConfig
}>()
const ms = useMessage()
const base64List = ref<string[]>([])
const $emit = defineEmits(['drawCreate'])
const createImg = async (type: Tp.speedType) => {
	if (base64List.value.length < 1) return ms.warning('最少一张图片!')
	const data = {
		type,
		base64: base64List.value[0],
		operation: 'describe',
		model:"MJ"
	}
	await drawReImg(data)
	$emit('drawCreate', data)
	ms.success('操作成功!')
}
</script>
<template>
	<div class="flex flex-col space-y-[15px]">
		<HotToast :msg="mjDrawConfig.dellDrawNoticeInfo" />
		<div>
			<div class="flex justify-between py-2 font-[600]">
				<div>解析图片</div>
				<div></div>
			</div>
			<WishGetBase64Imgs
				v-model:base64-list="base64List"
				:max="1" />
		</div>
		<drawBtns
			relax-name="常规解析"
			fast-name="快速解析"
			@create-img="createImg" />

		<ul class="text-[12px] text-[#7B7D80] flex flex-col gap-1">
			<div class="text-[black] font-bold text-[14px] dark:text-[#fff]">
				使用说明：
			</div>
			<li>- 图像解析根据您上传的图片，解读出相关的提示词</li>
			<li>- 提示词可用于重新绘制图像 - 只能上传 jpg/png 文件</li>
			<li>- 图片大小不可超过10MB</li>
		</ul>
	</div>
</template>
