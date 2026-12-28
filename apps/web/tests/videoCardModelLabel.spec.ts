import { readFileSync } from 'node:fs'
import { shallowMount } from '@vue/test-utils'
import VideoCard from '../src/views/video/components/videoCard.vue'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('video card model label', () => {
  it.each([
    ['seedance-2.0', 'doubao-seedance-2-0-260128', 'Seedance 2.0'],
    [undefined, 'doubao-seedance-2-0-fast-260128', 'Seedance 2.0 Fast'],
    ['seedance-2.5-flash', undefined, 'Seedance 2.5 Flash'],
    [undefined, 'custom-v1', 'custom-v1'],
  ])('labels a saved video with catalog ID %s and runtime ID %s', (catalogModel, model, expected) => {
    const item = { status: 'completed', createdAt: '2026-10-01', catalogModel, model } as any
    const view = shallowMount(VideoCard, { props: { item }, global: { stubs: { SvgIcon: true } } })
    expect(view.get('.creation-video-card__status').text()).toBe(expected)
    expect(item).toMatchObject({ catalogModel, model })
    view.unmount()
  })

  it('uses a current custom name when only the runtime model was saved', () => {
    const item = { status: 'completed', model: 'doubao-seedance-2-0-260128', createdAt: '2026-10-01' } as any
    const models = [{ model: 'seedance-2.0', displayName: '团队视频', capabilities: { runtimeModel: item.model } }]
    const view = shallowMount(VideoCard, { props: { item, models }, global: { stubs: { SvgIcon: true } } })
    expect(view.get('.creation-video-card__status').text()).toBe('团队视频')
    view.unmount()
  })

  it('shows the task model instead of a completed status label', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'src/views/video/components/videoCard.vue'),
      'utf8',
    )

    expect(source).toContain("props.item.status === 'completed' ? modelName.value")
    expect(source).not.toContain("completed: '已完成'")
    expect(source).not.toContain('<SvgIcon icon="tabler:sparkles" />{{ detail }}')
    expect(source).toContain('preload="auto"')
    expect(source).toContain('@loadeddata="showFirstFrame"')
    expect(source).toContain('video.currentTime = Math.min(0.01, video.duration)')
  })
})
