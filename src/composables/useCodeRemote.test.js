// @vitest-environment jsdom
// The Remote chats page's socket (RC4): a chat is built from the PC's frames only, pages back through history, and
// sends only what a remote person may do (RC-D3, RC-D4).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCodeRemote, REMOTE_MODES, sessionKey } from './useCodeRemote'
import {
  DEVICE, FakeSocket, MSG, OLD_MSG, PERM, REC, SESSION, devicesFrame, ev, olderRecords, permissionEvent, stateFrame, turnEvents,
} from './codeRemoteFixtures'

let remote
let sock
function start() {
  remote = createCodeRemote({ url: () => 'ws://test/ws/code/remote/' })
  remote.connect()
  return vi.waitFor(() => { sock = FakeSocket.last(); expect(sock).toBeTruthy() }).then(() => sock.open())
}
const sentOf = (type) => sock.frames.filter((f) => f.type === type)

beforeEach(() => {
  FakeSocket.all = []
  vi.stubGlobal('WebSocket', FakeSocket)
})
afterEach(() => {
  remote?.close()
  vi.unstubAllGlobals()
})

describe('createCodeRemote', () => {
  it('opens the browser socket without a query string and lists the devices', async () => {
    await start()
    expect(sock.url).toBe('ws://test/ws/code/remote/')
    expect(remote.status.value).toBe('open')
    sock.receive(devicesFrame())
    expect(remote.loaded.value).toBe(true)
    expect(remote.devices.value[0].sessions[0].title).toBe('Fix the login test')
  })

  it('builds a session from its state, then applies live events and pages back through history', async () => {
    await start()
    sock.receive(devicesFrame())
    remote.open(DEVICE, SESSION)
    const sub = sentOf('subscribe')[0]
    expect(sub).toMatchObject({ deviceId: DEVICE, sessionId: SESSION })
    expect(sub).not.toHaveProperty('afterSeq')
    sock.receive(stateFrame(sub.requestId, { history: { records: olderRecords(), hasMore: true, nextBefore: REC(10), omitted: 0 } }))
    const s = remote.sessions[sessionKey(DEVICE, SESSION)]
    expect(s.status).toBe('ready')
    expect(s.chat.entries.map((e) => e.kind)).toEqual(['user', 'turn', 'user', 'turn'])
    expect(s.chat.entries[0].id).toBe(OLD_MSG)
    expect(s.chat.meta.mode).toBe('default')
    expect(s.chat.usage.balanceUsd).toBe(9.5)

    // A live card arrives.
    sock.receive({ type: 'event', deviceId: DEVICE, payload: permissionEvent(6) })
    expect(s.chat.permissions[PERM]).toBeTruthy()

    // Older page with `before` = nextBefore.
    expect(remote.loadOlder(DEVICE, SESSION)).toBe(true)
    const hist = sentOf('history')[0]
    expect(hist).toMatchObject({ deviceId: DEVICE, sessionId: SESSION, before: REC(10) })
    sock.receive({ type: 'page', deviceId: DEVICE, requestId: hist.requestId, sessionId: SESSION, records: [], hasMore: false, nextBefore: null, omitted: 2 })
    expect(s.hasMore).toBe(false)
    expect(s.omitted).toBe(2)
    expect(s.loadingOlder).toBe(false)
  })

  it('asks the PC again from the start when an event shows a gap', async () => {
    await start()
    sock.receive(devicesFrame())
    remote.open(DEVICE, SESSION)
    sock.receive(stateFrame(sentOf('subscribe')[0].requestId))
    sock.receive({ type: 'event', deviceId: DEVICE, payload: ev(9, { type: 'notice', text: 'later' }) })
    const subs = sentOf('subscribe')
    expect(subs).toHaveLength(2)
    expect(subs[1]).not.toHaveProperty('afterSeq')
  })

  it('ignores another session and a frame it did not ask for', async () => {
    await start()
    sock.receive(devicesFrame())
    remote.open(DEVICE, SESSION)
    sock.receive(stateFrame('00000000-0000-4000-8000-000000000000'))
    expect(remote.sessions[sessionKey(DEVICE, SESSION)].status).toBe('loading')
  })

  it('sends "Always allow" for this session only, and never a rule', async () => {
    await start()
    sock.receive(devicesFrame())
    remote.open(DEVICE, SESSION)
    sock.receive(stateFrame(sentOf('subscribe')[0].requestId, { pending: [permissionEvent(6)], events: turnEvents(7) }))
    remote.respondPermission(DEVICE, SESSION, { requestId: PERM, decision: 'allow_always', ruleScope: 'session', rule: 'CODE_RUN_COMMAND(*)' })
    const cmd = sentOf('command')[0]
    expect(cmd.command).toMatchObject({ command: 'permission/respond', sessionId: SESSION, params: { requestId: PERM, decision: 'allow_always', ruleScope: 'session' } })
    expect(cmd.command.params).not.toHaveProperty('rule')
    // A wider scope is not sent at all.
    expect(remote.respondPermission(DEVICE, SESSION, { requestId: PERM, decision: 'allow_always', ruleScope: 'local' })).toBeNull()
    expect(sentOf('command')).toHaveLength(1)
  })

  it('keeps the PC\'s model list for the picker and sends only a model from it', async () => {
    await start()
    sock.receive(devicesFrame())
    remote.open(DEVICE, SESSION)
    expect(remote.setModel(DEVICE, SESSION, 'model-a')).toBeNull() // no list yet: nothing is sent
    sock.receive(stateFrame(sentOf('subscribe')[0].requestId))
    const s = remote.sessions[sessionKey(DEVICE, SESSION)]
    expect(s.models.map((m) => m.id)).toEqual(['model-a', 'model-b', 'model-c'])
    expect(s.models[0]).toEqual({
      id: 'model-a', name: 'Maker: Model A', contextWindow: 200000, supportsVision: true, supportsTools: true,
      thinkingLevels: ['off', 'low', 'high'], price: { input: 3, output: 15, cachedInput: 0.3 },
    })
    expect(s.models[2].contextWindow).toBe(128000) // unknown window: chat-core's default
    expect(remote.setModel(DEVICE, SESSION, 'not/in-the-list')).toBeNull()
    expect(remote.setModel(DEVICE, SESSION, 'model-c')).toBeNull() // no tools: the Coding Agent cannot use it
    expect(sentOf('command')).toHaveLength(0)
    remote.setModel(DEVICE, SESSION, 'model-b')
    expect(sentOf('command')[0].command).toMatchObject({ command: 'session/setModel', sessionId: SESSION, params: { model: 'model-b' } })
    // The PC confirms with model.changed; the picker follows the chat.
    sock.receive({ type: 'event', deviceId: DEVICE, payload: ev(6, { type: 'model.changed', model: 'model-b', model_name: 'Other: Model B' }) })
    expect(s.chat.meta.model).toBe('model-b')
  })

  it('offers and sends only the three remote modes', async () => {
    expect(REMOTE_MODES).toEqual(['default', 'auto_edit', 'plan'])
    await start()
    sock.receive(devicesFrame())
    remote.open(DEVICE, SESSION)
    expect(remote.setMode(DEVICE, SESSION, 'autonomous')).toBeNull()
    expect(remote.setMode(DEVICE, SESSION, 'bypass')).toBeNull()
    expect(remote.respondPlan(DEVICE, SESSION, { requestId: PERM, decision: 'approve', mode: 'autonomous' })).toBeNull()
    expect(sentOf('command')).toHaveLength(0)
    remote.setMode(DEVICE, SESSION, 'plan')
    expect(sentOf('command')[0].command).toMatchObject({ command: 'session/setMode', params: { mode: 'plan' } })
  })

  it('starts a new chat only in a folder the PC offered, and opens it from the ack', async () => {
    const created = vi.fn()
    remote = createCodeRemote({ url: () => 'ws://test/ws/code/remote/', onSessionCreated: created })
    remote.connect()
    await vi.waitFor(() => expect(FakeSocket.last()).toBeTruthy())
    sock = FakeSocket.last()
    sock.open()
    sock.receive(devicesFrame())
    expect(remote.newChat(DEVICE, '..-C:-Users')).toBeNull()
    expect(remote.newChat(DEVICE, 'not-offered')).toBeNull()
    expect(sentOf('command')).toHaveLength(0)
    const id = remote.newChat(DEVICE, 'f-1')
    const cmd = sentOf('command')[0]
    expect(cmd.command).toEqual({ command: 'session/new', commandId: id, params: { folderId: 'f-1' } })
    expect(JSON.stringify(cmd)).not.toMatch(/path|workingFolder/)
    sock.receive({ type: 'ack', deviceId: DEVICE, commandId: id, sessionId: SESSION, result: {} })
    expect(created).toHaveBeenCalledWith(DEVICE, SESSION)
  })

  it('a send that the PC refuses says so in plain words', async () => {
    await start()
    sock.receive(devicesFrame())
    remote.open(DEVICE, SESSION)
    sock.receive(stateFrame(sentOf('subscribe')[0].requestId))
    const id = remote.sendMessage(DEVICE, SESSION, '  run the tests ')
    expect(sentOf('command')[0].command).toMatchObject({ command: 'turn/send', commandId: id, params: { text: 'run the tests' } })
    sock.receive({ type: 'error', deviceId: DEVICE, commandId: id, requestId: null, code: 'device_offline', message: 'That PC is not connected. Open VS Code on it to continue.' })
    const s = remote.sessions[sessionKey(DEVICE, SESSION)]
    expect(s.commandError).toBe('Your message was not sent: That PC is not connected. Open VS Code on it to continue.')
    expect(s.sending).toBe(false)
    expect(MSG).toBeTruthy()
  })

  // ADM-1401, steering as Claude Code: Esc hands the waiting messages back to the input; Edit/Up takes one back.
  it('puts the waiting messages back in the input after Esc, in the order they were sent', async () => {
    await start()
    sock.receive(devicesFrame())
    remote.open(DEVICE, SESSION)
    sock.receive(stateFrame(sentOf('subscribe')[0].requestId))
    const s = remote.sessions[sessionKey(DEVICE, SESSION)]
    const q1 = '11111111-1111-4111-8111-111111111111'
    const q2 = '22222222-2222-4222-8222-222222222222'
    sock.receive({ type: 'event', deviceId: DEVICE, payload: ev(6, { type: 'message.queued', message_id: q1, text: 'first' }) })
    sock.receive({ type: 'event', deviceId: DEVICE, payload: ev(7, { type: 'message.queued', message_id: q2, text: 'second' }) })
    expect(s.chat.queued.map((q) => q.text)).toEqual(['first', 'second'])
    remote.stop(DEVICE, SESSION)
    expect(sentOf('command').at(-1).command).toMatchObject({ command: 'turn/interrupt' })
    sock.receive({ type: 'event', deviceId: DEVICE, payload: ev(8, { type: 'message.dequeued', message_id: q1, reason: 'interrupted', text: 'first' }) })
    sock.receive({ type: 'event', deviceId: DEVICE, payload: ev(9, { type: 'message.dequeued', message_id: q2, reason: 'interrupted', text: 'second' }) })
    expect(s.chat.queued).toEqual([])
    expect(remote.takeDraft(DEVICE, SESSION)).toBe('first\n\nsecond')
    expect(remote.takeDraft(DEVICE, SESSION)).toBe('')
  })

  it('Edit takes a waiting message back only when the PC cancelled it, never doubled', async () => {
    await start()
    sock.receive(devicesFrame())
    remote.open(DEVICE, SESSION)
    sock.receive(stateFrame(sentOf('subscribe')[0].requestId))
    const s = remote.sessions[sessionKey(DEVICE, SESSION)]
    const q1 = '33333333-3333-4333-8333-333333333333'
    const q2 = '44444444-4444-4444-8444-444444444444'
    sock.receive({ type: 'event', deviceId: DEVICE, payload: ev(6, { type: 'message.queued', message_id: q1, text: 'edit me' }) })
    sock.receive({ type: 'event', deviceId: DEVICE, payload: ev(7, { type: 'message.queued', message_id: q2, text: 'too late' }) })
    remote.editQueued(DEVICE, SESSION, q1)
    expect(sentOf('command').at(-1).command).toMatchObject({ command: 'turn/cancelQueued', params: { messageId: q1 } })
    sock.receive({ type: 'event', deviceId: DEVICE, payload: ev(8, { type: 'message.dequeued', message_id: q1, reason: 'cancelled' }) })
    expect(remote.takeDraft(DEVICE, SESSION)).toBe('edit me')
    // The agent took the second one in before the cancel arrived: nothing comes back.
    remote.editQueued(DEVICE, SESSION, q2)
    sock.receive({ type: 'event', deviceId: DEVICE, payload: ev(9, { type: 'message.dequeued', message_id: q2, reason: 'sent' }) })
    expect(remote.takeDraft(DEVICE, SESSION)).toBe('')
    expect(s.chat.queued).toEqual([])
  })

  it('1013: says "try again in a moment" and reconnects; 4401 stops', async () => {
    vi.useFakeTimers()
    try {
      remote = createCodeRemote({ url: () => 'ws://test/ws/code/remote/' })
      remote.connect()
      await vi.advanceTimersByTimeAsync(0)
      sock = FakeSocket.last()
      sock.open()
      sock.drop(1013)
      expect(remote.status.value).toBe('retrying')
      expect(remote.closeReason.value).toBe('The service is busy. Try again in a moment.')
      await vi.advanceTimersByTimeAsync(31000)
      expect(FakeSocket.all.length).toBe(2)
      FakeSocket.last().open()
      expect(remote.status.value).toBe('open')
      FakeSocket.last().drop(4401)
      expect(remote.status.value).toBe('stopped')
      await vi.advanceTimersByTimeAsync(60000)
      expect(FakeSocket.all.length).toBe(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('opens a watched session again after a reconnect, and when its PC comes back online', async () => {
    await start()
    sock.receive(devicesFrame({ online: false }))
    remote.open(DEVICE, SESSION)
    expect(sentOf('subscribe')).toHaveLength(0)
    sock.receive(devicesFrame({ online: true }))
    expect(sentOf('subscribe')).toHaveLength(1)
  })
})
