import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const source = (file: string) => readFileSync(resolve(process.cwd(), file), 'utf8')

describe('creation selector controls', () => {
  it('keeps model descriptions in one fixed hover panel component', () => {
    const component = source('src/components/creation/CreationModelSelect.vue')

    expect(component).toContain('NTooltip')
    expect(component).toContain('render-option="renderModelOption"')
    expect(component).toContain('width: 320px')
    expect(component).toContain('min-height: 140px')
    expect(component).toContain('https://www.modelsell.com/pricing/')
    expect(component).toContain("encodeURIComponent(String(model || '').trim())")
    expect(component).toContain("t('creation.modelSelect.viewPricing')")
    expect(source('src/locales/creation.ts')).toContain("viewPricing: '查看价格'")
    expect(component).toContain("target: '_blank'")
    expect(component).toContain('creation-model-select__tooltip-pricing')
  })

  it('uses the shared model interaction in image, video, music, and 3D creators', () => {
    for (const file of [
      'src/views/image/aiDrawInputItem.vue',
      'src/views/video/index.vue',
      'src/views/music/song/components/musicVersion.vue',
      'src/views/aiModeling/index.vue',
    ]) {
      expect(source(file)).toContain("CreationModelSelect")
    }
  })

  it('shows the default Suno model in the shared selector', () => {
    const router = source('src/router/index.ts')
    const music = source('src/views/music/song/components/musicVersion.vue')
    const musicPage = source('src/views/music/song/index.vue')

    expect(router).toContain("component: () => import('@/views/music/index.vue')")
    expect(music).toContain('const musicModelOptions: CreationModelOption[]')
    expect(music).toContain("label: 'Suno v6'")
    expect(musicPage).toContain('modelVersion: "v6"')
    expect(music).toContain('v-model="musicState.modelVersion"')
  })

  it('places the music model selector above the mode-specific form content', () => {
    const musicPage = source('src/views/music/song/index.vue')
    const major = source('src/views/music/song/components/major.vue')
    const affatus = source('src/views/music/song/components/affatus.vue')

    expect(musicPage.indexOf('<musicVersion />')).toBeLessThan(musicPage.indexOf('<component ref="tabComponents"'))
    expect(major).not.toContain('<musicVersion />')
    expect(affatus).not.toContain('<musicVersion />')
  })

  it('uses the shared field select for video and 3D input choices', () => {
    expect(source('src/views/video/index.vue')).toContain('CreationFieldSelect')
    expect(source('src/views/aiModeling/index.vue')).toContain('CreationFieldSelect')
  })

  it('uses only the admin video catalog and removes the persistent model introduction', () => {
    const video = source('src/views/video/index.vue')
    const catalog = source('src/views/video/videoModelCatalog.ts')

    expect(video).toContain("fetchModelDisplayConfig('video')")
    expect(catalog).toContain('label: config.displayName')
    expect(catalog).toContain('description: config.description')
    expect(catalog).toContain('icon: config.icon')
    expect(video).not.toContain('const localOptions')
    expect(video).not.toContain('configuredOptions.length ? configuredOptions : localOptions')
    expect(video).not.toContain('icon: config.icon || model.img')
    expect(video).not.toContain('class="creation-video-model-card"')
    expect(video).not.toContain('.creation-video-model-card')
    expect(video).toContain('catalogModel: selectedVideoModelId.value')
  })

  it('uses every admin image row and sends its model identifier directly', () => {
    const form = source('src/views/image/aiDrawInputItem.vue')
    const catalog = source('src/views/image/imageModelCatalog.ts')

    expect(catalog).toContain('return configs.map(config => ({')
    expect(catalog).toContain('label: config.displayName')
    expect(catalog).toContain('value: config.model')
    expect(catalog).not.toContain('catalogById')
    expect(form).toContain('catalogModel: form.modelId')
    expect(form).toContain('version: form.modelId')
    expect(form).toContain('model: form.modelId')
  })

  it('removes video prompt presets, optimization, and prompt library actions', () => {
    const video = source('src/views/video/index.vue')

    expect(video).not.toContain('PromptPresetSelect')
    expect(video).not.toContain('callWorldDreaw')
    expect(video).not.toContain('打开提示词库')
    expect(video).not.toContain('opAssociate')
  })
})
