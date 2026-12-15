// @vitest-environment jsdom
// The Remote chats page (RC4): the list of PCs and chats, a chat drawn from its PC's frames with chat-ui, the three
// remote modes, the offline and "busy" (1013) states, a new chat only in an offered folder, and the phone layout.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import CodeRemote from './CodeRemote.vue'
import { DEVICE, FakeSocket, PERM, SESSION, devicesFrame, ev, permissionEvent, stateFrame } from '@/composables/codeRemoteFixtures'

// A card still open, older than the newest events (the `pending` part of a state), as a running turn leaves it.
const WAITING = { pending: [permissionEvent(3)], events: [ev(4, { type: 'notice', text: 'Waiting for your answer.' })], lastSeq: 4 }

let narrow = false
function stubMedia() {
  window.matchMedia = vi.fn((q) => ({
    matches: q.includes('max-width: 899px') ? narrow : false,
    media: q, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(),
  }))
}

async function mountAt(path) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/dashboard/code/:deviceId?/:sessionId?', name: 'dashboard-code', component: CodeRemote, meta: { viewKey: 'code' } }],
  })
  router.push(path)
  await router.isReady()
  const w = mount({ template: '<router-view v-slot="{ Component }"><component :is="Component" :key="$route.meta.viewKey" /></router-view>' }, {
    global: { plugins: [router] }, attachTo: document.body,
  })
  await vi.waitFor(() => expect(FakeSocket.last()).toBeTruthy())
  const sock = FakeSocket.last()
  sock.open()
  await flushPromises()
  return { w, router, sock }
}
const subscribeOf = (sock) => sock.frames.filter((f) => f.type === 'subscribe').at(-1)

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  FakeSocket.all = []
  narrow = false
  stubMedia()
  vi.stubGlobal('WebSocket', FakeSocket)
})
afterEach(() => {
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

describe('CodeRemote home-screen app (PWA manifest)', () => {
  it('links the AADML Code manifest only while the page is open', async () => {
    const { w } = await mountAt('/dashboard/code')
    expect([...document.head.querySelectorAll('link[rel="manifest"]')].map((l) => l.getAttribute('href'))).toEqual(['/code.webmanifest'])
    w.unmount()
    expect(document.head.querySelectorAll('link[rel="manifest"]')).toHaveLength(0)
  })
})

describe('CodeRemote list', () => {
  it('explains how to turn on Remote Control when no PC shares a chat, with no made-up rows', async () => {
    const { w, sock } = await mountAt('/dashboard/code')
    expect(w.find('[data-test="loading"]').exists()).toBe(true)
    sock.receive({ type: 'devices', devices: [] })
    await flushPromises()
    const empty = w.get('[data-test="empty"]')
    expect(empty.text()).toContain('/remote-control')
    expect(empty.text()).toContain('Remote Control for all sessions')
    expect(w.findAll('[data-test^="session-"]')).toHaveLength(0)
    w.unmount()
  })

  it('shows each PC online or offline with its chats, their state, folder and time', async () => {
    const { w, sock } = await mountAt('/dashboard/code')
    sock.receive(devicesFrame({ state: 'needs_input' }))
    await flushPromises()
    expect(w.get('[data-test="live"]').text()).toBe('Live')
    expect(w.get('[data-test="device-state"]').text()).toBe('Online')
    const row = w.get(`[data-test="session-${SESSION}"]`)
    expect(row.text()).toContain('Fix the login test')
    expect(row.text()).toContain('shop-app')
    expect(row.get('[data-test="state"]').text()).toBe('Waiting for you')
    expect(row.attributes('href')).toBe(`/dashboard/code/${DEVICE}/${SESSION}`)
    // Filter and search.
    await w.get('[data-test="filter-working"]').trigger('click')
    expect(w.find(`[data-test="session-${SESSION}"]`).exists()).toBe(false)
    await w.get('[data-test="filter-all"]').trigger('click')
    await w.get('[data-test="search"]').setValue('login')
    expect(w.find(`[data-test="session-${SESSION}"]`).exists()).toBe(true)
    sock.receive(devicesFrame({ online: false }))
    await flushPromises()
    expect(w.get('[data-test="device-state"]').text()).toContain('Offline, last seen')
    expect(w.get(`[data-test="session-${SESSION}"] [data-test="state"]`).text()).toBe('Offline')
    w.unmount()
  })

  it('starts a new chat only in a folder the PC offers', async () => {
    const { w, sock, router } = await mountAt('/dashboard/code')
    sock.receive(devicesFrame())
    await flushPromises()
    await w.get('[data-test="new-chat"]').trigger('click')
    const folders = w.get('[data-test="folders"]')
    expect(folders.findAll('button').map((b) => b.attributes('data-test'))).toEqual(['folder-f-1'])
    expect(folders.find('input').exists()).toBe(false)
    await folders.get('[data-test="folder-f-1"]').trigger('click')
    const cmd = sock.frames.find((f) => f.type === 'command')
    expect(cmd).toMatchObject({ deviceId: DEVICE, command: { command: 'session/new', params: { folderId: 'f-1' } } })
    sock.receive({ type: 'ack', deviceId: DEVICE, commandId: cmd.command.commandId, sessionId: SESSION, result: {} })
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe(`/dashboard/code/${DEVICE}/${SESSION}`)
    w.unmount()
  })

  it('a PC that is offline offers no new chat', async () => {
    const { w, sock } = await mountAt('/dashboard/code')
    sock.receive(devicesFrame({ online: false }))
    await flushPromises()
    expect(w.get('[data-test="new-chat"]').attributes('disabled')).toBeDefined()
    w.unmount()
  })
})

describe('CodeRemote session', () => {
  async function openSession(opts = {}) {
    const m = await mountAt(`/dashboard/code/${DEVICE}/${SESSION}`)
    m.sock.receive(devicesFrame())
    await flushPromises()
    m.sock.receive(stateFrame(subscribeOf(m.sock).requestId, opts))
    await flushPromises()
    return m
  }

  it('draws the chat from the PC with chat-ui and sends a message', async () => {
    const { w, sock } = await openSession()
    expect(subscribeOf(sock)).toMatchObject({ deviceId: DEVICE, sessionId: SESSION })
    expect(w.findAll('[data-test="user-message"]').map((x) => x.text())).toEqual([expect.stringContaining('Why does the login test fail?')])
    expect(w.text()).toContain('The token has expired in the fixture.')
    expect(w.find('[aria-label="Attach images or files"]').exists()).toBe(false)
    await w.get('[data-test="composer-input"]').setValue('Fix it')
    await w.get('[data-test="composer-send"]').trigger('click')
    const cmd = sock.frames.filter((f) => f.type === 'command').at(-1)
    expect(cmd.command).toMatchObject({ command: 'turn/send', sessionId: SESSION, params: { text: 'Fix it' } })
    w.unmount()
  })

  it('answers a permission card for this session only: no project rule is offered', async () => {
    const { w, sock } = await openSession(WAITING)
    const card = w.get('[data-test="permission-card"]')
    expect(card.text()).not.toContain('Always allow in this project')
    const answers = card.findAll('.pc-opts .pc-opt').map((b) => b.text())
    // chat-ui 1.2.x: Claude Code's wording, and the web's Remote chats (no rule saved on the PC) offer "for this session".
    expect(answers).toEqual(['1Yes', '2Yes, allow npm test for this session', '3No'])
    await card.findAll('.pc-opts .pc-opt')[1].trigger('click')
    const cmd = sock.frames.filter((f) => f.type === 'command').at(-1)
    expect(cmd.command).toMatchObject({ command: 'permission/respond', params: { requestId: PERM, decision: 'allow_always', ruleScope: 'session' } })
    expect(w.get('[data-test="session-state"]').text()).toBe('Waiting for you')
    w.unmount()
  })

  it('offers only Ask before edits, Edit automatically and Plan', async () => {
    const { w, sock } = await openSession({ mode: 'autonomous' })
    const picker = w.findAll('button').find((b) => b.text().includes('Autonomous'))
    expect(picker).toBeTruthy()
    await picker.trigger('click')
    const opts = w.findAll('[role="option"]')
    const pickable = opts.filter((o) => o.attributes('aria-disabled') !== 'true').map((o) => o.text())
    expect(pickable).toHaveLength(3)
    expect(pickable.join(' ')).toContain('Ask before edits')
    expect(pickable.join(' ')).toContain('Edit automatically')
    expect(pickable.join(' ')).toContain('Plan')
    expect(w.text()).not.toContain('Bypass permissions')
    await opts.find((o) => o.text().includes('Plan')).trigger('click')
    const cmd = sock.frames.filter((f) => f.type === 'command').at(-1)
    expect(cmd.command).toMatchObject({ command: 'session/setMode', params: { mode: 'plan' } })
    w.unmount()
  })

  it('picks the model with chat-ui\'s searchable picker, from the PC\'s list only', async () => {
    const { w, sock } = await openSession()
    const btn = w.find('[data-test="model-picker"]')
    expect(btn.exists()).toBe(true)
    expect(btn.attributes('aria-label')).toBe('Model: Maker: Model A')
    await btn.trigger('click')
    await flushPromises()
    expect(w.findAll('[data-test="model-row"]')).toHaveLength(3)
    await w.find('[data-test="model-search"]').setValue('model b')
    const rows = w.findAll('[data-test="model-row"]')
    expect(rows).toHaveLength(1)
    await rows[0].trigger('click')
    const cmd = sock.frames.filter((f) => f.type === 'command').at(-1)
    expect(cmd.command).toMatchObject({ command: 'session/setModel', params: { model: 'model-b' } })
    w.unmount()
  })

  it('says so when the PC could not read its model list', async () => {
    const { w } = await openSession({ models: [] })
    expect(w.find('[data-test="model-picker"]').exists()).toBe(false)
    expect(w.find('[data-test="models-error"]').exists()).toBe(true)
    w.unmount()
  })

  it('the composer carries the Remote Control tag, "(offline)" while the PC is offline (ADM-1565)', async () => {
    const { w, sock } = await openSession()
    expect(w.get('[data-test="remote-control-tag"]').text()).toBe('Remote Control')
    sock.receive(devicesFrame({ online: false }))
    await flushPromises()
    expect(w.get('[data-test="remote-control-tag"]').text()).toBe('Remote Control (offline)')
    sock.receive(devicesFrame())
    await flushPromises()
    expect(w.get('[data-test="remote-control-tag"]').text()).toBe('Remote Control')
    w.unmount()
  })

  it('the Remote Control tag says offline while the page has lost its link to the PCs (ADM-1565)', async () => {
    const { w, sock } = await openSession()
    sock.drop(1006)
    await flushPromises()
    expect(w.get('[data-test="remote-control-tag"]').text()).toBe('Remote Control (offline)')
    w.unmount()
  })

  it('a PC that went offline keeps the chat read-only and says so', async () => {
    const { w, sock } = await openSession(WAITING)
    sock.receive(devicesFrame({ online: false }))
    await flushPromises()
    expect(w.get('[data-test="offline"]').text()).toContain('This PC is offline. Open VS Code on Work laptop to continue.')
    expect(w.get('[data-test="composer-input"]').attributes('disabled')).toBeDefined()
    expect(w.get('[data-test="permission-card"]').findAll('.pc-opts .pc-opt')).toHaveLength(3)
    expect(w.get('[data-test="permission-card"]').findAll('.pc-opts .pc-opt').every((b) => b.attributes('disabled') !== undefined)).toBe(true)
    w.unmount()
  })

  it('1013: says try again in a moment, and opens the chat again when the relay is back', async () => {
    const { w, sock } = await openSession()
    sock.drop(1013)
    await flushPromises()
    expect(w.get('[data-test="connection"]').text()).toContain('Try again in a moment')
    expect(w.get('[data-test="composer-input"]').attributes('disabled')).toBeDefined()
    // The page reconnects by itself (backoff) and asks for the chat again.
    await vi.waitFor(() => expect(FakeSocket.all.length).toBe(2), { timeout: 3000 })
    const next = FakeSocket.last()
    next.open()
    next.receive(devicesFrame())
    await flushPromises()
    expect(subscribeOf(next)).toMatchObject({ sessionId: SESSION })
    w.unmount()
  })

  it('on a phone: the chat is full screen with a back button to the list', async () => {
    narrow = true
    stubMedia()
    const { w, router } = await openSession()
    const list = w.get('aside.crm-list')
    expect(list.attributes('style')).toContain('display: none')
    expect(w.get('[data-test="back"]').attributes('aria-label')).toBe('Back to your chats')
    await w.get('[data-test="back"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/dashboard/code')
    expect(w.get('aside.crm-list').attributes('style') || '').not.toContain('display: none')
    expect(w.find('[data-test="session-view"]').exists()).toBe(false)
    w.unmount()
  })

  it('on a wide screen: the list stays beside the chat and there is no back button', async () => {
    const { w } = await openSession()
    expect(w.get('aside.crm-list').attributes('style') || '').not.toContain('display: none')
    expect(w.find('[data-test="back"]').exists()).toBe(false)
    w.unmount()
  })
})
