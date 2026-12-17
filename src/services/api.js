// src/services/api.js
/**
 * API Service - Centralized Axios configuration
 */

import axios from 'axios'
import { projectCache } from './projectCache'
import { runProjectJob } from './projectJobs'
import { MAX_BYTES_PER_PART } from '../utils/droppedFiles'
import { noteApiResponse, noteApiError } from '../utils/projectOpenTiming'
import { getActiveWorkspaceId, emitWorkspaceSignal } from './activeWorkspace'

// Create axios instance
// Default timeout is 60s. Genuinely-long operations (discovery / enrichment / model sync / reindex / analyze /
// crawl / uploads / exports / CRS runs) are bumped to LONG_TIMEOUT centrally in the request interceptor below,
// and a few callers pass an explicit higher timeout.
const DEFAULT_TIMEOUT = 60000
const LONG_TIMEOUT = 120000
const api = axios.create({
  baseURL: '/api',
  timeout: DEFAULT_TIMEOUT,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json'
  }
})
// URL fragments for long-running operations that need more than the 60s default. One place to maintain,
// covers current + future endpoints matching the pattern; an explicit per-call timeout still wins (Math.max).
// Exports (knowledge, workflow graphs, coding tasks) and CRS runs are long too; every upload (a FormData
// body) is handled below by body type, not by URL, so a new upload endpoint cannot miss it.
export const _LONG_OP = /(discover|enrich|reindex|reembed|\/sync|sync[_-]|\/analyze|\/crawl|generate[_-]|\/export\/|\/crs\/run)/i
export function _isLongOperation(config) {
  if (_LONG_OP.test((config && config.url) || '')) return true
  return typeof FormData !== 'undefined' && config && config.data instanceof FormData
}
export function getCookie(name) {
  let cookieValue = null
  if (document.cookie && document.cookie !== '') {
    const cookies = document.cookie.split(';')
    for (let i = 0; i < cookies.length; i++) {
      const cookie = cookies[i].trim()
      if (cookie.substring(0, name.length + 1) === (name + '=')) {
        cookieValue = decodeURIComponent(cookie.substring(name.length + 1))
        break
      }
    }
  }
  return cookieValue
}
// Request interceptor
api.interceptors.request.use(
  (config) => {
    // Add CSRF token for Django
    const csrfToken = getCookie('csrftoken')
    if (csrfToken) {
      config.headers['X-CSRFToken'] = csrfToken
    }

    // Session-based auth (cookies are sent automatically with withCredentials: true)
    // No need to add Authorization header for session auth

    // The active workspace (ADM-1418): a selector the server checks on every request. Before one is known
    // (first load on a new device) none is sent and the server uses the person's default, naming it in the
    // X-Workspace-ID response header, which the response interceptor adopts.
    const wsId = getActiveWorkspaceId()
    if (wsId) {
      config.headers['X-Workspace-ID'] = wsId
    }

    // Long-running operations need more than the 60s default. Bump by URL pattern or upload body (an explicit
    // higher per-call timeout still wins via Math.max). Fast reads keep the 60s default.
    if (_isLongOperation(config)) {
      config.timeout = Math.max(config.timeout || 0, LONG_TIMEOUT)
    }

    return config
  },
  (error) => {
    return Promise.reject(error)
  }
)

// The workspace the request was sent with and the one the server says it used (ADM-1418).
function _workspaceEcho(response) {
  const sent = String(response?.config?.headers?.['X-Workspace-ID'] || '')
  const h = response?.headers
  const echoed = String((h && (typeof h.get === 'function' ? h.get('x-workspace-id') : h['x-workspace-id'])) || '')
  return { sent, echoed }
}
export const _WORKSPACE_ERRORS = new Set(['workspace_access_denied', 'workspace_required'])

// The organization an org API call named (`/v2/orgs/<slug>/...`), or ''.
export function _orgSlugOf(config) {
  const m = /(?:^|\/)v2\/orgs\/([^/?#]+)\//.exec(String(config?.url || ''))
  if (!m) return ''
  try { return decodeURIComponent(m[1]) } catch { return m[1] }
}

// Response interceptor
api.interceptors.response.use(
  (response) => {
    noteApiResponse(response.config)      // a Let's Code project's open, step by step (ADM-1326)
    const echo = _workspaceEcho(response)
    if (echo.echoed && echo.echoed !== echo.sent) emitWorkspaceSignal('echo', echo)
    return response
  },
  async (error) => {
    noteApiError(error)
    // A CSRF refusal (ADM-1454): the browser holds a session cookie but no token yet. /auth/check hands one out, then
    // the request is sent again ONCE with it (the request interceptor reads the fresh cookie). A second refusal is
    // shown as the server's message.
    const cfg = error.config
    if (error.response?.status === 403 && error.response.data?.code === 'csrf_failed' && cfg && !cfg._csrfRetried) {
      cfg._csrfRetried = true
      try {
        await api.get('/auth/check', { noCache: true })
        return await api.request(cfg)
      } catch (retryError) {
        return Promise.reject(retryError)
      }
    }
    // Handle errors globally
    if (error.response) {
      // Server responded with error
      console.error('API Error:', error.response.status, error.response.data)
      // The workspace selector was refused, or no workspace is possible: useWorkspace picks one the person
      // can open and reloads the page, so nothing of the refused workspace stays on screen.
      const code = error.response.data && error.response.data.error
      if (error.response.status === 403 && _WORKSPACE_ERRORS.has(code)) {
        emitWorkspaceSignal(code === 'workspace_required' ? 'required' : 'denied',
          { source: 'http', sent: _workspaceEcho(error.response).sent })
      }
      // An org's admin API called while another org is active (403 organization_not_active): useWorkspace opens
      // that org (switches to one of its workspaces, the page loads again) when the person has a workspace in it;
      // otherwise nothing switches and the page shows the refusal.
      if (error.response.status === 403 && code === 'organization_not_active') {
        const slug = _orgSlugOf(error.config || error.response.config)
        if (slug) emitWorkspaceSignal('org_inactive', { slug })
      }
      // Session died (expired/revoked). This global handler is what lets the router guard be
      // OPTIMISTIC (navigate first, revalidate in background): any API call proves the session, so
      // when one comes back 401 we clear cached auth state and land on /login. Skip when already on
      // a public/login page, and skip the auth-check endpoint itself — the guard interprets that
      // response body directly ({authenticated:false} is a 200; a genuine 401 here still applies).
      if (error.response.status === 401) {
        // /login/ and /signup/ (trailing slash) are the same pages.
        const path = window.location.pathname.replace(/(.)\/+$/, '$1')
        const onPublicPage = path === '/login' || path === '/signup' || path === '/' ||
          path.startsWith('/share/') || path.startsWith('/a/') || path.startsWith('/embed/')
        if (!onPublicPage) {
          clearApiCache()
          try { localStorage.clear(); sessionStorage.clear() } catch { /* ignore */ }
          // Come back here after signing in: a secure entry link opened with an expired session must still
          // land on its form. Login honours only same-origin relative `next` paths.
          window.location.assign('/login?next=' + encodeURIComponent(path + (window.location.search || '')))
        }
      }
    } else if (error.request) {
      // Request made but no response
      console.error('Network Error:', error.request)
    } else {
      // Something else happened
      console.error('Error:', error.message)
    }

    return Promise.reject(error)
  }
)

// ───────────────────────────────────────────────────────────────────────────
// GET request DEDUP + short-TTL CACHE
//
// Two cheap, broad wins for page-load speed:
//  1) Dedup: concurrent identical GETs share ONE in-flight promise, so two components mounting at
//     once (e.g. AgentBuilder + LLMSettings both calling /llm/providers/) make ONE network call.
//  2) Cache: slow-changing reference data is served from memory for a few seconds, so navigating
//     between tabs doesn't refetch providers/models/tools/etc. Any write (post/put/patch/delete)
//     clears the cache, so data is never stale after a mutation. Pass { noCache: true } to bypass.
//
// Correctness rules (page-speed plan F-H1/F-H2/F-H3):
//  - The key carries the active workspace (the X-Workspace-ID the request is sent with), so a
//    workspace switch can never be answered with the previous workspace's data.
//  - TTL rules match an EXACT path (regex), never a substring: '/connectors' must not cache
//    '/connectors/svc/{key}/status'. Status endpoints are never cached.
//  - A generation counter is bumped on every clear/invalidation. A GET that was in flight across a
//    clear does not store its (possibly stale) response, and in-flight dedup entries are dropped on
//    clear so a new caller cannot join an old request.
//  - A caller that passes an AbortSignal gets its own request (never one another caller could
//    abort), and is still cached on success.
// ───────────────────────────────────────────────────────────────────────────
const _inflight = new Map()
const _cache = new Map()
let _generation = 0

// Exact url path → cache TTL in ms. A path that matches none is not cached (dedup only).
const _CACHE_TTL = [
  [/^\/auth\/me\/?$/, 60_000], [/^\/auth\/check\/?$/, 60_000],
  [/^\/llm\/providers\/?$/, 60_000], [/^\/llm\/models\/?$/, 60_000],
  [/^\/tools\/definitions\/?$/, 60_000],
  // The tool catalog (ToolsPage, WorkflowBuilder): large and slow-changing; any tool write clears it.
  [/^\/tools\/?$/, 60_000],
  // The service list and one service's detail. NOT its sub-resources (repair-schemas, auth, shares,
  // drafts, enrichment status), which are live.
  // (A service and a server are named by their UUID, ADM-1452.)
  [/^\/services\/?$/, 60_000], [/^\/services\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/?$/i, 60_000],
  [/^\/mcp\/servers\/?$/, 60_000], [/^\/mcp\/servers\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/?$/i, 60_000],

  // Connector lists only. Never '/connectors/svc/{key}/status' or '/connectors/{kind}/{id}/tools/'.
  [/^\/connectors\/?$/, 30_000], [/^\/connectors\/(bundle|services|catalog)\/?$/, 30_000],
  [/^\/credentials\/builtin-scopes\/?$/, 300_000],
  [/^\/v2\/orgs\/?$/, 60_000], [/^\/workspaces\/?$/, 60_000],
  // The Platform Super Agent card — fetched on EVERY new-chat mount. Safe to cache briefly: the two
  // things a user can change about it from chat (model / run mode) are POSTs, and any POST clears the
  // cache, so the next read is fresh.
  [/^\/agents\/super-agent\/?$/, 30_000],
  // The agent LIST is slow-changing reference-ish data refetched on every navigation, so cache it
  // briefly. Not '/agents/{id}/...' live sub-resources. Any agent write clears the cache.
  [/^\/agents\/?$/, 30_000], [/^\/agents\/picker\/?$/, 30_000],
]
function _path(url) {
  return String(url || '').split('?')[0].replace(/^https?:\/\/[^/]+/i, '').replace(/^\/api(?=\/)/, '')
}
export function _ttlFor(url) {
  const p = _path(url)
  if (/\/status(\/|$)/i.test(p)) return 0
  for (const [re, ttl] of _CACHE_TTL) if (re.test(p)) return ttl
  return 0
}
export function _key(url, config) {
  return 'ws:' + getActiveWorkspaceId() + '|' + url + '::' + JSON.stringify((config && config.params) || {})
}

const _rawGet = api.get.bind(api)
api.get = (url, config = {}) => {
  const key = _key(url, config)
  const ttl = config.noCache ? 0 : _ttlFor(url)
  const now = Date.now()
  if (ttl) {
    const c = _cache.get(key)
    if (c && c.expiry > now) {
      // Return a fresh shallow copy so a caller mutating .data can't corrupt the cached copy.
      return Promise.resolve({ ...c.resp, data: _clone(c.resp.data), _cached: true })
    }
  }
  const shareable = !config.signal
  if (shareable && _inflight.has(key)) return _inflight.get(key)
  const startedAt = _generation
  const p = _rawGet(url, config)
    .then((resp) => {
      if (_inflight.get(key) === p) _inflight.delete(key)
      // Store only if nothing was cleared while this request was in flight.
      if (ttl && startedAt === _generation) _cache.set(key, { url: _path(url), resp, expiry: Date.now() + ttl })
      return resp
    })
    .catch((err) => { if (_inflight.get(key) === p) _inflight.delete(key); throw err })
  if (shareable) _inflight.set(key, p)
  return p
}

function _clone(d) {
  try { return (typeof structuredClone === 'function') ? structuredClone(d) : JSON.parse(JSON.stringify(d)) }
  catch { return d }
}

// A mutation invalidates the GET cache (simple + always-correct for reference data). EXCEPTIONS:
// high-frequency writes that never change any CACHED endpoint (see _CACHE_TTL): chat/conversation
// messages, notification reads, help search logs, guided-tour progress, draft autosave and the
// onboarding flag, the web app's own crash reports. Clearing after each of those forced refetches of all reference data.
const _NO_CACHE_INVALIDATE = /\/(chat|messages?|conversations|turn|long-answer|stream)\b|^\/(notifications|help|guided-tours)\/|^\/issues\/client-errors\/|\/save-draft\/?$|\/onboarding\/?$/i
// Only a change of WHO is signed in (or of their credentials) wipes everything, auth state included.
const _FULL_CLEAR_WRITE = /^\/auth\/(login|logout|register|2fa|change-password|reset-password|verify-email|sessions)\b/i
// A write to the signed-in user's own record (profile, onboarding flag) refreshes the user only.
const _AUTH_SELF_WRITE = /^\/auth\/me\b/i
// Entries that survive ordinary mutations: AUTH state only changes via the auth writes above or session
// expiry (the global 401 handler). Wiping it on every unrelated save forced the router guard into a
// blocking /auth/check round trip on the very next navigation — the "click does nothing for seconds" hang.
const _KEEP_ON_WRITE = [/^\/auth\/check\/?$/, /^\/auth\/me\/?$/]
function _dropWhere(pred) {
  _generation++
  _inflight.clear()
  for (const [key, entry] of _cache) if (pred(entry.url)) _cache.delete(key)
}
export function _invalidateForWrite(writeUrl) {
  const p = _path(writeUrl)
  if (_FULL_CLEAR_WRITE.test(p)) { clearApiCache(); return }
  if (_AUTH_SELF_WRITE.test(p)) { _dropWhere((u) => _KEEP_ON_WRITE.some((re) => re.test(u))); return }
  if (_NO_CACHE_INVALIDATE.test(p)) return
  _dropWhere((u) => !_KEEP_ON_WRITE.some((re) => re.test(u)))
}
for (const m of ['post', 'put', 'patch', 'delete']) {
  const raw = api[m].bind(api)
  api[m] = (url, ...rest) => {
    _invalidateForWrite(url)
    return raw(url, ...rest)
  }
}

// Exposed so auth flows (login/logout), workspace switches and OAuth completions can hard-reset cached
// user/reference data. Bumps the generation so a GET already in flight cannot write old data back.
export function clearApiCache() { _generation++; _cache.clear(); _inflight.clear(); projectCache.clearAll() }

// True when a request was cancelled through its AbortSignal (route leave / unmount / superseded).
export function isAbortError(err) {
  return !!err && (axios.isCancel?.(err) || err.name === 'CanceledError' || err.name === 'AbortError' || err.code === 'ERR_CANCELED')
}

// A file download (a Blob). Its error answer arrives as a Blob too (the response type is set before the status is
// known): it is read back as JSON, so the caller and `whileSandboxStarts` see the server's own `{error, code}`.
async function blobErrorAsJson(e) {
  const d = e?.response?.data
  if (typeof Blob !== 'undefined' && d instanceof Blob) {
    try { e.response.data = JSON.parse(await d.text()) } catch { e.response.data = {} }
  }
  return e
}
async function getBlob(url, config = {}) {
  try {
    return await api.get(url, { ...config, responseType: 'blob', noCache: true })
  } catch (e) { throw await blobErrorAsJson(e) }
}

// The Let's Code editor's long buttons (ADM-1269): the press starts a background job and this waits for its answer
// (src/services/projectJobs.js), so the caller reads it as the request's own answer.
const _projectBase = (systemId, repoId) => `/systems/${systemId}/repositories/${repoId}`
function projectJob(systemId, repoId, start, opts) {
  return runProjectJob(start, (id) => api.get(`${_projectBase(systemId, repoId)}/jobs/${id}/`, { noCache: true }), opts)
}
// A packed download or backup: the job packs it in the sandbox, then the file streams from there.
async function packedDownload(systemId, repoId, start, opts) {
  const { job } = await projectJob(systemId, repoId, start, opts)
  return getBlob(`${_projectBase(systemId, repoId)}/jobs/${job.id}/download/`)
}
// A piece the server or the network dropped (a deploy restarting the server, a blip: live on 2026-11-17 piece 88 of
// 100 got a 502 while another release was deploying) is sent again, the same piece under the same id, so nothing is
// duplicated. A refusal (4xx) is the answer and is never sent again.
const PIECE_RETRY_WAIT_S = [2, 4, 8, 16, 30]
function _retryable(e) {
  const s = e?.response?.status
  return !e?.response || s === 502 || s === 503 || s === 504
}
async function _sendPiece(send) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await send()
    } catch (e) {
      if (attempt >= PIECE_RETRY_WAIT_S.length || !_retryable(e) || isAbortError(e)) throw e
      await new Promise((resolve) => setTimeout(resolve, PIECE_RETRY_WAIT_S[attempt] * 1000))
    }
  }
}
function _uploadId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID().replace(/-/g, '')
  const b = new Uint8Array(16)
  globalThis.crypto.getRandomValues(b)
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
}

// API methods
export default {
  getStudioFeatures: () => api.get('/video/features/'),
  // Publishing (backend CREATIVE_SUITE_P7_P8_PLAN.md): the person's own platform sign-ins and publications.
  getPublishConnections: () => api.get('/video/publishing/connections/', { noCache: true }),
  getPublishDestinations: platform => api.get(`/video/publishing/${encodeURIComponent(platform)}/destinations/`, { noCache: true }),
  getPublications: () => api.get('/video/publishing/publications/', { noCache: true }),
  createPublication: (data, key) => api.post('/video/publishing/publications/', data, key ? { headers: { 'Idempotency-Key': key } } : undefined),
  publicationAction: (id, action) => api.post(`/video/publishing/publications/${encodeURIComponent(id)}/${action}/`),
  // Community templates: share a project as a remixable template, remix one, withdraw, report.
  getCommunityTemplates: params => api.get('/video/community/templates/', { params, noCache: true }),
  shareCommunityTemplate: data => api.post('/video/community/templates/', data),
  communityTemplateAction: (id, action, data, key) => api.post(`/video/community/templates/${encodeURIComponent(id)}/${action}/`, data || {}, key ? { headers: { 'Idempotency-Key': key } } : undefined),
  // Platform administrators only (the server checks is_staff): templates hidden after reports, and the decision on one.
  getCommunityReviews: () => api.get('/video/community/admin/reviews/', { noCache: true }),
  moderateCommunityTemplate: (id, status) => api.post(`/video/community/admin/templates/${encodeURIComponent(id)}/moderate/`, { status }),
  // P8: the timeline as Lottie, and a finished video as a downloadable web page.
  getTimelineLottie: (projectId, revisionId) => api.get(`/video/projects/${encodeURIComponent(projectId)}/timeline/lottie/`, { params: revisionId ? { revision_id: revisionId } : {}, noCache: true }),
  // A zip; a refusal comes back as a Blob too and is read as the server's JSON ({error: {code, message, field}}).
  downloadWebPage: async data => { try { return await api.post('/video/webpage/', data, { responseType: 'blob' }) } catch (e) { throw await blobErrorAsJson(e) } },
  getMediaRoutes: operation => api.get('/video/media/routes/', { params: { operation } }),
  prepareMediaJob: data => api.post('/video/media/jobs/', data),
  getStudioJob: id => api.get(`/video/jobs/${encodeURIComponent(id)}/`),
  // The mask a ready area selection made (ADM-1251), as PNG bytes through this API: the page reads its pixels.
  getStudioJobMask: id => getBlob(`/video/jobs/${encodeURIComponent(id)}/mask/`),
  getStoryboard: id => api.get(`/video/projects/${encodeURIComponent(id)}/storyboard/`),
  getCinemaControls: () => api.get('/video/cinema/controls/'),
  getStudioRecipes: page => api.get('/video/recipes/', { params: { page } }),
  runStudioRecipe: (id, data) => api.post(`/video/recipes/${encodeURIComponent(id)}/run/`, data),
  // The video models a person may use for one task, each with its settings form and reference limits.
  getStudioRoutes: task => api.get('/video/routes/', { params: task ? { task } : {} }),
  // The price of a draft as its settings change: nothing is made, held or saved (kind: video | image | media).
  getStudioQuote: body => api.post('/video/quote/', body),
  // A video job (generate, change, extend...) waiting for the person's Generate on its card.
  prepareVideoJob: data => api.post('/video/jobs/', data),
  getMediaVoices: params => api.get('/video/media/voices/', { params }),
  recordLikenessConsent: data => api.post('/video/consents/', data),
  listLikenessConsents: () => api.get('/video/consents/'),
  revokeLikenessConsent: attachmentId => api.delete('/video/consents/', { params: { attachment_id: attachmentId } }),
  getStudioElements: () => api.get('/video/ingredients/'),
  getCharacterTraits: () => api.get('/video/characters/traits/'),
  prepareCharacterPortraits: data => api.post('/video/characters/portraits/', data),
  prepareCharacterSheet: data => api.post('/video/characters/sheet/', data),
  saveCharacter: data => api.post('/video/characters/', data),
  getIdentities: () => api.get('/video/identities/'),
  trainIdentity: data => api.post('/video/identities/', data),
  deleteIdentity: id => api.delete(`/video/identities/${encodeURIComponent(id)}/`),
  prepareIdentityImages: (id, data) => api.post(`/video/identities/${encodeURIComponent(id)}/generate/`, data),
  // Generic methods
  get: (url, config) => api.get(url, config),
  post: (url, data, config) => api.post(url, data, config),
  put: (url, data, config) => api.put(url, data, config),
  patch: (url, data, config) => api.patch(url, data, config),
  delete: (url, config) => api.delete(url, config),

  // Admin — Crawler Export API (third-party crawl-data export keys + integration docs)
  getCrawlerExportKeys: () => api.get('/admin/crawler-export/keys/'),
  toggleCrawlerExport: (enabled) => api.post('/admin/crawler-export/toggle/', { enabled }),
  createCrawlerExportKey: (name) => api.post('/admin/crawler-export/keys/', { name }),
  revokeCrawlerExportKey: (id) => api.post(`/admin/crawler-export/keys/${id}/revoke/`),
  getCrawlerExportDocs: () => api.get('/admin/crawler-export/docs/'),
  embedWebSource: (id) => api.post(`/admin/web-sources/${id}/embed/`),

  // Partner Agent API — admin key management + integration guide (staff-only)
  getPartnerKeys: () => api.get('/admin/partner-keys/'),
  // The platform's web search engines (Platform APIs page, platform administrators only).
  getPlatformSearchEngines: () => api.get('/admin/platform-search-engines/', { noCache: true }),
  updatePlatformSearchEngine: (engine, data) => api.put(`/admin/platform-search-engines/${engine}/`, data),
  // Admin -> OpenRouter management (backend ADM-1396): the management key on the OpenRouter connection. The key is
  // sent once on add or replace and is never returned.
  openRouterManagementStatus: () => api.get('/admin/openrouter-management/', { noCache: true }),
  openRouterManagementSaveKey: (body) => api.post('/admin/openrouter-management/key/', body),
  openRouterManagementTest: () => api.post('/admin/openrouter-management/test/'),
  openRouterManagementRemove: () => api.post('/admin/openrouter-management/remove/'),
  // Phase 1 step 2: the account's API keys. A created key's secret comes back once and is never stored by the page.
  openRouterManagementKeys: () => api.get('/admin/openrouter-management/keys/', { noCache: true }),
  // Auto top-up settings (off by default; no payment method connected yet, ADM-1396).
  openRouterManagementAutoTopUp: () => api.get('/admin/openrouter-management/auto-top-up/', { noCache: true }),
  openRouterManagementSaveAutoTopUp: (body) => api.put('/admin/openrouter-management/auto-top-up/', body),
  openRouterManagementCreateKey: (body) => api.post('/admin/openrouter-management/keys/', body),
  openRouterManagementUpdateKey: (hash, body) => api.patch(`/admin/openrouter-management/keys/${encodeURIComponent(hash)}/`, body),
  openRouterManagementDeleteKey: (hash) => api.delete(`/admin/openrouter-management/keys/${encodeURIComponent(hash)}/`),
  openRouterManagementUseAsAadml: (body) => api.post('/admin/openrouter-management/keys/use-as-aadml/', body),
  // Phases 2 and 3: every other area, through the operations the server pins from OpenRouter's own API spec.
  openRouterManagementOps: () => api.get('/admin/openrouter-management/ops/'),
  openRouterManagementOpSchema: (opId) => api.get(`/admin/openrouter-management/ops/${encodeURIComponent(opId)}/schema/`),
  // One call: `params` carries the path and query values, `body` the settings (POST, PUT, PATCH).
  openRouterManagementOp: (opId, method, { params, body } = {}) => {
    const url = `/admin/openrouter-management/ops/${encodeURIComponent(opId)}/`
    const m = method.toLowerCase()
    if (m === 'get') return api.get(url, { params, noCache: true })
    if (m === 'delete') return api.delete(url, { params })
    return api[m](url, body ?? {}, { params })
  },
  // Every OpenRouter usage traced: OpenRouter's cost per key, day, model and country against what AADML recorded, charged and earned.
  // ?from=&to= (UTC days, both included; the last 30 days when not given).
  openRouterManagementUsageReport: (params = {}) => api.get('/admin/openrouter-management/usage/report/', { params, noCache: true }),
  createPartnerKey: (userId, name) => api.post('/admin/partner-keys/', { user_id: userId, name }),
  revokePartnerKey: (id) => api.post(`/admin/partner-keys/${id}/revoke/`),
  togglePartnerKey: (id, revoked) => api.post(`/admin/partner-keys/${id}/toggle/`, { revoked }),
  rotatePartnerKey: (id) => api.post(`/admin/partner-keys/${id}/rotate/`),
  deletePartnerKey: (id) => api.delete(`/admin/partner-keys/${id}/`),
  getPartnerDocs: () => api.get('/admin/partner-keys/docs/'),
  // ADM-1082: each of a partner's agents holds its own connector sign-ins.
  setPartnerAccountSwitch: (userId, enabled) => api.post(`/admin/partner-accounts/${userId}/switch/`, { enabled }),
  setPartnerReturnOrigins: (id, origins) => api.post(`/admin/partner-keys/${id}/return-origins/`, { origins }),
  searchPartnerUsers: (search) => api.get('/admin/users/', { params: { search, limit: 20 } }),


  // ARTC — Agent-Run Training Corpus: feedback labels / consent / governed pull of own runs
  submitTrainingFeedback: (payload) => api.post('/run-trace/feedback/', payload),
  getTrainingConsent: () => api.get('/run-trace/consent/'),
  setTrainingConsent: (payload) => api.post('/run-trace/consent/', payload),
  pullTrainingCorpus: (format = 'sft') => api.get('/run-trace/corpus/', { params: { fmt: format } }),

  // Unified Connectors (P0 — read-only aggregation over Services + MCP)
  // scope: 'global' | 'agent:<id>'
  getConnectors: (scope = 'global') => api.get('/connectors/', { params: { scope } }),
  // One-shot load for the Connectors page: agents + connectors + workspaces.
  getConnectorsBundle: (scope = 'global') => api.get('/connectors/bundle/', { params: { scope } }),
  // Per-connector tools grouped read-only/write + per-tool permissions (P3)
  // `config.signal` lets a page abort the read when the person picks another connector (F-H2 / Phase 5).
  getConnectorTools: (kind, id, scope = 'global', config = {}) =>
    api.get(`/connectors/${kind}/${id}/tools/`, { ...config, params: { scope } }),
  updateConnectorPermissions: (kind, id, scope, permissions) =>
    api.patch(`/connectors/${kind}/${id}/permissions/`, { permissions }, { params: { scope } }),

  // Built-in connector services (GitHub, Slack, ...). Service-generic, keyed by service.
  // OAuth reuses startConnection(provider_slug).
  getConnectorServices: () => api.get('/connectors/services'),
  getConnectorCatalog: () => api.get('/connectors/catalog/'),
  getServiceStatus: (key) => api.get(`/connectors/svc/${key}/status`),
  connectServicePat: (key, token) => api.post(`/connectors/svc/${key}/connect-pat`, { token }),
  disconnectService: (key) => api.post(`/connectors/svc/${key}/disconnect`),
  enableService: (key) => api.post(`/connectors/svc/${key}/enable`),
  disableService: (key) => api.post(`/connectors/svc/${key}/disable`),

  // Workspaces (Execution sandboxes section inside Connectors)
  getWorkspaces: () => api.get('/workspaces/'),

  // Service Management
  getServices: (params) => api.get('/services/', { params }),
  getService: (id) => api.get(`/services/${id}/`),
  createService: (data) => api.post('/services/create/', data),
  // ONE transaction: the service row and every selected action land together, or nothing does.
  // Registration used to be createService + createServiceActions, and anything failing between them
  // left a service with no actions stranded at status='draft' — invisible on the Connectors page,
  // with the wizard's draft already consumed. `Idempotency-Key` makes a retry after a gateway
  // timeout safe rather than a second full registration.
  registerService: (data, idempotencyKey) => api.post('/services/register/', data,
    idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : undefined),
  updateService: (id, data) => api.post(`/services/${id}/update/`, data),
  deleteService: (id) => api.post(`/services/${id}/delete/`),
  createServiceActions: (id, data) => api.post(`/services/${id}/actions/create/`, data),
  discoverServiceActions: (data) => api.post('/services/discover/', data),
  enrichSchemas: (data, config) => {
    return api.post('/services/enrich-schemas/', data, config)
  },
  // Background enrichment. The synchronous endpoint above caps at 20 actions per call; these run the
  // whole set in Celery so nothing is dropped for want of a request timeout.
  startEnrichmentJob: (data) => api.post('/services/enrich-schemas/start/', data),
  // Cache-busted: without a unique URL the browser served one cached snapshot for ~60s, so a poll
  // every 1.5s reached the server 3 times in two minutes and the progress bar sat frozen at 0.
  // The endpoint also sends no-store; this is the belt to that pair of braces.
  // Recover the caller's last enrichment run — the wizard holds results in browser memory, so a
  // refresh or a stale tab loses minutes of paid-for LLM work that is still cached server-side.
  getLatestEnrichment: () => api.get('/services/enrich-schemas/latest/', { params: { _: Date.now() } }),
  getEnrichmentJobStatus: (jobId) => api.get(`/services/enrich-schemas/status/${jobId}/`, {
    params: { _: Date.now() },
    headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' }
  }),
  repairServiceSchemas: (serviceId) => api.post(`/services/${serviceId}/repair-schemas/`),
  // GET on the same route reports how many actions still lack an AI-written schema, without starting
  // a job — so the detail view can show the count before offering the action.
  getServiceRepairStatus: (serviceId) => api.get(`/services/${serviceId}/repair-schemas/`),

  // Service authentication (attach or rotate a credential without re-registering)
  getServiceAuth: (serviceId) => api.get(`/services/${serviceId}/auth/`),
  updateServiceAuth: (serviceId, data) => api.post(`/services/${serviceId}/auth/`, data),
  // NOTE: per-service OAuth already exists below as `startOAuth` / `disconnectOAuth`, and
  // ServiceDetailModal drives the whole connect / reconnect / disconnect flow from them. Duplicates
  // were added here by mistake with the WRONG verbs (POST against a GET start and a DELETE
  // disconnect), which would have 405'd the moment anything called them. Use the existing pair.
  getServiceOAuthStatus: (serviceId) => api.get(`/oauth/status/${serviceId}/`),

  // Service sharing is a workspace share (ADM-1418): tenancyApi.createShare / listShares / revokeShare.

  // Service Draft Management
  saveDraft: (data) => {
    return api.post('/services/save-draft/', data)
  },

  loadDraft: (serviceId) => {
    return api.get(`/services/draft/${serviceId}/`)
  },

  listDrafts: () => {
    return api.get('/services/drafts/')
  },

  completeService: (serviceId) => {
    return api.post(`/services/${serviceId}/complete/`)
  },

  activateService: (serviceId) => {
    return api.post(`/services/${serviceId}/activate/`)
  },
  validateActions: (data) => api.post('/services/validate-actions/', data),

  // OAuth Connection
  getOAuthStatus: (serviceId) => api.get(`/oauth/status/${serviceId}/`),
  startOAuth: (serviceId) => api.get(`/oauth/start/${serviceId}/`),
  disconnectOAuth: (serviceId) => api.delete(`/oauth/disconnect/${serviceId}/`),

  // ── AADML AS an MCP server (INBOUND: ChatGPT/Claude drive AADML) ──────────────────────────────────
  // Not to be confused with the `getMCPServers` family directly below, which is the OUTBOUND direction:
  // third-party MCP servers that AADML itself consumes. Same three letters, opposite arrows — the
  // Integrations page labels them "AADML as an MCP server" vs "Connected MCP servers" for that reason.
  // These three are session-authenticated on purpose: an MCP bearer token must never be able to manage
  // the grants that authorize it (see mcp_gateway/views.py).
  getAadmlMcpInfo: () => api.get('/mcp/info/'),
  getAadmlMcpConnections: () => api.get('/mcp/connections/'),
  revokeAadmlMcpConnection: (grantId) => api.post(`/mcp/connections/${grantId}/revoke/`),

  // MCP Server Management
  getMCPServers: (params) => api.get('/mcp/servers/', { params }),
  getMCPServer: (id, config = {}) => api.get(`/mcp/servers/${id}/`, config),
  createMCPServer: (data) => api.post('/mcp/servers/create/', data),
  // MCP OAuth 2.1 connect (Phase 1)
  mcpOauthInitiate: (data) => api.post('/mcp/oauth/initiate/', data),
  mcpOauthStatus: (connectionId) => api.get(`/mcp/oauth/status/${connectionId}/`),
  mcpOauthRetrySync: (connectionId) => api.post(`/mcp/oauth/retry-sync/${connectionId}/`),
  mcpOauthDisconnect: (connectionId) => api.post(`/mcp/oauth/disconnect/${connectionId}/`),
  // Connector buttons under an agent reply (CONNECT_SERVICE): assign / connect, re-checked server-side.
  connectorAction: (data) => api.post('/chat/connector-action/', data),
  connectorActionStatus: (params) => api.get('/chat/connector-action/status/', { params }),
  updateMCPServer: (id, data) => api.post(`/mcp/servers/${id}/update/`, data),
  deleteMCPServer: (id) => api.post(`/mcp/servers/${id}/delete/`),
  refreshMCPTools: (id) => api.post(`/mcp/servers/${id}/refresh-tools/`),
  resetMCPCircuitBreaker: (id) => api.post(`/mcp/servers/${id}/reset-circuit-breaker/`),
  testMCPConnection: (id) => api.post(`/mcp/servers/${id}/test/`),
  executeMCPTool: (serverId, toolName, args) => api.post(`/mcp/servers/${serverId}/execute/`, { tool_name: toolName, arguments: args }),
  getMCPSessions: () => api.get('/mcp/sessions/'),

  // MCP Credentials
  getMCPCredentials: (serverId, agentProfileId) => api.get(`/mcp/servers/${serverId}/credentials/`, { params: { agent_profile_id: agentProfileId } }),
  setMCPCredentials: (serverId, data) => api.post(`/mcp/servers/${serverId}/credentials/set/`, data),
  deleteMCPCredential: (serverId, credentialId) => api.post(`/mcp/servers/${serverId}/credentials/${credentialId}/delete/`),



  // Repository Files — lazy, one directory level per call (opts.path), or a name search that lists every match
  // (opts.search). No args = top-level entries.
  getRepositoryFiles: (systemId, repoId, opts = {}) => {
    const params = {}
    if (opts.path) params.path = opts.path
    if (opts.search) params.search = opts.search
    return api.get(`/systems/${systemId}/repositories/${repoId}/files/`, { params })
  },
  getFileContent: (systemId, repoId, filePath) =>
    api.get(`/systems/${systemId}/repositories/${repoId}/files/content/`, {
      params: { path: filePath }
    }),
  // A picture in a Let's Code project, as a Blob the editor shows (owner, 2026-11-10: "image still not preview").
  getFileImage: (systemId, repoId, filePath) =>
    api.get(`/systems/${systemId}/repositories/${repoId}/files/image/`, {
      params: { path: filePath }, responseType: 'blob', noCache: true,
    }),
  // `sha`: the version the editor opened (files/content's sha, ADM-1323). A file that changed since answers 409
  // CHANGED_ON_DISK and nothing is written; without a sha the save overwrites what is there.
  // `{ newFile: true }` writes only a file that is not there (409 { code: 'EXISTS' } otherwise): the review tab
  // restoring a file the Coding Agent deleted (ADM-1314).
  saveFileContent: (systemId, repoId, path, content, sha, { newFile = false } = {}) =>
    api.post(`/systems/${systemId}/repositories/${repoId}/files/write/`,
      { path, content, ...(sha ? { sha } : {}), ...(newFile ? { new: true } : {}) }),
  // A Python file's text formatted by the project's own formatter (ruff, else black) in its sandbox (ADM-1319). The
  // text is sent, not read from disk, so unsaved edits are formatted; nothing is written.
  // -> 200 { content, formatter: 'ruff' | 'black', changed }; 400 { error } not Python or a bad path; 403 { error,
  // outside: true }; 422 { error, code: 'FORMAT_FAILED', detail } (the formatter refused, e.g. a syntax error);
  // 503 { error, code: 'FORMATTER_PREPARING', retry_after_seconds } (the project's first format: the formatter is being
  // installed, in the background); 502 { error, code: 'FORMATTER_UNAVAILABLE', detail } (that install failed; detail is
  // its log, whole); 503 { error, code: 'SANDBOX_NOT_ANSWERING', retry_after_seconds } (the request's 45 s budget ran out).
  formatRepositoryFile: (systemId, repoId, path, content) =>
    api.post(`/systems/${systemId}/repositories/${repoId}/files/format/`, { path, content }),
  // The explorer's file actions (ADM-1205). Nothing is ever replaced unless `overwrite` says so.
  createRepositoryEntry: (systemId, repoId, path, type = 'file') =>
    api.post(`/systems/${systemId}/repositories/${repoId}/files/create/`, { path, type }),
  renameRepositoryEntry: (systemId, repoId, path, newPath) =>
    api.post(`/systems/${systemId}/repositories/${repoId}/files/rename/`, { path, new_path: newPath }),
  // With `sha` (one file's version, ADM-1314) nothing is deleted when the file changed since: 409 CHANGED_ON_DISK.
  deleteRepositoryEntry: (systemId, repoId, path, sha) =>
    api.post(`/systems/${systemId}/repositories/${repoId}/files/delete/`, sha ? { path, sha } : { path }),
  // files: [{ file: File, path: 'in/the/folder.txt' }] into `folder` ('' is the project's top). Sent as multipart, said
  // explicitly: the instance's JSON default otherwise went out with the form and the server read no files (live,
  // 2026-11-11: "Choose files to upload.").
  // One file larger than an upload part (2 MB, ADM-1269) goes in 2 MB pieces the sandbox joins after the last one;
  // `onPiece(sent, total)` hears each. A file that is there is refused (409) on the first piece, before any is kept.
  uploadRepositoryFiles: async (systemId, repoId, folder, files, { overwrite = false, onPiece } = {}) => {
    const url = `/systems/${systemId}/repositories/${repoId}/files/upload/`
    const config = { headers: { 'Content-Type': 'multipart/form-data' } }
    const formFor = (extra = {}) => {
      const form = new FormData()
      form.append('folder', folder || '')
      if (overwrite) form.append('overwrite', '1')
      for (const [k, v] of Object.entries(extra)) form.append(k, v)
      return form
    }
    const big = files.length === 1 && (files[0].file?.size || 0) > MAX_BYTES_PER_PART ? files[0] : null
    if (!big) {
      const form = formFor()
      for (const f of files) {
        form.append('files', f.file, f.file.name)
        form.append('paths', f.path)
      }
      return api.post(url, form, config)
    }
    const total = Math.ceil(big.file.size / MAX_BYTES_PER_PART)
    const id = _uploadId()
    let res
    for (let i = 0; i < total; i++) {
      const form = formFor({ chunk_upload: id, chunk: String(i), chunks: String(total) })
      form.append('files', big.file.slice(i * MAX_BYTES_PER_PART, (i + 1) * MAX_BYTES_PER_PART), big.file.name)
      form.append('paths', big.path)
      res = await _sendPiece(() => api.post(url, form, config))
      onPiece?.(i + 1, total)
    }
    return res
  },
  // A file as itself, or a folder ('' = the whole project) as .tar.gz, as a Blob to save (a background job packs it).
  downloadRepositoryEntry: (systemId, repoId, path, opts) => packedDownload(systemId, repoId,
    () => api.get(`${_projectBase(systemId, repoId)}/files/download/`, { params: { path: path || '' }, noCache: true }),
    opts),
  // The project's backup before its sandbox is deleted (ADM-1205 phase F, item 18): a .tar.gz with a git bundle,
  // the files git does not ignore and RESTORE.txt. Its file name is in Content-Disposition.
  downloadProjectBackup: (systemId, repoId, opts) => packedDownload(systemId, repoId,
    () => api.get(`${_projectBase(systemId, repoId)}/backup/`, { noCache: true }), opts),
  // Check project (ADM-1205 phase F item 16): the whole project checked by its own tsc, for the Problems tab.
  // -> { ran, problems: [{ path, line, column, severity, code, message, source }], count, error? }
  checkProjectProblems: (systemId, repoId, opts) => projectJob(systemId, repoId,
    () => api.get(`${_projectBase(systemId, repoId)}/problems/check/`, { noCache: true }), opts),
  // The person's jobs on a project still running, for a page opened again while they run (ADM-1269).
  getRunningProjectJobs: (systemId, repoId) =>
    api.get(`${_projectBase(systemId, repoId)}/jobs/`, { noCache: true }),
  // Follow a job found running after a reload to its answer; a finished download's file as a Blob.
  waitForProjectJob: (systemId, repoId, job, opts) => projectJob(systemId, repoId,
    async () => ({ status: 202, data: { job } }), opts),
  getProjectJobFile: (systemId, repoId, jobId) => getBlob(`${_projectBase(systemId, repoId)}/jobs/${jobId}/download/`),
  // Search inside the files: { q, case, word, regex, ignored, include, exclude } -> { matches: [{ path, line, column,
  // text | redacted }], binary }. With `replace` (a string, '' included: Replace is open, ADM-1320) each match also
  // has its preview { after, preview } or no_match, `versions` names each file's version and `replace_error` says
  // why the pattern cannot be replaced.
  searchRepositoryContents: (systemId, repoId, { q, matchCase, wholeWord, regex, ignored, include, exclude, replace } = {}) =>
    api.get(`/systems/${systemId}/repositories/${repoId}/files/search/`, {
      params: {
        q, case: matchCase ? 1 : 0, word: wholeWord ? 1 : 0, regex: regex ? 1 : 0, ignored: ignored ? 1 : 0,
        ...(include ? { include } : {}), ...(exclude ? { exclude } : {}),
        ...(typeof replace === 'string' ? { replace } : {}),
      },
      noCache: true,
    }),
  // Replace search matches (ADM-1320): the search's own { q, matchCase, wholeWord, regex, replace } and the files of
  // one batch [{ path, sha, lines: [{ line, text }] }] -> { replaced: [{ path, lines, sha }], skipped: [{ path, code,
  // reason }], count }. 409 CHANGED_ON_DISK (same body) when the files changed since the search.
  replaceRepositoryContents: (systemId, repoId, { q, matchCase, wholeWord, regex, replace, files }) =>
    api.post(`/systems/${systemId}/repositories/${repoId}/files/replace/`, {
      q, case: !!matchCase, word: !!wholeWord, regex: !!regex, replace, files,
    }),
  // Source Control (VS Code–style SCM over the repo clone)
  // `chat`: a chat that works in its own copy (its git worktree, backend phase 7b) is read there; without it, the
  // project's shared copy, as always.
  getSourceControlStatus: (systemId, repoId, { chat } = {}) =>
    api.get(`/systems/${systemId}/repositories/${repoId}/source-control/status/`,
      chat ? { params: { chat }, noCache: true } : undefined),
  // A file's change in the working tree, or as commit `sha` changed it (History; `from` for a renamed file). `run`: a
  // workflow run's own folder (ADM-1548), read only; never with `chat`.
  getSourceControlDiff: (systemId, repoId, path, { sha, from, chat, run } = {}) =>
    api.get(`/systems/${systemId}/repositories/${repoId}/source-control/diff/`, {
      params: { path, ...(sha ? { sha } : {}), ...(from ? { from } : {}), ...(run ? { run } : (chat ? { chat } : {})) },
      ...(sha ? {} : { noCache: true }),
    }),
  // Chats' own copies (backend phase 7b): -> { worktrees: [{ chat_id, chat_title, chat_exists, branch, base, sha, ahead,
  // behind, present, changes, active, working, has_work }], count, into, runs: [{ run_id, workflow_id, workflow_name,
  // status, branch, base, ahead, changes, files: [{ path, status }] }] } (`runs`: workflow runs' own folders, ADM-1548).
  getChatWorktrees: (systemId, repoId) =>
    api.get(`/systems/${systemId}/repositories/${repoId}/source-control/worktrees/`, { noCache: true }),
  // Merge a chat's branch into the shared copy; `message` commits the chat's uncommitted changes first. `chat`: the
  // chat's UUID, or `{ branch }` for a deleted chat's branch (ADM-1452).
  mergeChatWorktree: (systemId, repoId, chat, message) =>
    api.post(`/systems/${systemId}/repositories/${repoId}/source-control/worktrees/merge/`,
      { ...(chat && typeof chat === 'object' ? chat : { chat_id: chat }), ...(message ? { message } : {}) }),
  // Delete a chat's own copy and its branch: its changes and commits not merged are lost.
  discardChatWorktree: (systemId, repoId, chat) =>
    api.post(`/systems/${systemId}/repositories/${repoId}/source-control/worktrees/discard/`,
      chat && typeof chat === 'object' ? chat : { chat_id: chat }),
  // More of Source control (ADM-1205, phase C): pull, a merge's conflicts, discard all, a branch, history.
  pullSourceControl: (systemId, repoId, opts) => projectJob(systemId, repoId,
    () => api.post(`${_projectBase(systemId, repoId)}/source-control/pull/`, {}), opts),
  abortMerge: (systemId, repoId) =>
    api.post(`/systems/${systemId}/repositories/${repoId}/source-control/merge-abort/`, {}),
  // side: '' (the person edited it), 'mine' or 'theirs' (keep that side whole).
  markResolved: (systemId, repoId, path, side = '') =>
    api.post(`/systems/${systemId}/repositories/${repoId}/source-control/stage/`, { path, ...(side ? { side } : {}) }),
  discardAllSourceControl: (systemId, repoId) =>
    api.post(`/systems/${systemId}/repositories/${repoId}/source-control/discard-all/`, {}),
  createBranch: (systemId, repoId, name) =>
    api.post(`/systems/${systemId}/repositories/${repoId}/source-control/branch/`, { name }),
  // `graph`: every branch, GitHub's branches and the tags, in the order the commit graph draws them (ADM-1321).
  getSourceControlLog: (systemId, repoId, page = 0, { graph = false } = {}) =>
    api.get(`/systems/${systemId}/repositories/${repoId}/source-control/log/`, {
      params: { page, ...(graph ? { graph: 1 } : {}) }, noCache: true,
    }),
  // More of git (ADM-1321): blame, staging one change, the merge editor, stash, tags.
  getSourceControlBlame: (systemId, repoId, path) =>
    api.get(`${_projectBase(systemId, repoId)}/source-control/blame/`, { params: { path }, noCache: true }),
  getSourceControlHunks: (systemId, repoId, path) =>
    api.get(`${_projectBase(systemId, repoId)}/source-control/hunks/`, { params: { path }, noCache: true }),
  // { path, unstage } stages or unstages the file whole; with { patch, index } (a hunk from getSourceControlHunks) only
  // that one change.
  stageSourceControlChange: (systemId, repoId, body) =>
    api.post(`${_projectBase(systemId, repoId)}/source-control/stage-change/`, body),
  getMergeSides: (systemId, repoId, path) =>
    api.get(`${_projectBase(systemId, repoId)}/source-control/merge-sides/`, { params: { path }, noCache: true }),
  // The merge editor's result: written into the file and marked resolved.
  resolveWithContent: (systemId, repoId, path, content) =>
    api.post(`${_projectBase(systemId, repoId)}/source-control/stage/`, { path, content }),
  getStashes: (systemId, repoId) =>
    api.get(`${_projectBase(systemId, repoId)}/source-control/stashes/`, { noCache: true }),
  // { op: 'push', message, include_untracked } | { op: 'apply' | 'pop' | 'drop', index, sha }
  stashSourceControl: (systemId, repoId, body) =>
    api.post(`${_projectBase(systemId, repoId)}/source-control/stash/`, body),
  getTags: (systemId, repoId) =>
    api.get(`${_projectBase(systemId, repoId)}/source-control/tags/`, { noCache: true }),
  // { op: 'create', name, sha?, message? } | { op: 'delete', name }
  changeTag: (systemId, repoId, body) =>
    api.post(`${_projectBase(systemId, repoId)}/source-control/tag/`, body),
  // Pushing a tag is a background job, as Push is.
  pushTag: (systemId, repoId, name, opts) => projectJob(systemId, repoId,
    () => api.post(`${_projectBase(systemId, repoId)}/source-control/push-tag/`, { name }), opts),
  getCommitFiles: (systemId, repoId, sha) =>
    api.get(`/systems/${systemId}/repositories/${repoId}/source-control/commit-files/`, { params: { sha } }),
  // The person's own git actions (owner, 2026-11-09): the agent never commits, pushes or opens a pull request.
  discardSourceControlFile: (systemId, repoId, path) =>
    api.post(`/systems/${systemId}/repositories/${repoId}/source-control/discard/`, { path }),
  // Commit, push, a pull request and publish are background jobs (ADM-1269); each resolves with its own answer.
  commitSourceControl: (systemId, repoId, body, opts) => projectJob(systemId, repoId,   // { message, branch }
    () => api.post(`${_projectBase(systemId, repoId)}/source-control/commit/`, body), opts),
  pushSourceControl: (systemId, repoId, opts) => projectJob(systemId, repoId,
    () => api.post(`${_projectBase(systemId, repoId)}/source-control/push/`, {}), opts),
  openPullRequest: (systemId, repoId, body, opts) => projectJob(systemId, repoId,       // { title, body }
    () => api.post(`${_projectBase(systemId, repoId)}/source-control/pull-request/`, body), opts),
  // A new project: create a repository on the person's GitHub and push the committed history (ADM-1183).
  publishProject: (systemId, repoId, body, opts) => projectJob(systemId, repoId,        // { name, private }
    () => api.post(`${_projectBase(systemId, repoId)}/source-control/publish/`, body), opts),

  // LLM
  getLlmStats: (params) => api.get('/llm/stats/', { params }),
  getLlmUsage: (params) => api.get('/llm/usage/', { params }),
  getSandboxUsage: (params) => api.get('/sandbox/usage/', { params }),
  terminateSandboxLease: (leaseId) => api.post(`/sandbox/leases/${leaseId}/terminate/`),
  getLlmRequests: (params) => api.get('/llm/requests/', { params }),
  getLlmAudit: (params) => api.get('/llm/audit/', { params }),
  // Per-conversation cost breakdown (Usage → Cost Breakdown tab): totals + by-source + by-model + calls.
  getLlmCostByConversation: (params) => api.get('/llm/conversation-breakdown/', { params }),
  // One-shot load for the Activity page (agents+stats+usage+requests+audit).
  getLlmDashboard: (params) => api.get('/llm/dashboard/', { params }),
  // Admin — DB-backed model pricing (staff only; backend enforces IsAdminUser)
  getModelPricing: (params) => api.get('/admin/model-pricing/', { params }),
  setModelPricing: (id, data) => api.post(`/admin/model-pricing/${id}/`, data),
  syncOpenRouterPricing: () => api.post('/admin/model-pricing/sync-openrouter/', {}),

  // Admin — RAG Knowledge console (P9/P8/P10; staff only, backend enforces IsAdminUser)
  kbSettings: () => api.get('/admin/knowledge/settings/', { noCache: true }),
  kbUpdateSettings: (data) => api.put('/admin/knowledge/settings/', data),
  kbOverview: (params) => api.get('/admin/knowledge/overview/', { params, noCache: true }),
  kbTopQuestions: (params) => api.get('/admin/knowledge/top-questions/', { params, noCache: true }),
  kbUnanswered: (params) => api.get('/admin/knowledge/unanswered/', { params, noCache: true }),
  kbConflicts: (params) => api.get('/admin/knowledge/conflicts/', { params, noCache: true }),
  kbEval: (params) => api.get('/admin/knowledge/eval/', { params, noCache: true, timeout: 120000 }),
  kbSearchTest: (data) => api.post('/admin/knowledge/search-test/', data),
  kbCorrections: (params) => api.get('/admin/knowledge/corrections/', { params, noCache: true }),
  kbCreateCorrection: (data) => api.post('/admin/knowledge/corrections/', data),
  kbUpdateCorrection: (id, data) => api.patch(`/admin/knowledge/corrections/${id}/`, data),
  kbDeleteCorrection: (id) => api.delete(`/admin/knowledge/corrections/${id}/`),
  kbArchiveChunk: (id, data) => api.post(`/admin/knowledge/chunks/${id}/archive/`, data || {}),
  kbNeedsReview: () => api.get('/admin/knowledge/needs-review/', { noCache: true }),
  kbIndexHealth: (params) => api.get('/admin/knowledge/index-health/', { params, noCache: true }),
  kbReembed: (data) => api.post('/admin/knowledge/reembed/', data, { timeout: 300000 }),
  kbSetTrust: (data) => api.post('/admin/knowledge/trust/', data),
  kbSetAcl: (data) => api.post('/admin/knowledge/acl/', data),
  kbAliases: (params) => api.get('/admin/knowledge/aliases/', { params, noCache: true }),
  kbCreateAlias: (data) => api.post('/admin/knowledge/aliases/', data),
  kbDeleteAlias: (id) => api.delete(`/admin/knowledge/aliases/${id}/`),

  getLlmProviders: (params) => api.get('/llm/providers/', { params }),
  createLlmProvider: (data) => api.post('/llm/providers/', data),
  updateLlmProvider: (id, data) => api.put(`/llm/providers/${id}/`, data),
  deleteLlmProvider: (id) => api.delete(`/llm/providers/${id}/`),
  testLlmProvider: (id, model) => api.post(`/llm/providers/${id}/test/`, model ? { model } : {}),
  // Generic re-sync for ANY provider type (openai/anthropic/gemini/xai/openrouter/ollama/custom).
  // Models sync on provider creation and again daily server-side (opt out per provider with
  // metadata.auto_sync_models = false); this is the manual refresh. The sync runs in the background:
  // the POST answers 202 with `model_sync.status === 'syncing'`, and getModelSync is polled until it ends.
  syncModels: (id) => api.post(`/llm/providers/${id}/sync_models/`),
  getModelSync: (id, config = {}) => api.get(`/llm/providers/${id}/sync_models/`, { ...config, noCache: true }),
  // Every provider type the server supports: chat or media, whether its models sync, its address hint.
  getLlmProviderTypes: () => api.get('/llm/provider-types/'),
  getLlmModels: (params = {}) => api.get('/llm/models/', { params }),
  // Per-user model selection for internal LLM ops (ask_llm / summarize)
  getOperationModels: () => api.get('/llm/operation-models/'),
  updateOperationModels: (data) => api.put('/llm/operation-models/', data),
  reindexEmbeddings: () => api.post('/llm/reindex-embeddings/'),
  getEmbeddingStatus: () => api.get('/llm/reindex-embeddings/'),
  createLlmModel: (data) => api.post('/llm/models/', data),
  updateLlmModel: (id, data) => api.put(`/llm/models/${id}/`, data),
  deleteLlmModel: (id) => api.delete(`/llm/models/${id}/`),

  // Agents
  //
  // `/agents/` is server-paginated. Eleven of this app's thirteen agent-list callers are pickers
  // and dropdowns — the chat agent switcher, the schedule target, the sub-agent team, the workflow
  // node config — and every one of them is WRONG with a page: an agent that exists but sits on
  // page 2 simply cannot be chosen, with no hint that anything is missing. So `getAgents()` keeps
  // its old contract, "every agent I can see", and pays for it by walking `next` instead of asking
  // the server to hand over the whole table at once. At 100 a page that is two requests for 174
  // agents, of a payload that no longer carries tool objects.
  //
  // The resolved shape stays `{ data: [...] }` so no caller changed. `getAgentsPage` is the paged
  // read, for the one screen that is actually a grid.
  getAgents: async (params = {}) => {
    // ALL AT ONCE, NOT ONE BY ONE (ADM-1442). Page 1 says how many agents there are (`count`); every other page is
    // then asked for together. Walking `next` one page at a time made 320 agents 4 waits in a row (an agent on the
    // last page was ready after 24-75 s on production, 2026-12-03). Pages come back in order, whatever finishes first.
    const PAGE = 100
    const MAX_PAGES = 50                                    // the old walk's guard: never more than 50 pages
    const pageOf = (page) => api.get('/agents/', { params: { ...params, page, page_size: PAGE } })
    const first = await pageOf(1)
    const d = first.data
    if (Array.isArray(d)) return { ...first, data: d }      // tolerate an unpaginated server
    const all = [...(d?.results || [])]
    if (!d?.next) return { ...first, data: all }
    const count = Number(d?.count)
    if (Number.isFinite(count) && count > 0) {
      const pages = Math.min(Math.ceil(count / PAGE), MAX_PAGES)
      const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => pageOf(i + 2)))
      for (const r of rest) all.push(...(Array.isArray(r.data) ? r.data : (r.data?.results || [])))
      return { ...(rest[rest.length - 1] || first), data: all }
    }
    // A server that gives no count: follow `next` as before.
    let last = first
    for (let page = 2; last.data?.next && page <= MAX_PAGES; page += 1) {
      last = await pageOf(page)
      all.push(...(last.data?.results || []))
    }
    return { ...last, data: all }
  },
  // EVERY agent the caller can see, in ONE response, with only what a dropdown shows: {id, name,
  // description, is_paused, agent_run_mode, effective_run_mode, is_owner, user, is_builtin_agent,
  // is_platform_super_agent, updated_at, default_model, default_model_name, tools_count}. For pickers that need
  // nothing else (no channel flags, no tool list: the main model's name and a tool COUNT only, ADM-1465); it
  // replaces getAgents()'s page walk there. Params: search, ordering.
  getAgentPicker: (params = {}, config = {}) => api.get('/agents/picker/', { ...config, params }),
  // `config` carries an AbortSignal (useRequestScope) so a superseded load is cancelled.
  getAgentsPage: (params = {}, config = {}) => api.get('/agents/', { ...config, params }),
  getAgentStats: (params = {}, config = {}) => api.get('/agents/stats/', { ...config, params }),
  getAgent: (id) => api.get(`/agents/${id}/`),
  // Identity + run mode only (AgentChatCardSerializer): what a chat surface reads, without the tools.
  getAgentCard: (id) => api.get(`/agents/${id}/`, { params: { slim: 1 } }),
  // Update agent fields (used by the chat Modes picker to persist the canonical agent_run_mode).
  updateAgent: (id, data) => api.patch(`/agents/${id}/`, data),

  // Authentication
  register: (data) => api.post('/auth/register', data),
  login: (data) => api.post('/auth/login', data),
  logout: () => api.post('/auth/logout'),
  getCurrentUser: () => api.get('/auth/me'),
  // Change one's own name (Settings -> General).
  updateMyName: (name) => api.patch('/auth/me', { name }),
  // The person's own chat preferences on their account (ADM-1565): `{ suggest_next_message: bool }`. Answers `{ user }`.
  updateMyPreferences: (data) => api.patch('/auth/me', data),
  // "Use my data for model training" (Training app, LLM-POC 42): off until the person turns it on.
  getTrainingUse: () => api.get('/training-data/app/training-use/'),
  setTrainingUse: (allowed) => api.post('/training-data/app/training-use/', { allowed }),
  setOrganizationTrainingUse: (id, allowed) => api.post(`/training-data/app/training-use/organizations/${id}/`, { allowed }),
  checkAuth: () => api.get('/auth/check'),
  // First-run onboarding state (feature tour). Best-effort persistence so the tour
  // follows the user across devices. Body: { onboarding_completed?, onboarding_step? }.
  updateOnboarding: (data) => api.patch('/auth/me/onboarding', data),
  // In-app notifications (bell)
  getNotifications: (params) => api.get('/notifications/', { params, noCache: true }),
  getNotifUnreadCount: () => api.get('/notifications/unread-count/', { noCache: true }),
  markAllNotifsRead: () => api.post('/notifications/read-all/', {}),
  markNotifRead: (id) => api.patch(`/notifications/${id}/read/`, {}),
  getNotifPreferences: () => api.get('/notifications/preferences/', { noCache: true }),
  updateNotifPreferences: (data) => api.put('/notifications/preferences/', data),
  // Sessions: the person's runs across their chats (backend run_coordinator/services/run_sessions.py).
  getSessions: (params) => api.get('/run-coordinator/sessions/', { params, noCache: true }),
  getSessionNeedsInputCount: () => api.get('/run-coordinator/sessions/needs-input-count/', { noCache: true }),
  getSessionForConversation: (conversationId) =>
    api.get(`/run-coordinator/sessions/conversations/${encodeURIComponent(conversationId)}/`, { noCache: true }),
  // The person's own pending approvals, from every source (a chat, an MCP client, a parked unattended run), and the
  // answer to one of them from the Sessions page.
  getPendingApprovals: () => api.get('/run-coordinator/approvals/', { noCache: true }),
  answerApproval: (id, { approved, feedback = '' }) =>
    api.post(`/run-coordinator/approvals/${encodeURIComponent(id)}/answer/`, { approved: !!approved, feedback: feedback || '' }),
  // Help Center: derived per-step onboarding checklist status (provider/agent/
  // connector/run/workflow/budget/guardrails) + aggregate progress.
  getOnboardingStatus: () => api.get('/onboarding/status/'),

  // Documentation/articles content (ContentPage) — docs, blog, changelog. Public.
  getContentPages: (params) => api.get('/content/pages/', { params }),
  getContentPage: (slug) => api.get(`/content/pages/${slug}/`),
  getDocsTree: () => api.get('/content/docs-tree/'),
  getChangelog: () => api.get('/content/pages/', { params: { type: 'changelog' } }),

  // Tutorials (helpcenter app) — dedicated domain models + per-user progress.
  getTutorials: (params) => api.get('/tutorials/', { params }),
  getTutorial: (slug) => api.get(`/tutorials/${slug}/`),
  updateTutorialProgress: (slug, data) => api.post(`/tutorials/${slug}/progress/`, data),
  sendTutorialFeedback: (slug, data) => api.post(`/tutorials/${slug}/feedback/`, data),

  // Guided Tours (helpcenter app) — backend-driven catalog + steps + per-user state.
  getGuidedTours: () => api.get('/guided-tours/'),
  updateTourProgress: (key, data) => api.post(`/guided-tours/${key}/progress/`, data),

  // Support tickets (helpcenter app).
  getSupportCategories: () => api.get('/support/categories/'),
  getSupportTickets: (params) => api.get('/support/tickets/', { params }),
  createSupportTicket: (data) => api.post('/support/tickets/', data),
  getSupportTicket: (ref) => api.get(`/support/tickets/${ref}/`),
  replySupportTicket: (ref, data) => api.post(`/support/tickets/${ref}/reply/`, data),
  updateSupportTicket: (ref, data) => api.patch(`/support/tickets/${ref}/update/`, data),

  // Smart Help Center (Help Knowledge System).
  helpSuggest: (q) => api.get('/help/suggest', { params: { q }, noCache: true }),
  helpSearch: (q) => api.get('/help/search', { params: { q }, noCache: true }),
  getPopularSearches: () => api.get('/help/popular-searches'),
  getHelpHome: () => api.get('/help/home'),
  getHelpTopics: () => api.get('/help/topics'),
  getHelpList: (params) => api.get('/help/list', { params }),
  getHelpContent: (slug) => api.get(`/help/content/${slug}`),
  getHelpLearningPaths: () => api.get('/help/learning-paths'),
  getHelpLearningPath: (slug) => api.get(`/help/learning-paths/${slug}`),
  logHelpSearch: (data) => api.post('/help/search-log', data),
  sendHelpFeedback: (data) => api.post('/help/feedback', data),
  // AI Assistant slot: the only agent the help widget runs (no fallback; ADM-1403).
  getAssistantConfig: () => api.get('/assistant/config', { noCache: true }),
  // Shared KB sources (e.g. Help Center) an agent can attach to.
  listKnowledgeSources: () => api.get('/knowledge-sources/', { noCache: true }),

  // Guided tours (backend-driven walkthroughs).
  getHelpGuidedTours: (params) => api.get('/help/guided-tours', { params, noCache: true }),
  getHelpGuidedTour: (slug) => api.get(`/help/guided-tours/${slug}`, { noCache: true }),
  getHelpToursForRoute: (route) => api.get('/help/guided-tours/for-route', { params: { route }, noCache: true }),
  startHelpTour: (slug, data) => api.post(`/help/guided-tours/${slug}/start`, data || {}),
  progressHelpTour: (slug, data) => api.post(`/help/guided-tours/${slug}/progress`, data || {}),
  completeHelpTour: (slug) => api.post(`/help/guided-tours/${slug}/complete`, {}),
  skipHelpTour: (slug) => api.post(`/help/guided-tours/${slug}/skip`, {}),

  // Admin Help Center analytics (staff only).
  adminHelpAnalytics: (section, params) => api.get(`/admin/help-analytics/${section}`, { params, noCache: true }),

  // Admin — built-in (system) agents console (platform-admin only). READ + destroy/publish/clone only:
  // authoring/editing happens in the normal agent builder (make_builtin on /agents/) — one write path.
  adminListBuiltinAgents: (params) => api.get('/admin/builtin-agents/', { noCache: true, params }),
  // The built-in agent types an owner can put on an agent's team (general-purpose, Explore, Plan, help).
  // A normal agent has none of them until its owner adds one.
  listAssignableAgentTypes: () => api.get('/agents/agent-types/', { noCache: true }),
  adminDeleteBuiltinAgent: (id) => api.delete(`/admin/builtin-agents/${id}/`),
  adminToggleBuiltinAgent: (id, enabled) => api.post(`/admin/builtin-agents/${id}/publish/`, { enabled }),
  adminCloneBuiltinAgent: (id) => api.post(`/admin/builtin-agents/${id}/clone/`, {}),
  cloneBuiltinAgent: (slug) => api.post(`/agents/builtin/${slug}/clone/`, {}),
  listBuiltinAgents: () => api.get('/agents/builtin/', { noCache: true }),

  // The ONE shared Platform Super Agent (system-owned built-in; per-caller team/inventory/model).
  // FULL payload — the Super Agent page + the admin console (capability inventory, tool catalog,
  // delegation team, model options). Heavy by design; server-side cached per user.
  getSuperAgent: () => api.get('/agents/super-agent/', { noCache: true }),
  // SLIM card — what CHAT needs to open a conversation (identity + run mode + image model). Skips the
  // capability inventory / tool catalog / model-options blocks entirely (~26 queries → a handful).
  // The chat model picker fetches /agents/<id>/model-options/ separately when the user opens it.
  getSuperAgentCard: () => api.get('/agents/super-agent/', { params: { slim: 1 } }),
  // The one built-in Video Studio agent (shared, system-owned), as the chat card Video Studio opens.
  getVideoStudioAgent: () => api.get('/video/studio-agent/'),
  // Shared-agent model picker: the caller's provider cards + models, and their sticky pick.
  // No params: the providers with their model COUNTS and the current pick (a few hundred bytes, every chat page load).
  // `{ provider }`: that provider's models, when the person opens it in the picker.
  getAgentModelOptions: (id, params) => api.get(`/agents/${id}/model-options/`, { params, noCache: true }),
  // What the chat Effort control may offer: agent config reasoning on/off + the efforts the caller's model accepts.
  getAgentReasoningOptions: (id) => api.get(`/agents/${id}/reasoning-options/`, { noCache: true }),
  selectAgentModel: (id, modelId) => api.post(`/agents/${id}/select-model/`, { model_id: modelId }),
  // Per-user run mode for SHARED agents. A plain updateAgent() would write the ONE shared row and
  // change the mode for every user on the platform — this writes the caller's override only.
  selectAgentRunMode: (id, runMode) => api.post(`/agents/${id}/select-run-mode/`, { agent_run_mode: runMode }),
  // ADM-1554: the caller's image and vision model on a SHARED agent: `{image: {chosen_model_id, default_model_id,
  // models}, vision: {...}}`. The same stored choice AADML Code uses; null clears it back to Auto.
  getAgentMediaModels: (id) => api.get(`/agents/${id}/media-models/`, { noCache: true }),
  selectAgentMediaModel: (id, kind, modelId) => api.post(`/agents/${id}/media-models/`, { kind, model_id: modelId }),
  // AI Assistant slot — which agent powers the widget (one at a time).
  adminGetAssistantConfig: () => api.get('/admin/assistant/config', { noCache: true }),
  adminSetAssistantAgent: (agentId) => api.put('/admin/assistant/config', { agent_id: agentId }),

  // API reference (curated, grouped) — public Help Center read.
  getApiReference: () => api.get('/api-reference/'),

  // Admin Dashboard — curated API-reference registry management (platform-admin only).
  adminListApiEndpoints: (params) => api.get('/admin/helpcenter/api-endpoints/', { params, noCache: true }),
  adminGetApiEndpoint: (id) => api.get(`/admin/helpcenter/api-endpoints/${id}/`, { noCache: true }),
  adminCreateApiEndpoint: (data) => api.post('/admin/helpcenter/api-endpoints/', data),
  adminUpdateApiEndpoint: (id, data) => api.patch(`/admin/helpcenter/api-endpoints/${id}/`, data),
  adminDeleteApiEndpoint: (id) => api.delete(`/admin/helpcenter/api-endpoints/${id}/`),
  adminPreviewApiEndpoint: (id) => api.post(`/admin/helpcenter/api-endpoints/${id}/preview/`, {}),
  adminPreviewApiEndpointData: (data) => api.post('/admin/helpcenter/api-endpoints/preview/', data),
  adminSeedApiEndpoints: () => api.post('/admin/helpcenter/api-endpoints/seed/', {}),
  adminGenerateApiDraft: (id) => api.post(`/admin/helpcenter/api-endpoints/${id}/generate-ai-draft/`, {}),

  // Admin — Help Center content management (CMS).
  adminListHelpContent: (params) => api.get('/admin/helpcenter/content/', { params, noCache: true }),
  adminGetHelpContent: (id) => api.get(`/admin/helpcenter/content/${id}/`, { noCache: true }),
  adminCreateHelpContent: (data) => api.post('/admin/helpcenter/content/', data),
  adminUpdateHelpContent: (id, data) => api.patch(`/admin/helpcenter/content/${id}/`, data),
  adminDeleteHelpContent: (id) => api.delete(`/admin/helpcenter/content/${id}/`),
  adminPublishHelpContent: (id, published) => api.post(`/admin/helpcenter/content/${id}/publish/`, { published }),
  adminHelpContentMeta: () => api.get('/admin/helpcenter/content/meta/', { noCache: true }),
  adminGenerateHelpEmbeddings: () => api.post('/admin/helpcenter/content/generate-embeddings/', {}),
  // Upload a document (PDF/DOCX/…) → MarkItDown converts it → a DRAFT HelpContent is created to edit.
  adminImportHelpDocument: (file) => {
    const fd = new FormData()
    fd.append('file', file)
    return api.post('/admin/helpcenter/content/import-document/', fd, { headers: { 'Content-Type': 'multipart/form-data' } })
  },
  adminHelpEmbeddingsStatus: () => api.get('/admin/helpcenter/content/generate-embeddings/status/', { noCache: true }),

  // Admin — Help article relations (related / prerequisite / next_step …).
  adminListRelations: (sourceId) => api.get('/admin/helpcenter/relations/', { params: { source: sourceId }, noCache: true }),
  adminCreateRelation: (data) => api.post('/admin/helpcenter/relations/', data),
  adminDeleteRelation: (id) => api.delete(`/admin/helpcenter/relations/${id}/`),
  adminRelationTypes: () => api.get('/admin/helpcenter/relations/relation-types/', { noCache: true }),

  // Admin — Guided Tours (CRUD + ordered steps).
  adminListGuidedTours: (params) => api.get('/admin/helpcenter/guided-tours/', { params, noCache: true }),
  adminGetGuidedTour: (id) => api.get(`/admin/helpcenter/guided-tours/${id}/`, { noCache: true }),
  adminCreateGuidedTour: (data) => api.post('/admin/helpcenter/guided-tours/', data),
  adminUpdateGuidedTour: (id, data) => api.patch(`/admin/helpcenter/guided-tours/${id}/`, data),
  adminDeleteGuidedTour: (id) => api.delete(`/admin/helpcenter/guided-tours/${id}/`),
  adminPublishGuidedTour: (id, published) => api.post(`/admin/helpcenter/guided-tours/${id}/publish/`, { published }),
  adminGuidedTourMeta: () => api.get('/admin/helpcenter/guided-tours/meta/', { noCache: true }),

  // Auth hardening (Track B): verification, password reset/change, 2FA
  verifyEmail: (token) => api.post('/auth/verify-email', { token }),
  // Signed out (an unverified account cannot sign in): the address to send the link to. Signed in: nothing.
  resendVerification: (email) => api.post('/auth/resend-verification', email ? { email } : {}),
  forgotPassword: (email) => api.post('/auth/forgot-password', { email }),
  resetPassword: (token, password) => api.post('/auth/reset-password', { token, password }),
  changePassword: (current_password, new_password) => api.post('/auth/change-password', { current_password, new_password }),
  signOutOtherSessions: (password) => api.post('/auth/sessions/sign-out-others', { password }),
  // Where this account is signed in, and ending one of those sessions (ADM-1488).
  listSignedInSessions: () => api.get('/auth/sessions'),
  signOutSession: (sessionId) => api.post(`/auth/sessions/${sessionId}/sign-out`),
  twofaStatus: () => api.get('/auth/2fa/status'),
  twofaSetup: () => api.post('/auth/2fa/setup'),
  twofaConfirm: (code) => api.post('/auth/2fa/confirm', { code }),
  twofaDisable: (password, code) => api.post('/auth/2fa/disable', { password, code }),
  twofaVerify: (ephemeral_token, code) => api.post('/auth/2fa/verify', { ephemeral_token, code }),

  // Billing: the prepaid top-up wallet of the ACTIVE organization (backend agentic-docs/PAYMENTS_TOPUP_PLAN.md;
  // ADM-1418: one wallet per organization, limits per org, workspace and member). The server reads the organization
  // and workspace from the X-Workspace-ID header, never from these calls; money is added only by Stripe's signed
  // webhook, never by the return from Checkout.
  billingWallet: () => api.get('/billing/wallet/', { noCache: true }),
  // params.scope: 'org' | 'workspace' | 'mine' (the server refuses a scope the person may not read).
  billingEntries: (params = {}) => api.get('/billing/wallet/entries/', { params, noCache: true }),
  billingUsage: (params = {}) => api.get('/billing/usage/', { params, noCache: true }),
  billingSetOrgLimit: (monthlyLimitUsd) => api.put('/billing/limits/org/', { monthly_limit_usd: monthlyLimitUsd }),
  billingSetWorkspaceLimit: (monthlyLimitUsd, paused) =>
    api.put('/billing/limits/workspace/', { monthly_limit_usd: monthlyLimitUsd, paused }),
  // Members' spend and limits in the ACTIVE workspace (any other workspace id answers 404).
  billingMemberSpend: (workspaceId) => api.get(`/billing/workspaces/${workspaceId}/member-spend/`, { noCache: true }),
  billingSetMemberLimit: (workspaceId, userId, monthlyLimitUsd, paused) =>
    api.put(`/billing/workspaces/${workspaceId}/member-spend/${userId}/`, { monthly_limit_usd: monthlyLimitUsd, paused }),
  billingTopUp: (amountUsd) => api.post('/billing/topups/', { amount_usd: amountUsd }),
  billingTopUpStatus: (id) => api.get(`/billing/topups/${id}/`, { noCache: true }),
  // Automatic top-up (ADM-1436, backend agentic-docs/AADML_AUTO_TOPUP_PLAN.md). The card is saved on Stripe's page
  // (setup returns its url) and it turns on only when Stripe's signed webhook confirms the card.
  billingAutoTopUp: () => api.get('/billing/auto-topup/', { noCache: true }),
  billingAutoTopUpSetup: (limits) => api.post('/billing/auto-topup/setup/', limits),
  billingAutoTopUpSave: (limits) => api.put('/billing/auto-topup/', limits),
  billingAutoTopUpOff: () => api.post('/billing/auto-topup/off/'),
  billingAutoTopUpRemoveCard: () => api.post('/billing/auto-topup/card/remove/'),
  billingAutoTopUpOffLink: (token) => api.post('/billing/auto-topup/off-link/', { token }),
  // Platform administrators only.
  billingAdminSettings: () => api.get('/billing/admin/settings/', { noCache: true }),
  billingAdminSaveSettings: (data) => api.put('/billing/admin/settings/', data),
  billingAdminWallets: (params = {}) => api.get('/billing/admin/wallets/', { params, noCache: true }),
  // An organization's wallet, by its wallet id (ADM-1418: one wallet per organization).
  billingAdminWallet: (walletId, params = {}) => api.get(`/billing/admin/wallets/${walletId}/`, { params, noCache: true }),
  billingAdminAdjust: (walletId, amountUsd, reason) =>
    api.post(`/billing/admin/wallets/${walletId}/adjust/`, { amount_usd: amountUsd, reason }),
  billingAdminReleaseHold: (reservationId) => api.post(`/billing/admin/reservations/${reservationId}/release/`),
  // ADM-1260: give back what a poor render charged (staff only; at most that charge, once per job, a reason required).
  billingAdminCreditRender: (jobId, amountUsd, reason) =>
    api.post(`/billing/admin/video-jobs/${jobId}/credit/`, { amount_usd: amountUsd, reason }),
  billingAdminPricingCoverage: () => api.get('/billing/admin/pricing-coverage/', { noCache: true }),
  billingAdminRevenue: (days = 30) => api.get('/billing/admin/revenue/', { params: { days }, noCache: true }),
  // Every cent traced: filtered charges across all people, totals grouped by who/what/where, and a CSV export.
  billingAdminCharges: (params = {}) => api.get('/billing/admin/charges/', { params, noCache: true }),
  billingAdminSpendSummary: (params = {}) => api.get('/billing/admin/spend-summary/', { params, noCache: true }),
  billingAdminChargesCsv: (params = {}) => api.get('/billing/admin/charges.csv', { params, responseType: 'blob', noCache: true }),
  // What AWS charged both accounts in a date range, per service and per resource; Refresh is rate-limited (429).
  // `range` is { from, to } (YYYY-MM-DD, `to` inclusive); without it the server answers for its default range.
  billingAdminInfraCost: (range) => api.get('/billing/admin/infra-cost/', { params: range?.from && range?.to ? { from: range.from, to: range.to } : {}, noCache: true }),
  billingAdminInfraCostRefresh: (range) => api.post('/billing/admin/infra-cost/refresh/', { from: range?.from, to: range?.to }),
  billingAdminInfraMonitor: (hours) => api.get('/billing/admin/infra-monitor/', { params: { hours }, noCache: true }),
  billingAdminInfraMoment: (at) => api.get('/billing/admin/infra-monitor/moment/', { params: { at }, noCache: true }),
  billingAdminInfraResources: () => api.get('/billing/admin/infra-resources/', { noCache: true }),
  billingAdminInfraResourcesRefresh: () => api.post('/billing/admin/infra-resources/refresh/', {}),
  // Ready-to-use models (SAM 3 ...) the platform admin starts, stops and prices (backend
  // FIND_OBJECTS_AND_OWN_CLASSES_PLAN.md section 10.5). Platform administrators only; every other person gets 403.
  readyModelsAdmin: () => api.get('/training-data/admin/ready-models/', { noCache: true }),
  // body: {host: 'runpod'} or {host: 'machine', machine: <id>}
  readyModelStart: (key, body) => api.post(`/training-data/admin/ready-models/${encodeURIComponent(key)}/start/`, body),
  readyModelStop: (key) => api.post(`/training-data/admin/ready-models/${encodeURIComponent(key)}/stop/`, {}),
  // usdPerImage: '0.002', or null for not for sale (every paid call refused).
  readyModelSetPrice: (key, usdPerImage) =>
    api.patch(`/training-data/admin/ready-models/${encodeURIComponent(key)}/`, { usd_per_image: usdPerImage }),
  // Admin only (owner, 2026-11-26): listed for everyone in Ready to use, used by platform administrators alone.
  readyModelSetAdminOnly: (key, adminOnly) =>
    api.patch(`/training-data/admin/ready-models/${encodeURIComponent(key)}/`, { admin_only: !!adminOnly }),
  readyModelAcceptLicence: (machineId) => api.post('/training-data/admin/ready-models/licence/', { machine: machineId }),
  // A camera model from Hugging Face (backend camera_models.py): {key, name, kind, gpu_gb, parts: [{repo, revision?,
  // files?}], tuning?}. Its files are fetched in the background; it is hosted and priced like SAM 3.
  readyModelCameraAdd: (body) => api.post('/training-data/admin/ready-models/camera/', body),
  // The admin's Hugging Face search for a ready-to-use model (ADM-1365 phase 2b): non-commercial ones shown, said so.
  readyModelSearch: (params) => api.get('/training-data/admin/ready-models/search/', { params, noCache: true }),
  readyModelCameraFetch: (key) => api.post(`/training-data/admin/ready-models/${encodeURIComponent(key)}/fetch/`, {}),
  readyModelCameraRemove: (key) => api.delete(`/training-data/admin/ready-models/${encodeURIComponent(key)}/`),
  // Where the platform's own work runs (backend platform_work.py, ADM-1365). body: {machine: <id>} or {builds_on: 'machine' | 'runpod'}.
  platformWorkAdmin: () => api.get('/training-data/admin/platform-work/', { noCache: true }),
  platformWorkSet: (body) => api.patch('/training-data/admin/platform-work/', body),

  // Web analytics — admin reports (Track D)
  analyticsOverview: (days = 30) => api.get('/analytics/admin/overview/', { params: { days } }),
  analyticsPages: (days = 30) => api.get('/analytics/admin/pages/', { params: { days } }),
  analyticsSources: (days = 30) => api.get('/analytics/admin/sources/', { params: { days } }),
  analyticsTech: (days = 30) => api.get('/analytics/admin/tech/', { params: { days } }),
  analyticsVisitors: (days = 30, limit = 50, offset = 0) =>
    api.get('/analytics/admin/visitors/', { params: { days, limit, offset } }),
  analyticsVisitor: (vid) => api.get(`/analytics/admin/visitors/${vid}/`),
  analyticsFunnels: (days = 30) => api.get('/analytics/admin/funnels/', { params: { days } }),

  // GitHub repositories, from the GitHub service's sign-in in the active workspace
  githubListRepos: () => api.get('/auth/github/repos'),
  githubGetRepoInfo: (githubUrl) => api.post('/auth/github/repo-info', { github_url: githubUrl }),

  // Let's Code IDE — projects (clone GitHub repo → index pipeline; hides systems/repos)
  unifiedConfig: (systemId = null) => api.get('/lets-code/unified-config/', systemId ? { params: { system: systemId } } : {}),   // { agent_id }
  listProjects: () => api.get('/lets-code/projects/', { noCache: true }),
  createProject: (data) => api.post('/lets-code/projects/', data),   // clone { github_url, name?, branch? } or new { name }
  getProject: (repoId) => api.get(`/lets-code/projects/${repoId}/`, { noCache: true }),
  deleteProject: (repoId) => api.delete(`/lets-code/projects/${repoId}/`),
  retryProject: (repoId, body = {}) => api.post(`/lets-code/projects/${repoId}/retry/`, body),   // { start_empty } for a lost new project
  // `inspect`: the IDE's Preview tab (ADM-1318): the link is to AADML's preview inspector in front of the app, whose pages
  // report console, network and the selected element to THIS page's origin only (AADML checks it is one it runs on).
  getProjectPreview: (repoId, port, { inspect = false } = {}) => api.get(`/lets-code/projects/${repoId}/preview/`, {
    params: inspect ? { port, inspect: 1, origin: window.location.origin } : { port }, noCache: true }),   // { url, inspector } signed now
  // Will the app show inside AADML's frame (ADM-1579)? AADML issues the link itself and reads the app's headers for `origin`:
  // { blocked: true, header, value } | { blocked: false } | { blocked: null } (could not be checked)
  checkProjectPreviewFrame: (repoId, port, origin) => api.get(`/lets-code/projects/${repoId}/preview/frame/`, {
    params: { port, origin }, noCache: true }),
  // Where an element picked in the Preview tab is written in the project (ADM-1318), for a page that does not say so:
  // element = { tag, id, classes, text, html, page } -> { locations: [{ path, line, column, why }] best first, searched, reason? }
  locatePreviewElement: (repoId, element) => api.post(`/lets-code/projects/${repoId}/preview/locate/`, element),
  // The project's app ports for the IDE's Preview tab (ADM-1205 phase D): { ports: [{ port, listening, started_by: 'agent' | 'you', command }] }
  // Opening a project, measured (ADM-1326): the click's record, the browser's steps, and the hover's early wake.
  startProjectOpen: (repoId) => api.post(`/lets-code/projects/${repoId}/open/`),   // { open_id, sandbox, prefetched }
  reportProjectOpen: (repoId, openId, body) => api.post(`/lets-code/projects/${repoId}/open/${openId}/`, body),
  wakeProject: (repoId) => api.post(`/lets-code/projects/${repoId}/wake/`),   // { state: started | waking | awake | none | busy }
  getProjectPorts: (repoId) => api.get(`/lets-code/projects/${repoId}/ports/`, { noCache: true }),
  // The project's environment variables (ADM-1205 phase D): names only, a value is never sent back.
  // GET -> { variables: [{ key, updated_at }] }; PUT { changes: { KEY: 'value' | null } } (null removes one).
  getProjectEnv: (repoId) => api.get(`/lets-code/projects/${repoId}/env/`, { noCache: true }),
  saveProjectEnv: (repoId, changes) => api.put(`/lets-code/projects/${repoId}/env/`, { changes }),
  getProjectBranches: (repoId) => api.get(`/lets-code/projects/${repoId}/branches/`, { noCache: true }),
  switchProjectBranch: (repoId, branch) => api.post(`/lets-code/projects/${repoId}/switch-branch/`, { branch }),
  // Put the project's files back to the checkpoint taken before a chat message's turn changed them (git-ignored files
  // are not touched). 200 on success; an error carries `error`.
  restoreLetsCodeMessage: (repoId, messageId) => api.post(`/lets-code/projects/${repoId}/messages/${messageId}/restore/`),
  // What the Coding Agent changed since a chat message (that message's turn and later edits), to review one change at a
  // time (ADM-1314). -> 200 { message_id, checkpoint, files: [{ path, status: 'added' | 'modified' | 'deleted',
  // before, after, sha (sha256 of the file on disk now, null when it is gone), binary?, redacted? }] }; 404 not the
  // person's; 409 { code: 'NO_CHECKPOINT' } the turn changed nothing; 503 RUNNER_STARTING / SANDBOX_NOT_ANSWERING.
  getLetsCodeMessageReview: (repoId, messageId) =>
    api.get(`/lets-code/projects/${repoId}/messages/${messageId}/review/`, { noCache: true }),
  // How the project is installed, built, tested, linted, type-checked and run, and its port: filled in by the Coding
  // Agent from commands that worked, editable by the person. { facts: { install, build, test, lint, typecheck, serve, port }, updated_at }
  getProjectFacts: (repoId) => api.get(`/lets-code/projects/${repoId}/facts/`, { noCache: true }),
  saveProjectFacts: (repoId, facts) => api.put(`/lets-code/projects/${repoId}/facts/`, { facts }),

  // Let's Code — deploy to the person's own Vercel account (ADM-1203). The token never reaches the browser.
  getVercelConnection: () => api.get('/lets-code/vercel/connection/', { noCache: true }),   // { configured, connected, account_name, is_team, needs_reconnect }
  startVercelConnect: () => api.post('/lets-code/vercel/connect/'),   // { url } for the connect popup
  disconnectVercel: () => api.delete('/lets-code/vercel/connection/'),   // { disconnected, removed_on_vercel }
  deployToVercel: (repoId, body) => api.post(`/lets-code/projects/${repoId}/vercel/deploy/`, body),   // { target, confirm } → 202 deploy
  getVercelDeployments: (repoId) => api.get(`/lets-code/projects/${repoId}/vercel/deployments/`, { noCache: true }),   // { deployments, connection }
  getVercelDeployment: (repoId, depId, { log = false } = {}) => api.get(`/lets-code/projects/${repoId}/vercel/deployments/${depId}/`, { params: log ? { log: 1 } : {}, noCache: true }),
  cancelVercelDeployment: (repoId, depId) => api.post(`/lets-code/projects/${repoId}/vercel/deployments/${depId}/cancel/`),
  deleteVercelDeployment: (repoId, depId) => api.delete(`/lets-code/projects/${repoId}/vercel/deployments/${depId}/`),   // its URL stops working
  removeVercelProject: (repoId) => api.delete(`/lets-code/projects/${repoId}/vercel/project/`),   // the site goes offline: every deployment, domain and env var
  getVercelDomains: (repoId) => api.get(`/lets-code/projects/${repoId}/vercel/domains/`, { noCache: true }),   // { domains: [{ name, verified, configured, dns, verification }] }
  addVercelDomain: (repoId, name) => api.post(`/lets-code/projects/${repoId}/vercel/domains/`, { name }),
  verifyVercelDomain: (repoId, name) => api.post(`/lets-code/projects/${repoId}/vercel/domains/${encodeURIComponent(name)}/`),
  removeVercelDomain: (repoId, name) => api.delete(`/lets-code/projects/${repoId}/vercel/domains/${encodeURIComponent(name)}/`),
  getVercelEnv: (repoId) => api.get(`/lets-code/projects/${repoId}/vercel/env/`, { noCache: true }),   // { env: [{ id, key, target, type }] } (never a value)
  setVercelEnv: (repoId, items) => api.post(`/lets-code/projects/${repoId}/vercel/env/`, { items }),   // [{ key, value, target }] → { saved, failed }
  deleteVercelEnv: (repoId, envId) => api.delete(`/lets-code/projects/${repoId}/vercel/env/${encodeURIComponent(envId)}/`),
  importVercelEnv: (repoId, path, target) => api.post(`/lets-code/projects/${repoId}/vercel/env/import/`, { path, target }),   // keys only back

  // Context Files
  getConversations: (params) => api.get('/conversations/', { params }),
  getConversation: (id) => api.get(`/conversations/${id}/`),
  // Every recorded result of these tools in one of the person's conversations, oldest first: { results: [{ tool,
  // tool_call_id, ref, status, at, output | error }] } (ADM-1467: the builder's test-run cards after a reload).
  getConversationToolResults: (id, tools) => api.get(`/conversations/${id}/tool-results/`, { params: { tools: tools.join(',') } }),
  // "Compact now" (Claude Code's /compact): 202 when queued; a refusal answers { error, code } in words. `instructions`
  // (optional, at most 2,000 characters) is what the summary should focus on (`/compact focus on the auth fix`).
  compactConversation: (id, instructions = '') => api.post(`/conversations/${id}/compact/`,
    instructions ? { instructions } : {}),
  // Older pages of one thread. The conversation endpoint returns only the most recent window, so a
  // long chat opens fast; this walks backwards from the oldest message the client holds.
  // `before` is an EXCLUSIVE message id (cursor, not an offset — safe while messages are appended).
  getConversationMessages: (id, params) => api.get(`/conversations/${id}/messages/`, { params }),
  createConversation: (data) => api.post('/conversations/', data),
  updateConversation: (id, data) => api.patch(`/conversations/${id}/`, data),
  deleteConversation: (id) => api.delete(`/conversations/${id}/`),
  // File a chat in a project, or take it out (projectId null). Ownership is checked server-side.
  moveConversation: (id, projectId) => api.post(`/conversations/${id}/move/`, { project: projectId }),

  // ── Chat projects: folders of chats, private to their owner (CHAT_PROJECTS_PLAN.md) ──
  getChatProjects: () => api.get('/chat-projects/'),
  getChatProject: (id) => api.get(`/chat-projects/${id}/`),
  // A project's files: every chat in the project can search them. Removed with deleteGenericFile(fileId).
  // With `{ limit, offset }` the answer is one page ({count, next, previous, results}); without, every file.
  getChatProjectFiles: (id, params, config = {}) => api.get(`/chat-projects/${id}/files/`, { ...config, params }),
  uploadChatProjectFile: (id, file) => {
    const formData = new FormData()
    formData.append('file', file)
    return api.post(`/chat-projects/${id}/files/`, formData, { headers: { 'Content-Type': 'multipart/form-data' } })
  },
  createChatProject: (data) => api.post('/chat-projects/', data),
  updateChatProject: (id, data) => api.patch(`/chat-projects/${id}/`, data),
  // deleteChats=false moves the project's chats back to recent chats (the default).
  deleteChatProject: (id, deleteChats = false) =>
    api.delete(`/chat-projects/${id}/`, { params: deleteChats ? { delete_chats: 1 } : {} }),

  // ── Conversation sharing (ChatGPT-style links) ──────────────────────────────────────────
  // Owner surface. Creating a link FREEZES a snapshot — messages sent afterwards stay private
  // until the owner explicitly refreshes the link.
  getConversationShares: (conversationId) => api.get(`/conversations/${conversationId}/share/`),
  createConversationShare: (conversationId, data = {}) =>
    api.post(`/conversations/${conversationId}/share/`, data),
  getMyShares: () => api.get('/shares/'),
  updateShare: (token, data) => api.patch(`/shares/${token}/`, data),
  revokeShare: (token) => api.delete(`/shares/${token}/`),
  // Public surface — `share/` (singular) is anonymous-readable; it must NEVER be confused with
  // the owner-only `shares/` (plural) routes above.
  getSharedConversation: (token) => api.get(`/share/${token}/`),
  forkSharedConversation: (token, data = {}) => api.post(`/share/${token}/fork/`, data),

  // Durable thumbs up/down on ONE assistant message. Pass value:null to clear.
  setMessageFeedback: (messageId, payload) => api.post(`/messages/${messageId}/feedback/`, payload),

  uploadContextFile: (conversationPk, file, agentId = null) => {
    const formData = new FormData()
    formData.append('file', file)
    if (agentId) {
      formData.append('agent_profile_id', agentId)
    }

    // If agentId is provided, we can use a direct endpoint or the same one if generic
    // But since current URL is /conversations/:id/files/, we need a generic one or assume conversationPk is null
    // Let's use the generic viewset if no conversationPk, but our URLs are nested.
    // Actually, I didn't add a generic router for files.
    // I should probably add a generic path or assume conversationPk might be 'agent' placeholder?
    // BETTER: Use a new generic endpoint in api.js?
    // Wait, the backend logic I added to ContextFileViewSet creates a generic endpoint if I register it.
    // Let's assume I need to register strict /context_files/ endpoint in urls.py for this to work clean.
    // For now, let's keep the nested URL for conversation, and use a different strategy or Assume user adds generic route.

    // Changing strategy: I will assume I added `router.register(r'context_files', ...)` or similiar.
    // But I didn't. I only modified the ViewSet code.
    // I need to register the generic route in urls.py first.
    // Let's modify api.js assuming the route exists as /agents/:id/files/ or /context_files/

    // Let's assume /context_files/ for generic access
    let url = `/conversations/${conversationPk}/files/`
    if (agentId && !conversationPk) {
      // Generic endpoint required.
      // Pass.
    }
    return api.post(url, formData, {
      headers: {
        'Content-Type': 'multipart/form-data'
      }
    })
  },
  // RE-WRITING properly below
  uploadAgentFile: (agentId, file) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('agent_profile', agentId);
    // We need a generic endpoint. I will add 'context_files' to router in next step.
    return api.post('/context_files/', formData, { headers: { 'Content-Type': 'multipart/form-data' } });
  },
  // Emulator Inspector: real per-turn debug logs (exact prompt the model received + response).
  getAgentDebugLogs: (agentId, params) => api.get(`/agents/${agentId}/debug-logs/`, { params }),

  // ── Publish lifecycle ──
  publishAgent: (id) => api.post(`/agents/${id}/publish/`),
  unpublishAgent: (id) => api.post(`/agents/${id}/unpublish/`),
  pauseAgent: (id, reason) => api.post(`/agents/${id}/pause/`, { reason }),
  unpauseAgent: (id) => api.post(`/agents/${id}/unpause/`, {}),
  // One call: the server copies the agent into a new DRAFT owned by the caller and returns it (201).
  duplicateAgent: (id) => api.post(`/agents/${id}/duplicate/`, {}),
  // ── Admin: SYSTEM-wide Guardrails & Approvals floor (GlobalAgentPolicy). GET any authed user; PATCH staff-only. ──
  // ── Sandbox network policy (staff). What a sandbox may reach on the internet. ──
  getSandboxNetworkPolicies: (params = {}) => api.get('/admin/sandbox/network-policies/', { params }),
  saveSandboxNetworkPolicy: (data) => api.post('/admin/sandbox/network-policies/upsert/', data),
  deleteSandboxNetworkPolicy: (id) => api.delete(`/admin/sandbox/network-policies/${id}/`),

  getGlobalAgentPolicy: () => api.get('/global-agent-policy/'),
  updateGlobalAgentPolicy: (data) => api.patch('/global-agent-policy/', data),
  // ── Org-tier Guardrails & Approvals (OrgAgentPolicy). GET any member; PATCH org owner/admin. ──
  getOrgAgentPolicy: (params = {}) => api.get('/org-agent-policy/', { params }),
  updateOrgAgentPolicy: (data) => api.patch('/org-agent-policy/', data),
  // ── Agent builder + monitoring (Screens 18 / 10) ──
  getAgentGuardrails: (id) => api.get(`/agents/${id}/guardrails/`),
  getAgentActionUsage: (id, params = {}) => api.get(`/agents/${id}/action-usage/`, { params }),
  // ── Web Intelligence (WEB_SEARCH broker) ──
  // The model list is capability-VERIFIED only (never "every model from this provider"); saving goes
  // through its own validated endpoint, not the generic agent PATCH, so an unsupported search model
  // is rejected server-side (400 WEB_SEARCH_MODEL_UNSUPPORTED) instead of failing at runtime.
  getWebSearchModels: () => api.get('/models/web-search/'),
  probeWebSearchModel: (provider, model_id) => api.post('/models/web-search/probe/', { provider, model_id }),
  getAgentWebIntelligence: (id) => api.get(`/agents/${id}/web-intelligence/`),
  updateAgentWebIntelligence: (id, data) => api.patch(`/agents/${id}/web-intelligence/`, data),
  getAgentMonitoring: (id) => api.get(`/agents/${id}/monitoring/`),
  rollbackAgent: (id) => api.post(`/agents/${id}/rollback/`),
  // ── Tools Library (Screen 24) ──
  getTools: (params) => api.get('/tools/', { params }),
  getToolCatalog: (params) => api.get('/tools/catalog/', { params }),
  getToolDetail: (name) => api.get(`/tools/${name}/`),
  updateTool: (name, data) => api.post(`/tools/${name}/update/`, data),
  getToolAgents: (name) => api.get(`/tools/${name}/agents/`),
  registerRemoteTool: (data) => api.post('/tools/register/remote/', data),
  deleteTool: (name) => api.delete(`/tools/${name}/delete/`),   // the route answers DELETE only
  // ── Templates ──
  listAgentTemplates: () => api.get('/agents/templates/'),
  saveAgentAsTemplate: (id, data) => api.post(`/agents/${id}/save-as-template/`, data),
  createAgentFromTemplate: (data) => api.post('/agents/from-template/', data),
  // ── Public share / webchat deploy ──
  getAgentShare: (id) => api.get(`/agents/${id}/share/`),
  enableAgentShare: (id) => api.post(`/agents/${id}/share/enable/`),
  disableAgentShare: (id) => api.post(`/agents/${id}/share/disable/`),
  regenerateAgentShare: (id) => api.post(`/agents/${id}/share/regenerate/`),
  updateAgentShareSettings: (id, data) => api.patch(`/agents/${id}/share/`, data),
  // Public (no auth): the webchat widget / public chat page reads this by share token.
  getPublicAgentConfig: (token) => api.get(`/public/agents/${token}/config.json`),
  // Confirm + (re)build the RAG index for an uploaded knowledge document.
  // Queues a Celery embed job; live progress streams over the knowledge-index WS.
  indexAgentFile: (fileId) => api.post(`/context_files/${fileId}/index/`),
  // Poll fallback for index status (WS push is primary).
  getAgentFileStatus: (fileId) => api.get(`/context_files/${fileId}/status/`),
  // ── Standalone user-scoped Knowledge & RAG (KnowledgeSource-backed, assignable to any agent) ──
  listKnowledge: (scope, config = {}) => api.get('/knowledge/', { ...config, params: scope ? { scope } : {} }),
  getKnowledge: (id) => api.get(`/knowledge/${id}/`),
  deleteKnowledge: (id) => api.delete(`/knowledge/${id}/`),
  uploadKnowledgeFile: (file, name) => {
    const fd = new FormData();
    fd.append('file', file);
    if (name) fd.append('name', name);
    return api.post('/knowledge/', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
  },
  // Website resource: reuses the SAME crawl pipeline as the agent editor, anchored to a KnowledgeSource.
  crawlKnowledgeWebsite: (data) => api.post('/web_sources/discover/', { ...data, standalone: true }),
  exportKnowledge: (id) => api.get(`/knowledge/${id}/export/`, { responseType: 'blob' }),
  // List the current user's assignable KnowledgeSources for the agent editor picker.
  listUserKnowledgeSources: () => api.get('/knowledge/'),

  // ── Website knowledge sources (crawl → index → RAG). Live progress on the knowledge-index WS. ──
  discoverWebSource: (data) => api.post('/web_sources/discover/', data),
  getWebSource: (id) => api.get(`/web_sources/${id}/`),
  listWebSources: (agentId) => api.get('/web_sources/', { params: { agent_id: agentId } }),
  addWebSource: (id, data) => api.post(`/web_sources/${id}/add/`, data),
  reindexWebSource: (id) => api.post(`/web_sources/${id}/reindex/`),
  cancelWebSource: (id) => api.post(`/web_sources/${id}/cancel/`),
  deleteWebSource: (id) => api.delete(`/web_sources/${id}/`),
  getWebSourcePages: (id, params = {}) => api.get(`/web_sources/${id}/pages/`, { params }),
  addWebSourcePages: (id, urls) => api.post(`/web_sources/${id}/add_pages/`, { urls }),
  setWebSourceRecrawl: (id, recrawl_schedule) => api.post(`/web_sources/${id}/set_schedule/`, { recrawl_schedule }),
  // Approved URL / YouTube document ingestion (SSRF-gated → DocumentSource → MarkItDown). YouTube URLs
  // enter here too (captions-first). payload: { url, scope?, agent_id?, conversation_id? }.
  addDocumentUrl: (payload) => api.post('/document_sources/url/', payload),
  getDocumentSource: (id) => api.get(`/document_sources/${id}/`),
  listDocumentSources: (params = {}) => api.get('/document_sources/', { params }),
  // ── Attached (shared) knowledge bases: reuse a file/website from the owner's OTHER agents ──
  getAgentKnowledgeLibrary: (agentId) => api.get(`/agents/${agentId}/knowledge-library/`),
  getAgentKnowledgeAttachments: (agentId) => api.get(`/agents/${agentId}/knowledge-attachments/`),
  attachAgentKnowledge: (agentId, payload) => api.post(`/agents/${agentId}/knowledge-attachments/`, payload),
  detachAgentKnowledge: (agentId, payload) => api.post(`/agents/${agentId}/knowledge-attachments/detach/`, payload),
  refreshAgentKnowledge: (agentId, payload = {}) => api.post(`/agents/${agentId}/knowledge-attachments/refresh/`, payload),
  uploadConversationFile: (conversationPk, file) => {
    const formData = new FormData();
    formData.append('file', file);
    return api.post(`/conversations/${conversationPk}/files/`, formData, { headers: { 'Content-Type': 'multipart/form-data' } });
  },
  // ── Voice input (chat mic) ────────────────────────────────────────────────────────────────────
  // Speech is transcribed SERVER-SIDE by the agent's own Audio-transcription model — the browser's
  // Web Speech API is deliberately not used, because it ships the user's voice to Google/Microsoft.
  // getVoiceInput says whether the mic may be enabled at all (a model must be assigned to the agent).
  getVoiceInput: (agentId) => api.get(`/agent-profiles/${agentId}/voice-input/`),
  // A recording is not sent here: it is uploaded as a chat file and sent as a voice note over the chat socket
  // (VOICE_NOTES_PLAN.md), where the server hears it.
  getContextFiles: (conversationPk) => api.get(`/conversations/${conversationPk}/files/`),
  // Media gallery: generated + uploaded images/video for this conversation (scope='conversation') or
  // every conversation of this agent (scope='agent'). Optional source/type filters. Returns { media: [] }.
  getConversationMedia: (conversationPk, params = {}) =>
    api.get(`/conversations/${conversationPk}/media/`, { params }),
  deleteContextFile: (conversationPk, fileId) => api.delete(`/conversations/${conversationPk}/files/${fileId}/`),
  deleteGenericFile: (fileId) => api.delete(`/context_files/${fileId}/`),

  // Workflow Builder — node-canvas graphs (/api/workflow-graphs/).
  // With `{ limit, offset }` one page ({count, next, previous, results}); without, every workflow (the
  // Workflow Builder's sub-workflow picker needs them all).
  getWorkflowGraphs: (params, config = {}) => api.get('/workflow-graphs/', { ...config, params }),

  // Standalone Schedules page (/dashboard/schedules).
  // List is cross-agent (AgentSchedule rows come back as `as_<id>` with agent_name).
  // Create is agent-scoped (an AgentSchedule always belongs to one agent).
  listSchedules: (params = {}) => api.get('/schedules/', { params }),
  createAgentSchedule: (agentId, payload) => api.post(`/agents/${agentId}/schedules/`, payload),
  updateSchedule: (id, payload) => api.put(`/schedules/${id}/`, payload),
  deleteSchedule: (id) => api.delete(`/schedules/${id}/`),
  runSchedule: (id) => api.post(`/schedules/${id}/run/`),
  getScheduleRuns: (id) => api.get(`/schedules/${id}/runs/`),
  getScheduleRunDetail: (id, runId) => api.get(`/schedules/${id}/runs/${runId}/`),
  getWorkflowGraph: (id) => api.get(`/workflow-graphs/${id}/`),
  // One-shot load for the canvas: the graph + all graphs (subflow picker) + agents.
  getWorkflowGraphBundle: (id) => api.get(`/workflow-graphs/${id}/bundle/`),
  createWorkflowGraph: (payload) => api.post('/workflow-graphs/', payload),
  saveWorkflowGraph: (id, payload) => api.put(`/workflow-graphs/${id}/`, payload),
  deleteWorkflowGraph: (id) => api.delete(`/workflow-graphs/${id}/`),
  validateWorkflowGraph: (id, graph) => api.post(`/workflow-graphs/${id}/validate/`, { graph }),
  runWorkflowGraph: (id, payload = {}) => api.post(`/workflow-graphs/${id}/run/`, payload),
  // ADM-1581: the tickets Run may start a Jira, GitHub or Linear triggered workflow on (q, cursor, node, dry_run).
  workflowGraphTickets: (id, params = {}) => api.get(`/workflow-graphs/${id}/tickets/`, { params }),
  getWorkflowGraphRuns: (id, params) => api.get(`/workflow-graphs/${id}/runs/`, { params }),
  getWorkflowGraphRun: (runId) => api.get(`/workflow-graph-runs/${runId}/`),
  cancelWorkflowGraphRun: (runId) => api.post(`/workflow-graph-runs/${runId}/cancel/`),
  rerunWorkflowGraphRun: (runId, fromNode = null) =>
    api.post(`/workflow-graph-runs/${runId}/rerun/`, fromNode ? { from_node: fromNode } : {}),
  approveWorkflowGraphRun: (runId, nodeId, decision) =>
    api.post(`/workflow-graph-runs/${runId}/approve/`, { node_id: nodeId, decision }),
  // C: metrics, version history, export/import, starter templates
  getWorkflowGraphMetrics: (id) => api.get(`/workflow-graphs/${id}/metrics/`),
  // A Run agent step's "Used by N workflows" (ADM-1465): the active workspace's workflows (X-Workspace-ID) whose Run
  // agent step uses the agent -> { agent, workflows, this_workflow } (whether `workflowId` is one of them). 404 for an
  // agent the person may not use.
  // ADM-1523: the built-in Workflow Agent the Workflow Builder's AI panel chats with.
  getWorkflowBuilderAgent: () => api.get('/workflow-graphs/builder-agent/'),
  getWorkflowAgentUsage: (agentId, workflowId = null) =>
    api.get('/workflow-graphs/agent-usage/', { params: { agent: agentId, ...(workflowId ? { workflow: workflowId } : {}) } }),
  // An AI Agent's Skills + (ADM-1549): the built-in skills and the person's own skills of the active workspace
  // (X-Workspace-ID) -> { workspace, skills: [{ id, name, description, source: 'builtin' | 'workspace' }] }.
  getWorkflowAiSkills: () => api.get('/workflow-graphs/ai-skills/', { noCache: true }),
  // A Webhook / Connector trigger's signing secret, owner only (ADM-1399): reveal it, or rotate it (the old one stops
  // working at once). Each call is audited; the page keeps the value only while it is shown.
  getWorkflowTriggerSecret: (id, nodeId) => api.get(`/workflow-graphs/${id}/triggers/${encodeURIComponent(nodeId)}/secret/`),
  rotateWorkflowTriggerSecret: (id, nodeId) => api.post(`/workflow-graphs/${id}/triggers/${encodeURIComponent(nodeId)}/secret/`),
  // ADM-1487: `format` aadml | n8n | make | zapier answers { format, filename, data, report }; without it, AADML's own
  // document as before.
  exportWorkflowGraph: (id, format) => (format ? api.get(`/workflow-graphs/${id}/export/`, { params: { format }, noCache: true })
    : api.get(`/workflow-graphs/${id}/export/`)),
  // The builder's frame (ADM-1413 plan §10.2): the workflow's settings and Explain.
  patchWorkflowGraph: (id, data) => api.patch(`/workflow-graphs/${id}/`, data),
  explainWorkflowGraph: (id) => api.post(`/workflow-graphs/${id}/explain/`),
  // ── ADM-1413 workflow folders, labels, templates ─────────────────────────
  // One workspace per call (the X-Workspace-ID header, as the Data Tables calls). Lists answer
  // { workspace, can_edit, folders: [{ id, name, workflow_count }] } and { workspace, can_edit, colors, labels: [{ id,
  // name, color, workflow_count }] }; a refusal is { error, code } (403 forbidden_role, 404 not_found, 409 name_taken).
  getWorkflowFolders: () => api.get('/workflow-folders/', { noCache: true }),
  createWorkflowFolder: (name) => api.post('/workflow-folders/', { name }),
  renameWorkflowFolder: (id, name) => api.patch(`/workflow-folders/${id}/`, { name }),
  deleteWorkflowFolder: (id) => api.delete(`/workflow-folders/${id}/`),
  getWorkflowLabels: () => api.get('/workflow-labels/', { noCache: true }),
  createWorkflowLabel: ({ name, color }) => api.post('/workflow-labels/', color ? { name, color } : { name }),
  updateWorkflowLabel: (id, payload) => api.patch(`/workflow-labels/${id}/`, payload),
  deleteWorkflowLabel: (id) => api.delete(`/workflow-labels/${id}/`),
  // { folder: <id> | null } -> { folder: { id, name } | null }
  moveWorkflowToFolder: (id, folder) => api.post(`/workflow-graphs/${id}/folder/`, { folder: folder ?? null }),
  // { labels: [ids] } -> { labels: [{ id, name, color }] }
  setWorkflowLabels: (id, labels) => api.put(`/workflow-graphs/${id}/labels/`, { labels }),
  // Templates (plan §10.1): `{ scope: 'team' }` for the workspace's own ones (each also has id, created_by, created_at,
  // can_delete); none for the public ones. Items: [{ key, name, description, requires, apps: [app keys], used }].
  getWorkflowTemplates: (params = {}) => api.get('/workflow-graph-templates/', { params, noCache: true }),
  // { workflow: <workflow public id>, name, description } -> 201 the team template
  createWorkflowTemplate: (payload) => api.post('/workflow-graph-templates/', payload),
  // 204; the template's creator or a workspace admin (the server decides)
  deleteWorkflowTemplate: (id) => api.delete(`/workflow-graph-templates/${id}/`),
  // ── end ADM-1413 workflow folders, labels, templates ──
  // ADM-1487: a FormData (a `file`) or an object ({ text | data | graph, format, zap, name }). Without `confirm` the
  // answer is the preview { format, name, graph, report, valid, errors, connections }; with `confirm: true` the workflow
  // is made in the active workspace (the X-Workspace-ID header) and answered 201.
  // A file (the import dialog's FormData) goes as multipart: under the instance's default application/json, axios turns
  // a FormData into JSON and the file into {}, so the server read no file ("Choose a file or paste the workflow JSON",
  // live 2026-12-09). An object (Copy, older callers) stays JSON.
  importWorkflowGraph: (payload) => (payload instanceof FormData
    ? api.post('/workflow-graphs/import/', payload, { headers: { 'Content-Type': 'multipart/form-data' } })
    : api.post('/workflow-graphs/import/', payload)),
  getWorkflowGraphVersions: (id, params) => api.get(`/workflow-graphs/${id}/versions/`, { params }),
  restoreWorkflowGraphVersion: (id, versionId) =>
    api.post(`/workflow-graphs/${id}/versions/${versionId}/restore/`),
  // Roll back (ADM-1413): make an earlier version live again as the next version; the draft is not touched.
  rollbackWorkflowGraphVersion: (id, versionId) =>
    api.post(`/workflow-graphs/${id}/versions/${versionId}/rollback/`),
  // What runs the workflow now (ADM-1351 phase 4), read before publishing: { workflow, items: [{ kind, id, name, state,
  // version }], counts, not_shown, total, confirm, message, notes }. The view right; 404 for anyone else.
  getWorkflowGraphImpact: (id) => api.get(`/workflow-graphs/${id}/impact/`),
  // ADM-1582: the Workflow Agent's newest proposal still waiting for the person, and their answer to each change.
  getWaitingWorkflowProposal: (id, conversationId) =>
    api.get(`/workflow-graphs/${id}/proposals/waiting/`, { params: { conversation: conversationId }, noCache: true }),
  saveWorkflowProposalDecisions: (id, proposalId, decisions) =>
    api.post(`/workflow-graphs/${id}/proposals/${proposalId}/decision/`, { decisions }),
  getWorkflowMcpCatalog: () => api.get('/workflow-graphs/mcp-catalog/'),
  // The step picker's apps (ADM-1413, plan §9.2): { apps: [{ key, name, kind, icon, logo_url, connected, connect,
  // category, popularity, sections: [{ title, actions: [{ tool, label, description, approval_required, kind,
  // server_id, tool_name }] }] }], starred: { apps: [key], actions: [tool] } }. Only what the person can see. Never
  // cached here: a connection or a star changes it.
  getWorkflowApps: () => api.get('/workflow-apps/', { noCache: true }),
  // Star or unstar an app (`tool` empty) or one of its actions, for the person only. Both answer the new `starred`.
  starWorkflowApp: (appKey, tool = '') => api.post('/workflow-apps/stars/', { app_key: appKey, tool: tool || '' }),
  unstarWorkflowApp: (appKey, tool = '') => api.delete('/workflow-apps/stars/', { data: { app_key: appKey, tool: tool || '' } }),
  // The step registry (ADM-1351, D4): every step type's category, settings fields, defaults, outputs and inputs. The
  // builder reads it once per page session (config/wfStepRegistry.js), so it is not in _CACHE_TTL.
  getWorkflowStepTypes: () => api.get('/workflow-graphs/step-types/'),
  // A tool's inputs (ADM-1470): { tool, inputs: [{ name, type, required, description, enum, enum_labels, default,
  // required_when, wrapper }] }; `enum` may be the person's own list (their video models). 404 for a tool the person
  // may not use. Kept per workspace and tool by components/workflows/settings/toolInputs.js, so never cached here.
  getWorkflowToolInputs: (tool, serverId = null) => api.get('/workflow-graphs/tool-inputs/', { params: serverId == null || serverId === '' ? { tool } : { tool, server_id: serverId }, noCache: true }),
  // Each app step's connection (ADM-1471 C): { workflow, workspace, steps: [...], refs: { <ref>: status } }, judged in
  // the workflow's own workspace. A sign-in changes it with no SPA write, so never cached (workflows/wfConnections.js).
  getWorkflowConnections: (graph, refs = []) =>
    api.get('/workflow-graphs/connections/', { params: { graph, ref: refs.join(',') }, noCache: true }),
  // A schedule step's settings in words, its next 3 runs (UTC ISO) and its problems, from the rule the scheduler fires
  // (ADM-1354). Reads nothing stored; asked while the person picks, so never cached.
  previewWorkflowSchedule: (data) => api.post('/workflow-graphs/schedule-preview/', { data }),
  // Vision workflows (ADM-1351): the models a Find objects step may use ({ models: [{ value, label, kind }] }), an image
  // uploaded for a run (JPEG, PNG or WebP up to 15 MB; 201 { image: { kind, id, width, height } }), and a 15-minute link
  // to an image of a run (never cached: the link expires).
  getWorkflowVisionModels: (id) => api.get(`/workflow-graphs/${id}/vision-models/`),
  uploadWorkflowImage: (id, file) => {
    const form = new FormData()
    form.append('file', file)
    return api.post(`/workflow-graphs/${id}/images/`, form, { headers: { 'Content-Type': 'multipart/form-data' } })
  },
  getWorkflowImage: (imageId) => api.get(`/workflow-graphs/images/${encodeURIComponent(imageId)}/`),
  // The Run panel of a frame workflow (ADM-1448 Phase 4, ADM-1517; backend workflow_preview_views.py, contract
  // agentic-docs/WORKFLOW_BUILDER_LIVE_RUN_CONTRACT.md): Photo / Video / Webcam / Camera tests of the DRAFT on screen
  // (`graph`, the whole draft) with its Parameters (`inputs`). A test raises no event and writes nothing but what the
  // person saves (pause and draw); its model calls are charged to the person testing. Never cached. Every endpoint the
  // panel calls is here (src/components/workflows/WfRunPanel.vue and runTest.js); its socket is built with socketUrl.
  previewWorkflowPhoto: (id, { file, graph, inputs }) => {
    const form = new FormData()
    form.append('file', file)
    if (graph) form.append('graph', JSON.stringify(graph))
    if (inputs) form.append('inputs', JSON.stringify(inputs))
    return api.post(`/workflow-graphs/${id}/preview/photo/`, form, { headers: { 'Content-Type': 'multipart/form-data' } })
  },
  // `frameSize` (ADM-1531): the picture size the models look at, a value of the cameras answer's frame_sizes ('720p').
  // The session answers its `short_side`: the page sends each webcam frame no larger.
  openWorkflowPreviewSession: (id, { graph, inputs, fps, frameSize }) => api.post(`/workflow-graphs/${id}/preview/sessions/`, {
    graph, inputs, ...(fps ? { fps } : {}), ...(frameSize ? { frame_size: frameSize } : {}),
  }),
  // One webcam frame: `sendId` and `sentAt` (this browser's clock, epoch ms) come back in its answer, to place its boxes.
  sendWorkflowPreviewFrame: (id, session, blob, { sendId, sentAt } = {}) => {
    const form = new FormData()
    form.append('file', blob, 'frame.jpg')
    if (sendId) form.append('send_id', String(sendId))
    if (Number.isFinite(sentAt)) form.append('sent_at', String(Math.round(sentAt)))
    return api.post(`/workflow-graphs/${id}/preview/sessions/${encodeURIComponent(session)}/frames/`, form, { headers: { 'Content-Type': 'multipart/form-data' } })
  },
  setWorkflowPreviewSessionRate: (id, session, fps) => api.post(`/workflow-graphs/${id}/preview/sessions/${encodeURIComponent(session)}/rate/`, { fps }),
  closeWorkflowPreviewSession: (id, session) => api.delete(`/workflow-graphs/${id}/preview/sessions/${encodeURIComponent(session)}/`),
  getWorkflowPreviewCameras: (id) => api.get(`/workflow-graphs/${id}/preview/cameras/`, { noCache: true }),
  // A test of a video of the person's Asset Library, read in place on the server (ADM-1556): its first 60 seconds, or
  // with `whole` all of it in the background at the confirmed price (`confirmTotal`, the quote's total_usd).
  previewWorkflowVideo: (id, { attachmentId, graph, inputs, fps, frameSize, listenConsent, whole, confirmTotal }) => api.post(`/workflow-graphs/${id}/preview/video/`, {
    attachment_id: attachmentId, graph, inputs, ...(fps ? { fps } : {}), ...(frameSize ? { frame_size: frameSize } : {}),
    ...(listenConsent ? { listen_consent: true } : {}), ...(whole ? { whole: true, confirm_total: confirmTotal } : {}),
  }),
  // Large uploads into the Asset Library, in parts straight to the bucket (ADM-1556; src/services/libraryUploads.js).
  listLibraryUploads: () => api.get('/library/uploads/', { noCache: true }),
  startLibraryUpload: (body) => api.post('/library/uploads/', body),
  getLibraryUpload: (upload) => api.get(`/library/uploads/${encodeURIComponent(upload)}/`, { noCache: true }),
  libraryUploadLinks: (upload, numbers) => api.post(`/library/uploads/${encodeURIComponent(upload)}/links/`, { numbers }),
  completeLibraryUpload: (upload) => api.post(`/library/uploads/${encodeURIComponent(upload)}/complete/`),
  cancelLibraryUpload: (upload) => api.delete(`/library/uploads/${encodeURIComponent(upload)}/`),
  listLibraryVideos: (params) => api.get('/library/', { params: { origin: 'aadml', type: 'video', source: 'uploaded', ...params }, noCache: true }),
  quoteWorkflowVideo: (id, { attachmentId, graph, fps }) => api.post(`/workflow-graphs/${id}/preview/video/quote/`, { attachment_id: attachmentId, graph, ...(fps ? { fps } : {}) }),
  // The person's whole-video analyses of this workflow, which run on after the page closes (ADM-1556).
  listWorkflowPreviewTests: (id) => api.get(`/workflow-graphs/${id}/preview/tests/`, { noCache: true }),
  previewWorkflowStream: (id, { source, graph, inputs, fps, frameSize, listenConsent }) => api.post(`/workflow-graphs/${id}/preview/stream/`, {
    source, graph, inputs, ...(fps ? { fps } : {}), ...(frameSize ? { frame_size: frameSize } : {}), ...(listenConsent ? { listen_consent: true } : {}),
  }),
  getWorkflowPreviewTest: (id, test, after) => api.get(`/workflow-graphs/${id}/preview/tests/${encodeURIComponent(test)}/`, { params: after != null ? { after } : {}, noCache: true }),
  stopWorkflowPreviewTest: (id, test) => api.post(`/workflow-graphs/${id}/preview/tests/${encodeURIComponent(test)}/stop/`),
  setWorkflowPreviewRate: (id, test, fps) => api.post(`/workflow-graphs/${id}/preview/tests/${encodeURIComponent(test)}/rate/`, { fps }),
  getWorkflowPreviewVideo: (id, test) => api.get(`/workflow-graphs/${id}/preview/tests/${encodeURIComponent(test)}/video/`, { noCache: true }),
  // The exact frame of a camera test at the moment shown (`at`, its wall): a JPEG, held 15 minutes; X-Frame-Wall names it.
  getWorkflowPreviewFrame: (id, test, at) => api.get(`/workflow-graphs/${id}/preview/tests/${encodeURIComponent(test)}/frame/`, { params: { at }, responseType: 'blob', noCache: true }),
  // Pause and draw: Find objects like this (`find`) or Save as a labelled photo (`savePhoto`), one at a time. A camera
  // test names its held frame (`at`); a video test or a webcam session sends the paused picture (`file`).
  drawOnWorkflowPreview: (id, { test, session, at, file, boxes, find = false, step, savePhoto = false, project }) => {
    const where = session ? `sessions/${encodeURIComponent(session)}` : `tests/${encodeURIComponent(test)}`
    const url = `/workflow-graphs/${id}/preview/${where}/drawing/`
    if (!file) return api.post(url, { at, boxes, find, save_photo: savePhoto, ...(step ? { step } : {}), ...(project ? { project } : {}) })
    const form = new FormData()
    form.append('file', file, 'frame.jpg')
    form.append('boxes', JSON.stringify(boxes))
    form.append('find', find ? 'true' : 'false')
    form.append('save_photo', savePhoto ? 'true' : 'false')
    if (step) form.append('step', step)
    if (project) form.append('project', project)
    return api.post(url, form, { headers: { 'Content-Type': 'multipart/form-data' } })
  },
  // The project "Save as a labelled photo" uses, remembered for the workflow (owner decision O2).
  getWorkflowPhotoProject: (id) => api.get(`/workflow-graphs/${id}/preview/photo-project/`, { noCache: true }),
  setWorkflowPhotoProject: (id, project) => api.put(`/workflow-graphs/${id}/preview/photo-project/`, { project }),
  // What a frame of the workflow costs, with the hourly price at 2, 5 and 10 a second (ADM-843 live_rates).
  getWorkflowFrameCost: (id, fps) => api.get(`/training-data/app/workspace/stream-workflows/${encodeURIComponent(id)}/cost/`, { params: { fps }, noCache: true }),
  // A workspace camera's live view: the relay's WebRTC and HLS addresses and a short-lived view token (ADM-843).
  getCameraLive: (cameraId, { job, again = false } = {}) => api.get(`/training-data/app/workspace/video-sources/${encodeURIComponent(cameraId)}/live/`, {
    params: job ? { job } : again ? { again: 1 } : {}, noCache: true,
  }),
  // The workspace's Training Data projects (pick where a labelled photo is saved).
  getTrainingProjects: () => api.get('/training-data/app/projects/', { noCache: true }),
  // Start from an example (ADM-1448 Phase 4; backend workflow_example_views.py): the camera examples, one with its
  // graphs, and its copy as drafts in the ACTIVE workspace (X-Workspace-ID): 201 { workflows: [rows], requires }.
  getWorkflowExamples: () => api.get('/workflow-graphs/examples/'),
  getWorkflowExample: (key) => api.get(`/workflow-graphs/examples/${encodeURIComponent(key)}/`),
  // ADM-1553 G4: `values` are the example's setup fields by `need`; with every one set, the server also turns the set on.
  copyWorkflowExample: (key, values) => api.post(`/workflow-graphs/examples/${encodeURIComponent(key)}/copy/`,
    values && Object.keys(values).length ? { values } : {}),
  // Camera workflows (ADM-1448): what the camera steps' windows pick from, read from the Training Data API of the
  // page's ACTIVE workspace (the X-Workspace-ID header; the builder refuses to read them for a workflow of another
  // workspace). The workspace's cameras ({ sources: [{ id, name, thumbnail, ... }] }: `thumbnail` is the newest still,
  // a signed link), a camera's saved zones and lines ({ zones: [{ id, name, kind, points, anchor }] }), its devices
  // ({ endpoints: [{ id, kind, name, ... }] }) and its people ({ people: [{ id, name, email, you }] }). Never cached: a
  // still's link expires and a camera's zones change on its page.
  getWorkspaceCameras: () => api.get('/training-data/app/workspace/video-sources/', { noCache: true }),
  getCameraZones: (sourceId) => api.get(`/training-data/app/workspace/video-sources/${encodeURIComponent(sourceId)}/zones/`, { noCache: true }),
  getCameraEndpoints: () => api.get('/training-data/app/workspace/camera-endpoints/', { noCache: true }),
  getWorkspacePeople: () => api.get('/training-data/app/members/', { noCache: true }),
  // The camera event list (ADM-1448 Phase 2): the names a Raise event step and a Camera event trigger of the workflow
  // pick from ({ events: [{ value, label, kind: standard | custom | in_use, description }] }, read by the workflow's
  // own workspace on the server), and a name added to the ACTIVE workspace's list ({ name, description? }; a camera
  // manager only; 409 `exists` when the name is taken). Never cached: the list changes when a name is saved.
  getWorkflowCameraEvents: (id) => api.get(`/workflow-graphs/${id}/camera-events/`, { noCache: true }),
  addCameraEventType: ({ name, description = '' }) => api.post('/training-data/app/workspace/camera-event-types/', { name, description }),
  createWorkflowGraphFromTemplate: (key, name) =>
    api.post('/workflow-graph-templates/create/', name ? { key, name } : { key }),
  // Sharing a workflow with named people (ADM-1339). Owner only; the server refuses anyone else (403) and decides
  // every ability. `role` is 'viewer' | 'runner' | 'editor'. People = the owner plus every share (approvers picker).
  getWorkflowShares: (id) => api.get(`/workflow-graphs/${id}/shares/`),
  addWorkflowShare: (id, { email, role }) => api.post(`/workflow-graphs/${id}/shares/`, { email, role }),
  updateWorkflowShare: (id, userId, role) => api.patch(`/workflow-graphs/${id}/shares/${userId}/`, { role }),
  removeWorkflowShare: (id, userId) => api.delete(`/workflow-graphs/${id}/shares/${userId}/`),
  getWorkflowPeople: (id) => api.get(`/workflow-graphs/${id}/people/`),

  // ── Workflow Data Tables (ADM-1363) ──────────────────────────────────────
  // A workspace's built-in tables. The workspace is `?workspace=` (the builder passes the workflow's own), else the
  // X-Workspace-ID header. Errors are { error, code, column?, row?, errors? }: 402 storage_unpaid (writes paused),
  // 403 forbidden_role, 404 not_found, 409 conflict / unique_violation / archived.
  getWorkflowTables: (params = {}) => api.get('/workflow-tables/', { params }),
  createWorkflowTable: (payload) => api.post('/workflow-tables/', payload),
  getWorkflowTableUsage: (params = {}) => api.get('/workflow-tables/usage/', { params }),
  getWorkflowTable: (id) => api.get(`/workflow-tables/${id}/`),
  updateWorkflowTable: (id, payload) => api.patch(`/workflow-tables/${id}/`, payload),
  // { action: 'add', column } | { action: 'rename', key, new_key?, label? } | { action: 'remove', key }
  // | { action: 'update', key, required?, unique?, label? }
  changeWorkflowTableColumns: (id, payload) => api.post(`/workflow-tables/${id}/columns/`, payload),
  archiveWorkflowTable: (id, archived) => api.post(`/workflow-tables/${id}/archive/`, { archived }),
  // `filters` is a list [{ column, op, value }], sent as JSON text; `cursor` is the previous page's next_cursor.
  getWorkflowTableRows: (id, { filters, ...params } = {}, config = {}) => api.get(`/workflow-tables/${id}/rows/`, {
    ...config, params: { ...params, ...(Array.isArray(filters) && filters.length ? { filters: JSON.stringify(filters) } : {}) },
  }),
  // { values } adds one row ({ row }); { rows: [values...] } adds several ({ count, rows }).
  addWorkflowTableRows: (id, payload) => api.post(`/workflow-tables/${id}/rows/`, payload),
  updateWorkflowTableRow: (id, rowId, values) => api.patch(`/workflow-tables/${id}/rows/${rowId}/`, { values }),
  deleteWorkflowTableRow: (id, rowId) => api.delete(`/workflow-tables/${id}/rows/${rowId}/`),
  // { row_ids } or { filters, match, dry_run, return_rows }
  deleteWorkflowTableRows: (id, payload) => api.post(`/workflow-tables/${id}/rows/delete/`, payload),
  // { confirm: true } or { dry_run: true }
  deleteAllWorkflowTableRows: (id, payload) => api.post(`/workflow-tables/${id}/rows/delete-all/`, payload),
  importWorkflowTableCsv: (id, file) => {
    const form = new FormData()
    form.append('file', file)
    return api.post(`/workflow-tables/${id}/import/`, form, { headers: { 'Content-Type': 'multipart/form-data' } })
  },
  exportWorkflowTableCsv: (id) => api.get(`/workflow-tables/${id}/export/`, { responseType: 'blob' }),

  // ── External database connections (ADM-1363) ─────────────────────────────
  // A projection never carries a secret. Writing a secret: a non-empty string sets it, null clears it, "" or a missing
  // key keeps what is stored. 404 = a connection the person cannot use, 403 = a change by a non-owner, 503 = no worker.
  getDatabaseConnections: (params = {}) => api.get('/database-connections/', { params }),
  createDatabaseConnection: (payload) => api.post('/database-connections/', payload),
  getDatabaseConnection: (id) => api.get(`/database-connections/${id}/`),
  updateDatabaseConnection: (id, payload) => api.patch(`/database-connections/${id}/`, payload),
  deleteDatabaseConnection: (id) => api.delete(`/database-connections/${id}/`),
  testDatabaseConnection: (id) => api.post(`/database-connections/${id}/test/`),
  // "Trust this server's certificate" (ADM-1374): the owner pins the certificate whose fingerprint they checked.
  trustDatabaseCertificate: (id, fingerprint) => api.post(`/database-connections/${id}/trusted-certificate/`, { fingerprint }),
  untrustDatabaseCertificate: (id) => api.delete(`/database-connections/${id}/trusted-certificate/`),
  getDatabaseConnectionSchema: (id, { fresh = false } = {}) =>
    api.get(`/database-connections/${id}/schema/`, { params: fresh ? { fresh: 1 } : {} }),
  getDatabaseConnectionShares: (id) => api.get(`/database-connections/${id}/shares/`),
  // { email } or { user_id }
  addDatabaseConnectionShare: (id, payload) => api.post(`/database-connections/${id}/shares/`, payload),
  removeDatabaseConnectionShare: (id, userId) => api.delete(`/database-connections/${id}/shares/${userId}/`),

  // ── Workflow operations (ADM-278 / P7) ───────────────────────────────────
  // Cross-workflow, unlike getWorkflowGraphRuns(id) which serves the builder for ONE workflow. An
  // operator asking "what needs me" cannot ask it of a single workflow.
  getWorkflowOpsRuns: (params = {}) => api.get('/workflow-runs/', { params }),
  getWorkflowRunTimeline: (runId) => api.get(`/workflow-graph-runs/${runId}/timeline/`),
  // ADM-1588: what each agent step of a run did (the Console's Agent tab); `{ turn }` reads one turn's steps.
  getWorkflowRunAgentActivity: (runId, params = {}) => api.get(`/workflow-graph-runs/${runId}/agent-activity/`, { params }),
  // `reuse_input` is REQUIRED for replay and has no default: reusing the original trigger payload and
  // starting fresh are materially different operations, and silence must not pick one.
  controlWorkflowRun: (runId, action, payload = {}) =>
    api.post(`/workflow-graph-runs/${runId}/control/`, { action, ...payload }),

  // Agent Chat
  startAgentChat: (agentProfileId, repositoryId = null, projectId = null) => {
    const payload = {};
    if (repositoryId) payload.repository_id = repositoryId;
    // A new chat started inside one of the person's projects.
    if (projectId) payload.project_id = projectId;
    return api.post(`/agents/${agentProfileId}/chat/`, payload);
  },

  // New Agent Knowledge
  analyzeContextFile: (fileId) => api.post(`/context_files/${fileId}/analyze/`),

  // Services
  //
  // Three dead methods lived here: `enrichActions` posted to `/services/<id>/enrich/`, which has
  // never existed; `registerService` posted to `/services/register/`, which did not exist either
  // (it does now, and the working one is defined near `createService` above); and `discoverActions`
  // (multipart) had no caller, because ServiceRegistrationModal defines its own `discoverActions`
  // that calls `discoverServiceActions`. Removed rather than left as plausible-looking wrong turns.

  // ── Agent Workspace ──
  getAgentWorkspace: (agentId) => api.get(`/agents/${agentId}/workspace/`),
  readWorkspaceFile: (agentId, path) => api.post(`/agents/${agentId}/workspace/read/`, { path }),
  deleteWorkspaceFile: (agentId, path) => api.post(`/agents/${agentId}/workspace/delete/`, { path }),
  bulkDeleteWorkspaceFiles: (agentId, paths) => api.post(`/agents/${agentId}/workspace/bulk-delete/`, { paths }),
  downloadWorkspaceFile: (agentId, path) => api.post(`/agents/${agentId}/workspace/download/`, { path }, { responseType: 'blob' }),

  // ── Content artifacts (files this chat produced or received; the chat header's Artifacts panel) ──
  // Server-side scope is always the caller's OWN + explicitly-granted artifacts; conversationId only
  // NARROWS that to one chat. Downloads go through /api/artifacts/<uuid>/download/ (session cookie).
  searchArtifacts: (opts = {}) => {
    const params = new URLSearchParams()
    if (opts.conversationId) params.set('conversation_id', String(opts.conversationId))
    if (opts.q) params.set('q', opts.q)
    if (opts.mediaType) params.set('media_type', opts.mediaType)
    if (opts.origin) params.set('origin', opts.origin)
    params.set('limit', String(opts.limit || 100))
    if (opts.offset) params.set('offset', String(opts.offset))
    return api.get(`/artifacts/search/?${params.toString()}`)
  },

  // Artifacts panel. Conversation scope is a server-side NARROWING of the caller's own + granted
  // artifacts; conversation_id on the read calls also lets a chat-bound artifact resolve through its
  // binding. Nothing here ever receives a storage path.
  getConversationArtifacts: (conversationId, opts = {}) => {
    const params = new URLSearchParams()
    params.set('limit', String(opts.limit || 50))
    if (opts.offset) params.set('offset', String(opts.offset))
    if (opts.versions) params.set('versions', opts.versions)
    if (opts.order) params.set('order', opts.order)
    if (opts.q) params.set('q', opts.q)
    if (opts.origin) params.set('origin', opts.origin)
    return api.get(`/conversations/${conversationId}/artifacts/?${params.toString()}`)
  },
  getArtifact: (uuid, conversationId) =>
    api.get(`/artifacts/${uuid}/${conversationId ? `?conversation_id=${conversationId}` : ''}`),
  getArtifactPreview: (uuid, conversationId) =>
    api.get(`/artifacts/${uuid}/preview/${conversationId ? `?conversation_id=${conversationId}` : ''}`),
  getArtifactVersions: (uuid, conversationId) =>
    api.get(`/artifacts/${uuid}/versions/${conversationId ? `?conversation_id=${conversationId}` : ''}`),
  renameArtifact: (uuid, name) => api.post(`/artifacts/${uuid}/rename/`, { name }),
  pinArtifact: (uuid, pinned = true) => api.post(`/artifacts/${uuid}/pin/`, { pinned }),
  deleteArtifact: (uuid) => api.delete(`/artifacts/${uuid}/delete/`),
  // Replays a script artifact server-side (no LLM). Long by nature — it actually runs the script — so it
  // gets the sandbox timeout plus headroom rather than the 60s default.
  rerunArtifact: (uuid) => api.post(`/artifacts/${uuid}/rerun/`, {}, { timeout: 620000 }),

  // ── Agent Workspace Routing ──
  getAgentWorkspaceRouting: (agentId, opts = {}) => {
    const params = new URLSearchParams()
    if (opts.files) params.set('files', 'true')
    if (opts.path) params.set('path', opts.path)
    const qs = params.toString()
    return api.get(`/agents/${agentId}/workspace-routing/${qs ? '?' + qs : ''}`)
  },

  // ── Secure entry: a secret an agent asked for, typed here by the person — never sent through the agent ──
  getSecureEntry: (id) => api.get(`/secure-entry/${encodeURIComponent(id)}/`),
  submitSecureEntry: (id, values) => api.post(`/secure-entry/${encodeURIComponent(id)}/`, { values }),
  declineSecureEntry: (id) => api.post(`/secure-entry/${encodeURIComponent(id)}/decline/`),
  renewSecureEntry: (id) => api.post(`/secure-entry/${encodeURIComponent(id)}/renew/`),

  // ── User Connections (OAuth Providers) ──
  getConnectionProviders: () => api.get('/connections/providers/'),
  getConnectionPresets: () => api.get('/connections/presets/'),
  getConnections: () => api.get('/connections/'),
  startConnection: (providerSlug, opts = {}) => {
    const params = new URLSearchParams()
    if (opts.scopes) params.set('scopes', opts.scopes)
    if (opts.owner) params.set('owner', opts.owner)
    const qs = params.toString()
    return api.get(`/connections/${providerSlug}/start/${qs ? '?' + qs : ''}`)
  },
  disconnectConnection: (providerSlug, opts = {}) => {
    const params = new URLSearchParams()
    if (opts.owner) params.set('owner', opts.owner)
    const qs = params.toString()
    return api.delete(`/connections/${providerSlug}/disconnect/${qs ? '?' + qs : ''}`)
  },
  configureProvider: (providerSlug, data) => api.post(`/connections/providers/${providerSlug}/configure/`, data),
  getProviderConfig: (providerSlug) => api.get(`/connections/providers/${providerSlug}/configure/`),
  createProvider: (data) => api.post('/connections/providers/create/', data),
  updateProvider: (providerSlug, data) => api.patch(`/connections/providers/${providerSlug}/`, data),
  deleteProvider: (providerSlug) => api.delete(`/connections/providers/${providerSlug}/delete/`),

  // Signal System
  getSignals: (agentId, params) => api.get(`/agents/${agentId}/signals/`, { params }),
  getSignalStats: (agentId) => api.get(`/agents/${agentId}/signals/stats/`),
  getSignalFlows: (agentId) => api.get(`/agents/${agentId}/signals/flows/`),
  getDeadLetters: (agentId) => api.get(`/agents/${agentId}/signals/dead/`),
  sendTestSignal: (agentId, data) => api.post(`/agents/${agentId}/signals/test/`, data),
  rotateSignalApiKey: (agentId) => api.post(`/agents/${agentId}/signals/api-key/`),
  cancelSignal: (agentId, signalId) => api.post(`/agents/${agentId}/signals/${signalId}/cancel/`),
  retrySignal: (agentId, signalId) => api.post(`/agents/${agentId}/signals/${signalId}/retry/`),
  // Mint a short-lived, browser-safe WebSocket chat token (auth: owner session or signal_api_key).
  mintChatToken: (agentId) => api.post(`/agents/${agentId}/chat-token/`),

  // Agent memory
  // Unified memory (new system: AgentMemory via memory_router + Memory Autopilot)
  getAgentMemory: (agentId, params) => api.get(`/agents/${agentId}/memory/`, { params }),
  getAgentMemoryActivity: (agentId) => api.get(`/agents/${agentId}/memory/activity/`),
  forgetMemory: (memoryId) => api.post('/memory/forget/', { memory_id: memoryId }),
  // Account-level Memory & Context settings (Settings → Memory) — DB control plane, no env flags.
  getMemorySettings: () => api.get('/me/memory-settings/'),
  updateMemorySettings: (data) => api.patch('/me/memory-settings/', data),

  // Account-level execution target (Settings → Sandboxes). Account-level, not per-agent: the thing being
  // chosen is a MACHINE — this user's own connected workspace — so every agent they run follows it.
  // The GET also carries LIVE connection state (`workspace_connected`, `workspace_name`), because
  // choosing the local machine while nothing is connected is savable and must be visibly flagged.
  getSandboxSettings: () => api.get('/me/sandbox-settings/'),
  updateSandboxSettings: (data) => api.patch('/me/sandbox-settings/', data),
  // Manual "Regenerate summary" — full from-rows rebuild of the user's memory digests.
  regenerateMemoryDigests: () => api.post('/me/memory/regenerate-digests/'),
  // Generated memory summaries (digests) shown next to the rows.
  getGlobalMemoryDigest: () => api.get('/me/memory/digest/'),
  getAgentMemoryDigest: (agentId) => api.get(`/agents/${agentId}/memory/summary/`),
  // Settings → Memory: the person's memory per scope (account-wide, projects, agents, shared agents, chats).
  listMemoriesByScope: (params) => api.get('/me/memories/scopes/', { params }),
  // Add an account-wide memory; edit / delete accept a memory of any of the person's own scopes.
  createGlobalMemory: (data) => api.post('/me/memories/', data),
  updateGlobalMemory: (id, data) => api.patch(`/me/memories/${id}/`, data),
  deleteGlobalMemory: (id) => api.delete(`/me/memories/${id}/`),
  // "Not helpful" on a Learned chip: retires the learned practice; the DELETE is its Undo.
  markLearnedNotHelpful: (id) => api.post(`/me/learned-practices/${id}/not-helpful/`),
  undoLearnedNotHelpful: (id) => api.delete(`/me/learned-practices/${id}/not-helpful/`),

  // ── Issues (Admin → Issues, platform administrators only; ADM-1575) ──────────────────────────────────────────
  // The queue: filters status/severity/source/kind/surface/regression/search, sort created|last_seen|occurrences.
  adminIssues: (params = {}) => api.get('/admin/issues/', { params, noCache: true }),
  adminIssue: (id) => api.get(`/admin/issues/${id}/`, { noCache: true }),
  adminIssueUpdate: (id, data) => api.patch(`/admin/issues/${id}/`, data),
  // Stored occurrences, newest first, each naming the person and the workspace (an audited cross-tenant read).
  adminIssueOccurrences: (id, params = {}) => api.get(`/admin/issues/${id}/occurrences/`, { params, noCache: true }),
  // "Copy for developer": the issue as Markdown.
  adminIssueDeveloperText: (id) => api.get(`/admin/issues/${id}/developer-text/`, { noCache: true }),
  // "Create Jira issue": 201 new, 200 already forwarded; 503 jira_not_configured, 409 jira_in_progress, 502 jira_failed.
  adminIssueCreateJira: (id) => api.post(`/admin/issues/${id}/jira/`),
  // The web app's own crash report (services/crashReporter.js): any signed-in person, the active workspace.
  reportClientError: (body) => api.post('/issues/client-errors/', body),

  // ── Budgets (Budgets page — /dashboard/budgets) ──────────────────────────
  // All calls accept an optional orgId so a multi-org user can target a specific organization. The backend
  // membership-validates it (an org the user can't access is rejected, never silently swapped).
  getOrganizations: () => api.get('/v2/orgs/'),
  getBudgetsSummary: (period, orgId) => api.get('/budgets/summary/', { params: { ...(period ? { period } : {}), ...(orgId ? { organization_id: orgId } : {}) } }),
  getBudgets: (orgId) => api.get('/budgets/', { params: orgId ? { organization_id: orgId } : {} }),
  getBudgetTargets: (orgId, scope) => api.get('/budgets/targets/', { params: { organization_id: orgId, scope_type: scope } }),
  createBudget: (data) => api.post('/budgets/', data),
  updateBudget: (id, data) => api.patch(`/budgets/${id}/`, data),
  deleteBudget: (id, orgId) => api.delete(`/budgets/${id}/`, { params: orgId ? { organization_id: orgId } : {} }),
  getBudgetStatus: (id, period, orgId) => api.get(`/budgets/${id}/status/`, { params: { ...(period ? { period } : {}), ...(orgId ? { organization_id: orgId } : {}) } }),
  getBudgetApprovals: () => api.get('/budgets/approvals/'),
  decideBudgetApproval: (eventId, decision) => api.post(`/budgets/approvals/${eventId}/decide/`, { decision }),
  getBudgetEvents: (orgId) => api.get('/budgets/events/', { params: orgId ? { organization_id: orgId } : {} }),
  getBudgetRules: (orgId) => api.get('/budget-rules/', { params: orgId ? { organization_id: orgId } : {} }),
  createBudgetRule: (data) => api.post('/budget-rules/', data),
  updateBudgetRule: (id, data) => api.patch(`/budget-rules/${id}/`, data),
  deleteBudgetRule: (id, orgId) => api.delete(`/budget-rules/${id}/`, { params: orgId ? { organization_id: orgId } : {} }),
}
