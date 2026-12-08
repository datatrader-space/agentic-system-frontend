// "Workflows apps can call" on the Workflows page (VISION_WORKFLOWS_PLAN.md 5.3): which of the workspace's connected
// apps may call which workflow at its endpoint, with the app's own key (aadml_app_). A workflow answers an image sent
// to it only when its trigger is "Each camera frame".
// Backend: training_models_data/workflow_apps_api.py
//   GET  workspace/workflow-apps/                   {apps, workflows, grants (each with its scopes), infer, video,
//                                                    stream: {path, note}, scopes}
//   POST workspace/workflow-apps/                   {app, workflow, scopes} -> 201 {said, ...the same body}; a grant that
//                                                    exists takes the scopes sent (ADM-1448 Phase 5)
//   POST workspace/workflow-apps/<grant id>/revoke/  -> {said, ...the same body}
// Every rule is the backend's: who may give access (the app's manager who may also edit the workflow), and what is of
// the selected workspace. A key is never fetched or shown here: the example always says aadml_app_….
import { apiFetch } from './client.js';
import { timeAgo } from './workspace.js';

const BASE = '/training-data/app/workspace/workflow-apps/';
const enc = encodeURIComponent;
const SLOW = 30000;

export const workflowAppsApi = {
  load: () => apiFetch(BASE, { timeoutMs: SLOW }),
  give: ({ app, workflow, scopes }) => apiFetch(BASE, { method: 'POST', body: { app: app == null ? null : String(app), workflow: workflow == null ? null : String(workflow), scopes: cleanScopes(scopes) }, timeoutMs: SLOW }),
  revoke: id => apiFetch(`${BASE}${enc(id)}/revoke/`, { method: 'POST', body: {}, timeoutMs: SLOW }),
};

// What an app may send a workflow (ADM-1448 Phase 5, backend AppWorkflowGrant.SCOPES), in the server's order, with
// plain words for the form. A grant made before scopes existed has ``image`` alone.
export const SCOPES = [
  { key: 'image', label: 'Pictures', help: 'Send one picture and get back what the workflow found in it.' },
  { key: 'video', label: 'Videos', help: 'Send a video file: each frame is answered, and a workflow that draws gives back the video with its drawing.' },
  { key: 'stream', label: 'Live streams', help: "Start and stop the workflow on one of this workspace's cameras, and follow what it finds." },
];
const SCOPE_KEYS = SCOPES.map(s => s.key);
export function cleanScopes(raw) {
  const asked = Array.isArray(raw) ? raw : [];
  return SCOPE_KEYS.filter(key => asked.includes(key));
}
export const scopesOf = grant => (Array.isArray(grant?.scopes) && grant.scopes.length ? cleanScopes(grant.scopes) : ['image']);
export const scopesText = scopes => cleanScopes(scopes).map(key => SCOPES.find(s => s.key === key).label).join(', ');
const sameScopes = (a, b) => cleanScopes(a).join() === cleanScopes(b).join();

// The page's lists, read defensively: a missing list is an empty one.
export function pageOf(body) {
  const list = key => (Array.isArray(body?.[key]) ? body[key].filter(Boolean) : []);
  const route = key => ({ path: String(body?.[key]?.path || ''), note: String(body?.[key]?.note || '') });
  return {
    apps: list('apps'), workflows: list('workflows'), grants: list('grants'),
    infer: route('infer'), video: route('video'), stream: route('stream'),
  };
}

// The grant the form's app and workflow already have, or null.
export function grantOf(page, { app, workflow } = {}) {
  return page.grants.find(g => String(g.app?.id) === String(app) && String(g.workflow?.id) === String(workflow)) || null;
}

// A workflow as the form lists it: "Desk check, version 3", or "Desk check, not published yet".
export function workflowLabel(w) {
  const name = String(w?.name || 'A workflow').trim();
  return w?.published_version ? `${name}, version ${w.published_version}` : `${name}, not published yet`;
}
export const appLabel = a => `${String(a?.name || 'An app').trim()}${a?.disabled ? ' (turned off)' : ''}`;

// Why there is nothing to give, with what to do; '' when the form can be used.
export const NO_APPS = 'There is no app here you may manage. An app is made on a project\'s Deployments page, under "Apps that may call the model"; its key starts with aadml_app_.';
export const NO_FRAME_WORKFLOWS = 'There is no workflow you may edit that answers an image. In the Workflow Builder, make one that starts with "Each camera frame", then publish it.';
export function emptyReason(page) {
  if (!page.apps.length) return { kind: 'apps', text: NO_APPS };
  if (!page.workflows.length) return { kind: 'workflows', text: NO_FRAME_WORKFLOWS };
  return null;
}

// Why "Give access" is off, in the order a person fixes it; '' when it can be sent.
// An app that may already call the workflow takes the scopes ticked now, so only the same scopes again is refused.
export function giveProblem(page, { app, workflow, scopes = ['image'] } = {}) {
  const reason = emptyReason(page);
  if (reason) return reason.text;
  if (!page.apps.some(a => String(a.id) === String(app))) return 'Choose the app.';
  const chosen = page.workflows.find(w => String(w.id) === String(workflow));
  if (!chosen) return 'Choose the workflow.';
  if (!cleanScopes(scopes).length) return 'Tick what the app may send: pictures, videos or live streams.';
  const given = grantOf(page, { app, workflow });
  if (given && sameScopes(scopesOf(given), scopes)) {
    return `${appLabel(page.apps.find(a => String(a.id) === String(app)))} may already call ${chosen.name} with ${scopesText(scopes).toLowerCase()}.`;
  }
  return '';
}

// Where a workflow is called: its own path when the server gave one, else the endpoint's pattern with its id.
export function inferPathOf(page, workflowId) {
  const w = page.workflows.find(x => String(x.id) === String(workflowId));
  if (w?.path) return w.path;
  const pattern = page.infer.path || '';
  return workflowId !== undefined && workflowId !== null && workflowId !== '' ? pattern.replace('{id}', String(workflowId)) : pattern;
}

// The example call. The key is NEVER filled in: an app's key is shown once, when it is made.
export const KEY_PLACEHOLDER = 'aadml_app_…';
export function curlExample(origin, path) {
  return `curl -X POST ${String(origin || '').replace(/\/+$/, '')}${path} -H "Authorization: Bearer ${KEY_PLACEHOLDER}" -F file=@photo.jpg`;
}

// The video and stream routes' example calls (backend workflow_video.py), the key never filled in. ``kind``: 'video' or
// 'stream'; ``path`` the route with the workflow's id. Each is a list of { what, command }.
export function routePath(pattern, workflowId) {
  const text = String(pattern || '');
  return workflowId !== undefined && workflowId !== null && workflowId !== '' ? text.replace('{id}', String(workflowId)) : text;
}
export function routeExamples(kind, origin, path) {
  const at = `${String(origin || '').replace(/\/+$/, '')}${path}`;
  const key = `-H "Authorization: Bearer ${KEY_PLACEHOLDER}"`;
  if (kind === 'video') {
    return [
      { what: 'Send a video', command: `curl -X POST ${at} ${key} -F file=@video.mp4 -F fps=1` },
      { what: 'Follow it, with the job id the answer gave', command: `curl ${at}/<job id> ${key}` },
    ];
  }
  if (kind === 'stream') {
    return [
      { what: 'Start it on a camera', command: `curl -X POST ${at} ${key} -H "Content-Type: application/json" -d '{"source": "<camera id>", "fps": 1, "continuous": false}'` },
      { what: 'Follow the streams this app started', command: `curl ${at} ${key}` },
      { what: 'Stop one', command: `curl -X POST ${at}/<stream id>/stop ${key}` },
    ];
  }
  return [];
}

// "by Sajid, 2 hours ago" for a grant.
export function grantedText(grant, now = Date.now()) {
  const when = timeAgo(grant?.created_at, now);
  return [grant?.by ? `by ${grant.by}` : '', when].filter(Boolean).join(', ');
}
