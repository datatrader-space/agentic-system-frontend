// @vitest-environment jsdom
// Workflows list page (ADM-1333, F16 / F2 / F15): the card actions are real buttons beside the card's own
// button, each with an aria-label; the archive confirmation names a control that exists ("Show archived"), and
// that control and Restore work; Templates is a link to the Templates page (ADM-1413); folders and labels (ADM-1413)
// filter, move, create, rename and delete; and the page's colours are theme tokens, never hard-coded light ones.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, RouterLinkStub } from '@vue/test-utils'
import { nextTick } from 'vue'
import source from './WorkflowsList.vue?raw'

const api = vi.hoisted(() => ({
  getWorkflowGraphs: vi.fn(),
  getWorkflowFolders: vi.fn(),
  createWorkflowFolder: vi.fn(),
  renameWorkflowFolder: vi.fn(),
  deleteWorkflowFolder: vi.fn(() => Promise.resolve({ data: null })),
  getWorkflowLabels: vi.fn(),
  createWorkflowLabel: vi.fn(),
  updateWorkflowLabel: vi.fn(),
  deleteWorkflowLabel: vi.fn(() => Promise.resolve({ data: null })),
  moveWorkflowToFolder: vi.fn(),
  setWorkflowLabels: vi.fn(),
  deleteWorkflowGraph: vi.fn(() => Promise.resolve({ data: { archived: true } })),
  saveWorkflowGraph: vi.fn(() => Promise.resolve({ data: { is_active: true } })),
  getWorkflowGraph: vi.fn(),
  createWorkflowGraph: vi.fn(),
  exportWorkflowGraph: vi.fn(),
  importWorkflowGraph: vi.fn(),
  getWorkflowExamples: vi.fn(),
  getWorkflowExample: vi.fn(),
  copyWorkflowExample: vi.fn(),
}))
const confirmMock = vi.hoisted(() => vi.fn(() => Promise.resolve(true)))
const push = vi.hoisted(() => vi.fn())
const replace = vi.hoisted(() => vi.fn())
const route = vi.hoisted(() => ({ query: {} }))
const notifyMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }))
vi.mock('../services/api', () => ({ default: api }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push, replace }), useRoute: () => route }))
vi.mock('@/composables/useNotify', () => ({ notify: notifyMock }))
vi.mock('@/composables/useConfirm', () => ({ confirm: confirmMock }))
vi.mock('../utils/saveBlob', () => ({ saveBlob: vi.fn() }))

import WorkflowsList from './WorkflowsList.vue'

const tick = async () => { await flushPromises(); await nextTick(); await new Promise((r) => setTimeout(r, 0)); await nextTick() }

// Workflows and people are named by their UUIDs (ADM-1452): WF(n) is workflow n's, whose card reads "Flow n".
const WF = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ME = '00000000-0000-4000-8001-000000000001'
const SAM = '00000000-0000-4000-8001-000000000005'
const page = (rows, extra = {}) => ({ data: { count: rows.length, next: null, results: rows, ...extra } })
const graph = (id, over = {}) => ({
  id: WF(id), name: `Flow ${id}`, status: 'draft', is_active: true, node_count: 2, run_count: 1, description: '', last_run: null,
  my_role: 'owner', owner: { id: ME, email: 'me@x.test', name: 'Me' }, ...over,
})

let wrapper
function mountPage() {
  wrapper = mount(WorkflowsList, { attachTo: document.body, global: { stubs: { Icon: true, PageLoader: true, RouterLink: RouterLinkStub } } })
  return wrapper
}

beforeEach(() => {
  vi.clearAllMocks()
  route.query = {}
  api.getWorkflowGraphs.mockResolvedValue(page([graph(1), graph(2)]))
  api.getWorkflowFolders.mockResolvedValue({ data: { can_edit: true, folders: [] } })
  api.getWorkflowLabels.mockResolvedValue({ data: { can_edit: true, colors: ['gray', 'red'], labels: [] } })
})
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

describe('WorkflowsList — card actions (F16)', () => {
  it('puts the actions in real buttons beside the card button, never inside it', async () => {
    const w = mountPage()
    await tick()
    const cards = w.findAll('article.wf-card')
    expect(cards).toHaveLength(2)
    const main = cards[0].find('button.wf-card__main')
    expect(main.exists()).toBe(true)
    // Nothing interactive nested inside the card's own button.
    expect(main.findAll('button, [role="button"], a')).toHaveLength(0)
    const labels = cards[0].findAll('.wf-card__actions button').map((b) => b.attributes('aria-label'))
    expect(labels).toEqual(['Duplicate Flow 1', 'Export Flow 1', 'Archive Flow 1', 'More actions for Flow 1'])
    for (const b of cards[0].findAll('.wf-card__actions button')) expect(b.attributes('type')).toBe('button')
  })

  it('an action does not also open the builder', async () => {
    api.exportWorkflowGraph.mockResolvedValue({ data: { filename: 'Flow_1.json', data: {}, report: { counts: { mapped: 2 } } } })
    const w = mountPage()
    await tick()
    // ADM-1487: Export offers the builder's four formats (WfExportItems).
    w.find('[aria-label="Export Flow 1"]').element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await tick()
    const items = [...document.body.querySelectorAll('[role="menuitem"]')]
    expect(items.map((i) => i.textContent.trim())).toEqual(['AADML workflow file', 'n8n workflow', 'Make.com blueprint', 'Zapier Zap'])
    items[1].click()
    await tick()
    expect(api.exportWorkflowGraph).toHaveBeenCalledWith(WF(1), 'n8n')
    expect(notifyMock.success).toHaveBeenCalledWith('Exported Flow_1.json')
    expect(push).not.toHaveBeenCalled()
    await w.findAll('button.wf-card__main')[0].trigger('click')
    expect(push).toHaveBeenCalledWith(`/dashboard/workflow-builder/${WF(1)}`)
  })

  it('shows the actions on hover, on keyboard focus inside the card and always on touch', () => {
    expect(source).toMatch(/\.wf-card:focus-within \.wf-card__act/)
    expect(source).toMatch(/\.wf-card:hover \.wf-card__act/)
    expect(source).toMatch(/@media \(hover: none\), \(pointer: coarse\) \{\s*\.wf-card__act, \.wf-card__open \{ opacity: 1; \}/)
  })
})

describe('WorkflowsList — archive names a real control (F16)', () => {
  it('the archive confirmation names "Show archived", which exists on the page', async () => {
    const w = mountPage()
    await tick()
    await w.find('[aria-label="Archive Flow 1"]').trigger('click')
    await tick()
    const msg = confirmMock.mock.calls[0][0].message
    expect(msg).toContain('"Show archived"')
    expect(msg).not.toContain('Include archived')
    expect(w.find('label.wf-list__toggle').text()).toBe('Show archived')
    expect(api.deleteWorkflowGraph).toHaveBeenCalledWith(WF(1))
    expect(w.findAll('article.wf-card')).toHaveLength(1)
  })

  it('Show archived asks the server for archived workflows, and Restore brings one back', async () => {
    const w = mountPage()
    await tick()
    expect(api.getWorkflowGraphs).toHaveBeenLastCalledWith({ limit: 30, offset: 0 })
    api.getWorkflowGraphs.mockResolvedValue(page([graph(1), graph(3, { is_active: false })]))
    await w.find('label.wf-list__toggle input').setValue(true)
    await tick()
    expect(api.getWorkflowGraphs).toHaveBeenLastCalledWith({ limit: 30, offset: 0, include_archived: 'true' })
    const archived = w.findAll('article.wf-card')[1]
    expect(archived.text()).toContain('archived')
    expect(archived.find('[aria-label="Archive Flow 3"]').exists()).toBe(false)
    await archived.find('[aria-label="Restore Flow 3"]').trigger('click')
    await tick()
    expect(api.saveWorkflowGraph).toHaveBeenCalledWith(WF(3), { is_active: true })
    expect(w.findAll('article.wf-card')[1].find('[aria-label="Archive Flow 3"]').exists()).toBe(true)
  })
})

describe('WorkflowsList — shared with me (ADM-1339)', () => {
  const shared = (id, role) => graph(id, { my_role: role, owner: { id: SAM, email: 'sam@x.test', name: 'Sam Lee' } })

  it('lists owned and shared workflows by default, and narrows with ?shared=mine or ?shared=me', async () => {
    const w = mountPage()
    await tick()
    expect(api.getWorkflowGraphs).toHaveBeenLastCalledWith({ limit: 30, offset: 0 })
    const radios = w.findAll('input[name="wf-scope"]')
    expect(radios.map((r) => r.element.closest('label').textContent.trim())).toEqual(['All', 'Mine', 'Shared with me'])
    api.getWorkflowGraphs.mockResolvedValue(page([shared(4, 'runner')]))
    await radios[2].setValue(true)
    await tick()
    expect(api.getWorkflowGraphs).toHaveBeenLastCalledWith({ limit: 30, offset: 0, shared: 'me' })
    await radios[1].setValue(true)
    await tick()
    expect(api.getWorkflowGraphs).toHaveBeenLastCalledWith({ limit: 30, offset: 0, shared: 'mine' })
  })

  it('a shared card names the owner and my role, and offers no owner-only action', async () => {
    api.getWorkflowGraphs.mockResolvedValue(page([graph(1), shared(4, 'runner'), shared(6, 'viewer')]))
    const w = mountPage()
    await tick()
    const cards = w.findAll('article.wf-card')
    expect(cards[0].find('.wf-card__shared').exists()).toBe(false)
    expect(cards[1].find('.wf-card__shared').text()).toBe('Shared by Sam LeeRunner')
    expect(cards[2].find('.wf-card__shared').text()).toContain('Viewer')
    expect(cards[1].findAll('.wf-card__actions button').map((b) => b.attributes('aria-label'))).toEqual(['Duplicate Flow 4', 'Export Flow 4'])
  })

  it('an archived shared workflow offers no Restore; a role the page does not know is read as viewer', async () => {
    api.getWorkflowGraphs.mockResolvedValue(page([shared(4, 'editor'), graph(7, { is_active: false, my_role: 'superuser' })]))
    const w = mountPage()
    await tick()
    const cards = w.findAll('article.wf-card')
    expect(cards[0].find('[aria-label="Archive Flow 4"]').exists()).toBe(false)
    expect(cards[1].find('[aria-label="Restore Flow 7"]').exists()).toBe(false)
    expect(cards[1].find('.wf-chip--role').text()).toBe('Viewer')
  })

  it('an empty "Shared with me" says so, without offering to create a workflow', async () => {
    const w = mountPage()
    await tick()
    api.getWorkflowGraphs.mockResolvedValue(page([]))
    await w.findAll('input[name="wf-scope"]')[2].setValue(true)
    await tick()
    expect(w.text()).toContain('Nothing is shared with you yet')
    expect(w.text()).not.toContain('Create your first workflow')
  })
})

describe('WorkflowsList — Templates is a link to the Templates page (ADM-1413)', () => {
  it('links to the Templates page and no longer opens a templates dialog', async () => {
    const w = mountPage()
    await tick()
    const link = w.findAllComponents(RouterLinkStub).find((l) => l.text().includes('Templates'))
    expect(link.props('to')).toEqual({ name: 'dashboard-workflow-templates' })
    expect(source).not.toMatch(/getWorkflowGraphTemplates|createWorkflowGraphFromTemplate/)
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  })
})

// ── Folders and labels (ADM-1413) ───────────────────────────────────────────────────────────────────────────────
const SALES = { id: 'f-sales', name: 'Sales', workflow_count: 2 }
const OPS = { id: 'f-ops', name: 'Ops', workflow_count: 0 }
const URGENT = { id: 'l-urgent', name: 'Urgent', color: 'red', workflow_count: 1 }
const WEEKLY = { id: 'l-weekly', name: 'Weekly', color: 'green', workflow_count: 0 }

function withOrganize({ folders = [SALES, OPS], labels = [URGENT, WEEKLY], canEdit = true } = {}) {
  api.getWorkflowFolders.mockResolvedValue({ data: { can_edit: canEdit, folders } })
  api.getWorkflowLabels.mockResolvedValue({ data: { can_edit: canEdit, colors: ['gray', 'red', 'green'], labels } })
}
const folderRow = (name) => wrapper.findAll('li.wf-folder-row').find((r) => r.text().includes(name))
const folderButton = (name) => wrapper.findAll('nav[aria-label="Folders"] button.wf-folder').find((b) => b.text().includes(name))
const menuItem = (text) => [...document.body.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent.trim() === text)
async function openMenu(label) {
  await wrapper.find(`[aria-label="${label}"]`).trigger('keydown', { key: 'Enter' })
  await tick()
}
async function choose(text) {
  const item = menuItem(text)
  expect(item, `menu item ${text}`).toBeTruthy()
  item.click()
  await tick()
}
function fakeDataTransfer() {
  const data = {}
  return { types: [], effectAllowed: '', dropEffect: '', setData(t, v) { data[t] = v; this.types.push(t) }, getData: (t) => data[t] || '' }
}

describe('WorkflowsList — folders (ADM-1413)', () => {
  it('lists All workflows, each folder with its count, and No folder; a folder narrows the list on the server', async () => {
    withOrganize()
    const w = mountPage()
    await tick()
    const names = w.findAll('nav[aria-label="Folders"] button.wf-folder').map((b) => b.text())
    expect(names).toEqual(['All workflows', 'Sales2, 2 workflows', 'Ops0, 0 workflows', 'No folder', 'New folder'])
    expect(folderButton('All workflows').attributes('aria-current')).toBe('true')

    await folderButton('Sales').trigger('click')
    await tick()
    expect(api.getWorkflowGraphs).toHaveBeenLastCalledWith({ limit: 30, offset: 0, folder: 'f-sales' })
    expect(replace).toHaveBeenLastCalledWith({ query: { folder: 'f-sales', label: undefined } })
    expect(folderButton('Sales').attributes('aria-current')).toBe('true')
    expect(folderButton('All workflows').attributes('aria-current')).toBeUndefined()

    await folderButton('No folder').trigger('click')
    await tick()
    expect(api.getWorkflowGraphs).toHaveBeenLastCalledWith({ limit: 30, offset: 0, folder: 'none' })
  })

  it('an empty folder says so and offers the whole list again', async () => {
    withOrganize()
    const w = mountPage()
    await tick()
    api.getWorkflowGraphs.mockResolvedValue(page([]))
    await folderButton('Ops').trigger('click')
    await tick()
    expect(w.text()).toContain('No workflows in “Ops”.')
    expect(w.text()).not.toContain('Create your first workflow')
    api.getWorkflowGraphs.mockResolvedValue(page([graph(1)]))
    await w.findAll('button').find((b) => b.text() === 'Show all workflows').trigger('click')
    await tick()
    expect(api.getWorkflowGraphs).toHaveBeenLastCalledWith({ limit: 30, offset: 0 })
    expect(w.findAll('article.wf-card')).toHaveLength(1)
  })

  it('creates a folder from an inline field (no native prompt) and reads the folders again', async () => {
    withOrganize({ folders: [] })
    api.createWorkflowFolder.mockResolvedValue({ data: { id: 'f-new', name: 'Finance' } })
    const w = mountPage()
    await tick()
    await folderButton('New folder').trigger('click')
    await tick()
    const input = w.find('#wf-new-folder')
    expect(document.activeElement).toBe(input.element)
    api.getWorkflowFolders.mockResolvedValue({ data: { can_edit: true, folders: [{ id: 'f-new', name: 'Finance', workflow_count: 0 }] } })
    await input.setValue('  Finance ')
    await input.element.form.dispatchEvent(new Event('submit', { cancelable: true }))
    await tick()
    expect(api.createWorkflowFolder).toHaveBeenCalledWith('Finance')
    expect(folderButton('Finance')).toBeTruthy()
    expect(notifyMock.success).toHaveBeenCalledWith('Folder created')
  })

  it('a refused create shows the server reason and keeps the folders as they were', async () => {
    withOrganize()
    api.createWorkflowFolder.mockRejectedValue({ response: { status: 409, data: { error: 'A folder named Sales exists.', code: 'name_taken' } } })
    const w = mountPage()
    await tick()
    await folderButton('New folder').trigger('click')
    await tick()
    await w.find('#wf-new-folder').setValue('Sales')
    await w.find('#wf-new-folder').element.form.dispatchEvent(new Event('submit', { cancelable: true }))
    await tick()
    expect(notifyMock.error).toHaveBeenCalledWith('A folder named Sales exists.')
    expect(w.findAll('li.wf-folder-row')).toHaveLength(3)
  })

  it('renames a folder in place from its menu, and the cards show the new name', async () => {
    withOrganize()
    api.getWorkflowGraphs.mockResolvedValue(page([graph(1, { folder: { id: 'f-sales', name: 'Sales' } })]))
    api.renameWorkflowFolder.mockResolvedValue({ data: { id: 'f-sales', name: 'Revenue' } })
    const w = mountPage()
    await tick()
    expect(w.find('.wf-card__folder').text()).toBe('Sales')
    await openMenu('Folder actions for Sales')
    await choose('Rename')
    const input = w.find('#wf-rename-f-sales')
    expect(input.element.value).toBe('Sales')
    await input.setValue('Revenue')
    await input.element.form.dispatchEvent(new Event('submit', { cancelable: true }))
    await tick()
    expect(api.renameWorkflowFolder).toHaveBeenCalledWith('f-sales', 'Revenue')
    expect(folderButton('Revenue')).toBeTruthy()
    expect(w.find('.wf-card__folder').text()).toBe('Revenue')
  })

  it('deletes a folder only after the app confirm; its workflows stay, in no folder', async () => {
    withOrganize()
    api.getWorkflowGraphs.mockResolvedValue(page([graph(1, { folder: { id: 'f-sales', name: 'Sales' } })]))
    const w = mountPage()
    await tick()
    confirmMock.mockResolvedValueOnce(false)
    await openMenu('Folder actions for Sales')
    await choose('Delete folder')
    expect(confirmMock).toHaveBeenCalledTimes(1)
    expect(confirmMock.mock.calls[0][0]).toMatchObject({ title: 'Delete folder?', confirmText: 'Delete folder', danger: true })
    expect(confirmMock.mock.calls[0][0].message).toContain('Its 2 workflows stay, in no folder.')
    expect(api.deleteWorkflowFolder).not.toHaveBeenCalled()

    await openMenu('Folder actions for Sales')
    await choose('Delete folder')
    expect(api.deleteWorkflowFolder).toHaveBeenCalledWith('f-sales')
    expect(folderButton('Sales')).toBeUndefined()
    expect(w.find('.wf-card__folder').exists()).toBe(false)
  })

  it('deleting the folder on screen goes back to All workflows', async () => {
    withOrganize()
    const w = mountPage()
    await tick()
    await folderButton('Sales').trigger('click')
    await tick()
    await openMenu('Folder actions for Sales')
    await choose('Delete folder')
    expect(api.getWorkflowGraphs).toHaveBeenLastCalledWith({ limit: 30, offset: 0 })
    expect(folderButton('All workflows').attributes('aria-current')).toBe('true')
    expect(w.text()).not.toContain('Sales')
  })

  it('a failed folder load says so with Try again and still lists the workflows', async () => {
    api.getWorkflowFolders.mockRejectedValueOnce({ response: { status: 500, data: { error: 'Folders are unavailable.' } } })
    const w = mountPage()
    await tick()
    const alert = w.find('nav[aria-label="Folders"] [role="alert"]')
    expect(alert.text()).toContain('Folders are unavailable.')
    expect(w.findAll('article.wf-card')).toHaveLength(2)
    withOrganize()
    await alert.find('button').trigger('click')
    await tick()
    expect(w.find('nav[aria-label="Folders"] [role="alert"]').exists()).toBe(false)
    expect(folderButton('Sales')).toBeTruthy()
  })

  it('without the edit right there is no New folder, no folder menu, no card menu and no drag', async () => {
    withOrganize({ canEdit: false })
    const w = mountPage()
    await tick()
    expect(folderButton('New folder')).toBeUndefined()
    expect(w.find('[aria-label="Folder actions for Sales"]').exists()).toBe(false)
    expect(w.find('[aria-label="More actions for Flow 1"]').exists()).toBe(false)
    expect(w.find('article.wf-card').attributes('draggable')).toBe('false')
  })
})

describe('WorkflowsList — moving a workflow (ADM-1413)', () => {
  it('Move to folder (the keyboard way) moves it, says so, and asks for the counts again', async () => {
    withOrganize()
    api.moveWorkflowToFolder.mockResolvedValue({ data: { folder: { id: 'f-ops', name: 'Ops' } } })
    const w = mountPage()
    await tick()
    await openMenu('More actions for Flow 1')
    await choose('Move to folder')
    const dialog = document.body.querySelector('[role="dialog"]')
    expect(dialog.textContent).toContain('Move “Flow 1” to a folder')
    const radios = [...dialog.querySelectorAll('input[name="wf-move-folder"]')]
    expect(radios.map((r) => r.closest('label').textContent.trim())).toEqual(['No folder', 'Sales', 'Ops'])
    expect(radios[0].checked).toBe(true)
    const moveBtn = [...dialog.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Move')
    expect(moveBtn.disabled).toBe(true)
    radios[2].click()
    await tick()
    moveBtn.click()
    await tick()
    expect(api.moveWorkflowToFolder).toHaveBeenCalledWith(WF(1), 'f-ops')
    expect(notifyMock.success).toHaveBeenCalledWith('Moved to Ops')
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    expect(w.findAll('article.wf-card')[0].find('.wf-card__folder').text()).toBe('Ops')
    expect(api.getWorkflowFolders.mock.calls.length).toBeGreaterThan(1)
  })

  it('a card dragged onto a folder is moved there; in a folder view a card moved out leaves the list', async () => {
    withOrganize()
    api.getWorkflowGraphs.mockResolvedValue(page([graph(1, { folder: { id: 'f-sales', name: 'Sales' } }), graph(2, { folder: { id: 'f-sales', name: 'Sales' } })]))
    api.moveWorkflowToFolder.mockResolvedValue({ data: { folder: null } })
    const w = mountPage()
    await tick()
    await folderButton('Sales').trigger('click')
    await tick()
    const card = w.findAll('article.wf-card')[0]
    expect(card.attributes('draggable')).toBe('true')
    const dt = fakeDataTransfer()
    await card.trigger('dragstart', { dataTransfer: dt })
    expect(dt.getData('application/x-aadml-workflow')).toBe(WF(1))
    expect(card.classes()).toContain('is-dragging')
    const target = folderRow('No folder')
    await target.trigger('dragover', { dataTransfer: dt })
    expect(target.classes()).toContain('is-drop')
    await target.trigger('drop', { dataTransfer: dt })
    await tick()
    expect(api.moveWorkflowToFolder).toHaveBeenCalledWith(WF(1), null)
    expect(notifyMock.success).toHaveBeenCalledWith('Moved out of its folder')
    expect(w.findAll('article.wf-card')).toHaveLength(1)
    expect(w.text()).toContain('Showing 1 of 1')
  })

  it('a drop of anything that is not a workflow card is ignored', async () => {
    withOrganize()
    mountPage()
    await tick()
    const dt = { types: ['text/plain'], getData: () => '1', dropEffect: '' }
    await folderRow('Ops').trigger('drop', { dataTransfer: dt })
    await tick()
    expect(api.moveWorkflowToFolder).not.toHaveBeenCalled()
  })

  it('a refused move tells why and leaves the card where it was', async () => {
    withOrganize()
    api.moveWorkflowToFolder.mockRejectedValue({ response: { status: 403, data: { error: 'Only an editor can move it.', code: 'forbidden_role' } } })
    const w = mountPage()
    await tick()
    const dt = fakeDataTransfer()
    await w.findAll('article.wf-card')[0].trigger('dragstart', { dataTransfer: dt })
    await folderRow('Ops').trigger('drop', { dataTransfer: dt })
    await tick()
    expect(notifyMock.error).toHaveBeenCalledWith('Only an editor can move it.')
    expect(w.findAll('article.wf-card')).toHaveLength(2)
    expect(w.find('.wf-card__folder').exists()).toBe(false)
  })

  it('a runner cannot drag or organize a shared workflow', async () => {
    withOrganize()
    api.getWorkflowGraphs.mockResolvedValue(page([graph(4, { my_role: 'runner', owner: { id: SAM, name: 'Sam' } })]))
    const w = mountPage()
    await tick()
    expect(w.find('article.wf-card').attributes('draggable')).toBe('false')
    expect(w.find('[aria-label="More actions for Flow 4"]').exists()).toBe(false)
  })
})

describe('WorkflowsList — labels (ADM-1413)', () => {
  it('shows each workflow\'s labels and filters by a label chip (pressed), and again to clear', async () => {
    withOrganize()
    api.getWorkflowGraphs.mockResolvedValue(page([graph(1, { labels: [{ id: 'l-urgent', name: 'Urgent', color: 'red' }] }), graph(2)]))
    const w = mountPage()
    await tick()
    const cards = w.findAll('article.wf-card')
    expect(cards[0].find('[aria-label="Labels of Flow 1"]').text()).toBe('Urgent')
    expect(cards[1].find('.wf-card__labels').exists()).toBe(false)

    const chip = w.findAll('[aria-label="Filter by label"] button.wf-labels__chip').find((b) => b.text() === 'Urgent')
    expect(chip.attributes('aria-pressed')).toBe('false')
    await chip.trigger('click')
    await tick()
    expect(api.getWorkflowGraphs).toHaveBeenLastCalledWith({ limit: 30, offset: 0, label: 'l-urgent' })
    expect(replace).toHaveBeenLastCalledWith({ query: { folder: undefined, label: 'l-urgent' } })
    expect(chip.attributes('aria-pressed')).toBe('true')
    await chip.trigger('click')
    await tick()
    expect(api.getWorkflowGraphs).toHaveBeenLastCalledWith({ limit: 30, offset: 0 })
  })

  it('a folder and a label filter together', async () => {
    withOrganize()
    const w = mountPage()
    await tick()
    await folderButton('Sales').trigger('click')
    await w.findAll('button.wf-labels__chip').find((b) => b.text() === 'Weekly').trigger('click')
    await tick()
    expect(api.getWorkflowGraphs).toHaveBeenLastCalledWith({ limit: 30, offset: 0, folder: 'f-sales', label: 'l-weekly' })
  })

  it('Labels on a card: tick labels and Save sends their ids, and the card shows them', async () => {
    withOrganize()
    api.setWorkflowLabels.mockResolvedValue({ data: { labels: [{ id: 'l-weekly', name: 'Weekly', color: 'green' }] } })
    const w = mountPage()
    await tick()
    await openMenu('More actions for Flow 1')
    await choose('Labels')
    const dialog = document.body.querySelector('[role="dialog"]')
    expect(dialog.textContent).toContain('Labels of “Flow 1”')
    const boxes = [...dialog.querySelectorAll('input[type="checkbox"]')]
    expect(boxes.map((b) => b.closest('label').textContent.trim())).toEqual(['Urgent', 'Weekly'])
    boxes[1].click()
    await tick()
    ;[...dialog.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Save labels').click()
    await tick()
    expect(api.setWorkflowLabels).toHaveBeenCalledWith(WF(1), ['l-weekly'])
    expect(notifyMock.success).toHaveBeenCalledWith('Labels saved')
    expect(w.findAll('article.wf-card')[0].find('[aria-label="Labels of Flow 1"]').text()).toBe('Weekly')
  })

  it('a new label made in the card\'s Labels is created with its colour and ticked', async () => {
    withOrganize({ labels: [] })
    api.createWorkflowLabel.mockResolvedValue({ data: { id: 'l-new', name: 'Billing', color: 'red' } })
    mountPage()
    await tick()
    await openMenu('More actions for Flow 1')
    await choose('Labels')
    const dialog = document.body.querySelector('[role="dialog"]')
    expect(dialog.textContent).toContain('No labels yet.')
    const name = dialog.querySelector('#wf-lb-new')
    name.value = 'Billing'
    name.dispatchEvent(new Event('input'))
    dialog.querySelector('input[name="wf-lb-new-color"][value="red"]').click()
    api.getWorkflowLabels.mockResolvedValue({ data: { can_edit: true, colors: ['gray', 'red'], labels: [{ id: 'l-new', name: 'Billing', color: 'red', workflow_count: 0 }] } })
    await tick()
    name.form.dispatchEvent(new Event('submit', { cancelable: true }))
    await tick()
    expect(api.createWorkflowLabel).toHaveBeenCalledWith({ name: 'Billing', color: 'red' })
    const box = dialog.querySelector('input[type="checkbox"]')
    expect(box.closest('label').textContent.trim()).toBe('Billing')
    expect(box.checked).toBe(true)
  })

  it('Edit labels renames, recolours and deletes (after the app confirm); the cards follow', async () => {
    withOrganize()
    api.getWorkflowGraphs.mockResolvedValue(page([graph(1, { labels: [{ id: 'l-urgent', name: 'Urgent', color: 'red' }] })]))
    api.updateWorkflowLabel.mockResolvedValue({ data: { id: 'l-urgent', name: 'Now', color: 'green' } })
    const w = mountPage()
    await tick()
    await w.find('button.wf-labels__edit').trigger('click')
    await tick()
    const dialog = document.body.querySelector('[role="dialog"]')
    expect(dialog.textContent).toContain('1 workflow')
    dialog.querySelector('[aria-label="Edit label Urgent"]').click()
    await tick()
    const input = dialog.querySelector('#wf-lb-name-l-urgent')
    input.value = 'Now'
    input.dispatchEvent(new Event('input'))
    dialog.querySelector('input[name="wf-lb-color-l-urgent"][value="green"]').click()
    await tick()
    input.form.dispatchEvent(new Event('submit', { cancelable: true }))
    await tick()
    expect(api.updateWorkflowLabel).toHaveBeenCalledWith('l-urgent', { name: 'Now', color: 'green' })
    expect(w.find('[aria-label="Labels of Flow 1"]').text()).toBe('Now')

    dialog.querySelector('[aria-label="Delete label Now"]').click()
    await tick()
    expect(confirmMock.mock.calls.at(-1)[0]).toMatchObject({ title: 'Delete label?', danger: true })
    expect(api.deleteWorkflowLabel).toHaveBeenCalledWith('l-urgent')
    expect(w.find('[aria-label="Labels of Flow 1"]').exists()).toBe(false)
  })
})

describe('WorkflowsList — theme tokens and icons (F2 / F15)', () => {
  it('uses no hard-coded light colours or fixed-colour utilities', () => {
    // White text on the brand-blue primary button is the one fixed colour (it is the same in both themes).
    const hexes = (source.match(/#[0-9a-fA-F]{3,8}\b/g) || []).filter((h) => h.toLowerCase() !== '#fff')
    expect(hexes).toEqual([])
    expect(source).not.toMatch(/\b(?:bg|text|border)-(?:slate|gray|amber|emerald|rose|red|indigo|white)\b/)
    expect(source).not.toMatch(/\btext-ink(?:-soft|-faint)?\b/)
  })

  it('has no glyphs standing in for icons', () => {
    const template = source.slice(0, source.indexOf('<script'))
    expect(template).not.toMatch(/[×←↻]/)
    expect(template).not.toMatch(/Open builder →/)
  })
})

// ── Start from an example (ADM-1448 Phase 4, D3) ─────────────────────────────────────────────────────────────────
describe('WorkflowsList — Start from an example (ADM-1448)', () => {
  const EXAMPLES = [
    { key: 'restricted-area', name: 'Restricted area', description: 'After hours.', group: 'Security',
      requires: { zone: 'Redraw the zone over your camera.' },
      workflows: [{ role: 'frame', name: 'Restricted area - intrusion', steps: ['Each camera frame', 'Raise event'], node_count: 2 },
        { role: 'event', name: 'Intrusion - verify and alert', steps: ['Camera event', 'Alert people'], node_count: 2 }] },
    { key: 'blur-people', name: 'Blur people', description: 'Blur them.', group: 'Privacy', requires: {},
      workflows: [{ role: 'frame', name: 'Blur people', steps: ['Each camera frame', 'Blur'], node_count: 2 }] },
  ]
  const gallery = () => document.body.querySelector('[role="dialog"]')
  const inGallery = (label) => [...gallery().querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || b.textContent.trim()) === label)
  const pageButton = (w, text) => w.findAll('button').filter((b) => b.text().includes(text))

  beforeEach(() => { api.getWorkflowExamples.mockResolvedValue({ data: { examples: EXAMPLES } }) })

  it('opens from the header, lists the groups and the requires checklist, and puts ?examples=1 in the address', async () => {
    const w = mountPage()
    await tick()
    expect(gallery()).toBeNull()
    await pageButton(w, 'Start from an example')[0].trigger('click')
    await tick()
    expect(gallery().textContent).toContain('Start from an example')
    expect([...gallery().querySelectorAll('.wfx-group__title')].map((h) => h.textContent.trim())).toEqual(['Security', 'Privacy'])
    expect([...gallery().querySelectorAll('.wfx-req li')].map((l) => l.textContent.trim())).toEqual(['Redraw the zone over your camera.'])
    expect(replace).toHaveBeenLastCalledWith({ query: { examples: '1' } })
  })

  it('opens from the empty state', async () => {
    api.getWorkflowGraphs.mockResolvedValue(page([]))
    const w = mountPage()
    await tick()
    const empty = w.find('.wf-list__empty')
    expect(empty.text()).toContain('No workflows yet')
    await empty.findAll('button').find((b) => b.text().includes('Start from an example')).trigger('click')
    await tick()
    expect(gallery()).not.toBeNull()
    expect(api.getWorkflowExamples).toHaveBeenCalledTimes(1)
  })

  it('opens by itself when the address has ?examples=1 (the link from Training Data)', async () => {
    route.query = { examples: '1' }
    mountPage()
    await tick()
    expect(gallery()).not.toBeNull()
    expect(gallery().querySelectorAll('.wfx-card')).toHaveLength(2)
  })

  it('a copy opens the first workflow and the notification names both and where the second is', async () => {
    api.copyWorkflowExample.mockResolvedValue({ status: 201, data: { workflows: [
      { id: 'w-frame', name: 'Restricted area - intrusion' }, { id: 'w-event', name: 'Intrusion - verify and alert' }], requires: {} } })
    route.query = { examples: '1' }
    mountPage()
    await tick()
    inGallery('Use the example Restricted area').click()
    await tick()
    expect(api.copyWorkflowExample).toHaveBeenCalledWith('restricted-area', {})
    expect(push).toHaveBeenCalledWith('/dashboard/workflow-builder/w-frame')
    const [msg] = notifyMock.success.mock.calls[0]
    expect(msg).toContain('Made 2 workflows')
    expect(msg).toContain('“Restricted area - intrusion” is open now')
    expect(msg).toContain('“Intrusion - verify and alert” is in your Workflows list')
    // ?examples=1 is taken off before leaving, so Back returns to the list.
    expect(replace).toHaveBeenCalledWith({ query: { examples: undefined } })
    expect(gallery()).toBeNull()
  })

  it('a Viewer 403 shows the server words in the gallery and opens nothing', async () => {
    const said = 'Your role in this workspace cannot make workflows. Ask an owner or an editor to copy the example, or to give you the editor role.'
    api.copyWorkflowExample.mockRejectedValue({ response: { status: 403, data: { error: said, code: 'forbidden_role' } } })
    route.query = { examples: '1' }
    mountPage()
    await tick()
    inGallery('Use the example Blur people').click()
    await tick()
    expect(gallery().querySelector('[role="alert"]').textContent).toBe(said)
    expect(push).not.toHaveBeenCalled()
    expect(notifyMock.success).not.toHaveBeenCalled()
  })

  it('the Use buttons are disabled while a copy is in flight, and a second click makes no second copy', async () => {
    let resolve
    api.copyWorkflowExample.mockImplementation(() => new Promise((r) => { resolve = r }))
    route.query = { examples: '1' }
    mountPage()
    await tick()
    inGallery('Use the example Blur people').click()
    await nextTick()
    expect(inGallery('Use the example Blur people').disabled).toBe(true)
    expect(inGallery('Use the example Restricted area').disabled).toBe(true)
    inGallery('Use the example Restricted area').click()
    expect(api.copyWorkflowExample).toHaveBeenCalledTimes(1)
    resolve({ data: { workflows: [{ id: 'w-1', name: 'Blur people' }] } })
    await tick()
    expect(push).toHaveBeenCalledWith('/dashboard/workflow-builder/w-1')
    expect(notifyMock.success.mock.calls[0][0]).toContain('Made 1 workflow')
  })
})

// ADM-1487: Import opens the dialog that previews a file of AADML, n8n, Make.com or Zapier; the created workflow opens.
describe('WorkflowsList — import from another platform', () => {
  it('Import opens the dialog; a created workflow opens in the builder and its steps to set up are said', async () => {
    api.importWorkflowGraph.mockImplementation(async (fd) => (fd.get('confirm') === 'true'
      ? { data: { id: WF(77), import_valid: false, import_report: { counts: { needs_setup: 2 } } } }
      : { data: { format: 'make', name: 'Orders', graph: { nodes: [], edges: [] }, report: { counts: { mapped: 3, needs_setup: 2 }, steps: [] } } }))
    const w = mountPage()
    await tick()
    await w.findAll('button').find((b) => b.text().includes('Import')).trigger('click')
    await tick()
    expect(document.body.textContent).toContain('Import a workflow')
    ;[...document.body.querySelectorAll('input[type="radio"]')].find((r) => r.value === 'paste').click()
    await tick()
    const ta = document.body.querySelector('textarea')
    ta.value = '{"flow": []}'
    ta.dispatchEvent(new Event('input'))
    await tick()
    ;[...document.body.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Preview').click()
    await tick()
    expect(document.body.textContent).toContain('Make.com blueprint')
    ;[...document.body.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Create workflow').click()
    await tick()
    expect(push).toHaveBeenCalledWith(`/dashboard/workflow-builder/${WF(77)}`)
    expect(notifyMock.warning).toHaveBeenCalledWith('Imported. 2 steps need setting up before it runs.')
  })
})
