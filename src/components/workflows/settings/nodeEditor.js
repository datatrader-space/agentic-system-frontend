// The step window's editing context (ADM-1333, ADM-1413 plan §4). WfNodeModal creates it and provides it; every
// settings component, SchemaForm and WfVarField read it with useNodeEditor().
//
// EDITS ARE BUFFERED UNTIL SAVE (plan §4.5). A field never writes the document: `set` / `patch` put the new values in
// the window's DRAFT, and `data` is the saved data with the draft over it, so every field shows what the person typed.
// `save()` writes the draft as ONE history entry:
//   history.run('Edit <step>', [{ op: 'update_node', id, data: { <changed keys> } }, ...connection ops])
// so one undo reverses the whole save. `discard()` drops the draft. A key set to undefined removes it on save.
// The connection ops come from the step's named outputs before and after (wfBranchHandles): a Data table step whose
// operation leaves Exists frees its exists/missing connections, and a Router route that was removed takes its
// connection with it (see branchEdgeOps), in the same entry.
//
// READ ONLY (ADM-1339). A person shared the workflow as viewer or runner sees the settings but cannot change them:
// NodeSettings disables its fields, and `patch` writes nothing. The server refuses such a save anyway.
//
// MAPPING (plan §4.4). The mappable text field focused last registers itself here (`registerField`); the mapping
// panel then opens beside the window and a value clicked in it is inserted at that field's caret.
import { computed, inject, provide, ref, shallowRef, watch } from 'vue'
import { checkTemplateTokens } from '@/utils/wfVarExpr'
import { wfBranchHandles, wfDef } from '@/config/wfNodeDefinitions'
import { buildSources, mergeNodeStates, pickerItems, secretVarNames, tokenResolves } from '../wfNodeModalModel'
import { EMPTY_MODEL_LIST, MODEL_LIST_KEYS, loadVisionModels, modelOptions, visionModelsState } from './visionModels'
import { SAVE_EVENT_LABEL, cameraEventOptions, cameraEventsState, loadCameraEvents, saveBlocked, saveCameraEvent } from './cameraEvents'
import {
  connectionOptions, connectionsState, loadConnections, loadSchema, loadTables, schemaState, schemaTableOptions, tablesState,
} from './dataLists'
import { inputsNeedAsking, isFrameWorkflow, runInputs } from '../wfFrame'
import { codeProjectsState, loadCodeProjects, projectOptions } from './codeProjects'
import { otherWorkspace } from './cameraLists'
import { connectorEventOptions } from '../automius'

const NODE_EDITOR = Symbol('wfNodeEditor')

// `askInputs(opts)` (the page's Run dialog) is called instead of starting a test when the manual trigger declares an
// image input, or the workflow starts with "Each camera frame" (its test takes a photo for {{trigger.image}}): a photo
// cannot have a default, so the person chooses one (ADM-1351). A required input with no default is asked for the same
// way (ADM-1466): the server refuses a run with it empty.
export function createNodeEditor({ nodeId, doc, history, run, catalog = null, validation = () => null, readOnly = () => false, canRun = () => true, askInputs = null }) {
  const isReadOnly = computed(() => !!readOnly())
  const mayRun = computed(() => !!canRun())
  const node = computed(() => doc.nodes.value.find((n) => n.id === nodeId.value) || null)
  const type = computed(() => node.value?.type || '')
  const def = computed(() => wfDef(type.value))

  // ── writing: into the draft, saved as one history entry ──
  const draft = shallowRef({})
  const saved = computed(() => node.value?.data || {})
  const data = computed(() => mergeDraft(saved.value, draft.value))
  const changedKeys = computed(() => Object.keys(draft.value).filter((k) => !sameValue(saved.value[k], draft.value[k])))
  const dirty = computed(() => changedKeys.value.length > 0)
  // Problems a field finds in what was typed (a variable name, a JSON view that does not parse): Save waits for them.
  const problems = shallowRef({})
  const hasProblems = computed(() => Object.values(problems.value).some(Boolean))
  function setProblem(key, message) {
    if ((problems.value[key] || null) === (message || null)) return
    problems.value = { ...problems.value, [key]: message || null }
  }
  watch(nodeId, () => { draft.value = {}; problems.value = {} })

  function patch(values) {
    if (!node.value || isReadOnly.value) return
    draft.value = { ...draft.value, ...values }
  }
  function set(key, value) { patch({ [key]: value }) }

  /** The operations Save writes: the changed keys, and the connections the step's named outputs no longer have. */
  function saveOps() {
    const n = node.value
    if (!n || !dirty.value) return []
    const changes = Object.fromEntries(changedKeys.value.map((k) => [k, draft.value[k]]))
    return [{ op: 'update_node', id: n.id, data: changes }, ...branchEdgeOps(n, saved.value, data.value, doc.edges.value)]
  }
  /** Write the draft as ONE history entry. False when there was nothing to save, or a field has a problem. */
  function save() {
    if (isReadOnly.value || hasProblems.value) return false
    const ops = saveOps()
    if (!ops.length) { draft.value = {}; return false }
    history.run(`Edit ${data.value.label || def.value?.label || type.value || 'step'}`, ops)
    draft.value = {}
    return true
  }
  function discard() { draft.value = {}; problems.value = {} }

  /** v-bind for a WfVarField (or any text control) bound to `data[key]`. */
  function bindText(key) {
    return { modelValue: data.value[key] ?? '', 'onUpdate:modelValue': (v) => set(key, v) }
  }
  /** The same for a value that is not a direct key (a row of a list, a for-each's inner field). */
  function bindCustom(_title, get, put) {
    return { modelValue: get() ?? '', 'onUpdate:modelValue': (v) => put(v) }
  }

  // "Show advanced settings" (plan §4.3): optional parameters, run settings and Turn off. Kept for this window.
  const advanced = ref(false)

  // ── what the Input pane and the pills read ──
  const states = computed(() => mergeNodeStates(run.lastRun.value?.nodes, run.nodeStates.value))
  // The run on screen's timeline (every attempt, with `iteration`), for an Iterator's real item (plan §9.1).
  const timeline = computed(() => run.shownRun?.value?.timeline || [])
  const sources = computed(() => buildSources({
    nodeId: nodeId.value, nodes: doc.nodes.value, edges: doc.edges.value, vars: doc.vars.value, states: states.value, timeline: timeline.value,
  }))
  const varKeys = computed(() => pickerItems(sources.value))
  const checkContext = computed(() => ({
    nodeId: nodeId.value, nodeIds: doc.nodes.value.map((n) => n.id), edges: doc.edges.value,
  }))
  function tokenState(token) {
    if (token.problem) return 'error'
    return tokenResolves(token, { states: states.value, sources: sources.value }) ? 'ok' : 'plain'
  }
  function checkText(text, { objectFields = false } = {}) {
    return checkTemplateTokens(text, { ...checkContext.value, objectFields }).map((t) => ({ ...t, state: tokenState(t) }))
  }

  // ── keyboard pick ──
  const activeField = shallowRef(null)      // { insert(token), label }: the mappable field focused last
  const announcement = ref('')
  // Whether the mapping panel is open: a mappable field opens it on focus; the window closes it (its Close button, or
  // focus moving to a control that takes no mapped value).
  const mapOpen = ref(false)
  function registerField(api) { activeField.value = api; mapOpen.value = true }
  function unregisterField(api) { if (activeField.value === api) activeField.value = null }
  function announce(text) {
    // The same text twice must be read twice: clear, then set on the next tick of the live region.
    announcement.value = ''
    queueMicrotask(() => { announcement.value = text })
  }
  function insertIntoActive(token) {
    const field = activeField.value
    if (!field) {
      announce('Choose a field in Settings first, then pick a value.')
      return false
    }
    field.insert(token)
    announce(`Inserted ${token} into ${field.label}.`)
    return true
  }

  // ── problems found on save or Validate for this node ──
  // A path the server gives from the graph's root (`nodes.<id>.data.params.model`) is read from the step's data, as the
  // fields name theirs; a missing input (ADM-1470, code tool.missing_input) also carries the input's name in `input`.
  const stepPath = (p) => {
    const prefix = `nodes.${nodeId.value}.`
    return typeof p === 'string' && p.startsWith(prefix) ? p.slice(prefix.length) : (p || '')
  }
  const finding = (level, e) => ({ level, code: e.code || null, path: stepPath(e.path), input: e.input || null, message: e.message })
  const issues = computed(() => {
    const out = []
    const msg = doc.issues.value?.[nodeId.value]
    const v = validation()
    const errors = (v?.errors || []).filter((e) => e?.node_id === nodeId.value)
    // The canvas mark of a refused run or publish repeats the findings listed here: it is not said twice.
    if (msg && !errors.some((e) => e.message && msg.includes(e.message))) out.push({ level: 'error', code: null, path: '', input: null, message: msg })
    for (const e of errors) if (e.message !== msg) out.push(finding('error', e))
    for (const w of v?.warnings || []) if (w?.node_id === nodeId.value) out.push(finding('warning', w))
    return out
  })
  const issuesAt = (path) => issues.value.filter((i) => i.path === path)

  // ── lists the editor loads from the server, by the workflow (only once it is saved) ──
  // The models of the vision steps (visionModels.js: Find objects, and ADM-1448 Phase 2's Classify, Ask, Read text,
  // Sounds heard and Find keypoints, one read for all) and the camera event list (cameraEvents.js).
  // `fields` is a step's settings fields: the node's own, or a for-each's inner step's (scoped below).
  const modelKeysOf = (fields) => MODEL_LIST_KEYS.filter((k) => (fields || []).some((f) => f.optionsKey === k))
  const usesVisionModels = (fields) => modelKeysOf(fields).length > 0
  const visionState = computed(() => (doc.meta.id != null ? visionModelsState(doc.meta.id) : null))
  const eventsState = computed(() => (doc.meta.id != null ? cameraEventsState(doc.meta.id) : null))
  /** Load the workflow's lists when `fields()` needs them (the node's step or a for-each's inner step). */
  function watchVisionModels(fields) {
    watch(() => [doc.meta.id, fields()], () => {
      if (doc.meta.id == null) return
      if (usesVisionModels(fields())) loadVisionModels(doc.meta.id)
      if ((fields() || []).some((f) => f.optionsKey === 'cameraEvents')) loadCameraEvents(doc.meta.id)
    }, { immediate: true })
  }
  // The Data steps' lists (ADM-1363, dataLists.js): the tables and the database connections of the WORKFLOW's
  // workspace, and the tables of the connection the step chose. Loaded only when the step's fields use them.
  const usesList = (fields, key) => (fields || []).some((f) => f.optionsKey === key)
  const workspace = () => doc.meta.workspace ?? null
  const connectionId = () => data.value.connection ?? ''
  watch(() => [workspace(), def.value?.fields], () => {
    const fields = def.value?.fields
    if (usesList(fields, 'tables')) loadTables(workspace())
    if (usesList(fields, 'databaseConnections')) loadConnections(workspace())
  }, { immediate: true })
  // ADM-1520: a Roll back deployment step's project (`codeProjects`): the person's Let's Code projects of the ACTIVE
  // workspace; a workflow of another workspace is offered none (the server checks the project again anyway).
  watch(() => usesList(def.value?.fields, 'codeProjects') && !otherWorkspace(doc.meta), (uses) => { if (uses) loadCodeProjects() }, { immediate: true })
  watch(() => [connectionId(), usesList(def.value?.fields, 'databaseTables')], ([id, uses]) => {
    if (uses && id !== '' && id !== null) loadSchema(id)
  }, { immediate: true })
  const stateOf = (s, retry) => ({ loading: s.loading, error: s.error, retry })

  function listStatesFor(fields) {
    const out = {}
    if (usesList(fields, 'tables')) out.tables = stateOf(tablesState(workspace()), () => loadTables(workspace(), { force: true }))
    if (usesList(fields, 'databaseConnections')) {
      out.databaseConnections = stateOf(connectionsState(workspace()), () => loadConnections(workspace(), { force: true }))
    }
    if (usesList(fields, 'databaseTables') && connectionId() !== '' && connectionId() !== null) {
      out.databaseTables = stateOf(schemaState(connectionId()), () => loadSchema(connectionId(), { fresh: true }))
    }
    if (usesList(fields, 'codeProjects')) {
      out.codeProjects = otherWorkspace(doc.meta)
        ? { loading: false, error: 'This workflow is in another workspace. Switch to that workspace to pick one of its projects.', retry: () => {} }
        : { ...stateOf(codeProjectsState(), () => loadCodeProjects({ force: true })), empty: "You have no Let's Code project yet." }
    }
    if (usesList(fields, 'cameraEvents')) {
      const e = eventsState.value
      const blocked = isReadOnly.value ? 'Your role on this workflow lets you see it, not change it.' : saveBlocked(doc.meta)
      out.cameraEvents = e
        ? {
            ...stateOf(e, () => loadCameraEvents(doc.meta.id, { force: true })),
            addLabel: SAVE_EVENT_LABEL,
            addBlocked: blocked,
            add: blocked ? null : (values) => saveCameraEvent(doc.meta.id, values),
          }
        : { loading: false, error: '', retry: () => {}, addLabel: SAVE_EVENT_LABEL, addBlocked: 'Save the workflow first.', add: null }
    }
    const v = visionState.value
    for (const key of modelKeysOf(fields)) {
      out[key] = v
        ? { loading: v.loading, error: v.error, retry: () => loadVisionModels(doc.meta.id, { force: true }), empty: EMPTY_MODEL_LIST[key] }
        : { loading: false, error: 'Save the workflow to choose a model.', retry: () => {} }
    }
    return out
  }
  watchVisionModels(() => def.value?.fields)
  const listStates = computed(() => listStatesFor(def.value?.fields))

  const lists = computed(() => ({
    graphs: (doc.allGraphs.value || [])
      .filter((g) => String(g.id) !== String(doc.meta.id))
      .map((g) => [g.id, g.name]),
    // The workflows an Agent step may give its agent (ADM-1399): every other one, by its id (its UUID, ADM-1452), with
    // whether it is published (only a published version runs).
    workflows: (doc.allGraphs.value || [])
      .filter((g) => g.id != null && String(g.id) !== String(doc.meta.id))
      .map((g) => ({ id: String(g.id), name: g.name, published: g.published ?? g.status === 'published' })),

    scripts: (doc.scripts.value || []).map((s) => [s.id, s.name || s.file_path || 'Untitled script']),

    agents: doc.agents.value || [],
    secretVars: secretVarNames(doc.vars.value),
    tools: catalog?.toolNames?.value || [],
    ...Object.fromEntries(MODEL_LIST_KEYS.map((k) => [k, modelOptions(visionState.value, k)])),
    // The sounds a Sounds heard step may listen for (plain names, not options).
    soundLabels: visionState.value?.soundLabels || [],
    cameraEvents: cameraEventOptions(eventsState.value?.items),
    tables: (tablesState(workspace()).items || []).map((t) => [t.id, t.name]),
    databaseConnections: connectionOptions(connectionsState(workspace()).items, type.value),
    databaseTables: connectionId() !== '' && connectionId() !== null ? schemaTableOptions(schemaState(connectionId()).items) : [],
    // ADM-1520: the events of the step's provider in the apps catalog (a Jira trigger's `event_types`), and the
    // person's Let's Code projects (a Roll back deployment step's `code_workspace`), as [value, label].
    connectorEvents: connectorEventOptions(catalog?.apps?.value, data.value.provider),
    codeProjects: otherWorkspace(doc.meta) ? [] : projectOptions(codeProjectsState().items)
      .map((p) => [p.id, p.ready ? p.name : `${p.name} (not ready yet)`]),
  }))

  // ── tests run the DRAFT as a dry run up to a node (D4); the draft is saved first by useWorkflowRun ──
  // The manual trigger's inputs, or the photo a frame workflow's test stands in for the camera frame with (wfFrame.js).
  const manualInputs = computed(() => runInputs(doc.nodes.value))
  const frameWorkflow = computed(() => isFrameWorkflow(doc.nodes.value))
  /** Each manual input's declared default, the payload a test from the node window uses. */
  function testPayload() { return Object.fromEntries(manualInputs.value.map((i) => [i.key, i.default ?? ''])) }
  const needsPhoto = computed(() => manualInputs.value.some((i) => i.type === 'image'))
  const needsInputs = computed(() => inputsNeedAsking(manualInputs.value))
  function testUpTo(untilNode) {
    if (!mayRun.value) return Promise.resolve({ ok: false, reason: 'not_allowed' })
    // An image input has no default, nor has a required input left empty: the Run dialog asks for them, then starts
    // the same test.
    if (needsInputs.value && askInputs) {
      askInputs({ dryRun: true, untilNode })
      return Promise.resolve({ ok: false, reason: 'asking_inputs' })
    }
    return run.start({ dryRun: true, untilNode, payload: testPayload() })
  }

  const api = {
    node, data, type, def, manualInputs, needsPhoto, needsInputs, frameWorkflow, testUpTo, listStates, readOnly: isReadOnly, canRun: mayRun, states, sources, varKeys, checkContext, checkText, tokenState,
    set, patch, save, discard, saveOps, dirty, changedKeys, problems, hasProblems, setProblem, advanced, bindText, bindCustom,
    activeField, mapOpen, registerField, unregisterField, insertIntoActive, announce, announcement,
    issues, issuesAt, lists, doc, history, run, catalog,
  }

  /**
   * An editor for a step NESTED in this node (a for-each's inner step, ADM-1351): the same editor, whose `data` is the
   * nested step's and whose writes go through `write(nextData)`, which puts the parent's key whole in the draft. SchemaForm and WfVarField read it like the node's own editor, so the nested step's settings
   * are drawn from the registry. Call it in a component's setup (it watches the vision models the nested step needs).
   */
  api.scoped = function scoped({ type: nestedType, data: nestedData, write }) {
    const fields = () => wfDef(nestedType.value)?.fields || []
    watchVisionModels(fields)
    const put = (values) => { if (!isReadOnly.value) write({ ...nestedData.value, ...values }) }
    return {
      ...api,
      type: nestedType,
      def: computed(() => wfDef(nestedType.value)),
      data: nestedData,
      listStates: computed(() => listStatesFor(fields())),
      patch: put,
      set: (key, value) => put({ [key]: value }),
      bindText: (key) => bindCustom(key, () => nestedData.value[key], (v) => put({ [key]: v })),
    }
  }
  return api
}

export function provideNodeEditor(editor) { provide(NODE_EDITOR, editor) }

/** The editor of the node window this component is in. Throws outside one: a settings field must never edit blind. */
export function useNodeEditor() {
  const editor = inject(NODE_EDITOR, null)
  if (!editor) throw new Error('This workflow setting is shown outside the node window (no node editor).')
  return editor
}

/** The editor when there is one (WfVarField also works on its own, with its props). */
export function useOptionalNodeEditor() { return inject(NODE_EDITOR, null) }

const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** `saved` with `draft` over it; a draft key set to undefined is removed (the update_node rule). */
export function mergeDraft(saved, draft) {
  const out = { ...(saved || {}) }
  for (const [k, v] of Object.entries(draft || {})) {
    if (v === undefined) delete out[k]
    else out[k] = v
  }
  return out
}

/**
 * The connection operations a change of a step's named outputs needs (wfBranchHandles before and after):
 *   - the step stops branching: its branch connections become plain ones (sourceHandle removed);
 *   - the step starts branching: its plain connections take the first branch;
 *   - a branch was removed (a Router route): its connections are removed.
 */
export function branchEdgeOps(node, beforeData, afterData, edges) {
  const before = wfBranchHandles(node.type, beforeData)
  const after = wfBranchHandles(node.type, afterData)
  // A retry connection (ADM-1520) leaves the step on no named output: it is never re-pointed.
  const out = (edges || []).filter((e) => e.source === node.id && e.type !== 'retry')
  const ops = []
  if (before.length && !after.length) {
    for (const e of out) if (before.includes(e.sourceHandle)) ops.push({ op: 'update_edge', id: e.id, patch: { sourceHandle: undefined } })
  } else if (!before.length && after.length) {
    for (const e of out) if (!e.sourceHandle) ops.push({ op: 'update_edge', id: e.id, patch: { sourceHandle: after[0] } })
  } else if (before.length && after.length) {
    for (const e of out) if (before.includes(e.sourceHandle) && !after.includes(e.sourceHandle)) ops.push({ op: 'remove_edge', id: e.id })
  }
  return ops
}
