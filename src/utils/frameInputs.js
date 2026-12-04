// The Inputs of the trigger "Each camera frame" (ADM-1448 Phase 4; backend agent/services/workflow_graph/frame_inputs.py).
// A frame workflow may declare named values on its trigger (`data.inputs`: [{ name, type, default }]), such as the
// classes to find, a prompt or a threshold. Whoever runs the frames sets them: the builder's run panel (Parameters), a
// stream when it starts and a batch (Training Data). Each step reads one as {{trigger.inputs.<name>}}.
//
// ONE copy of the rules, shared by the builder (src/) and Training Data (training-data/src, by a relative import), so it
// imports nothing. The server checks again and says why it refuses (field `inputs`); these rules only spare a round trip.

export const INPUT_TYPES = ['text', 'number', 'boolean', 'list'];
export const INPUT_TYPE_LABELS = { text: 'Text', number: 'Number', boolean: 'Yes or no', list: 'List' };
export const INPUT_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;
export const MAX_INPUTS = 20;
export const MAX_TEXT = 2000;
export const FRAME_TRIGGER_TYPE = 'trigger.frame';

/** The raw Inputs rows of the graph's frame trigger (nodes as the builder or the server holds them). */
export function frameInputRows(nodes) {
  const trigger = (nodes || []).find((n) => n?.type === FRAME_TRIGGER_TYPE);
  const rows = trigger?.data?.inputs;
  return Array.isArray(rows) ? rows : [];
}

function numberOf(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  const text = String(value ?? '').trim();
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : NaN;
}

function listOf(value) {
  if (Array.isArray(value)) return value.map((v) => String(v ?? '').trim()).filter(Boolean);
  return String(value ?? '').split(',').map((v) => v.trim()).filter(Boolean);
}

function boolOf(value) {
  if (typeof value === 'boolean') return value;
  const text = String(value ?? '').trim().toLowerCase();
  if (['true', '1', 'yes'].includes(text)) return true;
  if (['false', '0', 'no', ''].includes(text)) return false;
  return null;
}

/**
 * `value` as an input of `type`: { value } or { error } (the words the server uses). A number left empty is null (the
 * input is empty unless it is set), as the server reads it.
 */
export function typedInput(type, value, name = 'This input') {
  if (type === 'number') {
    const n = numberOf(value);
    if (Number.isNaN(n)) return { error: `${name} is a number.` };
    return { value: n };
  }
  if (type === 'boolean') {
    const b = boolOf(value);
    return b === null ? { error: `${name} is yes or no.` } : { value: b };
  }
  if (type === 'list') {
    const items = listOf(value);
    return items.join(', ').length > MAX_TEXT ? { error: `${name} is at most ${MAX_TEXT} characters.` } : { value: items };
  }
  const text = value == null ? '' : String(value);
  return text.length > MAX_TEXT ? { error: `${name} is at most ${MAX_TEXT} characters.` } : { value: text };
}

/** The declared inputs, cleaned as the server's `declared` does: valid rows only, [{ name, type, default }]. */
export function cleanInputs(rows) {
  const out = [];
  const seen = new Set();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || typeof row !== 'object') continue;
    const name = String(row.name ?? '').trim();
    const type = String(row.type || 'text').trim().toLowerCase();
    if (!INPUT_NAME.test(name) || !INPUT_TYPES.includes(type) || seen.has(name)) continue;
    const typed = typedInput(type, row.default, name);
    if (typed.error) continue;
    seen.add(name);
    out.push({ name, type, default: typed.value });
  }
  return out;
}

/**
 * The editor's problems, as the server's compile names them: { list: '' | words, rows: { [index]: { name?, default? } } }.
 */
export function inputRowProblems(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const out = { list: list.length > MAX_INPUTS ? `A frame workflow has at most ${MAX_INPUTS} inputs.` : '', rows: {} };
  const seen = new Set();
  list.forEach((row, i) => {
    const name = String(row?.name ?? '').trim();
    const problems = {};
    if (!INPUT_NAME.test(name)) problems.name = 'A name is a letter or _ then letters, digits or _ (at most 40).';
    else if (seen.has(name)) problems.name = `The input ${name} is named twice.`;
    seen.add(name);
    const type = String(row?.type || 'text').toLowerCase();
    if (!INPUT_TYPES.includes(type)) problems.type = `The type is one of: ${INPUT_TYPES.join(', ')}.`;
    else {
      const typed = typedInput(type, row?.default, 'The default');
      if (typed.error) problems.default = typed.error;
    }
    if (Object.keys(problems).length) out.rows[i] = problems;
  });
  return out;
}

/** A row as the editor shows it (a list default as its comma text, a number as its text). */
export function editableRow(row) {
  const type = INPUT_TYPES.includes(row?.type) ? row.type : 'text';
  let value = row?.default;
  if (type === 'list') value = listOf(value).join(', ');
  else if (type === 'boolean') value = boolOf(value) === true;
  else value = value == null ? '' : String(value);
  return { name: String(row?.name ?? ''), type, default: value };
}

/** The form's first values: each input's default, as a field holds it. */
export function inputFormValues(inputs) {
  const out = {};
  for (const input of inputs || []) out[input.name] = editableRow(input).default;
  return out;
}

/**
 * What is sent as `inputs`: { ok: true, inputs: { name: typed value } } or { ok: false, errors: { name: words } }. Only
 * the declared names are sent (the server refuses an unknown one).
 */
export function inputsPayload(inputs, values) {
  const out = {};
  const errors = {};
  for (const input of inputs || []) {
    const raw = values && Object.prototype.hasOwnProperty.call(values, input.name) ? values[input.name] : input.default;
    const typed = typedInput(input.type, raw, input.name);
    if (typed.error) errors[input.name] = typed.error;
    else out[input.name] = typed.value;
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, inputs: out };
}
