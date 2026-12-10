// Your machines: machines the person owns, managed by AADML (backend: training_models_data/machines.py and machines_api.py —
// workspace/machines/, workspace/machines/<id>/remove/, .../projects/, .../serve/, .../discover/,
// workspace/machine-jobs/<id>/stop/).
// Every rule is the backend's: who may add or remove a machine, the join code (shown once, 10 minutes), which jobs a
// machine is given. These helpers only pick what to show and put it in words.
import { apiFetch } from './client.js';
import { isUuid } from '../ids.js';

const APP = '/training-data/app';

export const machinesApi = {
  list: () => apiFetch(`${APP}/workspace/machines/`),
  // A join code and the one command that holds it. Shown once: the page keeps it only while the panel is open.
  // The name the person gives the machine goes with the code; the machine gets it when it joins.
  add: ({ machineName = '', projects = [] } = {}) => apiFetch(`${APP}/workspace/machines/`, { method: 'POST', body: { machine_name: machineName, projects } }),
  // Rename a machine (an Admin of its workspace): the server checks the name and that the workspace has no other like it.
  rename: (id, machineName) => apiFetch(`${APP}/workspace/machines/${encodeURIComponent(id)}/`, { method: 'PATCH', body: { machine_name: machineName } }),
  remove: id => apiFetch(`${APP}/workspace/machines/${encodeURIComponent(id)}/remove/`, { method: 'POST', body: {} }),
  setProjects: (id, projects) => apiFetch(`${APP}/workspace/machines/${encodeURIComponent(id)}/projects/`, { method: 'POST', body: { projects } }),
  // Look for cameras on the machine's network (an Admin; agent 1.6.0): one search a machine at a time, then its answer.
  discover: id => apiFetch(`${APP}/workspace/machines/${encodeURIComponent(id)}/discover/`, { method: 'POST', body: {} }),
  discovery: (id, job) => apiFetch(`${APP}/workspace/machines/${encodeURIComponent(id)}/discover/${encodeURIComponent(job)}/`),
  // The machine agent's own log (an Admin; agent 1.9.3): {id, name, lines, total, updated_at, agent_version}.
  log: (id, lines = AGENT_LOG_LINES) => apiFetch(`${APP}/workspace/machines/${encodeURIComponent(id)}/log/?lines=${encodeURIComponent(lines)}`),
  // Machine diagnostics (an Admin; agent 1.9.7, ADM-1394): one fixed read-only look, answered by the machine.
  // POST -> 202 {request_id, request}; GET -> {request: {id, action, arguments, state, said, answer, ...}}.
  diagnose: (id, action, args = {}) => apiFetch(`${APP}/workspace/machines/${encodeURIComponent(id)}/diagnose/`, { method: 'POST', body: { action, arguments: args } }),
  diagnosis: (id, requestId) => apiFetch(`${APP}/workspace/machines/${encodeURIComponent(id)}/diagnose/${encodeURIComponent(requestId)}/`),
  // Machine maintenance (an Admin; agent 1.9.12): a CHANGE, never a diagnostic. Removes the AADML images and leftover
  // containers the person confirmed from the `images` diagnostic's list. POST -> 202 {request_id, request}; read back
  // with `diagnosis`.
  maintain: (id, action, args = {}) => apiFetch(`${APP}/workspace/machines/${encodeURIComponent(id)}/maintain/`, { method: 'POST', body: { action, arguments: args } }),
  // A machine paused for its disk takes work again (an Admin; ADM-1526): only once its disk is below the resume line.
  // -> {machine}; 409 with the reason otherwise.
  resume: id => apiFetch(`${APP}/workspace/machines/${encodeURIComponent(id)}/resume/`, { method: 'POST', body: {} }),
};

// ── a machine's name (owner, 2026-11-30) ─────────────────────────────────────────────────────────────────────────
// How a machine is named everywhere: the server's label, "TITAN (3198bb)" (machines_models.Machine.label). Never formatted
// here; only a row from before the label falls back to the id.
export const machineLabel = machine => String(machine?.label || machine?.name || '');
export const MACHINE_NAME_MAX = 40;
// What is wrong with a name typed for a machine, in words ('' when it may be sent). The server checks again, and alone
// knows whether the workspace already uses the name.
export function machineNameProblem(value) {
  const name = String(value ?? '').trim();
  if (!name) return 'Give the machine a name, for example "TITAN" or "RTX 3070".';
  if ([...name].some(ch => ch < ' ' || (ch >= '\x7f' && ch <= '\x9f'))) return 'A machine name is plain text: no tabs, line breaks or control characters.';
  if (name.length > MACHINE_NAME_MAX) return `A machine name is at most ${MACHINE_NAME_MAX} characters.`;
  return '';
}

// ── the agent's own log (backend: machines.agent_log; agent 1.9.3 sends it with each heartbeat) ──────────────────
export const AGENT_LOG_AGENT = '1.9.3';
// How many of its newest lines the page asks for, and how often it reads them again while the fold is open.
export const AGENT_LOG_LINES = 300;
export const AGENT_LOG_REFRESH_MS = 10000;
// What the fold says when the machine has sent no line ('' when it has some).
export function agentLogEmpty(answer, machine) {
  if (answer?.lines?.length) return '';
  if (!agentAtLeast(machine?.agent_version || answer?.agent_version, AGENT_LOG_AGENT)) {
    return `This machine sends its log from agent ${AGENT_LOG_AGENT}. It runs ${machine?.agent_version || answer?.agent_version || 'an older agent'}; it updates itself when it is idle.`;
  }
  return "No line of the agent's log has come yet. It comes with the machine's next heartbeat (every 30 seconds).";
}
// "Updated 2 minutes ago" for the log's newest heartbeat, or '' when none came.
export function agentLogUpdated(iso, now = Date.now()) {
  if (Number.isNaN(Date.parse(iso || ''))) return '';
  return lastSeen(iso, now).replace(/^Seen/, 'Updated');
}

// ── finding cameras on a machine's network (backend: machines.camera_discover, discovery_row) ───────────────────────
// The agent that looks for cameras (machines.CAMERA_DISCOVER_AGENT).
export const DISCOVER_AGENT = '1.6.0';
const versionParts = v => String(v || '').split('.').slice(0, 3).map(n => (/^\d+$/.test(n) ? Number(n) : NaN));
export function agentAtLeast(have, wanted) {
  const a = versionParts(have); const b = versionParts(wanted);
  if (a.length < 3 || a.some(Number.isNaN)) return false;
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i] > b[i];
  return true;
}
// Why the machine cannot look for cameras now, in words ('' when it can). The server decides again on every search.
export function discoverWhy(machine) {
  if (!machine) return '';
  if (machine.state !== 'online') return `${machineLabel(machine)} is offline: start it, then look for cameras.`;
  if (!agentAtLeast(machine.agent_version, DISCOVER_AGENT)) {
    return `${machineLabel(machine)} runs agent ${machine.agent_version || 'of an older release'}: looking for cameras needs ${DISCOVER_AGENT} or later. It updates itself when it is idle; meanwhile, type the camera's address.`;
  }
  return '';
}
const HOSTNAME = /^(?=.{1,253}$)[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;
const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const plainHost = host => {
  const text = String(host || '').trim();
  if (IPV4.test(text)) return text;
  return HOSTNAME.test(text) && !/^[\d.]+$/.test(text) ? text.toLowerCase() : '';
};
// The address a found camera is added with: its host on RTSP's port. The person completes its stream path and
// credentials (a camera's ONVIF answer does not say them); '' for a host that is not one.
export function foundAddress(camera) {
  const host = plainHost(camera?.host);
  return host ? `rtsp://${host}:554/` : '';
}
// A found camera in one line: its name and model when it gave them, and its address on the network.
export function foundLine(camera) {
  const host = plainHost(camera?.host);
  const parts = [camera?.name, camera?.hardware].map(v => String(v || '').trim()).filter(Boolean);
  return parts.length ? `${parts.join(' · ')} (${host})` : host;
}
export const FOUND_NEXT = "Complete the camera's stream path (as its settings or recorder show it, for example /stream1) and its user name and password.";

// A machine's state as a badge: [tone, words].
export function machineState(machine) {
  if (machine?.state === 'online') return ['green', 'Online'];
  if (machine?.state === 'offline') return ['neutral', 'Offline'];
  return ['neutral', 'Removed'];
}

const gb = value => (Number.isFinite(Number(value)) && Number(value) > 0 ? `${Number(value) % 1 ? Number(value).toFixed(1) : Number(value)} GB` : '');

// What the machine has, in words: "8 CPUs, 32 GB memory, 200 GB free disk" and its GPUs (or "no GPU").
export function capabilityLine(capabilities) {
  const c = capabilities || {};
  const parts = [];
  if (c.cpus) parts.push(`${c.cpus} CPU${Number(c.cpus) === 1 ? '' : 's'}`);
  if (gb(c.memory_gb)) parts.push(`${gb(c.memory_gb)} memory`);
  if (gb(c.disk_gb)) parts.push(`${gb(c.disk_gb)} free disk`);
  const gpus = Array.isArray(c.gpus) ? c.gpus : [];
  parts.push(gpus.length ? gpus.map(g => (gb(g?.memory_gb) ? `${g?.name || 'GPU'} (${gb(g.memory_gb)})` : g?.name || 'GPU')).join(', ') : 'no GPU');
  return parts.join(', ');
}

// When the machine last sent its heartbeat.
export function lastSeen(iso, now = Date.now()) {
  const at = Date.parse(iso || '');
  if (Number.isNaN(at)) return 'Not seen yet';
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 60) return 'Seen just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `Seen ${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `Seen ${hours} hour${hours === 1 ? '' : 's'} ago`;
  return `Seen ${Math.round(hours / 24)} days ago`;
}

// Whole seconds a join code still works, 0 once it has expired or when the time cannot be read.
export function secondsLeft(expiresAt, now = Date.now()) {
  const end = Date.parse(expiresAt || '');
  if (Number.isNaN(end)) return 0;
  return Math.max(0, Math.floor((end - now) / 1000));
}

// The line under the command.
export function expiryLine(expiresAt, now = Date.now()) {
  const left = secondsLeft(expiresAt, now);
  if (!left) return 'This code has expired. Make a new one to add the machine.';
  const minutes = Math.ceil(left / 60);
  return minutes <= 1 ? 'This code works for less than a minute more, once.' : `This code works for ${minutes} more minutes, once.`;
}

// A machine key, an app key, an authorization header or a cloud key would make a command a secret. The command only
// ever holds the join code, which works once and for 10 minutes; anything else in it is never shown.
const SECRET = [/\baadml_mk_/, /\baadml_job_/, /\baadml_app_/, /\btmd_[A-Za-z0-9]/, /authorization\s*:/i, /\bbearer\s+\S/i,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/, /X-Amz-(?:Signature|Credential|Security-Token)/i];
export const containsSecret = text => SECRET.some(pattern => pattern.test(String(text ?? '')));

// The command to show for this machine (with or without its NVIDIA GPU), or '' when there is none or it is not safe.
export function commandFor(added, gpu = true) {
  const text = String((gpu ? added?.command : added?.command_cpu) || '').trim();
  if (!text.startsWith('docker run ') || !/-e AADML_JOIN=aadml_join_/.test(text) || containsSecret(text)) return '';
  return text;
}

// The terminals the command is shown for. Git Bash on Windows (MSYS) rewrites every argument that looks like a Unix
// path into a Windows one, so `-v /var/run/docker.sock:/var/run/docker.sock` reached Docker as a path under Git's own
// folder and the agent found no Docker socket and restarted forever (2026-11-10). MSYS_NO_PATHCONV=1 stops that for the
// one command; PowerShell, cmd, Linux and macOS pass the paths as written, and in PowerShell the prefix is an error.
// Checked on Windows 2026-11-10 by printing what each terminal hands to the program: cmd, PowerShell (and the Docker
// Desktop terminal, which opens one of them) pass the paths as written; Git Bash rewrites them unless the prefix is
// there, and in cmd or PowerShell the prefix itself is an error ("not recognized"). Linux and Mac shells pass them
// as written.
export const SHELLS = [
  { value: 'powershell', label: 'PowerShell', hint: 'Windows' },
  { value: 'cmd', label: 'Command Prompt (cmd)', hint: 'Windows' },
  { value: 'docker', label: 'Docker Desktop terminal', hint: 'Windows or Mac' },
  { value: 'gitbash', label: 'Git Bash', hint: 'Windows' },
  { value: 'unix', label: 'Terminal', hint: 'Linux or Mac' },
];
export function commandForShell(command, shell) {
  const text = String(command || '').trim();
  if (!text) return '';
  return shell === 'gitbash' ? `MSYS_NO_PATHCONV=1 ${text}` : text;
}
// The terminal to start on: PowerShell on Windows, the usual terminal elsewhere. The person can change it.
export function defaultShell(platform = globalThis.navigator?.userAgentData?.platform || globalThis.navigator?.platform || '') {
  return /win/i.test(String(platform)) ? 'powershell' : 'unix';
}

// A project a machine was limited to that has since gone to the Trash is named so (the server's `trashed`).
const TRASHED = ' (in the Trash)';
const projectName = p => `${p.name}${p.trashed ? TRASHED : ''}`;

// The projects a machine works for, in words.
export function projectsLine(machine) {
  const names = (machine?.projects || []).filter(p => p?.name).map(projectName);
  return names.length ? `Only ${names.join(', ')}` : 'Every project';
}

// ── "Projects it works for" (an Admin; backend machines_api.machine_projects, machines.set_projects) ──────────────
// The checklist: the workspace's projects this person has a role in (the page's `projects`), then the machine's own
// chosen projects that are not among them (`hidden`), so a save never drops a project the person cannot see. One in
// the Trash (`trashed`) is shown so but cannot be ticked, and is not among what is ticked to begin with
// (`projectsChosen`): the server drops it from the machine's list when the choice is saved.
export function projectChoices(pageProjects, machine) {
  const row = p => ({ id: p.id, name: String(p.name || 'A project'), trashed: !!p.trashed });
  const listed = (pageProjects || []).filter(p => p && p.id != null).map(p => ({ ...row(p), hidden: false }));
  const seen = new Set(listed.map(p => String(p.id)));
  const others = (machine?.projects || []).filter(p => p && p.id != null && !seen.has(String(p.id))).map(p => ({ ...row(p), hidden: !p.trashed }));
  return [...listed, ...others];
}
export const projectsChosen = machine => (machine?.projects || []).filter(p => p && p.id != null && !p.trashed).map(p => p.id);
export const TRASHED_NOTE = 'A project in the Trash is taken off this machine\'s list when you save.';
// What Save sends: [] for every project, else the chosen project ids (UUIDs, ADM-1452); null when "Only the projects I
// choose" has none chosen (nothing may be saved: an empty list would mean every project).
export function projectsToSave(mode, chosen) {
  if (mode === 'every') return [];
  const ids = [...new Set((chosen || []).filter(isUuid))];
  return ids.length ? ids : null;
}
// What the page says once the choice is saved, from the machine's row the server answered.
export function projectsSaid(machine) {
  const names = (machine?.projects || []).filter(p => p?.name).map(projectName);
  return `${machineLabel(machine)} works ${names.length ? `only for ${names.join(', ')}` : 'for every project'}.`;
}

// A job's state as a badge: [tone, words].
export function jobState(job) {
  if (job?.stopping) return ['neutral', 'Stopping'];
  if (job?.state === 'running') return job.kind === 'serve' && job.health?.ok === false ? ['neutral', 'Not answering'] : ['green', job.kind === 'serve' ? 'Running' : 'Training'];
  if (job?.state === 'queued') return ['purple', 'Waiting for the machine'];
  if (job?.state === 'uploaded') return ['purple', 'Checking the result'];
  if (job?.state === 'failed') return ['neutral', 'Failed'];
  if (job?.state === 'stopped') return ['neutral', 'Stopped'];
  return ['green', 'Done'];
}

export const isActive = job => ['queued', 'running', 'uploaded'].includes(job?.state);

// What a machine needs, in words, on both the Your machines page and the Edge Devices tab. Each line is a fact of the
// backend or the images: the agent speaks Docker Engine API 1.43 (Docker 24); the images are built for linux/amd64; a
// model runs with 4 GB of memory and 2 processors (machines.payload); training is offered on 8 GB and 30 GB free disk
// (machines.FIT_MEMORY_GB, FIT_DISK_GB); the GPU is given to a job through NVIDIA's container runtime.
export const MACHINE_NEEDS = [
  { id: 'docker', title: 'Linux, Windows or an Intel Mac, with Docker 24 or newer', text: 'Linux: Docker Engine. Windows 10 or 11, or a Mac with an Intel processor: Docker Desktop (Linux containers). docker run must work in a terminal on the machine. Docker Desktop gives its Linux VM part of the memory: give it 8 GB or more to train.' },
  { id: 'cpu', title: 'A 64-bit Intel or AMD processor (x86-64)', text: 'ARM machines, such as a Raspberry Pi or an Apple silicon Mac, cannot run the images yet.' },
  { id: 'memory', title: '4 GB of free memory to run a model', text: 'To train on the machine as well: 8 GB of memory and 30 GB of free disk.' },
  { id: 'gpu', title: 'An NVIDIA GPU for training, if you have one', text: 'Optional. It needs the NVIDIA driver and the NVIDIA Container Toolkit. Running a model needs no GPU.' },
];

// The checks a person runs on the machine when something is wrong. The GPU check pulls from public.ecr.aws, a host the
// machine already reaches, not Docker Hub. Each one only reads, except ``clean``, which removes
// the agent, its volume (and the machine key in it) and the job containers it started. The agent's container is
// aadml-machine, or aadml-machine-<digest> once it has updated itself (ml/machine_agent/agent.py update), so it is found
// by that part of its name; the job containers carry the label aadml.job (ml/machine_agent/jobs.py).
export const MACHINE_COMMANDS = {
  docker: 'docker info --format "{{.ServerVersion}} {{.Architecture}}"',
  logs: 'docker logs --tail 50 $(docker ps -aq --filter name=aadml-machine | head -n 1)',
  gpu: 'docker run --rm --gpus all public.ecr.aws/ubuntu/ubuntu:24.04 nvidia-smi',
  clean: 'docker rm -f $(docker ps -aq --filter name=aadml-machine) $(docker ps -aq --filter label=aadml.job); docker volume rm aadml-machine',
};

// The command that checks the machine reaches one host over HTTPS: it prints the HTTP status only (any number means
// the host was reached; 000 means it was not).
export const reachCommand = host => (/^[A-Za-z0-9.-]{1,253}$/.test(String(host || '')) ? `curl -sS -o /dev/null -w "%{http_code}\\n" https://${host}/` : '');

// The machines in one line for the Edge tab's first step: [tone, words].
export function machinesLine(machines) {
  const list = (Array.isArray(machines) ? machines : []).filter(m => m && m.state !== 'removed');
  const online = list.filter(m => m.state === 'online');
  if (!list.length) return ['waiting', 'No machine yet.'];
  if (online.length === list.length) return ['done', list.length === 1 ? `${machineLabel(online[0])} is online.` : `${online.length} machines are online.`];
  if (online.length) return ['done', `${online.length} of ${list.length} machines are online.`];
  return ['attention', list.length === 1 ? `${machineLabel(list[0])} is offline.` : `${list.length} machines, all offline.`];
}

// ── machine diagnostics (backend: machine_diagnostics.py; agent 1.9.7: ml/machine_agent/diagnose.py) ─────────────
// A FIXED read-only set: the machine's AADML containers, one's log tail, how one ended, the machine's figures, the
// agent's own log. The backend checks every request again; these helpers only pick what to show and put it in words.
export const DIAGNOSE_AGENT = '1.9.7';
export const DIAGNOSE_LINES = [50, 200, 500, 2000];
export const DIAGNOSE_DEFAULT_LINES = 200;
// How often a request is read again while the machine answers, and how many times before the page stops waiting.
export const DIAGNOSE_POLL_MS = 1000;
export const DIAGNOSE_TRIES = 30;
// Why the machine cannot be asked now, in words ('' when it can).
export function diagnoseWhy(machine) {
  if (!machine) return '';
  if (machine.state !== 'online') return `${machineLabel(machine)} is offline. Diagnostics work once it is back online.`;
  if (!(machine.diagnostics ?? agentAtLeast(machine.agent_version, DIAGNOSE_AGENT))) {
    const needs = machine.diagnostics_agent || DIAGNOSE_AGENT;
    return `Diagnostics need agent ${needs}. ${machineLabel(machine)} runs ${machine.agent_version || 'an older agent'}; it updates itself when it is idle.`;
  }
  return '';
}
// Ask the machine and wait for its answer: the request as the backend last said it (answered, refused, expired, or
// still pending once the tries are used up). `sleep` is passed in so a test needs no clock.
// `change` (machine maintenance, agent 1.9.12) asks through `maintain` instead: the same request, read back the same way.
export async function runDiagnostic(api, machineId, action, args = {}, { sleep = ms => new Promise(r => setTimeout(r, ms)), tries = DIAGNOSE_TRIES, isGone = () => false, change = false, pollMs = DIAGNOSE_POLL_MS } = {}) {
  const made = await (change ? api.maintain : api.diagnose)(machineId, action, args);
  let request = made?.request || { id: made?.request_id, state: 'pending' };
  for (let i = 0; i < tries && request?.state === 'pending' && !isGone(); i += 1) {
    await sleep(pollMs);
    if (isGone()) break;
    request = (await api.diagnosis(machineId, made.request_id))?.request || request;
  }
  return request;
}
// What a request that gave no answer says ('' once answered).
export function diagnosticWords(request) {
  if (!request || request.state === 'answered') return '';
  if (request.state === 'pending') return 'The machine has not answered yet. It may be busy or its connection slow; try again.';
  return String(request.said || (request.state === 'expired' ? 'The machine did not answer in time.' : 'The machine refused it.'));
}
// A container's state as a badge: [tone, words].
export function containerState(container) {
  const state = String(container?.state || '');
  if (state === 'running') return ['green', 'Running'];
  if (state === 'restarting') return ['purple', 'Restarting'];
  if (state === 'exited' || state === 'dead') {
    if (container?.oom_killed) return ['neutral', 'Out of memory'];
    return ['neutral', Number.isInteger(container?.exit_code) ? `Exited (${container.exit_code})` : 'Exited'];
  }
  return ['neutral', state ? state[0].toUpperCase() + state.slice(1) : 'Unknown'];
}
// What a container is for, from the labels the agent set: "Model server, job 292".
const KIND_WORDS = { try: 'Model server', serve: 'Served model', train: 'Training job', camera: 'Camera job', platform: 'Platform step', agent: 'Agent' };
export function containerWhat(container) {
  const labels = container?.labels || {};
  const kind = KIND_WORDS[labels['aadml.kind']] || 'AADML container';
  return labels['aadml.job'] ? `${kind}, job ${labels['aadml.job']}` : kind;
}
// How a container ended, in one line.
export function endedLine(answer) {
  const c = answer?.container || {};
  if (answer?.said) return String(answer.said);
  if (c.oom_killed) return 'The machine ran out of memory, so Docker stopped it.';
  if (Number.isInteger(c.exit_code)) return c.exit_code === 0 ? 'It ended normally (exit code 0).' : `It ended with exit code ${c.exit_code}.`;
  return 'Docker did not say how it ended.';
}
// The machine's figures in lines: GPUs, disk, memory, CPUs, the agent and Docker.
export function systemLines(answer) {
  if (!answer) return [];
  const lines = [];
  const gpus = Array.isArray(answer.gpus) ? answer.gpus : [];
  if (!gpus.length) lines.push(['GPU', 'None the agent can use']);
  gpus.forEach((g, i) => {
    const parts = [g?.name || 'GPU'];
    if (gb(g?.free_gb) && gb(g?.memory_gb)) parts.push(`${gb(g.free_gb)} free of ${gb(g.memory_gb)}`);
    else if (gb(g?.memory_gb)) parts.push(gb(g.memory_gb));
    if (Number.isInteger(g?.utilization_percent)) parts.push(`${g.utilization_percent}% busy`);
    lines.push([gpus.length > 1 ? `GPU ${i + 1}` : 'GPU', parts.join(', ')]);
  });
  if (gb(answer.disk?.free_gb)) lines.push(['Disk', `${gb(answer.disk.free_gb)} free${gb(answer.disk?.total_gb) ? ` of ${gb(answer.disk.total_gb)}` : ''}`]);
  if (gb(answer.memory?.total_gb)) lines.push(['Memory', `${gb(answer.memory.available_gb) || '0 GB'} available of ${gb(answer.memory.total_gb)}`]);
  if (answer.cpus) lines.push(['CPUs', String(answer.cpus)]);
  if (answer.agent?.version) lines.push(['Agent', answer.agent.version]);
  const docker = answer.docker || {};
  lines.push(['Docker', docker.answers ? `Answers, version ${docker.version?.Version || docker.info?.ServerVersion || 'unknown'}${docker.info?.OperatingSystem ? ` on ${docker.info.OperatingSystem}` : ''}` : `Does not answer${docker.error ? `: ${docker.error}` : ''}`]);
  return lines;
}

// ── machine maintenance (backend: machine_diagnostics.CHANGES; agent 1.9.12: ml/machine_agent/maintain.py) ─────────
// The `images` diagnostic lists AADML's own images on the machine with what uses each; the CHANGE `remove_unused`
// removes the ones the person confirmed that are still unused when the machine runs it. The backend and the agent
// check every request again; these helpers only pick what to show and put it in words.
export const MAINTAIN_AGENT = '1.9.12';
// A removal of many gigabytes takes minutes: the page reads it every 2 seconds for up to 20 minutes.
export const MAINTAIN_POLL_MS = 2000;
export const MAINTAIN_TRIES = 600;
// Why the machine's images cannot be listed or removed now, in words ('' when they can).
export function cleanupWhy(machine) {
  if (!machine) return '';
  if (machine.state !== 'online') return `${machineLabel(machine)} is offline. Its images can be listed once it is back online.`;
  if (!(machine.maintenance ?? agentAtLeast(machine.agent_version, MAINTAIN_AGENT))) {
    const needs = machine.maintenance_agent || MAINTAIN_AGENT;
    return `Removing unused images needs agent ${needs}. ${machineLabel(machine)} runs ${machine.agent_version || 'an older agent'}; it updates itself first, when it is idle.`;
  }
  return '';
}
// Bytes in words: "9.3 GB", "512 MB", "0 bytes".
export function bytesWords(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return '0 bytes';
  const units = [['TB', 1024 ** 4], ['GB', 1024 ** 3], ['MB', 1024 ** 2], ['KB', 1024]];
  for (const [unit, size] of units) {
    if (n >= size) {
      const shown = n / size;
      return `${shown >= 100 ? Math.round(shown) : Number(shown.toFixed(1))} ${unit}`;
    }
  }
  return `${Math.round(n)} bytes`;
}
// An image's name to show: its repository's last part and tag or short digest ("aadml-hf-photo @ 1a2b3c4d5e6f").
export function imageName(image) {
  const name = String((image?.names || [])[0] || image?.id || '');
  const [repository, digest] = name.split('@');
  const last = repository.split('/').pop() || repository;
  if (digest) return `${last} @ ${digest.replace(/^sha256:/, '').slice(0, 12)}`;
  return last;
}
// What the list says would go: the unused images and the leftover containers, and the space at most freed.
export function cleanupPlan(answer) {
  const images = (answer?.images || []).filter(image => image && !image.in_use);
  const containers = Array.isArray(answer?.leftovers) ? answer.leftovers : [];
  const bytes = images.reduce((sum, image) => sum + (Number(image.size) || 0), 0);
  return { images, containers, bytes, empty: !images.length && !containers.length };
}
// What the machine did, in one line (an image removal, or a removal of kept model files and folders: ADM-1526).
export function removalLine(answer) {
  const count = key => answer?.removed?.[key]?.length || 0;
  const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const images = count('images');
  const containers = count('containers');
  const models = count('models') + count('sam3');
  const folders = count('folders');
  const freed = bytesWords(answer?.bytes_freed);
  const parts = [];
  const failed = answer?.failed?.length || 0;
  // Nothing went (it was already gone, or in use when the machine ran it): said so, never "Removed 0 images".
  if (!(images || models || folders || containers)) {
    return failed ? `Nothing was removed; ${failed} could not be removed and the reason is shown for each.`
      : 'Nothing was removed: it was already gone from the machine, or in use when the machine ran the removal.';
  }
  if (images) parts.push(plural(images, 'image'));
  if (models) parts.push(plural(models, 'model file'));
  if (folders) parts.push(plural(folders, 'job folder'));
  if (containers) parts.push(plural(containers, 'leftover container'));
  const said = `Removed ${parts.join(' and ')}, ${answer?.bytes_measured === false ? 'about ' : ''}${freed} freed.`;
  return failed ? `${said} ${failed} could not be removed; the reason is shown for each.` : said;
}

// ── the disk (backend: machines.disk_row, machine_diagnostics `disk` / `remove_files`; agent 1.12.0: disk.py) ──────────
// ADM-1526 (the owner, 2026-12-10): a machine whose disk is 95% full is PAUSED (no new work; what runs goes on) until an
// Admin frees disk and presses Resume below 90%. Pure waste is cleared by the agent itself; a model file is never removed
// unless an Admin chooses it here. The backend decides the pause and the resume; these helpers only put it in words.
export const DISK_AGENT = '1.12.0';
const percentWords = value => `${Math.round(Number(value))}%`;
// The disk line under a machine's name: null when there is nothing to say.
export function diskBanner(machine) {
  const disk = machine?.disk;
  if (!disk) return null;
  const free = gb(disk.free_gb);
  const size = free && gb(disk.total_gb) ? ` (${free} free of ${gb(disk.total_gb)})` : free ? ` (${free} free)` : '';
  if (disk.paused) {
    const now = Number.isFinite(Number(disk.used_percent)) && disk.used_percent !== null ? `${percentWords(disk.used_percent)} full` : 'nearly full';
    const next = disk.may_resume
      ? 'Its disk is below the line now: press Resume to give it work again.'
      : `Free disk under Disk space until it is below ${percentWords(disk.resume_below)}, then resume it.`;
    return { tone: 'paused', title: `Paused: its disk is ${now}${size}`, text: `It takes no new work; what it runs now goes on. ${next}` };
  }
  if (disk.warn) {
    return { tone: 'warn', title: `Its disk is ${percentWords(disk.used_percent)} full${size}`, text: `At ${percentWords(disk.pause_percent)} it pauses and takes no new work. Free disk under Disk space.` };
  }
  return null;
}
// Why the full disk list (models, images, folders) cannot be shown, in words ('' when it can). An older agent still
// lists its images (cleanupWhy).
export function diskToolsWhy(machine) {
  if (!machine) return '';
  if (machine.disk?.tools ?? agentAtLeast(machine.agent_version, DISK_AGENT)) return '';
  const needs = machine.disk?.tools_agent || DISK_AGENT;
  return `Listing the model files on the disk needs agent ${needs}. ${machineLabel(machine)} runs ${machine.agent_version || 'an older agent'}; it updates itself when it is idle.`;
}
// A kept model's title: the model it is of, else what it is.
export function modelTitle(row) {
  if (row?.name) return String(row.name);
  if (row?.kind === 'sam3') return 'SAM 3';
  return `Model file ${String(row?.id || '').slice(0, 12)}`;
}
// The kept model files as one row per model (ADM-1526, owner 2026-12-10: an Admin removes a model, not its files one by
// one): the files sharing the backend's `model` key (machine_diagnostics.name_models) go together, with their total size,
// the latest use, Ready when any is, In use when any is (then the model is not offered for removal). A file no job named
// stays a row of its own. Biggest first.
export function modelGroups(models) {
  const groups = new Map();
  for (const row of models || []) {
    const key = row?.model ? `model:${row.model}` : `file:${row?.kind}:${row?.id}`;
    let group = groups.get(key);
    if (!group) {
      group = { key, title: modelTitle(row), files: [], size: 0, last_used: '', ready: false, in_use: false };
      groups.set(key, group);
    }
    group.files.push(row);
    group.size += Number(row?.size) || 0;
    if ((Date.parse(row?.last_used || '') || 0) > (Date.parse(group.last_used || '') || 0)) group.last_used = row.last_used;
    group.ready = group.ready || !!row?.ready;
    group.in_use = group.in_use || !!row?.in_use;
  }
  return [...groups.values()].sort((a, b) => b.size - a.size);
}
// When it was last used: "today", "yesterday", "3 days ago", or the date.
export function lastUsedWords(iso, now = Date.now()) {
  const at = Date.parse(iso || '');
  if (!Number.isFinite(at)) return '';
  const days = Math.floor((now - at) / 86400000);
  if (days <= 0) return 'used today';
  if (days === 1) return 'used yesterday';
  if (days < 30) return `used ${days} days ago`;
  return `used ${new Date(at).toLocaleDateString()}`;
}
// The disk now, in one line, from the `disk` answer.
export function diskUseLine(disk) {
  const total = Number(disk?.total);
  const free = Number(disk?.free);
  if (!Number.isFinite(total) || total <= 0) return '';
  return `${bytesWords(free)} free of ${bytesWords(total)}${disk?.used_percent !== null && disk?.used_percent !== undefined ? `, ${percentWords(disk.used_percent)} full` : ''}.`;
}
