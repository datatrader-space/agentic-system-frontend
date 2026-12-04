// Batch Processing on the workspace Deployments page: one model of a project, or a published workflow that starts with
// "Each camera frame" (VISION_WORKFLOWS_PLAN.md 5.3), run over that project's own photos, followed while it runs, and
// its results downloaded as one JSON Lines file.
// Backend: training_models_data/batch_api.py (workspace/batches/, .../estimate/, .../<id>/cancel/, .../<id>/results/).
// Evaluate a workflow (ADM-1448 Phase 5, purpose ``evaluate``): a workflow over the LABELLED photos of a dataset
// version, measured when it ends (workflow_evaluation.report on the row's ``metrics``: precision, recall, mAP@0.5).
import { apiFetch, activeWorkspace, ApiError } from './client.js';
import { workflowChoices } from './streaming.js';
import { usdText as usd } from '../sourceFamilies.js';

const APP = '/training-data/app';
const enc = encodeURIComponent;
// Starting a batch chooses its photos on the server; a little longer than a page.
const SLOW = 30000;

export const batchApi = {
  list: () => apiFetch(`${APP}/workspace/batches/`),
  // One of `model` (its number) and `workflow` (its id): a workflow batch is sent without a model. `inputs`: the values
  // of the workflow's frame Inputs ({ name: value }), sent with a workflow only (the server's defaults otherwise).
  start: ({ project, model, workflow, source, version, purpose, inputs }) => apiFetch(`${APP}/workspace/batches/`, {
    method: 'POST', body: startBody({ project, model, workflow, source, version, purpose, inputs }), timeoutMs: SLOW,
  }),
  // What a WORKFLOW batch or an evaluation costs before it starts: {purpose, photos, price_usd, estimate_usd, too_many,
  // limit, note}. Refused in the server's words (the same checks as a start); nothing is run or charged.
  estimate: ({ project, workflow, source, version, purpose }) => apiFetch(`${APP}/workspace/batches/estimate/`, {
    method: 'POST', body: startBody({ project, workflow, source, version, purpose }), timeoutMs: SLOW,
  }),
  cancel: id => apiFetch(`${APP}/workspace/batches/${enc(id)}/cancel/`, { method: 'POST', body: {} }),
  download: id => downloadResults(id),
};

export const EVALUATE = 'evaluate';
export function startBody({ project, model, workflow, source, version, purpose, inputs }) {
  const byWorkflow = workflow !== null && workflow !== undefined && workflow !== '';
  const head = byWorkflow ? { project, workflow: Number(workflow) } : { project, model };
  const values = byWorkflow && inputs && typeof inputs === 'object' && !Array.isArray(inputs) && Object.keys(inputs).length ? inputs : null;
  return { ...head, source, ...(source === 'version' ? { version } : {}), ...(purpose === EVALUATE ? { purpose: EVALUATE } : {}),
    ...(values ? { inputs: values } : {}) };
}

// The results are a file, not JSON: asked for with the person's own session and the selected workspace, as every
// other call, then handed to the browser to save.
export function resultsPath(id) { return `/api${APP}/workspace/batches/${enc(id)}/results/`; }

export async function downloadResults(id, { fetchImpl = fetch, doc = globalThis.document, store } = {}) {
  const headers = { Accept: 'application/x-ndjson, application/json' };
  const workspace = activeWorkspace(store);
  if (workspace) headers['X-Workspace-ID'] = workspace.id;
  let response;
  try {
    response = await fetchImpl(resultsPath(id), { headers, credentials: 'same-origin', cache: 'no-store' });
  } catch {
    throw new ApiError(0, 'network', 'Could not reach AADML. Check your connection and try again.');
  }
  if (!response.ok) {
    let message = 'The results could not be downloaded.';
    try { const data = await response.json(); if (typeof data?.error === 'string') message = data.error.slice(0, 300); } catch { /* not JSON */ }
    throw new ApiError(response.status, response.status === 403 ? 'forbidden' : 'server', message);
  }
  const blob = await response.blob();
  const name = fileNameFrom(response.headers.get('content-disposition')) || `batch-${id}-results.jsonl`;
  const url = URL.createObjectURL(blob);
  try {
    const link = doc.createElement('a');
    link.href = url; link.download = name; link.rel = 'noopener';
    doc.body.appendChild(link); link.click(); link.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return name;
}

// The file name the server gave, from Content-Disposition; only safe characters are kept.
export function fileNameFrom(header) {
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(String(header || ''));
  if (!match) return '';
  let name = match[1];
  try { name = decodeURIComponent(name); } catch { /* keep as it is */ }
  return name.replace(/[^A-Za-z0-9._-]/g, '').slice(0, 120);
}

export const DEFAULT_LIMIT = 500;

// The photo choices of a project for the start dialog: all its photos, then each dataset version, with counts.
export function photoChoices(project) {
  if (!project) return [];
  const all = { value: 'all', label: 'All photos', photos: Number(project.photos) || 0 };
  const versions = (project.versions || []).map(v => ({
    value: `version:${v.name}`, version: v.name, photos: Number(v.photos) || 0, labelled: Number(v.labelled) || 0,
    label: v.title ? `${v.title} (${v.name})` : `${v.kind_label || 'Dataset version'} ${v.name}`,
  }));
  return [all, ...versions];
}

// What a choice value means to the backend: {source, version}.
export function sourceOf(value) {
  const text = String(value || '');
  return text.startsWith('version:') ? { source: 'version', version: text.slice('version:'.length) } : { source: 'all', version: '' };
}

// The choices an evaluation may measure against: the dataset versions that have labelled photos, each counted by them
// (the server measures only a version's photos that carry a label).
export function evaluationChoices(project) {
  return photoChoices(project).filter(c => c.version && c.labelled > 0)
    .map(c => ({ ...c, photos: c.labelled, all: c.photos }));
}
export const NO_LABELLED_VERSION = 'No dataset version of this project has labelled photos yet. Publish a version of labelled photos, then evaluate a workflow against it.';

export const photosText = n => `${Number(n || 0).toLocaleString('en-US')} photo${Number(n) === 1 ? '' : 's'}`;

// Why a choice cannot start, or '' when it can.
export function limitProblem(count, limit = DEFAULT_LIMIT) {
  const n = Number(count) || 0;
  if (n <= 0) return 'There are no photos in this choice.';
  if (n > limit) return `This choice has ${photosText(n)}, and a batch takes at most ${limit.toLocaleString('en-US')} for now. Choose a dataset version with fewer photos.`;
  return '';
}

// The workflows a batch may answer its photos with (options.workflows: the published "Each camera frame" workflows of
// the workspace this person may run), as the start dialog lists them: [{ id, label }].
export const batchWorkflows = options => workflowChoices(options);
export const NO_BATCH_WORKFLOW = 'No workflow can answer photos yet. In the Workflow Builder, make one that starts with "Each camera frame", then publish it.';

// Why the start button is off, in the order a person fixes it; '' when it can start. `by`: 'model' or 'workflow'.
export function startProblem({ may, project, by = 'model', model, workflow, workflows = [], choice, limit = DEFAULT_LIMIT, purpose = '' }) {
  if (may && may.start === false) return may.reason || 'Batches cannot start here right now.';
  if (!project) return 'Choose a project.';
  if (project.running) return `${project.name} already has a batch running. Wait for it to end, or cancel it.`;
  if (purpose === EVALUATE) {
    if (!(workflows || []).length) return NO_BATCH_WORKFLOW;
    if (!workflow) return 'Choose the workflow to evaluate.';
    if (!evaluationChoices(project).length) return NO_LABELLED_VERSION;
    if (!choice || !choice.version) return 'Choose the labelled dataset version to measure against.';
    return limitProblem(choice.photos, limit);
  }
  if (by === 'workflow') {
    if (!(workflows || []).length) return NO_BATCH_WORKFLOW;
    if (!workflow) return 'Choose the workflow that answers each photo.';
  } else {
    // Model batches can be off on a server while workflow batches, paid per call, still run (batch_api._body).
    if (may && may.models === false) return may.models_reason || 'A model cannot answer a batch on this server. Choose a workflow.';
    if (!(project.models || []).length) return `${project.name} has no trained model yet. Choose a workflow instead, or train a model first.`;
    if (!model) return 'Choose a model.';
  }
  if (!choice) return 'Choose the photos.';
  return limitProblem(choice.photos, limit);
}

// A project's Deploy page shows the tab for that project (BatchTab.vue with its ref): its batches, and a start for it
// only. The backend lists only the projects of the workspace selected in AADML that this person may Train in
// (batch_api._body), so a project that is not listed cannot start one there, and the page says why.
export const batchesOfProject = (batches, ref) => (ref ? (batches || []).filter(b => b?.project?.ref === ref) : (batches || []));
export const BATCH_PROJECT_NOT_LISTED = 'A batch of this project cannot be started here: that needs the Train right in this project, and the project must be in the workspace selected in AADML.';
export function batchProjectProblem(options, ref) {
  if (!ref) return '';
  return (options?.projects || []).some(p => p.ref === ref) ? '' : BATCH_PROJECT_NOT_LISTED;
}

export const modelLabel = m => (m ? `${m.name} ${m.version}${m.smoke ? ' (smoke test)' : ''}` : '');
// What answers a batch's photos, as its row says it: "walls 2.0.0" or "Workflow: Desk check v3".
export function batchWhat(b) {
  if (b?.workflow) return `Workflow: ${b.workflow.name || `Workflow ${b.workflow.id}`} v${b.workflow.version}`;
  return modelLabel(b?.model);
}

// The line shown above Start: what will happen, in one sentence. `answerer` is the model, or a workflow choice
// ({ id, label }) with `byWorkflow`.
export function batchSummary(project, answerer, choice, { byWorkflow = false, purpose = '' } = {}) {
  if (!project || !answerer || !choice) return '';
  if (purpose === EVALUATE) {
    return `The workflow ${answerer.label} will look at the ${photosText(choice.photos)} of ${choice.version} that carry a label. When it ends, what it found is measured against those labels: precision, recall and mAP@0.5, overall and for each class.`;
  }
  const which = choice.value === 'all' ? `all ${photosText(choice.photos)} of ${project.name}` : `the ${photosText(choice.photos)} of ${choice.version}`;
  if (byWorkflow) {
    return `The workflow ${answerer.label} will look at ${which}, one at a time, and save the objects it finds in each. Each of its Find objects steps is charged on each photo, as one photo call is, from your balance.`;
  }
  return `${modelLabel(answerer)} will look at ${which}, one at a time, and save what it finds in each.`;
}

// What a WORKFLOW batch costs before it starts, from the estimate (batchApi.estimate), in words; '' with no estimate.
export function estimateText(body) {
  if (!body || typeof body !== 'object') return '';
  const photos = Number(body.photos) || 0;
  const price = Number(body.price_usd) || 0;
  const head = price > 0
    ? `At least ${usd(body.estimate_usd)} for ${photosText(photos)}: ${usd(price)} a photo, paid from your balance.`
    : `No model of this workflow is charged a photo, for ${photosText(photos)}.`;
  const over = body.too_many ? ` That is more than the ${Number(body.limit) || DEFAULT_LIMIT} photos a batch takes.` : '';
  return `${head}${over}${body.note ? ` ${body.note}` : ''}`;
}

// An evaluation's report (the row's ``metrics``, backend workflow_evaluation.report) as the row shows it. Shares are
// 0..1, or null when they cannot be measured (no labelled object, nothing found): said as a percent or "Not measured".
export const shareText = v => (v === null || v === undefined || Number.isNaN(Number(v)) ? 'Not measured' : `${Math.round(Number(v) * 1000) / 10}%`);
export function evaluationView(metrics) {
  const test = metrics?.candidate?.test;
  if (!test || typeof test !== 'object') return null;
  const n = v => Number(v) || 0;
  const perClass = Object.entries(test.per_class || {}).map(([name, row]) => ({
    name, labelled: n(row?.true), found: n(row?.predicted), matched: n(row?.matched),
    precision: shareText(row?.precision), recall: shareText(row?.recall), ap50: shareText(row?.ap50),
  }));
  const unscored = Object.entries(test.unscored || {}).map(([name, count]) => `${n(count)} ${name}`);
  const counts = [
    `${photosText(test.photos)} scored`,
    n(test.photos_failed) ? `${photosText(test.photos_failed)} failed, not scored` : '',
    n(test.labels_changed) ? `${n(test.labels_changed)} label${n(test.labels_changed) === 1 ? '' : 's'} changed since the version, not scored` : '',
    n(test.photos_missing) ? `${photosText(test.photos_missing)} no longer in the version, not scored` : '',
  ].filter(Boolean);
  return {
    overall: [
      { key: 'precision', label: 'Precision', value: shareText(test.precision), help: 'Of the objects the workflow found, the share that match a label.' },
      { key: 'recall', label: 'Recall', value: shareText(test.recall), help: 'Of the labelled objects, the share the workflow found.' },
      { key: 'map50', label: 'mAP@0.5', value: shareText(test.map50), help: 'The mean over the classes of each class\'s average precision, a found box matching a label when they overlap by half (IoU 0.5).' },
    ],
    objects: `${n(test.matched_objects)} of ${n(test.true_objects)} labelled objects found, ${n(test.predicted_objects)} objects found in all.`,
    perClass, counts,
    unscored: unscored.length ? `Not scored, as no label has their class: ${unscored.join(', ')}.` : '',
    version: String(metrics?.dataset_version || ''),
    notMeasured: (metrics?.not_measured || []).map(String),
  };
}
export const isEvaluation = b => b?.purpose === EVALUATE;

// A batch's state chip: [tone, label].
const TONES = { queued: 'neutral', running: 'purple', done: 'green', failed: 'red', cancelled: 'neutral' };
const LABELS = { queued: 'Queued', running: 'Running', done: 'Done', failed: 'Failed', cancelled: 'Cancelled' };
export function batchState(b) {
  const state = b?.state || 'queued';
  return [TONES[state] || 'neutral', b?.state_label || LABELS[state] || state];
}

export const isActive = b => b?.state === 'queued' || b?.state === 'running';
export const anyActive = batches => (batches || []).some(isActive);

// The meter: the share answered and the share that failed, in whole percents that never add past 100.
export function progressParts(b) {
  const total = Math.max(0, Number(b?.total) || 0);
  const done = Math.min(total, Math.max(0, Number(b?.done) || 0));
  const failed = Math.min(total - done, Math.max(0, Number(b?.failed) || 0));
  if (!total) return { done: 0, failed: 0, processed: 0, total, percent: 0 };
  const donePct = Math.floor((done / total) * 100);
  const failedPct = Math.min(100 - donePct, Math.floor((failed / total) * 100));
  return { done: donePct, failed: failedPct, processed: done + failed, total, percent: Math.floor(((done + failed) / total) * 100) };
}

// The counts under the meter, said in words.
export function progressText(b) {
  const { processed, total } = progressParts(b);
  const failed = Number(b?.failed) || 0;
  if (b?.state === 'queued') return `Waiting to start, ${photosText(total)}`;
  if (b?.state === 'running' && b?.stage === 'placing' && !processed) return `Starting the model, ${photosText(total)}`;
  const base = `${processed.toLocaleString('en-US')} of ${photosText(total)}`;
  return failed ? `${base}, ${failed.toLocaleString('en-US')} without an answer` : base;
}

// What changed since the last read, said once for screen readers: a batch that ended, or one that started.
export function changeNotes(before, after) {
  const was = new Map((before || []).map(b => [b.id, b.state]));
  const notes = [];
  for (const b of after || []) {
    if (!was.has(b.id) || was.get(b.id) === b.state) continue;
    const name = `The batch of ${b.project?.name || 'a project'}`;
    if (b.state === 'done') notes.push(`${name} is done: ${progressText(b)}.`);
    else if (b.state === 'failed') notes.push(`${name} failed. ${b.error || ''}`.trim());
    else if (b.state === 'cancelled') notes.push(`${name} is cancelled.`);
    else if (b.state === 'running') notes.push(`${name} is running.`);
  }
  return notes.join(' ');
}

// How often the list is read again while a batch is queued or running.
export const POLL_MS = 3000;
