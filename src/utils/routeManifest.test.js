// @vitest-environment jsdom
// The Remote chats page's web app manifest (RC4): linked only while /dashboard/code is open, and what it says.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { CODE_MANIFEST_HREF, useRouteManifest } from './routeManifest'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const links = () => [...document.head.querySelectorAll('link[rel="manifest"]')]

/** Width and height of a PNG, from its IHDR chunk. */
function pngSize(file) {
  const b = readFileSync(file)
  expect(b.subarray(1, 4).toString('latin1')).toBe('PNG')
  return [b.readUInt32BE(16), b.readUInt32BE(20)]
}

afterEach(() => { document.head.innerHTML = '' })

describe('useRouteManifest', () => {
  it('links the manifest while the page is open and removes it when it closes', () => {
    expect(links()).toHaveLength(0)
    const unlink = useRouteManifest()
    expect(links().map((l) => l.getAttribute('href'))).toEqual([CODE_MANIFEST_HREF])
    unlink()
    expect(links()).toHaveLength(0)
    unlink() // a second call changes nothing
    expect(links()).toHaveLength(0)
  })

  it('swaps a manifest another page linked, and puts it back', () => {
    const other = document.createElement('link')
    other.setAttribute('rel', 'manifest')
    other.setAttribute('href', '/other.webmanifest')
    document.head.appendChild(other)
    const unlink = useRouteManifest()
    expect(links().map((l) => l.getAttribute('href'))).toEqual([CODE_MANIFEST_HREF])
    unlink()
    expect(links().map((l) => l.getAttribute('href'))).toEqual(['/other.webmanifest'])
  })

  it('index.html links no manifest, so only this route is installable', () => {
    expect(readFileSync(path.join(ROOT, 'index.html'), 'utf8')).not.toMatch(/rel=["']manifest["']/)
  })
})

describe('public/code.webmanifest', () => {
  const manifest = JSON.parse(readFileSync(path.join(ROOT, 'public', 'code.webmanifest'), 'utf8'))

  it('installs /dashboard/code as AADML Code, standalone, in the dashboard colours', () => {
    expect(manifest).toMatchObject({
      name: 'AADML Code',
      start_url: '/dashboard/code',
      scope: '/dashboard/code',
      display: 'standalone',
      background_color: '#F8FBFF', // --vm-bg
      theme_color: '#FFFFFF', // --vm-surface, the page's top bar
    })
    expect(CODE_MANIFEST_HREF).toBe('/code.webmanifest')
  })

  it('names a 192 and a 512 PNG icon that exist at those sizes', () => {
    const sizes = manifest.icons.map((i) => i.sizes)
    expect(sizes).toEqual(['192x192', '512x512'])
    for (const icon of manifest.icons) {
      expect(icon.type).toBe('image/png')
      const [w, h] = pngSize(path.join(ROOT, 'public', icon.src.replace(/^\//, '')))
      expect(`${w}x${h}`).toBe(icon.sizes)
    }
  })
})
