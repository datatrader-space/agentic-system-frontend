// Bundle-size budget (page-speed plan Phase 6, ADM-1079; report: Phase 0, ADM-1072).
//
//   node scripts/check-bundle-size.mjs [--dist dist] [--budget-kb 200] [--json dist-report/bundle-size.json]
//        [--modules dist-report/bundle-modules.json] [--baseline scripts/bundle-baseline.json] [--summary FILE]
//        [--write-baseline scripts/bundle-baseline.json]
//
// "Entry JS" is what the app's shell makes the browser fetch before any lazy route runs: the
// <script type="module" src> plus every <link rel="modulepreload">. Vite writes one modulepreload per
// chunk in the entry's static import graph, so their sum is the first-load JS. It is measured gzipped
// (zlib level 9; nginx serves level 5, so production bytes are a little larger), in kB of 1000 bytes,
// the unit `vite build` prints. Over the budget the script exits 1, which fails the CI build.
// CSS is reported (the entry's stylesheets and all CSS in the build) but not budgeted.
//
// WHAT TO FIX (2026-12-09). Every build writes the first-load chunks' modules to dist-report/bundle-modules.json
// (scripts/vite-bundle-modules.js). The check prints them largest first, and the modules that grew against the
// committed baseline (scripts/bundle-baseline.json) with a hint for the usual causes. `npm run bundle:baseline`
// rebuilds and rewrites the baseline: run it when a first-load change is deliberate, and commit the file. The module
// report never changes the exit code: over the budget is exit 1 with or without it.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const DEFAULT_BUDGET_KB = 200
export const DEFAULT_MODULES = 'dist-report/bundle-modules.json'
export const DEFAULT_BASELINE = 'scripts/bundle-baseline.json'

const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))
  return m ? (m[1] ?? m[2] ?? m[3]) : null
}

// The files index.html loads up front, in document order, as paths relative to the dist root.
// External URLs (another origin) are not part of this build and are skipped.
export function parseEntryAssets(html, base = '/') {
  const scripts = []
  const modulepreloads = []
  const stylesheets = []
  const local = (url) => {
    if (!url || /^([a-z][a-z0-9+.-]*:)?\/\//i.test(url) || url.startsWith('data:')) return null
    let p = url.split(/[?#]/)[0]
    if (base !== '/' && p.startsWith(base)) p = p.slice(base.length)
    return p.replace(/^\.?\//, '')
  }
  for (const [tag] of html.matchAll(/<script\b[^>]*>/gi)) {
    if ((attr(tag, 'type') || '').toLowerCase() !== 'module') continue
    const p = local(attr(tag, 'src'))
    if (p) scripts.push(p)
  }
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = (attr(tag, 'rel') || '').toLowerCase().split(/\s+/)
    const p = local(attr(tag, 'href'))
    if (!p) continue
    if (rel.includes('modulepreload')) modulepreloads.push(p)
    else if (rel.includes('stylesheet')) stylesheets.push(p)
  }
  return { scripts, modulepreloads, stylesheets }
}

const sizeOf = (file) => {
  const buf = readFileSync(file)
  return { raw: buf.length, gzip: gzipSync(buf, { level: 9 }).length }
}

const walk = (dir) => readdirSync(dir).flatMap((name) => {
  const full = path.join(dir, name)
  return statSync(full).isDirectory() ? walk(full) : [full]
})

const kb = (bytes) => Math.round(bytes / 10) / 100

// The shell: dist/app.html once scripts/prerender.mjs has run (index.html is then the prerendered home page, whose
// extra stylesheets belong to that page), else dist/index.html as Vite wrote it. Both load the same entry JS.
export function shellFile(distDir) {
  return existsSync(path.join(distDir, 'app.html')) ? 'app.html' : 'index.html'
}

export function measure(distDir, { budgetKb = DEFAULT_BUDGET_KB, base = '/' } = {}) {
  const shell = shellFile(distDir)
  const html = readFileSync(path.join(distDir, shell), 'utf8')
  const entry = parseEntryAssets(html, base)
  const row = (kind) => (file) => ({ file, kind, ...sizeOf(path.join(distDir, file)) })
  // A chunk named twice (script AND modulepreload) is downloaded once, so it is counted once.
  const jsFiles = [...new Set([...entry.scripts, ...entry.modulepreloads])]
  const entryJs = jsFiles.map((f) => row(entry.scripts.includes(f) ? 'script' : 'modulepreload')(f))
  const entryCss = entry.stylesheets.map(row('stylesheet'))
  const sum = (rows, k) => rows.reduce((n, r) => n + r[k], 0)

  // Every stylesheet in the build, lazy routes and the Training Data page included.
  const allCss = walk(distDir).filter((f) => f.endsWith('.css'))
    .map((f) => ({ file: path.relative(distDir, f).split(path.sep).join('/'), ...sizeOf(f) }))

  const entryJsGzip = sum(entryJs, 'gzip')
  return {
    unit: 'kB = 1000 bytes; gzip = zlib level 9',
    shell,
    budget_kb_gzip: budgetKb,
    entry_js: { files: entryJs, raw_kb: kb(sum(entryJs, 'raw')), gzip_kb: kb(entryJsGzip) },
    entry_css: { files: entryCss, raw_kb: kb(sum(entryCss, 'raw')), gzip_kb: kb(sum(entryCss, 'gzip')) },
    total_css: { count: allCss.length, raw_kb: kb(sum(allCss, 'raw')), gzip_kb: kb(sum(allCss, 'gzip')) },
    over_budget: entryJsGzip > budgetKb * 1000,
  }
}

// ---- What is inside the first-load JS ------------------------------------------------------------------------------

// The modules of the measured first-load files, from the list the build wrote. A file the list does not have (an
// older list, or a build without the plugin) is named in `missing`, so the report says it is incomplete.
export function firstLoadModules(modulesJson, files) {
  const rows = []
  const missing = []
  for (const file of files) {
    const chunk = modulesJson && modulesJson.chunks && modulesJson.chunks[file]
    if (!chunk) { missing.push(file); continue }
    for (const m of chunk.modules) rows.push({ id: m.id, chunk: file, raw: m.raw, gzip: m.gzip })
  }
  rows.sort((a, b) => b.gzip - a.gzip || a.id.localeCompare(b.id))
  return { rows, missing }
}

// The baseline: the first-load total and every first-load module's size, keyed by module id (chunk file names carry
// a content hash, so they are not keys).
export function makeBaseline(report, rows) {
  const modules = {}
  for (const r of [...rows].sort((a, b) => a.id.localeCompare(b.id))) {
    const m = modules[r.id] || (modules[r.id] = { raw: 0, gzip: 0 })
    m.raw += r.raw
    m.gzip += r.gzip
  }
  return {
    note: 'First-load JS baseline for scripts/check-bundle-size.mjs. Refresh deliberately: npm run bundle:baseline',
    budget_kb_gzip: report.budget_kb_gzip,
    entry_js_gzip_kb: report.entry_js.gzip_kb,
    entry_js_raw_kb: report.entry_js.raw_kb,
    module_sizes: 'module code alone before minification, bytes; gzip level 9',
    modules,
  }
}

// What changed against the baseline, per module: grew (including new modules), shrank (including removed ones).
export function compareToBaseline(rows, baseline) {
  const now = makeBaseline({ entry_js: {} }, rows).modules
  const before = (baseline && baseline.modules) || {}
  const grew = []
  const shrank = []
  for (const id of new Set([...Object.keys(now), ...Object.keys(before)])) {
    const a = before[id]
    const b = now[id]
    const delta = { id, isNew: !a, removed: !b, gzip: (b ? b.gzip : 0) - (a ? a.gzip : 0), raw: (b ? b.raw : 0) - (a ? a.raw : 0),
      before_gzip: a ? a.gzip : 0, after_gzip: b ? b.gzip : 0 }
    if (delta.gzip > 0 || (delta.gzip === 0 && delta.raw > 0)) grew.push(delta)
    else if (delta.gzip < 0 || delta.raw < 0) shrank.push(delta)
  }
  grew.sort((x, y) => y.gzip - x.gzip || y.raw - x.raw || x.id.localeCompare(y.id))
  shrank.sort((x, y) => x.gzip - y.gzip || x.raw - y.raw || x.id.localeCompare(y.id))
  return { grew, shrank }
}

// The usual causes, matched to a module that grew. Returns null when none of them fits.
export function hintFor(delta) {
  const id = delta.id
  if (/^virtual:icon-subset$/.test(id)) {
    return 'icons: an icon named only by one feature goes in that feature\'s icon module ' +
      '(scripts/vite-icon-subset.js, e.g. WORKFLOW_SCOPE -> virtual:icon-subset-workflows), not the entry set'
  }
  if (id === 'src/services/api.js') {
    return 'src/services/api.js grew: a function used by one page belongs in a module that page imports lazily'
  }
  if (delta.isNew && id.startsWith('src/')) {
    return 'new on the first load: a static import from an entry file (main.js, App.vue, router, a store or ' +
      'a layout) pulled it in; import it lazily (() => import(...)) where it is used'
  }
  if (delta.isNew && id.startsWith('node_modules/')) {
    return 'a library new on the first load: import it lazily, or give it its own chunk (vite.config.js manualChunks)'
  }
  return null
}

export const GENERAL_HINTS = [
  'An icon named only by one feature -> put it in that feature\'s icon module (scripts/vite-icon-subset.js).',
  'A static import of a feature module from an entry file (main.js, App.vue, router, stores, layouts) -> make it lazy.',
  'A new function in src/services/api.js used by one page -> move it to a module that page loads lazily.',
]

const kbs = (bytes) => (bytes / 1000).toFixed(2)
const signed = (bytes) => `${bytes >= 0 ? '+' : '-'}${kbs(Math.abs(bytes))}`

// The report lines (plain text). `info` is { report, modules: {rows, missing} | null, baseline, comparison }.
export function formatReport({ report, modules, baseline, comparison }) {
  const out = []
  const total = report.entry_js.gzip_kb
  const over = report.over_budget
  out.push(`First-load JS: ${total} kB gzip of ${report.budget_kb_gzip} kB budget` +
    (over ? ` -- OVER by ${(total - report.budget_kb_gzip).toFixed(2)} kB` : ` -- ${(report.budget_kb_gzip - total).toFixed(2)} kB left`))
  if (baseline && typeof baseline.entry_js_gzip_kb === 'number') {
    out.push(`Baseline (scripts/bundle-baseline.json): ${baseline.entry_js_gzip_kb} kB gzip; ` +
      `change ${signed(Math.round((total - baseline.entry_js_gzip_kb) * 1000))} kB`)
  } else {
    out.push('Baseline: none (npm run bundle:baseline writes scripts/bundle-baseline.json)')
  }
  if (!modules) {
    out.push('Module list: not found (dist-report/bundle-modules.json is written by every `vite build` of this app; ' +
      'the build that made dist did not write it)')
    return out
  }
  if (modules.missing.length) {
    out.push(`Module list is incomplete: it has no entry for ${modules.missing.join(', ')} ` +
      '(it was written by a different build than dist)')
  }
  if (comparison) {
    out.push('')
    out.push(`Grew since the baseline (${comparison.grew.length} module(s); kB gzip of the module alone, before minification):`)
    if (!comparison.grew.length) out.push('  (nothing)')
    for (const d of comparison.grew) {
      const hint = hintFor(d)
      out.push(`  ${signed(d.gzip).padStart(8)} kB  ${d.id}${d.isNew ? '  (new)' : ''}${hint ? `\n             hint: ${hint}` : ''}`)
    }
    if (comparison.shrank.length) {
      out.push(`Shrank or left the first load: ${comparison.shrank.length} module(s), ` +
        `${signed(comparison.shrank.reduce((n, d) => n + d.gzip, 0))} kB in all`)
    }
  }
  if (over) {
    out.push('')
    out.push('Usual causes:')
    for (const h of GENERAL_HINTS) out.push(`  - ${h}`)
  }
  out.push('')
  out.push(`First-load modules, largest first (${modules.rows.length}; kB gzip / kB raw of the module alone, before minification):`)
  for (const r of modules.rows) {
    out.push(`  ${kbs(r.gzip).padStart(8)}  ${kbs(r.raw).padStart(9)}  ${r.id}  [${r.chunk}]`)
  }
  return out
}

// The same, for the GitHub step summary.
export function formatMarkdown({ report, modules, baseline, comparison }) {
  const out = []
  const total = report.entry_js.gzip_kb
  out.push(`### First-load JS: ${total} kB gzip / ${report.budget_kb_gzip} kB budget ${report.over_budget ? '-- OVER BUDGET' : '-- within budget'}`)
  out.push('')
  if (baseline && typeof baseline.entry_js_gzip_kb === 'number') {
    out.push(`Baseline ${baseline.entry_js_gzip_kb} kB; change ${signed(Math.round((total - baseline.entry_js_gzip_kb) * 1000))} kB.`)
    out.push('')
  }
  if (comparison && comparison.grew.length) {
    out.push('| Grew (kB gzip) | Module | Hint |')
    out.push('|---:|---|---|')
    for (const d of comparison.grew) {
      out.push(`| ${signed(d.gzip)} | \`${d.id}\`${d.isNew ? ' (new)' : ''} | ${hintFor(d) || ''} |`)
    }
    out.push('')
  } else if (comparison) {
    out.push('No module grew since the baseline.')
    out.push('')
  }
  if (report.over_budget) {
    out.push('**Usual causes:**')
    for (const h of GENERAL_HINTS) out.push(`- ${h}`)
    out.push('')
  }
  if (modules) {
    out.push(`<details><summary>First-load modules, largest first (${modules.rows.length})</summary>`)
    out.push('')
    out.push('| kB gzip | kB raw | Module | Chunk |')
    out.push('|---:|---:|---|---|')
    for (const r of modules.rows) out.push(`| ${kbs(r.gzip)} | ${kbs(r.raw)} | \`${r.id}\` | ${r.chunk} |`)
    out.push('')
    out.push('</details>')
  } else {
    out.push('Module list not found (dist-report/bundle-modules.json).')
  }
  out.push('')
  out.push('Sizes per module are its code alone before minification (gzip level 9): for ranking and comparing.')
  return out.join('\n') + '\n'
}

const readJson = (file) => {
  if (!file || !existsSync(file)) return null
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch (e) {
    console.warn(`!! could not read ${file}: ${e.message}`)
    return null
  }
}

function args(argv) {
  const out = { dist: 'dist', budgetKb: DEFAULT_BUDGET_KB, json: null, modules: DEFAULT_MODULES,
    baseline: DEFAULT_BASELINE, summary: null, writeBaseline: null }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dist') out.dist = argv[++i]
    else if (argv[i] === '--budget-kb') out.budgetKb = Number(argv[++i])
    else if (argv[i] === '--json') out.json = argv[++i]
    else if (argv[i] === '--modules') out.modules = argv[++i]
    else if (argv[i] === '--baseline') out.baseline = argv[++i]
    else if (argv[i] === '--summary') out.summary = argv[++i]
    else if (argv[i] === '--write-baseline') out.writeBaseline = argv[++i]
    else throw new Error(`unknown argument: ${argv[i]}`)
  }
  if (!(out.budgetKb > 0)) throw new Error('--budget-kb must be a positive number')
  return out
}

function main() {
  const opts = args(process.argv.slice(2))
  const report = measure(opts.dist, { budgetKb: opts.budgetKb })
  const line = (r) => `  ${String(kb(r.gzip)).padStart(8)} kB gz  ${String(kb(r.raw)).padStart(9)} kB  ${r.kind.padEnd(13)} ${r.file}`
  console.log(`Entry JS (${report.shell} script + modulepreloads):`)
  report.entry_js.files.forEach((r) => console.log(line(r)))
  console.log(`  total ${report.entry_js.gzip_kb} kB gzip (${report.entry_js.raw_kb} kB raw); budget ${opts.budgetKb} kB gzip`)
  console.log(`Entry CSS: ${report.entry_css.gzip_kb} kB gzip (${report.entry_css.raw_kb} kB raw), ${report.entry_css.files.length} file(s)`)
  console.log(`All CSS in the build: ${report.total_css.gzip_kb} kB gzip (${report.total_css.raw_kb} kB raw), ${report.total_css.count} file(s)`)
  if (opts.json) {
    mkdirSync(path.dirname(path.resolve(opts.json)), { recursive: true })
    writeFileSync(opts.json, JSON.stringify(report, null, 2) + '\n')
  }

  // What is inside it. Informational: it never changes the exit code below.
  const modulesJson = readJson(opts.modules)
  const modules = modulesJson ? firstLoadModules(modulesJson, report.entry_js.files.map((f) => f.file)) : null
  if (opts.writeBaseline) {
    if (!modules || modules.missing.length) {
      console.error(`!! cannot write the baseline: ${opts.modules} is missing or does not match ${opts.dist}`)
      process.exit(1)
    }
    mkdirSync(path.dirname(path.resolve(opts.writeBaseline)), { recursive: true })
    writeFileSync(opts.writeBaseline, JSON.stringify(makeBaseline(report, modules.rows), null, 2) + '\n')
    console.log(`Wrote ${opts.writeBaseline}: ${report.entry_js.gzip_kb} kB gzip, ${modules.rows.length} modules`)
  }
  const baseline = opts.writeBaseline ? null : readJson(opts.baseline)
  const comparison = modules && baseline ? compareToBaseline(modules.rows, baseline) : null
  const info = { report, modules, baseline, comparison }
  const lines = formatReport(info)
  const print = report.over_budget ? console.error : console.log
  console.log('')
  lines.forEach((l) => print(l))
  if (opts.summary) {
    try { writeFileSync(opts.summary, formatMarkdown(info), { flag: 'a' }) } catch (e) {
      console.warn(`!! could not write the summary to ${opts.summary}: ${e.message}`)
    }
  }
  if (report.entry_js.files.length === 0) {
    console.error(`!! no entry script found in ${report.shell}: the parser and the build disagree`)
    process.exit(1)
  }
  if (report.over_budget) {
    console.error(`!! entry JS is ${report.entry_js.gzip_kb} kB gzip, over the ${opts.budgetKb} kB budget`)
    process.exit(1)
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
