// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'

vi.mock('./api', () => ({ default: { reportClientError: vi.fn(() => Promise.resolve({ data: { filed: true } })) } }))

import {
  buildPayload, createCrashReporter, installCrashReporter, routePattern, signatureOf,
  LIMITS, MAX_BODY_BYTES, MAX_REPORTS_PER_PAGE, DEDUPE_MS,
} from './crashReporter'

const flush = () => new Promise((r) => setTimeout(r, 0))
const routerAt = (records) => ({ currentRoute: { value: { fullPath: '/dashboard/workflow-builder/20f3a6c5?x=secret', matched: records } } })

function boom(message = 'x is undefined') {
  const e = new TypeError(message)
  e.stack = `TypeError: ${message}\n    at render (https://aadml.com/assets/index-abc.js:1:200)\n    at go (https://aadml.com/assets/index-abc.js:2:10)`
  return e
}

describe('buildPayload', () => {
  it('sends name, message, stack, source and the route pattern, and nothing else', () => {
    const body = buildPayload(boom(), 'vue', { route: '/dashboard/workflow-builder/:id' })
    expect(Object.keys(body).sort()).toEqual(['message', 'name', 'route', 'source', 'stack'])
    expect(body).toMatchObject({ name: 'TypeError', message: 'x is undefined', source: 'vue', route: '/dashboard/workflow-builder/:id' })
    expect(body.stack).toContain('index-abc.js')
  })

  it('adds app_version only when there is one', () => {
    expect(buildPayload(boom(), 'window', { appVersion: 'abc123' }).app_version).toBe('abc123')
    expect('app_version' in buildPayload(boom(), 'window')).toBe(false)
  })

  it('cuts each field to the server limits and keeps the body under 32 KB, even in multi-byte text', () => {
    const e = new Error('m'.repeat(5000))
    e.name = 'N'.repeat(500)
    e.stack = 'ж'.repeat(20000)
    const body = buildPayload(e, 'window', { route: '/r'.repeat(300) })
    expect(body.name.length).toBeLessThanOrEqual(LIMITS.name)
    expect(body.message.length).toBeLessThanOrEqual(LIMITS.message)
    expect(body.stack.length).toBeLessThanOrEqual(LIMITS.stack)
    expect(body.route.length).toBeLessThanOrEqual(LIMITS.route)
    expect(new TextEncoder().encode(JSON.stringify(body)).length).toBeLessThanOrEqual(MAX_BODY_BYTES)
  })

  it('never serialises an object that is not an Error (it could be form data)', () => {
    const body = buildPayload({ password: 'hunter2', card: '4242' }, 'unhandledrejection')
    expect(JSON.stringify(body)).not.toContain('hunter2')
    expect(body.name).toBe('UnhandledRejection')
    expect(body.message).toBe('Non-error value of type object')
  })
})

describe('routePattern', () => {
  it('is the matched record path, never the URL with its ids or query', () => {
    const router = routerAt([{ path: '/dashboard' }, { path: '/dashboard/workflow-builder/:id' }])
    expect(routePattern(router)).toBe('/dashboard/workflow-builder/:id')
  })
  it('is empty when nothing matched', () => {
    expect(routePattern(routerAt([]))).toBe('')
    expect(routePattern(null)).toBe('')
  })
})

describe('createCrashReporter', () => {
  it('sends nothing when the person is not signed in', async () => {
    const send = vi.fn(() => Promise.resolve())
    const r = createCrashReporter({ send, isSignedIn: () => false })
    expect(r.report(boom(), 'window')).toBe(false)
    await flush()
    expect(send).not.toHaveBeenCalled()
  })

  it('sends the same error once per 60 s, and again after', async () => {
    let t = 1000
    const send = vi.fn(() => Promise.resolve())
    const r = createCrashReporter({ send, isSignedIn: () => true, getRoute: () => '/a/:id', now: () => t })
    expect(r.report(boom(), 'window')).toBe(true)
    expect(r.report(boom(), 'window')).toBe(false)
    expect(r.report(boom('another'), 'window')).toBe(true)
    t += DEDUPE_MS + 1
    expect(r.report(boom(), 'window')).toBe(true)
    await flush()
    expect(send).toHaveBeenCalledTimes(3)
  })

  it('sends at most 20 reports per page load', async () => {
    const send = vi.fn(() => Promise.resolve())
    const r = createCrashReporter({ send, isSignedIn: () => true })
    for (let i = 0; i < 30; i++) r.report(boom(`error ${i}`), 'vue')
    await flush()
    expect(send).toHaveBeenCalledTimes(MAX_REPORTS_PER_PAGE)
    expect(r.count).toBe(MAX_REPORTS_PER_PAGE)
  })

  it('never reports its own failure and never throws', async () => {
    const send = vi.fn(() => Promise.reject(new Error('429')))
    const r = createCrashReporter({ send, isSignedIn: () => true })
    expect(r.report(boom(), 'window')).toBe(true)
    await flush()
    expect(send).toHaveBeenCalledTimes(1)
    const throwing = createCrashReporter({ send: () => { throw new Error('sync') }, isSignedIn: () => true })
    expect(() => throwing.report(boom(), 'window')).not.toThrow()
    await flush()
  })

  it('a signature ignores everything but the error, its first frame and the route', () => {
    const a = signatureOf(buildPayload(boom(), 'vue', { route: '/x' }))
    const b = signatureOf(buildPayload(boom(), 'vue', { route: '/y' }))
    expect(a).not.toBe(b)
  })
})

describe('installCrashReporter', () => {
  let remove
  afterEach(() => { if (remove) remove(); remove = null; vi.restoreAllMocks() })

  it('hooks Vue, window error and unhandledrejection, with the route pattern', async () => {
    const send = vi.fn(() => Promise.resolve())
    const app = { config: {} }
    const router = routerAt([{ path: '/dashboard/agents/:id' }])
    vi.spyOn(console, 'error').mockImplementation(() => {})
    remove = installCrashReporter(app, { router, isSignedIn: () => true, send })

    app.config.errorHandler(boom('vue one'), null, 'render')
    window.dispatchEvent(new ErrorEvent('error', { error: boom('window one'), message: 'window one' }))
    const rejection = new Event('unhandledrejection')
    rejection.reason = boom('rejection one')
    window.dispatchEvent(rejection)
    await flush()

    expect(send.mock.calls.map(([b]) => b.source)).toEqual(['vue', 'window', 'unhandledrejection'])
    for (const [b] of send.mock.calls) {
      expect(b.route).toBe('/dashboard/agents/:id')
      expect(JSON.stringify(b)).not.toContain('secret')
    }
    // Not swallowed: Vue's own console output is kept when no handler was set before.
    expect(console.error).toHaveBeenCalled()
  })

  it('chains a Vue errorHandler that was already set', async () => {
    const send = vi.fn(() => Promise.resolve())
    const previous = vi.fn()
    const app = { config: { errorHandler: previous } }
    remove = installCrashReporter(app, { router: routerAt([]), isSignedIn: () => true, send })
    const err = boom()
    app.config.errorHandler(err, 'inst', 'info')
    expect(previous).toHaveBeenCalledWith(err, 'inst', 'info')
    remove()
    remove = null
    expect(app.config.errorHandler).toBe(previous)
  })

  it('a window error with no error object (a resource or a cross-origin script) is not reported', async () => {
    const send = vi.fn(() => Promise.resolve())
    remove = installCrashReporter({ config: {} }, { router: routerAt([]), isSignedIn: () => true, send })
    window.dispatchEvent(new ErrorEvent('error', { message: 'Script error.' }))
    await flush()
    expect(send).not.toHaveBeenCalled()
  })

  it('installs once', () => {
    const app = { config: {} }
    remove = installCrashReporter(app, { router: routerAt([]), isSignedIn: () => true, send: vi.fn() })
    expect(installCrashReporter(app, { router: routerAt([]) })).toBe(remove)
  })

  it('posts through the app api when no sender is given', async () => {
    const api = (await import('./api')).default
    remove = installCrashReporter({ config: {} }, { router: routerAt([{ path: '/x/:id' }]), isSignedIn: () => true })
    remove.reporter.report(boom('through api'), 'window')
    await flush()
    expect(api.reportClientError).toHaveBeenCalledWith(expect.objectContaining({ source: 'window', route: '/x/:id' }))
  })
})
