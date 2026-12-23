import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import MusicForm from '../src/views/music/song/components/major.vue'
import MusicPanel from '../src/views/canvas/components/panels/MusicPanel.vue'

vi.mock('../src/api/aiMusic', () => ({ default: { getClassifysList: vi.fn().mockResolvedValue({ data: { moods: [], styles: [] } }) } }))
vi.mock('@/store', () => ({ useAuthStore: () => ({ userInfo: {} }) }))
vi.mock('@/locales', () => ({ t: (key: string) => key }))
vi.mock('@/components/common', () => ({ SvgIcon: { template: '<i />' } }))
vi.mock('@/components/creation/ModelsellSupplierSelect.vue', () => ({ default: { template: '<div />' } }))

describe('music creation availability', () => {
  it('disables the canvas Suno selector and send button with valid inputs', async () => {
    const wrapper = mount(MusicPanel, {
      props: { embedded: true, activeId: 'song', pos: null, title: '歌名', prompt: '歌词', category: '流行', version: 6, mv: 'chirp-hawk', isLoading: false },
      global: { stubs: { Input: true, Select: true, Switch: true } },
    })
    try {
      const [model, send] = wrapper.findAll('button')
      expect(model.text()).toContain('Suno v6')
      expect(model.attributes('disabled')).toBeDefined()
      expect(send.attributes('disabled')).toBeDefined()
      await send.trigger('click')
      expect(wrapper.emitted('send')).toBeUndefined()
    } finally { wrapper.unmount() }
  })

  it('shows the unavailable reference upload without accepting a file that cannot affect generation', async () => {
    const wrapper = mount(MusicForm, {
      global: { stubs: { continueClipInfo: true, NInput: true, NSelect: true, NPopover: true, SvgIcon: true } },
    })
    try {
      await flushPromises()
      expect(wrapper.text()).toContain('当前默认音乐网关尚未开放参考音频上传接口。')
      expect(wrapper.find('.reference-upload__button').attributes('disabled')).toBeDefined()
      expect(wrapper.find('input[type="file"]').exists()).toBe(false)
      expect(wrapper.findComponent({ name: 'NUpload' }).exists()).toBe(false)
    } finally { wrapper.unmount() }
  })
})
