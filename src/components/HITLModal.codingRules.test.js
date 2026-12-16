// @vitest-environment jsdom
//
// ADM-1484: a Let's Code step's card says when a rule of the person's or a hook of the project made it ask, and offers
// "Always allow for this project" only when the server put rules on the card (never for a push, a deploy or a protected
// file). Choosing it approves the call with scope "project": the server saves the rules it offered.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'

import HITLModal from './HITLModal.vue'
import { useEditorContextPolicy, _resetEditorContextPolicy } from '@/composables/useEditorContextPolicy'

const card = (coding) => ({
  request_id: 'r1',
  interaction_type: 'approval',
  response_type: 'binary',
  urgency: 'high',
  summary: 'Approve running the tool “CODE_RUN_COMMAND”?',
  payload: {
    kind: 'tool_approval', tool: 'CODE_RUN_COMMAND', tool_name: 'CODE_RUN_COMMAND', session_approval: true,
    tool_args: { command: 'npm install lodash' },
    coding: { capability: 'run_command', risk: 'high', working_copy: '', ...coding },
  },
  working_copy: '',
  risk: 'high',
  timeout_at: new Date(Date.now() + 5 * 60_000).toISOString(),
})

const mountCard = (req) => mount(HITLModal, {
  props: { requests: [req] },
  global: { stubs: { teleport: true, transition: false } },
})

describe("a Let's Code card and the project's rules", () => {
  it('offers "Always allow for this project" with the rules the server offered, and answers with scope project', async () => {
    const w = mountCard(card({ decided_by: 'card', can_always_allow: true, suggested_rules: ['CODE_RUN_COMMAND(npm install *)'] }))
    const btn = w.find('[data-test="hitl-allow-project"]')
    expect(btn.exists()).toBe(true)
    expect(btn.attributes('title')).toContain('CODE_RUN_COMMAND(npm install *)')
    await btn.trigger('click')
    expect(w.emitted('respond')[0][0]).toMatchObject({ request_id: 'r1', response_value: { approved: true, scope: 'project' } })
  })

  it('never offers it when the server did not (a push, a deploy, a protected file, an ask rule)', () => {
    for (const coding of [{ can_always_allow: false, suggested_rules: [] }, { can_always_allow: true, suggested_rules: [] }, {}]) {
      expect(mountCard(card(coding)).find('[data-test="hitl-allow-project"]').exists()).toBe(false)
    }
  })

  it('says when a rule or a hook made it ask', () => {
    expect(mountCard(card({ decided_by: 'rule', rule: 'CODE_RUN_COMMAND(npm *)' })).find('[data-test="hitl-asked-by"]').text())
      .toBe('Your rule CODE_RUN_COMMAND(npm *)')
    expect(mountCard(card({ decided_by: 'hook' })).find('[data-test="hitl-asked-by"]').text()).toContain('hook')
    expect(mountCard(card({ decided_by: 'card' })).find('[data-test="hitl-asked-by"]').exists()).toBe(false)
  })
})

// Owner 2026-12-16: the agent is about to change a file the person has not saved. Never overwritten silently: the card
// offers the three ways on the server named, and Decline.
describe('the "file not saved" card (editor_unsaved)', () => {
  const unsaved = () => card({ capability: 'editor_unsaved', path: 'src/app.py',
    choices: ['save_mine', 'discard_mine', 'apply_on_top'] })
  // The workspace shares unsaved changes (its policy, read by the editor).
  beforeEach(() => { _resetEditorContextPolicy(); useEditorContextPolicy().policy.allowed.unsaved = true })
  afterEach(() => _resetEditorContextPolicy())

  it('"Apply on top" is not offered when the workspace policy does not share unsaved changes, or is not read yet', () => {
    useEditorContextPolicy().policy.allowed.unsaved = false
    const w = mountCard(unsaved())
    expect(w.find('[data-test="hitl-editor-apply_on_top"]').exists()).toBe(false)
    expect(w.find('[data-test="hitl-editor-save_mine"]').exists()).toBe(true)
    expect(w.find('[data-test="hitl-editor-discard_mine"]').exists()).toBe(true)
  })

  it('names the file and offers save, discard, apply on top and Change nothing, not the plain Approve', () => {
    const w = mountCard(unsaved())
    expect(w.get('[data-test="hitl-editor-unsaved"]').text()).toContain('src/app.py')
    expect(w.get('[data-test="hitl-editor-save_mine"]').text()).toBe('Save mine first')
    expect(w.get('[data-test="hitl-editor-discard_mine"]').text()).toBe('Discard mine')
    expect(w.get('[data-test="hitl-editor-apply_on_top"]').text()).toBe("Apply the agent's change on top of my unsaved text")
    expect(w.find('[data-test="hitl-approve"]').exists()).toBe(false)
    // ADM-1568: the no-op is named for what it does.
    expect(w.get('[data-test="hitl-decline"]').text()).toBe('Change nothing')
  })

  it.each(['save_mine', 'discard_mine', 'apply_on_top'])('%s answers approved with scope editor and the choice', async (choice) => {
    const w = mountCard(unsaved())
    await w.get(`[data-test="hitl-editor-${choice}"]`).trigger('click')
    expect(w.emitted('respond')[0][0]).toMatchObject({ request_id: 'r1', response_value: { approved: true, scope: 'editor', choice } })
  })

  it('Change nothing answers no', async () => {
    const w = mountCard(unsaved())
    await w.get('[data-test="hitl-decline"]').trigger('click')
    expect(w.emitted('respond')[0][0]).toMatchObject({ request_id: 'r1', response_value: false })
  })

  it('a choice the server did not offer is not shown', () => {
    const w = mountCard(card({ capability: 'editor_unsaved', path: 'a.py', choices: ['discard_mine', 'overwrite'] }))
    expect(w.findAll('[data-test^="hitl-editor-"]').map((b) => b.attributes('data-test')))
      .toEqual(['hitl-editor-unsaved', 'hitl-editor-discard_mine'])
  })
})
