// What a page's chat may take (ADM-1419): only some types, a count of each, a size, or nothing.
import { describe, it, expect } from 'vitest'
import { allowedFiles } from './useComposerAttachments'

const file = (name, type, size = 10) => ({ name, type, size })
const PHOTOS_AND_A_VIDEO = {
  types: ['image/jpeg', 'image/png', 'image/webp', 'video/mp4'], max: { 'image/*': 4, 'video/mp4': 1 },
  maxBytes: 20 * 1024 * 1024, words: 'a JPEG, PNG or WebP photo, or an MP4 video',
}

describe('allowedFiles', () => {
  it('takes everything when the chat has no limits', () => {
    const files = [file('a.pdf', 'application/pdf'), file('b.zip', 'application/zip')]
    expect(allowedFiles(files, null)).toEqual({ files, refused: [] })
  })

  it('takes only the allowed types, and says what to send instead', () => {
    const r = allowedFiles([file('a.png', 'image/png'), file('notes.pdf', 'application/pdf')], PHOTOS_AND_A_VIDEO)
    expect(r.files.map((f) => f.name)).toEqual(['a.png'])
    expect(r.refused).toEqual(['notes.pdf cannot be sent here: send a JPEG, PNG or WebP photo, or an MP4 video.'])
  })

  it('counts each kind with the files already waiting: four photos and one video at most', () => {
    const waiting = [{ mime: 'image/png' }, { mime: 'image/jpeg' }, { mime: 'image/webp' }]
    const r = allowedFiles([file('4.png', 'image/png'), file('5.png', 'image/png'), file('a.mp4', 'video/mp4'),
      file('b.mp4', 'video/mp4')], PHOTOS_AND_A_VIDEO, waiting)
    expect(r.files.map((f) => f.name)).toEqual(['4.png', 'a.mp4'])
    expect(r.refused).toEqual(['5.png was not added: at most 4 photos go with a message.',
      'b.mp4 was not added: at most 1 video goes with a message.'])
  })

  it('refuses a file over the size', () => {
    const r = allowedFiles([file('big.png', 'image/png', 21 * 1024 * 1024)], PHOTOS_AND_A_VIDEO)
    expect(r).toEqual({ files: [], refused: ['big.png is larger than 20 MB.'] })
  })
})
