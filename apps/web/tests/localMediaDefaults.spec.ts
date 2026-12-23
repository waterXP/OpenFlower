import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import fallbackCover from '@openflower/ui/home/assets/flower-bloom.jpg'
import CanvasCover from '../src/views/canvas/components/CanvasCover.vue'
import { defaultSetting as userDefaults } from '../src/store/modules/users/helper'
import { defaultSetting as globalDefaults } from '../src/store/modules/global/helper'

it('uses the same local avatar before account data loads in both stores', () => {
  expect(userDefaults().userInfo.avatar).toBe('/user-avatar.svg')
  expect(globalDefaults().userInfo.avatar).toBe('/user-avatar.svg')
})

it('uses bundled art for missing or failed covers and accepts a replacement snapshot', async () => {
  const wrapper = mount(CanvasCover, { attrs: { loading: 'lazy' } })
  expect(wrapper.get('img').attributes()).toMatchObject({ src: fallbackCover, loading: 'lazy' })
  await wrapper.setProps({ src: '/first.jpg' })
  expect(wrapper.get('img').attributes('src')).toBe('/first.jpg')
  await wrapper.get('img').trigger('error')
  expect(wrapper.get('img').attributes('src')).toBe(fallbackCover)
  await wrapper.setProps({ src: '/updated.jpg' })
  expect(wrapper.get('img').attributes('src')).toBe('/updated.jpg')
  wrapper.unmount()
})
