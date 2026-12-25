import { enableAutoUnmount, flushPromises, shallowMount } from '@vue/test-utils'
import { NTabPane, NTabs } from 'naive-ui'
import { afterEach, expect, it, vi } from 'vitest'
import AssetManager from '@/views/canvas/components/modals/AssetManager.vue'

const assets = vi.hoisted(() => ({
  recentAssets: [], myAssets: [], teamAssets: [], publicAssets: [],
  fetchRecent: vi.fn(), fetchMy: vi.fn(), fetchTeam: vi.fn(), fetchPublic: vi.fn(),
}))
vi.mock('@/store', () => ({ useAssetStore: () => assets }))
vi.mock('@/api/directUpload', () => ({ uploadFileDirect: vi.fn() }))
vi.mock('@/locales', () => ({ t: (key: string) => key }))
enableAutoUnmount(afterEach)

function mountManager() {
  return shallowMount(AssetManager, {
    props: { show: false, teamId: 7, isOwner: true },
    global: { stubs: {
      Modal: { props: ['show'], template: '<div v-if="show"><slot /></div>' },
      Tabs: { template: '<div><slot /></div>' },
    } },
  })
}

it('keeps recent, personal and public assets and redirects old team tab requests to recent', async () => {
  const view = mountManager()
  await view.setProps({ show: true, initialTab: 'team' })
  expect(view.findAllComponents(NTabPane).map(tab => tab.props('name'))).toEqual(['recent', 'mine', 'public'])
  expect(assets.fetchRecent).toHaveBeenCalled()
  view.getComponent(NTabs).vm.$emit('update:value', 'mine')
  expect(assets.fetchMy).toHaveBeenCalled()
  view.getComponent(NTabs).vm.$emit('update:value', 'public')
  expect(assets.fetchPublic).toHaveBeenCalled()
  expect(assets.fetchTeam).not.toHaveBeenCalled()
})

it('keeps the public setting without offering team sharing when creating an asset', async () => {
  const view = mountManager()
  await view.setProps({ show: true, initialTab: 'mine', initialCreate: true })
  await flushPromises()
  expect(view.text()).toContain('canvas.assetManager.setPublic')
  expect(view.text()).not.toContain('canvas.assetManager.teamAsset')
})
