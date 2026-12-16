// @vitest-environment jsdom
// What chat messages tell the Coding Agent about the editor (owner 2026-12-16): five switches, all on, the person's own;
// an item the workspace admin turned off is off and locked; an admin sets the workspace's policy in the same panel.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const api = vi.hoisted(() => ({
  getInlineCompletionSettings: vi.fn(() => Promise.resolve({ data: { enabled: false, daily_limit_usd: '1.00' } })),
  saveInlineCompletionSettings: vi.fn(),
  getEditorContextPolicy: vi.fn(), saveEditorContextPolicy: vi.fn(),
}))
vi.mock('@/services/inlineEditorApi', () => ({ default: api }))

import EditorSettings from './EditorSettings.vue'
import { useEditorSettings, _reloadEditorSettings } from '@/composables/useEditorSettings'
import { _resetEditorContextPolicy, useEditorContextPolicy } from '@/composables/useEditorContextPolicy'

const ALL = { active: true, selection: true, cursor: true, open_tabs: true, unsaved: true }
let w
async function open() {
  w = mount(EditorSettings, { props: { open: true, anchor: null }, attachTo: document.body, global: { stubs: { Icon: true } } })
  await flushPromises()
}
const $ = (sel) => document.querySelector(sel)

beforeEach(() => { localStorage.clear(); _reloadEditorSettings(); _resetEditorContextPolicy() })
afterEach(() => { w?.unmount(); document.body.innerHTML = ''; localStorage.clear(); _reloadEditorSettings() })

describe('Shared with the Coding Agent', () => {
  it('every item is on by default; the person turns one off for themselves', async () => {
    api.getEditorContextPolicy.mockResolvedValue({ data: { allowed: { ...ALL }, can_edit: false } })
    await open()
    for (const k of Object.keys(ALL)) expect($(`[data-test="es-share-${k}"]`).checked).toBe(true)
    expect($('[data-test="es-policy"]')).toBeNull()                   // not an admin: no workspace policy here
    const box = $('[data-test="es-share-cursor"]')
    box.checked = false
    box.dispatchEvent(new Event('change'))
    expect(useEditorSettings().settings.share.cursor).toBe(false)
  })

  it("an item the workspace admin turned off is off, locked and says so, whatever the person's switch", async () => {
    api.getEditorContextPolicy.mockResolvedValue({ data: { allowed: { ...ALL, unsaved: false }, can_edit: false } })
    await open()
    const box = $('[data-test="es-share-unsaved"]')
    expect(box.checked).toBe(false)
    expect(box.disabled).toBe(true)
    expect($('[data-test="es-share-lock-unsaved"]').textContent).toContain('Turned off by your workspace admin')
    expect(useEditorSettings().settings.share.unsaved).toBe(true)     // the person's own choice is kept for later
  })

  it("an admin sets the workspace's policy; a refused save is said", async () => {
    api.getEditorContextPolicy.mockResolvedValue({ data: { allowed: { ...ALL }, can_edit: true } })
    api.saveEditorContextPolicy.mockImplementation(async (allowed) => ({ data: { allowed, can_edit: true } }))
    await open()
    const box = $('[data-test="es-policy-open_tabs"]')
    box.checked = false
    box.dispatchEvent(new Event('change'))
    await flushPromises()
    expect(api.saveEditorContextPolicy).toHaveBeenCalledWith({ ...ALL, open_tabs: false })
    expect(useEditorContextPolicy().policy.allowed.open_tabs).toBe(false)
    expect($('[data-test="es-share-open_tabs"]').disabled).toBe(true)
    api.saveEditorContextPolicy.mockRejectedValueOnce({ response: { status: 403, data: { error: 'Only a workspace admin can change this.' } } })
    const again = $('[data-test="es-policy-cursor"]')
    again.checked = false
    again.dispatchEvent(new Event('change'))
    await flushPromises()
    expect(document.querySelector('.es-error').textContent).toContain('Only a workspace admin can change this.')
  })
})
