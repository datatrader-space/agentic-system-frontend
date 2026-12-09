// Pre-push first-load JS budget: builds THE COMMIT BEING PUSHED to main and refuses the push when its first-load JS
// is over budget (scripts/check-bundle-size.mjs, the same check CI's "Bundle budget and Lighthouse" job runs).
//
// Run by .githooks/pre-push (enable per clone: git config core.hooksPath .githooks). Git gives the hook one line per
// ref on stdin: "<local ref> <local sha> <remote ref> <remote sha>".
//
// Why a temporary checkout: people and agents push with `git push origin <sha>:refs/heads/main` from a shared
// checkout whose working tree is NOT that commit, so building the working tree would check the wrong code. The pushed
// commit is checked out into <repo>/.prepush-build/<sha>-<pid> (a detached `git worktree`, gitignored) and built there.
//
// Dependencies: the temporary checkout lives INSIDE the repository folder, so Node's module resolution walks up from
// it and finds the repository's own node_modules. No junction or symlink is made (a junction inside a worktree is
// what `git worktree remove` follows on Windows, deleting the shared node_modules). When the pushed commit's
// package-lock.json differs from what that node_modules was installed from (node_modules/.package-lock.json), the
// pushed commit gets its own `npm ci --prefer-offline` in the temporary checkout instead.
//
// Fails closed for a push to main: if the checkout, install or build cannot run, the push is refused with the reason.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ZERO_SHA = /^0+$/
export const MAIN_REF = 'refs/heads/main'

// Paths whose change can change the first-load JS.
export const BUILD_PATHS = /^(src\/|scripts\/|package\.json$|package-lock\.json$|vite\.config\.[^/]+$|index\.html$)/

export function parsePushLines(text) {
  return String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((line) => {
    const [localRef, localSha, remoteRef, remoteSha] = line.split(/\s+/)
    return { localRef, localSha, remoteRef, remoteSha }
  }).filter((u) => u.localSha && u.remoteRef)
}

// A push that updates main (not one that deletes it).
export function pushesMain(update) {
  return update.remoteRef === MAIN_REF && !ZERO_SHA.test(update.localSha)
}

export function touchesBuild(paths) {
  return paths.some((p) => BUILD_PATHS.test(p.replace(/\\/g, '/')))
}

// The paths the push changes on main, or null when that cannot be known (a new branch, or a remote commit this
// clone has not fetched): then the commit is checked, never skipped.
export function changedPaths(update, git = runGit) {
  if (ZERO_SHA.test(update.remoteSha || '0')) return null
  if (git(['cat-file', '-e', `${update.remoteSha}^{commit}`]).status !== 0) return null
  const r = git(['diff', '--name-only', update.remoteSha, update.localSha])
  if (r.status !== 0) return null
  return r.stdout.split(/\r?\n/).filter(Boolean)
}

// Does the installed node_modules (npm's hidden lockfile) match the pushed package-lock.json? Platform-specific
// optional packages (another OS's esbuild, rollup) are in the lockfile but never installed: they may be missing.
export function lockMatches(pushedLock, installedLock) {
  if (!pushedLock || !installedLock || !pushedLock.packages || !installedLock.packages) return false
  const want = pushedLock.packages
  const have = installedLock.packages
  for (const [key, entry] of Object.entries(want)) {
    if (key === '') continue
    const got = have[key]
    if (!got) { if (entry.optional) continue; return false }
    if (got.version !== entry.version) return false
  }
  for (const key of Object.keys(have)) {
    if (key !== '' && !want[key]) return false
  }
  return true
}

function runGit(args, opts = {}) {
  const r = spawnSync('git', args, { encoding: 'utf8', ...opts })
  return { status: r.status ?? 1, stdout: r.stdout || '', stderr: r.stderr || '' }
}

function run(cmd, args, opts) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts })
  if (r.error) return { status: 1, error: r.error }
  return { status: r.status ?? 1 }
}

// vite's CLI, found the way Node would resolve it from `dir`: its own node_modules, then each parent's.
function findUp(dir, rel) {
  let d = path.resolve(dir)
  for (;;) {
    const p = path.join(d, rel)
    if (existsSync(p)) return p
    const up = path.dirname(d)
    if (up === d) return null
    d = up
  }
}

const readJson = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null } }

function npmEnv() {
  const env = { ...process.env, npm_config_audit: 'false', npm_config_fund: 'false' }
  // The private chat packages (.npmrc reads AADML_PACKAGES_TOKEN). Taken from the GitHub CLI when not set; never printed.
  if (!env.AADML_PACKAGES_TOKEN) {
    const gh = spawnSync('gh', ['auth', 'token'], { encoding: 'utf8' })
    if (gh.status === 0 && gh.stdout.trim()) env.AADML_PACKAGES_TOKEN = gh.stdout.trim()
  }
  return env
}

// Build `sha` in a temporary checkout and run the budget check there. Returns { ok, reason }.
export function checkCommit(sha, { repoRoot, log = console.error } = {}) {
  const started = Date.now()
  const base = path.join(repoRoot, '.prepush-build')
  const dir = path.join(base, `${sha.slice(0, 12)}-${process.pid}`)
  mkdirSync(base, { recursive: true })
  const add = runGit(['worktree', 'add', '--detach', '--quiet', dir, sha], { cwd: repoRoot })
  if (add.status !== 0) return { ok: false, reason: `could not check out ${sha}: ${add.stderr.trim()}` }
  try {
    const pushedLock = readJson(path.join(dir, 'package-lock.json'))
    const installedLock = readJson(path.join(repoRoot, 'node_modules', '.package-lock.json'))
    let deps = 'the repository\'s node_modules (lockfile matches)'
    if (!lockMatches(pushedLock, installedLock)) {
      deps = 'its own npm ci --prefer-offline (the pushed lockfile differs from the installed node_modules)'
      log(`pre-push: installing the pushed commit's dependencies (${deps})`)
      const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
      const ci = run(npm, ['ci', '--prefer-offline', '--no-audit', '--no-fund'], { cwd: dir, env: npmEnv(), shell: process.platform === 'win32' })
      if (ci.status !== 0) return { ok: false, reason: `npm ci failed in the temporary checkout (exit ${ci.status})` }
    }
    const vite = findUp(dir, path.join('node_modules', 'vite', 'bin', 'vite.js'))
    if (!vite) return { ok: false, reason: 'vite is not installed (run npm ci in the repository first)' }
    log(`pre-push: building ${sha.slice(0, 12)} in ${path.relative(repoRoot, dir)} with ${deps}`)
    const env = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --max-old-space-size=4096`.trim() }
    delete env.ANALYZE
    const build = run(process.execPath, [vite, 'build', '--logLevel', 'warn'], { cwd: dir, env })
    if (build.status !== 0) return { ok: false, reason: `the pushed commit does not build (vite exit ${build.status}); CI would fail too` }
    // The pushed commit's own check (the one CI runs), with its own committed baseline.
    const check = path.join(dir, 'scripts', 'check-bundle-size.mjs')
    if (!existsSync(check)) return { ok: false, reason: 'the pushed commit has no scripts/check-bundle-size.mjs' }
    const res = run(process.execPath, [check], { cwd: dir })
    const secs = ((Date.now() - started) / 1000).toFixed(0)
    if (res.status !== 0) return { ok: false, reason: `first-load JS over budget (report above); checked in ${secs} s` }
    log(`pre-push: ${sha.slice(0, 12)} is within the first-load budget (checked in ${secs} s)`)
    return { ok: true }
  } finally {
    // node_modules first, with Node's rm (it unlinks a link instead of following it), then the worktree itself.
    try { rmSync(path.join(dir, 'node_modules'), { recursive: true, force: true }) } catch { /* removed below */ }
    const rm = runGit(['worktree', 'remove', '--force', dir], { cwd: repoRoot })
    if (rm.status !== 0) { try { rmSync(dir, { recursive: true, force: true }) } catch { /* reported by prune */ } }
    runGit(['worktree', 'prune'], { cwd: repoRoot })
  }
}

export function main(stdinText, { repoRoot, log = console.error, git = runGit, check = checkCommit } = {}) {
  const updates = parsePushLines(stdinText).filter(pushesMain)
  if (!updates.length) return 0
  for (const u of updates) {
    const paths = changedPaths(u, git)
    if (paths && !touchesBuild(paths)) {
      log(`pre-push: ${u.localSha.slice(0, 12)} -> main changes nothing the build reads; bundle check skipped`)
      continue
    }
    log(`pre-push: checking the first-load JS budget of ${u.localSha.slice(0, 12)} (the commit being pushed to main)`)
    const res = check(u.localSha, { repoRoot, log })
    if (!res.ok) {
      log(`pre-push: REFUSED push of ${u.localSha.slice(0, 12)} to main: ${res.reason}`)
      return 1
    }
  }
  return 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const top = runGit(['rev-parse', '--show-toplevel'])
  if (top.status !== 0) {
    console.error('pre-push: not inside a git checkout; refusing (bundle check could not run)')
    process.exit(1)
  }
  const input = readFileSync(0, 'utf8')
  process.exit(main(input, { repoRoot: top.stdout.trim() }))
}
