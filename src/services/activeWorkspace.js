// src/services/activeWorkspace.js
//
// The active workspace, as every request and every socket carries it (ADM-1418,
// agentic-docs/ORG_WORKSPACE_ISOLATION_PLAN.md §3.1). There is always an active workspace; a person's
// personal org and its "Default" workspace are just their own org. The id is a SELECTOR only: the server
// checks the person may open it on every request and socket, answers 403 `workspace_access_denied`
// (HTTP) or closes with 4403 (socket) when not, and names the workspace it used in the `X-Workspace-ID`
// response header.
//
// The id is the workspace's UUID (ADM-1452). A value kept in this browser from before that release (a number) names
// nothing now: it is read as no workspace and the stored choice is dropped, never sent.
//
// Only utils/publicId is imported (it imports nothing): api.js, the socket builders and useWorkspace all depend on
// this module, so it cannot depend on any of them. The keys are shared with the Training Data page
// (training-data/src/api), which reads the same three.
import { isPublicId } from '../utils/publicId'

export const WORKSPACE_ID_KEY = 'activeWorkspaceId'
const WORKSPACE_KEY = 'activeWorkspace'
const ORG_KEY = 'activeOrg'

function store() {
  try { return globalThis.localStorage || null } catch { return null }
}

/** The active workspace UUID, or '' when none is known yet (first load on a new device) or what is stored is not one. */
export function getActiveWorkspaceId() {
  try {
    const id = store()?.getItem(WORKSPACE_ID_KEY) || ''
    return isPublicId(id) ? id : ''
  } catch { return '' }
}

/**
 * The stored workspace and org objects (names for the switcher), or nulls. A stored choice that is not named by
 * UUIDs (kept from before ADM-1452) is dropped from storage and read as none: the person picks again.
 */
export function readStoredWorkspace() {
  const s = store()
  const parse = (key) => { try { return JSON.parse(s?.getItem(key) || 'null') } catch { return null } }
  const workspace = parse(WORKSPACE_KEY)
  const org = parse(ORG_KEY)
  const id = (() => { try { return s?.getItem(WORKSPACE_ID_KEY) || '' } catch { return '' } })()
  const stale = (id && !isPublicId(id)) || (workspace && !isPublicId(workspace.id)) || (org && !isPublicId(org.id))
  if (stale) {
    forgetActiveWorkspace()
    return { workspace: null, org: null }
  }
  return { workspace, org }
}

export function storeActiveWorkspace(workspace, org) {
  const s = store()
  if (!s || !workspace) return
  try {
    s.setItem(WORKSPACE_ID_KEY, String(workspace.id))
    s.setItem(WORKSPACE_KEY, JSON.stringify(workspace))
    if (org) s.setItem(ORG_KEY, JSON.stringify(org))
    else s.removeItem(ORG_KEY)
  } catch { /* storage off: the server's default workspace applies */ }
}

/** Only the id (the server named it before the org list is loaded). */
export function storeActiveWorkspaceId(id) {
  const s = store()
  if (!s || !id) return
  try {
    if (s.getItem(WORKSPACE_ID_KEY) !== String(id)) {
      s.setItem(WORKSPACE_ID_KEY, String(id))
      s.removeItem(WORKSPACE_KEY)
      s.removeItem(ORG_KEY)
    }
  } catch { /* storage off */ }
}

export function forgetActiveWorkspace() {
  const s = store()
  if (!s) return
  try { s.removeItem(WORKSPACE_ID_KEY); s.removeItem(WORKSPACE_KEY); s.removeItem(ORG_KEY) } catch { /* storage off */ }
}

/** `url` with `workspace_id=<active>` added (with `&` when it already has a query). Unchanged when none is known. */
export function withWorkspaceId(url) {
  const id = getActiveWorkspaceId()
  if (!id || !url) return url
  const hashAt = url.indexOf('#')
  const base = hashAt >= 0 ? url.slice(0, hashAt) : url
  const hash = hashAt >= 0 ? url.slice(hashAt) : ''
  if (/[?&]workspace_id=/.test(base)) return url
  const sep = base.includes('?') ? (/[?&]$/.test(base) ? '' : '&') : '?'
  return `${base}${sep}workspace_id=${encodeURIComponent(id)}${hash}`
}

/**
 * An AADML address the BROWSER fetches by itself (an <img src>, a download link), which carries no X-Workspace-ID
 * header: `ws=<active>` is added, the link selector the server reads on a GET (tenancy.links). Unchanged when no
 * workspace is known or the URL already names one. Only same-site addresses (a path, or this origin) are touched.
 */
export function withLinkWorkspace(url) {
  const id = getActiveWorkspaceId()
  if (!id || !url) return url
  url = String(url)
  const origin = typeof window !== 'undefined' && window.location ? window.location.origin : ''
  const sameSite = (url.startsWith('/') && !url.startsWith('//')) || (!!origin && url.startsWith(`${origin}/`))
  if (!sameSite) return url
  const hashAt = url.indexOf('#')
  const base = hashAt >= 0 ? url.slice(0, hashAt) : url
  const hash = hashAt >= 0 ? url.slice(hashAt) : ''
  if (/[?&]ws=/.test(base)) return url
  const sep = base.includes('?') ? (/[?&]$/.test(base) ? '' : '&') : '?'
  return `${base}${sep}ws=${encodeURIComponent(id)}${hash}`
}

/**
 * The ONE builder of a browser socket URL to AADML: same origin (or VITE_WS_HOST), `ws:`/`wss:` by the page's
 * protocol, the given query, and always the active workspace. Call it on every (re)connect so a reconnect
 * carries the workspace in use now.
 *   socketUrl('/ws/chat/agent/', { params: { client_caps: 'chat_action' } })
 */
export function socketUrl(path, { params, loc, env } = {}) {
  const l = loc || globalThis.window?.location || globalThis.location
  const e = env === undefined ? import.meta.env : env
  const proto = l.protocol === 'https:' ? 'wss:' : 'ws:'
  const host = (e && e.VITE_WS_HOST) || l.host
  let url = `${proto}//${host}${path}`
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== '') q.set(k, String(v))
  const qs = q.toString()
  if (qs) url += (url.includes('?') ? '&' : '?') + qs
  return withWorkspaceId(url)
}

// ── Signals from the transport to useWorkspace ───────────────────────────────────────────────────────
// api.js and the sockets report what the server said; useWorkspace decides what to do (it imports api.js,
// so api.js cannot import it back).
//   'denied'  {source: 'http'|'socket', sent}   the selector was refused (403 workspace_access_denied / 4403)
//   'required' {}                               no workspace possible (403 workspace_required)
//   'echo'    {sent, echoed}                    the workspace the server used for a request
//   'org_inactive' {slug}                       an org API named another org than the active one
//                                               (403 organization_not_active)
const _listeners = new Set()
export function onWorkspaceSignal(fn) { _listeners.add(fn); return () => _listeners.delete(fn) }
export function emitWorkspaceSignal(type, detail = {}) {
  for (const fn of _listeners) { try { fn(type, detail) } catch (e) { console.error('[workspace] signal handler failed', e) } }
}

/** Close code of a socket the server refused for its workspace. */
export const WORKSPACE_DENIED_CLOSE = 4403

/**
 * A close the server sent to REFUSE the socket (4400-4499: 4401 signed out, 4403 workspace refused, 4404 not found,
 * 4429 too many). The server accepts a refused socket and closes it at once so the page receives the code (ADM-1418;
 * a close before the accept reaches the browser as 1006). Its `open` was therefore no success: a reconnecting client
 * keeps its backoff growing instead of starting over, so a refused socket never reconnects in a tight loop.
 */
export function isRefusalClose(event) {
  const code = Number(event?.code)
  return code >= 4400 && code < 4500
}

/** Every socket's onclose passes its event here: a 4403 starts the same recovery as an HTTP 403. */
export function noteSocketClose(event) {
  if (event && event.code === WORKSPACE_DENIED_CLOSE) {
    emitWorkspaceSignal('denied', { source: 'socket', sent: getActiveWorkspaceId() })
  }
}
