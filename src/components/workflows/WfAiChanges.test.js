// @vitest-environment jsdom
// The changes the AI builder proposed, as ONE compact card (ADM-1471): how many and what kind, Review (the list, each
// change with its own accept and reject), Reject all and Accept all; one line with the result once none is waiting.
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import WfAiChanges from './WfAiChanges.vue'

const hunk = (index, kind, state = 'pending', extra = {}) => ({
  index, target: { kind, id: `x${index}` }, mark: 'add', state, summary: `${kind === 'edge' ? 'Connect' : 'Add step'} ${index}`, error: null, ...extra,
})
const NINE = [0, 1, 2, 3, 4].map((i) => hunk(i, 'node')).concat([5, 6, 7, 8].map((i) => hunk(i, 'edge')))
const mountCard = (props) => mount(WfAiChanges, { props, attachTo: document.body })

describe('WfAiChanges', () => {
  it('says how many changes and what kind, with Review, Reject all and Accept all; the list starts closed', () => {
    const w = mountCard({ hunks: NINE })
    expect(w.get('[data-test="wfac-summary"]').text()).toBe('9 changes: 5 steps, 4 connections')
    expect(w.get('[data-test="wfac-status"]').text()).toBe('Shown on the canvas. Nothing changes until you accept.')
    const review = w.get('[data-test="wfac-review"]')
    expect(review.text()).toContain('Review')
    expect(review.attributes('aria-expanded')).toBe('false')
    expect(review.attributes('aria-controls')).toBe(w.get('[data-test="wfac-list"]').attributes('id'))
    expect(w.get('[data-test="wfac-list"]').isVisible()).toBe(false)
    expect(w.find('[data-test="wfab-accept-all"]').exists()).toBe(true)
    expect(w.find('[data-test="wfab-reject-all"]').exists()).toBe(true)
    w.unmount()
  })

  it('one kind, a note and variables are named too', () => {
    expect(mountCard({ hunks: [hunk(0, 'node')] }).get('[data-test="wfac-summary"]').text()).toBe('1 change: 1 step')
    expect(mountCard({ hunks: [hunk(0, 'note'), hunk(1, 'vars')] }).get('[data-test="wfac-summary"]').text())
      .toBe('2 changes: 1 note, 1 variables change')
  })

  it('Review opens the list: each waiting change has its own accept and reject; a decided one says what was decided', async () => {
    const hunks = [hunk(0, 'node'), hunk(1, 'edge', 'accepted'), hunk(2, 'node', 'refused', { error: { message: 'its step is gone' } })]
    const w = mountCard({ hunks })
    expect(w.get('[data-test="wfac-status"]').text()).toBe("1 waiting, 1 accepted, 1 can’t be applied.")
    await w.get('[data-test="wfac-review"]').trigger('click')
    expect(w.get('[data-test="wfac-list"]').isVisible()).toBe(true)
    expect(w.get('[data-test="wfab-accept-0"]').attributes('aria-label')).toBe('Accept: Add step 0')
    await w.get('[data-test="wfab-accept-0"]').trigger('click')
    await w.get('[data-test="wfab-reject-0"]').trigger('click')
    expect(w.emitted('accept')[0][0].index).toBe(0)
    expect(w.emitted('reject')[0][0].index).toBe(0)
    expect(w.find('[data-test="wfab-accept-1"]').exists()).toBe(false)
    expect(w.get('[data-test="wfab-hunk-1"]').text()).toContain('Accepted')
    expect(w.get('[data-test="wfab-refused"]').text()).toBe("Can’t be applied: its step is gone")
    w.unmount()
  })

  it('Accept all and Reject all ask the page; once none waits, the card is one line and takes the focus', async () => {
    const w = mountCard({ hunks: NINE.map((h) => ({ ...h })), unsaved: true })
    await w.get('[data-test="wfab-accept-all"]').trigger('click')
    expect(w.emitted('accept-all')).toHaveLength(1)
    await w.setProps({ hunks: NINE.map((h) => ({ ...h, state: 'accepted' })) })
    await w.get('[data-test="wfac-review"]').trigger('click')       // the page decided them: the card settles
    const result = w.get('[data-test="wfac-result"]')
    expect(result.text()).toBe('Accepted 9 changes. Save to keep them.')
    expect(w.find('[data-test="wfab-accept-all"]').exists()).toBe(false)
    expect(w.find('[data-test="wfac-summary"]').exists()).toBe(false)
    expect(w.get('[data-test="wfac-review"]').text()).toContain('Show changes')
    w.unmount()
  })

  it('moves the focus to the result line after Accept all decided the last change', async () => {
    // The page decides them in place, as useWorkflowProposal does with its reactive hunks.
    const hunks = reactive([hunk(0, 'node'), hunk(1, 'edge')])
    const w = mount(WfAiChanges, {
      props: { hunks, onAcceptAll: () => hunks.forEach((h) => { h.state = 'accepted' }) },
      attachTo: document.body,
    })
    w.get('[data-test="wfab-accept-all"]').element.focus()
    await w.get('[data-test="wfab-accept-all"]').trigger('click')
    await nextTick()
    await nextTick()
    expect(document.activeElement).toBe(w.get('[data-test="wfac-result"]').element)
    expect(w.get('[data-test="wfac-result"]').text()).toBe('Accepted 2 changes.')
    w.unmount()
  })

  it('says a mixed result plainly, and offers Undo while the agent change is the last one', async () => {
    const mixed = [hunk(0, 'node', 'accepted'), hunk(1, 'edge', 'rejected'), hunk(2, 'edge', 'rejected')]
    const w = mountCard({ hunks: mixed, unsaved: true, undoLabel: 'Agent change' })
    expect(w.get('[data-test="wfac-result"]').text()).toBe('Accepted 1 change, rejected 2. Save to keep them.')
    await w.get('[data-test="wfab-undo"]').trigger('click')
    expect(w.emitted('undo')).toHaveLength(1)
    expect(mountCard({ hunks: [hunk(0, 'node', 'rejected')] }).get('[data-test="wfac-result"]').text()).toBe('Rejected 1 change.')
    expect(mountCard({ hunks: [hunk(0, 'node', 'accepted')], unsaved: false }).get('[data-test="wfac-result"]').text()).toBe('Accepted 1 change.')
    expect(mountCard({ hunks: [hunk(0, 'node', 'accepted')] }).find('[data-test="wfab-undo"]').exists()).toBe(false)
    w.unmount()
  })

  it('lists the problems the workflow still has with the changes', () => {
    const w = mountCard({ hunks: NINE, issues: [{ node_id: 'slack', message: 'needs a channel' }] })
    expect(w.get('[data-test="wfab-issues"]').text()).toContain('slack: needs a channel')
  })
})
