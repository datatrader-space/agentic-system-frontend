// A Let's Code project's permission rules (allow / ask / deny, AADML Code's syntax) and its hooks switch (ADM-1484).
// Only the project's Permissions panel uses these calls, so they live here and load with that panel, never in api.js
// (the first-load bundle, which has a 200 kB budget). The shared client adds the session cookie, Django's CSRF header
// and the active workspace (X-Workspace-ID): every call is answered for the workspace on screen, and a workspace the
// person cannot open is a 403.
import api from './api'

const project = (repoId) => `/lets-code/projects/${encodeURIComponent(repoId)}`

export default {
  getPermissionRules: (repoId) => api.get(`${project(repoId)}/permission-rules/`, { noCache: true }),
  addPermissionRule: (repoId, behavior, rule) => api.post(`${project(repoId)}/permission-rules/`, { behavior, rule }),
  updatePermissionRule: (repoId, ruleId, patch) =>
    api.patch(`${project(repoId)}/permission-rules/${encodeURIComponent(ruleId)}/`, patch),
  deletePermissionRule: (repoId, ruleId) => api.delete(`${project(repoId)}/permission-rules/${encodeURIComponent(ruleId)}/`),
  getProjectHooks: (repoId) => api.get(`${project(repoId)}/hooks/`, { noCache: true }),
  setProjectHooks: (repoId, body) => api.post(`${project(repoId)}/hooks/`, body),
}
