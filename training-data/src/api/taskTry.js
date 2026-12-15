// Try forms and answers of the tasks served for every kind of project (ALL_KINDS_TRAINING_PLAN.md P4; backend
// platform_api.FORM_PAYLOAD_NOTES, ml/hf_serve answers): what each form sends and how each answer is read. Pure
// functions: the Try panel (TaskTry.vue, PipelineResult.vue) and the tests read the same rules. An answer is the
// model server's, so it is untrusted: only these fields are read, each checked.

const finite = value => typeof value === 'number' && Number.isFinite(value);
// The forms a task Try of its own handles (open_models.HF_TASK_FORMS, and SEALED_FORMS: a sealed torch module's
// ``tensor``), and the photo-prompted tasks it handles.
export const TASK_TRY_FORMS = ['text', 'video', 'table', 'series', 'audio', 'speech', 'tensor', 'yolo'];
export const takesTaskTry = (form, task) => TASK_TRY_FORMS.includes(form) || (form === 'photo-prompted' && task === 'keypoint-detection');
export const VIDEO_TYPES = 'video/mp4,video/quicktime,video/webm,video/x-matroska,video/x-msvideo';
// The largest file the Try call takes (platform_servers.HF_CALL_BYTES).
export const TRY_MAX_MB = 24;
// A recording to try (the ``audio`` form: speech recognition answers its words, sound classification its labels).
export const AUDIO_TYPES = 'audio/wav,audio/x-wav,audio/mpeg,audio/mp3,audio/flac,audio/ogg,audio/webm,audio/mp4,audio/x-m4a';
// What a model heard in a recording: speech recognition's words, ``{text}`` or a plain string; '' when it said nothing.
export function heardOf(output) {
  if (typeof output === 'string') return output.trim();
  return typeof output?.text === 'string' ? output.text.trim() : '';
}
// The audio a voice model made (the ``speech`` form: ``{audio: base64, content_type}``) as an address an <audio> plays;
// '' for anything else. Only base64 and an audio/* type are taken from the server's answer.
export function madeAudioOf(output) {
  const audio = output?.audio;
  if (typeof audio !== 'string' || !audio || !/^[A-Za-z0-9+/]+={0,2}$/.test(audio)) return '';
  const type = /^audio\/[a-z0-9.+-]+$/i.test(String(output.content_type || '')) ? output.content_type : 'audio/wav';
  return `data:${type};base64,${audio}`;
}

// ── a table: rows typed, or a CSV pasted (header row) -> {rows: [{column: value}]} ──
// A number-looking value is sent as a number, an empty cell as null (missing), anything else as text.
function cell(raw) {
  const text = String(raw ?? '').trim();
  if (text === '') return null;
  return /^-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(text) ? Number(text) : text;
}
function splitCsvLine(line) {
  const out = []; let value = ''; let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) { if (ch === '"' && line[i + 1] === '"') { value += '"'; i += 1; } else if (ch === '"') quoted = false; else value += ch; }
    else if (ch === '"') quoted = true; else if (ch === ',') { out.push(value); value = ''; } else value += ch;
  }
  out.push(value);
  return out;
}
export function tableRows(text) {
  const source = String(text || '').trim();
  if (!source) return { error: 'Paste a CSV with a header row, or rows as JSON.' };
  if (source.startsWith('[')) {
    try {
      const rows = JSON.parse(source);
      if (!Array.isArray(rows) || !rows.length || rows.some(r => !r || typeof r !== 'object' || Array.isArray(r))) return { error: 'The JSON is a list of rows, each an object of columns.' };
      return { rows };
    } catch { return { error: 'The JSON could not be read.' }; }
  }
  const lines = source.split(/\r?\n/).filter(l => l.trim());
  const header = splitCsvLine(lines[0]).map(h => h.trim());
  if (header.some(h => !h) || new Set(header).size !== header.length) return { error: 'The first line names every column, each once.' };
  if (lines.length < 2) return { error: 'Add at least one row under the header.' };
  const rows = [];
  for (let n = 1; n < lines.length; n += 1) {
    const values = splitCsvLine(lines[n]);
    if (values.length !== header.length) return { error: `Line ${n + 1} has ${values.length} values; the header names ${header.length} columns.` };
    rows.push(Object.fromEntries(header.map((h, i) => [h, cell(values[i])])));
  }
  return { rows };
}
// One prediction a row: {label, scores} or {value}.
export function tableAnswers(output) {
  return (Array.isArray(output) ? output : []).map(row => {
    if (row && finite(row.value)) return { value: row.value };
    if (row && typeof row.label === 'string') {
      const scores = Object.entries(row.scores && typeof row.scores === 'object' ? row.scores : {}).filter(([, s]) => finite(s)).sort((a, b) => b[1] - a[1]);
      return { label: row.label, scores };
    }
    return { other: true };
  });
}

// ── a tensor (a sealed torch module, ADM-1533 Phase 3): nested lists of numbers as JSON -> {inputs, dtype} ──
// The server's own limits (ml/sealed_serve/models.py): at most a million numbers, nested at most 8 deep.
export const TENSOR_DTYPES = ['float32', 'float64', 'int64'];
export const TENSOR_MAX_NUMBERS = 1_000_000;
function tensorCount(value, depth) {
  if (depth > 8) return { error: 'The tensor is nested deeper than 8 lists.' };
  if (Array.isArray(value)) {
    let count = 0;
    for (const item of value) { const inner = tensorCount(item, depth + 1); if (inner.error) return inner; count += inner.count; }
    return { count };
  }
  return finite(value) ? { count: 1 } : { error: 'The tensor holds numbers only, each finite.' };
}
export function tensorBody(text, dtype = 'float32') {
  const source = String(text || '').trim();
  if (!source) return { error: 'Write the tensor as nested lists of numbers, such as [[0.1, 0.2, 0.3]].', field: 'inputs' };
  let inputs;
  try { inputs = JSON.parse(source); } catch { return { error: 'The tensor could not be read: write it as JSON lists.', field: 'inputs' }; }
  const counted = tensorCount(inputs, 0);
  if (counted.error) return { error: counted.error, field: 'inputs' };
  if (counted.count < 1 || counted.count > TENSOR_MAX_NUMBERS) return { error: `The tensor holds 1 to ${TENSOR_MAX_NUMBERS.toLocaleString('en')} numbers.`, field: 'inputs' };
  if (!TENSOR_DTYPES.includes(dtype)) return { error: `The type is one of ${TENSOR_DTYPES.join(', ')}.`, field: 'dtype' };
  return { body: { inputs, dtype } };
}
// What a torch module answered: each tensor as {shape, values} (a list or a record of them too), read field by field.
// [] when it answered nothing that is a tensor.
export function tensorAnswers(output, name = 'output') {
  if (output && !Array.isArray(output) && typeof output === 'object' && Array.isArray(output.shape) && Array.isArray(output.values)) {
    const shape = output.shape.filter(n => Number.isInteger(n) && n >= 0);
    if (shape.length !== output.shape.length) return [];
    return [{ name, shape, values: output.values.map(v => (finite(v) ? v : null)) }];
  }
  if (Array.isArray(output)) return output.flatMap((item, i) => tensorAnswers(item, `${name}[${i}]`));
  if (output && typeof output === 'object') return Object.entries(output).flatMap(([k, v]) => tensorAnswers(v, `${name}.${k}`));
  return [];
}

// ── a YOLO model (sealed on the person's machine, YOLO_ALL_MODELS_PLAN.md step 1): a photo -> {image, classes, threshold} ──
// The server's own limits (ml/sealed_serve/yolo.py): at most 100 names of at most 60 characters, a confidence of 0.01
// to 0.99. Both are optional: a YOLOE or YOLO-World model finds what it is told, another keeps only those of its classes.
export const YOLO_NAMES_MAX = 100;
export const YOLO_NAME_MAX = 60;
export function yoloBody({ image = '', words = '', threshold = '' } = {}) {
  if (!image) return { error: 'Choose a photo.', field: 'image' };
  const body = { image };
  const names = [];
  for (const item of String(words || '').split(',')) {
    const name = item.split(/\s+/).filter(Boolean).join(' ');
    if (name && !names.some(n => n.toLowerCase() === name.toLowerCase())) names.push(name);
  }
  if (names.some(n => n.length > YOLO_NAME_MAX)) return { error: `A name is longer than ${YOLO_NAME_MAX} characters.`, field: 'classes' };
  if (names.length > YOLO_NAMES_MAX) return { error: `Name at most ${YOLO_NAMES_MAX} things, separated by commas.`, field: 'classes' };
  if (names.length) body.classes = names;
  if (String(threshold).trim() !== '') {
    const value = Number(threshold);
    if (!Number.isFinite(value) || value < 0.01 || value > 0.99) return { error: 'The confidence is from 1% to 99%.', field: 'threshold' };
    body.threshold = value;
  }
  return { body };
}
const fraction = v => finite(v) && v >= 0 && v <= 1;
const png = value => (typeof value?.png === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(value.png) ? `data:image/png;base64,${value.png}` : '');
// What a YOLO model answered, in the photo's pixels (``width`` x ``height``): each object with its box, its outline
// (a segment or rotated-box model) and its points (a pose model), most likely first; a classify model's labels, a
// semantic model's classes with their share of the photo; a depth model's map as a picture with its range. Every field
// is read and checked one by one: the answer is the model server's.
export function yoloAnswer(output, width = 1, height = 1) {
  const at = ([x, y]) => [Math.round(x * width * 10) / 10, Math.round(y * height * 10) / 10];
  const objects = (Array.isArray(output?.objects) ? output.objects : []).flatMap(item => {
    const box = Array.isArray(item?.box) && item.box.length === 4 && item.box.every(fraction) ? item.box : null;
    if (!box) return [];
    const outline = Array.isArray(item.polygon) && item.polygon.length >= 3 && item.polygon.every(p => Array.isArray(p) && p.length === 2 && p.every(fraction))
      ? item.polygon.map(at) : null;
    const points = (Array.isArray(item.keypoints) ? item.keypoints : [])
      .filter(p => Array.isArray(p) && p.length >= 2 && fraction(p[0]) && fraction(p[1]) && (p[2] === null || p[2] === undefined || (finite(p[2]) && p[2] >= 0.5)))
      .map(p => at(p));
    return [{ label: typeof item.class === 'string' ? item.class : 'Object', score: finite(item.score) ? item.score : null,
      box: [...at([box[0], box[1]]), ...at([box[2], box[3]])], outline, points }];
  }).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const labels = scoredLabels(output?.labels);
  const depth = output?.depth && finite(output.depth.min) && finite(output.depth.max) && png(output.depth)
    ? { url: png(output.depth), min: output.depth.min, max: output.depth.max } : null;
  return { task: typeof output?.task === 'string' ? output.task : '', objects, labels, depth };
}

// ── a series: values in time order -> {series: [{item_id, values}], horizon, quantiles} ──
export function seriesBody({ itemId = '', values = '', horizon = '', quantiles = '' } = {}) {
  const parts = String(values).split(/[\s,;]+/).filter(Boolean);
  const numbers = parts.map(Number);
  if (numbers.length < 2) return { error: 'Give at least two values, in time order, separated by commas or spaces.', field: 'values' };
  const bad = parts.find((p, i) => !Number.isFinite(numbers[i]));
  if (bad !== undefined) return { error: `“${bad}” is not a number.`, field: 'values' };
  const body = { series: [{ item_id: String(itemId).trim() || 'series-1', values: numbers }] };
  if (String(horizon).trim() !== '') {
    const h = Number(horizon);
    if (!Number.isInteger(h) || h < 1) return { error: 'Steps ahead is a whole number, 1 or more.', field: 'horizon' };
    body.horizon = h;
  }
  if (String(quantiles).trim()) {
    const q = String(quantiles).split(/[\s,;]+/).filter(Boolean).map(Number);
    if (q.some(v => !Number.isFinite(v) || v <= 0 || v >= 1)) return { error: 'Each quantile is a number between 0 and 1, such as 0.1, 0.5, 0.9.', field: 'quantiles' };
    body.quantiles = q;
  }
  return { body };
}
// The chart of one forecast: the history, the mean ahead, and the widest quantile band (lowest to highest level).
export function forecastChart(history, answer) {
  const mean = Array.isArray(answer?.mean) ? answer.mean.filter(finite) : [];
  const levels = Object.entries(answer?.quantiles && typeof answer.quantiles === 'object' ? answer.quantiles : {})
    .map(([q, v]) => [Number(q), Array.isArray(v) ? v : []]).filter(([q, v]) => Number.isFinite(q) && v.length === mean.length && v.every(finite))
    .sort((a, b) => a[0] - b[0]);
  const band = levels.length >= 2 ? { low: levels[0], high: levels[levels.length - 1] } : null;
  const all = [...history, ...mean, ...(band ? [...band.low[1], ...band.high[1]] : [])];
  const min = Math.min(...all); const max = Math.max(...all);
  return { history, mean, band, levels, min, max: max === min ? min + 1 : max, steps: history.length + mean.length };
}

// ── video and labels: every action with its score, best first ──
export function scoredLabels(output) {
  return (Array.isArray(output) ? output : []).filter(o => o && typeof o.label === 'string' && finite(o.score))
    .map(o => ({ label: o.label, score: o.score })).sort((a, b) => b.score - a.score);
}

// ── things found in a text (token-classification): {entity_group | entity, score, start, end} ──
export function entitySpans(text, output) {
  const list = Array.isArray(output) && Array.isArray(output[0]) ? output[0] : output;
  const spans = [];
  for (const e of Array.isArray(list) ? list : []) {
    if (!e || !Number.isInteger(e.start) || !Number.isInteger(e.end) || e.end <= e.start || e.end > text.length) continue;
    const label = String(e.entity_group || e.entity || '').replace(/^[BI]-/, '');
    if (spans.some(s => e.start < s.end && s.start < e.end)) continue;      // a piece already shown keeps its place
    spans.push({ start: e.start, end: e.end, label, score: finite(e.score) ? e.score : null });
  }
  return spans.sort((a, b) => a.start - b.start);
}

// ── keypoints: {objects: [{box: [x1, y1, x2, y2], label, score, keypoints: [{name, x, y, score}]}], skeleton: [[i, j]]} ──
export function keypointAnswer(output) {
  const objects = (Array.isArray(output?.objects) ? output.objects : []).filter(o => Array.isArray(o?.box) && o.box.length === 4 && o.box.every(finite))
    .map(o => ({ box: o.box, label: typeof o.label === 'string' ? o.label : '', score: finite(o.score) ? o.score : null,
      points: (Array.isArray(o.keypoints) ? o.keypoints : []).filter(p => p && finite(p.x) && finite(p.y)).map(p => ({ name: String(p.name || ''), x: p.x, y: p.y, score: finite(p.score) ? p.score : null })) }));
  const skeleton = (Array.isArray(output?.skeleton) ? output.skeleton : []).filter(l => Array.isArray(l) && l.length === 2 && l.every(Number.isInteger));
  return { objects, skeleton };
}
// The boxes drawn on the photo, in its pixels [x1, y1, x2, y2], from two corners in any order.
export function boxFrom(a, b) {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])].map(v => Math.round(v));
}

// ── depth: {depth: a 16-bit greyscale PNG as base64, min, max, width, height} ──
export function depthAnswer(output) {
  if (!output || typeof output.depth !== 'string' || !/^[A-Za-z0-9+/=]+$/.test(output.depth)) return null;
  return { png: `data:image/png;base64,${output.depth}`, min: finite(output.min) ? output.min : 0, max: finite(output.max) ? output.max : 0,
    width: Number(output.width) || 0, height: Number(output.height) || 0 };
}
// A perceptually ordered colour map (viridis stops): the map's lowest value (0) yellow to its highest (1) deep purple.
// The legend says the two ends in the model's own units, which for most depth models are relative. Returns [r, g, b].
const STOPS = [[0, [253, 231, 37]], [0.25, [94, 201, 98]], [0.5, [33, 145, 140]], [0.75, [59, 82, 139]], [1, [68, 1, 84]]];
export function depthColour(t) {
  const x = Math.max(0, Math.min(1, Number(t) || 0));
  for (let i = 1; i < STOPS.length; i += 1) {
    const [p, a] = STOPS[i - 1]; const [q, b] = STOPS[i];
    if (x <= q) { const f = (x - p) / (q - p); return a.map((v, k) => Math.round(v + (b[k] - v) * f)); }
  }
  return STOPS[STOPS.length - 1][1];
}
export const DEPTH_GRADIENT = `linear-gradient(90deg, ${STOPS.map(([p, c]) => `rgb(${c.join(',')}) ${p * 100}%`).join(', ')})`;
// A value of the map from its pixel (0..65535, or 0..255 as a browser reads a 16-bit PNG).
export const depthValue = (pixel, depth, top = 255) => depth.min + (pixel / top) * (depth.max - depth.min);
