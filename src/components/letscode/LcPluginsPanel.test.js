// @vitest-environment jsdom
// The project's plugins (ADM-1483, AADML Code's /plugin): installed plugins with their switch, Update and Remove (asked
// first, in the app's own dialog), marketplaces with the plugins they offer, an install that runs in the background and
// is read again until it ends, and a plugin AADML blocks shown with AADML's words.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const confirmMock = vi.hoisted(() => vi.fn(() => Promise.resolve(true)))
vi.mock('@/composables/useConfirm', () => ({ confirm: confirmMock, confirmState: { open: false } }))

import LcPluginsPanel from './LcPluginsPanel.vue'

const installed = { id: 'p1', plugin_id: 'fmt@tools', name: 'fmt', marketplace: 'tools', version: '1.2.0', description: 'Formats code',
  enabled: true, state: 'installed', reason: '', components: { skills: ['fmt:style'], agents: [], commands: ['fmt:run'],
    hooks: ['PostToolUse'], mcp_servers: ['fmtd'] }, mcp_tools: {}, warnings: [] }
const market = { id: 'm1', name: 'tools', source: 'github', url: 'https://github.com/a/tools.git', plugins: [
  { name: 'fmt', description: 'Formats', installed: true, blocked: null },
  { name: 'lint', description: 'Lints', installed: false, blocked: null },
  { name: 'evil', description: 'x', installed: false, blocked: 'It steals keys.' }] }

let client
beforeEach(() => {
  confirmMock.mockClear()
  client = {
    plugins: vi.fn(() => Promise.resolve({ data: { plugins: [installed], marketplaces: [market] } })),
    pluginAction: vi.fn(() => Promise.resolve({ data: { plugins: [{ ...installed, enabled: false }], marketplaces: [market] } })),
    removePlugin: vi.fn(() => Promise.resolve({ data: null })),
    install: vi.fn(() => Promise.resolve({ data: { plugins: [installed, { ...installed, id: 'p2', plugin_id: 'lint@tools', state: 'installing' }], marketplaces: [market] } })),
    addMarketplace: vi.fn(() => Promise.resolve({ data: { plugins: [installed], marketplaces: [market] } })),
    refreshMarketplace: vi.fn(() => Promise.resolve({ data: { plugins: [installed], marketplaces: [market] } })),
    removeMarketplace: vi.fn(() => Promise.resolve({ data: null })),
  }
})

const mountPanel = async (props = {}) => {
  const w = mount(LcPluginsPanel, { props: { repoId: 14, client, pollMs: 5, ...props }, global: { stubs: { Icon: true } } })
  await flushPromises()
  return w
}

describe('the Plugins panel', () => {
  it('lists the installed plugins with what they bring, and the marketplaces with their offers', async () => {
    const w = await mountPanel()
    expect(client.plugins).toHaveBeenCalledWith(14)
    const row = w.find('[data-test="lc-plugin-fmt@tools"]')
    expect(row.text()).toContain('fmt@tools')
    expect(row.text()).toContain('1 skill')
    expect(row.text()).toContain('1 MCP server')
    expect(row.text()).toContain('hooks (PostToolUse)')
    expect(w.find('[data-test="lc-install-lint"]').exists()).toBe(true)
    expect(w.find('[data-test="lc-install-fmt"]').exists()).toBe(false)
    expect(w.find('[data-test="lc-install-evil"]').exists()).toBe(false)
    expect(w.text()).toContain('Blocked by AADML: It steals keys.')
  })

  it('turns a plugin off with its switch', async () => {
    const w = await mountPanel()
    await w.find('[data-test="lc-plugin-toggle-fmt@tools"]').trigger('change')
    await flushPromises()
    expect(client.pluginAction).toHaveBeenCalledWith(14, 'p1', 'disable')
    expect(w.emitted('changed')).toBeTruthy()
  })

  it('asks before removing, and removes only on yes', async () => {
    const w = await mountPanel()
    confirmMock.mockResolvedValueOnce(false)
    await w.find('[data-test="lc-plugin-remove-fmt@tools"]').trigger('click')
    await flushPromises()
    expect(client.removePlugin).not.toHaveBeenCalled()
    await w.find('[data-test="lc-plugin-remove-fmt@tools"]').trigger('click')
    await flushPromises()
    expect(confirmMock).toHaveBeenCalledTimes(2)
    expect(client.removePlugin).toHaveBeenCalledWith(14, 'p1')
  })

  it('installs in the background and reads the list again until the install ends', async () => {
    // The poll's timer is faked so the test, not the machine's speed, decides when the list is read again (a real 5 ms
    // timer could fire before the "Installing…" check on a busy machine). flushPromises uses setImmediate, not faked.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const w = await mountPanel()
      client.plugins.mockResolvedValueOnce({ data: { plugins: [installed, { ...installed, id: 'p2', plugin_id: 'lint@tools', state: 'installed' }], marketplaces: [market] } })
      await w.find('[data-test="lc-install-lint"]').trigger('click')
      await flushPromises()
      expect(client.install).toHaveBeenCalledWith(14, 'm1', 'lint')
      expect(w.text()).toContain('Installing…')
      expect(client.plugins).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(5)
      await flushPromises()
      expect(client.plugins).toHaveBeenCalledTimes(2)
      expect(w.text()).not.toContain('Installing…')
      w.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('adds a marketplace and says why one was refused', async () => {
    const w = await mountPanel()
    await w.find('[data-test="lc-plugins-source"]').setValue('anthropics/claude-plugins')
    await w.find('[data-test="lc-plugins-add"]').trigger('submit')
    await flushPromises()
    expect(client.addMarketplace).toHaveBeenCalledWith(14, 'anthropics/claude-plugins')
    client.addMarketplace.mockRejectedValueOnce({ response: { data: { error: 'only https:// git addresses can be used here' } } })
    await w.find('[data-test="lc-plugins-source"]').setValue('http://x/m.git')
    await w.find('[data-test="lc-plugins-add"]').trigger('submit')
    await flushPromises()
    expect(w.find('[data-test="lc-plugins-error"]').text()).toContain('only https://')
  })

  it('says when nothing is installed', async () => {
    client.plugins.mockResolvedValueOnce({ data: { plugins: [], marketplaces: [] } })
    const w = await mountPanel()
    expect(w.find('[data-test="lc-plugins-none"]').exists()).toBe(true)
  })
})
