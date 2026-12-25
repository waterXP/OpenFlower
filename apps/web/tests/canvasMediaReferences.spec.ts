import { describe, expect, it, vi } from 'vitest'
import { uploadMediaReferences, mediaUploadPatch, restoreSeedanceMedia } from '@/views/canvas/composables/utils/canvasMediaReferences'
import { findTemporaryCanvasUrlInCollabPayload } from '@/views/canvas/composables/utils/canvasAuthorityUrl'

const mode = 'doubao-seedance-2-5-260628'
const audio = new File(['hello'], 'voice.mp3', { type: 'audio/mpeg' })
const video = new File(['video'], 'scene.mp4', { type: 'video/mp4' })
const duration = async () => 10
const upload = async (file: File) => 'https://cdn.example/' + file.name
const clip = { url: 'https://cdn.example/voice.mp3', name: 'voice.mp3', size: 5, duration: 10, mimeType: 'audio/mpeg' }

describe('canvas video and audio references', () => {
  it('keeps durable URLs, metadata, linked media and manual order across reopening and disconnecting', async () => {
    const linked = { url: 'https://cdn.example/song.wav', size: 1234, duration: 4 }
    const info = { mode, prompt: 'dance', videoInputType: 'reference', referenceAudioUrls: [linked.url], referenceAudioMetas: [linked], referenceVideos: ['connected.mp4'] }
    const items = await uploadMediaReferences('audio', [audio], info, 2, upload, duration)
    expect(items).toEqual([clip])
    const data = mediaUploadPatch({ videoGenInfo: info }, 'audio', items, 2)
    const scenes = await uploadMediaReferences('video', [video], info, 2, upload, duration)
    const saved = JSON.parse(JSON.stringify({ ...data, ...mediaUploadPatch(data, 'video', scenes, 2) }))
    saved.videoGenInfo.referenceAudioUrls.reverse()
    const mixed = restoreSeedanceMedia(saved, ['connected.mp4'], [linked])
    expect(mixed).toMatchObject({ prompt: 'dance', referenceAudioMetas: [clip, linked], referenceVideos: ['connected.mp4', scenes[0].url] })
    const disconnected = restoreSeedanceMedia({ ...saved, videoGenInfo: mixed }, [], [])
    expect(disconnected).toMatchObject({ referenceAudioMetas: [clip], referenceVideos: [scenes[0].url] })
    const frames = restoreSeedanceMedia({ ...saved, videoGenInfo: { ...mixed, videoInputType: 'head-tail' } }, [], [])
    expect(frames).toMatchObject({ referenceAudioMetas: [], referenceVideos: [], referenceAudioUrls: [], audioUrl: '' })
    expect(restoreSeedanceMedia({ ...saved, videoGenInfo: { ...frames, videoInputType: 'reference' } }, [], []))
      .toMatchObject({ referenceAudioMetas: [clip], referenceVideos: [scenes[0].url] })
  })

  it('checks format, available slots and duration before starting any upload', async () => {
    const send = vi.fn(upload)
    await expect(uploadMediaReferences('audio', [audio, video], { mode }, 2, send, duration)).rejects.toThrow('MP3/WAV')
    await expect(uploadMediaReferences('video', [audio], { mode }, 2, send, duration)).rejects.toThrow('MP4/MOV')
    await expect(uploadMediaReferences('video', [video, video], { mode, referenceVideos: ['a'] }, 2, send, duration)).rejects.toThrow('1 段')
    await expect(uploadMediaReferences('audio', [audio], { mode }, 2, send, async () => 1)).rejects.toThrow('时长')
    await expect(uploadMediaReferences('audio', [audio], { mode, referenceAudioMetas: [{ url: 'other', duration: 21 }] }, 2, send, duration)).rejects.toThrow('总时长')
    expect(send).not.toHaveBeenCalled()
    expect(() => mediaUploadPatch({ videoGenInfo: { referenceAudioUrls: ['late-connection'] } }, 'audio', [clip], 1)).toThrow('最多支持')
    expect(() => mediaUploadPatch({ videoGenInfo: { referenceVideos: ['late-connection'] } }, 'video', [{ url: 'a.mp4' }], 1)).toThrow('最多支持')
  })

  it('normalizes local storage paths and never persists temporary files', async () => {
    const items = await uploadMediaReferences('audio', [audio], { mode }, 1, async () => '/service_file/a.mp3', duration)
    expect(items[0].url).toBe(location.origin + '/service_file/a.mp3')
    await expect(uploadMediaReferences('video', [video], { mode }, 1, async () => 'blob:temporary', duration)).rejects.toThrow('地址')
    const patch = { data: { uploadedReferenceAudios: [{ url: 'blob:temp' }] } }
    expect(findTemporaryCanvasUrlInCollabPayload('node_update', { patch })?.path).toBe('patch.data.uploadedReferenceAudios[0].url')
  })
})
