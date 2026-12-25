import { accountFeatures } from '../constants/accountFeatures'

export const ROUTE_PATHS = {
	home: '/home',
	projects: '/projects',
	teamSettings: '/team/settings',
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

function normalizedPathname(path: string) {
	return path.split(/[?#]/u, 1)[0].replace(/\/+$/, '').toLowerCase() || '/'
}

export function isHomePath(path: string) {
	const pathname = normalizedPathname(path)
	return pathname === '/' || pathname === ROUTE_PATHS.home
}

export function resolvePostLoginPath(target: unknown) {
	if (typeof target !== 'string' || !/^\/(?!\/)/.test(target) || target.includes('\\') || isHomePath(target))
		return ROUTE_PATHS.projects
	return target
}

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

// These workspaces still submit through the site's own provider accounts.
const platformPaths = new Set<string>([
	'/pay', '/draw', '/replicate', ROUTE_PATHS.music, ROUTE_PATHS.modeling,
	ROUTE_PATHS.imagePoster, ROUTE_PATHS.imageBatch, ROUTE_PATHS.imageBackgroundRemoval,
	ROUTE_PATHS.imageColorize, ROUTE_PATHS.imageStyle, ROUTE_PATHS.imageUpscale,
	ROUTE_PATHS.imageEnhance, ROUTE_PATHS.imageInpaint,
])

export function isPlatformPath(path: string) {
	return platformPaths.has(normalizedPathname(normalizeMenuPath(path)))
}

export function isHiddenMenuPath(path: string) {
	const pathname = normalizedPathname(path)
	return pathname === ROUTE_PATHS.creativeChat
		|| (!accountFeatures.teamSettings && pathname === ROUTE_PATHS.teamSettings)
}

export function normalizeMenuItems<T extends { menuPath?: string }>(items: T[], km = false) {
	return items
		.map(normalizeMenuItem)
		.filter(item => item.menuPath && isCoreRoutePath(item.menuPath) && !isHiddenMenuPath(item.menuPath))
		.filter(item => !km || !isPlatformPath(item.menuPath!))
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
