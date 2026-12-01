/**
 * Pure mapper for the help widget's chat engine events (/ws/chat/agent/) → the widget bubble payload.
 *
 *   conversation_created | assistant_message_chunk | assistant_message_complete | error
 *   (ignores tool_call / reasoning_delta / auto_status / ping / ...)
 *
 * The widget runs the agent in the AI Assistant slot on the shared chat engine only; the dedicated Help Assistant
 * protocol was removed with the Help Assistant (ADM-1403).
 *
 * Mutates `payload` in place and returns { done, error, convId } control signals.
 */
export function applyAssistantWsEvent(payload, ev) {
  const out = { done: false, error: null, convId: null }
  if (!ev || !ev.type) return out
  const p = payload
  switch (ev.type) {
    case 'conversation_created': out.convId = ev.conversation_id || ev.id || null; break
    case 'assistant_message_chunk': p.answer = (p.answer || '') + (ev.chunk || ''); break
    case 'assistant_message_complete':
      if (ev.full_message) p.answer = ev.full_message
      if (Array.isArray(ev.citations)) p.sources = toWidgetSources(ev.citations)
      out.done = true
      break
    case 'error': out.error = ev.error || 'stream'; break
    default: break   // ignore ping / tool_call / reasoning_delta / auto_status / ...
  }
  return out
}

/**
 * The server's citations as the widget lists them. `n` is the source's own number, the one the answer's [n]
 * markers use (ADM-1408). Used for a live answer and for one read back from the saved conversation.
 */
export function toWidgetSources(citations) {
  return (Array.isArray(citations) ? citations : [])
    .map(c => ({ n: c.n, content_title: c.title || c.name, section_heading: c.section, url: c.url }))
    .filter(s => s.url || s.content_title)
}

/**
 * A saved widget conversation as the panel's turns (GET /api/conversations/<id>/messages/, oldest first): the
 * person's questions and the answers with the sources each one kept (`model_info.citations`).
 */
export function turnsFromMessages(messages) {
  const turns = []
  for (const m of (Array.isArray(messages) ? messages : [])) {
    const content = String((m && m.content) || '')
    if (!content.trim()) continue
    if (m.role === 'user') turns.push({ role: 'user', content })
    else if (m.role === 'assistant') {
      turns.push({ role: 'assistant', payload: { answer: content, sources: toWidgetSources(m.model_info && m.model_info.citations) } })
    }
  }
  return turns
}
