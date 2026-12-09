// Which modules make up the first-load JS, written at every app build (bundle budget report, 2026-12-09).
//
// scripts/check-bundle-size.mjs fails a build whose first-load JS (the entry script + its modulepreloads) is over
// 200 kB gzip. To say WHAT grew it needs the modules inside those chunks. This plugin writes them, per chunk, to
// dist-report/bundle-modules.json during the build itself, so CI and the pre-push hook get the list without a second
// build and without the visualizer (ANALYZE=1 is ~a gzip AND a brotli pass over every module of every chunk; this is
// one gzip pass over the first-load modules only).
//
// dist-report/, not dist/: dist is what the image serves, and a list of source paths has no business on aadml.com.
//
// Sizes per module are its rendered code alone, BEFORE minification (Vite minifies the whole chunk afterwards), raw
// and gzip level 9. They rank modules and show what grew between two builds; they do not add up to the chunk's size.
import { gzipSync } from 'node:zlib'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

// A stable, machine-independent module id: the path below the project root with forward slashes, node_modules
// paths from their package on, a virtual module without Rollup's \0 marker.
export function normalizeModuleId(id, root) {
  let out = id.replace(/^\0/, '').split('\\').join('/')
  const nm = out.lastIndexOf('/node_modules/')
  if (nm >= 0) return out.slice(nm + 1)
  const r = root.split('\\').join('/').replace(/\/+$/, '') + '/'
  if (out.toLowerCase().startsWith(r.toLowerCase())) out = out.slice(r.length)
  return out
}

// The chunks an entry loads before anything lazy: the entry chunks and, recursively, their static imports. This is
// the set Vite writes a <link rel="modulepreload"> for.
export function firstLoadChunks(bundle) {
  const seen = new Set()
  const visit = (fileName) => {
    const chunk = bundle[fileName]
    if (!chunk || chunk.type !== 'chunk' || seen.has(fileName)) return
    seen.add(fileName)
    for (const imp of chunk.imports || []) visit(imp)
  }
  for (const [fileName, chunk] of Object.entries(bundle)) {
    if (chunk.type === 'chunk' && chunk.isEntry) visit(fileName)
  }
  return [...seen]
}

export function describeFirstLoad(bundle, root) {
  const chunks = {}
  for (const fileName of firstLoadChunks(bundle)) {
    const modules = []
    for (const [id, m] of Object.entries(bundle[fileName].modules || {})) {
      const code = m.code || ''
      if (!code) continue // tree-shaken away entirely
      modules.push({ id: normalizeModuleId(id, root), raw: Buffer.byteLength(code), gzip: gzipSync(code, { level: 9 }).length })
    }
    modules.sort((a, b) => b.gzip - a.gzip || a.id.localeCompare(b.id))
    chunks[fileName] = { isEntry: !!bundle[fileName].isEntry, modules }
  }
  return {
    version: 1,
    note: 'per-module sizes are the module code alone before minification; for ranking and comparing only',
    chunks,
  }
}

export default function bundleModules({ root, outFile = 'dist-report/bundle-modules.json' }) {
  let skip = false
  return {
    name: 'aadml-bundle-modules',
    apply: 'build',
    enforce: 'post',
    // The prerender's server build (scripts/prerender.mjs) is not what the browser loads.
    configResolved(config) { skip = !!config.build.ssr },
    // A failed build must not leave the previous build's list behind (the check also matches chunk names).
    buildStart() { if (!skip) rmSync(path.resolve(root, outFile), { force: true }) },
    generateBundle(_options, bundle) {
      if (skip) return
      const file = path.resolve(root, outFile)
      mkdirSync(path.dirname(file), { recursive: true })
      writeFileSync(file, JSON.stringify(describeFirstLoad(bundle, root)) + '\n')
    },
  }
}
