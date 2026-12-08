// @vitest-environment jsdom
// The phone view's chats of one project and what each is doing (ADM-1330).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { projectOfChatUrl, loadRunningRows, chatState, projectChats, notifyChatNeedsYou } from './projectRuns'
const REPO = '00000000-0000-4000-8000-000000000014'
const OTHER_REPO = '00000000-0000-4000-8000-000000000099'
const CHAT_1 = '00000000-0000-4000-8000-000000000001'
const CHAT_2 = '00000000-0000-4000-8000-000000000002'
const CHAT_3 = '00000000-0000-4000-8000-000000000003'
const CHAT_4 = '00000000-0000-4000-8000-000000000004'
const CHAT_5 = '00000000-0000-4000-8000-000000000005'
const CHAT_6 = '00000000-0000-4000-8000-000000000006'
const CHAT_7 = '00000000-0000-4000-8000-000000000007'
const CHAT_8 = '00000000-0000-4000-8000-000000000008'
const CHAT_9 = '00000000-0000-4000-8000-000000000009'
const CHAT_44 = '00000000-0000-4000-8000-000000000044'
const CHAT_77 = '00000000-0000-4000-8000-000000000077'

describe('projectOfChatUrl', () => {
  it('reads the project of a Let\'s Code chat, and nothing else', () => {
    expect(projectOfChatUrl(`/dashboard/lets-code?project=${REPO}`)).toBe(REPO)
    expect(projectOfChatUrl(`/dashboard/lets-code?project=${REPO}&chat=${CHAT_7}`)).toBe(REPO)
    expect(projectOfChatUrl(`/dashboard/chat/${CHAT_7}`)).toBe('')
    expect(projectOfChatUrl(`/elsewhere?project=${REPO}`)).toBe('')
    expect(projectOfChatUrl('')).toBe('')
  })
})

describe('loadRunningRows', () => {
  it('reads every page of both running states and keeps this project\'s rows', async () => {
    const pages = {
      'needs_input:': { sessions: [{ conversation_id: CHAT_1, state: 'needs_input', chat_url: `/dashboard/lets-code?project=${REPO}` }], next_cursor: 'c2' },
      'needs_input:c2': { sessions: [{ conversation_id: CHAT_2, state: 'needs_input', chat_url: `/dashboard/chat/${CHAT_2}` }], next_cursor: null },
      'working:': { sessions: [{ conversation_id: CHAT_3, state: 'working', chat_url: `/dashboard/lets-code?project=${OTHER_REPO}` },
        { conversation_id: CHAT_4, state: 'working', chat_url: `/dashboard/lets-code?project=${REPO}` }], next_cursor: null },
    }
    const api = { getSessions: vi.fn(({ state, cursor = '' }) => Promise.resolve({ data: pages[`${state}:${cursor}`] })) }
    const rows = await loadRunningRows(api, REPO, new Set([CHAT_2]))
    expect(Object.keys(rows).sort()).toEqual([CHAT_1, CHAT_2, CHAT_4].sort())          // 2 is the project's by its history
    expect(api.getSessions).toHaveBeenCalledTimes(3)
  })

  it('stops on a cursor it has already read', async () => {
    const api = { getSessions: vi.fn(() => Promise.resolve({ data: { sessions: [], next_cursor: 'same' } })) }
    await loadRunningRows(api, REPO)
    expect(api.getSessions).toHaveBeenCalledTimes(4)                    // two pages per state, then it stops
  })
})

describe('chatState', () => {
  const running = { [CHAT_5]: { state: 'working' }, [CHAT_6]: { state: 'needs_input' } }
  it('the chat on screen says what it is doing itself', () => {
    expect(chatState(CHAT_5, { chat: { conversationId: CHAT_5, hitlRequests: [{}], isBusy: true }, running })).toBe('needs_input')
    expect(chatState(CHAT_7, { chat: { conversationId: CHAT_7, hitlRequests: [], isBusy: true }, running })).toBe('working')
  })
  it('another chat is the server\'s row, then what this page left running said, else idle', () => {
    const chat = { conversationId: CHAT_1, hitlRequests: [], isBusy: false, parkedRuns: { [CHAT_6]: 'working', [CHAT_8]: 'done' } }
    expect(chatState(CHAT_6, { chat, running })).toBe('needs_input')
    expect(chatState(CHAT_8, { chat, running })).toBe('done')
    expect(chatState(CHAT_9, { chat, running })).toBe('idle')
  })
})

describe('projectChats', () => {
  it('puts the chats that need the person first, then the working ones, then the rest in order', () => {
    const list = projectChats({
      conversations: [{ id: CHAT_1, title: 'a' }, { id: CHAT_2, title: 'b' }, { id: CHAT_3, title: 'c' }],
      running: { [CHAT_3]: { state: 'needs_input', summary: 'Approve npm test' }, [CHAT_2]: { state: 'working', summary: 'x' },
        [CHAT_44]: { state: 'working', title: 'From a newer page', summary: 'y' } },
      chat: { conversationId: null, hitlRequests: [], isBusy: false, parkedRuns: {} },
    })
    expect(list.map((c) => [c.id, c.state])).toEqual([[CHAT_3, 'needs_input'], [CHAT_2, 'working'], [CHAT_44, 'working'], [CHAT_1, 'idle']])
    expect(list[0].summary).toBe('Approve npm test')
    expect(list[2].title).toBe('From a newer page')
    expect(list[3].summary).toBe('')
  })
})

describe('notifyChatNeedsYou', () => {
  let made
  beforeEach(() => {
    made = []
    globalThis.Notification = class { constructor(title, opts) { made.push({ title, ...opts }) } }
    globalThis.Notification.permission = 'granted'
  })
  afterEach(() => { delete globalThis.Notification; vi.restoreAllMocks() })

  it('notifies a chat that waits for the person while the page is in the background', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    notifyChatNeedsYou({ title: 'The Coding Agent needs you', body: 'Approve  npm test', conversationId: CHAT_77, repoId: REPO })
    expect(made).toEqual([expect.objectContaining({ title: 'The Coding Agent needs you', body: 'Approve npm test', tag: `needs-${CHAT_77}` })])
  })

  it('stays quiet while the page is in front of the person, without permission, or without a chat or project', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    notifyChatNeedsYou({ title: 'x', conversationId: CHAT_77, repoId: REPO })
    vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    notifyChatNeedsYou({ title: 'x', conversationId: '', repoId: REPO })
    notifyChatNeedsYou({ title: 'x', conversationId: CHAT_77, repoId: null })
    globalThis.Notification.permission = 'denied'
    notifyChatNeedsYou({ title: 'x', conversationId: CHAT_77, repoId: REPO })
    expect(made).toEqual([])
  })
})
