import { accountFeatures } from '../constants/accountFeatures'

export const ROUTE_PATHS = {
	home: '/home',
	chat: '/chat',
	creativeChat: '/creative-chat',
	image: '/image',
	video: '/video',
	audio: '/audio',
	music: '/music',
	musicDetails: '/music/details',
	textToImage: '/text-to-image',
	imageToImage: '/image-to-image',
	design: '/design',
	modeling: '/modeling',
	imagePoster: '/image/poster',
	imageBatch: '/image/batch',
	canvasPreview: '/canvas/preview',
	imageBackgroundRemoval: '/image/background-removal',
	imageColorize: '/image/colorize',
	imageStyle: '/image/style',
	imageUpscale: '/image/upscale',
	imageEnhance: '/image/enhance',
	imageInpaint: '/image/inpaint',
} as const

export const LEGACY_ROUTE_REDIRECTS: Readonly<Record<string, string>> = {
	'/llmchat': ROUTE_PATHS.chat,
	'/midjourney': ROUTE_PATHS.image,
	'/aiVideo': ROUTE_PATHS.video,
	'/aiMusic': ROUTE_PATHS.music,
	'/musicDetails': ROUTE_PATHS.musicDetails,
	'/charDraw': ROUTE_PATHS.textToImage,
	'/imgToImg': ROUTE_PATHS.imageToImage,
	'/aiDesign': ROUTE_PATHS.design,
	'/aiModeling': ROUTE_PATHS.modeling,
	'/imgposter': ROUTE_PATHS.imagePoster,
	'/mj-batch': ROUTE_PATHS.imageBatch,
	'/canvas-preview': ROUTE_PATHS.canvasPreview,
	'/segmentation': ROUTE_PATHS.imageBackgroundRemoval,
	'/colorize': ROUTE_PATHS.imageColorize,
	'/imgstyle': ROUTE_PATHS.imageStyle,
	'/scale': ROUTE_PATHS.imageUpscale,
	'/enhance': ROUTE_PATHS.imageEnhance,
	'/inpaint': ROUTE_PATHS.imageInpaint,
}

export function normalizeMenuPath(path: string) {
	const suffixIndex = path.search(/[?#]/u)
	const pathname = suffixIndex === -1 ? path : path.slice(0, suffixIndex)
	const suffix = suffixIndex === -1 ? '' : path.slice(suffixIndex)
	return `${LEGACY_ROUTE_REDIRECTS[pathname] ?? pathname}${suffix}`
}

export function normalizeMenuItem<T extends { menuPath?: string }>(item: T): T {
	return item.menuPath ? { ...item, menuPath: normalizeMenuPath(item.menuPath) } : item
}

export function normalizeMenuItems<T extends { menuPath?: string }>(items: T[]) {
	return items
		.map(normalizeMenuItem)
		.filter(item => Boolean(item.menuPath && isCoreRoutePath(item.menuPath)))
		.filter(item => accountFeatures.subscriptions || !/^\/pay(?:[/?#]|$)/.test(item.menuPath!))
}

const CORE_ROUTE_PREFIXES = [
	'/home',
	'/chat',
	'/creative-chat',
	'/role',
	'/image',
	'/text-to-image',
	'/image-to-image',
	'/design',
	'/draw',
	'/video',
	'/music',
	'/audio',
	'/modeling',
	'/canvas',
	'/projects',
	'/explore',
	'/team',
	'/user-center',
	'/pay',
	'/share',
	'/reseller',
] as const

export function isCoreRoutePath(path: string) {
	const pathname = path.split(/[?#]/u, 1)[0]
	return CORE_ROUTE_PREFIXES.some(prefix => pathname === prefix || pathname.startsWith(`${prefix}/`))
}

export function normalizeConfiguredRouteName(name: string) {
	const legacyNames: Readonly<Record<string, string>> = {
		Chat: 'Chat',
		LLMChat: 'Chat',
		Midjourney: 'Image',
	}
	return legacyNames[name] ?? name
}
