// The workspaces this person can open, and creating one (backend: training_models_data/app_api.py — workspaces/).
// The choice is the AADML dashboard's own (localStorage activeWorkspaceId / activeWorkspace / activeOrg, as
// src/composables/useWorkspace.js keeps it), so both apps work in the same workspace.
import { apiFetch } from './client.js';

export const workspaces = {
  list: () => apiFetch('/training-data/app/workspaces/'),
  create: body => apiFetch('/training-data/app/workspaces/', { method: 'POST', body }),
};

// Write the selection as the AADML dashboard does; `reload` opens the page again in it (on the project list).
export function selectWorkspace(workspace, store = globalThis.localStorage) {
  const org = workspace.organization || {};
  store.setItem('activeWorkspace', JSON.stringify({ id: workspace.id, name: workspace.name, slug: workspace.slug || '' }));
  store.setItem('activeOrg', JSON.stringify({ slug: org.slug || '', name: org.name || '' }));
  store.setItem('activeWorkspaceId', String(workspace.id));
}
export function chooseWorkspace(workspace) {
  selectWorkspace(workspace);
  globalThis.location.hash = '#projects';
  globalThis.location.reload();
}

// A link that names its workspace (`?ws=<id>`: an e-mail, a notification, a copied URL; the backend builds them in
// tenancy/links.py) opens in that workspace when this person can open it, like the AADML dashboard
// (src/composables/useWorkspace.js adoptLinkWorkspace). Run before the page loads anything, so it needs no reload:
// the workspace becomes the selection (selectWorkspace, the same as choosing it in the switcher) and `ws` leaves the
// address. A workspace they cannot open, or a list that could not be read, is said in `notice`; nothing switches.
// `ws` is a selector only: the server checks the person may open the workspace on every call.
export const LINK_WORKSPACE_PARAM = 'ws';
export const LINK_NOT_YOURS = 'This link is for a workspace you cannot open. Ask its owner to invite you. You are still in your current workspace.';
export const LINK_UNCHECKED = 'Could not check the workspace this link is for. You are still in your current workspace.';

export async function adoptLinkWorkspace({ where = globalThis.location, history = globalThis.history, list = workspaces.list, store = globalThis.localStorage } = {}) {
  const url = new URL(where.href);
  if (!url.searchParams.has(LINK_WORKSPACE_PARAM)) return { switched: false, notice: '' };
  const wanted = String(url.searchParams.get(LINK_WORKSPACE_PARAM) || '').trim();
  url.searchParams.delete(LINK_WORKSPACE_PARAM);
  history?.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`);
  if (!wanted) return { switched: false, notice: '' };
  let body;
  try { body = await list(); } catch { return { switched: false, notice: LINK_UNCHECKED }; }
  const hit = (body?.workspaces || []).find(w => String(w.id) === wanted);
  if (!hit) return { switched: false, notice: LINK_NOT_YOURS };
  let current = '';
  try { current = String(store?.getItem('activeWorkspaceId') || ''); } catch { /* storage off */ }
  if (current === wanted) return { switched: false, notice: '' };
  selectWorkspace(hit, store);
  return { switched: true, notice: '' };
}
