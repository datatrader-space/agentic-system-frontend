// src/composables/useWorkspace.js
//
// The active organization and workspace (ADM-1418, agentic-docs/ORG_WORKSPACE_ISOLATION_PLAN.md §3.1).
// There is ALWAYS an active workspace: a person's personal org and its "Default" workspace are just their own
// org, never a "no workspace" mode. Every HTTP call (api.js) and every socket (services/activeWorkspace.js
// socketUrl) carries it; the server checks it each time.
//
// Picking it: the stored one if the person can still open it, else the server's default for them, else the
// first one they have. Every switch is also saved as the server default, so the next device or session starts
// there.
//
// A switch reloads the page (to the same route, or the one given). That closes every socket, empties every
// store and every cache in one step, so nothing of the previous workspace can stay on screen; each socket and
// request after the reload carries the new workspace.
//
// A link that names its workspace (`?ws=<id>`: an e-mail, a notification, a copied URL; the backend builds them in
// tenancy/links.py) opens in that workspace when the person can open it (adoptLinkWorkspace, a router guard).
import { ref, computed, readonly } from 'vue'
import tenancyApi from '../services/tenancyApi'
import { clearApiCache } from '../services/api'
import {
    WORKSPACE_ID_KEY, getActiveWorkspaceId, readStoredWorkspace, storeActiveWorkspace, storeActiveWorkspaceId,
    forgetActiveWorkspace, onWorkspaceSignal,
} from '../services/activeWorkspace'

// Module-level singletons so all components share the same state
const stored = readStoredWorkspace()
const activeWorkspace = ref(stored.workspace)
const activeOrg = ref(stored.org)
const myOrgs = ref([])
const loading = ref(false)
const error = ref(null)

// The page navigation, behind one object so tests can watch it.
export const _nav = {
    reload: () => window.location.reload(),
    assign: (url) => window.location.assign(url),
}

// A recovery reload that comes back to another refusal within this window does not reload again (a loop
// guard; the person sees the error in the switcher instead).
const RECOVERY_RELOAD_GUARD_MS = 10000
const RECOVERY_KEY = 'aadml.workspaceRecoveryAt'

// The workspace this page was loaded with: what its data belongs to.
let loadedWith = getActiveWorkspaceId()

function orgList(res) {
    const d = res?.data
    return Array.isArray(d?.results) ? d.results : (Array.isArray(d) ? d : [])
}

function findWorkspace(id) {
    if (!id) return null
    for (const org of myOrgs.value) {
        for (const ws of org.workspaces ?? []) {
            if (String(ws.id) === String(id)) return { workspace: ws, org }
        }
    }
    return null
}

function setActive(workspace, org) {
    activeWorkspace.value = workspace
    activeOrg.value = org
    storeActiveWorkspace(workspace, org)
}

async function loadMyOrgs() {
    loading.value = true
    error.value = null
    try {
        const res = await tenancyApi.getMyOrgs()
        myOrgs.value = orgList(res)
    } catch (e) {
        error.value = e?.response?.data?.detail || 'Could not load organisations'
    } finally {
        loading.value = false
    }
    return myOrgs.value
}

async function saveAsDefault(id) {
    try { await tenancyApi.setDefaultWorkspace(id) } catch (e) {
        // The local choice still applies to every request; the server checks it each time.
        console.warn('[workspace] could not save the default workspace', e?.response?.status || e?.message)
    }
}

/**
 * Choose the active workspace from the loaded org list: the stored one if still listed, else the server
 * default, else the first. `exclude` is a workspace the server just refused. Saves a changed choice as
 * the server default. Returns { workspace, org } or null when the person has none.
 */
async function pickActiveWorkspace({ exclude = '' } = {}) {
    const allowed = (hit) => hit && String(hit.workspace.id) !== String(exclude)
    let hit = findWorkspace(getActiveWorkspaceId())
    if (!allowed(hit)) hit = null
    let serverDefault = ''
    const askedServer = !hit
    if (!hit) {
        try {
            const res = await tenancyApi.getDefaultWorkspace()
            serverDefault = String(res?.data?.workspace ?? '')
        } catch { /* no default: the first workspace below */ }
        const d = findWorkspace(serverDefault)
        if (allowed(d)) hit = d
    }
    if (!hit) {
        for (const org of myOrgs.value) {
            const ws = (org.workspaces ?? []).find(w => String(w.id) !== String(exclude))
            if (ws) { hit = { workspace: ws, org }; break }
        }
    }
    if (!hit) {
        activeWorkspace.value = null
        activeOrg.value = null
        error.value = 'You have no workspace you can open.'
        return null
    }
    setActive(hit.workspace, hit.org)
    // The server's default was missing, refused or not one the person can open: the choice becomes it, so
    // a request without a selector lands in the same workspace.
    if (askedServer && serverDefault !== String(hit.workspace.id)) await saveAsDefault(hit.workspace.id)
    return hit
}

function recoveryReload() {
    let last = 0
    try { last = Number(sessionStorage.getItem(RECOVERY_KEY) || 0) } catch { /* storage off */ }
    if (Date.now() - last < RECOVERY_RELOAD_GUARD_MS) {
        error.value = 'This workspace could not be opened. Pick another workspace.'
        return false
    }
    try { sessionStorage.setItem(RECOVERY_KEY, String(Date.now())) } catch { /* storage off */ }
    _nav.reload()
    return true
}

// ── App start / sign-in ───────────────────────────────────────────────────────────────────────────────
let ensuring = null
/** Load the org list and settle the active workspace. Reloads only if the stored one is gone. */
function ensureActiveWorkspace() {
    if (ensuring) return ensuring
    ensuring = (async () => {
        const before = getActiveWorkspaceId()
        await loadMyOrgs()
        if (error.value) return null
        const hit = await pickActiveWorkspace()
        if (hit && before && String(hit.workspace.id) !== before) recoveryReload()
        else loadedWith = getActiveWorkspaceId()
        return hit
    })().finally(() => { ensuring = null })
    return ensuring
}

// ── The server refused the workspace (403 workspace_access_denied / workspace_required, socket 4403) ────
let recovering = null
function recoverWorkspace({ source = 'http', sent = '' } = {}) {
    if (recovering) return recovering
    recovering = (async () => {
        const refused = sent || getActiveWorkspaceId()
        // Requests from here on carry no selector (the server uses the person's default), so the org list
        // itself is not refused again.
        forgetActiveWorkspace()
        clearApiCache()
        await loadMyOrgs()
        // A socket's 4403 is not always about the workspace (a relay also refuses a foreign session with it):
        // a workspace the person can still open stays, and nothing reloads.
        if (source === 'socket' && refused && findWorkspace(refused)) {
            const still = findWorkspace(refused)
            setActive(still.workspace, still.org)
            return still
        }
        const hit = await pickActiveWorkspace({ exclude: refused })
        if (hit) recoveryReload()
        return hit
    })().finally(() => { recovering = null })
    return recovering
}

// ── The server named the workspace it used (X-Workspace-ID response header) ─────────────────────────────
function adoptEcho({ sent = '', echoed = '' } = {}) {
    if (!echoed) return
    const current = getActiveWorkspaceId()
    if (!sent) {
        // Sent without a selector (first load): the server used the person's default. Keep it.
        if (!current) {
            storeActiveWorkspaceId(echoed)
            loadedWith = echoed
            const hit = findWorkspace(echoed)
            if (hit) setActive(hit.workspace, hit.org)
        }
        return
    }
    // The server used another workspace than the one asked for, and the page still shows the asked one:
    // adopt the server's and reload so nothing mixes.
    if (sent === current && echoed !== sent) {
        storeActiveWorkspaceId(echoed)
        recoveryReload()
    }
}

onWorkspaceSignal((type, detail) => {
    if (type === 'denied' || type === 'required') recoverWorkspace(detail)
    else if (type === 'echo') adoptEcho(detail)
    else if (type === 'org_inactive') ensureActiveOrg(detail?.slug)
})

// Another tab switched workspace: this tab's data belongs to the old one, so it reloads too.
if (typeof window !== 'undefined') {
    window.addEventListener('storage', (event) => {
        if (event.key !== WORKSPACE_ID_KEY || !event.newValue || event.newValue === loadedWith) return
        if (!loadedWith) { loadedWith = event.newValue; return }
        _nav.reload()
    })
}

// ── Switching ─────────────────────────────────────────────────────────────────────────────────────────
/**
 * Make `workspace` (of `org`) the active one: stored, saved as the server default, then the page reloads
 * at `to` (a path) or the current route. Resolves just before the navigation.
 */
async function switchWorkspace(workspace, org, { to } = {}) {
    if (!workspace) return
    setActive(workspace, org)
    // Cached GETs and requests in flight belong to the previous workspace.
    clearApiCache()
    await saveAsDefault(workspace.id)
    loadedWith = String(workspace.id)
    if (to) _nav.assign(to)
    else _nav.reload()
}

// ── A link that names its workspace (?ws=<id>) ────────────────────────────────────────────────────────────
// Like Slack, Linear and GitHub deep links. `ws` is a SELECTOR only: the server still checks the person may open the
// workspace on every request (403 workspace_access_denied otherwise).
export const LINK_WORKSPACE_PARAM = 'ws'

/** `fullPath` (path + query + hash) without its `ws` query parameter. */
export function withoutLinkWorkspace(fullPath) {
    const url = new URL(String(fullPath || '/'), 'http://link.invalid')
    url.searchParams.delete(LINK_WORKSPACE_PARAM)
    return `${url.pathname}${url.search}${url.hash}`
}

/**
 * The router guard of a link that names its workspace (main.js runs it on load and on every route change for a
 * signed-in route). Returns what a guard returns:
 *   - no `ws` in the route: undefined (nothing to do);
 *   - `ws` is the active workspace: the same route without `ws` (replacing the history entry);
 *   - another workspace the person can open (the switcher's list): switches to it through switchWorkspace (a full
 *     page load at the same route without `ws`) and returns false;
 *   - a workspace the person cannot open, or the list could not be loaded: a notification saying so, and the route
 *     without `ws` in the active workspace, whose page shows its own not-found or empty state. Never a silent stay.
 */
async function adoptLinkWorkspace(to) {
    const raw = to?.query?.[LINK_WORKSPACE_PARAM]
    if (raw === undefined) return undefined
    const wanted = String((Array.isArray(raw) ? raw[0] : raw) ?? '').trim()
    const rest = withoutLinkWorkspace(to.fullPath)
    const stay = { path: rest, replace: true }
    if (!wanted) return stay
    if (ensuring) await ensuring
    if (!myOrgs.value.length) await loadMyOrgs()
    const hit = findWorkspace(wanted)
    if (!hit) {
        // Loaded here, not at the top: app.vue imports this file, and the public pages' prerender (a Node SSR build,
        // scripts/prerender.mjs) cannot import vue-toastification's CommonJS named export (2026-12-08 build failure).
        const { notify } = await import('./useNotify')
        notify.error(myOrgs.value.length
            ? 'This link is for a workspace you cannot open. Ask its owner to invite you. You are still in your current workspace.'
            : 'Could not check the workspace this link is for. You are still in your current workspace.')
        return stay
    }
    if (String(hit.workspace.id) === getActiveWorkspaceId()) return stay
    await switchWorkspace(hit.workspace, hit.org, { to: rest })
    return false
}

// ── A page of one organization (/org/<slug>/settings, a 403 organization_not_active) ─────────────────────────
// An organization's admin pages (its settings, invitations, verified domains, single sign-on) work in the ACTIVE
// organization only: the server answers 403 `organization_not_active` for another one
// (tenancy/permissions.py inactive_organization_refusal). Like Slack, Linear and GitHub, opening the page of another
// organization the person belongs to opens that organization: it switches to one of its workspaces (the switcher's
// list) through switchWorkspace, and the page loads again at the same address. Another organization's APIs are never
// called from a workspace of this one.
const ORG_SWITCH_KEY = 'aadml.orgSwitch'
let followingOrg = null

/**
 * Make the organization `orgSlug` names the active one. Resolves to:
 *   'active'    the active workspace is in it: the page may call its APIs;
 *   'switching' the person has a workspace in it: switched (the page loads again at the same address);
 *   'none'      they have none, the list could not be loaded, or a switch to it just happened and it is still not
 *               the active one (a loop guard): the page shows its not-allowed state and calls nothing.
 */
function ensureActiveOrg(orgSlug) {
    const slug = String(orgSlug ?? '').trim()
    if (!slug) return Promise.resolve('none')
    if (followingOrg && followingOrg.slug === slug) return followingOrg.promise
    const run = (async () => {
        if (ensuring) await ensuring
        if (!myOrgs.value.length) await loadMyOrgs()
        const active = findWorkspace(getActiveWorkspaceId())
        if (active && String(active.org.slug) === slug) return 'active'
        const org = myOrgs.value.find(o => String(o.slug) === slug)
        const workspace = org?.workspaces?.[0]
        if (!workspace) return 'none'
        let last = null
        try { last = JSON.parse(sessionStorage.getItem(ORG_SWITCH_KEY) || 'null') } catch { /* storage off */ }
        if (last && last.slug === slug && Date.now() - Number(last.at || 0) < RECOVERY_RELOAD_GUARD_MS) return 'none'
        try { sessionStorage.setItem(ORG_SWITCH_KEY, JSON.stringify({ slug, at: Date.now() })) } catch { /* storage off */ }
        await switchWorkspace(workspace, org)
        return 'switching'
    })().finally(() => { if (followingOrg?.promise === run) followingOrg = null })
    followingOrg = { slug, promise: run }
    return run
}

export function useWorkspace() {
    const activeWorkspaceName = computed(() => activeWorkspace.value?.name ?? '')

    return {
        // State (readonly to prevent accidental mutation outside)
        activeWorkspace: readonly(activeWorkspace),
        activeOrg: readonly(activeOrg),
        myOrgs: readonly(myOrgs),
        loading: readonly(loading),
        error: readonly(error),

        // Computed
        activeWorkspaceName,

        // Actions
        switchWorkspace,
        loadMyOrgs,
        ensureActiveWorkspace,
        recoverWorkspace,
        adoptLinkWorkspace,
        ensureActiveOrg,
    }
}
