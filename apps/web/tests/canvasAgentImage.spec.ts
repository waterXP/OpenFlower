import { describe, expect, it } from 'vitest'
import { buildCanvasAgentImageRequest } from '../src/views/canvas/agent/canvasAgentImage'
import { SEEDREAM_55_MODEL } from '../src/views/image/imageModelCatalog'

const image = 'https://assets.example.com/a.png'
const other = 'https://assets.example.com/b.png'
const base = { nodeId: 'node-a', model: 'nano-banana-pro', prompt: '参考 @图1 生成海报', imageRefs: [other, image], nodeData: { imgGenInfo: { mode: 'nano-banana-pro', size: '4K', referenceImages: [image], styleReferenceImages: [other], styleWeightSw: 80 } } }
describe('canvas agent image request', () => {
  it('keeps saved references and connected images in stable order and associates the task with its node', () => {
    const request = buildCanvasAgentImageRequest(base)
    expect(request.referenceImages).toEqual([image, other])
    expect(request.options.canvasNodeId).toBe('node-a')
    expect(request.options.rawPrompt).toBe(base.prompt)
    expect(request.options.compiledPrompt).toBe(request.prompt)
    expect(request.options.styleRefs).toEqual([other])
    expect(request.options.weights.sw).toBe(80)
    expect(request.size).toBe('4K')
  })
  it('chooses the target model size when switching models', () => {
    expect(buildCanvasAgentImageRequest({ ...base, model: 'nano-banana' }).size).toBe('1K')
  })
  it('keeps Seedream advanced settings for layer requests', () => {
    const model = 'dola-seedream-5-0-pro-260628'
    const request = buildCanvasAgentImageRequest({ ...base, model, nodeData: { imgGenInfo: { mode: model, size: 'auto', layerDecomposition: true, watermark: false, optimizePromptMode: 'fast' } } })
    expect(request.size).toBe('auto')
    expect(request.options).toMatchObject({ layerDecomposition: true, watermark: false, optimizePromptMode: 'fast' })
  })
  it('keeps the saved Seedream 5.5 background isolated when switching models', () => {
    const input = { ...base, model: SEEDREAM_55_MODEL, nodeData: { imgGenInfo: { mode: SEEDREAM_55_MODEL, size: '1.5K', background: 'transparent' } } }
    const request = buildCanvasAgentImageRequest(input)
    expect(request.size).toBe('1.5K')
    expect(request.options.background).toBe('transparent')
    expect(buildCanvasAgentImageRequest({ ...input, model: 'dola-seedream-5-0-pro-260628' }).options.background).toBe('opaque')
  })
  it('requires excess references to be removed before switching to Seedream', () => {
    expect(() => buildCanvasAgentImageRequest({ ...base, model: 'dola-seedream-5-0-flash-260915', nodeData: {}, imageRefs: Array.from({ length: 11 }, (_, index) => `https://cdn.example.com/${index}.png`) })).toThrow('最多支持 10')
  })
  it.each([{ focusRefs: [{}] }, { inpaintState: { area: { x: 0, y: 0 } } }])('does not silently submit a whole-image generation for an edit selection', nodeData => {
    expect(() => buildCanvasAgentImageRequest({ ...base, nodeData })).toThrow('选区')
  })
  it.each(['data:image/png;base64,abc', 'blob:local', 'https://user:password@example.com/a.png'])('rejects unfinished or credentialed references: %s', url => {
    expect(() => buildCanvasAgentImageRequest({ ...base, imageRefs: [url] })).toThrow('地址无效')
  })
  it('rejects missing numbered references', () => {
    expect(() => buildCanvasAgentImageRequest({ ...base, prompt: '参考 @图9' })).toThrow('不存在')
  })
})

it('resolves @ image ids even with existing references and checks catalog limits before submission', () => {
  const url = 'https://example.org/new.png'
  const input = { nodeId: 'target', model: 'nano-banana', prompt: '参考@图片1', nodeData: { imgGenInfo: { referenceImages: ['https://example.org/old.png'] } }, imageRefs: [url], mentioned: [{ type: 'image', token: '@图片1', content: url }] }
  expect(buildCanvasAgentImageRequest(input)).toMatchObject({ prompt: '参考@Image2', referenceImages: ['https://example.org/old.png', url] })
  expect(() => buildCanvasAgentImageRequest({ ...input, maxRefImages: 1 })).toThrow('最多支持')
  expect(() => buildCanvasAgentImageRequest({ ...input, mentioned: [{ type: 'video', token: '@视频1', content: 'https://example.org/a.mp4' }] })).toThrow('视频')
})
