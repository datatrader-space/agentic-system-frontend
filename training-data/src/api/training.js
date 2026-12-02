// The Training Data API (backend: training_models_data/app_api.py, /api/training-data/app/). Every call goes
// through apiFetch: the AADML session cookie, the CSRF token on writes, and the workspace selected in AADML.
import { apiFetch } from './client.js';

const BASE = '/training-data/app';
const enc = encodeURIComponent;

export const listProjects = (params = {}, opts) => {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
  return apiFetch(`${BASE}/projects/${query ? `?${query}` : ''}`, opts);
};
export const getProject = (ref, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/`, opts);
export const renameProject = (ref, name, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/`, { ...opts, method: 'PATCH', body: { name } });
// One label an item, or several (Classification, Text classification): changeable while the project has no dataset
// version; the server refuses it in words once one is made.
export const setMultiLabel = (ref, multiLabel, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/`, { ...opts, method: 'PATCH', body: { multi_label: !!multiLabel } });
export const createProject = (body, opts) => apiFetch(`${BASE}/projects/`, { ...opts, method: 'POST', body });
export const moveProject = (ref, folder, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/move/`, { ...opts, method: 'POST', body: { folder } });
export const listKinds = opts => apiFetch(`${BASE}/kinds/`, opts);
export const createFolder = (name, opts) => apiFetch(`${BASE}/folders/`, { ...opts, method: 'POST', body: { name } });
// Rename (409 when the workspace has a folder of that name) and delete (its projects stay, in no folder): only by who
// may arrange the folder (the row's ``can_arrange``; the backend decides).
export const renameFolder = (id, name, opts) => apiFetch(`${BASE}/folders/${enc(id)}/`, { ...opts, method: 'PATCH', body: { name } });
export const deleteFolder = (id, opts) => apiFetch(`${BASE}/folders/${enc(id)}/`, { ...opts, method: 'DELETE' });

// The folder filter of the project list is a folder's id ('' for every folder), never its name: a renamed folder
// keeps its projects. ``inFolder``: whether a card is shown under the filter.
export const inFolder = (card, filter) => filter === '' || filter == null || String(card.folderId ?? '') === String(filter);
// After a delete the filter that named the deleted folder goes back to every folder.
export const filterAfterDelete = (filter, id) => (String(filter) === String(id) ? '' : filter);
// The folder rows as the list uses them, keyed by id. The project count is the server's when it says one.
export const folderRows = (rows, cards = []) => (rows || []).map(f => ({
  id: f.id, name: f.name, can_arrange: !!f.can_arrange,
  projects: f.projects ?? cards.filter(c => String(c.folderId) === String(f.id)).length,
}));
export const saveDataUse = (ref, answers, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/data-use/`, { ...opts, method: 'POST', body: answers });
export const getDataUse = (ref, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/data-use/`, opts);
// A language-model project's three extra data-use answers (backend: llm/app_api.py).
export const saveLlmDataUse = (ref, answers, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/llm/data-use/`, { ...opts, method: 'POST', body: answers });
export const getLlmDataUse = (ref, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/llm/data-use/`, opts);
export const trashProject = (ref, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/trash/`, { ...opts, method: 'POST', body: {} });
// Duplicate, copy photos, merge, hand over (app_api.py, project_copy.py): copying can take a while on a large project.
const COPY_TIMEOUT = 180000;
export const duplicateProject = (ref, name, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/duplicate/`, { timeoutMs: COPY_TIMEOUT, ...opts, method: 'POST', body: { name } });
export const copyPhotos = (ref, target, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/copy/`, { timeoutMs: COPY_TIMEOUT, ...opts, method: 'POST', body: { target } });
export const mergeProjects = (ref, target, confirm, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/merge/`, { timeoutMs: COPY_TIMEOUT, ...opts, method: 'POST', body: { target, confirm } });
export const projectOwner = (ref, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/owner/`, opts);
export const changeOwner = (ref, user, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/owner/`, { ...opts, method: 'POST', body: { user } });

// What a copy did, in one sentence: how many photos, how many labels to check, and what was left out and why.
export function copySaid(body, into) {
  const photos = n => `${n} photo${n === 1 ? '' : 's'}`;
  let said = `${photos(body.copied)} copied into “${into}”`;
  if (body.already) said += `, ${photos(body.already)} already there`;
  if (body.labels) said += `; ${body.labels} accepted label${body.labels === 1 ? '' : 's'} came along as your drafts, to check there`;
  said += '.';
  if (body.left_out) said += ` ${photos(body.left_out)} left out: ${(body.reasons || []).map(r => `${r.reason} (${r.photos})`).join('; ')}`;
  return said;
}
export const listTrash = opts => apiFetch(`${BASE}/trash/`, opts);
export const trashAction = (id, action, body = {}, opts) => apiFetch(`${BASE}/trash/${enc(id)}/${action}/`, { ...opts, method: 'POST', body });
export const listKeys = (ref, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/keys/`, opts);
export const createKey = (ref, name, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/keys/`, { ...opts, method: 'POST', body: { name } });
export const rotateKey = (ref, id, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/keys/${enc(id)}/rotate/`, { ...opts, method: 'POST' });
export const revokeKey = (ref, id, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/keys/${enc(id)}/revoke/`, { ...opts, method: 'POST' });
export const sendingGuide = (ref, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/sending/`, opts);
// Uploads carry files: a longer wait than a plain read.
const SLOW = 180000;
export const uploadPhotos = (ref, form, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/photos/upload/`, { timeoutMs: SLOW, ...opts, method: 'POST', body: form });
export const listLabellers = (ref, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/labellers/`, opts);
export const assignUpload = (ref, id, labeller, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/uploads/${enc(id)}/assign/`, { ...opts, method: 'POST', body: { labeller } });
export const importClasses = (ref, form, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/photos/import/classes/`, { timeoutMs: SLOW, ...opts, method: 'POST', body: form });
export const importLabelled = (ref, form, opts) => apiFetch(`${BASE}/projects/${enc(ref)}/photos/import/`, { timeoutMs: SLOW, ...opts, method: 'POST', body: form });

// The parts an upload is sent in: at most ``size`` files each, so no request is too large for the server.
export function inParts(items, size = 20) {
  const parts = [];
  for (let i = 0; i < items.length; i += size) parts.push(items.slice(i, i + size));
  return parts;
}

// "Group by selected folder": a file's group is the folder it was chosen in ('' for a file chosen alone).
export function folderOf(path) {
  const parts = String(path || '').split('/').filter(Boolean);
  return parts.length > 1 ? parts.slice(0, -1).join('/') : '';
}

// The New project screen names its project types; the backend names kinds (families.KINDS). A type with no kind,
// or a kind with no trainable task yet, cannot be created.
export const TYPE_KIND = {
  'Object Detection': 'object_detection', Classification: 'classification', 'Instance Segmentation': 'instance_segmentation',
  'Action Recognition': 'action_recognition', 'Keypoint Detection': 'keypoint_detection', Multimodal: 'multimodal',
  'Semantic Segmentation': 'semantic_segmentation', 'Data Collection': 'data_only',
  // A generation model's LoRA from captioned photos (families.KINDS image_generation; ADM-1365).
  'Image generation': 'image_generation',
  // The language-model kinds (families.LLM_KINDS), shown when the first answer is "Language model".
  'Chat assistant': 'llm_chat_assistant', 'Questions and answers': 'llm_qa', 'Document knowledge': 'llm_documents',
  Preference: 'llm_preference',
};

// The New project screen's data policy, as the five data-use answers the backend stores (policy.read_form).
// The saved answers (data-use/ GET values) as the form's choices, the way back from dataUseAnswers.
export function dataUseForm(values) {
  const training = { no: 'No', project: 'Only this project’s own models', shared: 'Also AADML’s shared models' }[values.training] || 'Only this project’s own models';
  const access = { me: 'Only me', invited: 'People I invite to the project', vendor: 'Also an outside labeling vendor' }[values.viewers] || 'People I invite to the project';
  const retention = values.retention === 'forever' || values.retention == null ? 'Until I delete it' : `${values.retention} days`;
  return { training, access, retention, aws: !!values.allow_aws, local: !!values.allow_own_machine, ai: !!values.allow_ai_provider,
           deletion: !!values.deletion_rule_confirmed };
}

export function dataUseAnswers(form) {
  const training = { No: 'no', 'Only this project’s own models': 'project', 'Also AADML’s shared models': 'shared' }[form.training];
  const viewers = { 'Only me': 'me', 'People I invite to the project': 'invited', 'Also an outside labeling vendor': 'vendor' }[form.access];
  const days = /^(\d+) days$/.exec(form.retention || '');
  return {
    training, viewers, retention: days ? Number(days[1]) : 'forever',
    allow_aws: !!form.aws, allow_own_machine: !!form.local, allow_ai_provider: !!form.ai, deletion_rule_confirmed: !!form.deletion,
  };
}

// The data policy step's three extra questions of a language-model project, as the answers the backend stores
// (llm/data_use.read_form).
export function llmDataUseAnswers(form) {
  return {
    personal_data: form.personal || 'redact', source: (form.source || '').trim(),
    right_confirmed: !!form.right, judge_allowed: !!form.judge,
  };
}

// "2 hours ago", as the project cards say it.
export function ago(iso, now = Date.now()) {
  if (!iso) return '';
  const minutes = Math.round((now - new Date(iso).getTime()) / 60000);
  if (!Number.isFinite(minutes)) return '';
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 30) return `${days} days ago`;
  return new Date(iso).toLocaleDateString();
}

// A project row from the API as the project cards read it. ``id`` is the project's address (``ref``).
// A card's count of the project's data, in words: "3 Images", "1 Example" for a language-model project, or for a
// project whose task takes items its ``items`` (the DataItem count; null for a photo-only or data-only project) in the
// row's ``item_words`` {one, many}: "12 Recordings", "1 Clip".
const capital = word => word.charAt(0).toUpperCase() + word.slice(1);
export function dataCount(row) {
  const words = row.item_words;
  if (row.items != null && words?.one && words?.many) return `${row.items} ${capital(row.items === 1 ? words.one : words.many)}`;
  const llm = row.family === 'llm';
  const n = (llm ? row.examples : row.photos) ?? 0;
  return `${n} ${llm ? (n === 1 ? 'Example' : 'Examples') : (n === 1 ? 'Image' : 'Images')}`;
}

export function toCard(row, index = 0) {
  return {
    id: row.ref, ref: row.ref, serverId: row.id, name: row.name, description: row.description, type: row.task_label,
    family: row.family || '',
    // The project's task (families.TASKS): which pages and editors it uses (allKinds.js).
    task: row.task || '',
    // A Classification or Text classification project: several labels an item (true) or one (false); null for others.
    multiLabel: typeof row.multi_label === 'boolean' ? row.multi_label : null,
    images: row.photos ?? 0, models: row.models ?? 0, ready: 0, variant: index % 3,
    // What the card counts as the project's data: photos, or a language-model project's examples.
    data: dataCount(row),
    // The newest photo, small, for a role that sees the whole project (app_api.project_thumbnail); '' otherwise.
    thumbnail: row.thumbnail || '',
    date: ago(row.last_activity || row.created_at), folder: row.folder?.name, folderId: row.folder?.id ?? null,
    role: row.role, rights: row.rights || [], details: { visibility: row.visibility === 'shared' ? 'Shared' : 'Private' },
  };
}
