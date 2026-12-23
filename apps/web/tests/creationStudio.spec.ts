import { describe, expect, it } from 'vitest'

import {
  CREATION_COMPACT_BREAKPOINT,
  CREATION_CONTROL_THEME,
  CREATION_NAV_ITEMS,
  CREATION_PANEL_SECTIONS,
  CREATION_STUDIO_ROUTES,
  creationGridColumns,
  resolveAvailableModel,
} from '../src/components/creation/creationStudio'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

describe('creation studio contract', () => {
  it('places canvas between video and music in the creation menu', () => {
    expect(CREATION_NAV_ITEMS.map(item => item.label)).toEqual([
      '对话',
      '对话创作',
      '图片',
      '视频',
      '画布',
      '音乐',
      '音频',
      '3D',
    ])
    expect(CREATION_NAV_ITEMS[0]).toMatchObject({ label: '对话', path: '/chat' })
    expect(CREATION_NAV_ITEMS[1]).toMatchObject({ label: '对话创作', path: '/creative-chat' })
    expect(CREATION_NAV_ITEMS.find(item => item.label === '图片')?.path).toBe('/image')
    expect(CREATION_NAV_ITEMS.find(item => item.label === '视频')?.path).toBe('/video')
    expect(CREATION_NAV_ITEMS.find(item => item.label === '画布')?.path).toBe('/projects')
    expect(CREATION_NAV_ITEMS.some(item => item.label === '工具')).toBe(false)
    expect(CREATION_NAV_ITEMS.some(item => item.label === '应用')).toBe(false)
  })

  it('leaves the template gallery to the canvas toolbar when opening projects', () => {
    const projects = readFileSync(resolve(process.cwd(), 'src/views/canvas/projects.vue'), 'utf8')
    const editor = readFileSync(resolve(process.cwd(), 'src/views/canvas/index.vue'), 'utf8')
    expect(projects).not.toContain('CanvasTemplateGalleryModal')
    expect(projects).not.toContain('fetchCanvasTemplateList')
    expect(editor).toContain('@open-template-gallery="openTemplateGallery"')
  })

  it('collapses the result grid to a single column below the compact breakpoint', () => {
    expect(CREATION_COMPACT_BREAKPOINT).toBe(1024)
    expect(creationGridColumns(false)).toBe(4)
    expect(creationGridColumns(true)).toBe(1)
  })

  it('uses homepage gold control tokens across the studio', () => {
    expect(CREATION_CONTROL_THEME.common.primaryColor).toBe('#edcf83')
    expect(CREATION_CONTROL_THEME.Input.color).toBe('#141414')
    expect(CREATION_CONTROL_THEME.Input.borderRadius).toBe('6px')
    expect(CREATION_CONTROL_THEME.Switch.railColorActive).toBe('#edcf83')
    expect(CREATION_CONTROL_THEME.Slider.fillColor).toBe('#edcf83')
    expect(CREATION_CONTROL_THEME.Select.peers.InternalSelection.color).toBe('#141414')
  })

  it('keeps the selected model aligned with the enabled model list', () => {
    expect(resolveAvailableModel('disabled-model', ['sora2Model', 'keling'])).toBe('sora2Model')
    expect(resolveAvailableModel('keling', ['sora2Model', 'keling'])).toBe('keling')
    expect(resolveAvailableModel('keling', [])).toBe('keling')
  })

  it('uses the WaveSpeed input panel information order', () => {
    expect(CREATION_PANEL_SECTIONS).toEqual(['model', 'prompt', 'references', 'settings', 'advanced'])
  })

  it('keeps every creation destination inside the shared studio', () => {
    expect(CREATION_STUDIO_ROUTES).toEqual(['/chat', '/creative-chat', '/image', '/video', '/music', '/audio', '/modeling'])
  })

  it('keeps the shared creation rail fixed on the projects page', () => {
    const projects = readFileSync(resolve(process.cwd(), 'src/views/canvas/projects.vue'), 'utf8')

    expect(projects).toContain("import CreationStudioShell from '@/components/creation/CreationStudioShell.vue'")
    expect(projects).toContain('<CreationStudioShell title="画布" :show-panel="false" :show-toolbar="false">')
    expect(projects).toContain('class="projects-shell__body h-full')
    expect(projects).toContain('class="project-manager h-full overflow-y-auto')
  })

  it('does not render the promotional announcement bar', () => {
    const shell = readFileSync(resolve(process.cwd(), 'src/components/creation/CreationStudioShell.vue'), 'utf8')

    expect(shell).not.toContain('OPENFLOWER CREATION ENGINE IS LIVE')
    expect(shell).not.toContain('立即开始创作')
    expect(shell).not.toContain('creation-announcement')
  })

  it('uses one backend-driven image form and removes legacy image utilities', () => {
    const form = readFileSync(resolve(process.cwd(), 'src/views/image/aiDrawInputItem.vue'), 'utf8')
    const draw = readFileSync(resolve(process.cwd(), 'src/views/image/draw.vue'), 'utf8')

    expect(form).not.toContain('IMAGE_MODEL_CATALOG')
    expect(form).toContain('createImageGenerationForm')
    expect(form).toContain('catalogModel: form.modelId')
    expect(form).toContain('version: form.modelId')
    expect(form).toContain('model: form.modelId')
    expect(form).toContain('defineExpose({')
    expect(form).not.toContain('callWorldDreaw')
    expect(form).not.toContain('showCaseDreaw')
    expect(form).not.toContain('AssociateShow')
    expect(form).not.toContain('translateChina')

    expect(draw).not.toContain('<aiDall')
    expect(draw).not.toContain('<aiBlend')
    expect(draw).not.toContain('<aiFace')
    expect(draw).not.toContain('driverObj.drive()')
    expect(draw).not.toContain('Midjourney中文极速版')
  })

  it('keeps video galleries at two desktop columns and uses the CDN for all examples', () => {
    const video = readFileSync(resolve(process.cwd(), 'src/views/video/index.vue'), 'utf8')

    expect(video).toContain('const videoGridColumns = computed(() => isMobile.value ? 1 : 2)')
    expect(video).toContain("const videoAssetBaseUrl = 'https://cdn.aiznt.com'")
    expect(video).toContain("const videoInspirationAssetBaseUrl = 'https://cdn.modelsp.com/static/video'")
    expect(video).toContain(':cols="videoGridColumns"')
    expect(video).toContain(':fixed="videoGridColumns"')
    expect(video).toContain('`${videoInspirationAssetBaseUrl}/pika.mp4`')
    expect(video).not.toContain('/website/video/')
    expect(video).toContain('`${videoAssetBaseUrl}/website/pikaffect/inflate.webm`')
    expect(video).toContain('<template #action>')
    expect(video).toContain('class="video-action"')
    expect(video).toContain("pageState.activeVideo ? '续长视频' : (usesGenericVideoPanel && genericVideoForm.draft ? '生成 480p 草稿' : '生成视频')")
    expect(video).not.toContain('LumaPirce')
    expect(video).not.toContain('clientIntegralIcon')
    expect(video).not.toContain('getPriceTypeName')
    expect(video).not.toContain('WishsliderTemplate')
    expect(video).not.toContain('img.aiggc.com')
    expect(video).not.toContain('aliOssAcceleratedDomain')
    expect(video).not.toContain('ossUrl')
    expect(video).toContain('class="video-inspiration-card"')
    expect(video).toContain('@mouseenter="playVideo"')
    expect(video).toContain('@mouseleave="pauseVideo"')
    expect(video).toContain('video.controls = true')
    expect(video).toContain('video.controls = false')
    expect(video).toContain('video.muted = false')
    expect(video).toContain('class="video-inspiration-card__info"')
    expect(video).toContain('@wheel="scrollVideoInspiration"')
    expect(video).toContain('overflow-y: auto; overscroll-behavior-y: contain;')
    expect(video).toContain('pane-style="overflow:hidden; height:100%;"')
    expect(video).toContain('class="video-creations"')
    expect(video).toContain(':item="item"')
    expect(video).toContain('@delete="delTask(item.id)"')
    expect(video).toContain('pageState.videos = pageState.videos.filter(item => item.id !== id)')
    expect(video).toContain("window.$message?.error('删除失败，请稍后重试')")
    expect(video).not.toContain('<button type="button" @click="isCollapse = false">')
    expect(video).not.toContain('.video-creations__empty button')
    expect(video).not.toContain('视频灵感库')
    expect(video).not.toContain('我的视频创作')
    expect(video).not.toContain('video-inspiration-card__shade')
    expect(video).not.toContain('video-inspiration-card__copy')

    const videoCard = readFileSync(resolve(process.cwd(), 'src/views/video/components/videoCard.vue'), 'utf8')
    expect(videoCard).toContain('class="creation-video-card"')
    expect(videoCard).toContain('item.status === \'completed\' && item.video_url')
    expect(videoCard).toContain('@mouseenter="playVideo"')
    expect(videoCard).toContain('@mouseleave="pauseVideo"')
    expect(videoCard).toContain('@click="toggleVideo"')
    expect(videoCard).toContain('video.controls = true')
    expect(videoCard).toContain('video.controls = false')
    expect(videoCard).toContain('class="creation-video-card__info"')
    expect(videoCard).toContain('class="creation-video-card__status"')
    expect(videoCard).toContain('class="creation-video-card__meta"')
    expect(videoCard).toContain('class="creation-video-card__delete"')
    expect(videoCard).toContain("emit('delete')")
    expect(videoCard).not.toContain('\n        muted\n')
    expect(videoCard).not.toContain('creation-video-card__badges')
    expect(videoCard).not.toContain('creation-video-card__body')
  })

  it('shows image model details only while hovering dropdown options', () => {
    const form = readFileSync(resolve(process.cwd(), 'src/views/image/aiDrawInputItem.vue'), 'utf8')

    expect(form).toContain("import { fetchModelDisplayConfig")
    expect(form).toContain("fetchModelDisplayConfig('image')")
    expect(form).toContain('resolveImageModelOptions')
    expect(form).toContain('remoteModelConfigs.value = list')
    expect(form).toContain("import CreationModelSelect")
    expect(form).toContain('<CreationModelSelect')
    expect(form).toContain(':options="modelOptions"')
    expect(form).not.toContain('class="model-summary"')
    expect(form).not.toContain('.model-summary')
  })
})
