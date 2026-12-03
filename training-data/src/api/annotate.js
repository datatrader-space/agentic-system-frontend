// The Annotate screens' data, from the backend (training_models_data/app_api.py), in the shape the board, the
// labelling choices, the job view and the editor read (the same fields previewState.js gives the sample screens).
// ``live: true`` tells those components to read and write through the API.
import { reactive } from 'vue';
import { apiFetch } from './client.js';
import { agreementOf } from '../agreementWords.js';

const enc = encodeURIComponent;
const base = ref => `/training-data/app/projects/${enc(ref)}`;
const json = (path, method = 'GET', body) => apiFetch(path, method === 'GET' ? {} : { method, body });
// How long a model may take to draw one photo (detect, below).
export const DETECT_MS = 240000;

// The classes a person asks the AI for, from the project's own vocabulary.
// Kept in this browser, per project, as the classes left OUT, so a class
// added later is asked for. Every read and write survives a browser that keeps nothing (private window).
const skippedKey = ref => `aadml.autolabel.skipped.${ref}`;
export function askedClasses(ref, names) {
  let skipped = [];
  try { skipped = JSON.parse(localStorage.getItem(skippedKey(ref)) || '[]'); } catch { skipped = []; }
  const asked = names.filter(name => !skipped.includes(name));
  return asked.length ? asked : [...names];
}
export function keepAskedClasses(ref, names, asked) {
  try { localStorage.setItem(skippedKey(ref), JSON.stringify(names.filter(name => !asked.includes(name)))); } catch { /* not kept */ }
}

// The editor draws in 600 × 300 units stretched over the photo; the backend keeps photo pixels.
export const UNITS = { width: 600, height: 300 };

export function toUnits(points, width, height) {
  return points.map(([x, y]) => [x * UNITS.width / width, y * UNITS.height / height]);
}
export function toPixels(points, width, height) {
  return points.map(([x, y]) => [Math.round(x * width / UNITS.width * 10) / 10, Math.round(y * height / UNITS.height * 10) / 10]);
}

// A label of the backend as the editor's shapes. A wall's corner types are kept per corner (``cornerTypes``); the
// shape shows "image edge" when any corner touches the photo's edge.
// A mask (contract C2: ``{kind, mask: {size: [h, w], counts}}``) stays in the photo's own pixels, as it came.
export function fromBackend(shapes, width, height) {
  return (shapes || []).map((shape, index) => (shape.mask ? {
    id: `s${index}-${Date.now()}`, kind: shape.kind, mask: { size: [...shape.mask.size], counts: shape.mask.counts },
    ...(typeof shape.score === 'number' ? { score: shape.score } : {}),
  } : shape.box ? boxFromBackend(shape, index, width, height) : {
    id: `s${index}-${Date.now()}`, kind: shape.kind, points: toUnits(shape.points, width, height),
    corner: (shape.corner_types || []).includes('image_edge') ? 'image_edge' : 'room',
    cornerTypes: shape.corner_types ? [...shape.corner_types] : null, cornerCount: shape.points.length,
  }));
}
// The editor's shapes as the backend reads them. A wall's corner types go back only while its corners are the ones
// that came with them; otherwise the backend decides each corner from where it is (labels.py, _corner_types).
// A wall is a shape whose class has geometry 'wall' in ``roles`` (``rolesOf``), never a class called "wall".
export function toBackend(shapes, width, height, roles = {}) {
  return shapes.map(shape => {
    if (shape.mask) return { kind: shape.kind, mask: { size: [...shape.mask.size], counts: shape.mask.counts } };
    if (shape.boxed) return boxToBackend(shape, width, height);
    const out = { kind: shape.kind, points: toPixels(shape.points, width, height) };
    if (geometryOf(roles, shape.kind) === 'wall' && shape.cornerTypes && shape.cornerTypes.length === shape.points.length && shape.cornerCount === shape.points.length) out.corner_types = shape.cornerTypes;
    return out;
  });
}

// A box shape (Object detection, Keypoint detection; labels.v1 ``{kind, box: [x, y, w, h], keypoints?: [[x, y, v]]}`` in
// photo pixels) as the editor's four corners (``boxed``: it stays a box when a corner is dragged) and its named points in
// units. A point not marked (v 0) keeps no place.
function boxFromBackend(shape, index, width, height) {
  const [x, y, w, h] = shape.box;
  const out = { id: `s${index}-${Date.now()}`, kind: shape.kind, boxed: true, corner: 'room', cornerTypes: null, cornerCount: 4,
    points: toUnits([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], width, height) };
  if (Array.isArray(shape.keypoints)) out.keypoints = shape.keypoints.map(([px, py, v]) => (v ? [...toUnits([[px, py]], width, height)[0], v] : [0, 0, 0]));
  return out;
}
function boxToBackend(shape, width, height) {
  const corners = toPixels(shape.points, width, height);
  const xs = corners.map(p => p[0]); const ys = corners.map(p => p[1]);
  const x = Math.min(...xs); const y = Math.min(...ys);
  const out = { kind: shape.kind, box: [x, y, Math.round((Math.max(...xs) - x) * 10) / 10, Math.round((Math.max(...ys) - y) * 10) / 10] };
  if (Array.isArray(shape.keypoints)) out.keypoints = shape.keypoints.map(([px, py, v]) => (v ? [...toPixels([[px, py]], width, height)[0], v] : [0, 0, 0]));
  return out;
}

// What a class is in FitMyWall's walls format (ProjectClass.geometry): 'wall' (a room's wall: corner types, the
// tidy-up, the room-corner tools), 'window' or 'door' (an opening inside a wall), '' (a plain shape). The geometry is
// a setting of the class (Classes page), never read from its name.
export const GEOMETRIES = [
  { value: '', label: 'None', about: 'A plain shape.' },
  { value: 'wall', label: 'Wall', about: "A room's wall: each corner has a type, and the room-corner tools and the tidy-up apply." },
  { value: 'window', label: 'Window in a wall', about: 'An opening that must sit inside a wall.' },
  { value: 'door', label: 'Door in a wall', about: 'An opening that must sit inside a wall.' },
];
const KNOWN_GEOMETRY = new Set(GEOMETRIES.map(g => g.value));
export const geometryLabel = value => GEOMETRIES.find(g => g.value === (value || ''))?.label || 'None';
// The project's classes as ``{class name: geometry}``, for the tidy-up, the corner types and the editor's tools.
export function rolesOf(classes) {
  const roles = {};
  for (const c of classes || []) roles[c.name] = KNOWN_GEOMETRY.has(c.geometry) ? c.geometry : '';
  return roles;
}
export function geometryOf(roles, name) {
  return roles && Object.prototype.hasOwnProperty.call(roles, name) ? roles[name] || '' : '';
}

// The colours a new class is given, in order (the backend's label_classes.PALETTE): the first one no class of the
// project has yet, so a new class never takes the colour of one already there (live, 2026-11-19: "sofa" got the red
// of "wall"). When every colour is taken, the one used least.
export const PALETTE = ['#ef4444', '#0ea5e9', '#ec4899', '#84cc16', '#f97316', '#14b8a6', '#6366f1', '#a855f7', '#eab308', '#64748b'];
export function nextClassColor(classes) {
  const used = (classes || []).map(c => String(c.color || '').toLowerCase());
  const free = PALETTE.find(color => !used.includes(color));
  if (free) return free;
  const times = color => used.filter(u => u === color).length;
  return PALETTE.reduce((best, color) => (times(color) < times(best) ? color : best), PALETTE[0]);
}

// Where a photo stands, in the words the screens use.
export function photoState(batchState, labelState) {
  if (labelState === 'accepted') return 'Accepted';
  if (labelState === 'done') return 'In review';
  if (batchState === 'labelled') return 'In review';
  return 'Unlabeled';
}

function card(row) {
  return {
    id: `a${row.number}`, kind: 'assignment', number: row.number, code: row.code || '', name: row.name, givenName: row.given_name,
    count: row.total, done: row.done, group: row.state_label, status: row.column, assignee: row.labeller?.name || 'Unassigned',
    labeller: row.labeller, instructions: row.instructions, mine: row.mine, timeline: [], may: {},
    // How closely two labellers agreed on the photos both labelled (agreementWords.js); null figures when not measured.
    agreement: agreementOf(row),
  };
}

export function liveAnnotate(ref) {
  const store = reactive({
    live: true, ref, loading: true, error: '', batches: [], images: [], classes: [], tags: [], selectedImage: null,
    invitationDrafts: [], models: [], workflows: [], versions: [], runs: [], activeRules: [],
    counts: { to_label: 0, to_approve: 0, ready: 0, trained_on: 0 }, can: { batch: false, upload: false }, refused: '',
    labellers: null, roles: null,
  });
  return store;
}

export async function loadBoard(store) {
  store.loading = true; store.error = '';
  try {
    const body = await json(`${base(store.ref)}/board/`);
    const uploads = body.uploads.map(u => ({ id: `u${u.id}`, kind: 'upload', source: String(u.id), code: u.code || '', name: u.name, count: u.waiting,
      group: u.tags?.length ? u.tags.join(', ') : 'Upload', status: 'Unassigned', assignee: 'Unassigned', instructions: '', timeline: [] }));
    if (body.app_photos) uploads.push({ id: 'app', kind: 'upload', source: 'app', name: 'Photos from your app', count: body.app_photos,
      group: 'Sent by an app', status: 'Unassigned', assignee: 'Unassigned', instructions: '', timeline: [] });
    store.batches = [...uploads, ...body.assignments.filter(a => a.state !== 'rejected').map(card)];
    store.counts = body.counts; store.photos = body.photos ?? null; store.can = { batch: body.can_batch, upload: body.can_upload }; store.refused = body.refused;
    await loadClasses(store).catch(() => {});
  } catch (error) { store.error = error.message; }
  finally { store.loading = false; }
}

// Classes are supplied by the project API; a new project has no default vocabulary.
export function classesOf(rows) {
  return (rows || []).map(c => ({ name: c.name, color: c.color, description: c.description || '', geometry: KNOWN_GEOMETRY.has(c.geometry) ? c.geometry : '',
    ...(c.editable === undefined ? {} : { editable: c.editable }), ...(c.removable === undefined ? {} : { removable: c.removable }),
    // A keypoints project's class names its points and the lines between them (1-based), as COCO's categories do.
    ...(Array.isArray(c.keypoints) && c.keypoints.length ? { keypoints: [...c.keypoints], skeleton: (c.skeleton || []).map(l => [...l]) } : {}) }));
}
export async function loadClasses(store) {
  const body = await json(`${base(store.ref)}/classes/`);
  store.classes = classesOf(body.classes); store.canChangeClasses = !!body.can_change; store.classesLocked = !!body.locked;
  return store.classes;
}

function keepImages(store, batchId, rows) {
  store.images = [...store.images.filter(i => i.batchId !== batchId), ...rows];
}

// The waiting photos of one Unassigned card.
export async function loadSource(store, batch) {
  const body = await json(`${base(store.ref)}/sources/${enc(batch.source)}/photos/`);
  keepImages(store, batch.id, body.photos.map(p => ({ id: p.id, batchId: batch.id, name: p.name, url: p.image, thumb: p.thumbnail || '', width: p.width, height: p.height,
    state: 'Unlabeled', tags: p.tags || [], caption: p.caption || '', shapes: [], noObjects: false, labelled: false })));
}

// One assignment: its photos with where each stands, its timeline, and what this person may do.
export async function loadAssignment(store, batch) {
  const body = await json(`${base(store.ref)}/assignments/${batch.number}/`);
  Object.assign(batch, card(body), {
    may: body.may, returnNote: body.return_note, sentBack: body.sent_back || '', waiting: body.waiting_for_approval, percent: body.percent,
    timeline: body.timeline.map(e => ({ text: `${e.by ? `${e.by}: ` : ''}${e.detail || e.kind}`, time: new Date(e.at).toLocaleString() })),
  });
  keepImages(store, batch.id, body.photos.map(p => ({ id: p.id, batchId: batch.id, name: p.name, url: p.image, thumb: p.thumbnail || '', width: p.width, height: p.height,
    state: photoState(p.state, p.label_state), label: p.label, labelled: p.state === 'labelled', fix: p.fix, tags: p.tags || [], caption: p.caption || '', shapes: [], noObjects: false })));
  return batch;
}

// What an assignment step answered: where the assignment stands now. Shown at once; what this person may do next
// comes with the full refresh that follows, so until then nothing is offered (a slow refresh once left "Submit for
// Review" on screen after the submit had been made).
export function applyStep(batch, row) {
  Object.assign(batch, { group: row.state_label, status: row.column, count: row.total, done: row.done, may: {},
    ...('agreement' in row || 'agreement_mask_iou' in row ? { agreement: agreementOf(row) } : {}) });
}

// The labels waiting for approval.
export async function loadReview(store) {
  const body = await json(`${base(store.ref)}/review/`);
  keepImages(store, 'review', body.photos.map(p => ({ id: p.id, batchId: 'review', name: p.name, url: p.image, thumb: p.thumbnail || '', width: p.width, height: p.height,
    state: 'In review', label: p.label, author: p.author, labelled: true, tags: p.tags || [], caption: p.caption || '', shapes: [], noObjects: false })));
  // Why approving is refused in this project ('' when it is not): "Approve selected" is off from the start (ADM-1210).
  store.approveRefused = typeof body.approve_refused === 'string' ? body.approve_refused : '';
}

// The body of an assignment's send-back: only the photos chosen, or (none chosen) every one not approved yet.
export function sendBackBody(reason, photos = []) {
  const chosen = [...new Set((photos || []).filter(Boolean).map(String))];
  return chosen.length ? { reason, photos: chosen } : { reason };
}

// What a bulk approval answered ({approved, refused: [{label, why}]}), in one sentence.
export function approvedWords({ approved = 0, refused = [] } = {}) {
  const n = Number(approved) || 0; const left = Array.isArray(refused) ? refused.length : 0;
  return `${n} label${n === 1 ? '' : 's'} approved.${left ? ` ${left} ${left === 1 ? 'was' : 'were'} not, and why is listed below.` : ''}`;
}

// What taking an approval back answered: the dataset versions that hold the photo keep the label they froze (D6).
export function takenBackWords({ affected_versions: versions = [], warning = '' } = {}) {
  const kept = warning || (versions.length ? `${versions.join(', ')} keep${versions.length === 1 ? 's' : ''} the label ${versions.length === 1 ? 'it' : 'they'} froze.` : '');
  return `The approval is taken back: the label waits for approval again.${kept ? ` ${kept}` : ''}`;
}

export async function loadLabellers(store) {
  if (!store.labellers) store.labellers = (await json(`${base(store.ref)}/labellers/`)).labellers;
  return store.labellers;
}
export async function loadRoles(store) {
  if (!store.roles) store.roles = (await json(`${base(store.ref)}/invite/`)).roles;
  return store.roles;
}

export const api = {
  createAssignment: (ref, body) => json(`${base(ref)}/assignments/`, 'POST', body),
  updateAssignment: (ref, number, body) => json(`${base(ref)}/assignments/${number}/`, 'PATCH', body),
  assignmentAction: (ref, number, action, body = {}) => json(`${base(ref)}/assignments/${number}/${action}/`, 'POST', body),
  renameUpload: (ref, id, name) => json(`${base(ref)}/uploads/${enc(id)}/`, 'PATCH', { name }),
  invite: (ref, body) => json(`${base(ref)}/invite/`, 'POST', body),
  editor: (ref, photo, review, start) => json(`${base(ref)}/photos/${enc(photo)}/editor/${review ? `?review=${enc(review)}` : start ? `?start=${enc(start)}` : ''}`),
  // One photo through a vision model and then SAM 3 takes longer than the usual 15 s (aadml.com, 2026-11-09: GPT-6.1
  // Terra + SAM 3 was cut off and the page said "took too long" while the server was still drawing). Under the site's
  // 300 s limit on a request; a model still being started answers "waiting" at once instead.
  // Nobody chooses where a model runs (FIND_OBJECTS_AND_OWN_CLASSES_PLAN.md section 10): no place is sent, here or in
  // ``detectPreference`` (the backend refuses one).
  // ``find``: {name, description} typed in Find Objects with AI (asked instead of the project's ``classes``).
  detect: (ref, photo, source, classes, find = null) => apiFetch(`${base(ref)}/photos/${enc(photo)}/detect/`,
    { method: 'POST', body: { source, ...(find ? { find } : classes ? { classes } : {}) }, timeoutMs: DETECT_MS }),
  detectPreference: (ref, detect) => json(`${base(ref)}/detect-preference/`, 'POST', { detect }),
  detectSources: ref => json(`${base(ref)}/detect-preference/`),
  // What labelling ``photos`` photos with a workflow source (``wf<id>``) costs, before anything runs (ADM-1448 Phase 5,
  // backend app_api.detect_estimate): {source, workflow: {id, name, version}, photos, price_usd, estimate_usd, note}.
  // Refused (400, field ``source`` or ``photos``) in the server's words; nothing is run or charged.
  detectEstimate: (ref, source, photos) => json(`${base(ref)}/detect-estimate/?source=${enc(source)}&photos=${enc(Math.max(0, Math.round(Number(photos) || 0)))}`),
  addClass: (ref, body) => json(`${base(ref)}/classes/`, 'POST', body),
  // Smart Select and Box to outline (contract C4): SAM 3 is hosted by AADML, so no place is sent (a call naming one is
  // refused). ``points``: {coords, labels} in photo pixels; ``box``: [x1, y1, x2, y2] in photo pixels, for Box to outline.
  // ``hover``: the object under the mouse, shown only (SMART_SELECT_HOVER_PLAN.md): one point, free once the photo is
  // prepared (its first call of a session is charged once, ``charged`` in the answer).
  segmentPoint: (ref, photo, name, points, box = null, hover = false) => apiFetch(`${base(ref)}/photos/${enc(photo)}/segment-point/`,
    { method: 'POST', body: { class: name, points, ...(box ? { box: box.map(v => Math.round(v * 10) / 10) } : {}), ...(hover ? { hover: true } : {}) }, timeoutMs: DETECT_MS }),
  updateClass: (ref, name, body) => json(`${base(ref)}/classes/${enc(name)}/`, 'PATCH', body),
  removeClass: (ref, name) => json(`${base(ref)}/classes/${enc(name)}/`, 'DELETE'),
  saveLabel: (ref, photo, body) => json(`${base(ref)}/photos/${enc(photo)}/label/`, 'POST', body),
  // Send to Unannotated (contract C7b): the photo leaves its open batch and waits again with the board's unassigned
  // photos; the person's draft label is kept. Add to Dataset is ``saveLabel`` with ``action: 'add_to_dataset'`` (C7a).
  sendToUnannotated: (ref, photo) => json(`${base(ref)}/photos/${enc(photo)}/send-to-unannotated/`, 'POST', {}),
  sendBack: (ref, label, reason) => json(`${base(ref)}/labels/${enc(label)}/send-back/`, 'POST', { reason }),
  comments: (ref, photo) => json(`${base(ref)}/photos/${enc(photo)}/comments/`),
  comment: (ref, photo, text) => json(`${base(ref)}/photos/${enc(photo)}/comments/`, 'POST', { text }),
  tag: (ref, photo, body) => json(`${base(ref)}/photos/${enc(photo)}/tags/`, 'POST', body),
  // ADM-1210 §3.7, §3.10 (backend review_api.py). ``opts`` is for the tests (fetchImpl) only.
  takeBack: (ref, label, opts) => apiFetch(`${base(ref)}/labels/${enc(label)}/take-back/`, { ...opts, method: 'POST', body: {} }),
  reopen: (ref, number, photo, opts) => apiFetch(`${base(ref)}/assignments/${Number(number)}/photos/${enc(photo)}/reopen/`, { ...opts, method: 'POST', body: {} }),
  approveMany: (ref, labels, opts) => apiFetch(`${base(ref)}/review/approve/`, { timeoutMs: 120000, ...opts, method: 'POST', body: { labels } }),
};
