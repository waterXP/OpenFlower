/// <reference types="vitest/config" />
import path from 'path'
import { DEFAULT_SITE_NAME } from '../../packages/ui/home/content.mjs'
import type { PluginOption } from 'vite'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'
import AutoImport from 'unplugin-auto-import/vite'
import Components from 'unplugin-vue-components/vite'
import { NaiveUiResolver } from 'unplugin-vue-components/resolvers'

import vueJsx from '@vitejs/plugin-vue-jsx'
import { licenseAssets } from '../../scripts/lib/license-assets.mjs'

function setupPlugins(env: ImportMetaEnv): PluginOption[] {
	return [
		licenseAssets(),
		vueJsx(),
		vue(),
		AutoImport({
			imports: [
				'vue',
				{
					'naive-ui': [
						'useDialog',
						'useMessage',
						'useNotification',
						'useLoadingBar',
					],
				},
			],
		}),
		Components({
			resolvers: [NaiveUiResolver()],
		}),
		env.VITE_GLOB_APP_PWA === 'true' &&
		VitePWA({
			injectRegister: 'auto',
			workbox: { maximumFileSizeToCacheInBytes: 3 * 1024 * 1024 },
			manifest: {
				name: DEFAULT_SITE_NAME,
				short_name: DEFAULT_SITE_NAME,
				icons: [
					{ src: 'logo.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
				],
			},
		}),
	]
}

export default defineConfig((env) => {
	const viteEnv = loadEnv(env.mode, process.cwd()) as unknown as ImportMetaEnv

	return {
		base: '/',
		resolve: {
			alias: {
				'@': path.resolve(process.cwd(), 'src'),
			},
		},
		plugins: setupPlugins(viteEnv),
		server: {
			host: '127.0.0.1',
			port: 12002,
			open: false,
			proxy: {
				'/service_file/': {
					target: 'http://127.0.0.1:9522',
				},
				'/api': {
					target: `http://127.0.0.1:9522`,
					ws: true,
					// SSO compares Host with the browser callback origin.
					changeOrigin: false,
				},
			},
		},
		build: {
			outDir: 'chat-dist',
			reportCompressedSize: false,
			sourcemap: false,
			commonjsOptions: {
				ignoreTryCatch: false,
			},
			minify: 'oxc',
		},
		test: {
			include: ['tests/**/*.spec.ts'],
			environment: 'jsdom',
			globals: false,
			passWithNoTests: true,
		},
		define: {
			// __VUE_I18N_FULL_INSTALL__: false,
			// __VUE_I18N_LEGACY_API__: false,
			// __INTLIFY_PROD_DEVTOOLS__: false,
			// __VUE_OPTIONS_API__: true,
			// __VUE_PROD_DEVTOOLS__: true,
			// __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: true,
		},
		//添加glb静态资源
		assetsInclude: ['**/*.glb'],
	}
})
