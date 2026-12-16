// The Train tab of a Search and similarity, Tabular prediction or Time-series forecasting project (backend
// example_runs.py, training() ``examples``) and of a Picture and text project (llm/runs.py, training() ``vision``):
// what each kind offers in words, the settings a person may set over the trainer's own, and the body a start sends
// (app_api.run_start routes it by the project's task: _example_start, _vision_start). Pure data and functions, so the
// form and the tests read one list. The server checks every value again; these only save a call it would refuse.

// What each kind's form says (backend families.TASKS; example_runs.base_refusal: a search model trains from a
// sentence-transformers model, a forecast from a Chronos-Bolt forecaster; a tabular model has no base and a CPU trains
// it; a picture and text run is a LoRA of a chat model that reads photos, llm/runs.vision_offer).
export const KIND_WORDS = {
  embeddings: {
    title: 'Train a search and similarity model',
    about: 'Trains a sentence-transformers model your workspace added on this project’s pairs (a text and the text that matches it), so a search finds the right one.',
    base: 'Base model', noBase: 'No open model is added to this workspace yet. Add a sentence-transformers model on Open models, then train it here.',
  },
  tabular: {
    title: 'Train a tabular prediction model',
    about: 'Trains a gradient-boosted tree model (XGBoost or LightGBM) on this project’s table, to predict the column you chose. It needs no base model and trains on a CPU.',
    base: '', noBase: '',
  },
  forecast: {
    title: 'Train a forecasting model',
    about: 'Trains a Chronos-Bolt forecaster your workspace added on this project’s series, to forecast their next values.',
    base: 'Base model', noBase: 'No open model is added to this workspace yet. Add a Chronos-Bolt forecaster on Open models, then train it here.',
  },
  // A detect, segment, keypoints or classify project's YOLO run (yolo_runs.py, training() ``yolo``): Ultralytics'
  // own trainer, sealed on one of the workspace's own machines only (its base model's weights are a Python pickle).
  yolo: {
    title: 'Train a YOLO model',
    about: 'Trains a YOLO model with Ultralytics on this project’s labels, from AADML’s YOLO catalogue, a YOLO model your workspace added, or one you trained. It trains on one of your own machines, sealed: its base model’s file is a Python pickle, opened only in a closed container there with no network. Every licence trains; the licence is shown as information.',
    base: 'Base model', noBase: 'No YOLO model of this project’s task is offered. Add one on Open models, then train it here.',
  },
  vision_qa: {
    title: 'Train a picture and text model',
    about: 'A LoRA teaches a chat model of your workspace that reads photos to answer this project’s questions about a photo, or to describe it.',
    base: 'Chat model that reads photos', noBase: 'No chat model that reads photos is added to this workspace yet. Add one on Open models, then train it here.',
  },
};
export const kindWords = task => KIND_WORDS[task] || null;

// What a person may set over the trainer's own values, with the ranges the server checks (example_runs.KINDS settings;
// llm/runs.VISION_OVERRIDABLE). A field left blank is the trainer's own. ``lora.rank`` and the like go into
// ``settings.lora``. [name, label, lowest, highest, whole number] or { name, label, choices }.
const SEED = ['seed', 'Seed', 0, 2147483647, true];
const KIND_FIELDS = {
  embeddings: [
    ['epochs', 'Epochs', 1, 1000, true], ['learning_rate', 'Learning rate', 1e-8, 1, false],
    ['batch_size', 'Batch size', 2, 4096, true], ['max_seq_length', 'Longest text (tokens)', 8, 8192, true],
    ['warmup_ratio', 'Warm-up share of the steps', 0, 0.5, false], ['weight_decay', 'Weight decay', 0, 1, false], SEED,
  ],
  tabular: [
    { name: 'library', label: 'Library', choices: [['xgboost', 'XGBoost'], ['lightgbm', 'LightGBM']] },
    ['rounds', 'Boosting rounds', 1, 100000, true],
    ['early_stopping_rounds', 'Stop after this many rounds with no gain', 0, 100000, true],
    ['learning_rate', 'Learning rate', 1e-4, 1, false], ['max_depth', 'Deepest tree', 1, 64, true],
    ['num_leaves', 'Leaves of a tree (LightGBM)', 2, 131072, true], ['subsample', 'Share of rows a tree sees', 0.1, 1, false],
    ['colsample', 'Share of columns a tree sees', 0.1, 1, false], SEED,
  ],
  forecast: [
    ['epochs', 'Epochs', 1, 1000, true], ['learning_rate', 'Learning rate', 1e-8, 1, false],
    ['batch_size', 'Batch size', 1, 4096, true], ['context_length', 'Past values it reads (context length)', 0, 16384, true],
    ['warmup_ratio', 'Warm-up share of the steps', 0, 0.5, false], ['weight_decay', 'Weight decay', 0, 1, false], SEED,
  ],
  // yolo_runs.SETTINGS (ml/yolo_train/config.py checks them again).
  yolo: [
    ['epochs', 'Epochs', 1, 3000, true], ['imgsz', 'Photo size (px)', 32, 4096, true], ['batch', 'Batch size', 1, 1024, true],
    ['lr0', 'Learning rate', 1e-6, 1, false], ['patience', 'Stop after this many epochs with no gain', 0, 3000, true],
    ['fliplr', 'Left-right flip chance', 0, 1, false], ['mosaic', 'Mosaic chance', 0, 1, false],
    { name: 'optimizer', label: 'Optimizer', choices: ['auto', 'SGD', 'Adam', 'AdamW', 'Adamax', 'NAdam', 'RAdam', 'RMSprop', 'MuSGD'].map(v => [v, v === 'auto' ? 'Ultralytics chooses' : v]) },
    { name: 'device', label: 'Device', choices: [['auto', 'The GPU when there is one'], ['cuda', 'The GPU'], ['cpu', 'The CPU']] },
    { name: 'amp', label: 'Mixed precision', choices: [['auto', 'When the GPU supports it'], ['on', 'On'], ['off', 'Off']] },
    ['workers', 'Data loader workers', 0, 32, true], SEED,
  ],
  vision_qa: [
    ['epochs', 'Epochs', 1, 100, true], ['learning_rate', 'Learning rate', 1e-7, 1, false],
    ['batch_size', 'Batch size', 1, 64, true], ['grad_accum_steps', 'Gradient accumulation steps', 1, 256, true],
    ['max_length', 'Longest example (tokens)', 32, 32768, true], ['lora.rank', 'LoRA rank', 1, 256, true],
    ['lora.alpha', 'LoRA alpha', 1, 1024, true], ['lora.dropout', 'LoRA dropout', 0, 0.9, false], SEED,
  ],
};
const asField = f => (Array.isArray(f) ? { name: f[0], label: f[1], min: f[2], max: f[3], whole: f[4] } : f);

// The fields of ``task`` the server says may be set (``settable``; ``lora`` stands for its three): it is the authority
// on the names, this list only words them.
export function kindFields(task, settable = []) {
  const allowed = new Set(settable || []);
  return (KIND_FIELDS[task] || []).map(asField).filter(f => allowed.has(f.name.split('.')[0]));
}
export const kindForm = fields => Object.fromEntries(fields.map(f => [f.name, '']));

// The ``settings`` a start sends: each field given, checked. { settings } | { error, field }.
export function kindSettingsBody(form, fields) {
  const settings = {};
  for (const f of fields) {
    const raw = String(form?.[f.name] ?? '').trim();
    if (raw === '') continue;
    let value;
    if (f.choices) {
      if (!f.choices.some(([v]) => v === raw)) return { error: `${f.label} is one of ${f.choices.map(([, w]) => w).join(' or ')}.`, field: f.name };
      value = raw;
    } else {
      value = Number(raw);
      if (!Number.isFinite(value) || value < f.min || value > f.max || (f.whole && !Number.isInteger(value))) {
        return { error: `${f.label} is ${f.whole ? 'a whole number' : 'a number'} from ${f.min} to ${f.max}, or blank for the trainer’s own.`, field: f.name };
      }
    }
    const [top, inner] = f.name.split('.');
    if (inner) settings[top] = { ...(settings[top] || {}), [inner]: value };
    else settings[top] = value;
  }
  return { settings };
}

// The settings in words for the review: "Epochs 3, Learning rate 0.0002", or the trainer's own for every one.
export function kindSettingsWords(settings, fields) {
  const said = fields.map(f => {
    const [top, inner] = f.name.split('.');
    const value = inner ? settings?.[top]?.[inner] : settings?.[top];
    if (value === undefined) return '';
    return `${f.label} ${f.choices ? f.choices.find(([v]) => v === value)?.[1] || value : value}`;
  }).filter(Boolean);
  return said.length ? said.join(', ') : 'The trainer’s own for every setting';
}

// A version as the form lists it: "First pairs · v3 · 120 for training, 30 for validation".
export function kindVersionLabel(version) {
  const counts = version?.split_counts || {};
  const parts = [['train', 'for training'], ['val', 'for validation']]
    .filter(([key]) => Number(counts[key]) > 0).map(([key, words]) => `${counts[key]} ${words}`);
  return `${version?.title ? `${version.title} · ` : ''}${version?.name || ''}${parts.length ? ` · ${parts.join(', ')}` : ''}`;
}

// A base model as the form lists it: its repository, size and GPU memory (estimated), and why it cannot be trained now.
export function kindBaseLine(base) {
  if (!base) return '';
  const parts = [];
  const size = Number(base.parameters);
  if (size > 0) parts.push(size >= 1e9 ? `${(size / 1e9).toFixed(1)}B parameters` : `${(size / 1e6).toFixed(size < 1e7 ? 1 : 0)}M parameters`);
  if (base.need_gb_train) parts.push(`about ${base.need_gb_train} GB of GPU memory to train${base.estimated ? ' (estimated)' : ''}`);
  const line = parts.join(' · ');
  return base.trainable ? line : `${line ? `${line}. ` : ''}${base.why_not || 'It cannot be trained now.'}`;
}

// The query of runs/machines/ for such a run: its version and base, and the settings its GPU memory follows
// (``settings`` JSON, as app_api._machines_asked reads it) when any is set.
export function kindMachinesQuery({ version, model, settings, yolo } = {}) {
  const pairs = { version, model, ...(yolo ? { yolo: '1' } : {}), ...(settings && Object.keys(settings).length ? { settings: JSON.stringify(settings) } : {}) };
  return Object.fromEntries(Object.entries(pairs).filter(([, v]) => v !== '' && v !== null && v !== undefined));
}
