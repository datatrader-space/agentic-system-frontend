// @vitest-environment jsdom
// The `/` menu of a Remote Control chat (ADM-1433): it lists only what works from aadml.com; a command the PC answers
// (/diff) goes to the PC as a message; /bug and /feedback file a report from this page (the conversation only when
// ticked); /export makes a share link of what the page shows, with Copy and Delete link.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'

const apiMock = vi.hoisted(() => ({ post: vi.fn(), revokeShare: vi.fn() }))
vi.mock('@/services/api', () => ({ default: apiMock }))

import CodeRemote from '@/views/CodeRemote.vue'
import { DEVICE, FakeSocket, SESSION, devicesFrame, stateFrame } from '@/composables/codeRemoteFixtures'
import { PAGE_COMMANDS, REMOTE_MENU_COMMANDS, pageCommandOf, reportTranscript, shareMessages } from './remoteCommands'

const KEY = 'sk-or-v1-' + '0123456789abcdef'.repeat(4) // a fake key shape

async function openSession() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/dashboard/code/:deviceId?/:sessionId?', name: 'dashboard-code', component: CodeRemote, meta: { viewKey: 'code' } }],
  })
  router.push(`/dashboard/code/${DEVICE}/${SESSION}`)
  await router.isReady()
  const w = mount({ template: '<router-view v-slot="{ Component }"><component :is="Component" :key="$route.meta.viewKey" /></router-view>' }, {
    global: { plugins: [router] }, attachTo: document.body,
  })
  await vi.waitFor(() => expect(FakeSocket.last()).toBeTruthy())
  const sock = FakeSocket.last()
  sock.open()
  await flushPromises()
  sock.receive(devicesFrame())
  await flushPromises()
  sock.receive(stateFrame(sock.frames.filter((f) => f.type === 'subscribe').at(-1).requestId))
  await flushPromises()
  return { w, sock }
}

async function type(w, text) {
  const input = w.get('[data-test="composer-input"]')
  await input.setValue(text)
  input.element.setSelectionRange(text.length, text.length)
  await input.trigger('input')
  await flushPromises()
  return input
}
async function send(w, text) {
  await type(w, text)
  await w.get('[data-test="composer-send"]').trigger('click')
  await flushPromises()
}
const commandsSent = (sock) => sock.frames.filter((f) => f.type === 'command')
const dialog = () => document.body.querySelector('[role="dialog"]')
const inDialog = (sel) => document.body.querySelector(`[role="dialog"] ${sel}`)
async function click(el) {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await flushPromises()
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  FakeSocket.all = []
  window.matchMedia = vi.fn((q) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() }))
  vi.stubGlobal('WebSocket', FakeSocket)
  apiMock.post.mockReset()
  apiMock.revokeShare.mockReset()
})
afterEach(() => {
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

describe('the remote / menu (data)', () => {
  it('lists the commands that work from aadml.com, and none that run only on the PC', () => {
    const names = REMOTE_MENU_COMMANDS.map((c) => c.name)
    for (const n of ['bug', 'diff', 'export', 'feedback', 'compact', 'model', 'context', 'code-review', 'status']) expect(names).toContain(n)
    // The PC's clipboard, window, folders, sign-in and panels: refused from a message, so never offered here.
    for (const n of ['clear', 'resume', 'rewind', 'copy', 'cd', 'add-dir', 'login', 'logout', 'exit', 'restart', 'tasks', 'mcp',
      'skills', 'stats', 'list-agents', 'remote-control', 'schedule', 'workflows', 'voice', 'terminal-setup', 'keybindings',
      'insights', 'import', 'heapdump', 'skill-doctor', 'chrome', 'background', 'branch']) expect(names).not.toContain(n)
    expect(new Set(names).size).toBe(names.length)
    expect(names.length).toBeLessThanOrEqual(50) // chat-ui's menu shows at most 50 rows
    expect(REMOTE_MENU_COMMANDS.find((c) => c.name === 'export').description).toBe('Share a link to this session')
    for (const c of REMOTE_MENU_COMMANDS) expect(c.group && c.description).toBeTruthy()
  })

  it('knows its own three commands (and /share, which is /bug); everything else goes to the PC', () => {
    expect(pageCommandOf('/bug the diff is empty')).toEqual({ name: 'bug', args: 'the diff is empty' })
    expect(pageCommandOf('  /Feedback  ')).toEqual({ name: 'feedback', args: '' })
    expect(pageCommandOf('/export')).toEqual({ name: 'export', args: '' })
    expect(pageCommandOf('/share')).toEqual({ name: 'bug', args: '' })
    for (const t of ['/diff', '/bugs', 'bug', 'please /export', '/exporter']) expect(pageCommandOf(t)).toBeNull()
    expect(Object.keys(PAGE_COMMANDS).sort()).toEqual(['bug', 'export', 'feedback', 'share'])
  })

  it('a share holds the messages and answers only; a report holds tool names and notices, never tool input or output', () => {
    const chat = { entries: [
      { kind: 'user', text: 'Why?' },
      { kind: 'turn', items: [
        { kind: 'thought', text: 'secret thinking' },
        { kind: 'tool', name: 'CODE_READ_FILE', status: 'ok', input: { path: 'src/a.ts' }, head: 'file text' },
        { kind: 'text', text: 'Because.' },
      ] },
      { kind: 'event', item: { kind: 'notice', text: 'Changes: 1 file', level: 'info' } },
      { kind: 'turn', items: [{ kind: 'tool', name: 'CODE_RUN_COMMAND', status: 'failed', input: {}, head: '' }] },
    ] }
    expect(shareMessages(chat)).toEqual([{ role: 'user', content: 'Why?' }, { role: 'assistant', content: 'Because.' }])
    const t = reportTranscript(chat)
    expect(t).toEqual({ records: [
      { role: 'user', text: 'Why?' },
      { role: 'tool', name: 'CODE_READ_FILE', status: 'ok' },
      { role: 'assistant', text: 'Because.' },
      { role: 'notice', text: 'Changes: 1 file' },
      { role: 'tool', name: 'CODE_RUN_COMMAND', status: 'failed' },
    ], omitted: 0 })
    expect(JSON.stringify(t)).not.toContain('file text')
    expect(JSON.stringify(t)).not.toContain('secret thinking')
  })
})

describe('the remote / menu (page)', () => {
  it('opens on / with the remote commands, grouped; picking /diff sends "/diff" to the PC', async () => {
    const { w, sock } = await openSession()
    await type(w, '/')
    const menu = w.get('[role="listbox"][aria-label="Commands"]')
    const rows = menu.findAll('[role="option"]').map((o) => o.text())
    expect(rows.length).toBe(REMOTE_MENU_COMMANDS.length)
    expect(rows.some((r) => r.startsWith('/export') && r.includes('Share a link to this session'))).toBe(true)
    expect(rows.some((r) => r.startsWith('/clear'))).toBe(false)

    await type(w, '/dif')
    const diff = w.findAll('[role="option"]').find((o) => o.text().startsWith('/diff'))
    await diff.trigger('mousedown')
    await diff.trigger('click')
    await flushPromises()
    expect(w.get('[data-test="composer-input"]').element.value).toBe('/diff ')
    await w.get('[data-test="composer-send"]').trigger('click')
    await flushPromises()
    const cmd = commandsSent(sock).at(-1)
    expect(cmd).toMatchObject({ deviceId: DEVICE, command: { command: 'turn/send', sessionId: SESSION, params: { text: '/diff' } } })
    expect(apiMock.post).not.toHaveBeenCalled()
    w.unmount()
  })

  it('/bug opens the report form (nothing to the PC), needs words, and posts the report without the conversation by default', async () => {
    const { w, sock } = await openSession()
    const before = commandsSent(sock).length
    await send(w, '/bug')
    expect(commandsSent(sock).length).toBe(before)
    expect(dialog().textContent).toContain('Report a problem')
    const include = inDialog('[data-test="report-include"]')
    expect(include.checked).toBe(false)
    expect(document.activeElement).toBe(inDialog('[data-test="report-description"]'))

    // Empty: the field says why; nothing is sent.
    await click(inDialog('[data-test="report-send"]'))
    expect(inDialog('[data-test="report-description-help"]').textContent).toContain('Say what went wrong.')
    expect(inDialog('[data-test="report-description"]').getAttribute('aria-invalid')).toBe('true')
    expect(apiMock.post).not.toHaveBeenCalled()

    apiMock.post.mockResolvedValue({ data: { report_id: '0c5c4d4e-1d2b-4c71-9a35-6c2f0e7a4042', reference: 'RPT-7KQ2M9XD' } })
    const box = inDialog('[data-test="report-description"]')
    box.value = 'The diff never shows.'
    box.dispatchEvent(new Event('input'))
    await click(inDialog('[data-test="report-send"]'))
    expect(apiMock.post).toHaveBeenCalledWith('/code/remote/reports/', {
      description: 'The diff never shows.', kind: 'bug', device_id: DEVICE, session_id: SESSION,
    })
    expect(inDialog('[data-test="report-sent"]').textContent).toContain('Report RPT-7KQ2M9XD sent.')
    expect(commandsSent(sock).length).toBe(before)
    w.unmount()
  })

  it('/feedback with words fills the form; ticking "Include this conversation" sends what the page shows', async () => {
    const { w } = await openSession()
    await send(w, '/feedback love the phone layout')
    expect(dialog().textContent).toContain('Send feedback')
    expect(inDialog('[data-test="report-description"]').value).toBe('love the phone layout')
    const include = inDialog('[data-test="report-include"]')
    include.checked = true
    include.dispatchEvent(new Event('change'))
    apiMock.post.mockResolvedValue({ data: { report_id: '0c5c4d4e-1d2b-4c71-9a35-6c2f0e7a4007', reference: 'RPT-3HQ8W2ZB' } })
    await click(inDialog('[data-test="report-send"]'))
    const [path, body] = apiMock.post.mock.calls[0]
    expect(path).toBe('/code/remote/reports/')
    expect(body).toMatchObject({ description: 'love the phone layout', kind: 'feedback', device_id: DEVICE, session_id: SESSION })
    expect(body.transcript).toEqual({ records: [
      { role: 'user', text: 'Why does the login test fail?' },
      { role: 'assistant', text: 'The token has expired in the fixture.' },
    ], omitted: 0 })
    expect(inDialog('[data-test="report-sent"]').textContent).toContain('Feedback RPT-3HQ8W2ZB sent. Thank you.')
    w.unmount()
  })

  it('a refused report says why (the rate limit) and keeps the words', async () => {
    const { w } = await openSession()
    await send(w, `/bug it leaked ${KEY}`)
    apiMock.post.mockRejectedValue({ response: { status: 429, data: { error: { code: 'rate_limited', message: 'Too many requests. Wait a moment and try again.' } } } })
    await click(inDialog('[data-test="report-send"]'))
    expect(inDialog('[data-test="report-error"]').textContent).toContain('Too many requests')
    expect(inDialog('[data-test="report-description"]').value).toContain('it leaked')
    w.unmount()
  })

  it('/export confirms first, then makes the link from what the page shows, copies it and deletes it', async () => {
    const writeText = vi.fn().mockResolvedValue()
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const { w, sock } = await openSession()
    const before = commandsSent(sock).length
    await send(w, '/export')
    expect(commandsSent(sock).length).toBe(before)
    const confirmText = inDialog('[data-test="share-confirm"]').textContent
    expect(dialog().textContent).toContain('Share a link to this session')
    expect(confirmText).toContain('2 messages')
    expect(confirmText).toContain('Nothing is stored until you create the link')
    expect(confirmText).toContain('Secrets and your PC\'s paths are masked')
    expect(apiMock.post).not.toHaveBeenCalled()

    const url = 'https://aadml.com/share/tok123'
    apiMock.post.mockResolvedValue({ data: { token: 'tok123', url, message_count: 2, truncated: false } })
    await click(inDialog('[data-test="share-create"]'))
    expect(apiMock.post).toHaveBeenCalledWith('/code-sessions/share/', {
      device_id: DEVICE, session_id: SESSION,
      messages: [{ role: 'user', content: 'Why does the login test fail?' }, { role: 'assistant', content: 'The token has expired in the fixture.' }],
    })
    expect(inDialog('[data-test="share-url"]').value).toBe(url)
    await click(inDialog('[data-test="share-copy"]'))
    expect(writeText).toHaveBeenCalledWith(url)
    expect(inDialog('[data-test="share-copy"]').textContent).toContain('Copied')

    apiMock.revokeShare.mockResolvedValue({ data: { ok: true, revoked: true } })
    await click(inDialog('[data-test="share-revoke"]'))
    expect(apiMock.revokeShare).toHaveBeenCalledWith('tok123')
    expect(inDialog('[data-test="share-revoked"]').textContent).toContain('The link was deleted')
    expect(commandsSent(sock).length).toBe(before)
    w.unmount()
  })

  it('/export says when the link was not made, and Cancel stores nothing', async () => {
    const { w } = await openSession()
    await send(w, '/export')
    apiMock.post.mockRejectedValue({ response: { status: 404, data: { detail: 'This is not a session on one of your PCs.' } } })
    await click(inDialog('[data-test="share-create"]'))
    expect(inDialog('[data-test="share-error"]').textContent).toContain('This is not a session on one of your PCs.')
    await click(inDialog('[data-test="dialog-cancel"]'))
    expect(dialog()).toBeNull()
    w.unmount()
  })
})
