import { defineComponent } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AudioStudio from '../src/views/audio/index.vue'

const mocks = vi.hoisted(() => ({ fetchAudioModels: vi.fn(), fetchAudioGenerations: vi.fn(), fetchAudioGeneration: vi.fn(), fetchAudioVoices: vi.fn(), createAudioVoice: vi.fn(), createAudioGeneration: vi.fn(), createAudioTranscription: vi.fn(), createAudioChat: vi.fn(), deleteAudioGeneration: vi.fn(), deleteAudioVoice: vi.fn(), fetchAudioVoice: vi.fn(), updateAudioVoice: vi.fn(), syncAudioVoices: vi.fn() }))
const auth = vi.hoisted(() => ({ userInfo: { km: null as object | null } }))
vi.mock('@/store', () => ({ useAuthStore: () => auth }))
const routerPush = vi.hoisted(() => vi.fn())
const supplierSwitching = vi.hoisted(() => vi.fn())
const modeState = vi.hoisted(() => ({ status: null as any }))
vi.mock('../src/api/audio', () => mocks)
vi.mock('../src/composables/useModelsellSuppliers', () => ({ isModelsellSupplierSwitching: supplierSwitching }))
vi.mock('../src/composables/useModelsellMode', async () => {
  const { ref } = await import('vue')
  modeState.status = ref(null)
  return { useModelsellMode: () => ({ status: modeState.status }) }
})
const showError = vi.hoisted(() => vi.fn())
vi.mock('naive-ui', async importOriginal => ({ ...await importOriginal<Record<string, unknown>>(), useMessage: () => ({ success: vi.fn(), error: showError, warning: vi.fn() }) }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: routerPush }) }))
vi.mock('../src/utils/format', () => ({ copyText: vi.fn() }))
vi.mock('@/components/common', () => ({ SvgIcon: true }))

const Shell = defineComponent({ template: '<div><slot name="slider"/><slot name="action"/><slot name="content"/></div>' })
const ModelSelect = defineComponent({ props: ['modelValue', 'options', 'disabled'], emits: ['update:modelValue'], template: '<select aria-label="模型" :value="modelValue" :disabled="disabled" @change="$emit(\'update:modelValue\', $event.target.value)"><option v-for="item in options" :value="item.value" :disabled="item.disabled">{{ item.label }}</option></select>' })
const Input = defineComponent({ props: ['value'], emits: ['update:value'], template: '<textarea :value="value" @input="$emit(\'update:value\', $event.target.value)" />' })
const Upload = defineComponent({ name: 'AudioUploadStub', props: ['customRequest'], template: '<div><slot/></div>' })
const Popconfirm = defineComponent({ template: '<div><slot name="trigger"/></div>' })
const NSelect = defineComponent({ props: ['value', 'options'], emits: ['update:value'], template: '<select :value="value" @change="$emit(\'update:value\', $event.target.value)"><option v-for="item in options" :value="item.value">{{ item.label }}</option></select>' })
const makeModel = (mode: string, model: string, capabilities = {}, enabled = true) => ({ id: 1, mode, model, displayName: model, sort: 0, visible: true, enabled, disabledReason: enabled ? '' : '此模型当前未开放', capabilities })
const rows = [
  makeModel('tts', 'disabled-tts', {}, false),
  makeModel('tts', 'qwen-test', { voices: ['Cherry'], defaultVoice: 'Cherry', outputFormats: ['wav'], voiceLifecycle: 'system', supportsInstruction: false }),
  makeModel('voice_clone', 'mimo-clone', { voiceLifecycle: 'generation', supportsReferenceAudio: true, inputFormats: ['wav'], outputFormats: ['mp3'] }),
  makeModel('voice_design', 'mimo-design', { voiceLifecycle: 'generation', outputFormats: ['wav'] }),
  makeModel('tts', 'custom-qwen', { requireCustomVoice: true, voiceLifecycle: 'persistent', outputFormats: ['wav'] }),
]
const wrappers: ReturnType<typeof mount>[] = []
function createWrapper() {
  const wrapper = mount(AudioStudio, { global: { stubs: { CreationStudioShell: Shell, CreationModelSelect: ModelSelect, NInput: Input, Input, 'n-input': Input, NSelect, Select: NSelect, 'n-select': NSelect, NUpload: Upload, Upload, 'n-upload': Upload, 'n-switch': true, 'n-input-number': true, NPopconfirm: Popconfirm, Popconfirm, 'n-popconfirm': Popconfirm, 'n-modal': true, SvgIcon: true } } })
  wrappers.push(wrapper)
  return wrapper
}
function modeButton(wrapper: ReturnType<typeof mount>, name: string) { return wrapper.findAll('.mode-grid button').find(button => button.text() === name)! }

beforeEach(() => {
  auth.userInfo.km = null
  vi.clearAllMocks()
  supplierSwitching.mockReturnValue(false)
  modeState.status.value = null
  mocks.fetchAudioModels.mockResolvedValue({ data: rows })
  mocks.fetchAudioVoices.mockResolvedValue({ data: [] })
  mocks.fetchAudioGenerations.mockResolvedValue({ data: { rows: [], count: 0 } })
  mocks.createAudioVoice.mockResolvedValue({ data: { voice: null, generation: { id: 5, mode: 'voice_clone', model: 'mimo-clone', status: 2, format: 'mp3', text: 'Hello', audioUrl: 'https://example.com/audio.mp3' } } })
})
afterEach(() => { wrappers.splice(0).forEach(wrapper => wrapper.unmount()); vi.useRealTimers() })

describe('audio downloads', () => {
  const audioUrl = '/api/audio/media/sample.wav?exp=4102444800&sig=test'
  const record = { id: 28, mode: 'tts', model: 'qwen-test', status: 2, format: 'wav', audioUrl }
  const createObjectURL = vi.fn(() => 'blob:audio')
  const revokeObjectURL = vi.fn()
  const downloads: string[][] = []

  beforeEach(() => {
    vi.useFakeTimers()
    downloads.length = 0
    mocks.fetchAudioGenerations.mockResolvedValue({ data: { rows: [record] } })
    vi.stubGlobal('fetch', vi.fn())
    vi.stubGlobal('open', vi.fn())
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = createObjectURL
      static revokeObjectURL = revokeObjectURL
    })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push([this.href, this.download])
    })
  })
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

  it('saves signed WAV audio without opening a tab or changing the player', async () => {
    const audio = new Blob(['audio bytes'], { type: 'audio/wav' })
    vi.mocked(fetch).mockResolvedValue({ ok: true, blob: async () => audio } as Response)
    const wrapper = createWrapper(); await flushPromises()
    await wrapper.get('[aria-label="下载音频"]').trigger('click'); await flushPromises()
    expect(fetch).toHaveBeenCalledWith(audioUrl)
    expect(createObjectURL).toHaveBeenCalledWith(audio)
    expect(downloads).toEqual([['blob:audio', 'audio-28.wav']])
    expect(window.open).not.toHaveBeenCalled()
    expect(wrapper.get('audio').attributes('src')).toBe(audioUrl)
    vi.runOnlyPendingTimers()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:audio')
  })

  it('refreshes an expired private link before saving the MP3', async () => {
    const expired = { ...record, format: 'mp3', audioUrl: '/api/audio/media/sample.mp3?exp=1&sig=expired' }
    const fresh = '/api/audio/media/sample.mp3?exp=4102444800&sig=fresh'
    mocks.fetchAudioGenerations.mockResolvedValue({ data: { rows: [expired] } })
    mocks.fetchAudioGeneration.mockResolvedValueOnce({ data: { ...expired, audioUrl: fresh } })
    vi.mocked(fetch).mockResolvedValue(new Response('audio', { headers: { 'Content-Type': 'audio/mpeg' } }))
    const wrapper = createWrapper(); await flushPromises()
    await wrapper.get('[aria-label="下载音频"]').trigger('click'); await flushPromises()
    expect(mocks.fetchAudioGeneration).toHaveBeenCalledWith(record.id)
    expect(fetch).toHaveBeenCalledExactlyOnceWith(fresh)
    expect(downloads).toEqual([['blob:audio', 'audio-28.mp3']])
    expect(mocks.createAudioGeneration).not.toHaveBeenCalled()
  })

  it.each([
    ['missing file', new Response(null, { status: 404 })],
    ['empty file', new Response(null, { headers: { 'Content-Type': 'audio/wav' } })],
    ['login page', new Response('<html>login</html>', { headers: { 'Content-Type': 'text/html' } })],
  ] as const)('shows a retryable error without navigating for a %s', async (_, response) => {
    vi.mocked(fetch).mockResolvedValue(response)
    const wrapper = createWrapper(); await flushPromises()
    const button = wrapper.get('[aria-label="下载音频"]')
    await button.trigger('click'); await flushPromises()
    expect(showError).toHaveBeenCalledWith(expect.stringContaining('下载失败'))
    expect(button.attributes('disabled')).toBeUndefined()
    expect(downloads).toEqual([])
    expect(window.open).not.toHaveBeenCalled()
  })
})

describe('audio studio interactions', () => {
  it('omits speed for Seed 1.0 even if a legacy catalog lists it', async () => {
    mocks.fetchAudioModels.mockResolvedValue({ data: [
      makeModel('tts', 'seed-tts-1.0', { voices: ['v'], outputFormats: ['wav'], controls: ['speed'], options: { speed: { type: 'number', default: 1.5 } } }),
    ] })
    mocks.createAudioGeneration.mockResolvedValueOnce({ data: { id: 8, status: 2, audioUrl: '/voice.wav' } })
    const wrapper = createWrapper()
    await flushPromises()
    expect(wrapper.text()).not.toContain('语速')
    await wrapper.find('textarea').setValue('试音')
    await wrapper.find('.generate-action').trigger('click')
    await flushPromises()
    expect(mocks.createAudioGeneration).toHaveBeenCalledExactlyOnceWith({ model: 'seed-tts-1.0', text: '试音', voice: 'v', format: 'wav' })
  })

  it('submits KM voice IDs with readable labels and keeps the text after a failed request', async () => {
    const voice = 'zh_female_vv_uranus_bigtts'
    mocks.fetchAudioModels.mockResolvedValue({ data: [
      { ...makeModel('tts', 'seed-tts-2.0', { voices: [voice], voiceLabels: { [voice]: 'Vivi · 女声' },
        outputFormats: ['wav', 'mp3'], options: { speed: { type: 'number', default: 1 } } }), billingSource: 'ai_paas' },
      makeModel('asr', 'muse-voice-transcribe-1.0', { supportsAudioUrl: false, convertToMonoWav: true, maxDuration: 480 }),
    ] })
    mocks.createAudioGeneration.mockRejectedValueOnce(new Error('音频请求超时'))
    const wrapper = createWrapper(); await flushPromises()
    expect(wrapper.text()).toContain('Vivi · 女声')
    expect(wrapper.get('.generate-action').text()).toBe('生成音频')
    await wrapper.find('textarea').setValue('你好')
    await wrapper.find('.generate-action').trigger('click'); await flushPromises()
    expect(mocks.createAudioGeneration).toHaveBeenCalledExactlyOnceWith({ model: 'seed-tts-2.0', text: '你好', voice, speed: 1, format: 'wav' })
    expect(wrapper.find('[role="alert"]').text()).toContain('超时')
    expect(wrapper.find('textarea').element.value).toBe('你好')
    await modeButton(wrapper, '语音转文字').trigger('click'); await flushPromises()
    expect(wrapper.find('.audio-url').exists()).toBe(false)
    expect(wrapper.text()).toContain('单声道 WAV')
    expect(wrapper.text()).not.toContain('超时')
  })

  it('excludes music records and opens the dedicated music workspace from its navigation', async () => {
    mocks.fetchAudioGenerations.mockResolvedValue({ data: { rows: [
      { id: 80, mode: 'asr', model: 'asr-model', status: 2, text: 'Speech transcript' },
      { id: 81, mode: 'music', model: 'suno_lyrics', status: 2, text: 'Music lyrics' },
    ] } })
    const wrapper = createWrapper(); await flushPromises()
    expect(wrapper.text()).toContain('Speech transcript')
    expect(wrapper.text()).not.toContain('Music lyrics')
    expect(wrapper.findAll('.result-tabs button').some(button => button.text().includes('音乐工具'))).toBe(false)
    expect(wrapper.find('.music-tools').exists()).toBe(false)
    await wrapper.find('.music-entry').trigger('click')
    expect(routerPush).toHaveBeenCalledWith('/music')
  })

  it('hides key labels and credit estimates in both modes', async () => {
    mocks.fetchAudioModels.mockResolvedValue({ data: [{ ...makeModel('tts', 'priced-audio'), price: 0.25 }] })
    const wrapper = createWrapper(); await flushPromises()
    expect(wrapper.find('.generate-action small').exists()).toBe(false)
    modeState.status.value = { executionMode: 'modelsell_key', enabled: true, hasApiKey: true }
    await flushPromises()
    expect(wrapper.find('.generate-action small').exists()).toBe(false)
    modeState.status.value = { executionMode: 'platform_subscription', enabled: false, hasApiKey: true }
    await flushPromises()
    expect(wrapper.find('.generate-action small').exists()).toBe(false)
  })

  it('selects the first enabled model and exposes unavailable reasons without allowing submission', async () => {
    const wrapper = createWrapper(); await flushPromises()
    expect(wrapper.find('select[aria-label="模型"]').element.value).toBe('qwen-test')
    expect(wrapper.find('option[value="disabled-tts"]').attributes('disabled')).toBeDefined()
    await wrapper.find('select[aria-label="模型"]').setValue('disabled-tts')
    expect(wrapper.text()).toContain('此模型当前未开放')
    expect(wrapper.find('.generate-action').attributes('disabled')).toBeDefined()
    expect(mocks.createAudioGeneration).not.toHaveBeenCalled()
  })

  it('waits for supplier switching before submitting audio generation', async () => {
    const wrapper = createWrapper(); await flushPromises()
    await wrapper.find('textarea').setValue('Hello listener')
    mocks.createAudioGeneration.mockResolvedValue({ data: null })
    supplierSwitching.mockReturnValue(true)
    await wrapper.find('.generate-action').trigger('click')
    expect(mocks.createAudioGeneration).not.toHaveBeenCalled()
    supplierSwitching.mockReturnValue(false)
    await wrapper.find('.generate-action').trigger('click'); await flushPromises()
    expect(mocks.createAudioGeneration).toHaveBeenCalledOnce()
  })

  it('reads the actual reference file and submits a usable MiMo cloning preview', async () => {
    const wrapper = createWrapper(); await flushPromises(); await modeButton(wrapper, '音色克隆').trigger('click'); await flushPromises()
    const upload = wrapper.findComponent(Upload)
    await new Promise<void>((resolve, reject) => upload.props('customRequest')({ file: { name: 'sample.wav', file: new File(['RIFFsample-audio'], 'sample.wav', { type: 'audio/wav' }) }, onFinish: resolve, onError: reject }))
    const preview = wrapper.findAll('textarea').find(input => input.attributes('placeholder')?.includes('欢迎收听'))!
    await preview.setValue('Hello listener')
    await wrapper.find('.generate-action').trigger('click'); await flushPromises()
    expect(mocks.createAudioVoice).toHaveBeenCalledWith(expect.objectContaining({ model: 'mimo-clone', mode: 'voice_clone', previewText: 'Hello listener', referenceAudioData: `data:audio/wav;base64,${btoa('RIFFsample-audio')}`, format: 'mp3' }))
    expect(wrapper.find('audio.audio-result-card__player').attributes('src')).toBe('https://example.com/audio.mp3')
    await modeButton(wrapper, '音色设计').trigger('click'); await flushPromises()
    expect(wrapper.find('.sample-player').exists()).toBe(false)
    expect(wrapper.findAll('textarea').every(input => input.element.value === '')).toBe(true)
  })



  it('updates rate choices and bitrate visibility when format or synthesis transport changes', async () => {
    mocks.fetchAudioModels.mockResolvedValue({ data: [makeModel('tts', 'cosy-combo', {
      voices: ['Reader'], defaultVoice: 'Reader', outputFormats: ['mp3', 'wav', 'opus'], defaultFormat: 'mp3',
      controls: ['sampleRate', 'bitRate'], sampleRates: [8000, 12000, 16000, 22050, 24000, 44100, 48000], defaultSampleRate: 24000,
      streamModes: ['none', 'sse', 'websocket'], formatSampleRates: { opus: [8000, 12000, 16000, 24000, 48000] },
      transportSampleRates: { websocket: [8000, 16000, 22050, 24000, 44100, 48000] }, bitRateFormats: { http: ['opus'], websocket: ['mp3', 'opus'] },
      options: { bitRate: { type: 'number', label: '编码码率', default: 32 } },
    })] })
    const wrapper = createWrapper(); await flushPromises()
    const field = (label: string) => wrapper.findAll('label.field').find(item => item.find('span').text() === label)!
    await field('采样率').find('select').setValue('44100')
    await field('输出格式').find('select').setValue('opus'); await flushPromises()
    expect(field('采样率').find('select').element.value).toBe('24000')
    expect(field('采样率').find('option[value="44100"]').exists()).toBe(false)
    expect(field('编码码率').exists()).toBe(true)
    await field('采样率').find('select').setValue('12000')
    await field('合成通道').find('select').setValue('websocket'); await flushPromises()
    expect(field('采样率').find('select').element.value).toBe('24000')
    expect(field('采样率').find('option[value="12000"]').exists()).toBe(false)
    await field('输出格式').find('select').setValue('wav'); await flushPromises()
    expect(wrapper.findAll('label.field').some(item => item.find('span').text() === '编码码率')).toBe(false)
    await field('输出格式').find('select').setValue('mp3'); await flushPromises()
    expect(field('编码码率').exists()).toBe(true)
  })

  it('reuses a saved MiMo preset through its scoped ID without uploading the reference again', async () => {
    mocks.fetchAudioVoices.mockResolvedValue({ data: [{ id: 44, name: 'Saved narrator', mode: 'voice_clone', targetModel: 'mimo-clone', upstreamVoiceId: null, localPreset: true, provider: 'Xiaomi MiMo' }] })
    const wrapper = createWrapper(); await flushPromises()
    await wrapper.findAll('.result-tabs button').find(button => button.text().includes('我的音色'))!.trigger('click'); await flushPromises()
    await wrapper.find('.reuse-voice').trigger('click'); await flushPromises()
    expect(wrapper.find('select[aria-label="模型"]').element.value).toBe('mimo-clone')
    expect(wrapper.findComponent(Upload).exists()).toBe(false)
    await wrapper.findAll('textarea').find(input => input.attributes('placeholder')?.includes('欢迎收听'))!.setValue('Another story')
    await wrapper.find('.generate-action').trigger('click'); await flushPromises()
    expect(mocks.createAudioVoice).toHaveBeenCalledWith({ model: 'mimo-clone', mode: 'voice_clone', voicePresetId: 44, previewText: 'Another story', format: 'mp3' })
  })

  it('recovers a pending task from history and automatically replaces it with terminal output', async () => {
    vi.useFakeTimers()
    mocks.fetchAudioGenerations.mockResolvedValue({ data: { rows: [{ id: 9, mode: 'asr', model: 'asr-model', status: 1, format: 'json', text: '' }] } })
    mocks.fetchAudioGeneration.mockResolvedValue({ data: { id: 9, mode: 'asr', model: 'asr-model', status: 2, format: 'json', text: 'Recovered transcript' } })
    const wrapper = createWrapper(); await flushPromises()
    await vi.advanceTimersByTimeAsync(4000); await flushPromises()
    expect(mocks.fetchAudioGeneration).toHaveBeenCalledWith(9)
    expect(wrapper.text()).toContain('Recovered transcript')
    expect(wrapper.text()).not.toContain('处理中，完成后自动更新')
  })

  it('reuses a persistent voice only after selecting its exact synthesis target', async () => {
    mocks.fetchAudioVoices.mockResolvedValue({ data: [{ id: 11, name: 'Reader', mode: 'voice_clone', targetModel: 'custom-qwen', upstreamVoiceId: 'owned-reader', provider: 'Alibaba' }] })
    const wrapper = createWrapper(); await flushPromises()
    const voicesTab = wrapper.findAll('.result-tabs button').find(button => button.text().includes('我的音色'))!
    await voicesTab.trigger('click'); await flushPromises(); await wrapper.find('.reuse-voice').trigger('click'); await flushPromises()
    expect(wrapper.find('select[aria-label="模型"]').element.value).toBe('custom-qwen')
    expect(wrapper.find('option[value="owned-reader"]').exists()).toBe(true)
    const selectedVoice = wrapper.findAll('select').find(select => select.find('option[value="owned-reader"]').exists())!
    expect(selectedVoice.element.value).toBe('owned-reader')
  })
})

it('shows only KM speech and transcription controls without local voice or music actions', async () => {
  auth.userInfo.km = {}
  mocks.fetchAudioModels.mockResolvedValue({ data: [] })
  const wrapper = createWrapper()
  await flushPromises()
  expect(wrapper.findAll('.mode-grid button').map(button => button.text())).toEqual(['文字转语音', '语音转文字'])
  expect(wrapper.text()).not.toMatch(/我的音色|歌曲与音乐工具/)
  expect(mocks.fetchAudioVoices).not.toHaveBeenCalled()
})
