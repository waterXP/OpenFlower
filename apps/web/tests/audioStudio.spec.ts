import { defineComponent } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AudioStudio from '../src/views/audio/index.vue'

const mocks = vi.hoisted(() => ({ fetchAudioModels: vi.fn(), fetchAudioGenerations: vi.fn(), fetchAudioGeneration: vi.fn(), fetchAudioVoices: vi.fn(), saveAudioRecording: vi.fn(), saveReferenceVoice: vi.fn(), createAudioVoice: vi.fn(), createAudioGeneration: vi.fn(), createAudioTranscription: vi.fn(), createAudioChat: vi.fn(), deleteAudioGeneration: vi.fn(), deleteAudioVoice: vi.fn(), fetchAudioVoice: vi.fn(), updateAudioVoice: vi.fn(), syncAudioVoices: vi.fn() }))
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

describe('KM studio voice sources', () => {
  const system = { ...makeModel('tts', 'seed-tts-2.0', {
    voices: ['v', 'p'], voiceLabels: { v: 'Vivi · 女声', p: '深夜播客 · 男声' },
    voiceCategories: { v: '日常', p: '播客' }, outputFormats: ['wav', 'mp3'], maxTextLength: 2000,
    options: { speed: { type: 'number', default: 1 } },
  }), billingSource: 'ai_paas' }
  const reference = { ...makeModel('voice_clone', 'seed-audio-1.0', {
    supportsReferenceAudio: true, maxReferenceDuration: 30, maxTextLength: 400, outputFormats: ['wav'],
  }), billingSource: 'ai_paas' }
  const saved = { id: 19, name: '我的旁白', localPreset: true, targetModel: reference.model, sampleUrl: '/my.wav' }
  beforeEach(() => {
    auth.userInfo.km = {}
    mocks.fetchAudioModels.mockResolvedValue({ data: [system, reference] })
    mocks.fetchAudioVoices.mockResolvedValue({ data: [saved] })
    mocks.saveAudioRecording.mockImplementation(async (_sourceFile, name, source) => ({ data: {
      id: 91, mode: 'recording', model: source, status: 2, text: name, audioUrl: '/original.wav', format: 'wav',
    } }))
    mocks.createAudioGeneration.mockImplementation(async payload => ({ data: { ...payload, id: 72, status: 2, audioUrl: '/result.wav' } }))
  })
  it('shows each recording’s original voice, even when the current selection is different', async () => {
    mocks.fetchAudioGenerations.mockResolvedValueOnce({ data: { rows: [
      { id: 1, status: 2, mode: 'tts', model: system.model, voice: 'p' },
      { id: 2, status: 2, mode: 'tts', model: system.model, requestMetadata: { voice: 'v' } },
      { id: 3, status: 2, mode: 'voice_clone', model: reference.model, requestMetadata: { voiceLabel: '课程旁白' } },
      { id: 4, status: 2, mode: 'voice_clone', model: reference.model, requestMetadata: { voiceLabel: '4.mp3' } },
      { id: 5, status: 2, mode: 'voice_clone', model: reference.model, requestMetadata: { referenceAudio: { bytes: 123 } } },
      { id: 6, status: 2, mode: 'asr', model: 'muse-voice-transcribe-1.0', voice: 'zh' },
      { id: 7, status: 2, mode: 'tts', model: system.model, voice: 'v', requestMetadata: { voiceLabel: '原来的音色' } },
    ] } })
    const wrapper = createWrapper(); await flushPromises()
    await wrapper.get('[data-category="播客"]').trigger('click')
    expect(wrapper.findAll('.audio-result-card__voice strong').map(node => node.text())).toEqual([
      '深夜播客 · 男声', 'Vivi · 女声', '课程旁白', '4.mp3', '参考录音（未记录名称）', '原来的音色',
    ])
  })
  it('keeps the draft, branches by source and never leaks reference data to system speech', async () => {
    const wrapper = createWrapper(); await flushPromises()
    await wrapper.get('textarea').setValue('今天是晴天。')
    await wrapper.get('[data-source="reference"]').trigger('click'); await flushPromises()
    expect(wrapper.get('.generate-action').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('我的创作')
    await wrapper.get('[data-preset="19"]').trigger('click')
    expect(wrapper.get('.voice-sample audio').attributes('src')).toBe('/my.wav')
    await wrapper.get('.generate-action').trigger('click'); await flushPromises()
    expect(mocks.createAudioGeneration).toHaveBeenCalledExactlyOnceWith({ model: reference.model, mode: 'voice_clone', format: 'wav', voicePresetId: 19, text: '今天是晴天。' })
    expect(mocks.createAudioVoice).not.toHaveBeenCalled()
    await wrapper.get('[data-source="system"]').trigger('click')
    await wrapper.get('.generate-action').trigger('click'); await flushPromises()
    expect(mocks.createAudioGeneration).toHaveBeenLastCalledWith({ model: system.model, text: '今天是晴天。', voice: 'v', format: 'wav', speed: 1 })
  })
  it('keeps the full upload in audio history and only clips the voice reference', async () => {
    vi.stubGlobal('OfflineAudioContext', class {
      async decodeAudioData() {
        const data = new Float32Array(33 * 24000)
        return { length: data.length, numberOfChannels: 1, getChannelData: () => data }
      }
    })
    try {
      mocks.saveReferenceVoice.mockResolvedValueOnce({ data: saved })
      const wrapper = createWrapper(); await flushPromises()
      await wrapper.get('[data-source="reference"]').trigger('click'); await flushPromises()
      const file = { name: '长录音.mp3', size: 4096, arrayBuffer: async () => new ArrayBuffer(12) }
      await wrapper.getComponent(Upload).props('customRequest')({ file: { file }, onFinish: vi.fn(), onError: vi.fn() })
      const url = wrapper.get('.voice-sample audio').attributes('src')
      expect(atob(url.split(',')[1]).length).toBe(44 + 30 * 48000)
      expect(mocks.saveAudioRecording).toHaveBeenCalledExactlyOnceWith(file, '长录音.mp3', 'upload')
      expect(wrapper.get('.audio-result-card').text()).toContain('长录音.mp3')
      expect(wrapper.get('.audio-result-card').text()).toContain('上传录音')
      expect(wrapper.get('.audio-result-card audio').attributes('src')).toBe('/original.wav')
      expect(mocks.saveReferenceVoice).not.toHaveBeenCalled()
      await wrapper.get('textarea').setValue('临时配音')
      await wrapper.get('.generate-action').trigger('click'); await flushPromises()
      expect(mocks.createAudioGeneration).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ referenceAudioName: '长录音.mp3', referenceAudioData: url }))
      mocks.createAudioGeneration.mockClear()
      await wrapper.get('.sample-name').setValue('我的旁白')
      await wrapper.get('.save-sample').trigger('click'); await flushPromises()
      expect(mocks.saveReferenceVoice).toHaveBeenCalledExactlyOnceWith({ name: '我的旁白', referenceAudioData: url })
      expect(mocks.createAudioGeneration).not.toHaveBeenCalled()
    } finally { vi.unstubAllGlobals() }
  })
  describe('live microphone references', () => {
    const stopTrack = vi.fn()
    const stream = { getTracks: () => [{ stop: stopTrack }] }
    const getUserMedia = vi.fn()
    const start = vi.fn()
    const stop = vi.fn()
    beforeEach(() => {
      getUserMedia.mockResolvedValue(stream)
      vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
      vi.stubGlobal('MediaRecorder', class {
        state = 'inactive'
        mimeType = 'audio/webm'
        ondataavailable?: (e: { data: Blob }) => void
        onstop?: () => void
        start() { this.state = 'recording'; start() }
        stop() {
          stop()
          this.state = 'inactive'
          this.ondataavailable?.({ data: new Blob(['recorded'], { type: this.mimeType }) })
          this.onstop?.()
        }
      })
      vi.stubGlobal('OfflineAudioContext', class {
        async decodeAudioData() {
          const data = new Float32Array(24000).fill(0.2)
          return { length: data.length, numberOfChannels: 1, getChannelData: () => data }
        }
      })
    })
    afterEach(() => vi.unstubAllGlobals())

    async function myVoices() {
      const wrapper = createWrapper(); await flushPromises()
      await wrapper.get('[data-source="reference"]').trigger('click'); await flushPromises()
      expect(getUserMedia).not.toHaveBeenCalled()
      return wrapper
    }

    it('records locally, supports retaking without losing the previous take and submits WAV only on generate', async () => {
      const wrapper = await myVoices()
      await wrapper.get('textarea').setValue('现场音色配音')
      await wrapper.get('.record-start').trigger('click'); await flushPromises()
      expect(getUserMedia).toHaveBeenCalledWith({ audio: true })
      expect(start).toHaveBeenCalledOnce()
      expect(wrapper.get('.generate-action').attributes('disabled')).toBeDefined()
      await wrapper.get('.record-stop').trigger('click'); await flushPromises()
      expect(stopTrack).toHaveBeenCalledOnce()
      await vi.waitFor(() => {
        expect(showError).not.toHaveBeenCalled()
        expect(wrapper.find('.voice-sample audio').exists()).toBe(true)
      })
      const src = wrapper.get('.voice-sample audio').attributes('src')
      expect(src).toMatch(/^data:audio\/wav;base64,UklG/)
      expect(mocks.saveAudioRecording).toHaveBeenCalledExactlyOnceWith(expect.any(Blob), expect.stringContaining('现场录音'), 'microphone')
      expect(wrapper.get('.record-start').text()).toContain('重录')
      expect(wrapper.get('.sample-name').element.value).toContain('现场录音')
      await wrapper.get('.record-start').trigger('click'); await flushPromises()
      await wrapper.get('.record-cancel').trigger('click'); await flushPromises()
      expect(stopTrack).toHaveBeenCalledTimes(2)
      expect(mocks.saveAudioRecording).toHaveBeenCalledTimes(1)
      expect(wrapper.get('.voice-sample audio').attributes('src')).toBe(src)
      expect(mocks.saveReferenceVoice).not.toHaveBeenCalled()
      expect(mocks.createAudioGeneration).not.toHaveBeenCalled()
      await wrapper.get('.generate-action').trigger('click'); await flushPromises()
      expect(mocks.createAudioGeneration).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        referenceAudioName: expect.stringContaining('现场录音'), referenceAudioData: src, text: '现场音色配音', mode: 'voice_clone',
      }))
    })
    it('keeps the take available for retry when saving the original fails', async () => {
      mocks.saveAudioRecording.mockRejectedValueOnce(new Error('网络异常'))
      const wrapper = await myVoices()
      await wrapper.get('.record-start').trigger('click'); await flushPromises()
      await wrapper.get('.record-stop').trigger('click')
      await vi.waitFor(() => expect(wrapper.find('.retry-original').exists()).toBe(true))
      expect(wrapper.get('.voice-sample audio').attributes('src')).toMatch(/^data:audio\/wav/)
      await wrapper.get('.retry-original').trigger('click'); await flushPromises()
      expect(wrapper.find('.retry-original').exists()).toBe(false)
      expect(wrapper.get('.audio-result-card').text()).toContain('现场录音')
      expect(mocks.createAudioGeneration).not.toHaveBeenCalled()
    })
    it('stops at the 30 second sample limit and releases the microphone', async () => {
      const wrapper = await myVoices()
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] })
      await wrapper.get('.record-start').trigger('click'); await flushPromises()
      await vi.advanceTimersByTimeAsync(29000)
      expect(wrapper.text()).toContain('00:29')
      expect(stop).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1000); await flushPromises()
      expect(stop).toHaveBeenCalledOnce()
      expect(stopTrack).toHaveBeenCalledOnce()
      expect(wrapper.find('.record-stop').exists()).toBe(false)
      expect(mocks.createAudioGeneration).not.toHaveBeenCalled()
    })
    it('allows cancellation while permission is pending and closes a stream that arrives late', async () => {
      const wrapper = await myVoices()
      let grant!: (value: typeof stream) => void
      getUserMedia.mockImplementationOnce(() => new Promise(resolve => { grant = resolve }))
      await wrapper.get('.record-start').trigger('click')
      await wrapper.get('.record-cancel').trigger('click'); await flushPromises()
      expect(wrapper.get('.record-start').attributes('disabled')).toBeUndefined()
      grant(stream); await flushPromises()
      expect(stopTrack).toHaveBeenCalledOnce()
      expect(start).not.toHaveBeenCalled()
    })
    it('recovers after denial and releases a live microphone when leaving the page', async () => {
      const wrapper = await myVoices()
      getUserMedia.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'))
      await wrapper.get('.record-start').trigger('click'); await flushPromises()
      expect(showError).toHaveBeenCalledWith(expect.stringMatching(/麦克风.*权限|允许.*麦克风/))
      await wrapper.get('.record-start').trigger('click'); await flushPromises()
      wrapper.unmount()
      expect(stopTrack).toHaveBeenCalledOnce()
      expect(mocks.saveReferenceVoice).not.toHaveBeenCalled()
    })
  })
  it('filters the system catalog and charges for a preview only on explicit confirmation', async () => {
    const wrapper = createWrapper(); await flushPromises()
    await wrapper.get('textarea').setValue('不要把这段私密草稿用于试听')
    await wrapper.get('[data-category="播客"]').trigger('click')
    expect(wrapper.get('.system-voice').text()).not.toContain('Vivi')
    await wrapper.get('.preview-voice').trigger('click')
    expect(mocks.createAudioGeneration).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('计费')
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    try {
      await wrapper.get('.confirm-preview').trigger('click'); await flushPromises()
      expect(play).toHaveBeenCalledOnce()
      await wrapper.get('[data-source="reference"]').trigger('click')
      await wrapper.get('[data-source="system"]').trigger('click')
      expect(play).toHaveBeenCalledOnce()
    } finally { play.mockRestore() }
    expect(mocks.createAudioGeneration).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ model: system.model, voice: 'p', text: expect.not.stringContaining('私密') }))
    expect(wrapper.get('.system-voice audio').attributes('src')).toBe('/result.wav')
    expect(wrapper.get('textarea').element.value).toContain('私密')
  })
  it('keeps long drafts intact and renews an expired sample without submitting to KM', async () => {
    mocks.fetchAudioVoices.mockResolvedValueOnce({ data: [{ ...saved, sampleUrl: '/api/audio/media/sample.wav?exp=5' }] })
    mocks.fetchAudioVoice.mockResolvedValueOnce({ data: { ...saved, sampleUrl: '/renewed.wav' } })
    const wrapper = createWrapper(); await flushPromises()
    const draft = '文'.repeat(401)
    await wrapper.get('textarea').setValue(draft)
    await wrapper.get('[data-source="reference"]').trigger('click'); await flushPromises()
    await wrapper.get('[data-preset="19"]').trigger('click'); await flushPromises()
    expect(wrapper.get('.voice-sample audio').attributes('src')).toBe('/renewed.wav')
    expect(wrapper.text()).toContain('401 / 400')
    expect(wrapper.get('.generate-action').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-source="system"]').trigger('click')
    expect(wrapper.get('textarea').element.value).toBe(draft)
    expect(wrapper.get('.generate-action').attributes('disabled')).toBeUndefined()
    expect(mocks.createAudioGeneration).not.toHaveBeenCalled()
  })
  it('offers only authorized sources and does not require the system TTS grant for reference synthesis', async () => {
    mocks.fetchAudioModels.mockResolvedValueOnce({ data: [system] })
    const systemOnly = createWrapper(); await flushPromises()
    expect(systemOnly.find('[data-source="reference"]').exists()).toBe(false)
    expect(mocks.fetchAudioVoices).not.toHaveBeenCalled()
    mocks.fetchAudioModels.mockResolvedValueOnce({ data: [reference] })
    const refOnly = createWrapper(); await flushPromises()
    expect(refOnly.text()).toContain('上传录音')
    await refOnly.get('[data-preset="19"]').trigger('click')
    await refOnly.get('textarea').setValue('语音测试')
    await refOnly.get('.generate-action').trigger('click'); await flushPromises()
    expect(mocks.createAudioGeneration).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ model: reference.model, voicePresetId: 19 }))
  })
})
