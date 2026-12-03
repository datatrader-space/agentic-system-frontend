// The project's Models page (backend: training_models_data/app_api.py — models/, models/<n>/<action>/,
// models/<n>/evaluate/, models/usage/). The rules are the old pages': registry, approvals, evaluations, usage.
import { apiFetch } from './client.js';

const enc = encodeURIComponent;
const base = ref => `/training-data/app/projects/${enc(ref)}/models`;

// These answers look at stored files and the job runtime, so they get longer than a page request; "check" reads every
// stored file back and hashes it, longer still.
const SLOW = 60000;
export const modelsApi = {
  load: ref => apiFetch(`${base(ref)}/`, { timeoutMs: SLOW }),
  act: (ref, number, action, body = {}) => apiFetch(`${base(ref)}/${enc(number)}/${action}/`, { method: 'POST', body, timeoutMs: action === 'check' ? 2 * SLOW : SLOW }),
  evaluateForm: (ref, number) => apiFetch(`${base(ref)}/${enc(number)}/evaluate/`, { timeoutMs: SLOW }),
  evaluate: (ref, number, body) => apiFetch(`${base(ref)}/${enc(number)}/evaluate/`, { method: 'POST', body, timeoutMs: SLOW }),
  usage: (ref, days) => apiFetch(`${base(ref)}/usage/?days=${enc(days)}`, { timeoutMs: SLOW }),
};

// A vision model's evaluations (backend: app_api.py evaluations/, evaluations/<n>/, evaluations/<n>/(cancel|retry)/).
// Opening one follows it at the provider while it is unfinished, so its answer gets the same longer wait as the page's.
const project = ref => `/training-data/app/projects/${enc(ref)}`;
export const evaluationsApi = {
  // Newest first, 50 a page: ``before`` is the last number shown, for the next page.
  list: (ref, { model, before } = {}, opts) => {
    const q = new URLSearchParams(Object.entries({ model, before }).filter(([, v]) => v !== '' && v != null)).toString();
    return apiFetch(`${project(ref)}/evaluations/${q ? `?${q}` : ''}`, { timeoutMs: SLOW, ...opts });
  },
  get: (ref, number, opts) => apiFetch(`${project(ref)}/evaluations/${enc(number)}/`, { timeoutMs: SLOW, ...opts }),
  cancel: (ref, number, opts) => apiFetch(`${project(ref)}/evaluations/${enc(number)}/cancel/`, { timeoutMs: SLOW, ...opts, method: 'POST', body: {} }),
  retry: (ref, number, opts) => apiFetch(`${project(ref)}/evaluations/${enc(number)}/retry/`, { timeoutMs: SLOW, ...opts, method: 'POST', body: {} }),
};

// The evaluation a model's block opens: the one running, else the one that ended without a result, else the newest
// measured one (the model row's ``evaluating``, ``ended`` and ``evaluation``). null when it has none.
export function newestEvaluation(model) {
  return model?.evaluating?.number ?? model?.ended?.number ?? model?.evaluation?.number ?? null;
}

// An attempt's billable machine time as a person reads it: "45 s", "12 min 5 s", "2 h 3 min". Not known: '—'.
export function billableText(seconds) {
  if (seconds === null || seconds === undefined || seconds === '' || Number.isNaN(Number(seconds))) return '—';
  const s = Math.max(0, Math.round(Number(seconds)));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`;
  const minutes = Math.floor((s % 3600) / 60);
  return `${Math.floor(s / 3600)} h${minutes ? ` ${minutes} min` : ''}`;
}

// What happened to one attempt, in words: its own reason when it has one, else what its state means.
const ATTEMPT_STATE = {
  queued: 'Waiting for a machine', starting: 'Starting the machine', running: 'Running', finalizing: 'Reading the results',
  succeeded: 'Finished', failed: 'Failed', cancelled: 'Cancelled',
};
// ``label``: the server's words for what an attempt's job is doing while it is active ("Waiting for your machine …").
export function attemptText(attempt) {
  return attempt?.reason || attempt?.label || ATTEMPT_STATE[attempt?.state] || attempt?.state || '';
}

// A write whose answer never came may still have been done on the server: the page reads the models again before
// the person can press the button a second time.
export const unanswered = error => error?.code === 'timeout' || error?.code === 'network';

// The catalogue as the page lists it, filtered by words, kind and family ('vision' or 'llm'). Every row is the
// backend's (families.py): the coming-soon models moved there on 2026-10-28, so the page and the agent read one list.
export function catalogue(rows, words = '', kind = '', family = '') {
  const wanted = words.trim().toLowerCase();
  return (rows || []).filter(row => (!kind || row.kind === kind) && (!family || (row.family || 'vision') === family)
    && (!wanted || `${row.name} ${row.publisher} ${row.description}`.toLowerCase().includes(wanted)));
}

// The Models page's tabs. A project whose models no evaluation job measures (``evaluated`` false: image or video
// generation, image to image, transformers, embeddings, tabular, forecast) has no photo catalogue and no measures to
// compare, so it has no Open source models or Compare tab (ADM-1455). Before the page loads, every tab is offered.
export const MODELS_TABS = ['My models', 'Open source models', 'Compare', 'Model monitoring'];
export function modelsTabs(data) {
  return data?.evaluated === false ? MODELS_TABS.filter(t => t === 'My models' || t === 'Model monitoring') : MODELS_TABS;
}

// Whether a model's card offers Evaluate: never for a rejected model, a model whose kind no evaluation job measures,
// or one the backend refuses to evaluate (a LoRA, a transformers pipeline: ``evaluate_refusal``).
export function mayEvaluate(model, data) {
  return model?.state !== 'rejected' && data?.evaluated !== false && !model?.evaluate_refusal;
}

// How an app calls one of AADML's ready-to-use models ("Use model"). Python uses AADML's SDK (aadml-training on
// pypi.org); JavaScript and cURL call the address. The key is never filled in.
export const USE_LANGUAGES = ['Python SDK', 'JavaScript', 'cURL'];
export const SDK_INSTALL = 'pip install aadml-training';
// ``payload`` (a model on a platform server of its own, such as SAM 3): what to find, sent as the form field "payload".
// ``call`` 'chat' (a workspace's open chat model): OpenAI's chat completions body, to the model's chat address.
export function useSnippet(language, url, model, payload = null, call = '') {
  if (call === 'chat') return chatSnippet(language, url);
  const asked = payload ? JSON.stringify(payload) : '';
  if (language === 'Python SDK') {
    return `from aadml_training import Client

client = Client(api_key="<your app key>")      # or set AADML_API_KEY

result = client.run("${model}", "room.jpg"${asked ? `, payload=${asked}` : ''})
print(result)`;
  }
  if (language === 'JavaScript') {
    return `const form = new FormData();
form.append('file', photo);                       // a File or Blob: JPEG, PNG or WebP
${asked ? `form.append('payload', '${asked}');
` : ''}
const answer = await fetch('${url}', {
  method: 'POST',
  headers: { Authorization: 'Bearer <your app key>' },
  body: form,
});
if (!answer.ok) throw new Error((await answer.json()).error);
console.log(await answer.json());`;
  }
  return `curl -X POST "${url}" \\
  -H "Authorization: Bearer <your app key>" \\
  -F "file=@room.jpg"${asked ? ` \\\n  -F 'payload=${asked}'` : ''}`;
}

// ── one call for every model (owner, 2026-12-01: "give only how to call any model endpoint using the sdk, with whatever
// the model accepts"). The server says how a model is called (``use.how``: platform_api.how_called) and the inputs its
// example names (``use.example``); the SDK's ``client.run(model, inputs)`` reads the same and sends them right.
const SDK_FIRST = 'aadml-training 0.4 or later';

// A JSON value as a Python literal: true/false/null as True/False/None, the rest as JSON writes it.
export function pythonLiteral(value, indent = 0) {
  const pad = ' '.repeat(indent);
  if (value === null || value === undefined) return 'None';
  if (value === true) return 'True';
  if (value === false) return 'False';
  if (Array.isArray(value)) return `[${value.map(item => pythonLiteral(item, indent)).join(', ')}]`;
  if (typeof value === 'object') {
    const entries = Object.entries(value);
    if (!entries.length) return '{}';
    return `{\n${entries.map(([key, item]) => `${pad}    ${JSON.stringify(key)}: ${pythonLiteral(item, indent + 4)},`).join('\n')}\n${pad}}`;
  }
  return JSON.stringify(value);
}

// The address of a generation to read, as an example shows it: the server's poll address with its id.
const pollOf = (origin, how) => `${origin}${String(how.poll || '').replace('{id}', '<generation_id>')}`;

// The body sent as bytes (``how.send`` 'bytes'): a recording or a clip, with its own content type.
const BYTES = { audio: { name: 'recording', type: 'audio/wav', file: 'recording.wav' }, video: { name: 'clip', type: 'video/mp4', file: 'clip.mp4' } };

export function anySnippet(language, origin, use) {
  const how = use.how || {};
  const sent = BYTES[how.file] || BYTES.audio;
  const example = use.example || {};
  const url = `${origin}${how.address}`;
  const later = how.answer === 'later';
  const files = how.files || [];
  if (language === 'Python SDK') {
    return `from aadml_training import Client          # ${SDK_FIRST}

client = Client(api_key="<your app key>")      # or set AADML_API_KEY

result = client.run("${use.model}", ${pythonLiteral(example)})
print(result)${later ? '                                  # it waits until the result is ready' : ''}`;
  }
  const rest = Object.fromEntries(Object.entries(example).filter(([name]) => name !== how.file && !files.includes(name)));
  if (language === 'JavaScript') {
    if (how.send === 'form') {
      return `const form = new FormData();
form.append('file', photo);                     // a File or Blob: the ${how.file}
${Object.keys(rest).length ? `form.append('payload', JSON.stringify(${JSON.stringify(rest)}));
` : ''}
const answer = await fetch('${url}', {
  method: 'POST',
  headers: { Authorization: 'Bearer <your app key>' },
  body: form,
});
if (!answer.ok) throw new Error((await answer.json()).error);
console.log(await answer.json());`;
    }
    if (how.send === 'bytes') {
      return `const answer = await fetch('${url}', {
  method: 'POST',
  headers: { Authorization: 'Bearer <your app key>', 'Content-Type': ${sent.name}.type },
  body: ${sent.name},${' '.repeat(Math.max(1, 30 - sent.name.length))}// a File or Blob: the ${how.file}
});
if (!answer.ok) throw new Error((await answer.json()).error);
console.log(await answer.json());`;
    }
    const filled = Object.fromEntries(Object.entries(example).map(([name, value]) => [name, files.includes(name) ? `<${name}>` : value]));
    const body = JSON.stringify(filled, null, 2).replace(/"<([a-z_]+)>"/g, 'await base64($1)');
    return `${files.length ? `// Each file input as base64 (a File or Blob).
const base64 = async file => {                  // person_image, garment_image...: your File or Blob objects
  const bytes = new Uint8Array(await file.arrayBuffer()); let text = '';
  for (let at = 0; at < bytes.length; at += 32768) text += String.fromCharCode(...bytes.subarray(at, at + 32768));
  return btoa(text);
};

` : ''}const headers = { Authorization: 'Bearer <your app key>', 'Content-Type': 'application/json' };
let answer = await fetch('${url}', { method: 'POST', headers, body: JSON.stringify(${body.replace(/\n/g, '\n  ')}) });
if (!answer.ok) throw new Error(JSON.stringify((await answer.json()).error));
let result = await answer.json();
${later ? `// It answers later: read its poll address until "status" is "done" (or "refused").
while (result.status !== 'done') {
  if (result.status === 'refused') throw new Error(JSON.stringify(result.error));
  await new Promise(wait => setTimeout(wait, 5000));
  result = await (await fetch(\`${origin}\${result.poll}\`, { headers })).json();
}
` : ''}console.log(result);`;
  }
  if (how.send === 'form') {
    return `curl -X POST "${url}" \\
  -H "Authorization: Bearer <your app key>" \\
  -F "file=@${example[how.file] || 'photo.jpg'}"${Object.keys(rest).length ? ` \\\n  -F 'payload=${JSON.stringify(rest)}'` : ''}`;
  }
  if (how.send === 'bytes') {
    return `curl -X POST "${url}" \\
  -H "Authorization: Bearer <your app key>" \\
  -H "Content-Type: ${sent.type}" \\
  --data-binary "@${example[how.file] || sent.file}"`;
  }
  const filled = Object.fromEntries(Object.entries(example).map(([name, value]) => [name, files.includes(name) ? `<${value} as base64>` : value]));
  return `curl -X POST "${url}" \\
  -H "Authorization: Bearer <your app key>" \\
  -H "Content-Type: application/json" \\
  -d '${JSON.stringify(filled)}'${later ? `

# It answers 202 with "poll": read it until "status" is "done" (or "refused").
curl "${pollOf(origin, how)}" -H "Authorization: Bearer <your app key>"` : ''}`;
}

function chatSnippet(language, url) {
  const base = url.replace(/\/chat\/completions$/, '');
  if (language === 'Python SDK') {
    return `from openai import OpenAI                 # pip install openai

client = OpenAI(api_key="<your app key>", base_url="${base}")

answer = client.chat.completions.create(model="tgi", messages=[{"role": "user", "content": "Hello"}])
print(answer.choices[0].message.content)`;
  }
  if (language === 'JavaScript') {
    return `const answer = await fetch('${url}', {
  method: 'POST',
  headers: { Authorization: 'Bearer <your app key>', 'Content-Type': 'application/json' },
  body: JSON.stringify({ messages: [{ role: 'user', content: 'Hello' }] }),
});
if (!answer.ok) throw new Error((await answer.json()).error.message);
console.log((await answer.json()).choices[0].message.content);`;
  }
  return `curl -X POST "${url}" \\
  -H "Authorization: Bearer <your app key>" \\
  -H "Content-Type: application/json" \\
  -d '{"messages": [{"role": "user", "content": "Hello"}]}'`;
}

// What one call to a ready-to-use model costs, as the "Use model" dialog says it: its price with the markup
// (platform_api.use_row's usd_per_call), to four decimals as it is under a cent, and who pays. No price: no amount.
export function callCostText(use) {
  const price = Number(use?.usd_per_call);
  if (use?.usd_per_call === null || use?.usd_per_call === undefined || use?.usd_per_call === '' || Number.isNaN(price)) {
    return use?.cost_note || '';
  }
  return `$${price.toFixed(4)} a call. ${use.cost_note || ''}`.trim();
}

// A measure's value as the page shows it: a share as a percentage, an error as a share of the photo's diagonal.
export function measureText(key, value) {
  if (value === null || value === undefined) return '—';
  if (key === 'median_corner_error' || key === 'golden_regression') return `${(value * 100).toFixed(2)}% of the diagonal`;
  return `${Math.round(value * 1000) / 10}%`;
}

// Whether a value meets its threshold ("at_least" / "at_most"); null when there is nothing to compare.
export function meets(measure, value) {
  if (value === null || value === undefined || measure.threshold === null || measure.threshold === undefined) return null;
  return measure.direction === 'at_most' ? value <= measure.threshold : value >= measure.threshold;
}

// A duration in milliseconds as a person reads it.
export function msText(ms) {
  if (ms === null || ms === undefined) return '—';
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}
