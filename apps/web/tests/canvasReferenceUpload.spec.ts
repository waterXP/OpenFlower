import * as Y from 'yjs'
import { buildNodeUpdateValueForCollab } from '@/views/canvas/composables/useYjsCollab'
import { findTemporaryCanvasUrlInCollabPayload } from '@/views/canvas/composables/utils/canvasAuthorityUrl'
import {
  orderConnectedRefs, restoreVideoImages, uploadReferenceFiles, referenceUploadPatch, removeUploadedImage,
} from '@/views/canvas/composables/utils/canvasImageReferences'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import { ref } from 'vue'
import ImagePanel from '@/views/canvas/components/panels/ImagePanel.vue'
import VideoPanel from '@/views/canvas/components/panels/VideoPanel.vue'
import { useNodePropagation } from '@/views/canvas/composables/useNodePropagation'
import { useCanvasConnectEdges } from '@/views/canvas/composables/useCanvasConnectEdges'

vi.mock('@/api/modelDisplayConfig', () => ({ fetchModelDisplayConfig: async () => ({ data: [] }) }))
vi.mock('@/api/focusSegment', () => ({ apiFocusSegment: vi.fn() }))
vi.mock('@/store', () => ({ useAuthStore: () => ({ globalConfig: {}, userInfo: {} }) }))
vi.mock('@/locales', () => ({ t: (key: string) => key }))
vi.mock('@/components/creation/ModelsellSupplierSelect.vue', () => ({ default: {} }))
vi.mock('@/components/prompt/PromptPresetSelect.vue', () => ({ default: {} }))
vi.mock('@/views/canvas/components/prompt/FocusPromptInput.vue', () => ({ default: {} }))
vi.mock('@/views/video/components/GenericVideoPanel.vue', () => ({ default: {} }))

const local = 'https://storage.example/upload.png'
const old = 'https://storage.example/old.png'
const next = 'https://storage.example/new.png'
const views: ReturnType<typeof shallowMount>[] = []
function panel(type: 'image' | 'video', props = {}) {
  const common = { activeId: 'node', pos: null, embedded: true, prompt: 'a tree', refImages: [], isLoading: false }
  const global = { stubs: { SvgIcon: true, ReferenceImageUpload: false } }
  const view = type === 'image'
    ? shallowMount(ImagePanel, { props: { ...common, mode: 'dola-seedream-5-0-pro-260628', size: '2K', scale: '1:1', ...props }, global })
    : shallowMount(VideoPanel, { props: { ...common, mode: 'seedance-2.5', headImage: null, tailImage: null, aspect: '16:9', seconds: 5, ...props }, global })
  views.push(view)
  return view
}

afterEach(() => {
  views.splice(0).forEach(view => view.unmount())
  vi.restoreAllMocks()
})

describe('direct canvas image uploads', () => {
  it.each(['image', 'video'] as const)('opens the %s picker and can append multiple files to an existing reference', async type => {
    const view = panel(type, { refImages: [old] })
    const clicked = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    const button = view.find('button[aria-label="上传参考图"]')
    expect(button.exists()).toBe(true)
    await button.trigger('click')
    expect(clicked).toHaveBeenCalledOnce()
    const input = view.get('input[type=file]')
    const files = [new File(['a'], 'a.png', { type: 'image/png' }), new File(['b'], 'b.jpg', { type: 'image/jpeg' })]
    expect(input.attributes('accept')).toBe('image/*')
    expect(input.attributes('multiple')).toBeDefined()
    Object.defineProperty(input.element, 'files', { value: files })
    await input.trigger('change')
    expect(view.emitted('upload-images')).toEqual([[{ files, slot: 'ref', limit: type === 'image' ? 10 : 30 }]])
  })

  it('allows a tail upload before the head and keeps the slots distinct', async () => {
    const view = panel('video', { videoInputType: 'head-tail' })
    const inputs = view.findAll('input[type=file]')
    expect(inputs).toHaveLength(2)
    const file = new File(['tail'], 'tail.png', { type: 'image/png' })
    expect(inputs[1].attributes('multiple')).toBeUndefined()
    Object.defineProperty(inputs[1].element, 'files', { value: [file] })
    await inputs[1].trigger('change')
    expect(view.emitted('upload-images')).toEqual([[{ files: [file], slot: 'tail', limit: 1 }]])
    await view.setProps({ tailImage: local })
    await view.get('button[aria-label="移除尾帧"]').trigger('click')
    expect(view.emitted('remove-ref')).toEqual([[{ type: 'image', url: local, slot: 'tail' }]])
  })

  it('keeps excess video references visible and prevents silent truncation', () => {
    const view = panel('video', { mode: 'sora2', refImages: [local, old] })
    expect(view.findAll('[data-ref-sort-list="video-image"] img')).toHaveLength(2)
    expect(view.text()).toContain('最多支持 1 张')
    expect(view.get('button.rounded-full.w-8').attributes('disabled')).toBeDefined()
    expect(view.find('input[type=file]').exists()).toBe(false)
  })

  it.each(['image', 'video'] as const)('disables the %s picker in read-only views', type => {
    const view = panel(type, { readonly: true })
    expect(view.find('input[type=file]:enabled').exists()).toBe(false)
  })
})

describe('dropping files on the canvas image panel', () => {
  const files = [new File(['a'], 'a.png', { type: 'image/png' }), new File(['b'], 'b.jpg', { type: 'image/jpeg' })]

  it.each([
    { target: '.preset-input', props: {}, limit: 10 },
    { target: 'button[aria-label="上传参考图"]', props: { refImages: [old] }, limit: 10 },
    { target: '[data-ref-sort-item]', props: { mode: 'midjourney', refImages: [old] }, limit: 5 },
  ])('uploads once from $target without sorting references or dropping onto the canvas', async ({ target, props, limit }) => {
    const view = panel('image', props)
    const root = view.get('.prompt-panel-root')
    const canvasDrop = vi.fn()
    root.element.parentElement!.addEventListener('drop', canvasDrop)
    const drag = { types: ['Files'], files: [], dropEffect: 'none' }
    await view.get(target).trigger('dragover', { dataTransfer: drag })
    expect(drag.dropEffect).toBe('copy')
    expect(view.text()).toContain('松开即可添加参考图')

    await view.get(target).trigger('drop', { dataTransfer: { files } })
    expect(view.emitted('upload-images')).toEqual([[{ files, slot: 'ref', limit }]])
    expect(view.emitted('drop')).toBeUndefined()
    expect(canvasDrop).not.toHaveBeenCalled()
    expect(view.text()).not.toContain('松开即可添加参考图')
  })

  it('clears the hint on leaving the panel and preserves internal reference drops', async () => {
    const view = panel('image')
    const list = view.get('[data-ref-sort-list="image-ref"]')
    await list.trigger('dragenter', { dataTransfer: { types: ['Files'] } })
    expect(view.text()).toContain('松开即可添加参考图')
    await list.trigger('dragleave')
    expect(view.text()).not.toContain('松开即可添加参考图')
    await list.trigger('drop', { dataTransfer: { types: ['text/plain'], files: [] } })
    expect(view.emitted('drop')).toEqual([[{ group: 'ref' }]])
    expect(view.emitted('upload-images')).toBeUndefined()
  })

  it('clears the hint if a file drag is cancelled without a dragleave event', async () => {
    vi.useFakeTimers()
    try {
      const view = panel('image')
      const root = view.get('.prompt-panel-root')
      await root.trigger('dragover', { dataTransfer: { types: ['Files'] } })
      expect(view.text()).toContain('松开即可添加参考图')
      await vi.advanceTimersByTimeAsync(2000)
      expect(view.text()).not.toContain('松开即可添加参考图')
      expect(view.emitted('upload-images')).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    { readonly: true },
    { isLoading: true },
    { uploadingSlot: 'ref' },
    { refImages: Array.from({ length: 10 }, (_, i) => `${old}?${i}`) },
    { mode: 'text-only', modelOptions: [{ value: 'text-only', label: 'Text', capabilities: { supportsRefImages: false } }] },
  ])('blocks file drops when the picker is unavailable (%#)', async props => {
    const view = panel('image', props)
    const root = view.get('.prompt-panel-root')
    await root.trigger('dragover', { dataTransfer: { types: ['Files'] } })
    expect(view.text()).not.toContain('松开即可添加参考图')
    await root.trigger('drop', { dataTransfer: { files } })
    expect(view.emitted('upload-images')).toBeUndefined()
  })
})

describe('mixed canvas references', () => {
  it.each(['image', 'video'] as const)('keeps manual %s inputs when connecting and regenerating an upstream image', type => {
    const key = type === 'image' ? 'imgGenInfo' : 'videoGenInfo'
    const data: any = { uploadedReferenceImages: [local], [key]: { mode: type === 'image' ? 'gpt-image-2' : 'veo3.1', referenceImages: [local] } }
    const source = { type: 'image', data: { content: old } }
    const findNode = (id: string) => id === 'target' ? { type, data } : source
    const updateNodeData = (_: string, patch: any) => Object.assign(data, patch)
    const edges = ref<any[]>([])
    const { onConnect } = useCanvasConnectEdges({
      findNode, updateNodeData, edges, graph: { addEdges: list => edges.value.push(...list) },
      safeSendCanvasCollabEvent: vi.fn(), applyMergedPromptToTarget: vi.fn(),
      mergeBaseImageRefs: urls => urls, syncConnectedDataToNode: vi.fn(),
      connectJustSucceeded: ref(false), connectingFrom: ref(null), clearConnectHover: vi.fn(),
    })
    onConnect({ source: 'source', target: 'target', sourceHandle: null, targetHandle: null })
    expect(data[key].referenceImages).toEqual([local, old])
    expect(data[key].linkedImages).toEqual([old])
    source.data.content = next
    useNodePropagation({ findNode, updateNodeData }).propagateImage(edges.value, 'source')
    expect(data[key].referenceImages).toEqual([local, next])
    expect(data[key].linkedImages).toEqual([next])
  })
})

describe('saving and reopening direct references', () => {
  it('keeps upload ownership after generation rebuilds the parameters and removes only disconnected URLs', () => {
    const patch = referenceUploadPatch('image', { imgGenInfo: { prompt: 'a tree', referenceImages: [old] } }, 'ref', [local], 2)
    expect(patch).toEqual({
      uploadedReferenceImages: [local], imgGenInfo: { prompt: 'a tree', referenceImages: [old, local] },
    })
    const saved = JSON.parse(JSON.stringify({ ...patch, imgGenInfo: { referenceImages: [local, old] } }))
    expect(orderConnectedRefs([old], saved.imgGenInfo.referenceImages, saved.uploadedReferenceImages)).toEqual([local, old])
    expect(orderConnectedRefs([], saved.imgGenInfo.referenceImages, saved.uploadedReferenceImages)).toEqual([local])
    expect(orderConnectedRefs([], [old])).toEqual([])
    expect(removeUploadedImage(saved, local)).toEqual([])
  })

  it('keeps direct video frames in their roles through save, reopening and changes to unrelated edges', () => {
    const initial = { videoGenInfo: { videoInputType: 'head-tail', mode: 'seedance-2.5', referenceImages: [] } }
    const tail = referenceUploadPatch('video', initial, 'tail', [local], 1)
    expect(restoreVideoImages([], tail)).toEqual({ headImage: null, tailImage: local, referenceImages: [] })
    const both = referenceUploadPatch('video', tail, 'head', [next], 1)
    const saved = JSON.parse(JSON.stringify(both))
    expect(restoreVideoImages([old], saved)).toEqual({ headImage: next, tailImage: local, referenceImages: [] })
    expect(restoreVideoImages([], saved, 'reference').referenceImages).toEqual([next, local])
    expect(restoreVideoImages([], { ...saved, uploadedReferenceImages: removeUploadedImage(saved, next) }).headImage).toBeNull()
  })

  it('keeps mixed video references in order when switching modes and models', () => {
    const data = { videoGenInfo: { mode: 'seedance-2.5', videoInputType: 'reference', referenceImages: [old] } }
    const patch = referenceUploadPatch('video', data, 'ref', [local, next], 3)
    const frames = restoreVideoImages([old], patch, 'head-tail')
    expect(frames).toEqual({ headImage: old, tailImage: local, referenceImages: [] })
    const saved = { ...patch, videoGenInfo: { ...patch.videoGenInfo, ...frames, videoInputType: 'head-tail' } }
    expect(restoreVideoImages([old], saved, 'reference').referenceImages).toEqual([old, local, next])
    expect(restoreVideoImages([], patch).referenceImages).toEqual([local, next])
  })

  it('checks file type, available capacity and stable URL before committing uploads', async () => {
    const png = new File(['a'], 'a.png', { type: 'image/png' })
    const text = new File(['a'], 'a.txt', { type: 'text/plain' })
    const upload = vi.fn(async () => local)
    await expect(uploadReferenceFiles([png, text], 2, upload)).rejects.toThrow('图片')
    await expect(uploadReferenceFiles([png, png], 1, upload)).rejects.toThrow('1')
    expect(upload).not.toHaveBeenCalled()
    await expect(uploadReferenceFiles([png], 1, async () => 'blob:temporary')).rejects.toThrow()
    await expect(uploadReferenceFiles([png], 1, upload)).resolves.toEqual([local])
    expect(() => referenceUploadPatch('video', { videoGenInfo: { headImage: old } }, 'head', [next], 1)).toThrow()
    expect(() => referenceUploadPatch('image', { imgGenInfo: { referenceImages: [old] } }, 'ref', [local], 1)).toThrow()
  })
})

describe('editing uploaded references', () => {
  it.each(['image', 'video'] as const)('restores one %s node from a collaborative document with no extra nodes or edges', type => {
    const id = 'target'
    const key = type === 'image' ? 'imgGenInfo' : 'videoGenInfo'
    const prev = { id, type, data: { content: 'existing result', [key]: { prompt: 'a tree', referenceImages: [] } } }
    const data = referenceUploadPatch(type, prev.data, 'ref', [local, next], 2)
    const doc = new Y.Doc()
    const restored = new Y.Doc()
    try {
      const node = buildNodeUpdateValueForCollab({ id, prev, patch: { data } })
      const regenerated = buildNodeUpdateValueForCollab({ id, prev: node, patch: { data: {
        content: 'updated result', [key]: { prompt: 'a flower', referenceImages: [next, local] },
      } } })
      doc.getMap('nodes').set(id, regenerated)
      Y.applyUpdate(restored, Y.encodeStateAsUpdate(doc))
      expect(restored.getMap('nodes').size).toBe(1)
      expect(restored.getMap('edges').size).toBe(0)
      const saved = restored.getMap<any>('nodes').get(id).data
      expect(saved.content).toBe('updated result')
      const refs = type === 'image'
        ? orderConnectedRefs([], saved.imgGenInfo.referenceImages, saved.uploadedReferenceImages)
        : restoreVideoImages([], saved).referenceImages
      expect(refs).toEqual([next, local])
      const view = panel(type, { refImages: refs })
      expect(view.findAll('[data-ref-sort-item] img').map(img => img.attributes('src'))).toEqual([next, local])
      if (type === 'video') expect((view.vm as any).buildRequest().body.images).toEqual([next, local])
    } finally {
      doc.destroy()
      restored.destroy()
    }
  })

  it('rejects temporary upload addresses in collaborative updates', () => {
    const patch = { data: { uploadedReferenceImages: ['blob:temp'] } }
    expect(findTemporaryCanvasUrlInCollabPayload('node_update', { patch })?.path).toBe('patch.data.uploadedReferenceImages[0]')
  })

  it.each(['image', 'video'] as const)('supports vertical %s reordering when references wrap', async type => {
    const view = panel(type, { refImages: [local, old, next] })
    const items = view.findAll('[data-ref-sort-item]')
    items.forEach(({ element }, index) => {
      vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(index % 2 * 44, index > 1 ? 44 : 0, 40, 40))
    })
    const pointer = { pointerId: 1, clientX: 10, clientY: 10, button: 0 }
    items[0].element.dispatchEvent(new PointerEvent('pointerdown', pointer))
    window.dispatchEvent(new PointerEvent('pointermove', { ...pointer, clientY: 54 }))
    window.dispatchEvent(new PointerEvent('pointerup', { ...pointer, clientY: 54 }))
    const urls = [old, next, local]
    expect(type === 'image' ? view.emitted('reorder-ref') : view.emitted('reorder-refs'))
      .toEqual([[type === 'image' ? { group: 'ref', urls } : urls]])
  })
})

it('keeps video references removable after a switch to a text-only model', async () => {
  const mode = 'text-only'
  const view = panel('video', {
    mode, refImages: [local],
    modelOptions: [{ value: mode, label: mode, capabilities: { supportsRefImages: false, maxRefImages: 0 } }],
  })
  expect(view.text()).toContain('当前模型不支持参考图')
  expect(view.find('input[type=file]').exists()).toBe(false)
  await view.get('button[title="移除参考"]').trigger('click')
  expect(view.emitted('remove-ref')).toEqual([[{ type: 'image', url: local }]])
})

it('keeps directly uploaded frames separate from newly connected images in head-tail mode', () => {
  const data = { uploadedReferenceImages: [local], videoGenInfo: {
    mode: 'seedance-2.5', videoInputType: 'head-tail', tailImage: local, referenceImages: [], linkedImages: [old], headImage: old,
  } }
  const source = { type: 'image', data: { content: next } }
  useNodePropagation({
    findNode: id => id === 'target' ? { type: 'video', data } : source,
    updateNodeData: (_, patch) => Object.assign(data, patch),
  }).propagateImage([{ source: 'source', target: 'target' }], 'source')
  expect(data.videoGenInfo).toMatchObject({ headImage: next, tailImage: local, referenceImages: [], linkedImages: [next] })
})

it('allows selecting a file again after an upload error and disables generation during upload', async () => {
  const view = panel('image')
  const input = view.get('input[type=file]')
  const files = [new File(['a'], 'a.png', { type: 'image/png' })]
  Object.defineProperty(input.element, 'files', { value: files })
  await input.trigger('change')
  await view.setProps({ uploadingSlot: 'ref' })
  expect(view.get('button.rounded-full.w-8').attributes('disabled')).toBeDefined()
  expect(view.find('input[type=file]:enabled').exists()).toBe(false)
  await view.setProps({ uploadingSlot: undefined })
  await input.trigger('change')
  expect(view.emitted('upload-images')).toHaveLength(2)
})

it('shows the image picker icon without a remote icon service', () => {
  const view = panel('image')
  expect(view.find('button[aria-label="上传参考图"] svg').exists()).toBe(true)
})

describe('video panel media uploads', () => {
  const mode = 'doubao-seedance-2-5-260628'
  const model = (options = {}) => [{ value: mode, label: mode, capabilities: {
    channel: 'km', supportsRefVideo: true, supportsAudio: true, maxRefVideos: 2, maxRefAudios: 3, ...options,
  } }]
  it.each([
    ['video', '视频', 'video/mp4', 'mp4', 2],
    ['audio', '音频', 'audio/mpeg', 'mp3', 3],
  ] as const)('lets users select multiple %s files without an existing connection', async (slot, label, mime, ext, limit) => {
    const view = panel('video', { mode, modelOptions: model() })
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    await view.get(`button[aria-label="上传参考${label}"]`).trigger('click')
    expect(click).toHaveBeenCalledOnce()
    const input = view.get(`[data-ref-sort-list="video-${slot}"] input`)
    expect(input.attributes('accept')).toContain(mime)
    expect(input.attributes('multiple')).toBeDefined()
    const files = ['a', 'b'].map(name => new File([name], name + '.' + ext, { type: mime }))
    Object.defineProperty(input.element, 'files', { value: files })
    await input.trigger('change')
    expect(view.emitted('upload-media')).toEqual([[{ files, slot, limit }]])
    await view.setProps({ uploadingSlot: slot })
    expect(view.find('input[type=file]:enabled').exists()).toBe(false)
    expect(view.get('button.rounded-full.w-8').attributes('disabled')).toBeDefined()
  })

  it('uses model limits, hides unavailable inputs and keeps all excess items removable', async () => {
    const view = panel('video', { mode, modelOptions: model({ supportsAudio: false }), refVideos: ['a'] })
    expect(view.find('[aria-label="上传参考音频"]').exists()).toBe(false)
    expect(view.get('[data-ref-sort-list="video-video"] input').attributes('multiple')).toBeUndefined()
    await view.setProps({ refVideos: ['a', 'b'], modelOptions: model({ maxRefAudios: 0 }) })
    expect(view.find('[aria-label="上传参考音频"]').exists()).toBe(false)
    expect(view.find('[aria-label="上传参考视频"]').exists()).toBe(false)
    await view.setProps({ modelOptions: model({ maxRefVideos: 1 }) })
    expect(view.findAll('[data-ref-sort-list="video-video"] video')).toHaveLength(2)
    expect(view.get('button.rounded-full.w-8').attributes('disabled')).toBeDefined()
    await view.get('[data-ref-sort-list="video-video"] button[title="移除参考"]').trigger('click')
    expect(view.emitted('remove-ref')).toEqual([[{ type: 'video', url: 'a' }]])
  })

  it('shows stored media, supports video preview and preserves request order', async () => {
    const refVideos = ['https://example.test/a.mp4', 'https://example.test/b.mov']
    const referenceAudioMetas = [{ url: 'https://example.test/a.mp3', duration: 10, size: 161792 }]
    const view = panel('video', { mode, modelOptions: model(), refVideos, referenceAudioMetas })
    expect(view.text()).toContain('10s · 158KB')
    await view.get('[data-ref-sort-list="video-video"] [data-ref-sort-item]').trigger('dblclick')
    expect(view.emitted('preview-video')).toEqual([[refVideos[0]]])
    expect((view.vm as any).buildRequest().body).toMatchObject({
      reference_video_urls: refVideos, reference_audio_urls: [referenceAudioMetas[0].url], reference_audio_metas: referenceAudioMetas,
    })
    await view.get('button[title="移除参考音频"]').trigger('click')
    expect(view.emitted('update:referenceAudioMetas')).toEqual([[[]]])
  })
})

describe('dropping files on the canvas video panel', () => {
  const image = new File(['img'], 'cat.png', { type: 'image/png' })
  const audio = new File(['audio'], 'sound.wav', { type: 'audio/wav' })
  const video = new File(['video'], 'clip.mp4', { type: 'video/mp4' })

  it.each([
    ['.preset-input-video', [image, image], 'ref', 30, '参考图'],
    ['[aria-label="上传参考图"]', [image], 'ref', 30, '参考图'],
    ['[data-ref-sort-list="video-image"]', [audio], 'audio', 10, '参考音频'],
    ['.preset-input-video', [video], 'video', 10, '参考视频'],
  ] as const)('routes a file drag over %s to the right picker (%#)', async (target, files, slot, limit, label) => {
    const view = panel('video')
    const canvasDrop = vi.fn()
    view.get('.prompt-panel-root').element.parentElement!.addEventListener('drop', canvasDrop)
    const transfer = { types: ['Files'], items: files.map(file => ({ kind: 'file', type: file.type })), files: [], dropEffect: 'none' }
    await view.get(target).trigger('dragover', { dataTransfer: transfer })
    expect(transfer.dropEffect).toBe('copy')
    expect(view.text()).toContain('松开即可添加' + label)
    await view.get(target).trigger('drop', { dataTransfer: { files } })
    expect(view.emitted(slot === 'ref' ? 'upload-images' : 'upload-media')).toEqual([[{ slot, files, limit }]])
    expect(view.emitted('drop-refs')).toBeUndefined()
    expect(canvasDrop).not.toHaveBeenCalled()
    expect(view.text()).not.toContain('松开即可添加')
  })

  it('handles protected file drags without a MIME type and leaves internal drops alone', async () => {
    const view = panel('video')
    const list = view.get('[data-ref-sort-list="video-image"]')
    await list.trigger('dragenter', { dataTransfer: { types: ['Files'], files: [] } })
    expect(view.text()).toContain('松开即可添加')
    await list.trigger('dragleave')
    expect(view.text()).not.toContain('松开即可添加')
    await list.trigger('drop', { dataTransfer: { types: ['text/plain'], files: [] } })
    expect(view.emitted('drop-refs')).toHaveLength(1)
    expect(view.emitted('upload-images')).toBeUndefined()
  })

  it('accepts a Finder image with an empty MIME type in both panels', async () => {
    const file = new File(['image'], 'cat.JPG')
    for (const type of ['image', 'video'] as const) {
      const view = panel(type)
      await view.get('.prompt-panel-root').trigger('drop', { dataTransfer: { files: [file] } })
      expect(view.emitted('upload-images')).toHaveLength(1)
    }
    await expect(uploadReferenceFiles([file], 1, async () => local)).resolves.toEqual([local])
  })

  it('uses the targeted empty frame, never overwriting a frame or accepting audio in frame mode', async () => {
    const view = panel('video', { videoInputType: 'head-tail' })
    await view.get('[aria-label="上传尾帧"]').trigger('drop', { dataTransfer: { files: [image] } })
    expect(view.emitted('upload-images')).toEqual([[{ slot: 'tail', files: [image], limit: 1 }]])
    await view.setProps({ tailImage: old })
    await view.get('[aria-label="移除尾帧"]').trigger('drop', { dataTransfer: { files: [image] } })
    await view.get('.preset-input-video').trigger('drop', { dataTransfer: { files: [audio] } })
    expect(view.emitted('upload-images')).toHaveLength(1)
    expect(view.emitted('upload-media')).toBeUndefined()
  })

  it.each([{ readonly: true }, { isLoading: true }, { uploadingSlot: 'video' }, { refImages: Array(30).fill(old) }])(
    'blocks unavailable drops without creating canvas nodes (%#)', async props => {
      const view = panel('video', props)
      const canvasDrop = vi.fn()
      view.get('.prompt-panel-root').element.parentElement!.addEventListener('drop', canvasDrop)
      await view.get('.preset-input-video').trigger('drop', { dataTransfer: { files: [image] } })
      expect(view.emitted('upload-images')).toBeUndefined()
      expect(canvasDrop).not.toHaveBeenCalled()
    })
})
