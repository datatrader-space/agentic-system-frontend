// Phase 6 (ADM-1079): the bundle-size budget reads what index.html loads up front.
import { describe, it, expect } from 'vitest'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseEntryAssets, measure, firstLoadModules, makeBaseline, compareToBaseline, hintFor, formatReport,
  formatMarkdown } from './check-bundle-size.mjs'

const HTML = `<!doctype html><html><head>
  <script type="module" crossorigin src="/assets/index-AbC123.js"></script>
  <link rel="modulepreload" crossorigin href="/assets/vue-core-1.js">
  <link rel=modulepreload href='/assets/vendor-2.js'>
  <link rel="stylesheet" crossorigin href="/assets/index-3.css">
  <link rel="icon" href="/favicon.ico">
  <link rel="preconnect" href="https://fonts.example.com">
  <link rel="modulepreload" href="https://cdn.example.com/x.js">
  <script src="/legacy.js"></script>
  <script type="application/ld+json">{}</script>
</head><body><div id="app"></div></body></html>`

describe('bundle size budget', () => {
  it('finds the module script, modulepreloads and stylesheets, skipping other origins and non-module scripts', () => {
    expect(parseEntryAssets(HTML)).toEqual({
      scripts: ['assets/index-AbC123.js'],
      modulepreloads: ['assets/vue-core-1.js', 'assets/vendor-2.js'],
      stylesheets: ['assets/index-3.css'],
    })
  })

  it('strips a non-root base and query strings', () => {
    const html = '<script type="module" src="/app/assets/a.js?v=1"></script><link rel="modulepreload" href="/app/assets/b.js">'
    expect(parseEntryAssets(html, '/app/')).toMatchObject({ scripts: ['assets/a.js'], modulepreloads: ['assets/b.js'] })
  })

  it('sums the entry JS gzipped, counts a file once and flags a build over budget', () => {
    const dist = mkdtempSync(path.join(tmpdir(), 'bundle-'))
    mkdirSync(path.join(dist, 'assets'))
    writeFileSync(path.join(dist, 'index.html'),
      '<script type="module" src="/assets/a.js"></script><link rel="modulepreload" href="/assets/a.js">' +
      '<link rel="modulepreload" href="/assets/b.js"><link rel="stylesheet" href="/assets/a.css">')
    // Random-looking text barely compresses, so a few kB of it is a few kB gzipped.
    const noise = (n) => Array.from({ length: n }, (_, i) => ((i * 2654435761) >>> 0).toString(36)).join('')
    writeFileSync(path.join(dist, 'assets', 'a.js'), noise(800))
    writeFileSync(path.join(dist, 'assets', 'b.js'), 'export const b = 1\n')
    writeFileSync(path.join(dist, 'assets', 'a.css'), 'body{margin:0}')
    writeFileSync(path.join(dist, 'assets', 'lazy.css'), '.x{color:red}')

    const ok = measure(dist, { budgetKb: 200 })
    expect(ok.entry_js.files.map((f) => [f.file, f.kind])).toEqual([['assets/a.js', 'script'], ['assets/b.js', 'modulepreload']])
    expect(ok.entry_js.gzip_kb).toBeGreaterThan(1)
    expect(ok.over_budget).toBe(false)
    expect(ok.entry_css.files).toHaveLength(1)
    expect(ok.total_css.count).toBe(2)

    expect(measure(dist, { budgetKb: 1 }).over_budget).toBe(true)
    expect(ok.shell).toBe('index.html')
  })

  it('measures the shell (app.html) once the public pages are prerendered, not the home page', () => {
    const dist = mkdtempSync(path.join(tmpdir(), 'bundle-'))
    mkdirSync(path.join(dist, 'assets'))
    const entry = '<script type="module" src="/assets/a.js"></script><link rel="stylesheet" href="/assets/a.css">'
    writeFileSync(path.join(dist, 'app.html'), entry)
    // The prerendered home page also links its own page stylesheet.
    writeFileSync(path.join(dist, 'index.html'), `${entry}<link rel="stylesheet" href="/assets/Landing.css">`)
    writeFileSync(path.join(dist, 'assets', 'a.js'), 'export const a = 1\n')
    writeFileSync(path.join(dist, 'assets', 'a.css'), 'body{margin:0}')
    writeFileSync(path.join(dist, 'assets', 'Landing.css'), '.hero{color:red}')

    const report = measure(dist, { budgetKb: 200 })
    expect(report.shell).toBe('app.html')
    expect(report.entry_js.files.map((f) => f.file)).toEqual(['assets/a.js'])
    expect(report.entry_css.files.map((f) => f.file)).toEqual(['assets/a.css'])
  })
})

// What to fix when the budget fails (2026-12-09): the first-load modules, what grew against the baseline, and hints.

const MODULES = {
  chunks: {
    'assets/index-1.js': { isEntry: true, modules: [
      { id: 'src/main.js', raw: 4000, gzip: 1500 },
      { id: 'virtual:icon-subset', raw: 30000, gzip: 9000 },
      { id: 'src/services/api.js', raw: 20000, gzip: 6000 },
      { id: 'src/views/NewPage.vue', raw: 9000, gzip: 3000 },
    ] },
    'assets/vue-core-2.js': { isEntry: false, modules: [{ id: 'node_modules/vue/dist/vue.js', raw: 90000, gzip: 35000 }] },
    'assets/lazy-3.js': { isEntry: false, modules: [{ id: 'src/views/Lazy.vue', raw: 1, gzip: 1 }] },
  },
}
const BASELINE = {
  entry_js_gzip_kb: 199.5,
  modules: {
    'src/main.js': { raw: 4000, gzip: 1500 },
    'virtual:icon-subset': { raw: 28000, gzip: 8000 },
    'src/services/api.js': { raw: 19000, gzip: 5500 },
    'node_modules/vue/dist/vue.js': { raw: 90000, gzip: 35000 },
    'src/old.js': { raw: 2000, gzip: 700 },
  },
}
const report = (gzipKb, budget = 200) => ({
  budget_kb_gzip: budget, over_budget: gzipKb > budget,
  entry_js: { gzip_kb: gzipKb, raw_kb: 600, files: [] },
})

describe('bundle budget: what to fix', () => {
  it('lists only the measured first-load files\' modules, largest first, and names a file the list lacks', () => {
    const m = firstLoadModules(MODULES, ['assets/index-1.js', 'assets/vue-core-2.js', 'assets/gone-9.js'])
    expect(m.rows.map((r) => r.id)).toEqual(['node_modules/vue/dist/vue.js', 'virtual:icon-subset',
      'src/services/api.js', 'src/views/NewPage.vue', 'src/main.js'])
    expect(m.missing).toEqual(['assets/gone-9.js'])
  })

  it('compares with the baseline: grew (new included) largest first, shrank and removed apart', () => {
    const { rows } = firstLoadModules(MODULES, ['assets/index-1.js', 'assets/vue-core-2.js'])
    const c = compareToBaseline(rows, BASELINE)
    expect(c.grew.map((d) => [d.id, d.gzip, d.isNew])).toEqual([
      ['src/views/NewPage.vue', 3000, true], ['virtual:icon-subset', 1000, false], ['src/services/api.js', 500, false]])
    expect(c.shrank.map((d) => [d.id, d.gzip, d.removed])).toEqual([['src/old.js', -700, true]])
  })

  it('a baseline written from a build compares equal to that build', () => {
    const { rows } = firstLoadModules(MODULES, ['assets/index-1.js', 'assets/vue-core-2.js'])
    const b = makeBaseline(report(190.12), rows)
    expect(b.entry_js_gzip_kb).toBe(190.12)
    expect(Object.keys(b.modules)).toHaveLength(5)
    expect(compareToBaseline(rows, b)).toEqual({ grew: [], shrank: [] })
  })

  it('hints the usual causes', () => {
    expect(hintFor({ id: 'virtual:icon-subset' })).toMatch(/icon module/)
    expect(hintFor({ id: 'src/services/api.js' })).toMatch(/lazily/)
    expect(hintFor({ id: 'src/views/NewPage.vue', isNew: true })).toMatch(/static import/)
    expect(hintFor({ id: 'node_modules/x/index.js', isNew: true })).toMatch(/manualChunks/)
    expect(hintFor({ id: 'src/main.js', isNew: false })).toBeNull()
    expect(hintFor({ id: 'virtual:icon-subset-workflows', isNew: true })).toBeNull()
  })

  it('over budget: the report gives total, budget, +kB lines with hints, the usual causes and every module', () => {
    const modules = firstLoadModules(MODULES, ['assets/index-1.js', 'assets/vue-core-2.js'])
    const comparison = compareToBaseline(modules.rows, BASELINE)
    const text = formatReport({ report: report(200.39), modules, baseline: BASELINE, comparison }).join('\n')
    expect(text).toContain('First-load JS: 200.39 kB gzip of 200 kB budget -- OVER by 0.39 kB')
    expect(text).toContain('change +0.89 kB')
    expect(text).toMatch(/\+3\.00 kB {2}src\/views\/NewPage\.vue {2}\(new\)/)
    expect(text).toMatch(/\+1\.00 kB {2}virtual:icon-subset\n\s+hint: icons/)
    expect(text).toContain('Usual causes:')
    expect(text).toContain('First-load modules, largest first (5;')
    expect(text).toMatch(/35\.00 +90\.00 {2}node_modules\/vue\/dist\/vue\.js {2}\[assets\/vue-core-2\.js\]/)
    const md = formatMarkdown({ report: report(200.39), modules, baseline: BASELINE, comparison })
    expect(md).toContain('OVER BUDGET')
    expect(md).toContain('| +3.00 | `src/views/NewPage.vue` (new) |')
  })

  it('under budget: an info table, no causes; says when the module list or baseline is missing', () => {
    const modules = firstLoadModules(MODULES, ['assets/index-1.js'])
    const ok = formatReport({ report: report(150), modules, baseline: null, comparison: null }).join('\n')
    expect(ok).toContain('-- 50.00 kB left')
    expect(ok).toContain('Baseline: none')
    expect(ok).not.toContain('Usual causes')
    expect(formatReport({ report: report(150), modules: null, baseline: BASELINE, comparison: null }).join('\n'))
      .toContain('Module list: not found')
  })
})
