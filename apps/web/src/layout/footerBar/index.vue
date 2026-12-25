<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router'
import { computed, onBeforeMount, ref, watch } from 'vue'
import { SvgIcon } from '@/components/common'
import { useAuthStore } from '@/store'
import { fetchQueryMenuAPI } from '@/api/config'
import { useMessage } from 'naive-ui'
import { useToRefsAppStore } from '@/store/wishAppStore'
import { handleRouterData } from '@/utils/wishCommon'
import { normalizeMenuItems } from '@/router/paths'
interface MenuItem extends Tp.MenuItem {}
const menuLista = ref<Tp.MenuItem[]>([])
const message = useMessage()
const { globalMenus } = useToRefsAppStore()

async function queryMenu() {
	const res = await fetchQueryMenuAPI<Tp.MenuItem[]>({ menuPlatform: 0 })
	if (!res.success) return
	// menuLista.value = res.data
	const normalizedMenus = normalizeMenuItems(res.data, !!authStore.userInfo?.km)
	globalMenus.value = normalizedMenus
	const { masterList } = handleRouterData(normalizedMenus)
	menuLista.value = masterList
}

const router = useRouter()
const route = useRoute()
const activeRoutePath = computed(() => route.path)
const authStore = useAuthStore()
watch(() => !!authStore.userInfo?.km, queryMenu)
const isLogin = computed(() => authStore.isLogin)

function handleToPage(menu: MenuItem) {
	const { menuPath, isNeedAuth } = menu
	if (isNeedAuth && !isLogin.value) {
		message.warning('请先登录后访问！')
		authStore.setLoginDialog(true)
		return
	}
	return router.push({ path: menuPath })
}

function isActive(item: MenuItem) {
	const { menuPath } = item
	if (menuPath) {
		return menuPath === activeRoutePath.value
	}
}

onBeforeMount(() => {
	queryMenu()
})
</script>

<template>
	<footer class="bg-white dark:bg-[#25272c]">
		<div
			class="grid border-t py-1 dark:border-t-neutral-800 grid-cols-2"
			:style="{
				gridTemplateColumns: `repeat(${menuLista.length}, minmax(0, 1fr))`,
			}">

			<a
				v-for="item in menuLista"
				:key="item.id"
				:class="[
					isActive(item)
						? 'text-[--primaryColor] dark:text-[--darkPrimaryColor]'
						: '',
				]"
				class="cursor-pointer text-center leading-4"
				@click="handleToPage(item)">
        <n-badge :value="item.badge||0"  :color="item.badgeColor" :offset="[10,5]" >
          <div>
				<span class="inline-block text-xl">
					<SvgIcon
						:icon="item.menuIcon"
						class="mb-1 inline-block text-lg" />
				</span>
				<p class="text-xs">{{ item.menuTipText }}</p>
      </div>
      </n-badge>
			</a>

		</div>
	</footer>
</template>
