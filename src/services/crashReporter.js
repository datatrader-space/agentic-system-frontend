// The web app reports its own crashes (ADM-1575, backend agent/view_handlers/issue_views.py client_error_report).
//
// Three global hooks, installed ONCE at app start (main.js): Vue's app.config.errorHandler, window 'error' and
// window 'unhandledrejection'. Each posts {name, message, stack, source, route, app_version?} to
// POST /api/issues/client-errors/, where the server groups it into one automatic issue per distinct failure.
//
// What is sent, and what never is:
//   - the error's name, message and stack, cut to the server's limits (a body is never over 32 KB);
//   - the route PATTERN the page matched (`/dashboard/workflow-builder/:id`), never the URL: no ids, no query;
//   - never a token, a cookie, a header or anything typed into a form (the error object is not serialised).
// Rules that keep it quiet and safe:
//   - only when the person is signed in (the endpoint needs a session, and a signed-out crash has nobody to scope);
//   - the same error (signature) once per 60 s, at most 20 reports per page load;
//   - a failure of the report itself is never reported (no loop) and never shown to the person;
//   - nothing is swallowed: the console output stays, and a Vue errorHandler already set still runs.
import api from './api'

export const LIMITS = { name: 120, message: 2000, stack: 16000, route: 200, app_version: 64 }
// The server refuses a body over 32 KB (413); stay under it with room for the JSON envelope.
export const MAX_BODY_BYTES = 30 * 1024
export const DEDUPE_MS = 60_000
export const MAX_REPORTS_PER_PAGE = 20

const cut = (value, max) => {
  const text = value == null ? '' : String(value)
  return text.length > max ? text.slice(0, max) : text
}

const byteLength = (text) => new TextEncoder().encode(text).length

/** The matched route's PATTERN (`/dashboard/agents/:id`), never the path a person sees. '' when nothing matched. */
export function routePattern(router) {
  try {
    const matched = router?.currentRoute?.value?.matched || []
    const last = matched[matched.length - 1]
    return cut(last?.path || '', LIMITS.route)
  } catch {
    return ''
  }
}

/** The report body for one error, every field within its limit and the whole body under MAX_BODY_BYTES. */
export function buildPayload(error, source, { route = '', appVersion = '' } = {}) {
  const isError = error && typeof error === 'object' && ('stack' in error || 'message' in error)
  const name = cut((isError && error.name) || (source === 'unhandledrejection' ? 'UnhandledRejection' : 'Error'),
    LIMITS.name) || 'Error'
  // A non-Error reason (a string, a number) is described by its type and, for a string, its text. An object that is
  // not an Error is never serialised: it could be a form's data or a response body.
  let message = ''
  if (isError) message = error.message
  else if (typeof error === 'string') message = error
  else if (error != null) message = `Non-error value of type ${typeof error}`
  const body = { name, message: cut(message, LIMITS.message), stack: cut(isError ? error.stack : '', LIMITS.stack),
    source, route: cut(route, LIMITS.route) }
  if (appVersion) body.app_version = cut(appVersion, LIMITS.app_version)
  // A stack of multi-byte characters can pass the character limits and still be over the byte limit: shorten it.
  let size = byteLength(JSON.stringify(body))
  while (size > MAX_BODY_BYTES && body.stack) {
    body.stack = body.stack.slice(0, Math.max(0, body.stack.length - Math.ceil((size - MAX_BODY_BYTES) / 2) - 64))
    size = byteLength(JSON.stringify(body))
  }
  if (size > MAX_BODY_BYTES) body.message = cut(body.message, 500)
  return body
}

/** What makes two reports "the same error" for the 60 s dedupe. */
export function signatureOf(body) {
  const firstFrame = (body.stack || '').split('\n').find((line) => /\bat\b|@/.test(line)) || ''
  return [body.source, body.name, body.message, firstFrame.trim(), body.route].join('|')
}

/**
 * A reporter. `send(body)` posts one report (api.reportClientError in the app), `isSignedIn()` says whether a
 * session exists, `getRoute()` gives the route pattern. Returns `report(error, source)`, which answers whether a
 * report was sent; it never throws.
 */
export function createCrashReporter({
  send = (body) => api.reportClientError(body),
  isSignedIn = () => false,
  getRoute = () => '',
  appVersion = '',
  now = () => Date.now(),
} = {}) {
  const lastSent = new Map()
  let sent = 0
  let busy = false

  function report(error, source) {
    if (busy) return false                  // an error raised while building or sending a report: never reported
    busy = true
    try {
      if (sent >= MAX_REPORTS_PER_PAGE) return false
      if (!isSignedIn()) return false
      const body = buildPayload(error, source, { route: getRoute(), appVersion })
      const signature = signatureOf(body)
      const at = now()
      const previous = lastSent.get(signature)
      if (previous !== undefined && at - previous < DEDUPE_MS) return false
      lastSent.set(signature, at)
      sent += 1
      // The report's own failure (offline, 413, 429, a 5xx) is dropped here: it is never reported again, and the
      // promise never becomes an unhandled rejection that would come back through the hook below.
      Promise.resolve().then(() => send(body)).catch(() => {})
      return true
    } catch {
      return false
    } finally {
      busy = false
    }
  }

  return { report, get count() { return sent } }
}

let installed = null

/**
 * Install the three hooks once. `app` is the Vue app, `router` the app's router. Answers a function that removes
 * them (tests). A second call returns the first install's remover.
 */
export function installCrashReporter(app, { router, isSignedIn, appVersion = '', send, target = window } = {}) {
  if (installed) return installed
  const reporter = createCrashReporter({ send, isSignedIn, appVersion, getRoute: () => routePattern(router) })

  const previous = app?.config?.errorHandler
  if (app?.config) {
    app.config.errorHandler = (err, instance, info) => {
      reporter.report(err, 'vue')
      if (typeof previous === 'function') previous(err, instance, info)
      // Vue logs an error only when no handler is set; keep that console output.
      else console.error(err)
    }
  }
  // Neither listener calls preventDefault: the browser still prints the error.
  const onError = (event) => {
    // A resource that failed to load or a cross-origin "Script error." carries no error object: nothing of ours.
    if (event && event.error) reporter.report(event.error, 'window')
  }
  const onRejection = (event) => { reporter.report(event ? event.reason : undefined, 'unhandledrejection') }
  target.addEventListener('error', onError)
  target.addEventListener('unhandledrejection', onRejection)

  installed = () => {
    target.removeEventListener('error', onError)
    target.removeEventListener('unhandledrejection', onRejection)
    if (app?.config) app.config.errorHandler = previous
    installed = null
  }
  installed.reporter = reporter
  return installed
}
