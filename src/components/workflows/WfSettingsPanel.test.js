// @vitest-environment jsdom
// Workflow settings (ADM-1413 plan §10.1): three Yes/No settings with their help, the limits under advanced, OK sends
// only what changed, Cancel drops it, and a viewer sees them disabled.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { reactive } from 'vue'
import WfSettingsPanel from './WfSettingsPanel.vue'

let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })
function fakeDoc(settings = {}) {
  const meta = reactive({ settings: { process_in_order: false, confidential: false, keep_failed_runs: false, max_concurrent_runs: null, spend_cap_usd: null, ...settings } })
  return { meta, updateSettings: vi.fn(async (values) => { meta.settings = { ...meta.settings, ...values }; return true }) }
}
async function mountPanel(doc, props = {}) {
  wrapper = mount(WfSettingsPanel, { attachTo: document.body, props: { open: true, doc, ...props } })
  await flushPromises()
}
const q = (s) => document.body.querySelector(s)
const qa = (s) => [...document.body.querySelectorAll(s)]
const radio = (title, answer) => qa('fieldset.wfs-q').find((f) => f.querySelector('legend').textContent === title)
  .querySelectorAll('input[type="radio"]')[answer === 'Yes' ? 0 : 1]
const button = (t) => qa('button').find((b) => b.textContent.trim() === t)

describe('WfSettingsPanel', () => {
  it('shows the three settings with their help, and OK sends only the changed values', async () => {
    const doc = fakeDoc({ confidential: true })
    await mountPanel(doc)
    expect(qa('fieldset.wfs-q legend').map((l) => l.textContent)).toEqual(['Process in order', 'Keep data confidential', 'Keep failed runs to retry'])
    expect(q('[role="dialog"]').textContent).toContain('the next run waits'.replace('the next run waits', 'waits for it'))
    expect(q('[role="dialog"]').textContent).toContain('stores no step inputs or outputs')
    expect(radio('Keep data confidential', 'Yes').checked).toBe(true)
    radio('Process in order', 'Yes').click()
    radio('Keep data confidential', 'No').click()
    button('OK').click()
    await flushPromises()
    expect(doc.updateSettings).toHaveBeenCalledWith({ process_in_order: true, confidential: false })
    expect(wrapper.emitted('update:open')).toEqual([[false]])
  })

  it('the limits are under Show advanced settings; Cancel drops the changes', async () => {
    const doc = fakeDoc()
    await mountPanel(doc)
    expect(q('[id$="-conc"]')).toBeNull()
    q('.wfs-adv-sw input').click()
    await flushPromises()
    const conc = q('input[id$="-conc"]')
    conc.value = '3'
    conc.dispatchEvent(new Event('input'))
    const cap = q('input[id$="-cap"]')
    cap.value = '2.5'
    cap.dispatchEvent(new Event('input'))
    await flushPromises()
    button('OK').click()
    await flushPromises()
    expect(doc.updateSettings).toHaveBeenCalledWith({ max_concurrent_runs: 3, spend_cap_usd: 2.5 })
    wrapper.unmount(); document.body.innerHTML = ''
    const other = fakeDoc()
    await mountPanel(other)
    radio('Keep failed runs to retry', 'Yes').click()
    button('Cancel').click()
    await flushPromises()
    expect(other.updateSettings).not.toHaveBeenCalled()
  })

  // ADM-1548: runs with the same concurrency key wait for each other, per_key_limit of them at a time.
  it('the concurrency key and runs per key are under advanced, sent only when changed', async () => {
    const doc = fakeDoc()
    doc.nodes = { value: [{ id: 't', type: 'trigger.connector', data: { provider: 'jira' } }] }
    await mountPanel(doc)
    q('.wfs-adv-sw input').click()
    await flushPromises()
    const key = q('input[id$="-key"]')
    expect(key.placeholder).toBe('{{trigger.issue.fields.components.0.name}}')
    expect(q('[role="dialog"]').textContent).toContain('Runs with the same key wait for each other; empty: no limit by key')
    key.value = '{{trigger.issue.fields.components.0.name}}'
    key.dispatchEvent(new Event('input'))
    const perKey = q('input[id$="-perkey"]')
    expect(perKey.value).toBe('1')
    perKey.value = '2'
    perKey.dispatchEvent(new Event('input'))
    await flushPromises()
    button('OK').click()
    await flushPromises()
    expect(doc.updateSettings).toHaveBeenCalledWith({ concurrency_key: '{{trigger.issue.fields.components.0.name}}', per_key_limit: 2 })
  })

  it('a saved key opens advanced; clearing it sends an empty key, and an emptied runs-per-key is 1', async () => {
    const doc = fakeDoc({ concurrency_key: '{{trigger.issue.key}}', per_key_limit: 3 })
    await mountPanel(doc)
    const key = q('input[id$="-key"]')
    expect(key.value).toBe('{{trigger.issue.key}}')
    key.value = ''
    key.dispatchEvent(new Event('input'))
    const perKey = q('input[id$="-perkey"]')
    perKey.value = ''
    perKey.dispatchEvent(new Event('input'))
    await flushPromises()
    button('OK').click()
    await flushPromises()
    expect(doc.updateSettings).toHaveBeenCalledWith({ concurrency_key: '', per_key_limit: 1 })
  })

  // ADM-1551: an empty limit is the platform default (stored as 0), and the server refuses more than its max.
  it('the concurrency limit shows the platform default and the server\'s max, and refuses more', async () => {
    const doc = fakeDoc({ max_concurrent_runs: 0 })
    doc.meta.concurrencyLimits = { default: 5, max: 50 }
    await mountPanel(doc)
    expect(q('input[id$="-conc"]')).toBeNull() // a stored 0 is no limit of its own: advanced stays closed
    q('.wfs-adv-sw input').click()
    await flushPromises()
    const conc = q('input[id$="-conc"]')
    expect(conc.value).toBe('')
    expect(conc.placeholder).toBe('Platform default (5)')
    expect(q('[role="dialog"]').textContent).toContain('up to 50. Empty: the platform default, 5.')
    expect(q('[role="dialog"]').textContent).not.toContain('No limit of its own')
    conc.value = '51'
    conc.dispatchEvent(new Event('input'))
    const perKey = q('input[id$="-perkey"]')
    perKey.value = '51'
    perKey.dispatchEvent(new Event('input'))
    await flushPromises()
    expect(qa('[role="alert"]').length).toBe(2)
    button('OK').click()
    await flushPromises()
    expect(doc.updateSettings).not.toHaveBeenCalled() // nothing valid changed: closes without a request
  })

  it('emptying a set concurrency limit sends 0, the server\'s platform default', async () => {
    const doc = fakeDoc({ max_concurrent_runs: 3 })
    doc.meta.concurrencyLimits = { default: 5, max: 50 }
    await mountPanel(doc)
    const conc = q('input[id$="-conc"]')
    expect(conc.value).toBe('3')
    conc.value = ''
    conc.dispatchEvent(new Event('input'))
    await flushPromises()
    button('OK').click()
    await flushPromises()
    expect(doc.updateSettings).toHaveBeenCalledWith({ max_concurrent_runs: 0 })
  })

  it('the server\'s "0.0000" spend limit is no limit: advanced stays closed', async () => {
    await mountPanel(fakeDoc({ spend_cap_usd: '0.0000' }))
    expect(q('input[id$="-cap"]')).toBeNull()
  })

  it('a set spend limit shows as a number; emptying it sends 0, never null', async () => {
    const doc = fakeDoc({ spend_cap_usd: '2.5000' })
    await mountPanel(doc)
    const cap = q('input[id$="-cap"]')
    expect(Number(cap.value)).toBe(2.5)
    cap.value = ''
    cap.dispatchEvent(new Event('input'))
    await flushPromises()
    button('OK').click()
    await flushPromises()
    expect(doc.updateSettings).toHaveBeenCalledWith({ spend_cap_usd: 0 })
  })

  it('a viewer sees the settings disabled and only Close', async () => {
    await mountPanel(fakeDoc(), { readOnly: true })
    expect(q('fieldset.wfs-set').disabled).toBe(true)
    expect(button('OK')).toBeUndefined()
    expect(button('Close')).toBeTruthy()
    expect(q('[role="dialog"]').textContent).toContain('lets you see these settings, not change them')
  })
})
