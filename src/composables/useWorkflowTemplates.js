// The workflow templates (ADM-1413, plan §10.1 "Templates gallery"): the public ones and the workspace's own (team)
// ones, the apps each uses, making a workflow from one, and saving a workflow as a team template. The Templates page
// reads it; it holds the logic the Workflows list's old template dialog had, so there is one copy.
//
//   const t = useWorkflowTemplates({ router })
//   await t.load('public')                 // GET /api/workflow-graph-templates/ (+ GET /api/workflow-apps/ once)
//   await t.load('team')                   // GET /api/workflow-graph-templates/?scope=team
//   t.lists.public.items.value             // [{ key, name, description, requires, apps: [app keys], used }]
//   t.appsOf(template)                     // [{ key, name, icon, logoUrl }] in the template's order
//   await t.useTemplate(template)          // creates the workflow and opens it in the builder
//   await t.createTemplate({ workflow, name, description })   // a team template from a workflow
//   await t.deleteTemplate(template)       // a team template (its creator or a workspace admin; the server decides)
//
// A failed list is an error with Try again, never "no templates". A failed apps list only costs the app names and
// icons (each app then shows a plain icon and a name from its key); the cards still work.
//
// A template's `apps` holds real app keys (connector.github, mcp.7, builtin.web: their icon and logo come from
// /api/workflow-apps/) and step-category keys (builtin.trigger, builtin.agent, ... builtin.data: the step categories
// its built-in steps belong to, drawn with that category's own icon and name from wfNodeDefinitions WF_CATEGORIES).
// A key neither knows gets the generic icon WITH its name, never an empty mark.
import { ref, computed } from 'vue'
import defaultApi from '@/services/api'
import { notify as defaultNotify } from '@/composables/useNotify'
import { WF_CATEGORIES } from '@/config/wfNodeDefinitions'

const GENERIC_ICON = 'lucide:box'
export const TEMPLATE_SCOPES = ['public', 'team']

/** What a template needs before it runs, shown BEFORE it is made (connections are an OAuth trip elsewhere). */
export function templateNeeds(t) {
  const r = t?.requires || {}
  const out = (r.connections || []).map((c) => ({ kind: 'connection', label: `needs ${c}` }))
  const varCount = Object.keys(r.vars || {}).length
  if (varCount) out.push({ kind: 'vars', label: `${varCount} setting${varCount === 1 ? '' : 's'}` })
  return out
}

const keyName = (key) => {
  const tail = String(key || '').split('.').pop() || String(key || '')
  return tail.replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
}
const reason = (e, fallback) => e?.response?.data?.error || fallback

function makeList() {
  return { items: ref([]), loading: ref(false), error: ref(''), loaded: ref(false) }
}

export function useWorkflowTemplates({ api = defaultApi, notify = defaultNotify, router } = {}) {
  const lists = { public: makeList(), team: makeList() }
  const apps = ref([])
  const appsLoaded = ref(false)
  const appsError = ref('')
  const creating = ref(false)
  const creatingKey = ref('')

  const appIndex = computed(() => new Map(apps.value.map((a) => [a.key, a])))

  function appsOf(t) {
    return (Array.isArray(t?.apps) ? t.apps : []).filter((key) => typeof key === 'string' && key).map((key) => {
      const a = appIndex.value.get(key)
      if (a) return { key, name: a.name || keyName(key), icon: a.icon || GENERIC_ICON, logoUrl: a.logo_url || null }
      const category = /^builtin\.([a-z]+)$/.exec(key)?.[1]
      const cat = category ? WF_CATEGORIES[category] : null
      if (cat) return { key, name: cat.label, icon: cat.icon, logoUrl: null }
      return { key, name: keyName(key), icon: GENERIC_ICON, logoUrl: null }
    })
  }

  async function loadApps() {
    try {
      const { data } = await api.getWorkflowApps()
      apps.value = Array.isArray(data?.apps) ? data.apps : []
      appsError.value = ''
      appsLoaded.value = true
    } catch {
      appsError.value = 'The app names and icons could not be loaded.'
    }
  }

  async function loadList(scope) {
    const list = lists[scope]
    list.error.value = ''
    try {
      const { data } = await api.getWorkflowTemplates(scope === 'team' ? { scope: 'team' } : {})
      if (!Array.isArray(data)) throw new Error('unexpected answer')
      list.items.value = data
      list.loaded.value = true
    } catch (e) {
      list.error.value = e?.message === 'unexpected answer' ? 'Could not read the templates.' : reason(e, 'Could not load the templates.')
    }
  }

  /** Load one scope's templates (and the apps, once). */
  async function load(scope = 'public') {
    const list = lists[scope]
    if (!list) return
    list.loading.value = true
    try {
      await Promise.all([loadList(scope), appsLoaded.value ? null : loadApps()])
    } finally {
      list.loading.value = false
    }
  }

  // `creating` is the one guard: a second click while one is being made is ignored instead of making a second copy.
  async function useTemplate(t) {
    if (creating.value || !t?.key) return null
    creating.value = true
    creatingKey.value = t.key
    try {
      const { data } = await api.createWorkflowGraphFromTemplate(t.key)
      notify.success('Workflow created from template')
      router?.push(`/dashboard/workflow-builder/${data.id}`)
      return data
    } catch (e) {
      notify.error(reason(e, 'Failed to create from template'))
      return null
    } finally {
      creating.value = false
      creatingKey.value = ''
    }
  }

  /** Save a workflow as a team template; -> the template, or null after telling the person why. */
  async function createTemplate({ workflow, name, description = '' }) {
    try {
      const { data } = await api.createWorkflowTemplate({ workflow, name, description })
      if (data) lists.team.items.value = [data, ...lists.team.items.value.filter((x) => x.id !== data.id)]
      notify.success('Template saved')
      return data
    } catch (e) {
      notify.error(reason(e, 'Could not save the template'))
      return null
    }
  }

  async function deleteTemplate(t) {
    try {
      await api.deleteWorkflowTemplate(t.id)
      lists.team.items.value = lists.team.items.value.filter((x) => x.id !== t.id)
      notify.success('Template deleted')
      return true
    } catch (e) {
      notify.error(reason(e, 'Could not delete the template'))
      return false
    }
  }

  return { lists, apps, appsError, creating, creatingKey, appsOf, load, useTemplate, createTemplate, deleteTemplate }
}
