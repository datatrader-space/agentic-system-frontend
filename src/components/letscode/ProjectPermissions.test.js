// @vitest-environment jsdom
// ADM-1484: the project's permission rules (allow / ask / deny) and its hooks, in one panel. Rules are listed by what
// they do, added, changed and removed through the server (which validates them and says why it refuses one); what no
// rule changes is shown as the server says it. Hooks show what the project has, and turn on only for exactly those.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const api = vi.hoisted(() => ({
  getPermissionRules: vi.fn(), addPermissionRule: vi.fn(), updatePermissionRule: vi.fn(), deletePermissionRule: vi.fn(),
  getProjectHooks: vi.fn(), setProjectHooks: vi.fn(),
}))
vi.mock('@/services/lcRulesApi', () => ({ default: api }))
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }))
vi.mock('@/composables/useNotify', () => ({ notify }))
const confirm = vi.hoisted(() => vi.fn(() => Promise.resolve(true)))
vi.mock('@/composables/useConfirm', () => ({ confirm }))

import ProjectPermissions from './ProjectPermissions.vue'

const RULES = [
  { id: 'a', behavior: 'allow', rule: 'CODE_RUN_COMMAND(npm install *)', source: 'card', created_at: '2026-12-07T10:00:00Z' },
  { id: 'd', behavior: 'deny', rule: 'CODE_RUN_COMMAND(curl *)', source: 'panel', created_at: '2026-12-07T10:00:00Z' },
]
const HOOKS = {
  state: 'off', digest: 'abc', problems: [], seen_at: '2026-12-07T10:00:00Z',
  hooks: [{ event: 'PreToolUse', matcher: 'CODE_RUN_COMMAND', command: './check.sh', timeout: 60, source: '.aadml/settings.json', runs_here: true }],
}

let w
const $ = (sel) => document.querySelector(sel)
const $$ = (sel) => [...document.querySelectorAll(sel)]
async function openPanel(tab = 'rules') {
  w = mount(ProjectPermissions, { props: { repoId: 7 }, attachTo: document.body, global: { stubs: { Icon: true } } })
  await w.vm.openPanel(tab)
  await flushPromises()
}
async function type(sel, value) {
  const el = $(sel)
  el.value = value
  el.dispatchEvent(new Event('input'))
  await flushPromises()
}

beforeEach(() => {
  vi.clearAllMocks()
  api.getPermissionRules.mockResolvedValue({ data: { rules: RULES, never_overridden: ['Pushing to GitHub and opening a pull request always ask you.'] } })
  api.getProjectHooks.mockResolvedValue({ data: HOOKS })
  api.addPermissionRule.mockResolvedValue({ data: { rule: { id: 'n' }, created: true } })
  api.updatePermissionRule.mockResolvedValue({ data: { rule: {} } })
  api.deletePermissionRule.mockResolvedValue({})
  api.setProjectHooks.mockImplementation((_r, body) => Promise.resolve({ data: { ...HOOKS, state: body.action === 'on' ? 'on' : 'off' } }))
})
afterEach(() => { w?.unmount(); document.body.textContent = '' })

describe('ProjectPermissions: rules', () => {
  it('lists the rules by what they do, deny first, and what no rule changes', async () => {
    await openPanel()
    expect(api.getPermissionRules).toHaveBeenCalledWith(7)
    expect($$('.pp-rule').map((e) => e.textContent)).toEqual(['CODE_RUN_COMMAND(curl *)', 'CODE_RUN_COMMAND(npm install *)'])
    expect($('.pp-never').textContent).toContain('Pushing to GitHub')
    expect($('[data-test="perms-rule-a"]').textContent).toContain('Saved from an approval card')
  })

  it("adds a rule with what it does, and shows the server's reason when it refuses one", async () => {
    await openPanel()
    $$('input[name="pp-behavior"]').find((i) => i.value === 'ask').click()
    await type('#pp-new-rule', 'CODE_WRITE_FILE(./src/**)')
    $('[data-test="perms-add"]').click()
    await flushPromises()
    expect(api.addPermissionRule).toHaveBeenCalledWith(7, 'ask', 'CODE_WRITE_FILE(./src/**)')
    api.addPermissionRule.mockRejectedValueOnce({ response: { data: { error: 'CODE_GIT_PUSH always asks you; an allow rule cannot change that.' } } })
    await type('#pp-new-rule', 'CODE_GIT_PUSH')
    $('[data-test="perms-add"]').click()
    await flushPromises()
    expect($('#pp-add-err').textContent).toContain('always asks you')
  })

  it('changes and removes a rule (a custom confirm, never a native one)', async () => {
    await openPanel()
    $$('button').find((b) => b.getAttribute('aria-label') === 'Change the rule CODE_RUN_COMMAND(curl *)').click()
    await flushPromises()
    const sel = $('select.pp-select')
    sel.value = 'ask'
    sel.dispatchEvent(new Event('change'))
    $$('.pp-edit button').find((b) => b.textContent.trim() === 'Save').click()
    await flushPromises()
    expect(api.updatePermissionRule).toHaveBeenCalledWith(7, 'd', { behavior: 'ask', rule: 'CODE_RUN_COMMAND(curl *)' })
    $$('button').find((b) => b.getAttribute('aria-label') === 'Remove the rule CODE_RUN_COMMAND(npm install *)').click()
    await flushPromises()
    expect(confirm).toHaveBeenCalled()
    expect(api.deletePermissionRule).toHaveBeenCalledWith(7, 'a')
  })
})

describe('ProjectPermissions: hooks', () => {
  it("shows the project's hooks and turns them on for exactly those (the digest it read)", async () => {
    await openPanel('hooks')
    expect($('[data-test="hooks-state"]').textContent).toContain('Hooks are off')
    expect($$('.pp-rule').map((e) => e.textContent)).toEqual(['./check.sh'])
    $('[data-test="hooks-on"]').click()
    await flushPromises()
    expect(confirm).toHaveBeenCalled()
    expect(api.setProjectHooks).toHaveBeenCalledWith(7, { action: 'on', digest: 'abc' })
    expect($('[data-test="hooks-state"]').textContent).toContain('Hooks are on')
    $('[data-test="hooks-off"]').click()
    await flushPromises()
    expect(api.setProjectHooks).toHaveBeenLastCalledWith(7, { action: 'off' })
  })

  it('reads them again from the project, and says when the hooks changed', async () => {
    api.getProjectHooks.mockResolvedValueOnce({ data: { ...HOOKS, state: 'changed' } })
    await openPanel('hooks')
    expect($('[data-test="hooks-state"]').textContent).toContain('do not run')
    $('[data-test="hooks-read"]').click()
    await flushPromises()
    expect(api.setProjectHooks).toHaveBeenCalledWith(7, { action: 'read' })
  })

  it('a project never read is read once when the Hooks tab opens', async () => {
    api.getProjectHooks.mockResolvedValue({ data: { state: 'none', hooks: [], problems: [], digest: '', seen_at: null } })
    await openPanel('hooks')
    expect(api.setProjectHooks).toHaveBeenCalledTimes(1)
    expect(api.setProjectHooks).toHaveBeenCalledWith(7, { action: 'read' })
  })
})
