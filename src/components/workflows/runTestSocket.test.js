// @vitest-environment jsdom
// The Run panel's test socket (runTestSocket.js, ADM-1517): only a test's own address is opened, in the ACTIVE
// workspace (socketUrl adds workspace_id, ADM-1418); messages are passed on; a close says why, once.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openTestSocket } from './runTestSocket'
import { WORKSPACE_ID_KEY } from '@/services/activeWorkspace'

const GRAPH = '11111111-2222-4333-8444-555555555555'
const TEST = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const WS = '99999999-8888-4777-8666-555555555555'
afterEach(() => localStorage.clear())

function Socket(url) { this.url = url; this.close = vi.fn(); Socket.made.push(this) }
Socket.made = []

describe('openTestSocket', () => {
  it('opens the test\'s socket in the active workspace and passes its messages on', () => {
    localStorage.setItem(WORKSPACE_ID_KEY, WS)
    const got = []
    const close = openTestSocket(GRAPH, TEST, { onMessage: (b) => got.push(b), Socket })
    const s = Socket.made.at(-1)
    expect(s.url.endsWith(`/ws/workflow-graphs/${GRAPH}/tests/${TEST}/?workspace_id=${WS}`)).toBe(true)
    s.onmessage({ data: JSON.stringify({ type: 'frame', frame: 3 }) })
    s.onmessage({ data: 'not json' })
    expect(got).toEqual([{ type: 'frame', frame: 3 }])
    close()
    expect(s.close).toHaveBeenCalled()
  })

  it('takes a webcam session id, and never opens another address', () => {
    expect(openTestSocket(GRAPH, 'a'.repeat(32), { Socket })).toBeTypeOf('function')
    expect(openTestSocket(GRAPH, '../../evil', { Socket })).toBeNull()
    expect(openTestSocket('12', TEST, { Socket })).toBeNull()
  })

  it('says why it closed: refused, gone, ended or lost, and not after the page closed it', () => {
    const reasons = []
    openTestSocket(GRAPH, TEST, { onClose: (r) => reasons.push(r.reason), Socket })
    Socket.made.at(-1).onclose({ code: 4403 })
    Socket.made.at(-1).onclose({ code: 1000 })                          // once only
    openTestSocket(GRAPH, TEST, { onClose: (r) => reasons.push(r.reason), Socket })
    Socket.made.at(-1).onclose({ code: 1006 })
    const close = openTestSocket(GRAPH, TEST, { onClose: (r) => reasons.push(r.reason), Socket })
    close()
    Socket.made.at(-1).onclose({ code: 1000 })
    expect(reasons).toEqual(['refused', 'lost'])
  })
})
