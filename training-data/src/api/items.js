// The items of a project that are not photos, their labels, a voice's speakers and the imports of the new kinds
// (backend training_models_data/item_api.py, ALL_KINDS_TRAINING_PLAN.md section 2). Every call goes through apiFetch:
// the workspace header, the CSRF token, and the server's own words on a refusal (ApiError ``message`` and ``field``).
import { apiFetch } from './client.js';
import { csvHeader, headerComplete } from '../allKinds.js';

const enc = encodeURIComponent;
const base = ref => `/training-data/app/projects/${enc(ref)}`;
// An upload or an import may take long (ffmpeg cleans every recording and clip): minutes, not seconds.
const UPLOAD_MS = 600000;

function form(fields, files) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields || {})) {
    if (value === undefined || value === null || value === '') continue;
    body.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
  }
  for (const [key, file] of Object.entries(files || {})) if (file) body.append(key, file, file.name);
  return body;
}

// The query of the items list: only the filters given (a page from 1). ``state`` 'none' asks for the items not
// labelled yet (the server's empty state); ``split`` 'unassigned' for those on no side yet (its empty split).
export function itemsQuery({ state, split, assignment, page } = {}) {
  const q = new URLSearchParams();
  if (assignment) q.set('assignment', String(assignment));
  if (state) q.set('state', state === 'none' ? '' : state);
  if (split) q.set('split', split === 'unassigned' ? '' : split);
  if (page && page > 1) q.set('page', String(page));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const itemsApi = {
  list: (ref, filters) => apiFetch(`${base(ref)}/items/${itemsQuery(filters)}`),
  get: (ref, id) => apiFetch(`${base(ref)}/items/${enc(id)}/`),
  // Assignments of items (backend batches.create_items): what can be given out, a new one, and the review queue. An
  // assignment is then read and moved as one of photos (assignments/<number>/: ``holds`` 'items' and its ``items``).
  waiting: (ref, page = 1) => apiFetch(`${base(ref)}/items/waiting/${page > 1 ? `?page=${page}` : ''}`),
  assign: (ref, body) => apiFetch(`${base(ref)}/items/assignments/`, { method: 'POST', body }),
  review: (ref, page = 1) => apiFetch(`${base(ref)}/items/review/${page > 1 ? `?page=${page}` : ''}`),
  assignments: ref => apiFetch(`${base(ref)}/board/`),
  assignment: (ref, number) => apiFetch(`${base(ref)}/assignments/${enc(number)}/`),
  // return {note} (its labeller), accept, send-back {reason, items?}, reject {reason}.
  step: (ref, number, action, body = {}) => apiFetch(`${base(ref)}/assignments/${enc(number)}/${action}/`, { method: 'POST', body }),
  // One audio recording, video clip or CSV (multipart ``file``) with its origin, consent, group, speaker or label.
  addFile: (ref, file, fields) => apiFetch(`${base(ref)}/items/`, { method: 'POST', body: form(fields, { file }), timeoutMs: UPLOAD_MS }),
  // One text, or one embedding pair ({text, positive, negative?}), with its origin and group.
  addText: (ref, body) => apiFetch(`${base(ref)}/items/`, { method: 'POST', body }),
  import: (ref, file, fields) => apiFetch(`${base(ref)}/items/import/`, { method: 'POST', body: form(fields, { file }), timeoutMs: UPLOAD_MS }),
  label: (ref, id, body, action = 'save') => apiFetch(`${base(ref)}/items/${enc(id)}/label/`, { method: 'POST', body: { ...body, action } }),
  approve: (ref, id) => apiFetch(`${base(ref)}/items/${enc(id)}/approve/`, { method: 'POST', body: {} }),
  golden: (ref, id, golden) => apiFetch(`${base(ref)}/items/${enc(id)}/golden/`, { method: 'POST', body: { golden } }),
  remove: (ref, id, reason) => apiFetch(`${base(ref)}/items/${enc(id)}/delete/`, { method: 'POST', body: { reason } }),
  speakers: ref => apiFetch(`${base(ref)}/speakers/`),
  recordSpeaker: (ref, speakerName, basis) => apiFetch(`${base(ref)}/speakers/`, { method: 'POST', body: { speaker_name: speakerName, basis } }),
  revokeSpeaker: (ref, id) => apiFetch(`${base(ref)}/speakers/${enc(id)}/revoke/`, { method: 'POST', body: {} }),
  // The photo wanted of an edit pair (role ``edit_output``) or a depth map (``depth``); its id goes in the photo's label.
  labelFile: (ref, file, role) => apiFetch(`${base(ref)}/label-files/`, { method: 'POST', body: form({ role }, { file }), timeoutMs: UPLOAD_MS }),
  // A Classification project's .zip with a folder per class (multipart ``archive``).
  classFolders: (ref, archive, fields) => apiFetch(`${base(ref)}/photos/import/class-folders/`, { method: 'POST', body: form(fields, { archive }), timeoutMs: UPLOAD_MS }),
};

// The column names of a table or series item, read in the browser from its file (the item's link valid 15 minutes):
// only the first line is read, then the download stops. Throws in words when the file cannot be read or names none.
export async function fileColumns(url, fetcher = globalThis.fetch) {
  if (!url) throw new Error('The file’s link is not here yet. Open the item again.');
  let response;
  try { response = await fetcher(url, { credentials: 'omit' }); } catch { throw new Error('The file could not be downloaded to read its columns. Check the connection and try again.'); }
  if (!response.ok) throw new Error(`The file could not be downloaded to read its columns (the storage answered ${response.status}). Open the item again for a new link.`);
  let text = '';
  if (response.body?.getReader) {
    const reader = response.body.getReader(); const decoder = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (value) text += decoder.decode(value, { stream: !done });
      if (done || headerComplete(text)) { if (!done) reader.cancel().catch(() => {}); break; }
    }
  } else text = await response.text();
  const columns = csvHeader(text);
  if (!columns.length) throw new Error('The first line of the CSV names no columns.');
  return columns;
}

// The speakers a recording may be taken under: recorded and not revoked.
export const activeSpeakers = rows => (rows || []).filter(row => !row.revoked);
