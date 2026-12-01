// What an answer carries beside its text, shared by the main chat's ChatMessage and the Let's Code chat: the sources it
// shows, and the full text of a long answer the history keeps only as a bounded stub ("Show full answer").
import api from '../../services/api'

/** A saved answer's sources, from its `model_info`: the answer_basis set when there is one, else the citations the
 * server keeps on every answer (ADM-1408: the Sources panel was there live and gone after a reload). */
export function savedCitations(info) {
  const ab = info && info.answer_basis
  if (ab && Array.isArray(ab.citations) && ab.citations.length) return ab.citations
  return (info && Array.isArray(info.citations)) ? info.citations : []
}

/** The sources panel: the answer_basis cited-or-top-4 set (provenance) when present, else every citation. */
export function panelCitations(message) {
  const ab = message && message.answerBasis
  if (ab && Array.isArray(ab.citations) && ab.citations.length) return ab.citations
  return (message && message.citations) || []
}

/** A finished long answer whose stored content is a stub the full text can be loaded for. */
export function hasFullAnswer(message) {
  return !!message && message.status !== 'streaming' && !!message.isLongResponse && !!message.longAnswerRef
}

/** The full answer's text; throws an Error whose message is the words to show when it cannot be read. */
export async function loadFullAnswer(message, conversationId = null) {
  let res
  try {
    res = await api.get(`/conversations/${message.conversationId || conversationId}/long-answer/`,
                        { params: { ref: message.longAnswerRef } })
  } catch (e) {
    throw new Error(e?.response?.data?.error || 'Could not load the full answer.', { cause: e })
  }
  const content = (res && res.data && res.data.content) || ''
  if (!content) throw new Error('Full answer is empty.')
  return content
}
