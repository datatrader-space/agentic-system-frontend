// The pre-push hook's decisions (scripts/pre-push-bundle-check.mjs): which pushes are checked, and when the repo's
// node_modules can be reused for the pushed commit.
import { describe, it, expect } from 'vitest'
import { parsePushLines, pushesMain, touchesBuild, changedPaths, lockMatches, chooseDeps, main } from './pre-push-bundle-check.mjs'

const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const Z = '0'.repeat(40)

describe('pre-push bundle check', () => {
  it('parses git\'s stdin lines, including CRLF and blank lines', () => {
    expect(parsePushLines(`refs/heads/x ${A} refs/heads/main ${B}\r\n\nrefs/tags/v1 ${A} refs/tags/v1 ${Z}\n`)).toEqual([
      { localRef: 'refs/heads/x', localSha: A, remoteRef: 'refs/heads/main', remoteSha: B },
      { localRef: 'refs/tags/v1', localSha: A, remoteRef: 'refs/tags/v1', remoteSha: Z },
    ])
  })

  it('checks an update of main, not another branch, a tag or a deletion of main', () => {
    expect(pushesMain({ localSha: A, remoteRef: 'refs/heads/main' })).toBe(true)
    expect(pushesMain({ localSha: A, remoteRef: 'refs/heads/feature' })).toBe(false)
    expect(pushesMain({ localSha: A, remoteRef: 'refs/heads/main-old' })).toBe(false)
    expect(pushesMain({ localSha: Z, remoteRef: 'refs/heads/main' })).toBe(false)
  })

  it('path filter: src/, scripts/, package*.json, vite.config.*, index.html', () => {
    for (const p of ['src/App.vue', 'scripts/vite-icon-subset.js', 'package.json', 'package-lock.json', 'vite.config.js',
      'vite.config.mjs', 'index.html']) expect(touchesBuild([p])).toBe(true)
    for (const p of ['README.md', 'training-data/index.html', 'docs/src/x.js', 'nginx.conf', '.github/workflows/build.yml',
      'tests/e2e/x.spec.js']) expect(touchesBuild([p])).toBe(false)
    expect(touchesBuild([])).toBe(false)
  })

  it('unknown remote commit or a new branch -> paths unknown (null), so the commit is checked', () => {
    const git = (args) => (args[0] === 'cat-file' ? { status: 1 } : { status: 0, stdout: 'README.md\n' })
    expect(changedPaths({ localSha: A, remoteSha: B }, git)).toBeNull()
    expect(changedPaths({ localSha: A, remoteSha: Z }, git)).toBeNull()
    const known = (args) => (args[0] === 'cat-file' ? { status: 0 } : { status: 0, stdout: 'README.md\nsrc/a.js\n' })
    expect(changedPaths({ localSha: A, remoteSha: B }, known)).toEqual(['README.md', 'src/a.js'])
  })

  it('reuses node_modules only when the pushed lockfile matches what is installed', () => {
    const lock = { packages: { '': {}, 'node_modules/vue': { version: '3.5.0' },
      'node_modules/@esbuild/linux-x64': { version: '0.25.0', optional: true } } }
    const installed = { packages: { 'node_modules/vue': { version: '3.5.0' } } }
    expect(lockMatches(lock, installed)).toBe(true)
    expect(lockMatches(lock, { packages: { 'node_modules/vue': { version: '3.5.1' } } })).toBe(false)
    expect(lockMatches({ packages: { 'node_modules/vue': { version: '3.5.0' }, 'node_modules/new': { version: '1.0.0' } } }, installed)).toBe(false)
    expect(lockMatches(lock, { packages: { ...installed.packages, 'node_modules/extra': { version: '1' } } })).toBe(false)
    expect(lockMatches(lock, null)).toBe(false)
  })

  it('chooses the repository install, then the kept .prepush-build/deps install, else reinstalls the kept one', () => {
    const lock = { packages: { '': {}, 'node_modules/vue': { version: '3.5.0' } } }
    const same = { packages: { 'node_modules/vue': { version: '3.5.0' } } }
    const old = { packages: { 'node_modules/vue': { version: '3.4.0' } } }
    expect(chooseDeps(lock, same, same)).toBe('repo')
    expect(chooseDeps(lock, same, old)).toBe('repo')
    expect(chooseDeps(lock, old, same)).toBe('cache')
    expect(chooseDeps(lock, null, same)).toBe('cache')
    expect(chooseDeps(lock, old, old)).toBe('install')
    expect(chooseDeps(lock, null, null)).toBe('install')
    expect(chooseDeps(null, same, same)).toBe('install')
  })

  it('main(): skips pushes that do not touch the build, refuses on a failed check, passes other branches', () => {
    const logs = []
    const log = (l) => logs.push(l)
    const docsOnly = (args) => (args[0] === 'cat-file' ? { status: 0 } : { status: 0, stdout: 'README.md\n' })
    const src = (args) => (args[0] === 'cat-file' ? { status: 0 } : { status: 0, stdout: 'src/main.js\n' })
    const checked = []
    const fail = (sha) => { checked.push(sha); return { ok: false, reason: 'over budget' } }
    const pass = (sha) => { checked.push(sha); return { ok: true } }
    const line = `refs/heads/x ${A} refs/heads/main ${B}\n`
    expect(main(line, { repoRoot: '.', log, git: docsOnly, check: fail })).toBe(0)
    expect(checked).toEqual([])
    expect(main(line, { repoRoot: '.', log, git: src, check: fail })).toBe(1)
    expect(main(line, { repoRoot: '.', log, git: src, check: pass })).toBe(0)
    expect(checked).toEqual([A, A])
    expect(main(`refs/heads/x ${A} refs/heads/feature ${B}\n`, { repoRoot: '.', log, git: src, check: fail })).toBe(0)
    expect(logs.some((l) => l.includes('REFUSED push of aaaaaaaaaaaa to main: over budget'))).toBe(true)
  })
})
