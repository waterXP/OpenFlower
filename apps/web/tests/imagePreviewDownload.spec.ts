import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { h } from 'vue'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import DrawerPreview from '../src/views/image/components/drawerPriview.vue'
import WishGridCard from '../src/components/common/WishGridCard.vue'

vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('naive-ui', async importOriginal => ({ ...await importOriginal<typeof import('naive-ui')>(), useMessage: () => ({ success: vi.fn() }) }))
vi.mock('@/utils/format', () => ({ copyText: vi.fn() }))
vi.mock('@/store', () => ({ useAuthStore: () => ({ globalConfig: {}, userInfo: { km: { models: [
  { type: 'image', id: 'doubao-seedream-5-0-pro-260628', localModel: 'dola-seedream-5-0-pro-260628', name: '团队图片' },
] } } }) }))
vi.mock('@/utils/wishCommon', () => ({ downloadFileSimple: vi.fn(), removeImgUrl: (text: string) => text, removeSrefCref: (text: string) => text }))
vi.mock('@/components/common/WishDrawCardLayout.vue', () => ({
  default: { template: '<div><slot name="content" /><slot name="rightSlider" /></div>' },
}))
vi.mock('@/hooks/useIsDark', () => ({ useIsDark: () => false }))
vi.mock('@/hooks/useBasicLayout', () => ({ useBasicLayout: () => ({ isMobile: false }) }))

const wrappers: ReturnType<typeof mount>[] = []
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

function preview(item: any, list = [item]) {
  const download = vi.fn()
  const wrapper = mount(DrawerPreview, {
    props: { show: true, item, list },
    slots: { downloadClose: (scope: { currentImage: string; url: string }) => h('button', {
      'data-testid': 'download', 'data-url': scope.url, onClick: () => download(scope.currentImage),
    }, '下载') },
    global: { stubs: {
      NButton: { template: '<button><slot /></button>' },
      NImage: { props: ['src'], template: '<img :src="src" />' },
      SvgIcon: { props: ['icon'], template: '<span :data-icon="icon" />' },
      WishDrivider: true,
    } },
  })
  wrappers.push(wrapper)
  return { wrapper, download }
}

describe('image preview download selection', () => {
  it.each(['doubao-seedream-5-0-pro-260628', 'dola-seedream-5-0-pro-260628'])('labels the saved image model %s', model => {
    const item = { id: 1, model, imageUrls: [{ url: 'https://cdn.example.com/result.png' }] }
    const { wrapper } = preview(item)
    expect(wrapper.text()).toContain('团队图片')
    expect(wrapper.text()).not.toContain(model)
    expect(item.model).toBe(model)
  })

  it('labels the model on the image grid without exposing its date suffix', () => {
    const wrapper = mount(WishGridCard, {
      props: { isDraw: true, mode: 'dola-seedream-5-0-flash-260915' },
      global: { stubs: { SvgIcon: true } },
    })
    wrappers.push(wrapper)
    expect(wrapper.text()).toContain('Seedream 5.0 Flash')
    expect(wrapper.text()).not.toContain('260915')
  })

  it('renders single and multi-image thumbnails on the page origin without changing reference URLs', async () => {
    vi.stubGlobal('location', new URL('http://127.0.0.1:12002/image'))
    const url = 'http://localhost:12002/service_file/ship.png'
    const local = 'http://127.0.0.1:12002/service_file/ship.png'
    const external = 'https://cdn.example.com/image.png'
    const wrapper = mount(WishGridCard, {
      props: { isSuccess: true, imgSrc: url, imageUrls: [url] },
      slots: { imageAction: ({ url }: { url: string }) => h('span', { 'data-source': url }) },
      global: { stubs: { NImage: { props: ['src'], template: '<img :src="src" />' } } },
    })
    wrappers.push(wrapper)
    expect(wrapper.get('img').attributes('src')).toBe(local)
    expect(wrapper.get('[data-source]').attributes('data-source')).toBe(url)
    await wrapper.setProps({ imageUrls: [url, external] })
    expect(wrapper.findAll('img').map(img => img.attributes('src'))).toEqual([local, external])
  })

  it('opens a local generation without Midjourney prompt metadata', async () => {
    vi.stubGlobal('location', new URL('http://127.0.0.1:12002/image'))
    const { wrapper, download } = preview({
      id: 5, prompt: '星际飞船', messageInfo: '{"status":"SUCCESS"}',
      imageUrls: [{ url: 'http://localhost:12002/service_file/ship.png' }],
    })
    expect(wrapper.text()).toContain('星际飞船')
    const local = 'http://127.0.0.1:12002/service_file/ship.png'
    expect(wrapper.get('img').attributes('src')).toBe(local)
    await wrapper.get('[data-testid="download"]').trigger('click')
    expect(download).toHaveBeenCalledWith(local)
  })

  it('downloads the displayed transparent layer URL and resets when selecting another task', async () => {
    const urls = ['https://cdn.example.com/base.jpeg', 'https://cdn.example.com/layer-1.png?signature=A%2BB', 'https://cdn.example.com/layer-2.png']
    const first = { id: 1, imageUrls: urls.map(url => ({ url })), fileInfo: { cosUrl: urls[0] } }
    const other = { id: 2, imageUrls: [{ url: 'https://cdn.example.com/other.png' }] }
    const { wrapper, download } = preview(first, [first, other])
    for (const [index, url] of urls.entries()) {
      if (index) await wrapper.findAll('button.pointer-events-auto')[1].trigger('click')
      expect(wrapper.get('img').attributes('src')).toBe(url)
      expect(wrapper.get('[data-testid="download"]').attributes('data-url')).toBe(url)
      await wrapper.get('[data-testid="download"]').trigger('click')
      expect(download).toHaveBeenLastCalledWith(url)
    }
    await wrapper.setProps({ item: other })
    await wrapper.get('[data-testid="download"]').trigger('click')
    expect(download).toHaveBeenLastCalledWith(other.imageUrls[0].url)
    expect(wrapper.get('img').attributes('src')).toBe(other.imageUrls[0].url)
  })

  it('keeps historical single-image downloads working', async () => {
    const url = 'https://cdn.example.com/legacy.jpeg'
    const { wrapper, download } = preview({ id: 1, fileInfo: { cosUrl: url } })
    await wrapper.get('[data-testid="download"]').trigger('click')
    expect(download).toHaveBeenCalledWith(url)
  })

  it('binds detail downloads to the preview slot while list cards keep their primary thumbnail', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/views/image/components/drawShowCardNew.vue'), 'utf8')
    expect(source).toContain('<template #downloadClose="{ currentImage }">')
    expect(source).toContain('@click="downloadFileSimple(currentImage)"')
    expect(source).not.toContain('@click="downloadFileSimple(fileImg)"')
    expect(source).toContain(':img-src="primaryImg" :image-urls="imageUrls"')
  })
})
