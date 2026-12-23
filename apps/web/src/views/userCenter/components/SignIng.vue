<script setup lang="ts">
import {} from 'vue'
import WishSignIn from '@/components/common/WishSignIn.vue'
import WishScrollBar from '@/components/common/WishScrollBar.vue'
import { useAuthStore } from '@/store'

const authStore = useAuthStore()
const globalConfig = computed(() => authStore.globalConfig)

const tabs = [
	{
		name: 'chap1',
		tab: '今日签到',
	},
	{
		name: 'chap2',
		tab: '连续签到',
	},
]
</script>
<template>
	<div class="h-full w-full justify-between flex">
		<div
			class="primaryRadius bg-[#fff] dark:bg-[#1C1E24] w-[calc(100%-0px)] h-full py-[15px]">
			<!-- w-[calc(100%-320px)] -->
			<span class="font-bold p-[20px]">每日福利</span>
			<WishSignIn :closable="false" />
		</div>
		<div
			class="primaryRadius w-[300px] h-full justify-between flex-col flex"
			v-if="false">
			<div
				class="flex flex-col primaryRadius bg-[#fff] dark:bg-[#1C1E24] h-[calc(100%-210px)] p-4 justify-between">
				<n-tabs
					type="segment"
					animated>
					<n-tab
						v-for="(tab, i) in tabs"
						:key="i"
						:name="tab.name"
						:tab="tab.tab">
					</n-tab>
				</n-tabs>
				<div class="h-[calc(100%-40px)] relative">
					<WishScrollBar>
						<div class="flex flex-col w-full py-4 space-y-[20px]">
							<div
								class="flex justify-between text-[12px] items-center cursor-pointer hover:bg-[--primarySecondColor] dark:hover:bg-[--darkPrimaryColor] transition-all ease-linear duration-500 py-2 primaryRadius overflow-hidden"
								v-for="i in 10"
								:key="i">
								<img
									class="primaryRadius w-[40px] h-[40px]"
									src="../../../assets/avatar.png"
									alt="" />
								<div class="flex flex-col w-[70px] pl-[10px]">
									<n-ellipsis class="w-[70px]">
										<span class="font-bold">哈哈哈哈哈哈哈哈哈</span>
									</n-ellipsis>
									<span class="text-[--textGray] text-[12px]">09:00:00</span>
								</div>
								<div class="flex flex-col w-[160px] items-end">
									<span>绘画{{ globalConfig.clientIntegralIcon }}20000</span>
									<div class="flex">
										<span>高级{{ globalConfig.clientIntegralIcon }}20000</span>
										<span>基础{{ globalConfig.clientIntegralIcon }}20000</span>
									</div>
								</div>
							</div>
						</div>
					</WishScrollBar>
				</div>
			</div>
			<div
				class="flex flex-col primaryRadius h-[200px] bg-[#fff] dark:bg-[#1C1E24] p-3 justify-around">
				<span class="font-bold">注意事项</span>
				<div class="flex flex-col text-[#7A808A] text-[12px]">
					<span>1.提问也是门艺术哦~尽量清晰描述您的需次。</span
					><span>2.左边内容为 A! 生成，不代表开发者和本平台立场。</span
					><span>3.请勿过度依赖AI,AI回复的内容仅供您参考</span
					><span>4.请具备参考对错的能力，AI不一定全对。</span>
				</div>
			</div>
		</div>
	</div>
</template>
<style scoped lang="less">
//
</style>
