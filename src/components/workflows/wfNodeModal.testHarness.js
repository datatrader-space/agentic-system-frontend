// Test doubles for the node window's tests (ADM-1333). The document applies operations with the REAL
// applyWorkflowOps and the history is the REAL useWorkflowHistory, so the tests see exactly the entries a person
// would undo. The run is a stand-in with useWorkflowRun's shape.
import { defineComponent, h, reactive, ref, shallowRef } from 'vue'
import { vi } from 'vitest'
import { applyWorkflowOps } from '@/composables/useWorkflowDoc'
import { useWorkflowHistory } from '@/composables/useWorkflowHistory'
import { createNodeEditor, provideNodeEditor } from './settings/nodeEditor'

// The edited workflow's id and a started run's id: UUIDs, as the API names them (ADM-1452).
export const HARNESS_WORKFLOW_ID = '00000000-0000-4000-8000-000000000001'
export const HARNESS_RUN_ID = '00000000-0000-4000-8000-000000000009'

export function fakeDoc({ nodes = [], edges = [], vars = {}, triggers = [], agents = [], graphs = [], scripts = [], issues = {}, workspace } = {}) {
  const doc = {
    name: ref('Workflow'),
    nodes: shallowRef(nodes),
    edges: shallowRef(edges),
    vars: shallowRef(vars),
    issues: shallowRef(issues),
    meta: reactive({ id: HARNESS_WORKFLOW_ID, triggers, ...(workspace === undefined ? {} : { workspace }) }),
    agents: shallowRef(agents),
    agentsError: ref(''),
    allGraphs: shallowRef(graphs),
    scripts: shallowRef(scripts),
    onReset: () => () => {},
    // useWorkflowDoc.reloadAgents (ADM-1465): reads the agent list again; tests set `doc.reloadAgents` to change it.
    reloadAgents: vi.fn(async () => true),
  }
  doc.applyOps = (ops) => {
    const { state, inverse } = applyWorkflowOps(
      { name: doc.name.value, nodes: doc.nodes.value, edges: doc.edges.value, vars: doc.vars.value }, ops)
    doc.name.value = state.name
    doc.nodes.value = state.nodes
    doc.edges.value = state.edges
    doc.vars.value = state.vars
    return inverse
  }
  return doc
}

export function fakeRun({ lastRun = null, nodeStates = {}, viewed = null } = {}) {
  return {
    lastRun: shallowRef(lastRun),
    nodeStates: shallowRef(nodeStates),
    viewed: shallowRef(viewed),
    live: shallowRef(null),
    running: ref(false),
    starting: ref(false),
    deciding: ref(false),
    viewingPast: ref(!!viewed),
    startError: shallowRef(null),
    start: vi.fn(async () => ({ ok: true, runId: HARNESS_RUN_ID })),
    decide: vi.fn(async () => true),
    loadLastRun: vi.fn(async () => lastRun),
  }
}

export function fakeCatalog(toolNames = [], tools = null, mcpServers = [], apps = []) {
  const list = tools || toolNames.map((name) => ({ name }))
  return {
    tools: shallowRef(list), toolNames: shallowRef(list.map((t) => t.name)), toolsError: shallowRef(''),
    mcp: shallowRef({ enabled: true, servers: mcpServers }), mcpError: shallowRef(''),
    // The apps picker's apps (GET /api/workflow-apps/ rows), as useWorkflowCatalog keeps them.
    apps: shallowRef(apps), appsError: shallowRef(''), loading: shallowRef(false), loaded: shallowRef(true),
    load: vi.fn(async () => true), reload: vi.fn(async () => true),
  }
}

/**
 * { doc, history, run, catalog, editor, Host, save }: Host provides the editor of `nodeId` to `render()`. Edits stay in
 * the editor's draft (as in the step window) until `save()` writes them as one history entry.
 */
export function editorHarness({ nodeId, render, validation = null, askInputs = null, readOnly = false, ...docOptions }) {
  const doc = fakeDoc(docOptions)
  const history = useWorkflowHistory(doc)
  const run = fakeRun(docOptions)
  const catalog = fakeCatalog(docOptions.tools || [], docOptions.toolList || null, docOptions.mcpServers || [], docOptions.apps || [])
  const ctx = { doc, history, run, catalog, editor: null }
  const Host = defineComponent({
    setup() {
      ctx.editor = createNodeEditor({ nodeId: ref(nodeId), doc, history, run, catalog, validation: () => validation, askInputs, readOnly: () => readOnly })
      provideNodeEditor(ctx.editor)
      return () => h('div', render ? render(ctx.editor) : null)
    },
  })
  ctx.Host = Host
  ctx.save = () => ctx.editor.save()
  return ctx
}
