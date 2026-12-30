import { describe, expect, it } from 'vitest'
import { imageSeriesCount, imageSeriesIntent, planImageSeries, seriesActions, validateSeries } from '../src/views/canvas/agent/imageSeries'

describe('canvas image series', () => {
  it.each(['生成4张淘宝商品介绍图', '参考 @图片1，帮我生成 四 张 商品图', '设计4幅插画', '生成4张淘宝商品图，每一张都不一样'])('counts outputs in %s', input => {
    expect(imageSeriesCount(input, true)).toBe(4)
  })
  it.each(['参考4张图生成一张', '生成一张四宫格', '生成14张图', '用4张素材拼成一张图', '生成4张图片的提示词', '怎么生成4张图？', '不要生成4张图', '生成4张表格', '请解释生成4张图为什么失败', '生成4张图再合成1张'])('does not dispatch multiple requests for %s', input => {
    expect(imageSeriesCount(input, true)).toBe(0)
  })
  it('requires the entire plan to be usable and keeps mention bindings', () => {
    const input = '@图1生成两张海报'
    for (const result of [null, ['@图1海报'], ['@图1海报', '海报'], ['@图1海报', '@图2海报'], ['@图1海报1', '@图1海报2'], ['@图1海报', false]]) {
      expect(validateSeries(input, 2, result)).toBeUndefined()
    }
    const prompts = ['@图1外观', '@图1细节']
    expect(validateSeries(input, 2, prompts)).toEqual(prompts)
    const actions = seriesActions(prompts, 'run', ['ref'], 'seedream')
    expect(actions.filter(a => a.type === 'connect_nodes').map(a => a.source)).toEqual(['ref', 'ref'])
    expect(actions.filter(a => a.type === 'generate').map(a => a.prompt)).toEqual(prompts)
  })
  it('falls back on a provider failure but never on user cancellation', async () => {
    const controller = new AbortController()
    const failure = async () => { throw new Error('timeout') }
    await expect(planImageSeries('生成两张图', 2, failure, controller.signal)).resolves.toBeUndefined()
    controller.abort()
    await expect(planImageSeries('生成两张图', 2, failure, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  })
})

it.each([
  '别帮我画4张图现在先等一下', '别画4张图，只画一张', '不要做4张海报，只做一张', '不用帮我生成4张图',
  '请在海报上写“生成4张图”', '生成4张图需要多久', '我之前生成4张图，现在只要一张',
  '生成4张图，改成2张', '生成4张图多少钱', '生成4张图可以么',
])('does not infer a paid batch from %s in either entry point', input => {
  expect(imageSeriesCount(input)).toBe(0)
  expect(imageSeriesCount(input, true)).toBe(0)
})

it.each([
  '生成4张商品海报，先不要生成，只列方案', '生成4张图，先别出图', '生成4张图要花多少时间',
  '帮我写个生成4张图的方案', '生成4张海报，先不画', '生成4张海报，只出方案',
  '生成4张图要多少时间', '生成4张图，暂时不用生图', '先别帮我生成四张海报', '生成4张图需要多久',
  '帮我写一段关于生成4张海报的文案', '生成4张海报，先给我方案，等确认再出图',
])('treats %s as a discussion in both entry points', input => {
  expect(imageSeriesIntent(input)).toEqual({ discussionOnly: true, count: 0 })
  expect(imageSeriesIntent(input, true)).toEqual({ discussionOnly: true, count: 0 })
})

it.each(['生成4张海报，不要文字', '帮我生成4张图，不要生成水印', '生成4张海报，每张文案不同', '生成4张海报，配上不同的文案'])('keeps explicit requests with style constraints: %s', input => {
  expect(imageSeriesCount(input, true)).toBe(4)
})
