// The workspace pages (backend: training_models_data/app_api.py — workspace/models/, published/<key>/…,
// workspace/deployments/, workspace/events/, workspace/audit/, assistant/), and the person's own workflows (AADML's
// /api/workflow-graphs/, which lists only the workflows of the person signed in). Every rule is the backend's.
import { apiFetch } from './client.js';
import { reasonOnly, sentence } from '../sourceFamilies.js';

const enc = encodeURIComponent;
const APP = '/training-data/app';
// These answers settle work in progress (a published model being made ready, a test server starting): longer than a page.
const SLOW = 60000;

// A query string of the values that are set, in a stable order.
export function query(params) {
  return new URLSearchParams(Object.entries(params).filter(([, value]) => value !== '' && value !== null && value !== undefined)).toString();
}

// The workspace Deployments page opened from another page at one of its tabs (a project's Deploy page links its
// Cloud Streaming there, where it works): the linking page names the tab, and Deployments opens on it once.
let deploymentsTab = '';
export function focusDeploymentsTab(tab) { deploymentsTab = String(tab || ''); }
export function takeDeploymentsTab(tabs = []) {
  const tab = deploymentsTab; deploymentsTab = '';
  return tabs.includes(tab) ? tab : '';
}

export const workspaceApi = {
  models: () => apiFetch(`${APP}/workspace/models/`, { timeoutMs: SLOW }),
  // range: 1w, 2w, 1m (the backend's default) or all: the overview's successful calls, day by day.
  deployments: (range = '1m') => apiFetch(`${APP}/workspace/deployments/?${query({ range })}`, { timeoutMs: SLOW }),
  events: ({ kind = 'received', project = '', before = '' } = {}) => apiFetch(`${APP}/workspace/events/?${query({ kind, project, before })}`),
  audit: ({ outcome = '', before = '' } = {}) => apiFetch(`${APP}/workspace/audit/?${query({ outcome, before })}`),
  assistant: () => apiFetch(`${APP}/assistant/`, { timeoutMs: SLOW }),
  workflows: () => apiFetch('/workflow-graphs/'),
  // Dedicated deployments: the list with what may be chosen, starting one, and stopping one. Each answers the page.
  dedicated: () => apiFetch(`${APP}/workspace/dedicated/`, { timeoutMs: SLOW }),
  // The source is the project's trained model (project ref + model number) or an open model of the workspace (its id).
  startDedicated: ({ source, name, project, model, open_model, instance_type, kind }) => apiFetch(`${APP}/workspace/dedicated/`, {
    method: 'POST',
    body: source === 'open_model'
      ? { source: 'open_model', open_model, name, instance_type, kind }
      : { name, project, model, instance_type, kind },
    timeoutMs: SLOW,
  }),
  stopDedicated: id => apiFetch(`${APP}/workspace/dedicated/${enc(id)}/stop/`, { method: 'POST', body: {}, timeoutMs: SLOW }),
  // Delete one that has ended (stopped or failed): it leaves the list for good; a running one is refused (409, "Stop it
  // first"). Its charges, calls and audit events are kept. Answers the page, as a stop does.
  deleteDedicated: id => apiFetch(`${APP}/workspace/dedicated/${enc(id)}/`, { method: 'DELETE', timeoutMs: SLOW }),
  // An app key that calls this deployment, in one step (the app, its access in the deployment's environment, a key):
  // the key is in this one answer only. Live, 2026-11-18: the Use dialog sent people to Connect app, whose tmd_ keys
  // only send records in, and the call was refused.
  dedicatedAppKey: (id, name) => apiFetch(`${APP}/workspace/dedicated/${enc(id)}/app-key/`, { method: 'POST', body: { name }, timeoutMs: SLOW }),
  // The apps that may call this deployment and their keys that work (a hint, never the key), for a person who manages
  // its project; and revoking one of them. Both answer the list. Owner, 2026-11-18: the key made in the Use dialog was
  // shown once and the dialog said nothing of it afterwards, so it looked lost and a new one was made each time.
  dedicatedAppKeys: id => apiFetch(`${APP}/workspace/dedicated/${enc(id)}/app-keys/`),
  revokeDedicatedAppKey: (id, keyId) => apiFetch(`${APP}/workspace/dedicated/${enc(id)}/app-keys/${enc(keyId)}/revoke/`, { method: 'POST', body: {} }),
};

// An app key is shown once, when it is made (only its hash is kept), said the same way wherever keys are listed.
export const APP_KEY_ONCE = "A key is shown only once, when it is made. Keep it in your app's settings or a password manager. Lost it? Make a new key and revoke the old one.";

// The apps of a deployment's key list a new key may be made for: ones this person may change, that are on, and that
// were not made by "Use in AADML" (those are changed only through their link). Their names, as the make form offers them.
export function reusableApps(listing) {
  return (listing?.apps || []).filter(app => app.can_manage && !app.linked && !app.disabled).map(app => app.name);
}

// One key of the list in words: when it was made, when it was last used, how many requests it made.
export function appKeyLine(key, now = Date.now()) {
  const made = key.created_at ? `Made ${timeAgo(key.created_at, now)}` : '';
  const used = key.last_used_at ? `last used ${timeAgo(key.last_used_at, now)}` : 'never used';
  const count = Number(key.request_count || 0);
  return [made, used, `${count.toLocaleString('en-US')} request${count === 1 ? '' : 's'}`].filter(Boolean).join(' · ');
}

// What revoking a key does, asked before it is done. A key is its app's: it stops working in every project the app reaches.
export function revokeWarning(app, key) {
  const others = Number(app?.other_projects || 0);
  const elsewhere = others ? ` "${app.name}" also reaches ${others} other project${others === 1 ? '' : 's'}: the key stops working there too.` : '';
  return `Requests with ${key.hint} are refused at once.${elsewhere} This cannot be undone: an app that uses it needs a new key.`;
}

// Where an app key (aadml_app_) is made, said the same way on every page. A project's Connect app keys (tmd_) only send
// records in: they never call a model.
export const APP_KEY_WHERE = 'An app key starts with aadml_app_. It is made here, or on the project\'s Deployments page under "Apps that may call the model". A key from Connect app (tmd_) only sends records in and cannot call a model.';

// ── Dedicated deployments ──────────────────────────────────────────────────────────────────────────
// The rules are the backend's; these only say them before a request is sent and put the answer in words.

// A name: 5 to 30 lowercase letters, digits and hyphens, starting with a letter. Answers what is wrong, or ''.
export const DEDICATED_NAME_RULE = '5 to 30 lowercase letters, digits and hyphens, starting with a letter.';
export function dedicatedNameProblem(name) {
  const value = String(name ?? '');
  if (!value.trim()) return 'Enter a name.';
  if (!/^[a-z][a-z0-9-]{4,29}$/.test(value)) return `Use ${DEDICATED_NAME_RULE}`;
  return '';
}

// A price in US dollars: up to three decimals under a dollar (a machine's hour), whole dollars when `whole` (a month)
// or from a hundred.
export function usdText(value, whole = false) {
  if (value === null || value === undefined || value === '' || Number.isNaN(Number(value))) return '';
  const v = Number(value);
  if (whole || v >= 100) return `$${Math.round(v).toLocaleString('en-US')}`;
  if (v < 1) return `$${v.toFixed(3).replace(/(\.\d\d)0$/, '$1')}`;
  return `$${v.toFixed(2)}`;
}

// What the person is charged for a machine: its hosting price x the platform markup (`charged_*`, dedicated.machines),
// or the hosting price where the backend gives no charged one.
const hourly = machine => machine.charged_usd_per_hour ?? machine.usd_per_hour;
const monthly = machine => machine.charged_usd_per_month ?? machine.usd_per_month;

// What a machine costs, as its radio card says it.
export function machineCost(machine) {
  if (!machine) return '';
  const second = machine.usd_per_second ? `, $${Number(machine.usd_per_second).toFixed(6)} a second` : '';
  return `${usdText(hourly(machine))} an hour${second}, about ${usdText(monthly(machine), true)} a month`;
}

// What a machine is called: a RunPod GPU by its name and location (placement.py), any other by its type.
export const machineLabel = machine => (machine?.gpu_name ? `${machine.gpu_name} in ${machine.data_center}` : machine?.instance_type || '');

// The line above "Start deployment": what the choice costs, when it stops, and that it is billed from the balance.
export function dedicatedCostSummary(machine, kind, idleMinutes = 60) {
  if (!machine) return '';
  const hour = usdText(hourly(machine));
  if (kind === 'development') {
    return `${machineLabel(machine)} costs ${hour} an hour while it is on, billed by the second from your balance. It stops itself after ${idleMinutes} minutes without a call.`;
  }
  return `${machineLabel(machine)} costs ${hour} an hour, about ${usdText(monthly(machine), true)} a month, billed by the second from your balance until you stop it.`;
}

// The models of a project that may run as a deployment of this kind: those with the approval the kind needs (and, for a
// chat project's version, whose base model is ready to serve it: ``why_not`` empty).
export const dedicatedModels = (project, kind) => (project?.models || []).filter(model => model?.approved?.[kind] && !model?.why_not);

// Why no model of the project can be chosen for this kind.
export function missingApproval(project, kind) {
  if (!project) return 'Choose a project first.';
  if (!project.models?.length) return `${project.name} has no trained model yet.`;
  const needs = kind === 'production' ? 'production' : 'staging';
  const blocked = (project.models || []).find(model => model?.approved?.[kind] && model?.why_not);
  if (blocked) return blocked.why_not;
  // A chat project's versions are approved on its Deploy page: a demo approval reaches staging, a release approval
  // production (backend llm/approvals.py).
  if (project.family === 'llm') {
    return `No chat model of ${project.name} is approved for ${needs}, which a ${kind === 'production' ? 'Production deployment needs: a release approval' : 'Development deployment needs: a demo approval is enough'}. Approve one in Approvals on the project's Deploy page.`;
  }
  return `No model of ${project.name} is approved for ${needs}, which a ${kind === 'production' ? 'Production' : 'Development'} deployment needs. Approve one on the project's Models page.`;
}

// A deployment's state as a badge: its tone and the backend's own word for it.
const STATE_TONES = { starting: 'purple', live: 'green', stopped: 'neutral', failed: 'red' };
export function dedicatedState(deployment) {
  const state = deployment?.state || '';
  const fallback = state ? state[0].toUpperCase() + state.slice(1) : 'Unknown';
  return [STATE_TONES[state] || 'neutral', deployment?.state_label || fallback];
}

export const anyStarting = deployments => (deployments || []).some(deployment => deployment.state === 'starting');

// A deployment is deleted only once it has ended (the backend refuses a running one: it is stopped first, on its own
// confirmation). What the delete dialog says.
export const dedicatedDeletable = deployment => ['stopped', 'failed'].includes(deployment?.state);
export const DEDICATED_DELETE_WARNING = 'Its address stops working for good, and no app key can call it again. Its usage history is kept.';

// ── an open model as is (TRAINING_OPEN_MODELS_PLAN.md section 4) ──
export const DEDICATED_SOURCES = [
  { value: 'model', label: 'Your trained model', about: 'An approved model of one of your projects.' },
  { value: 'open_model', label: 'Open model', about: 'A model your workspace added from Hugging Face, as it is.' },
];

// A project's Deploy page shows the Dedicated Deployments tab for that project (DedicatedDeployments.vue with its ref):
// the deployments of its own models and those of the workspace's open models, which belong to no project; and it starts
// one for that project only. The backend lists only the projects of the workspace selected in AADML that this person may
// Train in (app_api._dedicated_body), so a project that is not listed cannot start one here, and the page says why.
export function dedicatedOfProject(deployments, ref) {
  const rows = deployments || [];
  return ref ? rows.filter(d => d?.source === 'open_model' || d?.project?.ref === ref) : rows;
}
export const PROJECT_NOT_STARTABLE = "This project's model cannot be started here: that needs the Train right in this project, and the project must be in the workspace selected in AADML.";
export function projectStartProblem(options, ref) {
  if (!ref) return '';
  return (options?.projects || []).some(p => p.ref === ref) ? '' : PROJECT_NOT_STARTABLE;
}

// The open models that can be deployed as is (the backend says which, and why not for the others).
export const deployableOpenModels = models => (models || []).filter(model => model?.deployable);

// The machines the start form offers: a trained photo model's; for a chat project's version, those of them that hold it
// (its ``machines``: GPUs only); or those of the open machines that hold the chosen open model.
export function dedicatedMachinesFor(options, source, openModel, trainedModel = null) {
  if (source !== 'open_model') {
    if (!Array.isArray(trainedModel?.machines)) return options?.machines || [];
    const holds = new Set(trainedModel.machines);
    return (options?.machines || []).filter(machine => holds.has(machine.instance_type));
  }
  const fits = new Set(openModel?.machines || []);
  return (options?.open_machines || []).filter(machine => fits.has(machine.instance_type));
}

// What a machine is, in a few words: its processors and whether it has a graphics card.
export function machineKind(machine) {
  if (!machine) return '';
  if (machine.gpu_name) return [`${machine.memory_gb} GB ${machine.gpu ? 'GPU' : 'CPU'}`, machine.soc2 ? 'SOC 2' : 'not SOC 2', machine.stock_text, machine.files_here ? 'its files are here' : 'copies its files first'].filter(Boolean).join(', ');
  const cpus = machine.cpus ? `${machine.cpus} CPUs` : '';
  return machine.gpu ? [cpus, '1 GPU'].filter(Boolean).join(', ') : cpus;
}

// What an open model is, as its option and help line say it.
const TASK_WORDS = {
  'image-segmentation': 'finds regions in a photo', 'object-detection': 'finds objects in a photo',
  'image-classification': 'names what a photo shows', 'depth-estimation': 'estimates depth in a photo',
  'text-generation': 'answers chat messages',
};
export const openModelTask = model => TASK_WORDS[model?.task] || model?.task || '';
export function openModelLine(model) {
  if (!model) return '';
  return [model.repo, openModelTask(model), model.size, model.licence_name || model.licence].filter(Boolean).join(', ');
}

// Why no open model can be chosen.
export function missingOpenModel(models) {
  const list = models || [];
  if (!list.length) return 'Your workspace has no ready open model. Add one from Hugging Face on the Models page.';
  if (!deployableOpenModels(list).length) return list[0].why_not || 'None of your open models can be deployed as is.';
  return '';
}

// A deployment's source, as its row says it: the project and model, or the open model.
export function dedicatedSource(deployment) {
  if (deployment?.source === 'open_model' && deployment.open_model) {
    return { label: 'Open model', title: deployment.open_model.name || deployment.open_model.repo, detail: deployment.open_model.repo };
  }
  const model = deployment?.model;
  const detail = model ? (model.base_model ? `${modelName(model)} on ${model.base_model}` : modelName(model)) : '';
  return { label: deployment?.call === 'chat' ? 'Trained chat model' : 'Trained model', title: deployment?.project?.name || '', detail };
}

// How an app calls an open chat model: OpenAI's own client, with the deployment's address as its base URL.
export const DEDICATED_CHAT_LANGUAGES = ['Python', 'JavaScript', 'cURL'];
export const DEDICATED_CHAT_INSTALL = 'pip install openai';
export const chatBaseUrl = url => String(url || '').replace(/\/chat\/completions\/?$/, '');
export function dedicatedChatSnippet(language, url, name) {
  const base = chatBaseUrl(url);
  if (language === 'Python') {
    return `from openai import OpenAI

client = OpenAI(base_url="${base}", api_key="<your app key>")

answer = client.chat.completions.create(
    model="${name}",
    messages=[{"role": "user", "content": "Hello"}],
    max_tokens=256,
)
print(answer.choices[0].message.content)`;
  }
  if (language === 'JavaScript') {
    return `const answer = await fetch('${url}', {
  method: 'POST',
  headers: { Authorization: 'Bearer <your app key>', 'Content-Type': 'application/json' },
  body: JSON.stringify({ model: '${name}', messages: [{ role: 'user', content: 'Hello' }], max_tokens: 256 }),
});
if (!answer.ok) throw new Error((await answer.json()).error.message);
console.log((await answer.json()).choices[0].message.content);`;
  }
  return `curl -X POST "${url}" \\
  -H "Authorization: Bearer <your app key>" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "${name}", "messages": [{"role": "user", "content": "Hello"}], "max_tokens": 256}'`;
}

// The languages, install line and code of "Use", by how the deployment is called.
export const useLanguages = deployment => (deployment?.call === 'chat' ? DEDICATED_CHAT_LANGUAGES : DEDICATED_LANGUAGES);
export const useInstall = deployment => (deployment?.call === 'chat' ? DEDICATED_CHAT_INSTALL : DEDICATED_INSTALL);
export const usesInstall = (deployment, language) => language === (deployment?.call === 'chat' ? 'Python' : 'Python SDK');
export function useSnippet(deployment, language, url) {
  if (!deployment) return '';
  return deployment.call === 'chat' ? dedicatedChatSnippet(language, url, deployment.name) : dedicatedSnippet(language, url, deployment.name);
}

// How an app calls a dedicated deployment: Python through AADML's SDK (Client.dedicated, from 0.3.0), by the
// deployment's name. The key is never filled in: the code always says <your app key>.
export const DEDICATED_HOST = 'https://aadml.com';
export const DEDICATED_LANGUAGES = ['Python SDK', 'JavaScript', 'cURL'];
export const DEDICATED_INSTALL = 'pip install "aadml-training>=0.3"';
export function dedicatedSnippet(language, url, name) {
  if (language === 'Python SDK') {
    return `from aadml_training import Client

client = Client(api_key="<your app key>")      # or set AADML_API_KEY

result = client.dedicated("${name}", "room.jpg")   # JPEG, PNG or WebP
print(result)`;
  }
  if (language === 'JavaScript') {
    return `const form = new FormData();
form.append('file', photo);                       // a File or Blob: JPEG, PNG or WebP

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
  -F "file=@room.jpg"`;
}

// A ready-to-use model AADML hosts (SAM 3: the Try state's ``hosted``, app_api; FIND_OBJECTS_AND_OWN_CLASSES_PLAN.md
// section 10): AADML alone starts and stops it, nobody chooses where it runs, Try is free up to ``free_per_day`` photos
// a person a day, and use in a project is charged per image (``price_per_image``). Its Try panel in words, or null for
// any other model: ``phase`` "On", "Idle" (its server was stopped after a while without a call: a try starts it again,
// ADM-1445: an idle model said "Always on") or the reason it is not running, ``free`` the tries left today, ``price``
// what a photo costs in a project.
export function hostedTry(state) {
  if (!state?.hosted) return null;
  const idle = state.phase === 'ready' && state.idle === true;
  const on = state.phase === 'ready' && !idle;
  const left = Number.isInteger(state.free_left) ? state.free_left : 0;
  const perDay = Number.isInteger(state.free_per_day) ? state.free_per_day : 0;
  // Not running: the reason once (the server's ``refused``, else its ``said``), never also as a heading and a second
  // line, and without "Nothing was charged": nothing was asked of it here.
  return {
    on,
    idle,
    phase: on ? 'On' : idle ? 'Idle: your try starts it again, which takes a minute or two' : sentence(reasonOnly(state.refused) || reasonOnly(state.said) || 'Not running now: AADML starts it'),
    free: `Free: ${left} of ${perDay} tries left today`,
    price: state.price_per_image
      ? `In a project it is ${state.price_per_image}, paid from your balance.`
      : 'It has no price for use in a project yet, so it can only be tried here for now.',
  };
}

// The tries left today a predict answer says (``free_left``), or ``before`` when it says none.
export const freeLeftAfter = (answer, before) => (Number.isInteger(answer?.free_left) ? answer.free_left : before);

// Whether a Try was refused because today's free tries are used (429 ``free_tries_used``): its words are the server's.
export const freeTriesUsed = error => error?.status === 429 && error?.serverCode === 'free_tries_used';

// ── a try of a model that is starting (owner, 2026-12-03: "when a model is on idle state we show progress the model
// is starting instead of showing error") ──
// The server starts an idle model on the try and answers 503 ``starting`` with how far the start is, and the model's
// state says it too while it starts (``starting``). The panel shows that line and sends the try again once it runs.
export const START_POLL_MS = 3000;
export const START_MOST_MS = 20 * 60 * 1000;
// The server's words of a start as the waiting line says them: without "try again" or "nothing was charged" (the
// panel tries again by itself), and the seconds waited so far.
export function startingLine(words, seconds = 0) {
  const base = String(words || '')
    .replace(/[.;]\s*(It answers|try again)[\s\S]*$/i, '')
    .replace(/\.?\s*Nothing was charged\.?\s*$/i, '')
    .trim().replace(/[.…]+$/, '') || 'Starting the model';
  return seconds >= 1 ? `${base}… ${seconds} s` : `${base}…`;
}
// ``send()`` (a try), sent again while the model starts: each 503 ``starting`` is said (``onStarting``), the model's
// state read every ``pollMs`` (``readState``) until it is no longer starting, then the try is sent again. A start that
// failed is thrown with the state's reason; a wait past ``mostMs``, or a try the person left (``stillWanted``), throws
// the last refusal. Nothing is charged while it waits (the server counts a try only once it answers).
export async function whenStarted(send, { onStarting = () => {}, readState = null, stillWanted = () => true,
  wait = ms => new Promise(resolve => setTimeout(resolve, ms)), now = () => Date.now(), pollMs = START_POLL_MS,
  mostMs = START_MOST_MS } = {}) {
  const began = now();
  for (;;) {
    try {
      return await send();
    } catch (error) {
      if (error?.serverCode !== 'starting' || !stillWanted() || now() - began > mostMs) throw error;
      let words = error.message;
      for (;;) {
        onStarting(startingLine(words, Math.round((now() - began) / 1000)));
        await wait(pollMs);
        if (!stillWanted() || now() - began > mostMs) throw error;
        const state = readState ? await readState() : null;
        if (state?.phase !== 'starting') {
          if (state && state.phase !== 'ready' && state.refused) throw new Error(state.refused, { cause: error });
          break;                                       // it runs (or cannot be read): the try is sent again
        }
        words = state.starting || words;
      }
    }
  }
}

export const publishedApi = {
  state: key => apiFetch(`${APP}/published/${enc(key)}/`, { timeoutMs: SLOW }),
  // ``machine``: the GPU and location chosen (MachinePicker); the server reads it again before starting. Never called
  // for a hosted model (it answers 403: AADML starts and stops it).
  act: (key, action, machine = '') => apiFetch(`${APP}/published/${enc(key)}/${action}/`, { method: 'POST', body: machine ? { machine } : {}, timeoutMs: SLOW }),
  machines: key => apiFetch(`${APP}/published/${enc(key)}/machines/`, { timeoutMs: SLOW }),
  // A model on a CPU can take a while on a large photo.
  // ``classes``: what SAM 3 is asked to find, by name (app_api._platform_try; the server's own when none). A hosted
  // model's answer carries ``free_left``; with none left it is refused, 429 ``free_tries_used``.
  predict: (key, file, classes = []) => {
    const form = new FormData();
    form.append('file', file);
    if (classes.length) form.append('classes', classes.join(','));
    return apiFetch(`${APP}/published/${enc(key)}/predict/`, { method: 'POST', body: form, timeoutMs: 180000 });
  },
  // A transformers model of any task (app_api.published_try_call): a recording (a File) as ``file``, or a JSON body
  // (text to speak: ``{inputs}``) -> ``{output, usage, billed_seconds, charged}``. Nothing sent is kept.
  call: (key, input) => {
    if (typeof Blob !== 'undefined' && input instanceof Blob) {
      const form = new FormData();
      form.append('file', input);
      return apiFetch(`${APP}/published/${enc(key)}/call/`, { method: 'POST', body: form, timeoutMs: 180000 });
    }
    return apiFetch(`${APP}/published/${enc(key)}/call/`, { method: 'POST', body: input, timeoutMs: 180000 });
  },
  // A camera model AADML hosts (ADM-1445; app_api.published_try_camera): ``fields`` as api/cameraTry.cameraFields makes
  // them (a photo or a WAV recording as ``file``, a vision model's ``prompt``, a search model's ``texts``, a detector's
  // ``threshold``) -> ``{kind, output, image, warnings, charged, free_left}``. Nothing sent is kept.
  camera: (key, fields) => {
    const form = new FormData();
    for (const [name, value] of fields) form.append(name, value);
    return apiFetch(`${APP}/published/${enc(key)}/camera/`, { method: 'POST', body: form, timeoutMs: 180000 });
  },
  // A workspace's open chat model: the conversation so far, its answer back (app_api.published_try_chat).
  chat: (key, body) => apiFetch(`${APP}/published/${enc(key)}/chat/`, { method: 'POST', body, timeoutMs: 180000 }),
  // A hosted chat or vision model tried in the existing chat (ADM-1365): the person's own conversation with the Try
  // agent, bound to this model -> { conversation_id, agent_id, model }.
  tryConversation: key => apiFetch(`${APP}/published/${enc(key)}/try-conversation/`, { method: 'POST', body: {} }),
  // A hosted image or video generation model (ADM-1365 phase 2c): one image or one short video from the person's words
  // (and a photo for an image-to-* task). A video can take minutes, so the call waits up to 15 minutes.
  // The request answers at once (202) with { generation_id, status: 'queued' } (ADM-1365 plan 8.3: a long one would
  // pass nginx's 300 s); followGeneration asks for it until it is done or refused and returns the finished answer.
  generate: async (key, body, { onState } = {}) => {
    const asked = await apiFetch(`${APP}/published/${enc(key)}/generate/`, { method: 'POST', body, timeoutMs: 60000 });
    return followGeneration(asked, { onState });
  },
  generation: id => apiFetch(`${APP}/generations/${enc(id)}/`),
};
const GENERATE_MS = 15 * 60 * 1000;
//: How often a generation is asked for, and for how long at most (a video: up to 15 minutes, its queue a little more).
export const GENERATION_POLL_MS = 2000;
const GENERATION_WAIT_MS = GENERATE_MS + 5 * 60 * 1000;

// Asks for a generation every GENERATION_POLL_MS until it is done (its images or video) or refused (its error, thrown
// with the server's words and field). An answer that is already finished (an older server's) is returned as it is.
export async function followGeneration(asked, { onState, wait = ms => new Promise(r => setTimeout(r, ms)), now = () => Date.now(),
  ask = id => apiFetch(`${APP}/generations/${enc(id)}/`) } = {}) {
  if (!asked || !asked.generation_id || asked.status === 'done' || asked.images || asked.video) return asked;
  const id = asked.generation_id;
  const until = now() + GENERATION_WAIT_MS;
  let seen = asked;
  for (;;) {
    if (seen.status === 'done') return { ...asked, ...seen };
    if (seen.status === 'refused') {
      const error = new Error(seen.error?.message || 'Nothing was made.');
      error.field = seen.error?.field || '';
      error.code = seen.error?.code || 'refused';
      throw error;
    }
    if (now() > until) throw new Error('The generation did not finish in time. Try again.');
    // ``said``: while its model starts (it was idle), how far the start is, in the server's words.
    if (onState) onState(seen.status, typeof seen.said === 'string' ? seen.said : '');
    await wait(GENERATION_POLL_MS);
    seen = await ask(id);
  }
}

// ── a generation model's Try (ADM-1365 phase 2c): the backend's media_task names what it makes ──
const MEDIA_KINDS = { 'text-to-image': 'Image generation', 'image-to-image': 'Image generation', 'text-to-video': 'Video generation', 'image-to-video': 'Video generation', 'virtual-try-on': 'Virtual try-on' };
export const mediaKindName = task => MEDIA_KINDS[task] || '';
export const makesVideo = task => /-to-video$/.test(task || '');
export const needsPhoto = task => /^image-to-/.test(task || '');
// A virtual try-on (FASHN VTON v1.5, UNIVERSAL_SERVE_IMAGE_PLAN.md): a person's photo, a garment's, and its category.
export const isTryOn = task => task === 'virtual-try-on';
export const TRY_ON_CATEGORIES = [{ id: 'tops', label: 'Top' }, { id: 'bottoms', label: 'Bottoms' }, { id: 'one-pieces', label: 'One-piece (dress, jumpsuit)' }];
export const GARMENT_PHOTO_TYPES = [{ id: 'model', label: 'Worn by a person', hint: 'A photo of someone wearing it' }, { id: 'flat-lay', label: 'Product photo', hint: 'Laid flat or on a plain background' }];
// Sizes offered (the server takes 256 to 2048, a multiple of 8, and reads them again).
export const SIZE_PRESETS = {
  image: [{ id: 'square', label: 'Square', width: 1024, height: 1024 }, { id: 'portrait', label: 'Portrait', width: 768, height: 1024 }, { id: 'landscape', label: 'Landscape', width: 1024, height: 768 }],
  video: [{ id: 'landscape', label: 'Landscape', width: 768, height: 512 }, { id: 'portrait', label: 'Portrait', width: 512, height: 768 }, { id: 'square', label: 'Square', width: 512, height: 512 }],
};
// An image-to-image model keeps the photo's own size unless another is chosen: no width or height is sent (live
// 2026-11-30, a 512 photo was stretched to 1024 x 1024 because a size was always sent).
export const PHOTO_SIZE = { id: 'photo', label: "The photo's own", width: null, height: null };
export const sizeChoices = task => (makesVideo(task) ? SIZE_PRESETS.video : task === 'image-to-image' ? [PHOTO_SIZE, ...SIZE_PRESETS.image] : SIZE_PRESETS.image);
export const defaultSize = task => sizeChoices(task)[0].id;
export const VIDEO_SECONDS = { min: 1, max: 10, start: 4 };
export const VIDEO_FPS = { min: 8, max: 30, start: 16 };
const whole = value => (value === '' || value === null || value === undefined ? null : Number(value));
// The body of one generate call, or the field to fix and why: { body } | { error, field }. ``image`` is the photo's
// base64 (no data: prefix). The server checks every value again; this only saves a call that would be refused.
// How closely an image edit keeps to the photo (InstructPix2Pix's image guidance; media_gen_serve ``image_guidance``):
// 1 turns it off, higher keeps closer. Only an image-to-image model takes it; nothing is sent when it is left empty.
export const IMAGE_GUIDANCE = { min: 1, max: 10 };
export function generateBody({ prompt = '', negative = '', image = '', size = null, seconds = '', fps = '', seed = '', guidance = '' }, task) {
  const words = String(prompt).trim();
  if (!words) return { error: 'Describe what to make.', field: 'prompt' };
  if (needsPhoto(task) && !image) return { error: 'Choose the photo to start from.', field: 'image' };
  const body = { prompt: words };
  if (String(negative).trim()) body.negative_prompt = String(negative).trim();
  if (needsPhoto(task)) body.image = image;
  if (size && size.width && size.height) { body.width = size.width; body.height = size.height; }
  if (makesVideo(task)) {
    const s = whole(seconds) ?? VIDEO_SECONDS.start; const f = whole(fps) ?? VIDEO_FPS.start;
    if (!Number.isInteger(s) || s < VIDEO_SECONDS.min || s > VIDEO_SECONDS.max) return { error: 'A video is 1 to 10 seconds long.', field: 'seconds' };
    if (!Number.isInteger(f) || f < VIDEO_FPS.min || f > VIDEO_FPS.max) return { error: 'Frames a second: 8 to 30.', field: 'fps' };
    body.seconds = s; body.fps = f;
  }
  if (task === 'image-to-image' && String(guidance ?? '').trim() !== '') {
    const g = Number(guidance);
    if (!Number.isFinite(g) || g < IMAGE_GUIDANCE.min || g > IMAGE_GUIDANCE.max) return { error: 'How closely it keeps to the photo: a number from 1 to 10.', field: 'image_guidance' };
    body.image_guidance = g;
  }
  const n = whole(seed);
  if (n !== null) {
    if (!Number.isInteger(n) || n < 0 || n > 4294967295) return { error: 'A seed is a whole number from 0 to 4294967295.', field: 'seed' };
    body.seed = n;
  }
  return { body };
}

// The body of one try-on, or the field to fix and why: { body } | { error, field }. ``person`` and ``garment`` are the
// photos' base64 (no data: prefix). The server checks every value again; this only saves a call that would be refused.
export function tryOnBody({ person = '', garment = '', category = '', garmentType = 'model', seed = '' }) {
  if (!person) return { error: 'Choose a photo of the person to dress.', field: 'person_image' };
  if (!garment) return { error: 'Choose a photo of the garment.', field: 'garment_image' };
  if (!TRY_ON_CATEGORIES.some(item => item.id === category)) return { error: 'Choose what the garment is.', field: 'category' };
  if (!GARMENT_PHOTO_TYPES.some(item => item.id === garmentType)) return { error: 'Choose how the garment is photographed.', field: 'garment_photo_type' };
  const body = { person_image: person, garment_image: garment, category, garment_photo_type: garmentType };
  const n = whole(seed);
  if (n !== null) {
    if (!Number.isInteger(n) || n < 0 || n > 2147483647) return { error: 'A seed is a whole number from 0 to 2147483647.', field: 'seed' };
    body.seed = n;
  }
  return { body };
}

// API keys made in a model's Use dialog (backend model_keys.py): an app named by the person, with one key for that
// model. The key itself comes back once, from ``make``; the list holds its hint only.
export const modelKeysApi = {
  list: model => apiFetch(`${APP}/workspace/model-keys/?${query({ model })}`),
  make: (model, name) => apiFetch(`${APP}/workspace/model-keys/`, { method: 'POST', body: { model, name } }),
  revoke: id => apiFetch(`${APP}/workspace/model-keys/${enc(id)}/revoke/`, { method: 'POST', body: {} }),
};

// The Deployments overview's time ranges, as the backend names them (app_api.py DEPLOYMENT_RANGES).
export const RUN_RANGES = [['1w', '1W'], ['2w', '2W'], ['1m', '1M'], ['all', 'All Time']];
export const API_REFERENCE = '/dashboard/help-center/api-reference';

// The overview's area chart: points {day, answered} drawn in a width × height box as a smooth curve that never dips
// below zero or overshoots a peak (monotone cubic, Fritsch–Carlson). Answers the line and area paths, the x and y of
// each point (for the hover readout) and the largest value.
export function runsChart(series, width = 1000, height = 200, pad = 8) {
  const n = series.length;
  if (!n) return { line: '', area: '', xs: [], ys: [], max: 0 };
  const max = Math.max(0, ...series.map(p => p.answered || 0));
  const xs = series.map((_, i) => (n === 1 ? width / 2 : (i * width) / (n - 1)));
  const ys = series.map(p => height - pad - (max ? ((p.answered || 0) / max) * (height - 2 * pad) : 0));
  const round = v => Math.round(v * 100) / 100;
  if (n === 1) {
    const line = `M0,${round(ys[0])} L${width},${round(ys[0])}`;
    return { line, area: `${line} L${width},${height} L0,${height} Z`, xs, ys, max };
  }
  const slopes = xs.slice(1).map((x, i) => (ys[i + 1] - ys[i]) / (x - xs[i]));
  const tangents = xs.map((_, i) => (i === 0 ? slopes[0] : i === n - 1 ? slopes[n - 2]
    : slopes[i - 1] * slopes[i] <= 0 ? 0 : (slopes[i - 1] + slopes[i]) / 2));
  slopes.forEach((d, i) => {
    if (d === 0) { tangents[i] = 0; tangents[i + 1] = 0; return; }
    const a = tangents[i] / d; const b = tangents[i + 1] / d; const s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); tangents[i] = t * a * d; tangents[i + 1] = t * b * d; }
  });
  let line = `M${round(xs[0])},${round(ys[0])}`;
  for (let i = 0; i < n - 1; i += 1) {
    const third = (xs[i + 1] - xs[i]) / 3;
    line += ` C${round(xs[i] + third)},${round(ys[i] + tangents[i] * third)} ${round(xs[i + 1] - third)},${round(ys[i + 1] - tangents[i + 1] * third)} ${round(xs[i + 1])},${round(ys[i + 1])}`;
  }
  return { line, area: `${line} L${width},${height} L0,${height} Z`, xs, ys, max };
}

// A point of the overview in words: "20 Oct" for a day, "week of 13 Oct" for a week.
export function runsDay(iso, bucket = 'day') {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const text = new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return bucket === 'week' ? `week of ${text}` : text;
}

// Where a workspace page opens one of a project's own pages: App.vue follows this address (notifications.readDeepLink).
export const projectLink = (ref, page) => `#project/${enc(ref)}/${page}`;

// Trying a published model is three steps, in this order. A model made ready once stays ready: its first step is done.
export const TRY_STEPS = [
  ['preparing', 'Make it ready', 'Its published weights are turned into the form this server answers from. About a minute, and only once.'],
  ['starting', 'Start its test server', 'The machine you chose is started and the model is loaded on it: getting the machine takes 20 to 30 seconds, loading the model a few minutes.'],
  ['ready', 'Try a photo', 'Choose a photo: what the model finds is drawn on it. The photo is not kept.'],
];

// The last step in the words of what one call takes (WorkspaceModels' ``openUnit``): a text-to-speech model is tried
// with words, never "a photo". A unit not listed keeps the photo's words.
export const TRY_LAST_STEP = {
  photo: ['Try a photo', 'Choose a photo: what the model finds is drawn on it. The photo is not kept.'],
  text: ['Try some text', 'Write the text: its answer shows here. The text is not kept.'],
  recording: ['Try a recording', 'Choose a recording: what it hears is written out. The recording is not kept.'],
  clip: ['Try a clip', 'Choose a clip: what happens in it shows here. The clip is not kept.'],
  'table row': ['Try some rows', 'Type or paste table rows: a prediction for each row shows here. The rows are not kept.'],
  series: ['Try a series', 'Type or paste the values: the forecast shows here. The values are not kept.'],
  message: ['Try a message', 'Write a message: its answer shows here.'],
  image: ['Try an image', 'Write what the image should show: the image it makes shows here.'],
  video: ['Try a video', 'Write what the video should show: the video it makes shows here.'],
  'try-on': ['Try it on', 'Choose a photo of a person and of a garment: the person wearing it shows here.'],
};

export function trySteps(state, unit = 'photo') {
  const order = TRY_STEPS.map(([key]) => key);
  const made = state?.published?.state === 'ready';
  const at = order.indexOf(state?.phase);
  const last = TRY_LAST_STEP[unit] || TRY_LAST_STEP.photo;
  return TRY_STEPS.map(([key, stepLabel, stepHint], index) => {
    const [label, hint] = key === 'ready' ? last : [stepLabel, stepHint];
    let now = 'next';
    if (at >= 0) now = index < at ? 'done' : index === at ? (key === 'ready' ? 'done' : 'now') : 'next';
    else if (index === 0 && made) now = 'done';
    if (index === 0 && state?.phase === 'failed') now = 'failed';
    return { key, label, hint, state: now };
  });
}

// An environment of the Deployments page in words, with a badge tone.
export function environmentState(environment) {
  if (environment.live) return environment.live.healthy === false ? ['amber', 'Not answering'] : ['green', 'Live'];
  if (environment.starting) return ['purple', 'Starting'];
  if (environment.stopped) return ['neutral', 'Stopped'];
  return ['neutral', 'Not deployed'];
}

export const modelName = model => (model ? `${[model.name, model.version].filter(Boolean).join(' ')}${model.smoke ? ' (smoke test)' : ''}` : '');

// How long ago a moment was, as a person says it; a date once it is more than a week ago.
export function timeAgo(iso, now = Date.now()) {
  if (!iso) return '';
  const seconds = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return 'just now';
  const [value, unit] = seconds < 3600 ? [Math.floor(seconds / 60), 'minute'] : seconds < 86400 ? [Math.floor(seconds / 3600), 'hour'] : [Math.floor(seconds / 86400), 'day'];
  if (unit === 'day' && value > 7) return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  return `${value} ${unit}${value === 1 ? '' : 's'} ago`;
}

export function bytesText(bytes) {
  if (bytes === null || bytes === undefined) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// The AADML pages a Workspace Settings entry opens, outside this page. The others are pages or dialogs of their own.
// Named as AADML names them (owner, 2026-11-09: there are no plans and no credits; usage is charged to the balance).
export const SETTINGS_PAGES = { 'Billing': '/dashboard/billing', 'Usage': '/dashboard/settings/usage' };

// A workflow of AADML's builder: its own page there, and where new ones are made.
export const workflowLink = id => `/dashboard/workflow-builder/${enc(id)}`;
export const WORKFLOW_BUILDER = '/dashboard/workflow-builder';
export const WORKFLOW_RUNS = '/dashboard/workflow-runs';
export const AADML_CHAT = '/dashboard/chat/new';

// A notification's link opens here when it is a page of this UI (only its hash changes), else it is followed.
export function openLink(link, where = globalThis.location) {
  if (!link) return;
  const [path, hash] = link.split('#');
  if (hash !== undefined && (path === '' || path === where.pathname)) where.hash = hash;
  else where.assign(link);
}
