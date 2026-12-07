// The kinds of ALL_KINDS_TRAINING_PLAN.md section 2 as the pages need them: which group of the New project dialog a
// kind belongs to, what one item of a task is (a photo, or audio, video, text, a table or a series: the backend's
// families.TASKS ``media``), and the label bodies the backend takes (labels.item_document, labels.photo_extras).
// Pure functions and data, so the dialog, the editors and the tests read one list.

// What one item of each task is and what is labelled (backend families.TASKS: ``media`` and ``labels``). A task not
// listed (an older one) is a photo task labelled with shapes.
export const TASK_FORMS = {
  segment: { media: 'photo', labels: 'shapes' },
  fmw_walls: { media: 'photo', labels: 'shapes' },
  detect: { media: 'photo', labels: 'shapes' },
  semantic: { media: 'photo', labels: 'shapes' },
  image_generation: { media: 'photo', labels: 'captions' },
  video_generation: { media: 'photo', labels: 'captions' },
  classify: { media: 'photo', labels: 'image_labels' },
  keypoints: { media: 'photo', labels: 'keypoints' },
  vision_qa: { media: 'photo', labels: 'qa' },
  image_edit: { media: 'photo', labels: 'pairs' },
  depth: { media: 'photo', labels: 'depth' },
  action: { media: 'video', labels: 'video_segments' },
  speech_to_text: { media: 'audio', labels: 'transcript' },
  voice: { media: 'audio', labels: 'transcript' },
  sound_classify: { media: 'audio', labels: 'audio_label' },
  text_classify: { media: 'text', labels: 'text_labels' },
  text_entities: { media: 'text', labels: 'text_spans' },
  embeddings: { media: 'text', labels: 'embedding_pairs' },
  tabular: { media: 'table', labels: 'table' },
  forecast: { media: 'series', labels: 'series' },
  llm_chat: { media: 'text', labels: 'llm' },
};
export const formOf = task => TASK_FORMS[task] || { media: 'photo', labels: 'shapes' };
// The Help guide that walks a kind from upload to a trained model (backend agent/training_help kinds_*.py, slug
// td-kind-<task> with hyphens: the Help address takes letters, digits and hyphens only; ADM-1437 Part C), or '' for a
// project with no kind of its own.
export const kindGuide = task => (TASK_FORMS[task] ? `#help/td-kind-${task.replace(/_/g, '-')}` : '');
// The tasks the Train page's own engine (RF-DETR and the walls trainer's SegFormer; backend families.TASKS trainer
// ``segment`` and ``walls``) trains: Find objects and the walls kind, and an older project with no task of its own (a
// photo task labelled with shapes, as formOf says). Every other kind trains with its own form.
export const ENGINE_TASKS = ['segment', 'fmw_walls'];
export const trainsWithEngine = task => !task || !TASK_FORMS[task] || ENGINE_TASKS.includes(task);
// A project whose items are not photos (backend items.holds_items): its Upload, Annotate and Dataset pages list items.
export const isItemTask = task => !!TASK_FORMS[task] && TASK_FORMS[task].media !== 'photo' && TASK_FORMS[task].labels !== 'llm';
// The media of the items a project takes (backend families.item_media): an item task's own, and video clips for Video
// generation, which takes captioned clips beside its captioned photos; '' for a project of photos only.
export const itemMedia = task => (isItemTask(task) ? TASK_FORMS[task].media : task === 'video_generation' ? 'video' : '');
export const takesClips = task => task === 'video_generation';
// A photo task that labels the WHOLE photo (the editor's whole-photo panel; backend labels.photo_extras).
export const WHOLE_PHOTO_TASKS = ['classify', 'vision_qa', 'image_edit', 'depth'];
export const labelsWholePhoto = task => WHOLE_PHOTO_TASKS.includes(task);
// The tasks whose project chooses one label or several for each item (the project's ``multi_label``, set when it is
// made and changeable while it has no dataset version).
export const LABEL_MODE_TASKS = ['classify', 'text_classify'];
export const choosesLabelMode = task => LABEL_MODE_TASKS.includes(task);
// One label only: a project of those tasks whose ``multi_label`` is false. A project that does not say allows several.
export const singleLabel = project => choosesLabelMode(project?.task) && (project?.multiLabel ?? project?.multi_label) === false;
// One label, or several, as the toggle of a name leaves them.
export function toggleLabel(labels, name, single) {
  const now = new Set(labels || []);
  if (single) return now.has(name) ? [] : [name];
  if (now.has(name)) now.delete(name); else now.add(name);
  return [...now];
}
// What a project's items are called in words (Versions and Train pages): photos, or an item task's media.
const NOUNS = { photo: ['photo', 'photos'], video: ['clip', 'clips'], audio: ['recording', 'recordings'], text: ['text', 'texts'],
  table: ['table', 'tables'], series: ['series', 'series'] };
export function mediaNoun(task, count = 2) {
  if (task === 'video_generation') return count === 1 ? 'photo or clip' : 'photos and clips';
  const pair = NOUNS[isItemTask(task) ? TASK_FORMS[task].media : 'photo'];
  return count === 1 ? pair[0] : pair[1];
}
// Tasks whose shapes are boxes (the box tool sends ``box``; an outline still gives its box for Object detection).
export const BOX_TASKS = ['detect', 'keypoints'];

// What the dialog says of a model's licence (backend families.paid_use: 'paid', 'terms', 'research'). A research
// licence is information, never a block (the owner, 2026-11-30): the model can be chosen and trained.
export function licenceWords(model) {
  const use = model?.paid_use;
  if (use === 'research') return 'Research and testing only: a model trained from it is marked research-only';
  if (use === 'terms') return 'Commercial use under its licence’s conditions';
  if (use === 'paid') return 'Commercial use allowed';
  return typeof use === 'string' ? use : '';
}

// ── Items (backend items.py, item_api.py) ─────────────────────────────────────────────────────────────────────
// What a file input accepts for each media; the server checks the bytes, never the name.
export const ACCEPT = { audio: '.wav,.flac,.mp3,.ogg,audio/*', video: '.mp4,.webm,video/mp4,video/webm', table: '.csv,text/csv', series: '.csv,text/csv' };
// What the import of each task reads (item_imports.py).
export const IMPORT_ACCEPT = { text: '.csv,.jsonl,.ndjson,text/csv', audio: '.zip,application/zip', video: '.zip,application/zip' };
export const IMPORT_WORDS = {
  text_classify: 'A CSV or JSON Lines file, one text a row: a "text" column with "label" (or "labels", several separated by ";").',
  text_entities: 'A JSON Lines file, one text a line: "text" and "entities", a list of {start, end, label} in characters.',
  embeddings: 'A CSV or JSON Lines file, one pair a row: "anchor" and "positive", and if you like "negative".',
  speech_to_text: 'A .zip of recordings with a metadata.csv or metadata.jsonl beside them: "file_name" and "transcription" (or "text").',
  voice: 'A .zip of recordings of the chosen speaker with a metadata.csv: "file_name" and "text".',
  sound_classify: 'A .zip of recordings with a metadata.csv ("file_name", "label"), or a folder for each sound.',
  action: 'A .zip of clips with a metadata.csv: "file_name", "start", "end" and "label", one row a moment.',
  video_generation: 'A .zip of clips with a metadata.csv or metadata.jsonl: "file_name" and "caption" (or "text").',
};
// The time steps a forecast may have (contracts.FREQUENCIES), in words.
export const FREQUENCIES = [
  { value: 's', label: 'Every second' }, { value: 'min', label: 'Every minute' }, { value: 'h', label: 'Every hour' },
  { value: 'D', label: 'Every day' }, { value: 'W', label: 'Every week' }, { value: 'MS', label: 'Every month' },
  { value: 'QS', label: 'Every quarter' }, { value: 'YS', label: 'Every year' },
];
export const PROBLEMS = [
  { value: 'classification', label: 'A category', about: 'The column holds names or classes, such as “left” or “stayed”.' },
  { value: 'regression', label: 'A number', about: 'The column holds numbers, such as a price.' },
];
// An item's state in the words the pages use (DataItem.STATE_CHOICES).
export const ITEM_STATES = { '': 'Not labelled', draft: 'Draft', done: 'To approve', accepted: 'Approved' };
export const itemStateWords = state => ITEM_STATES[state || ''] || state;

// The columns of a CSV file, read from its first line (RFC 4180 quotes), for the target and series choices. The
// server reads the file again; a header it refuses is said in its words.
export function csvHeader(text) {
  const line = []; let cell = ''; let quoted = false;
  const source = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { line.push(cell.trim()); cell = ''; }
    else if (ch === '\n' || ch === '\r') break;
    else cell += ch;
  }
  line.push(cell.trim());
  return line.length === 1 && !line[0] ? [] : line;
}
// Whether the text read so far holds the whole first line of a CSV (a line end outside quotes).
export function headerComplete(text) {
  let quoted = false;
  for (const ch of String(text || '')) { if (ch === '"') quoted = !quoted; else if (!quoted && (ch === '\n' || ch === '\r')) return true; }
  return false;
}
// The first column whose name looks like time, for the series' time column.
export function guessTimeColumn(columns) {
  return (columns || []).find(c => /^(timestamp|time|date|day|datetime|ds|period)$/i.test(c)) || '';
}

// Moments of a clip (action): sorted by start; each [start, end] in seconds, start before end.
export function segmentFaults(segments, duration) {
  const faults = [];
  (segments || []).forEach((s, i) => {
    if (!(Number.isFinite(s.start) && Number.isFinite(s.end))) faults.push(`Moment ${i + 1}: give its start and end in seconds.`);
    else if (s.start >= s.end) faults.push(`Moment ${i + 1} starts at ${s.start} s and ends at ${s.end} s: its start comes before its end.`);
    else if (Number.isFinite(duration) && s.end > duration + 0.05) faults.push(`Moment ${i + 1} ends at ${s.end} s; the clip is ${duration.toFixed(2)} s.`);
    if (!s.label) faults.push(`Moment ${i + 1}: choose its action.`);
  });
  return faults;
}
export const sortedSegments = segments => [...(segments || [])].sort((a, b) => a.start - b.start || a.end - b.end);
export const seconds = value => Math.round(Number(value) * 1000) / 1000;
export function clock(value) {
  const s = Math.max(0, Number(value) || 0); const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`;
}

// Things marked in a text (text_entities): character offsets, never overlapping (the backend refuses an overlap).
// ``addSpan`` returns the new list, or an ``error`` in words; a selection is trimmed of the spaces around it.
export function addSpan(spans, text, start, end, label) {
  let a = Math.max(0, Math.min(start, end)); let b = Math.min(String(text).length, Math.max(start, end));
  while (a < b && /\s/.test(text[a])) a += 1;
  while (b > a && /\s/.test(text[b - 1])) b -= 1;
  if (a >= b) return { error: 'Select the words to mark: the selection holds no letters.' };
  if (!label) return { error: 'Choose the class of what you mark.' };
  const clash = (spans || []).find(s => a < s.end && s.start < b);
  if (clash) return { error: `“${text.slice(clash.start, clash.end)}” is marked already. Remove it first, or select other words.` };
  return { spans: [...(spans || []), { start: a, end: b, label }].sort((x, y) => x.start - y.start) };
}
// The text cut into pieces for showing: plain parts and marked parts, in order.
export function spanPieces(text, spans) {
  const out = []; let at = 0;
  for (const s of [...(spans || [])].sort((x, y) => x.start - y.start)) {
    if (s.start < at || s.end > text.length) continue;
    if (s.start > at) out.push({ text: text.slice(at, s.start) });
    out.push({ text: text.slice(s.start, s.end), span: s });
    at = s.end;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

// The body of items/<id>/label/ for each task (labels.item_document), from what the labeller has.
export function itemLabelBody(task, draft) {
  const d = draft || {};
  switch (task) {
    case 'action': return { segments: sortedSegments(d.segments).map(s => ({ start: seconds(s.start), end: seconds(s.end), label: s.label })) };
    case 'video_generation': return { caption: String(d.caption || '') };
    case 'speech_to_text': case 'voice': return { transcript: String(d.transcript || '') };
    case 'sound_classify': return { label: String(d.label || '') };
    case 'text_classify': return { labels: [...(d.labels || [])] };
    case 'text_entities': return { entities: (d.entities || []).map(s => ({ start: s.start, end: s.end, label: s.label })) };
    case 'embeddings': return { positive: String(d.positive || ''), ...(String(d.negative || '').trim() ? { negative: d.negative } : {}) };
    case 'tabular': return { target: d.target || '', problem: d.problem || '' };
    case 'forecast': return { ...(d.item_id ? { item_id: d.item_id } : {}), timestamp: d.timestamp || '', target: d.target || '',
      horizon: Number(d.horizon) || d.horizon, frequency: d.frequency || '' };
    default: return {};
  }
}
// The labeller's draft from an item's saved label (items.row ``label``: the document without its item part).
export function draftOf(task, label) {
  const l = label || {};
  switch (task) {
    case 'action': return { segments: (l.segments || []).map(s => ({ ...s })) };
    case 'video_generation': return { caption: l.caption || '' };
    case 'speech_to_text': case 'voice': return { transcript: l.transcript || '' };
    case 'sound_classify': return { label: l.label || '' };
    case 'text_classify': return { labels: [...(l.labels || [])] };
    case 'text_entities': return { entities: (l.entities || []).map(s => ({ ...s })) };
    case 'embeddings': return { positive: l.pair?.positive || '', negative: l.pair?.negative || '' };
    case 'tabular': return { target: l.table?.target || '', problem: l.table?.problem || '' };
    case 'forecast': return { item_id: l.series?.item_id || '', timestamp: l.series?.timestamp || '', target: l.series?.target || '',
      horizon: l.series?.horizon ?? '', frequency: l.series?.frequency || '' };
    default: return {};
  }
}
// What is missing before "Done" can be asked, in words ('' when nothing is). The server checks it again.
export function itemDraftMissing(task, draft, item) {
  const d = draft || {};
  switch (task) {
    case 'action': return d.segments?.length ? segmentFaults(d.segments, item?.duration ?? undefined)[0] || '' : 'Mark at least one moment of the clip.';
    case 'speech_to_text': case 'voice': return String(d.transcript || '').trim() ? '' : 'Write the words said in the recording.';
    case 'video_generation': return String(d.caption || '').trim() ? '' : 'Write what happens in the clip.';
    case 'sound_classify': return d.label ? '' : 'Choose the sound this recording is.';
    case 'text_classify': return d.labels?.length ? '' : 'Choose at least one label.';
    case 'text_entities': return d.entities?.length ? '' : 'Mark at least one thing in the text.';
    case 'embeddings': return String(d.positive || '').trim() ? '' : 'Write the text that matches.';
    case 'tabular': return !d.target ? 'Choose the column to predict.' : !d.problem ? 'Say whether it is a category or a number.' : '';
    case 'forecast': return !d.timestamp ? 'Choose the time column.' : !d.target ? 'Choose the values column.'
      : !(Number.isInteger(Number(d.horizon)) && Number(d.horizon) >= 1) ? 'Say how many steps ahead to forecast (1 or more).' : !d.frequency ? 'Choose how often the values come.' : '';
    default: return '';
  }
}

// ── Whole-photo labels (backend labels.photo_extras; the editor's save body) ───────────────────────────────────
// The keys a photo editor's save sends for its task. Only sent once the person changed them: a save without them keeps
// what the label held (items.photo_extras), so an editor never takes away what it did not show.
export function photoExtrasBody(task, whole) {
  const w = whole || {};
  if (task === 'classify') return { labels: [...(w.labels || [])] };
  if (task === 'vision_qa') return w.mode === 'description' ? { description: w.description || '', question: '', answer: '' }
    : { question: w.question || '', answer: w.answer || '', description: '' };
  // A file is named only when one was uploaded here: the label's saved photo wanted or depth map is kept by leaving
  // its key out (items.photo_extras keeps the current file when only the instruction changes).
  if (task === 'image_edit') return { instruction: w.instruction || '', ...(w.editOutput ? { edit_output: w.editOutput } : {}) };
  if (task === 'depth') return w.depth ? { depth: w.depth } : {};
  return {};
}
// The panel's state from what the label holds: the editor's ``extras`` (labels, qa, description, edit {instruction,
// output {width, height, url}}, depth {width, height, url}); the files are shown from their links.
const savedFile = file => (file && typeof file === 'object' ? { width: file.width, height: file.height, url: typeof file.url === 'string' ? file.url : '' } : null);
export function wholeOf(extras) {
  const d = extras || {};
  return { labels: [...(d.labels || [])], mode: d.description ? 'description' : 'qa', question: d.qa?.question || '',
    answer: d.qa?.answer || '', description: d.description || '', instruction: d.edit?.instruction || '', editOutput: '',
    editSaved: savedFile(d.edit?.output), depth: '', depthSaved: savedFile(d.depth) };
}
export function wholeMissing(task, whole) {
  const w = whole || {};
  if (task === 'classify') return w.labels?.length ? '' : 'Choose a label for the photo.';
  if (task === 'vision_qa') return w.mode === 'description' ? (String(w.description || '').trim() ? '' : 'Write the description.')
    : !String(w.question || '').trim() || !String(w.answer || '').trim() ? 'Write the question and its answer, both.' : '';
  if (task === 'image_edit') return !w.editOutput && !w.editSaved ? 'Upload the photo wanted.' : !String(w.instruction || '').trim() ? 'Write the instruction.' : '';
  if (task === 'depth') return w.depth || w.depthSaved ? '' : 'Upload the depth map: a 16-bit greyscale PNG of the same size.';
  return '';
}

// ── Keypoints (a box and its class's named points; COCO's x, y, v: 0 not marked, 1 hidden, 2 seen) ────────────────
export const VISIBILITY = [{ value: 2, label: 'Seen' }, { value: 1, label: 'Hidden behind something' }, { value: 0, label: 'Not marked' }];
export const emptyKeypoints = names => (names || []).map(() => [0, 0, 0]);
// The box of four corners as [x, y, width, height].
export function boxOf(points) {
  const xs = points.map(p => p[0]); const ys = points.map(p => p[1]);
  const x = Math.min(...xs); const y = Math.min(...ys);
  return [x, y, Math.max(...xs) - x, Math.max(...ys) - y];
}
// The class's skeleton lines (1-based point numbers) that join two marked points, as pairs of points.
export function skeletonLines(keypoints, skeleton) {
  return (skeleton || []).map(([a, b]) => [keypoints?.[a - 1], keypoints?.[b - 1]])
    .filter(([p, q]) => p && q && p[2] > 0 && q[2] > 0);
}
// A class's points and lines as the Classes page edits them: one point name a line; lines as "1-2, 2-3".
export function parsePoints(text) {
  return String(text || '').split('\n').map(s => s.trim()).filter(Boolean);
}
export function parseLines(text, count) {
  const lines = []; const bad = [];
  for (const part of String(text || '').split(/[,;\n]+/).map(s => s.trim()).filter(Boolean)) {
    const m = part.match(/^(\d+)\s*[-–]\s*(\d+)$/);
    const a = m && Number(m[1]); const b = m && Number(m[2]);
    if (!m || a === b || a < 1 || b < 1 || a > count || b > count) bad.push(part); else lines.push([a, b]);
  }
  return { lines, error: bad.length ? `“${bad[0]}” is not a line: write two different point numbers, 1 to ${count}, such as 1-2.` : '' };
}
export const linesText = skeleton => (skeleton || []).map(([a, b]) => `${a}-${b}`).join(', ');

// ── Imports ───────────────────────────────────────────────────────────────────────────────────────────────────
// What an import's answer says (item_imports._summary): items added, already here, refused, and the labels made.
export function importWords(summary) {
  const s = summary || {}; const made = s.made || {};
  const parts = [`${s.items || 0} added`];
  if (s.already) parts.push(`${s.already} already here`);
  if (s.rejected) parts.push(`${s.rejected} refused`);
  const labelled = [['approved', 'approved'], ['to_approve', 'to approve'], ['to_fix', 'to fix'], ['kept', 'kept as they were']]
    .filter(([key]) => made[key]).map(([key, words]) => `${made[key]} ${words}`);
  return `${parts.join(', ')}.${labelled.length ? ` Labels: ${labelled.join(', ')}.` : ''}`;
}
// The rows of an import's answer that need the person's eye: refused, or a label to fix, with why.
export const importProblems = results => (results || []).filter(r => r.state === 'rejected' || r.label === 'to_fix' || r.label === 'refused')
  .map(r => ({ name: r.name, why: r.detail || r.label_detail || 'refused' }));
