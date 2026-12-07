// @vitest-environment jsdom
//
// ADM-1484: a Let's Code step's card says when a rule of the person's or a hook of the project made it ask, and offers
// "Always allow for this project" only when the server put rules on the card (never for a push, a deploy or a protected
// file). Choosing it approves the call with scope "project": the server saves the rules it offered.
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'

import HITLModal from './HITLModal.vue'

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
