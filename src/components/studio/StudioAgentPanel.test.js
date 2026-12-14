// @vitest-environment jsdom
import { reactive } from 'vue'
import { beforeEach, afterEach, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
const state = vi.hoisted(() => ({ chat:null, video:null }))
vi.mock('../../stores/useChatStore', () => ({ useChatStore: () => state.chat }))
vi.mock('../../stores/useVideoStore', () => ({ useVideoStore: () => state.video }))
import StudioAgentPanel from './StudioAgentPanel.vue'
let w
beforeEach(() => { state.chat = reactive({ messages:[], hitlRequests:[], isBusy:false, error:'', respondHitl:vi.fn() }); state.video = reactive({ refs:[], sendAgentMessage:vi.fn().mockResolvedValue(true) }) })
afterEach(() => w?.unmount())
const stubs = { ChatMessageList:true, VideoJobsTray:true, HITLModal:true, VideoLibrary:true, VideoComposerPanel:{ template:'<div><slot/><slot name="actions"/></div>' } }
it('sends only the person\'s words: the page and preset travel as the studio_context field, never as text', async () => {
  w = mount(StudioAgentPanel, { props:{ modelValue:'Use this preset: Quiet tabletop.', label:'Image', preset:'Quiet tabletop', ready:true }, global:{stubs} })
  expect(state.video.sendAgentMessage).not.toHaveBeenCalled()
  await w.get('[data-test="studio-agent-send"]').trigger('click'); await flushPromises()
  expect(state.video.sendAgentMessage).toHaveBeenCalledWith({ prompt:'Use this preset: Quiet tabletop.', chat:state.chat })
  expect(w.emitted('update:modelValue')).toEqual([['']])
})
it('keeps the draft after a failed send and blocks sending until the session is ready', async () => {
  state.video.sendAgentMessage.mockResolvedValue(false)
  w = mount(StudioAgentPanel, { props:{modelValue:'Synthetic direction', label:'Video',ready:false},global:{stubs} })
  expect(w.get('[data-test="studio-agent-send"]').attributes('disabled')).toBeDefined()
  await w.setProps({ready:true}); await w.get('[data-test="studio-agent-send"]').trigger('click'); await flushPromises()
  expect(w.emitted('update:modelValue')).toBeUndefined()
})

it('sends an attached reference without requiring text, and keeps Shift+Enter for a newline', async () => {
  state.video.refs = [{key:'reference', name:'product.png'}]
  w = mount(StudioAgentPanel, {props:{modelValue:'',label:'Image',ready:true},global:{stubs}})
  expect(w.get('textarea').classes()).not.toContain('st-input')
  expect(w.get('textarea').attributes('placeholder')).toBe('What do you want to make?')
  await w.get('textarea').trigger('keydown', {key:'Enter',shiftKey:true})
  expect(state.video.sendAgentMessage).not.toHaveBeenCalled()
  await w.get('textarea').trigger('keydown', {key:'Enter'}); await flushPromises()
  expect(state.video.sendAgentMessage).toHaveBeenCalledWith({prompt:'',chat:state.chat})
})

it('keeps the composer outside the scrollable conversation and approval area', async () => {
  state.chat.messages = [{id:'message',role:'assistant',content:'Synthetic response'}]
  state.chat.hitlRequests = [{id:'approval'}]
  w = mount(StudioAgentPanel, {props:{label:'Image',ready:true},global:{stubs}})
  expect(w.find('.sap-scroll chat-message-list-stub').exists()).toBe(true)
  expect(w.get('.sap-scroll').findComponent({name:'HITLModal'}).exists()).toBe(true)
  expect(w.find('.sap-scroll textarea').exists()).toBe(false)
  expect(w.find('.sap-composer textarea').exists()).toBe(true)
  expect(state.video.sendAgentMessage).not.toHaveBeenCalled()
})

it('offers Stop while busy and keeps only the compact agent heading after a conversation starts', async () => {
  state.chat.messages=[{id:'u1',role:'user',content:'hi'}]
  state.chat.isBusy=true; state.chat.stop=vi.fn()
  w=mount(StudioAgentPanel,{props:{label:'Image',ready:true},global:{stubs}})
  expect(w.get('.sap-head h2').text()).toBe('Image agent')
  expect(w.find('.sap-intro').exists()).toBe(false)
  expect(w.find('[data-test="studio-agent-send"]').exists()).toBe(false)
  await w.get('.sap-stop').trigger('click')
  expect(state.chat.stop).toHaveBeenCalledOnce()
  expect(w.get('textarea').attributes('rows')).toBe('2')
})

it('expands and collapses with an accessible icon and Escape without sending or clearing the draft', async () => {
  w=mount(StudioAgentPanel,{props:{label:'Image',modelValue:'Keep my direction',ready:true},global:{stubs}})
  const toggle=w.get('[data-test="studio-agent-expand"]')
  expect(toggle.attributes('aria-label')).toBe('Expand chat')
  expect(toggle.attributes('aria-controls')).toBe(w.attributes('id'))
  await toggle.trigger('click')
  expect(w.emitted('update:expanded')[0]).toEqual([true])
  await w.setProps({expanded:true})
  expect(toggle.attributes('aria-expanded')).toBe('true')
  expect(toggle.attributes('aria-label')).toBe('Collapse chat')
  await toggle.trigger('keydown',{key:'Escape'})
  expect(w.emitted('update:expanded').at(-1)).toEqual([false])
  expect(w.get('textarea').element.value).toBe('Keep my direction')
  expect(state.video.sendAgentMessage).not.toHaveBeenCalled()
})

it('passes the full original thread to the display adapter for helper replies', () => {
  state.chat.messages=[{id:'u',role:'user',content:'I am on the Image page in Manual mode. Write an editable creative prompt.'},{id:'a',role:'assistant',content:'{"prompt":null,"question":"Which product?"}'}]
  w=mount(StudioAgentPanel,{props:{label:'Image',ready:true},global:{stubs:{...stubs,ChatMessageList:{name:'ChatMessageList',props:['presentMessage'],template:'<div />'}}}})
  const present=w.findComponent({name:'ChatMessageList'}).props('presentMessage')
  expect(present(state.chat.messages[1]).content).toBe('The agent asked: Which product?')
  expect(state.chat.messages[1].content).toContain('"question"')
})

it('never adds page text, on the first message or after New clears the conversation', async () => {
  state.chat.conversationId='first-chat'
  w=mount(StudioAgentPanel,{props:{label:'Image',preset:'Quiet tabletop',modelValue:'First idea',ready:true},global:{stubs}})
  await w.get('[data-test="studio-agent-send"]').trigger('click');await flushPromises()
  await w.setProps({modelValue:'Next message'})
  await w.get('[data-test="studio-agent-send"]').trigger('click');await flushPromises()
  expect(state.video.sendAgentMessage.mock.calls[1][0].prompt).toBe('Next message')
  state.chat.conversationId=null;state.chat.messages=[]
  await w.setProps({modelValue:'A fresh idea',preset:'Window-light portrait'})
  await w.get('[data-test="studio-agent-send"]').trigger('click');await flushPromises()
  expect(state.video.sendAgentMessage.mock.calls[0][0].prompt).toBe('First idea')
  expect(state.video.sendAgentMessage.mock.calls[2][0].prompt).toBe('A fresh idea')
})

it('sends the lower-cost preference as the typed studio_context.lower_cost field, not as text', async () => {
  state.chat.studioContext = { page:'image', preset:'image-look-1', preset_title:'Softbox product portrait' }
  let sent = null
  state.video.sendAgentMessage.mockImplementation(async ({ chat }) => { sent = { ...chat.studioContext }; return true })
  w = mount(StudioAgentPanel, { props:{ modelValue:'A bottle on ivory', label:'Image', ready:true }, global:{stubs} })
  const toggle = w.get('[data-test="studio-lower-cost"]')
  expect(toggle.attributes('aria-pressed')).toBe('false')
  await toggle.trigger('click')
  expect(toggle.attributes('aria-pressed')).toBe('true')
  expect(w.emitted('update:modelValue')).toBeUndefined()   // no sentence is added to the message
  await w.get('[data-test="studio-agent-send"]').trigger('click'); await flushPromises()
  expect(state.video.sendAgentMessage).toHaveBeenCalledWith({ prompt:'A bottle on ivory', chat:state.chat })
  expect(sent).toEqual({ page:'image', preset:'image-look-1', preset_title:'Softbox product portrait', lower_cost:true })
  expect(state.chat.studioContext).toEqual({ page:'image', preset:'image-look-1', preset_title:'Softbox product portrait' })
  await toggle.trigger('click'); await w.setProps({ modelValue:'Again' })
  await w.get('[data-test="studio-agent-send"]').trigger('click'); await flushPromises()
  expect(sent).toEqual({ page:'image', preset:'image-look-1', preset_title:'Softbox product portrait' })
})

it('shows no stock picture for a selected look', () => {
  w = mount(StudioAgentPanel, { props:{ modelValue:'', label:'Image', ready:true, look:{ id:'image-look-1', title:'Softbox product portrait', poster:'/stock.jpg' } }, global:{stubs} })
  expect(w.get('.sap-look').text()).toContain('Softbox product portrait')
  expect(w.find('.sap-look img').exists()).toBe(false)
})


it('keeps phone Return for a newline and submits only with Send or an explicit keyboard shortcut', async () => {
  const original = window.matchMedia
  window.matchMedia = () => ({ matches: true })
  try {
    w = mount(StudioAgentPanel, { props:{ modelValue:'Synthetic mobile brief', label:'Video', ready:true }, global:{stubs} })
    await w.get('textarea').trigger('keydown', { key:'Enter' })
    expect(state.video.sendAgentMessage).not.toHaveBeenCalled()
    await w.get('[data-test="studio-agent-send"]').trigger('click')
    await flushPromises()
    expect(state.video.sendAgentMessage).toHaveBeenCalledOnce()
  } finally { window.matchMedia = original }
})

it('shows the agent task list above the composer, the same list every agent keeps', async () => {
  w = mount(StudioAgentPanel, {props:{label:'Video',ready:true},global:{stubs:{...stubs, ChatTaskList:true}}})
  expect(w.find('.sap-tasks').exists()).toBe(false)
  state.chat.todos = [{content:'Write the shot list', active_form:'Writing the shot list', status:'in_progress'}]
  await flushPromises()
  expect(w.find('.sap-tasks chat-task-list-stub').exists()).toBe(true)
  expect(w.find('.sap-scroll .sap-tasks').exists()).toBe(false)
})

it('announces a streamed answer once, when it is complete, and never re-reads history (plan section 3 item 7)', async () => {
  // A live log re-read the streamed answer on every chunk; the log is silent and a status line says the answer once.
  state.chat.messages = [{ id: 'old', role: 'assistant', content: 'From history', status: 'done' }]
  w = mount(StudioAgentPanel, { props: { modelValue: '', label: 'Image', ready: true }, global: { stubs } })
  await flushPromises()
  const log = w.get('[role="log"]'), announce = w.get('[data-test="studio-agent-announce"]')
  expect(log.attributes('aria-live')).toBe('off')
  expect(log.attributes('aria-relevant')).toBeUndefined()
  expect(announce.attributes('role')).toBe('status')
  expect(announce.text()).toBe('')
  state.chat.messages.push({ id: 'new', role: 'assistant', content: 'Here is', status: 'streaming' })
  await flushPromises()
  state.chat.messages[1].content = 'Here is **your** [shot list](https://example.test/x).'
  await flushPromises()
  expect(announce.text()).toBe('')
  state.chat.messages[1].status = 'done'
  await flushPromises()
  expect(announce.text()).toBe('Here is your shot list.')
  state.chat.messages[1].content = 'Here is your shot list, edited.'
  await flushPromises()
  expect(announce.text()).toBe('Here is your shot list.')
})

// ADM-1535, live 2026-12-14: with a question card open the turn is busy, and Enter in the box did nothing.
it('sends typed words while the agent is busy (the answer to an open card), and offers Send instead of Stop for them', async () => {
  state.chat.isBusy = true; state.chat.stop = vi.fn()
  state.chat.hitlRequests = [{ request_id:'q1', payload:{ kind:'ask_user' } }]
  w = mount(StudioAgentPanel, { props:{ modelValue:'Replace the sound completely', label:'Video', ready:true }, global:{stubs} })
  expect(w.find('.sap-stop').exists()).toBe(false)
  await w.get('textarea').trigger('keydown', { key:'Enter' }); await flushPromises()
  expect(state.video.sendAgentMessage).toHaveBeenCalledWith({ prompt:'Replace the sound completely', chat:state.chat })
  expect(w.emitted('update:modelValue')).toEqual([['']])
})
