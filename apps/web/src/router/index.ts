import type { App } from 'vue'
import type { RouteRecordRaw } from 'vue-router'

import {
	createRouter,
	// createWebHashHistory,
	createWebHistory,
} from 'vue-router'
import { setupSiteBranding } from './siteBranding'
import { setupPageGuard } from './permission'
import { LEGACY_ROUTE_REDIRECTS, ROUTE_PATHS } from './paths'
import { accountFeatures } from '@/constants/accountFeatures'
import { Layout } from '@/layout'

const legacyRedirectRoutes: RouteRecordRaw[] = Object.entries(LEGACY_ROUTE_REDIRECTS).map(([path, target]) => ({
	path,
	redirect: to => ({ path: target, query: to.query, hash: to.hash }),
}))

const routes: RouteRecordRaw[] = [
	{
		path: '/auth/modelsell/callback',
		name: 'ModelsellSsoCallback',
		component: () => import('@/views/auth/ModelsellCallback.vue'),
	},
	{
		path: '/auth/modelsell/embed',
		name: 'ModelsellEmbeddedSso',
		component: () => import('@/views/auth/ModelsellEmbed.vue'),
	},
	{
		path: '/',
		name: 'Layout',
		component: Layout,
		redirect: ROUTE_PATHS.home,
		children: [
			{
				path: ROUTE_PATHS.creativeChat,
				name: 'CreativeChat',
				component: () => import('@/views/creativeChat/index.vue'),
				meta: { title: '对话创作', requiresAuth: true },
			},
			{
				path: '/menu/:menuId',
				name: 'ConfiguredMenu',
				component: () => import('@/views/menu/ConfiguredMenu.vue'),
			},
			// 首页
			{
				path: ROUTE_PATHS.home,
				name: 'Liblib',
				component: () => import('@/views/liblib/CanvasHome.vue'),
			},
			//文生图
			{
				path: ROUTE_PATHS.textToImage,
				name: 'CharDraw',
				component: () => import('@/views/charDraw/index.vue'),
			},
			//图生图
			{
				path: ROUTE_PATHS.imageToImage,
				meta: { requiresAuth: true },
				name: 'ImgToImg',
				component: () => import('@/views/imgToImg/index.vue'),
			},
			// 画板
			{
				path: '/canvas',
				name: 'Canvas',
				component: () => import('@/views/canvas/index.vue'),
			},
			{
				path: ROUTE_PATHS.projects,
				name: 'CanvasProjects',
				component: () => import('@/views/canvas/projects.vue'),
			},
			{
				path: '/explore',
				name: 'CanvasExplore',
				component: () => import('@/views/canvas/explore.vue'),
			},
			{
				path: ROUTE_PATHS.canvasPreview,
				name: 'CanvasPreview',
				component: () => import('@/views/canvas/preview.vue'),
			},
			// 抠图
			{
				path: ROUTE_PATHS.imageBackgroundRemoval,
				name: 'Segmentation',
				component: () => import('@/views/imgActions/segmentation.vue'),
			},
			// 照片上色
			{
				path: ROUTE_PATHS.imageColorize,
				name: 'Colorize',
				component: () => import('@/views/imgActions/colorize.vue'),
			},
			// 风格迁移
			{
				path: ROUTE_PATHS.imageStyle,
				name: 'ImgStyle',
				component: () => import('@/views/imgActions/imgStyle.vue'),
			},
			// 图片高清放大
			{
				path: ROUTE_PATHS.imageUpscale,
				name: 'Scale',
				component: () => import('@/views/imgActions/scale.vue'),
			},

			// 老照片修复
			{
				path: ROUTE_PATHS.imageEnhance,
				name: 'Enhance',
				component: () => import('@/views/imgActions/enhance.vue'),
			},
			// 设计
			{
				path: ROUTE_PATHS.design,
				name: 'Design',
				component: () => import('@/views/aiDesign/index.vue'),
			},
			// 视频
			{
				path: ROUTE_PATHS.video,
				meta: { requiresAuth: true },
				name: 'Video',
				component: () => import('@/views/video/index.vue'),
			},
			// 对话
			{
				path: ROUTE_PATHS.chat,
				name: 'Chat',
				component: () => import('@/views/chat/chat.vue'),
			},
			{
				path: ROUTE_PATHS.music,
				meta: { requiresAuth: true },
				name: 'Music',
				component: () => import('@/views/music/index.vue'),
			},
			{
				path: ROUTE_PATHS.audio,
				meta: { requiresAuth: true },
				name: 'Audio',
				component: () => import('@/views/audio/index.vue'),
			},
			{
				path: ROUTE_PATHS.modeling,
				meta: { requiresAuth: true },
				name: 'Modeling',
				component: () => import('@/views/aiModeling/index.vue'),
			},
			{
				path: ROUTE_PATHS.musicDetails,
				name: 'MusicDetails',
				component: () => import('@/views/music/musicDetails.vue'),
			},
			{
				path: '/draw',
				name: 'Draw',
				component: () => import('@/views/draw/index.vue'),
			},
			{
				path: ROUTE_PATHS.image,
				meta: { requiresAuth: true },
				name: 'Image',
				component: () => import('@/views/image/draw.vue'),
			},
			{
				path: '/role',
				meta: { requiresAuth: true },
				name: 'Role',
				component: () => import('@/views/chat/role.vue'),
			},
			{
				path: '/user-center',
				meta: { requiresAuth: true },
				name: 'UserCenter',
				component: () => import('@/views/userCenter/index.vue'),
			},
			{
				path: '/pay',
				name: 'Pay',
				component: () => import('@/views/pay/index.vue'),
			},
			{
				path: '/share',
				name: 'Share',
				component: () => import('@/views/share/index.vue'),
			},
			{
				path: '/reseller',
				name: 'Reseller',
				component: () => import('@/views/reseller/index.vue'),
			},
			{
				path: ROUTE_PATHS.imageInpaint,
				name: 'Inpaint',
				component: () => import('@/views/inpaint/index.vue'),
			},
			{
				path: '/replicate',
				name: 'Replicate',
				component: () => import('@/views/replicate/index.vue'),
			},
			{
				path: ROUTE_PATHS.imagePoster,
				name: 'ImagePoster',
				component: () => import('@/views/imgActions/imgPoster.vue'),
				meta: {
					title: '创意海报生成',
					requiresAuth: true
				}
			},
			{
				path: ROUTE_PATHS.imageBatch,
				name: 'ImageBatch',
				component: () => import('@/views/image/mjBatchTask/index.vue'),
				meta: {
					title: '批量任务',
					requiresAuth: true
				}
			},
			accountFeatures.teamSettings
				? {
					path: ROUTE_PATHS.teamSettings,
					name: 'TeamSettings',
					component: () => import('@/views/team/settings.vue'),
					meta: { title: '团队设置', requiresAuth: true },
				}
				: { path: ROUTE_PATHS.teamSettings, redirect: ROUTE_PATHS.home },
		],
	},
	{
		path: '/accredit',
		name: 'Accredit',
		component: () => import('@/views/accredit/index.vue'),
	},
	// 主页
	// {
	// 	path: '/home',
	// 	name: 'Home',
	// 	component: () => import('@/views/home/index.vue'),
	// },
	{
		path: '/welcome',
		name: 'Welcome',
		component: () => import('@/views/welcome/index.vue'),
	},
	{
		path: '/login',
		alias: '/auth/dingtalk/callback',
		name: 'Login',
		component: () => import('@/views/login/index.vue'),
	},
	{
		path: '/404',
		name: '404',
		component: () => import('@/views/exception/404/index.vue'),
	},
	{
		path: '/500',
		name: '500',
		component: () => import('@/views/exception/500/index.vue'),
	},
	{
		path: '/canvas-projects',
		redirect: ROUTE_PATHS.projects,
	},
	{
		path: '/canvas-explore',
		redirect: '/explore',
	},
	...legacyRedirectRoutes,
	{
		path: '/:pathMatch(.*)*',
		name: 'NotFound',
		redirect: '/404',
	},
]

export const router = createRouter({
	history: createWebHistory(),
	// history: createWebHashHistory(),
	routes,
	scrollBehavior: () => ({ left: 0, top: 0 }),
})

setupPageGuard(router)

export async function setupRouter(app: App) {
	app.onUnmount(app.runWithContext(() => setupSiteBranding(router)))
	app.use(router)
	await router.isReady()
}
