// The Training Assistant's earlier conversations, which the Agent page lists (agentic-docs/TRAINING_DATA_AGENT_CHAT_PLAN.md).
// The conversation itself is AADML's own chat, embedded (components/AssistantChat.vue, ADM-1419): its socket, frames,
// history, attachments and cards are the AADML chat store's, so nothing of that is here.
import { apiFetch } from './client.js';

const listOf = body => (Array.isArray(body) ? body : body?.results || []);

export const assistantChat = {
  conversations: agentId => apiFetch(`/conversations/?agent_profile_id=${encodeURIComponent(agentId)}`).then(listOf),
};
