import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { NUpload } from 'naive-ui'
import { uploadFileDirect } from '@/api/directUpload'
import WishUpload from '../src/components/common/WishUpload.vue'

vi.mock('naive-ui', async () => ({ ...(await vi.importActual<any>('naive-ui')), useMessage: () => ({ error: vi.fn(), warning: vi.fn() }) }))
vi.mock('@/api/directUpload', () => ({ uploadFileDirect: vi.fn() }))

afterEach(() => { vi.unstubAllGlobals() })

describe('reference upload URL lists', () => {
  it('previews added references on the page origin and keeps the stored URL after removal', async () => {
    vi.stubGlobal('location', new URL('http://127.0.0.1:12002/image'))
    const stored = 'http://localhost:12002/service_file/ref.png?key=a%2Bb'
    const preview = 'http://127.0.0.1:12002/service_file/ref.png?key=a%2Bb'
    const external = 'https://cdn.example.com/ref.png'
    const wrapper = shallowMount(WishUpload, { props: { max: 10, urlList: [stored] } })
    await wrapper.setProps({ urlList: [stored, external] })
    const upload = wrapper.getComponent(NUpload)
    const files = upload.props('fileList')!
    expect(files).toMatchObject([
      { thumbnailUrl: preview, url: preview },
      { thumbnailUrl: external, url: external },
    ])
    expect(wrapper.emitted('update:urlList')).toBeUndefined()
    await (upload.props('onUpdate:fileList') as Function)([files[0]])
    expect(wrapper.emitted('update:urlList')).toEqual([[[stored]]])
    wrapper.unmount()
  })

  it('previews a direct upload on localhost without changing the generated reference URL', async () => {
    vi.stubGlobal('location', new URL('http://localhost:12002/image'))
    const stored = 'http://127.0.0.1:12002/service_file/new.png'
    const preview = 'http://localhost:12002/service_file/new.png'
    vi.mocked(uploadFileDirect).mockResolvedValueOnce({ data: stored } as Awaited<ReturnType<typeof uploadFileDirect>>)
    const wrapper = shallowMount(WishUpload, { props: { max: 10, urlList: [] } })
    const upload = wrapper.getComponent(NUpload)
    const file = { file: new File(['image'], 'new.png', { type: 'image/png' }), fullPath: '/new.png' }
    await (upload.props('customRequest') as Function)({ file, onFinish: vi.fn(), onError: vi.fn() })
    expect(file).toMatchObject({ thumbnailUrl: preview, url: preview })
    await (upload.props('onUpdate:fileList') as Function)([file])
    expect(wrapper.emitted('update:urlList')).toEqual([[[stored]]])
    wrapper.unmount()
  })

  it('retains existing references on mount and while a new URL is being entered', async () => {
    const wrapper = shallowMount(WishUpload, { props: { max: 10, urlList: ['https://example.com/a.mp4'] } })
    await nextTick()
    expect(wrapper.emitted('update:urlList')).toBeUndefined()
    await wrapper.setProps({ urlList: ['https://example.com/a.mp4', ''] })
    await nextTick()
    expect(wrapper.emitted('update:urlList')).toBeUndefined()
    wrapper.unmount()
  })

  it('applies the size limit after a supported MIME type matches', async () => {
    const wrapper = shallowMount(WishUpload, { props: { max: 10, fileSize: 15, astrictTypes: ['audio/*'] } })
    const beforeUpload = wrapper.findComponent(NUpload).props('onBeforeUpload') as Function
    const oversized = new File(['audio'], 'song.mp3', { type: 'audio/mpeg' })
    Object.defineProperty(oversized, 'size', { value: 16 * 1024 * 1024 })
    expect(await beforeUpload({ file: { file: oversized } })).toBe(false)
    const valid = new File(['audio'], 'song.mp3', { type: 'audio/mpeg' })
    expect(await beforeUpload({ file: { file: valid } })).toBe(true)
    wrapper.unmount()
  })

})
