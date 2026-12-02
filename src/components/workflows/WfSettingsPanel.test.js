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

  it('a viewer sees the settings disabled and only Close', async () => {
    await mountPanel(fakeDoc(), { readOnly: true })
    expect(q('fieldset.wfs-set').disabled).toBe(true)
    expect(button('OK')).toBeUndefined()
    expect(button('Close')).toBeTruthy()
    expect(q('[role="dialog"]').textContent).toContain('lets you see these settings, not change them')
  })
})
