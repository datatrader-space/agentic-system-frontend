// Frames for the Remote chats tests, in the shapes of the protocol (packages/protocol/src/remote/frames.ts). Made up:
// no real device, session or person.
export const DEVICE = '11111111-1111-4111-8111-111111111111'
export const DEVICE_2 = '22222222-2222-4222-8222-222222222222'
export const SESSION = '33333333-3333-4333-8333-333333333333'
export const SESSION_2 = '44444444-4444-4444-8444-444444444444'
export const MSG = '55555555-5555-4555-8555-555555555555'
export const TURN = '66666666-6666-4666-8666-666666666666'
export const PERM = '77777777-7777-4777-8777-777777777777'
export const OLD_MSG = '88888888-8888-4888-8888-888888888888'
export const REC = (n) => `99999999-9999-4999-8999-${String(n).padStart(12, '0')}`
const T = '2026-11-30T10:00:00.000Z'

export function devicesFrame({ online = true, state = 'idle', folders = null, sessions = null } = {}) {
  return {
    type: 'devices',
    devices: [{
      device_id: DEVICE,
      name: 'Work laptop',
      online,
      last_seen: T,
      sessions: sessions ?? [
        { session_id: SESSION, title: 'Fix the login test', folder_name: 'shop-app', state: online ? state : 'offline', last_activity: T, model_name: 'Model A' },
      ],
      folders: online ? (folders ?? [{ folder_id: 'f-1', name: 'shop-app', path_hint: '~/work/shop-app', source: 'workspace' }]) : [],
    }],
  }
}

export const ev = (seq, event, sessionId = SESSION) => ({ sessionId, seq, event })

export function snapshot({ mode = 'default', sessionId = SESSION } = {}) {
  return {
    summary: {
      session_id: sessionId, title: 'Fix the login test', working_folder: 'shop-app', created_at: T, updated_at: T,
      status: 'idle', archived: false, mode, model: 'model-a', message_count: 2, read_only: false, forked_from: null,
    },
    effort: null,
    status: 'idle',
    todos: [],
    context: { used: 1200, limit: 200000 },
    usage: { session_usd: 0.12, balance_usd: 9.5 },
    queued: [],
  }
}

/** A finished turn: the person asked, the agent answered. */
export function turnEvents(from = 1) {
  return [
    ev(from, { type: 'message.user', message_id: MSG, record_id: REC(1), text: 'Why does the login test fail?', chips: [], ts: T }),
    ev(from + 1, { type: 'turn.started', turn_id: TURN, message_id: MSG }),
    ev(from + 2, { type: 'assistant.text.delta', block_id: 'b1', text: 'The token has ' }),
    ev(from + 3, { type: 'assistant.text.done', block_id: 'b1', text: 'The token has expired in the fixture.' }),
    ev(from + 4, { type: 'turn.finished', turn_id: TURN, reason: 'end' }),
  ]
}

export function permissionEvent(seq) {
  return ev(seq, {
    type: 'permission.requested',
    request_id: PERM,
    tool_call_id: 'call_1',
    tool: 'CODE_RUN_COMMAND',
    label: 'Run npm test',
    subject: { kind: 'command', command: 'npm test', cwd: '.', command_class: 'ordinary' },
    risk: 'command',
    reason: 'Ask before edits is on.',
    can_always_allow: true,
    suggested_rule: 'CODE_RUN_COMMAND(npm test)',
    subagent_id: null,
  })
}

/** The models the PC's account may use, as the state frame lists them (protocol RemoteModelSchema). */
export const MODELS = [
  { id: 'model-a', name: 'Maker: Model A', context_window: 200000, tools: true, vision: true, thinking_levels: ['low', 'high'],
    price_per_million_usd: { input: 3, output: 15, cached_input: 0.3 } },
  { id: 'model-b', name: 'Other: Model B', context_window: 128000, tools: true, vision: false, thinking_levels: [],
    price_per_million_usd: { input: 0.5, output: 1.5, cached_input: null } },
  { id: 'model-c', name: 'Other: Plain C', context_window: null, tools: false, vision: false, thinking_levels: [],
    price_per_million_usd: { input: 0, output: 0, cached_input: null } },
]

export function stateFrame(requestId, { events = turnEvents(), pending = [], lastSeq = null, history = null, mode = 'default', models = MODELS } = {}) {
  return {
    type: 'state',
    deviceId: DEVICE,
    requestId,
    sessionId: SESSION,
    result: {
      snapshot: snapshot({ mode }),
      events,
      pending,
      eventsTruncated: false,
      lastSeq: lastSeq ?? (events.length ? events[events.length - 1].seq : 0),
      history: history ?? { records: [], hasMore: false, nextBefore: null, omitted: 0 },
      models,
    },
  }
}

/** An older page: one earlier question and its answer, as session records. */
export function olderRecords() {
  return [
    { type: 'user', id: REC(10), v: 1, ts: T, message_id: OLD_MSG, blocks: [{ type: 'text', text: 'Set up the project' }],
      context: { open_file: null, selection: null, mentions: [], attachments: [] } },
    { type: 'assistant', id: REC(11), v: 1, ts: T, blocks: [{ type: 'text', text: 'Done: the project is set up.' }], stop_reason: 'end' },
  ]
}

/** A fake browser WebSocket: the test reads what the page sent and plays the relay's frames. */
export class FakeSocket {
  static all = []
  static OPEN = 1
  static CONNECTING = 0
  constructor(url) {
    this.url = url
    this.readyState = 0
    this.sent = []
    FakeSocket.all.push(this)
  }
  get frames() { return this.sent.map((t) => JSON.parse(t)) }
  send(text) { this.sent.push(text) }
  close() { this.readyState = 3 }
  open() { this.readyState = 1; this.onopen?.() }
  receive(frame) { this.onmessage?.({ data: JSON.stringify(frame) }) }
  drop(code) { this.readyState = 3; this.onclose?.({ code }) }
  static last() { return FakeSocket.all[FakeSocket.all.length - 1] }
}
