// AADML Code's extensions in Let's Code (ADM-1483): the project's and account's skills, agent types and commands, the
// project's plugins and marketplaces, and a chat's agent map. Only the Let's Code panels use these calls, so they live
// here and load with the first panel that needs them, never in api.js (the first-load bundle). The shared client adds
// the session cookie, Django's CSRF header and the active workspace (X-Workspace-ID): every call is answered for the
// workspace on screen, and a workspace the person cannot open is a 403.
import api from './api'

const project = (repoId) => `/lets-code/projects/${encodeURIComponent(repoId)}`

export default {
  // { skills: [{name, description, source: project|plugin|account, path, plugin}], agent_types: [{name, description,
  //   source: built-in|project|plugin, tools, model, path, launchable?}], commands: [{name, description, argument_hint,
  //   source, path, plugin}], warnings: [string], sandbox: ready|starting|unavailable, fresh }
  extensions: (repoId, chatId = null) =>
    api.get(`${project(repoId)}/extensions/`, { noCache: true, ...(chatId ? { params: { chat: chatId } } : {}) }),
  // { plugins: [PLUGIN], marketplaces: [{id, name, source, url, ref, commit, warnings, plugins: [{name, description,
  //   version, category, installed, blocked}]}] }
  plugins: (repoId) => api.get(`${project(repoId)}/plugins/`, { noCache: true }),
  addMarketplace: (repoId, source, ref = '') =>
    api.post(`${project(repoId)}/plugins/`, { action: 'add_marketplace', source, ref }),
  // 202 with the list: the install runs in the background (the plugin's state is `installing` until it ends).
  install: (repoId, marketplaceId, name) =>
    api.post(`${project(repoId)}/plugins/`, { action: 'install', marketplace_id: marketplaceId, name }),
  // action: enable | disable | update
  pluginAction: (repoId, pluginId, action) =>
    api.post(`${project(repoId)}/plugins/${encodeURIComponent(pluginId)}/`, { action }),
  removePlugin: (repoId, pluginId) => api.delete(`${project(repoId)}/plugins/${encodeURIComponent(pluginId)}/`),
  refreshMarketplace: (repoId, marketplaceId) =>
    api.post(`${project(repoId)}/plugins/marketplaces/${encodeURIComponent(marketplaceId)}/`, { action: 'refresh' }),
  removeMarketplace: (repoId, marketplaceId) =>
    api.delete(`${project(repoId)}/plugins/marketplaces/${encodeURIComponent(marketplaceId)}/`),
  // { conversation_id, root: {id, name}, agents: [{id, parent_id, depth, type, description, task, state, background,
  //   task_id, conversation_id, started_at, ended_at, tokens, cost_usd, messages: {sent, replies}}], running, total,
  //   total_tokens, total_cost_usd }
  agentMap: (conversationId) =>
    api.get(`/lets-code/conversations/${encodeURIComponent(conversationId)}/agent-map/`, { noCache: true }),
}
