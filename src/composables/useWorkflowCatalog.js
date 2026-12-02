// The tools, MCP servers and apps the node picker offers (ADM-1333, F11; apps ADM-1413).
//
//   const catalog = useWorkflowCatalog()
//   await catalog.load()          // once per page; again after an error
//   catalog.tools.value           // every tool the person can see, as /api/tools/ returns it
//   catalog.mcp.value             // { enabled, servers: [{ id, name, slug, enabled, total_tools, stale, tools }] }
//   catalog.apps.value            // the picker's apps, as /api/workflow-apps/ returns them (plan §9.2)
//   catalog.starred.value         // { apps: [key], actions: [tool] }, the person's own stars
//   await catalog.setStar(appKey, tool, on)   // star or unstar an app (tool '') or an action
//
// F11: the old builder swallowed a failed load into an empty, "loaded" catalog and never asked again, and its picker
// stopped each category at 50 tools. Here a failure is an error (per source, so a broken MCP list does not hide the
// tools), `load()` after an error asks again, and the full list is kept: `/api/tools/` answers every tool with its
// `total_count`, and a list shorter than that count is reported as incomplete rather than shown as if whole.
import { ref, shallowRef, computed } from 'vue'
import defaultApi from '@/services/api'

const reason = (e, what) => {
  const s = e?.response?.status
  const d = e?.response?.data
  const detail = (d && (d.detail || d.error)) || (s ? `error ${s}` : 'no answer from the server')
  return `Could not load ${what} (${detail}).`
}

const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [])
/** The `starred` object in the one shape the page reads (the stars endpoints may answer it bare or wrapped). */
export function readStarred(v) {
  const s = v && typeof v === 'object' && v.starred && typeof v.starred === 'object' ? v.starred : v
  return { apps: strings(s?.apps), actions: strings(s?.actions) }
}

export function useWorkflowCatalog({ api = defaultApi } = {}) {
  const tools = shallowRef([])
  const mcp = shallowRef({ enabled: false, servers: [] })
  const apps = shallowRef([])
  const starred = shallowRef({ apps: [], actions: [] })
  const toolsError = ref('')
  const mcpError = ref('')
  const appsError = ref('')
  const loading = ref(false)
  const toolsLoaded = ref(false)
  const mcpLoaded = ref(false)
  const appsLoaded = ref(false)

  const loaded = computed(() => toolsLoaded.value && mcpLoaded.value && appsLoaded.value)
  const error = computed(() => [appsError.value, toolsError.value, mcpError.value].filter(Boolean).join(' '))
  const toolNames = computed(() => tools.value.map((t) => t.name).filter(Boolean))

  async function loadTools() {
    try {
      const { data } = await api.getTools()
      const list = Array.isArray(data?.tools) ? data.tools : null
      if (!list) throw new Error('unexpected answer')
      if (Number.isInteger(data.total_count) && data.total_count !== list.length) {
        toolsError.value = `The tool list came back incomplete (${list.length} of ${data.total_count}). Try again.`
        return
      }
      tools.value = list
      toolsError.value = ''
      toolsLoaded.value = true
    } catch (e) {
      toolsError.value = e?.message === 'unexpected answer' ? 'Could not read the tool list. Try again.' : reason(e, 'the tools')
    }
  }

  async function loadMcp() {
    try {
      const { data } = await api.getWorkflowMcpCatalog()
      if (!data || !Array.isArray(data.servers)) throw new Error('unexpected answer')
      mcp.value = { enabled: !!data.enabled, servers: data.servers }
      mcpError.value = ''
      mcpLoaded.value = true
    } catch (e) {
      mcpError.value = e?.message === 'unexpected answer' ? 'Could not read the MCP server list. Try again.' : reason(e, 'the MCP servers')
    }
  }

  async function loadApps() {
    try {
      const { data } = await api.getWorkflowApps()
      if (!data || !Array.isArray(data.apps)) throw new Error('unexpected answer')
      apps.value = data.apps
      starred.value = readStarred(data.starred)
      appsError.value = ''
      appsLoaded.value = true
    } catch (e) {
      appsError.value = e?.message === 'unexpected answer' ? 'Could not read the app list. Try again.' : reason(e, 'the apps')
    }
  }

  let inFlight = null
  /** Load what is not loaded yet (all on the first call; only the failed parts after an error). */
  function load() {
    if (inFlight) return inFlight
    const jobs = []
    if (!appsLoaded.value) jobs.push(loadApps())
    if (!toolsLoaded.value) jobs.push(loadTools())
    if (!mcpLoaded.value) jobs.push(loadMcp())
    if (!jobs.length) return Promise.resolve(true)
    loading.value = true
    inFlight = Promise.all(jobs).then(() => loaded.value).finally(() => { loading.value = false; inFlight = null })
    return inFlight
  }

  /** Read every list again (after the person connected a tool, an app or an MCP server). */
  async function reload() {
    if (inFlight) await inFlight
    toolsLoaded.value = false
    mcpLoaded.value = false
    appsLoaded.value = false
    return load()
  }

  /**
   * Star (`on`) or unstar an app (`tool` empty) or one of its actions. Shown at once; the server's answer then
   * replaces it, and a refusal puts the stars back as they were and throws a sentence to show.
   */
  async function setStar(appKey, tool = '', on = true) {
    const before = starred.value
    const key = tool ? 'actions' : 'apps'
    const id = tool || appKey
    const rest = before[key].filter((x) => x !== id)
    starred.value = { ...before, [key]: on ? [...rest, id] : rest }
    try {
      const { data } = on ? await api.starWorkflowApp(appKey, tool) : await api.unstarWorkflowApp(appKey, tool)
      starred.value = readStarred(data)
    } catch (e) {
      starred.value = before
      const d = e?.response?.data
      throw new Error((d && (d.detail || d.error)) || (on ? 'The star was not saved. Try again.' : 'The star was not removed. Try again.'), { cause: e })
    }
  }

  return {
    tools, mcp, apps, starred, toolNames, loading, loaded, error, toolsError, mcpError, appsError,
    load, reload, setStar,
  }
}
