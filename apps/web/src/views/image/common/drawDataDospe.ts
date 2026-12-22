import { useAuthStore } from '@/store'
import { removeImgUrl, removeSrefCref } from '@/utils/wishCommon'

export type cateBtnName =
	| '变幻'
	| '扩展'
	| '平移'
	| '放大'
	| '微调'
	| '未知'
	| '重绘'

export const imgCateBtnNames: cateBtnName[] = [
	'变幻',
	'扩展',
	'平移',
	'放大',
	'微调',
	'重绘',
	'未知',
]

export const cateBtns = ref<{
	[key in cateBtnName]: cateBtn
}>({
	变幻: {
		title: '变幻',
		key: ['Upscale', 'Vary'],
		btns: [],
	},
	扩展: {
		title: '扩展',
		key: [
			'Zoom Out 1.5x',
			'Zoom Out 2x',
			// "Custom Zoom"
		],
		btns: [],
	},
	平移: {
		title: '平移',
		key: ['⬅️', '➡️', '⬆️', '⬇️', 'Make Square'],
		btns: [],
	},
	放大: {
		title: '放大',
		key: ['U1', 'U2', 'U3', 'U4'],
		btns: [],
	},
	微调: {
		title: '微调',
		key: ['V1', 'V2', 'V3', 'V4'],
		btns: [],
	},
	未知: {
		title: '未知',
		key: [
			// "❤️"
		],
		btns: [],
	},
	重绘: {
		title: '重绘',
		key: ['🔄'],
		btns: [],
	},
})

export const cateBtnNames = Object.values(cateBtns.value).map(
	(cate) => cate.title
)

/**
 * @description: 获取种子信息
 * @param {Tp.DrawImgInfo} item
 * @returns {Tp.DrawImgMessageInfo} imgSeedInfo
 */
export const getSeedInfo = (item: Tp.DrawImgInfo) => {
	if (!item.messageInfo) {
		return undefined
	}
	let imgSeedInfo = item.messageInfo
	if (typeof imgSeedInfo == 'object') {
		return imgSeedInfo
	} else {
		try {
			imgSeedInfo = JSON.parse(imgSeedInfo)
		} catch (error) {}
	}
	if (typeof imgSeedInfo != 'object') {
		throw new Error('解析失败')
	}
	return imgSeedInfo
}

/**
 * @description: 获取文件信息
 * @param {Tp.DrawImgInfo} item
 * @returns {Tp.DrawImgFileInfo} imgFileInfo
 */
export const getFileInfo = (item: Tp.DrawImgInfo) => {
	if (!item.fileInfo) {
		return undefined
	}
	let imgFileInfo = item.fileInfo
	if (typeof imgFileInfo == 'object') {
		return imgFileInfo
	} else {
		try {
			imgFileInfo = JSON.parse(imgFileInfo)
		} catch (error) {}
	}
	if (typeof imgFileInfo != 'object') {
		throw new Error('解析失败')
	}
	return imgFileInfo
}

/**
 * @description: 获取图片信息
 * @param {Tp.DrawImgInfo} item
 * @returns {Tp.DrawImgMessageInfo} imgSeedInfo
 */
export const getDrawImg = (info: Tp.DrawImgFileInfo) => {
		return info?.cosUrl
}
/**
 * @description: 获取图片预览
 * @param {Tp.DrawImgMessageInfo} info
 * @returns {string} imageUrl
 */
export const getPriviewImg = (info?: Tp.DrawImgMessageInfo) => {
	return info?.imageUrl
}

/**
 * @description: 获取图片状态
 * @param {Tp.DrawImgInfo} info
 * @returns {string} status
 */
export const getDrawStatus = (info: Tp.DrawImgInfo) => {
	const { status } = info
	if (status === 2 || status == 1) return 'info'
	if (status === 3) return 'primary'
	if (status === 4) return 'error'
	if (status === 5) return 'error'
	return 'info'
}

export type CateMenuBtn = {
	icon: string
	cate: cateBtnName
	btns?: Tp.Button[]
	// 扣除积分
	price?: Ref<number | undefined> | string
}

/**
 * @description: 获取渲染分类菜单
 * @param {boolean} isFast
 * @returns {CateMenuBtn[]} renderCateMenus
 * @example getRenderCateMenusTemp(true)
 */
export const getRenderCateMenusTemp = (isFast: boolean) => {
	const authStore = useAuthStore()
	const globalConfig = computed(() => authStore.globalConfig)
	const renderCateMenus: CateMenuBtn[] = [
		{
			cate: '变幻',
			icon: 'mingcute:magic-2-line',
			// 扣除积分
			price: isFast
				? globalConfig.value.fastVariantsMjPrice
				: globalConfig.value.relaxVariantsMjPrice,
		},
		{
			cate: '扩展',
			icon: 'mingcute:artboard-line',
			price: isFast
				? globalConfig.value.fastVariantsMjPrice
				: globalConfig.value.relaxVariantsMjPrice,
		},
		{
			cate: '平移',
			icon: 'mingcute:direction-arrow-line',
			price: isFast
				? globalConfig.value.fastArrowMjPrice
				: globalConfig.value.relaxArrowMjPrice,
		},
		{
			cate: '放大',
			icon: 'mingcute:fullscreen-line',
			price: isFast
				? globalConfig.value.fastZoomInMjPrice
				: globalConfig.value.relaxZoomInMjPrice,
		},
		{
			cate: '微调',
			icon: 'mingcute:magic-1-line',
			price: isFast
				? globalConfig.value.fastVariantsMjPrice
				: globalConfig.value.relaxVariantsMjPrice,
		},
		{
			cate: '重绘',
			icon: 'mingcute:repeat-line',
			price: isFast
				? globalConfig.value.fastReMjPrice
				: globalConfig.value.relaxReMjPrice,
		},
	]
	return renderCateMenus
}

interface cateBtn {
	title: cateBtnName
	key: string | string[]
	btns: Tp.Button[]
}
export const keysToChinese: Record<string, string> = {
	U1: '左上',
	U2: '右上',
	U3: '左下',
	U4: '右下',
	V1: '左上',
	V2: '右上',
	V3: '左下',
	V4: '右下',
	'🔄': '重绘',
	'Upscale (2x)': '2倍',
	'Upscale (4x)': '4倍',
	'Upscale (Subtle)': '2倍',
	'Upscale (Creative)': '4倍',
	'Vary (Subtle)': '微弱',
	'Vary (Strong)': '强烈',
	'Vary (Region)': '局部重绘',
	'Zoom Out 2x': '扩展2.0',
	'Zoom Out 1.5x': '扩展1.5',
	'Custom Zoom': '自定义扩展',
	'⬅️': '向左',
	'➡️': '向右',
	'⬆️': '向上',
	'⬇️': '向下',
	'Make Square': '正方形',
	'Redo Upscale (Subtle)': '微妙',
	'Redo Upscale (Creative)': '创意',
}
/**
 * @description: 获取分类按钮
 */
export const getCateBtns = (
	buttons: Tp.DrawImgMessageInfo['buttons'],
	isFast: boolean = false
) => {
	const cateBtnsCopy: cateBtn[] = []
	const unknowArr: Tp.DrawImgMessageInfo['buttons'] = []
	Object.keys(cateBtns.value).forEach((key) => {
		cateBtnsCopy.push(cateBtns.value[key as cateBtnName])
	})
	const allKeys = cateBtnsCopy.map((cate) => cate.key).flat()
	buttons.forEach((btn) => {
		const btnLabel = btn.label
		const btnEmoji = btn.emoji
		if (!allKeys.includes(btnLabel) && !allKeys.includes(btnEmoji)) {
			unknowArr.push(btn)
		}
	})
	cateBtnsCopy.map((cate) => {
		const { key } = cate
		if (Array.isArray(key)) {
			key.map((k) => {
				buttons.map((btn) => {
					if (btn.label.includes(k) || btn.emoji.includes(k)) {
						cate.btns.push(btn)
					}
				})
			})
		} else {
			buttons.map((btn) => {
				if (btn.label.includes(key) || btn.emoji.includes(key)) {
					cate.btns.push(btn)
				}
			})
		}
	})
	const objCateBtnsCopy = { ...cateBtns.value }
	cateBtnsCopy.map((cate) => {
		objCateBtnsCopy[cate.title] = cate
	})
	const menu: CateMenuBtn[] = []
	const renderCateMenus = getRenderCateMenusTemp(isFast)
	cateBtnNames.map((cateName) => {
		const btns = objCateBtnsCopy[cateName].btns
		const find = renderCateMenus.find((cate) => cate.cate == cateName)
		if (find && btns.length) {
			find.btns = btns
			menu.push(find as any)
		}
	})
	return {
		unknowArr,
		menu,
	}
}

/**
 * @description: 获取提示渲染
 */
export const getPromptRender = (info: Tp.DrawImgMessageInfo) => {
	const { promptEn } = info
	const isHas = promptEn?.includes('\n\n')
	if (isHas) {
		return promptEn.split('\n\n')
	} else {
		return promptEn
	}
}

/**
 * @description: 获取提示选项渲染
 * @param {Tp.DrawImgMessageInfo} info
 * @returns {string} options
 * @example getPromptOptionsRender(info)
 */
export const getPromptOptionsRender = (info?: Tp.DrawImgMessageInfo) => {
	const o = {
		desc: '',
		options: '',
	}
	if (typeof info?.promptEn === 'string') {
		const { promptEn } = info
		const index = promptEn.indexOf('--')
		if (index != -1) {
			o.desc = removeSrefCref(removeImgUrl(promptEn.slice(0, index)))
			o.options = removeSrefCref(removeImgUrl(promptEn.slice(index)))
		} else {
			o.desc = promptEn
		}
	}
	return o
}
