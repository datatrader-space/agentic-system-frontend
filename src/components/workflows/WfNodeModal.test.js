// @vitest-environment jsdom
// The compact step window (ADM-1413 plan §4): docked window with header, tabs and footer; edits buffered until Save
// (ONE history entry, one undo), Cancel / Escape discard asking first (the app's confirm), the mapping panel beside it
// (ancestors only, real values, insert at the caret, search, `item` in an Iterator's scope, variables), tests of the
// DRAFT up to a step (D4), the step menu, the Output tab with iterations, and read-only.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref, shallowRef } from 'vue'
import WfNodeModal from './WfNodeModal.vue'
import { fakeCatalog, fakeDoc, fakeRun, HARNESS_WORKFLOW_ID } from './wfNodeModal.testHarness'
import { useWorkflowHistory } from '@/composables/useWorkflowHistory'
import { confirmState, _settleConfirm } from '@/composables/useConfirm'
import { wfDef } from '@/config/wfNodeDefinitions'

const people = vi.hoisted(() => ({ results: [] }))
const peopleApi = vi.hoisted(() => vi.fn(async () => ({ data: { results: people.results } })))
// A tool's inputs (ADM-1470: the Run tool step's form reads GET /workflow-graphs/tool-inputs/): every test tool takes `q`.
const toolInputsApi = vi.hoisted(() => vi.fn(async (tool) => ({ data: { tool, inputs: [{ name: 'q', type: 'string', required: true }] } })))
vi.mock('@/services/api', () => ({ default: { get: vi.fn(async () => ({ data: [] })), getMediaRoutes: vi.fn(), getWorkflowPeople: peopleApi, getWorkflowToolInputs: toolInputsApi } }))

// Every id is a UUID, as the API names it (ADM-1452); the old number is the last digits.
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const OLGA = uuid(1)
const ANN = uuid(7)

const tick = async () => { await flushPromises(); await nextTick(); await new Promise((r) => setTimeout(r, 0)); await nextTick() }

const baseNodes = [
  { id: 'start', type: 'trigger.manual', data: { inputs: [{ key: 'city', default: 'Oslo' }] } },
  { id: 'fetch', type: 'action.tool', data: { tool: 'T', params_json: '{}' } },
  { id: 'think', type: 'llm.call', data: { prompt: '', output_mode: 'text' } },
]
const baseEdges = [{ id: 'e1', source: 'start', target: 'fetch' }, { id: 'e2', source: 'fetch', target: 'think' }]

let wrapper
afterEach(() => {
  if (confirmState.open) _settleConfirm(false)
  wrapper?.unmount(); wrapper = null; document.body.innerHTML = ''
})

function mountModal({ nodeId = 'think', nodes = baseNodes, edges = baseEdges, vars = {}, lastRun = null, nodeStates = {}, viewed = null, validation = null, readOnly = false, canRun = true, live = null, owner = null, askInputs = null, timeline = null, tools = null } = {}) {
  const doc = fakeDoc({ nodes, edges, vars })
  doc.meta.owner = owner
  const history = useWorkflowHistory(doc)
  const run = fakeRun({ lastRun, nodeStates, viewed })
  run.live.value = live
  run.shownRun = shallowRef(timeline ? { timeline } : null)
  const catalog = fakeCatalog(['T'], tools)
  const open = ref(true)
  const Host = defineComponent({
    setup: () => () => h(WfNodeModal, {
      open: open.value, 'onUpdate:open': (v) => { open.value = v }, nodeId, doc, history, run, catalog, validation, readOnly, canRun, askInputs,
    }),
  })
  wrapper = mount(Host, { attachTo: document.body, global: { stubs: { RouterLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' } } } })
  return { doc, history, run, catalog, open }
}
const q = (sel) => document.body.querySelector(sel)
const qa = (sel) => [...document.body.querySelectorAll(sel)]
const button = (text) => qa('button').find((b) => b.textContent.trim() === text)
const menuItem = (text) => qa('[role="menuitem"]').find((b) => b.textContent.trim().includes(text))
const promptField = () => q('textarea[placeholder^="Extract the decisions"]')
const nodeData = (doc, id) => doc.nodes.value.find((n) => n.id === id).data
async function type(el, value) {
  el.focus()
  el.dispatchEvent(new Event('focus'))
  el.value = value
  el.dispatchEvent(new Event('input'))
  await tick()
}
async function openMenu(label) {
  q(`[aria-label="${label}"]`).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await tick()
}
async function chooseMenu(label, item) {
  await openMenu(label)
  menuItem(item).click()
  await tick()
}
async function focusPrompt() {
  const p = promptField()
  p.focus()
  p.dispatchEvent(new Event('focus'))
  await tick()
  return p
}

describe('WfNodeModal: the compact step window', () => {
  it('opens as a labelled dialog docked right: icon, "<category> · <step>", the name, menu, Expand, Help and Close', async () => {
    const { run, catalog } = mountModal()
    await tick()
    const dialog = q('[role="dialog"]')
    expect(dialog.classList.contains('wfw')).toBe(true)
    expect(q('.wfw-kind').textContent).toBe('AI · Model call')
    expect(q('.wfw-title').textContent.trim()).toBe('Model call')
    expect(dialog.getAttribute('aria-labelledby')).toBe(q('.wfw-title').id)
    for (const label of ['Step actions', 'Expand the window', 'Help for this step', 'Close']) expect(q(`[aria-label="${label}"]`)).not.toBeNull()
    expect(qa('[role="separator"]')).toHaveLength(0)
    expect(run.loadLastRun).toHaveBeenCalledTimes(1)
    expect(catalog.load).toHaveBeenCalled()
  })

  it('a tool step names its app and tool in the header', async () => {
    mountModal({ nodeId: 'fetch', tools: [{ name: 'T', category: 'github', display_name: 'Create an issue', parameters: [] }] })
    await tick()
    expect(q('.wfw-kind').textContent).toBe('Github · Create an issue')
  })

  it('Expand widens the same window, and Help shows the step hint and its id', async () => {
    mountModal({ nodeId: 'fetch' })
    await tick()
    q('[aria-label="Expand the window"]').click()
    await tick()
    expect(q('.wfw').classList.contains('wfw--wide')).toBe(true)
    expect(qa('[role="dialog"]')).toHaveLength(1)
    expect(q('[aria-label="Make the window narrow"]').getAttribute('aria-pressed')).toBe('true')
    q('[aria-label="Help for this step"]').click()
    await tick()
    // The step's hint, in the registry's words (workflows run on their own authorization: no approval card).
    expect(q('.wfw-help').textContent).toContain(wfDef('action.tool').hint)
    expect(q('.wfw-help').textContent).toContain('{{nodes.fetch.output}}')
  })

  it('tabs: Settings, Model and Output on a Model call; Agent on a Run agent; arrow keys move between them', async () => {
    mountModal()
    await tick()
    expect(qa('[role="tab"]').map((t) => t.textContent.trim())).toEqual(['Settings', 'Model', 'Output'])
    expect(q('input[id$="-model_id"]')).toBeNull()
    q('[role="tablist"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await tick()
    expect(q('[role="tab"][aria-selected="true"]').textContent.trim()).toBe('Model')
    expect(document.activeElement.textContent.trim()).toBe('Model')
    wrapper.unmount(); document.body.innerHTML = ''
    mountModal({ nodeId: 'ask', nodes: [{ id: 'ask', type: 'agent.run', data: { prompt: '' } }], edges: [] })
    await tick()
    expect(qa('[role="tab"]').map((t) => t.textContent.trim())).toEqual(['Settings', 'Agent', 'Output'])
    // ADM-1471: a built-in agent step's agent is fixed, so it has no Agent tab; it is named as its preset.
    wrapper.unmount(); document.body.innerHTML = ''
    mountModal({ nodeId: 'td', nodes: [{ id: 'td', type: 'agent.run', data: { preset: 'training_data', prompt: '' } }], edges: [] })
    await tick()
    expect(qa('[role="tab"]').map((t) => t.textContent.trim())).toEqual(['Settings', 'Output'])
    expect(document.body.textContent).toContain('Training Data agent')
    expect(document.body.textContent).toContain('Runs the built-in Training Assistant agent')
  })
})

describe('saving (plan §4.5)', () => {
  it('edits stay in the window until Save, which writes ONE history entry; one undo reverses it', async () => {
    const { doc, history, open } = mountModal()
    await tick()
    await type(promptField(), 'Summarise {{nodes.fetch.output.text}}')
    q('.wfw-title-btn').click()
    await tick()
    const rename = q('.wfw-rename-in')
    rename.value = 'Summary'
    rename.dispatchEvent(new Event('input'))
    rename.form.dispatchEvent(new Event('submit'))
    await tick()
    expect(q('.wfw-title').textContent.trim()).toBe('Summary')
    expect(nodeData(doc, 'think').prompt).toBe('')
    expect(history.past.value).toHaveLength(0)
    expect(q('.wfw-status').textContent).toBe('Unsaved changes')
    button('Save').click()
    await tick()
    expect(nodeData(doc, 'think')).toMatchObject({ prompt: 'Summarise {{nodes.fetch.output.text}}', label: 'Summary' })
    expect(history.past.value).toHaveLength(1)
    expect(history.past.value[0].label).toBe('Edit Summary')
    expect(open.value).toBe(false)
    history.undo()
    expect(nodeData(doc, 'think').prompt).toBe('')
    expect('label' in nodeData(doc, 'think')).toBe(false)
  })

  it('Cancel with changes asks first (the app confirm, never window.confirm); "Keep editing" keeps them, "Discard" drops them', async () => {
    const native = vi.spyOn(window, 'confirm').mockImplementation(() => true)
    const { doc, history, open } = mountModal()
    await tick()
    await type(promptField(), 'draft text')
    button('Cancel').click()
    await tick()
    expect(confirmState.open).toBe(true)
    expect(confirmState.title).toBe('Discard your changes?')
    _settleConfirm(false)
    await tick()
    expect(open.value).toBe(true)
    expect(promptField().value).toBe('draft text')
    button('Cancel').click()
    await tick()
    _settleConfirm(true)
    await tick()
    expect(open.value).toBe(false)
    expect(nodeData(doc, 'think').prompt).toBe('')
    expect(history.past.value).toHaveLength(0)
    expect(native).not.toHaveBeenCalled()
    native.mockRestore()
  })

  it('Escape asks the same way; with nothing changed it closes at once', async () => {
    const { open } = mountModal()
    await tick()
    await type(promptField(), 'x')
    q('[role="dialog"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await tick()
    expect(confirmState.open).toBe(true)
    _settleConfirm(true)
    await tick()
    expect(open.value).toBe(false)
    open.value = true
    await tick()
    q('[role="dialog"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await tick()
    expect(confirmState.open).toBe(false)
    expect(open.value).toBe(false)
  })

  it('a finding that names a field is shown under it, not at the top', async () => {
    const validation = { errors: [{ node_id: 'think', path: 'data.prompt', code: 'config.required', message: 'Write the prompt.' }], warnings: [] }
    mountModal({ validation })
    await tick()
    expect(q('.wfw-issues')).toBeNull()
    expect(promptField().closest('.fs').querySelector('.fs-errs').textContent).toContain('Write the prompt.')
  })

  it('works when the browser refuses storage, and Close without changes closes', async () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied') })
    const { open } = mountModal()
    await tick()
    await focusPrompt()
    expect(q('.mp')).not.toBeNull()
    q('[aria-label="Close"]').click()
    await tick()
    expect(open.value).toBe(false)
    getItem.mockRestore()
    setItem.mockRestore()
  })
})

describe('the mapping panel (plan §4.4)', () => {
  it('opens to the left when a mappable field is focused, and closes when focus moves to a control that takes no mapping', async () => {
    mountModal()
    await tick()
    expect(q('.mp')).toBeNull()
    await focusPrompt()
    const panel = q('.mp')
    expect(panel).not.toBeNull()
    expect(panel.parentElement.firstElementChild).toBe(panel)
    expect(panel.textContent).toContain('Inserts into Prompt, at the cursor.')
    q('[role="tab"]').dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    await tick()
    expect(q('.mp')).toBeNull()
  })

  it('lists only ancestors (never a step that runs later)', async () => {
    const nodes = [...baseNodes, { id: 'later', type: 'action.http', data: { url: '' } }]
    mountModal({ nodeId: 'fetch', nodes, edges: [...baseEdges, { id: 'e3', source: 'think', target: 'later' }],
      tools: [{ name: 'T', parameters: [{ name: 'q', type: 'string', required: true }] }] })
    await tick()
    const field = q('[id$="-p-q"]')
    field.focus(); field.dispatchEvent(new Event('focus'))
    await tick()
    expect(qa('.mp-src-label').map((e) => e.textContent.trim())).toEqual(['Trigger', 'Variables'])
  })

  it("shows the last run's REAL values; clicking a value inserts it at the cursor of the focused field", async () => {
    const { doc } = mountModal({ nodeStates: { fetch: { status: 'succeeded', output: { text: 'ok', result: { n: 1 } } } } })
    await tick()
    const p = await focusPrompt()
    p.value = 'Count: '
    p.dispatchEvent(new Event('input'))
    await tick()
    p.setSelectionRange(7, 7)
    p.dispatchEvent(new Event('blur'))
    expect(q('.mp').textContent).toContain('"ok"')
    const key = qa('.otree-insert').find((b) => b.dataset.token === '{{nodes.fetch.output.result.n}}')
    key.click()
    await tick()
    expect(promptField().value).toBe('Count: {{nodes.fetch.output.result.n}}')
    expect(document.body.textContent).toContain('Inserted {{nodes.fetch.output.result.n}} into Prompt.')
    button('Save').click()
    await tick()
    expect(nodeData(doc, 'think').prompt).toBe('Count: {{nodes.fetch.output.result.n}}')
  })

  it('the search keeps only matching keys and values', async () => {
    mountModal({ nodeStates: { fetch: { status: 'succeeded', output: { text: 'ok', result: { invoice: 7, other: 'x' } } } } })
    await tick()
    await focusPrompt()
    const search = q('.mp input[type="search"]')
    search.value = 'invoice'
    search.dispatchEvent(new Event('input'))
    await tick()
    expect(qa('.mp-src-label').map((e) => e.textContent.trim())).toEqual(['Run tool'])
    const tokens = qa('.otree-insert').map((b) => b.dataset.token)
    expect(tokens).toContain('{{nodes.fetch.output.result.invoice}}')
    expect(tokens).not.toContain('{{nodes.fetch.output.result.other}}')
    search.value = 'zzz'
    search.dispatchEvent(new Event('input'))
    await tick()
    expect(q('.mp').textContent).toContain('Nothing matches "zzz".')
  })

  it('inside an Iterator, `item` is at the top (the first item of the array from the last run), and Set variable values are listed', async () => {
    const nodes = [
      { id: 'start', type: 'trigger.manual', data: {} },
      { id: 'rows', type: 'action.http', data: {} },
      { id: 'sv', type: 'data.set_variable', data: { variables: [{ name: 'region', value: 'eu' }] } },
      { id: 'it', type: 'logic.iterator', data: { label: 'Each row', array: '{{nodes.rows.output.rows}}' } },
      { id: 'think', type: 'llm.call', data: { prompt: '' } },
    ]
    const edges = [{ id: 'a', source: 'start', target: 'rows' }, { id: 'b', source: 'rows', target: 'sv' }, { id: 'c', source: 'sv', target: 'it' }, { id: 'd', source: 'it', target: 'think' }]
    mountModal({ nodes, edges, vars: { tier: { default: 'gold' } }, nodeStates: { rows: { status: 'succeeded', output: { rows: [{ sku: 'A1' }, { sku: 'B2' }] } } } })
    await tick()
    await focusPrompt()
    expect(qa('.mp-src-label')[0].textContent.trim()).toBe('Current item of Each row')
    expect(qa('.otree-insert').map((b) => b.dataset.token)).toEqual(expect.arrayContaining(['{{item.sku}}', '{{vars.region}}', '{{vars.tier}}']))
  })

  it('offers "Run upstream (test)" when nothing has run, up to the PARENT step, with the inputs\' defaults', async () => {
    const { run } = mountModal()
    await tick()
    await focusPrompt()
    button('Run upstream (test)').click()
    await tick()
    expect(run.start).toHaveBeenCalledWith({ dryRun: true, untilNode: 'fetch', payload: { city: 'Oslo' } })
  })

  it('names the run on screen when a past run is viewed', async () => {
    const nodes = { fetch: { status: 'succeeded', output: { text: 'ok' } } }
    mountModal({ lastRun: { runId: uuid(3), status: 'success', draftChangedSince: false, nodes }, viewed: { id: uuid(2), status: 'failed', node_runs: [] } })
    await tick()
    await focusPrompt()
    expect(document.body.textContent).toContain(`Values from run #${uuid(2)} (failed), the run on screen.`)
    expect(button('Run upstream (test)')).toBeUndefined()
  })
})

describe('tests of the draft (D4)', () => {
  it('"Test this step" is in the footer menu; with changes it saves them first (one entry), then runs up to this step', async () => {
    const { run, history, doc } = mountModal()
    await tick()
    await chooseMenu('More step actions', 'Test this step')
    expect(run.start).toHaveBeenCalledWith({ dryRun: true, untilNode: 'think', payload: { city: 'Oslo' } })
    expect(history.past.value).toHaveLength(0)
    await type(promptField(), 'Go')
    await openMenu('More step actions')
    menuItem('Save and test this step').click()
    await tick()
    expect(history.past.value).toHaveLength(1)
    expect(nodeData(doc, 'think').prompt).toBe('Go')
    expect(run.start).toHaveBeenCalledTimes(2)
  })

  it('with an image input, the test opens the Run dialog instead of sending defaults (ADM-1351)', async () => {
    const askInputs = vi.fn()
    const nodes = [{ ...baseNodes[0], data: { inputs: [{ key: 'city', default: 'Oslo' }, { key: 'photo', type: 'image' }] } }, ...baseNodes.slice(1)]
    const { run } = mountModal({ nodes, askInputs })
    await tick()
    await chooseMenu('More step actions', 'Test this step')
    expect(askInputs).toHaveBeenCalledWith({ dryRun: true, untilNode: 'think' })
    expect(run.start).not.toHaveBeenCalled()
  })
})

describe('the step menu', () => {
  it('Turn off goes into the draft and says the step is off; Save writes it', async () => {
    const { doc, history } = mountModal()
    await tick()
    await chooseMenu('Step actions', 'Turn off')
    expect(q('.wfw-off').textContent).toContain('This step is turned off.')
    expect(nodeData(doc, 'think').disabled).toBeUndefined()
    button('Save').click()
    await tick()
    expect(nodeData(doc, 'think').disabled).toBe(true)
    expect(history.past.value).toHaveLength(1)
  })

  it('a trigger has no Turn off', async () => {
    mountModal({ nodeId: 'start' })
    await tick()
    await openMenu('Step actions')
    expect(menuItem('Turn off')).toBeUndefined()
    expect(menuItem('Delete')).toBeTruthy()
  })

  it('Duplicate adds a copy as one entry; it waits while there are unsaved changes', async () => {
    const { doc, history } = mountModal()
    await tick()
    await chooseMenu('Step actions', 'Duplicate')
    expect(doc.nodes.value.map((n) => n.id)).toEqual(['start', 'fetch', 'think', 'llm_call'])
    expect(history.past.value.map((e) => e.label)).toEqual(['Duplicate'])
    await type(promptField(), 'changed')
    await openMenu('Step actions')
    expect(menuItem('Duplicate (save first)').hasAttribute('data-disabled')).toBe(true)
  })

  it('Delete asks, then removes the step and its connections as one entry, and closes', async () => {
    const { doc, history, open } = mountModal()
    await tick()
    await chooseMenu('Step actions', 'Delete')
    expect(confirmState.title).toBe('Delete this step?')
    _settleConfirm(true)
    await tick()
    expect(doc.nodes.value.map((n) => n.id)).toEqual(['start', 'fetch'])
    expect(doc.edges.value.map((e) => e.id)).toEqual(['e1'])
    expect(history.past.value.map((e) => e.label)).toEqual(['Delete step'])
    expect(open.value).toBe(false)
  })

  it('"Show advanced settings" shows the run settings and Turn off', async () => {
    mountModal({ nodeId: 'fetch' })
    await tick()
    expect(q('.ns-adv')).toBeNull()
    q('.wfw-adv-in').click()
    await tick()
    expect(q('.ns-adv').textContent).toContain('Reliability')
    expect(q('.ns-adv').textContent).toContain('Turn this step off.')
  })
})

describe('the Output tab', () => {
  const outputTab = () => qa('[role="tab"]').find((t) => t.textContent.trim() === 'Output')

  it('shows the last output as a tree, and a step that ran per item has an iteration picker', async () => {
    const timeline = [
      { node_id: 'think', iteration: 1, iteration_of: 'it', status: 'succeeded', output: { text: 'first' } },
      { node_id: 'think', iteration: 2, iteration_of: 'it', status: 'failed', output: null, error: 'boom' },
      { node_id: 'think', iteration: 3, iteration_of: 'it', status: 'succeeded', output: { text: 'third' } },
    ]
    mountModal({ nodeStates: { think: { status: 'succeeded', output: { text: 'third' } } }, timeline })
    await tick()
    outputTab().click()
    await tick()
    const picker = q('select[id$="-iter"]')
    expect([...picker.options].map((o) => o.textContent)).toEqual(['1 of 3', '2 of 3 (failed)', '3 of 3'])
    expect(picker.value).toBe('3')
    expect(q('.op').textContent).toContain('third')
    picker.value = '1'
    picker.dispatchEvent(new Event('change'))
    await tick()
    expect(q('.op').textContent).toContain('first')
  })

  it('a sub-workflow step waiting on its child run links to that run', async () => {
    const nodeStates = { sub: { status: 'waiting', output: { awaiting_subworkflow: true, sub_run_id: uuid(77) } } }
    mountModal({ nodeId: 'sub', nodes: [{ id: 'sub', type: 'action.subworkflow', data: { graph_id: uuid(5) } }], edges: [], nodeStates })
    await tick()
    outputTab().click()
    await tick()
    const link = q('.op-sub a')
    expect(link.textContent).toContain(`Open run #${uuid(77)}`)
    expect(JSON.parse(link.dataset.to)).toEqual({ name: 'dashboard-workflow-runs', query: { run: uuid(77) } })
  })
})

describe('the channel secret and approvers keep working in the window', () => {
  it("channel trigger: the secret picker offers only SECRET variables and shows Validate's findings beside it", async () => {
    const nodes = [{ id: 'chan', type: 'trigger.channel', data: { platform: 'slack', channel: '' } }]
    const vars = { slack_secret: { secret: true }, plain: { default: 'x' } }
    const validation = {
      errors: [{ node_id: 'chan', path: 'data.secret_var', code: 'config.secret_var_unknown', message: "Secret variable 'nope' is not declared as a secret variable." }],
      warnings: [{ node_id: 'chan', path: 'data.secret_var', code: 'config.secret_missing', message: 'Slack signs its deliveries: choose the secret variable.' }],
    }
    const { doc, history } = mountModal({ nodeId: 'chan', nodes, edges: [], vars, validation })
    await tick()
    const select = q('.csf select')
    expect([...select.options].map((o) => o.value)).toEqual(['', 'slack_secret'])
    expect(q('.csf-msg--warn').textContent).toContain('Slack signs its deliveries')
    expect(q('.csf-msg--err').textContent).toContain('not declared as a secret variable')
    expect(q('.wfw-issues')).toBeNull()
    select.value = 'slack_secret'
    select.dispatchEvent(new Event('change'))
    await tick()
    button('Save').click()
    await tick()
    expect(doc.nodes.value[0].data.secret_var).toBe('slack_secret')
    expect(history.past.value).toHaveLength(1)
  })

  it('approvers: ticking people stores their user ids; Save is one entry', async () => {
    people.results = [{ user_id: OLGA, email: 'owner@x.test', name: 'Olga Owner', role: 'owner' }, { user_id: ANN, email: 'ann@x.test', name: 'Ann', role: 'viewer' }]
    const { doc, history } = mountModal({ nodeId: 'ok', nodes: [{ id: 'ok', type: 'logic.approval', data: { message: 'Go?' } }], edges: [] })
    await tick()
    qa('.apf-row').find((r) => r.textContent.includes('Ann')).querySelector('input').click()
    await tick()
    button('Save').click()
    await tick()
    expect(doc.nodes.value[0].data.approvers).toEqual([ANN])
    expect(history.past.value).toHaveLength(1)
    expect(peopleApi).toHaveBeenCalledWith(HARNESS_WORKFLOW_ID)
  })

  it('approvers saved by a number (from before ADM-1452) name nobody: not ticked, not listed, dropped on the next tick', async () => {
    people.results = [{ user_id: OLGA, email: 'owner@x.test', name: 'Olga Owner', role: 'owner' }, { user_id: 7, email: 'old@x.test', name: 'Old row', role: 'viewer' },
      { user_id: ANN, email: 'ann@x.test', name: 'Ann', role: 'viewer' }]
    const { doc } = mountModal({ nodeId: 'ok', nodes: [{ id: 'ok', type: 'logic.approval', data: { message: 'Go?', approvers: [3, '7'] } }], edges: [] })
    await tick()
    expect(qa('.apf-row').map((r) => r.querySelector('.apf-name').textContent)).toEqual(['Olga Owner', 'Ann'])
    expect(qa('.apf-row input:checked')).toHaveLength(0)
    expect(document.body.textContent).toContain('Nobody ticked: the owner decides.')
    qa('.apf-row').find((r) => r.textContent.includes('Ann')).querySelector('input').click()
    await tick()
    button('Save').click()
    await tick()
    expect(doc.nodes.value[0].data.approvers).toEqual([ANN])
  })

  it('an approver who no longer has access is shown by a generic word, never by their id', async () => {
    const GONE = uuid(99)
    people.results = [{ user_id: OLGA, email: 'owner@x.test', name: 'Olga Owner', role: 'owner' }]
    mountModal({ nodeId: 'ok', nodes: [{ id: 'ok', type: 'logic.approval', data: { message: 'Go?', approvers: [GONE] } }], edges: [] })
    await tick()
    const gone = qa('.apf-row').find((r) => r.textContent.includes('No longer has access'))
    expect(gone.querySelector('.apf-name').textContent).toBe('Unknown person')
    expect(gone.querySelector('input').checked).toBe(true)
    expect(document.body.textContent).not.toContain(GONE)
  })

  it('an approver who is a viewer can still decide: the decision sits outside the disabled settings', async () => {
    people.results = []
    const { run } = mountModal({
      nodeId: 'ok', nodes: [{ id: 'ok', type: 'logic.approval', data: { message: 'Go?', approvers: [uuid(3)] } }], edges: [],
      readOnly: true, canRun: false, live: { id: uuid(5), status: 'waiting' }, nodeStates: { ok: { status: 'waiting', output: { can_decide: true } } },
    })
    await tick()
    const approve = button('Approve')
    expect(approve.disabled).toBe(false)
    expect(approve.closest('fieldset')).toBeNull()
    approve.click()
    expect(run.decide).toHaveBeenCalledWith('ok', 'approve')
  })
})

describe('read only (a viewer or runner, ADM-1339)', () => {
  it('everything is shown, nothing is editable, there is no Save, and the tests are hidden for a viewer', async () => {
    people.results = []
    const { doc, history, open } = mountModal({ readOnly: true, canRun: false })
    await tick()
    expect(document.body.textContent).toContain('Your role on this workflow lets you see this step, not change it.')
    expect(promptField().closest('fieldset').disabled).toBe(true)
    await type(promptField(), 'changed')
    expect(nodeData(doc, 'think').prompt).toBe('')
    expect(history.past.value).toHaveLength(0)
    expect(button('Save')).toBeUndefined()
    expect(q('[aria-label="Step actions"]')).toBeNull()
    expect(q('[aria-label="More step actions"]')).toBeNull()
    expect(q('.wfw-title-btn')).toBeNull()
    expect(q('.mp')).toBeNull()
    button('Close').click()
    await tick()
    expect(confirmState.open).toBe(false)
    expect(open.value).toBe(false)
  })

  it('a runner keeps the tests of the draft', async () => {
    const { run } = mountModal({ readOnly: true, canRun: true })
    await tick()
    await chooseMenu('More step actions', 'Test this step')
    expect(run.start).toHaveBeenCalledWith({ dryRun: true, untilNode: 'think', payload: { city: 'Oslo' } })
  })

  it('a trigger address the server keeps from a viewer or runner is explained', async () => {
    mountModal({ nodeId: 'hook', nodes: [{ id: 'hook', type: 'trigger.webhook', data: {} }], edges: [], readOnly: true, canRun: true })
    await tick()
    expect(q('.iu-empty').textContent).toBe('Only the owner and editors of this workflow see this address.')
  })
})
