import { afterEach, expect, it, vi } from 'vitest'
import { referenceKey, resolveReferenceAudio } from '@/views/creativeChat/agent/assetReferences'
import { creationResults, loadCreationPage, newestCreations } from '@/views/creativeChat/agent/creationHistory'
import { agentJson } from '@/views/creativeChat/agent/api'

vi.mock('@/views/creativeChat/agent/api', () => ({ agentJson: vi.fn() }))
afterEach(() => vi.unstubAllGlobals())

it('lists each completed image once, keeping the outputs separate from input images', () => {
  const one = 'https://example.com/1.png', two = 'https://example.com/2.png'
  const row = {
    id: 1, status: 3, userId: 7, image: ['https://example.com/input.png'],
    imageUrls: [{ url: one }, { url: two }, { url: one }, { url: 'file:///bad.png' }],
    fileInfo: { cosUrl: one }, prompt: '肖像',
  }
  const results = creationResults('image', [row, { ...row, status: 5 }, { ...row, status: 1 },
    { ...row, userId: 8 }, { ...row, isDelete: 1 }, { id: 9, status: 3, image: row.image }], '7')
  expect(results.map(item => item.asset.url)).toEqual([one, two])
  expect(results[0].asset.kind).toBe('image')
  expect(creationResults('image', [{ status: 3, fileInfo: JSON.stringify({ images: [{ cosUrl: one }] }) }], '7')[0].asset.url).toBe(one)
})

it('picks playable videos, completed speech, transcripts and music from personal history', () => {
  const url = 'https://example.com/clip.mp4'
  const video = { id: 2, status: 'completed', video_url: url, user_prompt: '演讲' }
  expect(creationResults('video', [video, { ...video, status: 'failed' }], '7').map(i => i.asset))
    .toMatchObject([{ kind: 'video', url, name: '演讲' }])
  const audioUrl = '/api/audio/media/7_test.wav?exp=10&sig=example'
  expect(creationResults('audio', [
    { id: 3, status: 2, mode: 'tts', text: '原声', audioUrl },
    { id: 4, status: 2, mode: 'asr', text: '识别结果' },
    { id: 5, status: 3, mode: 'asr', text: '失败' },
    { id: 6, status: 2, mode: 'tts', text: '只有输入文案' },
    { id: 7, status: 2, mode: 'tts', audioUrl: '//invalid.example/a.wav' },
  ], '7').map(i => i.asset)).toMatchObject([
    { kind: 'audio', url: location.origin + audioUrl, audioGenerationId: 3 },
    { kind: 'text', text: '识别结果' },
  ])
  expect(creationResults('music', [{ status: 3, musicUrl: 'https://example.com/song.mp3', title: '花' }], '7')[0].asset)
    .toMatchObject({ kind: 'audio', name: '花' })
})

it('uses only finished image edits, with per-source pagination and de-duplication', async () => {
  const url = 'https://example.com/output.jpg'
  vi.mocked(agentJson).mockResolvedValueOnce({
    list: [{ userId: 7, status: 'succeeded', image_url: url }, { userId: 3, status: 'succeeded', image_url: url }],
    total: 42,
  })
  const { items, more } = await loadCreationPage('replicate', 2, '7', 'token', new AbortController().signal)
  expect(more).toBe(true)
  expect(items.map(item => item.asset.url)).toEqual([url])
  const edits = creationResults('edit', [
    { status: 1, modifyImageUrl: url }, { status: 0, modifyImageUrl: url },
  ], '7')
  expect(edits).toHaveLength(1)
  expect(newestCreations([...edits, ...items])).toHaveLength(1)
})

it('refreshes expired audio for transcription without attaching the bytes to the saved reference', async () => {
  const path = '/api/audio/media/7_test.wav'
  const audio = { id: 'a', kind: 'audio' as const, name: '配音', audioGenerationId: 5, url: location.origin + path + '?exp=1' }
  const fresh = path + '?exp=4102444800'
  vi.mocked(agentJson).mockResolvedValueOnce({ id: 5, status: 2, audioUrl: fresh })
  const request = vi.fn().mockResolvedValue({
    ok: true, headers: new Headers(), blob: async () => new Blob(['wave'], { type: 'audio/wav' }),
  })
  vi.stubGlobal('fetch', request)
  expect(referenceKey(audio)).toBe(referenceKey({ ...audio, url: location.origin + fresh }))
  const signal = new AbortController().signal
  const resolved = await resolveReferenceAudio(audio, signal, 'token')
  expect(agentJson).toHaveBeenCalledWith('/audio/generations/5', 'token', undefined, signal)
  expect(request).toHaveBeenCalledWith(location.origin + fresh, expect.objectContaining({ credentials: 'omit', signal: expect.any(AbortSignal) }))
  expect(resolved.dataUrl).toBe('data:audio/wav;base64,d2F2ZQ==')
  expect(audio).not.toHaveProperty('dataUrl')
})

it('rejects oversized audio before downloading the body', async () => {
  const blob = vi.fn()
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true, headers: new Headers({ 'content-length': '30000000' }), blob,
  }))
  const audio = { id: '5', kind: 'audio' as const, name: '配音', url: 'https://example.com/voice.mp3' }
  await expect(resolveReferenceAudio(audio, new AbortController().signal, 'token')).rejects.toThrow('20 MB')
  expect(blob).not.toHaveBeenCalled()
})
