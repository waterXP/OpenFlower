import { mount, enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import SpeechSetupDialog from '@/views/creativeChat/agent/SpeechSetupDialog.vue'
import CreationPicker from '@/views/creativeChat/agent/CreationPicker.vue'
import type { AgentAsset, SpeechSubmission } from '@/views/creativeChat/agent/types'

vi.mock('@/store', () => ({ useAuthStore: () => ({ token: 'test' }) }))
vi.mock('@/api/directUpload', () => ({ uploadFileDirect: vi.fn() }))
vi.mock('@/api/audio', () => ({ createAudioGeneration: vi.fn() }))
vi.mock('@/locales', () => ({ t: (key: string) => key }))
enableAutoUnmount(afterEach)
const actor = { id: 'portrait', name: '人物', kind: 'image' as const, url: 'https://example.com/actor.png' }
const audio = { id: 'audio', name: '1.mp3', kind: 'audio' as const, url: 'https://example.com/1.mp3' }
function modal() {
  return mount(SpeechSetupDialog, {
    props: { sessions: [], models: [], disabled: false },
    global: { stubs: { Modal: { template: '<div><slot /></div>' }, CreationPicker: true, StudioVoicePicker: true } },
  })
}

it('permits an empty handoff and keeps both content drafts when switching modes', async () => {
  const view = modal()
  await view.get('.setup-continue').trigger('click')
  expect(view.emitted('confirm')?.[0][0]).toMatchObject({ brief: { mode: 'script', text: '' }, references: [] })
  await view.get('textarea').setValue('AI 的发展')
  await view.get('[data-content="text"]').trigger('click')
  await view.get('textarea').setValue('原稿第一句。')
  await view.get('[data-mode="original"]').trigger('click')
  expect(view.text()).not.toContain('朗读音色')
  expect(view.find('textarea').exists()).toBe(false)
  await view.get('[data-mode="script"]').trigger('click')
  expect(view.get('textarea').element.value).toBe('原稿第一句。')
  await view.get('[data-content="topic"]').trigger('click')
  expect(view.get('textarea').element.value).toBe('AI 的发展')
})

it('selects the correct kind of creation, orders originals and leaves them out of the script mode', async () => {
  const view = modal()
  async function select(field: string, kind: string, items: AgentAsset[]) {
    await view.get('[data-source="' + field + '"]').trigger('click')
    const picker = view.getComponent(CreationPicker)
    expect(picker.props('onlyKind')).toBe(kind)
    picker.vm.$emit('confirm', items)
    await flushPromises()
  }
  await view.get('[data-panel="speaker"]').trigger('click')
  await select('speaker', 'image', [actor])
  await view.get('[data-mode="original"]').trigger('click')
  await select('audio', 'audio', [audio, { ...audio, id: 'second', name: '2.mp3', url: 'https://example.com/2.mp3' }])
  await view.get('[aria-label="前移 2.mp3"]').trigger('click')
  await view.get('.setup-continue').trigger('click')
  const data = view.emitted('confirm')?.[0][0] as SpeechSubmission
  expect(data.references.map(item => item.id)).toEqual(['portrait', 'second', 'audio'])
  expect(data.brief.voice).toBeUndefined()
  await view.get('[data-mode="script"]').trigger('click')
  await view.get('[data-content="text"]').trigger('click')
  await select('text', 'text', [{ id: 't', name: '稿', kind: 'text', text: '自备稿件' }])
  await view.get('.setup-continue').trigger('click')
  const script = view.emitted('confirm')?.[1][0] as SpeechSubmission
  expect(script.brief).toMatchObject({ speakerId: actor.id, text: '自备稿件', content: 'text' })
  expect(script.references.map(a => a.id)).toEqual(['portrait'])
})


it('keeps a personal voice choice open for follow-up instead of silently using a system voice', async () => {
  const view = modal()
  await view.setProps({ models: [
    { model: 'seed-tts-2.0', key: 'system', name: '系统音色', tool: 'synthesize_speech', capabilities: { voices: ['v1'] } },
    { model: 'seed-audio-1.0', key: 'sample', name: '我的音色', tool: 'synthesize_speech', capabilities: {} },
  ] })
  await view.get('[data-panel="voice"]').trigger('click')
  view.getComponent({ name: 'StudioVoicePicker' }).vm.$emit('update:reference', true)
  await view.get('.setup-continue').trigger('click')
  const data = view.emitted('confirm')?.[0][0] as SpeechSubmission
  expect(data.brief.voice).toBeUndefined()
  expect(data.brief.personalVoice).toBe(true)
})
