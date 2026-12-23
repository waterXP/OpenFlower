import { defineComponent } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MusicTools from '../src/views/music/MusicTools.vue'

const mocks = vi.hoisted(() => ({ fetchMusicToolCatalog: vi.fn(), fetchMusicToolHistory: vi.fn(), fetchMusicToolTask: vi.fn(), submitMusicTool: vi.fn() }))
vi.mock('../src/api/musicTools', () => mocks)
vi.mock('naive-ui', async importOriginal => ({ ...await importOriginal<Record<string, unknown>>(), useMessage: () => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }) }))
vi.mock('../src/utils/format', () => ({ copyText: vi.fn() }))
vi.mock('../src/utils/wishCommon', () => ({ downloadFileSimple: vi.fn() }))
const Input = defineComponent({ props: ['value'], emits: ['update:value'], template: '<textarea :value="value" @input="$emit(\'update:value\', $event.target.value)" />' })
const Select = defineComponent({ props: ['value', 'options'], emits: ['update:value'], template: '<select :value="value" @change="$emit(\'update:value\', $event.target.value)"><option v-for="item in options" :value="item.value">{{ item.label }}</option></select>' })
const wrappers: ReturnType<typeof mount>[] = []
function createWrapper() {
  const wrapper = mount(MusicTools, { global: { stubs: { NInput: Input, Input, NSelect: Select, Select, SvgIcon: true } } })
  wrappers.push(wrapper); return wrapper
}
beforeEach(() => {
  vi.clearAllMocks()
  mocks.fetchMusicToolCatalog.mockResolvedValue({ data: [{ operation: 'lyrics', label: '歌词生成', enabled: true }, { operation: 'stem', label: '音轨分离', enabled: true }, { operation: 'wav', label: '导出 WAV', enabled: false, disabledReason: '当前网关未开放 WAV' }] })
  mocks.fetchMusicToolHistory.mockResolvedValue({ data: { rows: [] } })
  mocks.submitMusicTool.mockResolvedValue({ data: { id: 21, mode: 'music', model: 'suno_lyrics', status: 1, text: '', resultMetadata: { operation: 'lyrics', outputs: [] } } })
})
afterEach(() => { wrappers.splice(0).forEach(wrapper => wrapper.unmount()); vi.useRealTimers() })

describe('music workspace tools', () => {
  it('keeps Suno generation unavailable even if the catalog enables it and shows other disabled reasons', async () => {
    mocks.fetchMusicToolCatalog.mockResolvedValue({ data: [
      { operation: 'music', label: '歌曲创作', enabled: true },
      { operation: 'lyrics', label: '歌词生成', enabled: false, disabledReason: '当前默认音乐通道未提供歌词内容，暂时关闭。' },
      { operation: 'stem', label: '音轨分离', enabled: false, disabledReason: '当前默认音乐通道尚未完整支持音轨分离。' },
    ] })
    const wrapper = createWrapper(); await flushPromises()
    const song = wrapper.get('.tool-catalog button')
    expect(song.text()).toContain('暂未开放')
    expect(song.attributes('disabled')).toBeDefined()
    expect(wrapper.find('.tool-submit').exists()).toBe(false)
    expect(wrapper.text()).toContain('Suno v6 暂未开放')
    await wrapper.findAll('.tool-catalog button').find(button => button.text().includes('歌词生成'))!.trigger('click')
    expect(wrapper.text()).toContain('当前默认音乐通道未提供歌词内容，暂时关闭。')
    expect(wrapper.find('textarea').exists()).toBe(false)
    expect(wrapper.find('.tool-submit').exists()).toBe(false)
    await wrapper.findAll('.tool-catalog button').find(button => button.text().includes('音轨分离'))!.trigger('click')
    expect(wrapper.text()).toContain('当前默认音乐通道尚未完整支持音轨分离。')
    expect(wrapper.find('textarea').exists()).toBe(false)
    expect(wrapper.find('.tool-submit').exists()).toBe(false)
    expect(mocks.submitMusicTool).not.toHaveBeenCalled()
  })

  it('keeps music history separate from any speech records returned by an older server', async () => {
    mocks.fetchMusicToolHistory.mockResolvedValue({ data: { rows: [
      { id: 71, mode: 'music', status: 2, text: 'Saved lyrics', resultMetadata: { operation: 'lyrics' } },
      { id: 72, mode: 'tts', status: 2, text: 'Speech record' },
    ] } })
    const wrapper = createWrapper(); await flushPromises()
    expect(wrapper.text()).toContain('Saved lyrics')
    expect(wrapper.text()).not.toContain('Speech record')
    await wrapper.find('.tools-heading button').trigger('click')
    expect(wrapper.emitted('openCreation')).toHaveLength(1)
  })

  it('submits lyrics and exposes unavailable operations with their actual reason', async () => {
    const wrapper = createWrapper(); await flushPromises()
    await wrapper.find('textarea').setValue('City lights')
    await wrapper.find('.tool-submit').trigger('click'); await flushPromises()
    expect(mocks.submitMusicTool).toHaveBeenCalledWith({ operation: 'lyrics', prompt: 'City lights' })
    const wavButton = wrapper.findAll('.tool-catalog button').find(button => button.text().includes('导出 WAV'))!
    await wavButton.trigger('click')
    expect(wrapper.text()).toContain('当前网关未开放 WAV')
    expect(wrapper.find('.tool-submit').exists()).toBe(false)
  })
  it('recovers a pending split task and exposes every returned audio track', async () => {
    vi.useFakeTimers()
    mocks.fetchMusicToolHistory.mockResolvedValue({ data: { rows: [{ id: 22, mode: 'music', status: 1, model: 'suno_stem', text: '', resultMetadata: { operation: 'stem' } }] } })
    mocks.fetchMusicToolTask.mockResolvedValue({ data: { id: 22, mode: 'music', status: 2, model: 'suno_stem', text: 'submitted-clip-id', resultMetadata: { operation: 'stem', outputs: [{ audioUrl: 'https://example.com/vocals.mp3', stemType: 'vocals' }, { audioUrl: 'https://example.com/instrumental.mp3', stemType: 'instrumental' }] } } })
    const wrapper = createWrapper(); await flushPromises(); await vi.advanceTimersByTimeAsync(4000); await flushPromises()
    expect(mocks.fetchMusicToolTask).toHaveBeenCalledWith(22)
    expect(wrapper.findAll('audio').map(audio => audio.attributes('src'))).toEqual(['https://example.com/vocals.mp3', 'https://example.com/instrumental.mp3'])
    expect(wrapper.findAll('.music-output button')).toHaveLength(2)
    expect(wrapper.text()).not.toContain('submitted-clip-id')
    expect(wrapper.text()).not.toContain('复制歌词')
  })
  it('submits splitting only with an existing clip and the chosen track kind', async () => {
    const wrapper = createWrapper(); await flushPromises()
    await wrapper.findAll('.tool-catalog button').find(button => button.text().includes('音轨分离'))!.trigger('click')
    await wrapper.find('.tool-submit').trigger('click')
    expect(mocks.submitMusicTool).not.toHaveBeenCalled()
    await wrapper.find('textarea').setValue('existing-clip-id')
    await wrapper.find('select').setValue('instrumental')
    await wrapper.find('.tool-submit').trigger('click'); await flushPromises()
    expect(mocks.submitMusicTool).toHaveBeenCalledWith({ operation: 'stem', clipId: 'existing-clip-id', stemType: 'instrumental' })
  })
})
