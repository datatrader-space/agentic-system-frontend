// The source files one component is built from: it and every file it imports, followed through relative and `@/`
// imports (packages are left out). The Training Data build gives this list to Tailwind as the content of AADML's
// embedded chat (ADM-1419), so the classes generated there are exactly the classes the chat's own files use, and the
// list follows the chat as its files change.
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g
const EXTENSIONS = ['', '.js', '.vue', '.ts', '/index.js']

function resolve(from, spec, srcDir) {
  let base
  if (spec.startsWith('@/')) base = path.join(srcDir, spec.slice(2))
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(from), spec)
  else return null
  for (const ext of EXTENSIONS) {
    const file = base + ext
    if (existsSync(file) && statSync(file).isFile()) return file
  }
  return null
}

// entry: the component's file; srcDir: what `@/` stands for. Returns the .vue/.js/.ts files, as forward-slash paths
// (the form Tailwind's content globbing reads on Windows too).
export function moduleFiles(entry, srcDir) {
  const seen = new Set()
  const stack = [path.resolve(entry)]
  while (stack.length) {
    const file = stack.pop()
    if (seen.has(file)) continue
    seen.add(file)
    if (!/\.(vue|js|ts)$/.test(file)) continue
    for (const m of readFileSync(file, 'utf8').matchAll(IMPORT)) {
      const next = resolve(file, m[1], srcDir)
      if (next) stack.push(next)
    }
  }
  return [...seen].filter((f) => /\.(vue|js|ts)$/.test(f)).map((f) => f.split(path.sep).join('/')).sort()
}
