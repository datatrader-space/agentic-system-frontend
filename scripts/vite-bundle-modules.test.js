// The build-time list of first-load modules (scripts/vite-bundle-modules.js).
import { describe, it, expect } from 'vitest'
import { normalizeModuleId, firstLoadChunks, describeFirstLoad } from './vite-bundle-modules.js'

describe('first-load module list', () => {
  it('normalizes ids to stable project paths', () => {
    expect(normalizeModuleId('C:\\wt\\x\\src\\main.js', 'C:\\wt\\x')).toBe('src/main.js')
    expect(normalizeModuleId('/home/runner/work/app/src/App.vue?vue&type=script', '/home/runner/work/app/')).toBe('src/App.vue?vue&type=script')
    expect(normalizeModuleId('E:/repo/node_modules/vue/dist/vue.js', 'E:/repo/.prepush-build/abc')).toBe('node_modules/vue/dist/vue.js')
    expect(normalizeModuleId('\0virtual:icon-subset', '/r')).toBe('virtual:icon-subset')
  })

  it('takes the entry chunks and their static imports, never dynamic imports or assets', () => {
    const bundle = {
      'a.js': { type: 'chunk', isEntry: true, imports: ['b.js'], dynamicImports: ['lazy.js'], modules: {} },
      'b.js': { type: 'chunk', isEntry: false, imports: ['c.js'], modules: {} },
      'c.js': { type: 'chunk', isEntry: false, imports: [], modules: {} },
      'lazy.js': { type: 'chunk', isEntry: false, imports: ['c.js'], modules: {} },
      'x.css': { type: 'asset' },
    }
    expect(firstLoadChunks(bundle).sort()).toEqual(['a.js', 'b.js', 'c.js'])
  })

  it('sizes each module (raw and gzip), largest first, skipping tree-shaken ones', () => {
    const bundle = { 'a.js': { type: 'chunk', isEntry: true, imports: [], modules: {
      '/r/src/small.js': { code: 'export const a = 1' },
      '/r/src/big.js': { code: 'export const b = "' + 'x'.repeat(5000) + '"' },
      '/r/src/gone.js': { code: null },
    } } }
    const out = describeFirstLoad(bundle, '/r')
    expect(out.chunks['a.js'].isEntry).toBe(true)
    expect(out.chunks['a.js'].modules.map((m) => m.id)).toEqual(['src/big.js', 'src/small.js'])
    expect(out.chunks['a.js'].modules[0].raw).toBe(5019)
    expect(out.chunks['a.js'].modules[0].gzip).toBeGreaterThan(0)
  })
})
