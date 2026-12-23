import { describe, expect, it } from 'vitest'
import {
	LEGACY_ROUTE_REDIRECTS,
	ROUTE_PATHS,
	normalizeConfiguredRouteName,
	normalizeMenuItems,
	normalizeMenuPath,
} from '@/router/paths'

describe('user-facing route contract', () => {
	it('uses stable lowercase paths for creation surfaces', () => {
		expect(ROUTE_PATHS.chat).toBe('/chat')
		expect(ROUTE_PATHS.image).toBe('/image')
		expect(ROUTE_PATHS.video).toBe('/video')
		expect(ROUTE_PATHS.music).toBe('/music')
		expect(ROUTE_PATHS.audio).toBe('/audio')
		expect(ROUTE_PATHS.musicDetails).toBe('/music/details')
	})

	it('keeps legacy public links as redirects', () => {
		expect(LEGACY_ROUTE_REDIRECTS['/midjourney']).toBe('/image')
		expect(LEGACY_ROUTE_REDIRECTS['/aiVideo']).toBe('/video')
		expect(LEGACY_ROUTE_REDIRECTS['/aiMusic']).toBe('/music')
		expect(LEGACY_ROUTE_REDIRECTS['/llmchat']).toBe('/chat')
	})

	it('normalizes legacy menu paths without losing query strings', () => {
		expect(normalizeMenuPath('/midjourney?tab=2#result')).toBe('/image?tab=2#result')
		expect(normalizeMenuPath('/music')).toBe('/music')
	})

	it('normalizes fetched menu items without mutating the response', () => {
		const menus = [
			{ menuPath: '/aiMusic', menuName: 'Music' },
			{ menuPath: '/creative-chat#history', menuName: 'CreativeChat' },
			{ menuPath: '/pay?plan=monthly', menuName: '订阅套餐' },
			{ menuPath: '/share', menuName: 'Referral' },
			{ menuPath: '/reseller', menuName: 'Reseller' },
			{ menuPath: '/ppt', menuName: 'PPT' },
		]
		expect(normalizeMenuItems(menus)).toEqual([
			{ menuPath: '/music', menuName: 'Music' },
			{ menuPath: '/share', menuName: 'Referral' },
			{ menuPath: '/reseller', menuName: 'Reseller' },
		])
		expect(menus[0].menuPath).toBe('/aiMusic')
	})

	it('does not expose camelCase canonical paths', () => {
		for (const path of Object.values(ROUTE_PATHS))
			expect(path).not.toMatch(/[A-Z]/)
	})

	it('does not assign one canonical path to multiple pages', () => {
		const paths = Object.values(ROUTE_PATHS)
		expect(new Set(paths).size).toBe(paths.length)
	})

	it('keeps legacy configured route names compatible', () => {
		expect(normalizeConfiguredRouteName('LLMChat')).toBe('Chat')
		expect(normalizeConfiguredRouteName('Midjourney')).toBe('Image')
	})
})
