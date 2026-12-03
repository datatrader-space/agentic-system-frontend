// The workspace Deployments page's Cloud Streaming tab (backend: training_models_data/streaming_api.py —
// workspace/streams/, workspace/streams/<id>/, …/stop/, …/results/, and workspace/video-sources/ for the saved cameras,
// CLOUD_STREAMING_PLAN.md section 7). A photo model answers the frames of a video: an uploaded file, a stream address
// or a saved video source. Every rule is the backend's; the checks here only say early what it would say.
import { activeWorkspace, ApiError, apiFetch } from './client.js';
import { timeAgo, usdText } from './workspace.js';
import { usd } from './costBenchmark.js';

const APP = '/training-data/app';
const enc = encodeURIComponent;
// A start may carry a video of up to 100 MB: its upload gets far longer than a page read.
const UPLOAD_MS = 15 * 60 * 1000;
const SLOW = 60000;
// While a stream is queued or running, its view is read again this often.
export const POLL_MS = 2000;

export const streamingApi = {
  list: () => apiFetch(`${APP}/workspace/streams/`, { timeoutMs: SLOW }),
  get: id => apiFetch(`${APP}/workspace/streams/${enc(id)}/`),
  // An address or a saved source goes as JSON; a video as multipart, with the same fields. Only a saved source may run
  // continuously (until it is stopped, the balance runs out or the camera stops answering). `readCodes`: read the
  // barcodes of each frame too, or alone when there is no `model` (null: none is sent).
  // `detector`: the key of the hosted detector chosen (a camera model AADML hosts, never on AADML's server); `find`:
  // names SAM 3 finds in each frame ("person, red helmet"); `skipStill`: a frame nearly the same as the last one
  // answered is not sent (SMART_CAMERA_AI_PLAN.md Phase A). `workflow`: the id of a published frame workflow (one that
  // starts with "Each camera frame", VISION_WORKFLOWS_PLAN.md 5.2) that answers each frame instead of a model; the
  // project is still sent. One of model, detector, find and workflow at most. `soundModel`: the hosted sound model it
  // is listened with. `listenConsent` alone (ADM-1448 Phase 2): the chosen workflow has a Sounds heard step, which
  // listens with its own sound model; the stream sends only the consent, never a sound model of its own.
  // `onMachine` (ADM-1448 Phase 5, backend machine_frames.start): the workflow runs ON the machine of a connector camera
  // (a saved camera of the person's connected machine); sent only with a saved source and a workflow, nothing else.
  start: ({ project, model, fps, address, file, source, continuous, readCodes, recording, detector, find, skipStill, listen,
    soundModel, workflow, listenConsent, onMachine }) => {
    const noModel = model === null || model === undefined || model === '';
    const byWorkflow = workflow !== null && workflow !== undefined && workflow !== '';
    const extra = { ...(byWorkflow ? { workflow: Number(workflow) } : {}), ...(readCodes ? { read_codes: true } : {}), ...(detector ? { detector } : {}),
      ...(find ? { find } : {}), ...(skipStill ? { skip_still: true } : {}),
      ...(listen ? { listen: true, listen_consent: true, ...(soundModel ? { sound_model: soundModel } : {}) } : {}),
      ...(!listen && listenConsent ? { listen_consent: true } : {}) };
    const head = noModel ? { project } : { project, model };
    // A kept recording ("Use in project", CLOUD_STREAMING_PLAN.md §3.5): read in place, never continuous.
    if (recording !== undefined && recording !== null && recording !== '') {
      return apiFetch(`${APP}/workspace/streams/`, { method: 'POST', body: { ...head, fps, recording, ...extra }, timeoutMs: SLOW });
    }
    if (source !== undefined && source !== null && source !== '') {
      if (onMachine && byWorkflow) {
        return apiFetch(`${APP}/workspace/streams/`, { method: 'POST', body: { project, fps, source, workflow: Number(workflow), on_machine: true }, timeoutMs: SLOW });
      }
      return apiFetch(`${APP}/workspace/streams/`, { method: 'POST', body: { ...head, fps, source, continuous: !!continuous, ...extra }, timeoutMs: SLOW });
    }
    if (file) {
      const body = new FormData();
      body.append('project', project); if (!noModel) body.append('model', String(model)); body.append('fps', String(fps));
      if (byWorkflow) body.append('workflow', String(Number(workflow)));
      if (readCodes) body.append('read_codes', 'true');
      if (detector) body.append('detector', detector);
      if (find) body.append('find', find);
      if (skipStill) body.append('skip_still', 'true');
      if (listen) {
        body.append('listen', 'true'); body.append('listen_consent', 'true');
        if (soundModel) body.append('sound_model', soundModel);
      } else if (listenConsent) body.append('listen_consent', 'true');
      body.append('file', file, file.name);
      return apiFetch(`${APP}/workspace/streams/`, { method: 'POST', body, timeoutMs: UPLOAD_MS });
    }
    return apiFetch(`${APP}/workspace/streams/`, { method: 'POST', body: { ...head, fps, address, ...extra }, timeoutMs: SLOW });
  },
  stop: id => apiFetch(`${APP}/workspace/streams/${enc(id)}/stop/`, { method: 'POST', body: {}, timeoutMs: SLOW }),
  // The annotated video of a stream whose workflow draws its objects (VISION_WORKFLOWS_PLAN.md 5.3): {url, expires_in},
  // a link made only when asked, after the right to the stream is checked (404 while there is none).
  video: id => apiFetch(`${APP}/workspace/streams/${enc(id)}/video/`),
  // What one frame of a published frame workflow costs a stream of this workspace at `fps`, step by step (ADM-1448
  // Phase 3, backend frames.frame_cost): {workflow, fps, floor_usd, complete, steps}. 404 for another workspace's
  // workflow, 400 for a draft or an fps not offered.
  workflowCost: (id, fps) => apiFetch(`${APP}/workspace/stream-workflows/${enc(id)}/cost/?fps=${enc(fps)}`),
};

// ── the annotated video (a capped stream on an uploaded video or a kept recording, answered by a workflow with a
// Draw objects step; backend streaming.annotated_video) ──────────────────────────────────────────────────────────
// What the stream row says of it: null (it makes none), or { state: making | ready | failed, text }.
export const VIDEO_MAKING = 'Making the annotated video…';
export function annotatedVideo(stream) {
  const video = stream?.annotated_video;
  if (!video || typeof video !== 'object') return null;
  const frames = Math.max(0, Math.floor(Number(video.frames) || 0));
  if (video.state === 'ready') return { state: 'ready', frames, text: `Annotated video ready, ${frames.toLocaleString('en-US')} frame${frames === 1 ? '' : 's'}.` };
  if (video.state === 'making') return { state: 'making', frames, text: VIDEO_MAKING };
  const why = String(video.error || '').trim().slice(0, 300);
  return { state: 'failed', frames, text: `The annotated video could not be made${why ? `: ${why}` : '.'}` };
}
// A video link is asked for again a minute before the server's expires_in is over (15 minutes).
export const VIDEO_LINK_MARGIN_MS = 60 * 1000;
export function videoLinkFresh(link, now = Date.now()) {
  if (!link || !link.url || !Number.isFinite(link.at)) return false;
  const lasts = Math.max(0, (Number(link.expiresIn) || 0) * 1000 - VIDEO_LINK_MARGIN_MS);
  return now - link.at < lasts;
}
// The server's answer, kept with when it was read: { url, expiresIn, at }. Only an http(s) address is played.
export function videoLinkFrom(body, now = Date.now()) {
  const url = typeof body?.url === 'string' ? body.url : '';
  if (!/^(https?:\/\/|\/(?!\/))/i.test(url)) throw new ApiError(0, 'format', 'AADML did not send a link to the video. Try again.');
  return { url, expiresIn: Number(body.expires_in) || 900, at: now };
}

// The workspace's saved cameras. Seeing them needs Overview in the workspace; adding, changing, checking and removing
// need Manage. The server seals the address and the credentials; an answer carries only the address's scheme and host.
const SOURCES = `${APP}/workspace/video-sources/`;
export const videoSources = {
  list: ({ state = '', q = '' } = {}) => {
    const query = new URLSearchParams();
    if (state) query.set('state', state);
    if (String(q).trim()) query.set('q', String(q).trim());
    const text = query.toString();
    return apiFetch(`${SOURCES}${text ? `?${text}` : ''}`, { timeoutMs: SLOW });
  },
  add: body => apiFetch(SOURCES, { method: 'POST', body, timeoutMs: SLOW }),
  get: id => apiFetch(`${SOURCES}${enc(id)}/`),
  update: (id, body) => apiFetch(`${SOURCES}${enc(id)}/`, { method: 'PATCH', body, timeoutMs: SLOW }),
  // Connects once and takes a frame: it may take as long as the camera does to answer.
  check: id => apiFetch(`${SOURCES}${enc(id)}/check/`, { method: 'POST', body: {}, timeoutMs: SLOW }),
  // ``recordings``: 'keep' (the server's default: kept until their days are over) or 'delete' (deleted now).
  remove: (id, { recordings = 'keep' } = {}) => apiFetch(`${SOURCES}${enc(id)}/${recordings === 'delete' ? '?recordings=delete' : ''}`, { method: 'DELETE', timeoutMs: SLOW }),
  // A short-lived token for the camera's live view through AADML's media relay: {playlist, token, expires_in,
  // renew_after}. Anyone who may see the source may watch it.
  // ``job``: a connector camera's live job the page follows (CLOUD_STREAMING_PLAN.md §12): its failure is said, not retried.
  // ``again``: the page asking once more for the same view (an RTMP stream waiting for its camera, a renewal): the
  // server audits the first ask only.
  live: (id, job, { again = false } = {}) => apiFetch(`${SOURCES}${enc(id)}/live/${job ? `?job=${enc(job)}` : again ? '?again=1' : ''}`, { timeoutMs: SLOW }),
  // An RTMP stream's new stream key (an Admin; CLOUD_STREAMING_PLAN.md §14): in this answer only, the old one stops.
  rotateKey: id => apiFetch(`${SOURCES}${enc(id)}/rotate-key/`, { method: 'POST', body: {}, timeoutMs: SLOW }),
  // A phone camera's new phone link (an Admin; CLOUD_STREAMING_PLAN.md §16): in this answer only, the old one stops.
  newPhoneLink: id => apiFetch(`${SOURCES}${enc(id)}/phone-link/`, { method: 'POST', body: {}, timeoutMs: SLOW }),
  // Cloud recording (CLOUD_STREAMING_PLAN.md §9): {on, days?, consent?}; an Admin of the workspace, rtsp:// cameras.
  recording: (id, body) => apiFetch(`${SOURCES}${enc(id)}/recording/`, { method: 'POST', body, timeoutMs: SLOW }),
};

// "Scan from phone" in the Add video source dialog (backend camera_pairing.py): a one-time pairing code an Admin shows
// as a QR code; the phone sends what it scanned, and the dialog is given it once (state waiting | scanned | ended).
const PAIRING = `${APP}/workspace/camera-pairing/`;
// Accepting the Terms and the Privacy Policy before a first camera or stream (backend streaming_terms.py).
const TERMS = `${APP}/workspace/streaming-terms/`;
export const termsApi = {
  get: () => apiFetch(TERMS),
  accept: version => apiFetch(TERMS, { method: 'POST', body: { version, agree: true } }),
};
// The server's refusal of a person who has not accepted them yet (428 terms_required).
export function termsRequired(error) {
  return !!error && error.status === 428 && error.serverCode === 'terms_required';
}
export const pairingApi = {
  make: () => apiFetch(PAIRING, { method: 'POST', body: {}, timeoutMs: SLOW }),
  get: id => apiFetch(`${PAIRING}${enc(id)}/`),
};
// How often the dialog asks whether the phone has sent.
export const PAIRING_POLL_MS = 2000;

// What a phone scanned from a camera's label, as the Add form's fields. A camera address fills the address, its user
// name and password (taken out of the address: the form sends them on their own, and the server seals them); anything
// else (a serial, a model number) becomes the name, to change if needed. The value is untrusted text: one line, cut.
// AADML's own pairing link (the QR the Add dialog shows): never a camera. Live, 2026-11-18: the owner's phone read the
// pairing QR still on the computer's screen and its link was put in as the camera address.
export const PAIRING_SCANNED = 'That is the pairing code on your computer\'s screen, not a camera. Point the phone at the QR code or barcode on the camera\'s own label.';
export function isPairingLink(raw) {
  const text = String(raw ?? '').trim();
  if (!/^https?:\/\//i.test(text)) return false;
  const url = parse(text);
  if (!url) return false;
  const ours = /(^|\.)aadml\.com$/i.test(url.hostname) || (typeof location !== 'undefined' && url.host === location.host);
  return ours && (url.searchParams.has('camera') || /\/dashboard\//.test(url.pathname));
}

export function formFromScan(raw) {
  // eslint-disable-next-line no-control-regex
  const text = String(raw ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, ADDRESS_LIMIT);
  if (!text) return {};
  if (isPairingLink(text)) return { refused: PAIRING_SCANNED };
  if (/^(rtsps?|https):\/\//i.test(text)) {
    const url = parse(text);
    if (url && url.hostname) {
      const username = decodeURIComponent(url.username || ''); const password = decodeURIComponent(url.password || '');
      url.username = ''; url.password = '';
      return { address: url.toString(), ...(username ? { username: username.slice(0, CREDENTIAL_LIMIT) } : {}),
        ...(password ? { password: password.slice(0, CREDENTIAL_LIMIT) } : {}) };
    }
  }
  return { name: text.slice(0, SOURCE_NAME_LIMIT) };
}

// The workspace's kept recordings, newest first, each with signed links to play and download it (15 minutes).
const RECORDINGS = `${APP}/workspace/recordings/`;
export const recordingsApi = {
  list: ({ source = '', from = '', to = '', limit = 100, offset = 0, state = '' } = {}) => {
    const query = new URLSearchParams();
    if (state) query.set('state', state);
    if (source !== '' && source !== null && source !== undefined) query.set('source', String(source));
    if (from) query.set('from', from);
    if (to) query.set('to', to);
    if (limit) query.set('limit', String(limit));
    if (offset) query.set('offset', String(offset));
    return apiFetch(`${RECORDINGS}?${query.toString()}`, { timeoutMs: SLOW });
  },
  // Deleting schedules it: kept GRACE days (the server's grace_days), free, then deleted for good; restore cancels it.
  remove: id => apiFetch(`${RECORDINGS}${enc(id)}/`, { method: 'DELETE', timeoutMs: SLOW }),
  restore: id => apiFetch(`${RECORDINGS}${enc(id)}/restore/`, { method: 'POST', timeoutMs: SLOW }),
};

// The UTC day [from, to) a date picker's YYYY-MM-DD names, as the recordings list takes it; '' for no day.
export function dayRange(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || ''))) return { from: '', to: '' };
  const start = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) return { from: '', to: '' };
  const end = new Date(start.getTime() + 24 * 3600 * 1000);
  const iso = d => d.toISOString().replace('.000Z', 'Z');
  return { from: iso(start), to: iso(end) };
}

// "10:05 to 10:10 UTC" for a recording's window, and a size in MB or GB.
export function windowText(recording) {
  const t = iso => (iso ? new Date(iso).toISOString().slice(11, 16) : '');
  if (recording?.live) return `${t(recording?.started_at)} UTC to now`;
  return `${t(recording?.started_at)} to ${t(recording?.ended_at)} UTC`;
}
// The recording being made (``live``, backend recordings.live_items: the owner, 2026-11-24, "recording should
// instantly start showing, 10 seconds recorded shows 10 s, continuously"): a list showing one asks again every
// LIVE_REFRESH_MS, so its length grows and it becomes the kept recording when it ends; a list of cameras that record
// (``recording_cameras``) asks every RECORDING_REFRESH_MS, so a new one appears.
export const LIVE_REFRESH_MS = 5000;
export const RECORDING_REFRESH_MS = 10000;
export function refreshAfter(answer) {
  if (answer?.live?.length) return LIVE_REFRESH_MS;
  return Number(answer?.recording_cameras) > 0 ? RECORDING_REFRESH_MS : 0;
}
// ── the Recordings tab (CameraRecordings.vue): every kept recording of the workspace, a removed camera's too ────────
// A recording's links are signed for 15 minutes (backend storage.url): a list older than this asks for new ones first
// (live, 2026-11-19: a recording that would not play).
export const LINKS_FRESH_MS = 10 * 60 * 1000;
export function linksFresh(loadedAt, now = Date.now()) {
  return Number.isFinite(loadedAt) && loadedAt > 0 && now - loadedAt < LINKS_FRESH_MS;
}
const DAY = { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' };
// "18 Nov 2026, 14:10 to 14:15 UTC".
// Whether a recording on the Recordings view offers "Use in project" (a stream read in place; runbook P5, 2026-11-24): the
// person may start a stream, and the recording is kept: not still being recorded, not scheduled for deletion.
export function canUseRecording(recording, mayStart) {
  return !!mayStart && !!recording && !recording.live && !recording.deletion;
}
export function recordingWhen(recording) {
  const start = new Date(recording?.started_at || '');
  if (Number.isNaN(start.getTime())) return windowText(recording);
  return `${start.toLocaleDateString('en-GB', DAY)}, ${windowText(recording)}`;
}
// "Kept until 25 Nov 2026" ('' when unknown): the nightly clean-up deletes it after this.
export function keptUntilText(iso) {
  const until = new Date(iso || '');
  return Number.isNaN(until.getTime()) ? '' : `Kept until ${until.toLocaleDateString('en-GB', DAY)}`;
}
// The camera filter: every camera with kept recordings, a removed one said as removed. A recording whose camera row is
// gone altogether (id null) cannot be filtered on, so it is in "All cameras" only.
export function cameraChoices(cameras) {
  const rows = (Array.isArray(cameras) ? cameras : []).filter(c => c && c.id !== null && c.id !== undefined);
  return [{ value: '', label: 'All cameras' }, ...rows.map(c => {
    const n = Number(c.recordings) || 0;
    return { value: String(c.id), label: `${c.name || 'Camera'}${c.removed ? ' (removed)' : ''}: ${n} recording${n === 1 ? '' : 's'}` };
  })];
}
// The recovery period (the owner, 2026-11-19): a recording scheduled for deletion says when, and why.
export const RECORDING_STATES = [['', 'All recordings'], ['kept', 'Kept'], ['scheduled', 'Scheduled for deletion']];
export function deletionText(deletion) {
  const on = new Date(deletion?.on || '');
  return Number.isNaN(on.getTime()) ? 'Scheduled for deletion' : `Deletes on ${on.toLocaleDateString('en-GB', DAY)}`;
}
const WHY = { expired: 'its days were over', deleted: 'deleted by a person', camera_removed: 'its camera was removed' };
export function deletionWhy(deletion) {
  const why = WHY[deletion?.reason] || WHY.deleted;
  return `Scheduled for deletion: ${why}. Free until then, and it can be restored.`;
}

// "1.2 GB of 50.0 GB kept" ('' when the server did not say).
export function storageText(stored, limit) {
  if (!Number.isFinite(Number(stored)) || !Number(limit)) return '';
  return `${sizeText(stored)} of ${sizeText(limit)} kept`;
}

export function sizeText(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  return `${Math.max(0.1, n / 1024 ** 2).toFixed(1)} MB`;
}
// What keeping a camera's recordings costs, as the page says it.
export function dayPriceText(state) {
  const usd = Number(state?.day_price_usd) || 0;
  const per = Number(state?.per_gb_month_usd) || 0;
  const now = usd > 0 ? `about $${usd < 0.01 ? usd.toFixed(4) : usd.toFixed(2)} a day for what is kept now` : 'nothing kept yet';
  return per ? `$${per.toFixed(3)} per GB a month, charged a day ahead (${now})` : `Charged per GB kept, a day ahead (${now})`;
}

// The results file is read with the workspace header (a plain link would not carry it) and handed to the browser.
export async function downloadResults(id, { fetchImpl = fetch, store, doc = globalThis.document } = {}) {
  const headers = { Accept: 'application/x-ndjson' };
  const workspace = activeWorkspace(store);
  if (workspace) headers['X-Workspace-ID'] = workspace.id;
  let response;
  try {
    response = await fetchImpl(`/api${APP}/workspace/streams/${enc(id)}/results/`, { headers, credentials: 'same-origin', redirect: 'error', cache: 'no-store' });
  } catch { throw new ApiError(0, 'network', 'Could not reach AADML. Check your connection and try again.'); }
  if (!response.ok) {
    let message = 'The results could not be downloaded.';
    try { const data = await response.json(); if (typeof data?.error === 'string') message = data.error.slice(0, 300); } catch { /* not JSON */ }
    throw new ApiError(response.status, 'server', message);
  }
  const url = URL.createObjectURL(await response.blob());
  const link = doc.createElement('a');
  link.href = url; link.download = `stream-${id}-results.jsonl`;
  doc.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ── what a person types or picks ─────────────────────────────────────────────────────────────────
export const SCHEMES = ['rtsp', 'rtsps', 'https'];
export const VIDEO_EXTENSIONS = ['mp4', 'webm', 'mov'];
// The backend's own sentences (streaming.py), so a refusal reads the same wherever it is made.
export const SCHEMES_HELP = 'A stream address starts with rtsp://, rtsps:// or https:// (an HLS .m3u8 playlist or an .mp4, .webm or .mov file).';
export const NOT_PUBLIC = 'That address does not lead to a public server on the internet, so AADML does not open it.';
export const ADDRESS_LIMIT = 2000;

function parse(text) {
  try { return new URL(text); } catch { return null; }
}

// An address that names a machine of its own network outright. The server checks every address its name resolves
// to as well; this only says it before the form is sent.
export function privateHost(host) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return false;
  if (['localhost', 'localhost.localdomain', 'ip6-localhost', 'ip6-loopback', '0.0.0.0', '::', '::1'].includes(h)) return true;
  const v4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (h.includes(':')) return /^(f[cd]|fe[89ab])/.test(h) || h.startsWith('::ffff:');
  return false;
}

// 'rtsp' (rtsp:// or rtsps://), 'hls' (an https .m3u8 playlist) or 'file' (an https video file); '' when unknown.
export function addressKind(text) {
  const url = parse(String(text || '').trim());
  if (!url) return '';
  const scheme = url.protocol.replace(/:$/, '').toLowerCase();
  if (scheme === 'rtsp' || scheme === 'rtsps') return 'rtsp';
  if (scheme !== 'https') return '';
  return url.pathname.toLowerCase().endsWith('.m3u8') ? 'hls' : 'file';
}

// '' when the address may be sent, else what is wrong with it.
export function addressProblem(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return 'Enter the stream address.';
  // eslint-disable-next-line no-control-regex
  if (text.length > ADDRESS_LIMIT || /[\s\u0000-\u001f\u007f]/.test(text)) return `A stream address is one line of at most ${ADDRESS_LIMIT} characters.`;
  const scheme = (text.match(/^([a-z][a-z0-9+.-]*):/i)?.[1] || '').toLowerCase();
  if (!SCHEMES.includes(scheme)) return SCHEMES_HELP;
  const url = parse(text);
  if (!url) return 'That is not a stream address.';
  if (!url.hostname) return 'A stream address names its server: rtsp://camera.example.com/live';
  if (scheme === 'https' && !/\.(m3u8|mp4|webm|mov)$/i.test(url.pathname)) return 'An https address is an HLS playlist (.m3u8) or a video file (.mp4, .webm or .mov).';
  if (privateHost(url.hostname)) return NOT_PUBLIC;
  return '';
}

// What is shown of an address: its scheme and host, never its path or a password in it.
export function addressShown(raw) {
  const url = parse(String(raw || '').trim());
  if (!url || !url.hostname) return '';
  return `${url.protocol}//${url.hostname}${url.port ? `:${url.port}` : ''}`;
}

export function megabytes(bytes) { return Math.round(Number(bytes || 0) / (1024 * 1024)); }

// '' when the file may be uploaded, else what is wrong with it.
export function fileProblem(file, { bytes = 200 * 1024 * 1024, extensions = VIDEO_EXTENSIONS } = {}) {
  if (!file) return 'Choose a video.';
  const extension = String(file.name || '').toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '';
  if (!extensions.includes(extension)) return 'Choose an MP4, WebM or MOV video.';
  if (!file.size) return 'That file is empty.';
  if (file.size > bytes) return `That video is larger than ${megabytes(bytes)} MB.`;
  return '';
}

// ── what a stream shows ──────────────────────────────────────────────────────────────────────────
export const isActive = stream => stream?.state === 'queued' || stream?.state === 'running';
export const anyActive = streams => (streams || []).some(isActive);

export function streamState(stream) {
  switch (stream?.state) {
    case 'queued': return ['purple', 'Queued'];
    case 'running': return ['purple', 'Running'];
    case 'done': return ['green', 'Done'];
    case 'failed': return ['red', 'Failed'];
    case 'cancelled': return ['neutral', 'Stopped'];
    default: return ['neutral', stream?.state_label || 'Unknown'];
  }
}

// Seconds into a video, as a clock: 0:07, 4:32, 1:02:03.
export function clockText(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

// How far a stream is toward its cap, 0 to 1.
export function progressOf(stream) {
  const most = Number(stream?.max_frames) || 0;
  if (!most) return 0;
  return Math.min(1, Math.max(0, (Number(stream?.frames) || 0) / most));
}

// The cap of one stream at a frame rate: the frames run out first at 2 a second.
export function capText(cap, fps = 1) {
  if (!cap) return '';
  const seconds = Math.min(Number(cap.seconds) || 0, Math.floor((Number(cap.frames) || 0) / (Number(fps) || 1)));
  const minutes = seconds / 60;
  const time = Number.isInteger(minutes) ? `${minutes} minute${minutes === 1 ? '' : 's'}` : clockText(seconds);
  return `At ${fps} frame${Number(fps) === 1 ? '' : 's'} a second, a stream reads at most ${time} of video (${cap.frames} frames).`;
}

// A frame's answer as the model's own classes: [[name, count], …] in the model's order. `classes` is the answer of any
// photo model; `counts` is the older FitMyWall-only answer (walls, windows, doors), read the same way.
export function classesOf(answer) {
  const found = answer?.classes && typeof answer.classes === 'object' ? answer.classes
    : answer?.counts && typeof answer.counts === 'object' ? answer.counts : {};
  return Object.entries(found)
    .filter(([name, count]) => String(name).trim() && count !== null && count !== '' && Number.isFinite(Number(count)) && Number(count) >= 0)
    .map(([name, count]) => [String(name).slice(0, 60), Math.floor(Number(count))]);
}

// Everything a frame found, all classes together.
export const totalOf = answer => classesOf(answer).reduce((sum, [, count]) => sum + count, 0);

// The classes a stream has shown so far (its newest frames, then the newest answer), each once, in the order first
// seen, so a class keeps its place while the counts change; at most `most` of them.
export function classNames(stream, most = 8) {
  const names = [];
  for (const answer of [...(stream?.recent || []), stream?.last]) {
    for (const [name] of classesOf(answer)) if (!names.includes(name)) names.push(name);
  }
  return names.slice(0, most);
}

// A class's count in one answer; 0 when the answer does not name it.
export const countOf = (answer, name) => classesOf(answer).find(([n]) => n === name)?.[1] ?? 0;

// "walls 2, windows 1, doors 0"; "nothing found" when the model found nothing.
export function classesText(answer) {
  const rows = classesOf(answer);
  return rows.length ? rows.map(([name, count]) => `${name} ${count}`).join(', ') : 'nothing found';
}

// One frame's answer read out: "Frame 12 at 0:12: walls 2, windows 1, doors 0."
export function countsSaid(last) {
  if (!last) return '';
  const where = `Frame ${Number(last.frame) + 1} at ${clockText(last.t)}`;
  if (last.error) return `${where}: no answer. ${last.error}`;
  // A frame read for barcodes says what it read; a frame of the barcode reader alone has no classes.
  const codes = frameCodesText(last);
  if (codes && !last.classes && !last.counts) return `${where}: ${codes}.`;
  return `${where}: ${classesText(last)}${codes ? `; barcodes: ${codes}` : ''}.`;
}

// ── barcodes (backend barcodes.py) ───────────────────────────────────────────────────────────────
// What runs on each frame of a stream: "walls 1.0.0", "walls 1.0.0 and the barcode reader", or "Barcode reader".
export function streamWhat(stream) {
  const model = stream?.workflow ? `Workflow: ${stream.workflow.name} v${stream.workflow.version}`
    : stream?.model ? `${stream.model.name} ${stream.model.version}`
    : stream?.detector ? stream.detector.name
      : Array.isArray(stream?.find) && stream.find.length ? `Finding ${stream.find.join(', ')}` : '';
  if (!stream?.read_codes) return model;
  return model ? `${model} and the barcode reader` : 'Barcode reader';
}

// A workflow on a connector camera's own machine (ADM-1448 Phase 5, backend machine_frames.py): offered for a saved
// camera of the person's connected machine (kind 'connector') with a workflow chosen. The frames stay on the machine;
// only a model step's picture is sent to AADML. A stream row says it runs there when the server says so (``on_machine``,
// or the ``machine_job`` that answers it).
export const machineCamera = source => source?.kind === 'connector';
export const runsOnMachine = stream => stream?.on_machine === true || (stream?.machine_job !== undefined && stream?.machine_job !== null && stream?.machine_job !== false);
export const ON_MACHINE_HELP = "The workflow runs on the machine the camera is on, so its frames never leave your network; only a model step's picture is sent to AADML, and charged as on AADML. It runs until you stop it. The machine's agent must be new enough, and a workflow with secrets, Sounds heard, a Data table or a database step runs on AADML only.";
export const ON_MACHINE_ALONE = 'On the machine a camera is answered by the workflow alone: barcodes and sounds are read on AADML only.';

// Whether something answers each frame with objects (a model, the ready detector, Find by name or a workflow), so its
// counts are shown; a stream that only reads barcodes or listens has none. A workflow's frame answer has the shape of
// a detector's (objects with fractional boxes, classes).
export function answersFrames(stream) {
  return !!(stream?.model || stream?.detector || stream?.workflow || (Array.isArray(stream?.find) && stream.find.length));
}

// The workflows a stream may answer its frames with (options.workflows: the published frame workflows of the
// workspace this person may run), as the start dialog lists them: "Desk watch v3".
export function workflowChoices(options) {
  const rows = Array.isArray(options?.workflows) ? options.workflows : [];
  return rows.filter(w => w && w.id !== undefined && w.id !== null)
    .map(w => ({ id: String(w.id), label: `${String(w.name || `Workflow ${w.id}`)} v${w.version}`, listens: w.listens === true }));
}
// Where a frame workflow is made: the Workflow Builder of AADML (another app of the same site).
export const WORKFLOW_BUILDER_PATH = '/dashboard/workflow-builder';
// A workflow with a Sounds heard step listens to the camera (ADM-1448 Phase 2): its stream asks the listening consent.
export const WORKFLOW_LISTENS = "This workflow has a Sounds heard step: the stream listens to the camera with that step's sound model. Nothing of the sound is kept, only what was heard.";
export const LISTEN_CONSENT = 'The people near this camera are told that its sound is analysed.';
export const NO_FRAME_WORKFLOW = 'No workflow can answer frames yet. In the Workflow Builder, make one that starts with "Each camera frame", then publish it.';

// ── what one frame of the chosen workflow costs (ADM-1448 Phase 3; backend frames.frame_cost) ─────────────────────
// Each step says how it is paid (`charged`): per_image (its price a frame is known), per_second (Custom code (frame):
// its sandbox's running seconds; on a stream `usd` is a second's price over the fps, with `usd_per_second`),
// per_token (a vision model through the router: by the tokens it reads and writes, not known before it runs; `usd`
// null) or none. `floor_usd` adds every known `usd`; `complete` is false when a step's price is not in it.
const HOUR = 3600;
const decimal = value => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));
// A small dollar figure from a number: kept to 8 places, as the backend's decimals are, then shown by usd().
const money = value => usd(Number(value).toFixed(8).replace(/\.?0+$/, '') || '0');
function stepPaid(step) {
  const each = decimal(step.usd);
  const second = decimal(step.usd_per_second);
  if (step.charged === 'per_image') return each === null ? '' : `${usd(step.usd)} a frame`;
  if (step.charged === 'per_second') {
    const rate = second === null ? '' : `, ${usd(step.usd_per_second)} a second`;
    return each === null ? `by its sandbox's running seconds${rate}` : `${usd(step.usd)} a frame (sandbox time${rate})`;
  }
  if (step.charged === 'per_token') return 'by the tokens its vision model reads and writes';
  return '';
}
// The cost as the start dialog shows it: { headline, lines: [{ key, step, paid }], left: '' | why some steps are not in
// the figure }. The step names are the workflow's own text, shown as text.
export function frameCostView(cost) {
  if (!cost || typeof cost !== 'object') return null;
  const fps = decimal(cost.fps) || 1;
  const floor = decimal(cost.floor_usd) ?? 0;
  const steps = (Array.isArray(cost.steps) ? cost.steps : []).filter(s => s && s.charged && s.charged !== 'none');
  const name = s => String(s.step || s.node_id || 'A step').slice(0, 120);
  const lines = steps.map((s, i) => ({ key: `${s.node_id || i}`, step: name(s), paid: stepPaid(s) }));
  const fpsText = `${fps} frame${fps === 1 ? '' : 's'} a second`;
  const headline = `At least ${money(floor)} a frame, ${money(floor * fps * HOUR)} an hour at ${fpsText}.`;
  const byToken = steps.filter(s => s.charged === 'per_token' && decimal(s.usd) === null).map(name);
  const bySecond = steps.filter(s => s.charged === 'per_second' && decimal(s.usd) === null).map(name);
  const parts = [];
  if (byToken.length) parts.push(`${quoteList(byToken)} ${byToken.length === 1 ? 'is' : 'are'} paid by the token (a vision model)`);
  if (bySecond.length) parts.push(`${quoteList(bySecond)} ${bySecond.length === 1 ? 'is' : 'are'} paid by sandbox seconds`);
  const left = cost.complete === false
    ? `${parts.length ? parts.join(', and ') : 'Some steps are paid as they run'}, so ${parts.length && byToken.length + bySecond.length === 1 ? 'it is' : 'they are'} not in this figure.`
    : '';
  return { headline, lines, left };
}
function quoteList(names) {
  const quoted = names.map(n => `"${n}"`);
  return quoted.length > 1 ? `${quoted.slice(0, -1).join(', ')} and ${quoted[quoted.length - 1]}` : quoted[0];
}

// Reads the cost each time the workflow or the fps changes; an answer to an older choice is dropped (the person moved
// on). `onChange(state)` is told { loading, view, error }: error is the server's own words (404 another workspace's
// workflow, 400 a draft or a bad fps).
export function workflowCostReader(onChange, fetchCost = (id, fps) => streamingApi.workflowCost(id, fps)) {
  let asked = 0;
  return {
    async read(id, fps) {
      const mine = ++asked;
      onChange({ loading: true, view: null, error: '' });
      try {
        const cost = await fetchCost(id, fps);
        if (mine === asked) onChange({ loading: false, view: frameCostView(cost), error: '' });
      } catch (e) {
        if (mine === asked) onChange({ loading: false, view: null, error: e?.message || 'What a frame costs could not be read.' });
      }
    },
    clear() { asked += 1; onChange({ loading: false, view: null, error: '' }); },
  };
}

// The codes a stream read, newest first, as the page lists them: [{ key, type, value, frame, t }]. The server gives
// them newest first (`codes`); a value is untrusted text, shown as text only and cut to its limit.
export const CODE_VALUE_LIMIT = 512;
export function codesRead(stream, most = 50) {
  const rows = Array.isArray(stream?.codes) ? stream.codes : [];
  return rows.filter(c => c && typeof c.value === 'string' && c.value)
    .slice(0, most)
    .map((c, i) => ({ key: `${c.frame}-${i}`, type: String(c.type || 'Barcode').slice(0, 40), value: c.value.slice(0, CODE_VALUE_LIMIT),
      frame: Number(c.frame) || 0, t: Number(c.t) || 0 }));
}

// How many photo calls one frame read for barcodes costs: the server's own figure (options.codes.photo_calls_a_read,
// the super admin's setting); the owner's default, a tenth, when it says none (CLOUD_STREAMING_PLAN.md section 6).
export const DEFAULT_READ_CALLS = 0.1;
export function readCalls(codes) {
  const calls = Number(codes?.photo_calls_a_read);
  return Number.isFinite(calls) && calls > 0 ? calls : DEFAULT_READ_CALLS;
}
// A read's price in words: "a tenth of a photo call", "one photo call", "0.25 of a photo call", "2 photo calls".
export function readPriceText(calls) {
  if (calls === 0.1) return 'a tenth of a photo call';
  if (calls === 1) return 'one photo call';
  return calls > 1 ? `${calls} photo calls` : `${calls} of a photo call`;
}
// What one frame of a stream costs, in photo calls: one for the model's answer, a read's share for its barcodes.
export function callsAFrame({ useModel = true, readCodes = false, codes = null, detector = false } = {}) {
  return (useModel ? 1 : 0) + (readCodes ? readCalls(codes) : 0) + (detector ? readCalls(codes) : 0);
}
// What the start dialog says a continuous stream costs: per frame, and in photo calls an hour at ``fps``.
export function chargeText({ useModel = true, readCodes = false, codes = null, fps = 1, detector = false, find = false, workflow = false } = {}) {
  const price = readPriceText(readCalls(codes));
  if (workflow) {
    return `Each Find objects step of the workflow is charged on each frame, as one photo call is, from your balance${readCodes ? `, and reading its barcodes costs ${price}` : ''}: at ${Number(fps) || 1} a second, ${Math.round((Number(fps) || 1) * 3600).toLocaleString('en-US')} frames an hour, fewer with Skip still frames.`;
  }
  if (find) {
    return `Each frame is one SAM 3 image from your balance${readCodes ? `, and reading its barcodes costs ${price}` : ''}: at ${Number(fps) || 1} a second, ${Math.round((Number(fps) || 1) * 3600).toLocaleString('en-US')} images an hour, fewer with Skip still frames.`;
  }
  const calls = callsAFrame({ useModel: useModel && !detector, readCodes, codes, detector });
  const perHour = Math.round((Number(fps) || 1) * 3600 * calls).toLocaleString('en-US');
  const each = detector ? `Each frame the ready detector answers costs ${price}${readCodes ? ', and reading its barcodes as much again' : ''}`
    : useModel && readCodes ? `Each frame is charged for the model and for reading its barcodes (${price})`
      : readCodes ? `Each frame read costs ${price}` : 'Each frame is one photo call';
  return `${each} from your balance: at ${Number(fps) || 1} a second, ${perHour} photo calls an hour.`;
}

// One frame's codes in words: "QR Code SN-1; EAN-13 4006381333931", "no code", or why it was not read.
export function frameCodesText(answer) {
  if (!answer) return '';
  if (answer.codes_error) return `Not read for barcodes: ${answer.codes_error}`;
  if (!Array.isArray(answer.codes)) return '';
  return answer.codes.length ? answer.codes.map(c => `${c.type} ${c.value}`).join('; ') : 'no code';
}

// Why a stream that ended, ended.
export function endedText(stream) {
  if (!stream || isActive(stream)) return '';
  if (stream.state === 'failed') return stream.error || 'The stream stopped on an error.';
  if (stream.state === 'cancelled') return 'Stopped before the video ended. Its answers so far are kept.';
  if (stream.ended_because === 'cap') return `Reached the cap of ${stream.max_frames} frames.`;
  return stream.continuous ? 'The stream ended. Its answers are kept.' : 'The video ended.';
}

// The bars of the newest frames: everything each found, scaled to the most of them; a frame without an answer is marked.
export function recentBars(recent, height = 32) {
  const rows = recent || [];
  const most = Math.max(1, ...rows.map(r => totalOf(r)));
  return rows.map(r => ({ frame: r.frame, failed: !!r.error, h: r.error ? height : Math.max(2, Math.round((totalOf(r) / most) * height)) }));
}

// ── video sources ────────────────────────────────────────────────────────────────────────────────
export const SOURCE_KINDS = { url: 'Camera URL', connector: 'Connected camera', rtmp: 'RTMP stream', phone: 'Phone camera', verkada: 'Verkada camera' };
// The chips above the list. "Public" is a camera AADML publishes for every workspace to try (read-only), whatever its
// state; the others are states. A source that needs attention or was never checked is counted in All only.
export const SOURCE_FILTERS = [
  { value: '', label: 'All' },
  { value: 'online', label: 'Online' },
  { value: 'offline', label: 'Offline' },
  { value: 'no_connector', label: 'No connector' },
  { value: 'public', label: 'Public' },
];
// The server's own wording (video_sources.CONSENT) is shown when the page has it: this is only its fallback.
export const CONSENT_TEXT = 'I own this camera or have permission to connect to it, and the people it films are informed as the law where it is requires.';
export const SOURCE_NAME_LIMIT = 120;
export const CREDENTIAL_LIMIT = 256;
export const SOURCE_SCHEMES_HELP = 'A camera address starts with rtsp:// or rtsps://, or is an HLS playlist: https://…/live.m3u8';

// The state a source is in: online, offline, no_connector (a connector camera whose connector is not running),
// needs_attention, or new (saved, never checked: never shown as Offline, since nothing is known yet).
export function sourceStateKey(source) {
  const state = String(source?.state || '').toLowerCase().replace(/[\s-]+/g, '_');
  if (state === 'online') return 'online';
  if (state === 'new') return 'new';
  if (state === 'no_connector') return 'no_connector';
  if (state === 'needs_attention' || state === 'attention' || state === 'error') return 'needs_attention';
  return 'offline';
}

export function sourceState(source) {
  switch (sourceStateKey(source)) {
    case 'online': return ['green', 'Live'];
    case 'new': return ['neutral', 'Not checked yet'];
    case 'no_connector': return ['neutral', 'No connector'];
    case 'needs_attention': return ['amber', 'Needs attention'];
    default: return ['neutral', 'Offline'];
  }
}

// A camera AADML publishes for everyone to try: read-only, shared with every workspace. Only an explicit `true` counts.
export const isPublic = source => source?.public === true;

// How many sources each chip holds: { '': all, online, offline, no_connector, public } and, for the Summary,
// needs_attention and new.
export function sourceCounts(sources) {
  const counts = { '': 0, online: 0, offline: 0, no_connector: 0, public: 0, needs_attention: 0, new: 0 };
  for (const source of sources || []) {
    counts[''] += 1; counts[sourceStateKey(source)] += 1;
    if (isPublic(source)) counts.public += 1;
  }
  return counts;
}

// What is shown of a source's address: its scheme and host only, whatever the answer carries.
export function sourceShown(source) {
  return addressShown(source?.shown_address || source?.address_shown || source?.address || '');
}

export function filterSources(sources, { state = '', q = '' } = {}) {
  const words = String(q || '').trim().toLowerCase();
  return (sources || []).filter(s => (!state || (state === 'public' ? isPublic(s) : sourceStateKey(s) === state))
    && (!words || [s.name, sourceShown(s), s.project?.name].join(' ').toLowerCase().includes(words)));
}

// "RTSP camera" or "HLS stream" for a camera address, else the kind's own name.
export function sourceKindLabel(source) {
  if (!source?.kind || source.kind === 'url') {
    const shown = sourceShown(source);
    if (/^rtsps?:/i.test(shown)) return 'RTSP camera';
    if (/^https:/i.test(shown)) return 'HLS stream';
  }
  // A webcam is a phone camera sent from a computer's browser (ADM-1448, §10.7): the phone kind with device "webcam".
  if (source?.kind === 'phone' && source?.device === 'webcam') return 'Webcam';
  return SOURCE_KINDS[source?.kind] || source?.kind_label || 'Camera URL';
}

// The line under a source's name: "RTSP camera · Public · Shared with you" for a public camera (whose address is not
// shown), else "RTSP camera · rtsp://door.example.com".
export function sourceLine(source) {
  const parts = [sourceKindLabel(source)];
  if (isPublic(source)) {
    parts.push('Public');
    if (source.shared !== false) parts.push('Shared with you');
  } else if (sourceShown(source)) parts.push(sourceShown(source));
  return parts.join(' · ');
}

// The Workflows column until workflows run on sources: the streams running on it, or a dash.
export function runningText(source) {
  const n = Number(source?.streams_running ?? source?.active_streams) || 0;
  return n ? `${n} stream${n === 1 ? '' : 's'} running` : '—';
}

// A thumbnail link is used only when it is an https address (the API's signed link) or a path of this site (one rule,
// shared with the Workflow Builder's shape editor: src/utils/frameShapes.js).
export { frameStill as thumbnailOf } from '../../../src/utils/frameShapes.js';

export function lastFrameText(source, now = Date.now()) {
  return source?.last_frame_at ? `Last frame ${timeAgo(source.last_frame_at, now)}` : 'No frame yet';
}

// "3 of 10 sources"; "3 sources" when there is no limit.
export function limitText(used, most, one = 'source', many = 'sources') {
  const n = Number(used) || 0;
  if (!most) return `${n} ${n === 1 ? one : many}`;
  return `${n} of ${most} ${Number(most) === 1 ? one : many}`;
}

// The Summary card, from the list answer's `summary` and `limits`.
export function summaryItems(summary, limits) {
  const s = summary || {}; const l = limits || {};
  const n = value => Number(value) || 0;
  return [
    { key: 'sources', label: 'Video sources', value: n(s.sources), hint: l.sources ? `of ${l.sources} you may save` : 'saved' },
    { key: 'online', label: 'Online now', value: n(s.online), hint: 'answered their last check' },
    { key: 'streams', label: 'Active workflows', value: n(s.streams_running), hint: l.streams ? `streams running, of ${l.streams} at once` : 'streams running' },
    { key: 'attention', label: 'Need attention', value: n(s.need_attention), hint: n(s.need_attention) ? 'check their address or password' : 'none' },
    { key: 'frames', label: 'Frames processed', value: n(s.frames_answered_month).toLocaleString('en-US'), hint: 'answered this month' },
    { key: 'spend', label: 'Credits used', value: usdText(n(s.spend_month_usd)) || '$0.00', hint: 'spent this month' },
  ];
}

// '' when the address may be saved as a camera, else what is wrong with it: rtsp://, rtsps:// or an HLS playlist.
export function sourceAddressProblem(raw) {
  const problem = addressProblem(raw);
  if (problem === SCHEMES_HELP) return SOURCE_SCHEMES_HELP;
  if (problem === 'Enter the stream address.') return 'Enter the camera address.';
  if (problem) return problem;
  return addressKind(raw) === 'file' ? SOURCE_SCHEMES_HELP : '';
}

// The empty form, or a source's own values to edit (its address and password are never sent back, so they start blank).
export function sourceForm(source = null) {
  const project = source?.project;
  return {
    name: source?.name || '', address: '', username: source?.username || '', password: '',
    project: (project && typeof project === 'object' ? project.ref : project) || '', consent: false,
    machine: source?.machine?.id ? String(source.machine.id) : '',
  };
}

// The form's problems by field; an empty object when it may be sent. Editing, a blank address or password keeps the
// saved one, and the consent was given when the source was added.
// A camera on one of the person's machines (a connector camera): an rtsp:// or rtsps:// address on that machine's own
// network, a private address expected (AADML never opens it; the machine does).
export const CONNECTOR_ADDRESS_HELP = "A camera on your machine's network has an rtsp:// or rtsps:// address, as its own settings or the recorder show it (for example rtsp://192.168.1.20:554/stream1).";
export function connectorAddressProblem(raw) {
  const text = String(raw || '').trim();
  if (!text) return 'Enter the camera address.';
  if (text.length > 2000 || /\s/.test(text)) return CONNECTOR_ADDRESS_HELP;
  let url;
  try { url = new URL(text); } catch { return CONNECTOR_ADDRESS_HELP; }
  return ['rtsp:', 'rtsps:'].includes(url.protocol) && url.hostname ? '' : CONNECTOR_ADDRESS_HELP;
}

export function sourceFormProblems(form, { editing = false, connector = false, pushing = false } = {}) {
  const f = form || {};
  const problems = {};
  const name = String(f.name || '').trim();
  if (!name) problems.name = 'Give the source a name.';
  else if (name.length > SOURCE_NAME_LIMIT) problems.name = `A name is at most ${SOURCE_NAME_LIMIT} characters.`;
  // An RTMP stream (§14) has no address, user name or password: the camera pushes to AADML with its stream key.
  if (pushing) {
    if (!editing && f.consent !== true) problems.consent = 'Confirm you own this camera or have permission to connect to it.';
    return problems;
  }
  const address = String(f.address || '').trim();
  if (!editing || address) {
    const problem = connector ? connectorAddressProblem(address) : sourceAddressProblem(address);
    if (problem) problems.address = problem;
  }
  if (connector && !editing && !f.machine) problems.machine = 'Choose the machine the camera is on.';
  if (String(f.username || '').length > CREDENTIAL_LIMIT) problems.username = `A user name is at most ${CREDENTIAL_LIMIT} characters.`;
  if (String(f.password || '').length > CREDENTIAL_LIMIT) problems.password = `A password is at most ${CREDENTIAL_LIMIT} characters.`;
  if (!editing && f.consent !== true) problems.consent = 'Confirm you own this camera or have permission to connect to it.';
  return problems;
}

// What is sent: on add, every field the person filled and the consent; on edit, only what changes (a blank address or
// password keeps the saved one; `project: null` clears the default project).
// ``pushing``: a camera that sends to AADML itself (an RTMP stream, or with ``kind: 'phone'`` a phone camera): no
// address, user name or password.
export function sourceBody(form, { editing = false, original = null, pushing = false, kind = 'rtmp' } = {}) {
  const f = form || {};
  const name = String(f.name || '').trim();
  const address = pushing ? '' : String(f.address || '').trim();
  const username = pushing ? '' : String(f.username || '').trim();
  const password = pushing ? '' : String(f.password || '');
  if (!editing && pushing) return { name, kind: kind === 'phone' ? 'phone' : 'rtmp', ...(f.project ? { project: f.project } : {}), consent: f.consent === true };
  if (!editing) {
    return {
      name, kind: f.machine ? 'connector' : 'url', address, ...(f.machine ? { machine: String(f.machine) } : {}),
      ...(username ? { username } : {}), ...(password ? { password } : {}), ...(f.project ? { project: f.project } : {}),
      consent: f.consent === true,
    };
  }
  const was = sourceForm(original);
  const body = {};
  if (name !== was.name) body.name = name;
  if ((f.project || '') !== was.project) body.project = f.project || null;
  if (address) body.address = address;
  if (!pushing && username !== was.username) body.username = username;
  if (password) body.password = password;
  return body;
}

// ── live view ────────────────────────────────────────────────────────────────────────────────────
// Live view goes through AADML's media relay, which reads rtsp:// and rtsps:// cameras only for now.
// A connector camera is read by its machine, not by AADML's relay: no live view of it yet (CLOUD_STREAMING_PLAN.md §11).
// A camera address the relay pulls, or a connector camera its machine sends to the relay (§12).
// An RTMP stream (§14): its camera pushes to the relay, which plays it as any camera.
// A phone camera (§16): the phone's browser sends to the relay, which plays it the same way.
export const canWatch = source => source?.kind === 'rtmp' || source?.kind === 'phone' || /^rtsps?:\/\//i.test(sourceShown(source));

// ── phone cameras (CLOUD_STREAMING_PLAN.md §16; backend phone_camera.py) ─────────────────────────────
export const PHONE_STEPS = ["Scan this with the phone's camera.", 'Tap Start and allow the camera.', 'Keep the page open while it sends.'];
export const PHONE_LINK_WARNING = 'Anyone who has this link can send video as this camera: share it only with the phone that films. It is shown only now.';
// What the page shows of a phone camera's link, checked: the link itself only when the answer that made it carried it,
// and only a link to this app's phone page (https, or http on this machine) with a secret that looks like one.
export function phoneLinkDetails(phone) {
  if (!phone || typeof phone !== 'object') return null;
  const raw = typeof phone.url === 'string' ? phone.url.trim() : '';
  const url = /^(https:\/\/[^\s/?#]+|http:\/\/(localhost|127\.0\.0\.1|testserver)(:[0-9]+)?)\/dashboard\/training-data\/#phonecam=[A-Za-z0-9_-]{30,100}$/.test(raw) ? raw : '';
  const when = v => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : '');
  return { url, expiresAt: when(phone.expires_at), linkSetAt: when(phone.link_set_at), expired: phone.expired === true,
    available: phone.available !== false, lifetimeDays: Number(phone.lifetime_days) || 7 };
}
// "Works until 25 Nov, 14:05, or until you make a new link." (or that it has ended)
export function phoneLinkUntil(details, locale) {
  if (!details) return '';
  if (details.expired) return "This camera's phone link has ended. Make a new one to send from a phone again.";
  if (!details.expiresAt) return 'It works until you make a new link.';
  const at = new Date(details.expiresAt).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return `The link works until ${at}, or until you make a new one.`;
}

// ── RTMP streams (CLOUD_STREAMING_PLAN.md §14; backend rtmp_push.py) ─────────────────────────────────
export const PUSH_KEY_WARNING = 'Keep the stream key secret: anyone who has it can send video as this camera. It is shown only now. If it is lost or shared, rotate it.';
export const PUSH_OBS_HELP = 'In OBS: Settings, Stream, Service "Custom...", then paste the Server and the Stream key. A device with one address field takes the full address.';
// What the page shows of an RTMP stream's push details, checked: only an rtmps:// server (never plain RTMP), and the
// stream key and full address only when the answer that made the key carried them. null when there is nothing usable.
export function pushDetails(push) {
  if (!push || typeof push !== 'object') return null;
  const server = typeof push.server === 'string' ? push.server.trim() : '';
  if (!/^rtmps:\/\/[^\s/?#]+\/$/i.test(server)) return null;
  const path = typeof push.path === 'string' && /^src[1-9][0-9]*$/.test(push.path) ? push.path : '';
  const key = typeof push.stream_key === 'string' && /^src[1-9][0-9]*\?user=src[1-9][0-9]*&pass=[A-Za-z0-9_-]{20,}$/.test(push.stream_key) ? push.stream_key : '';
  const url = key && typeof push.url === 'string' && push.url === `${server}${key}` ? push.url : '';
  return { server, path, streamKey: key, url, keySetAt: typeof push.key_set_at === 'string' ? push.key_set_at : '', available: push.available !== false };
}

export const LIVE_NOT_LIVE = 'Live view works for rtsp:// and rtsps:// cameras only for now.';
export const LIVE_UNAVAILABLE = 'Live view is not available right now. Try again in a few minutes.';
export const LIVE_GONE = 'This camera is not in this workspace any more.';
export const LIVE_NO_ANSWER = 'The camera did not answer.';
// The relay reached the camera and served its playlist, and the video still could not be played. A camera whose video
// the relay cannot carry as it is (H.264 with B-frames; live, 2026-11-17) is re-encoded for live view since 2026-11-18
// (the live answer's ``video``: reencoded, as_is, unknown, not_reencoded), so these words are only for a camera AADML
// could not re-encode, with the server's reason (``video_note``). Not "did not answer": it did.
export const LIVE_NOT_PLAYABLE = 'The camera answered, but its video could not be played live here, and AADML could not re-encode it for live view. Checks and streams still read it.';
// Not checked since re-encoding came: a check finds whether its video needs it.
export const LIVE_CHECK_FIRST = 'The camera answered, but its video could not be played live as it is. Check the camera: a check finds whether AADML must re-encode its video for live view, and it is then re-encoded.';
// It plays as it is or AADML re-encodes it, and the player still stopped: the camera or the connection dropped.
export const LIVE_STOPPED = 'The camera answered, but its live video stopped. Try again in a moment.';
// The page's own words when a refusal carried none of the server's (client.js apiFetch).
const GENERIC = ['AADML did not answer just now. Try again in a moment.', 'The request was refused.'];

// The live answer, checked: the playlist must be a path of this site, so the token is never sent to another server.
// A new token is asked for at `renew_after` seconds (else at four fifths of `expires_in`), never later than the
// token lasts and never sooner than 5 seconds. null when the answer cannot be used.
export function liveAnswer(body) {
  const playlist = typeof body?.playlist === 'string' ? body.playlist.trim() : '';
  const token = typeof body?.token === 'string' ? body.token.trim() : '';
  if (!/^\/(?![/\\])/.test(playlist) || /[\s\\]/.test(playlist) || !token) return null;
  const lasts = Number(body.expires_in) > 0 ? Number(body.expires_in) : 300;
  const renew = Number(body.renew_after) > 0 ? Number(body.renew_after) : lasts * 0.8;
  const seconds = Math.max(5, Math.min(renew, Math.max(5, lasts - 5)));
  // A connector camera (§12): ``ready`` false until its machine's video reaches the relay, ``job`` the live job to
  // follow, ``said`` what is happening meanwhile. A camera address is always ready.
  const job = Number.isInteger(body.job) && body.job > 0 ? body.job : null;
  const said = typeof body.said === 'string' ? body.said.trim().slice(0, 300) : '';
  // What the server knows of the camera's video (CLOUD_STREAMING_PLAN.md §14); '' from a server before 2026-11-18.
  const video = ['reencoded', 'as_is', 'unknown', 'not_reencoded'].includes(body.video) ? body.video : '';
  const videoNote = typeof body.video_note === 'string' ? body.video_note.trim().slice(0, 300) : '';
  return { playlist, token, renewInMs: Math.round(seconds * 1000), ready: body.ready !== false, job, said, video, videoNote };
}

// Why the player stopped after the relay served the playlist: LIVE_NOT_PLAYABLE only when AADML could not re-encode
// the camera (with the server's reason) or the server does not say.
export function notPlayableText(live) {
  if (live?.video === 'reencoded' || live?.video === 'as_is') return LIVE_STOPPED;
  if (live?.video === 'unknown') return LIVE_CHECK_FIRST;
  return live?.videoNote ? `${LIVE_NOT_PLAYABLE} ${live.videoNote}` : LIVE_NOT_PLAYABLE;
}

// Why live view did not start, in words: the server's own sentence where it gave one.
export function liveErrorText(error) {
  const own = typeof error?.message === 'string' && error.message && !GENERIC.includes(error.message) ? error.message : '';
  if (error?.serverCode === 'not_live') return own || LIVE_NOT_LIVE;
  if (error?.serverCode === 'relay_unavailable') return own || LIVE_UNAVAILABLE;
  if (error?.status === 404) return LIVE_GONE;
  return own || LIVE_UNAVAILABLE;
}

// ── camera management (CLOUD_STREAMING_PLAN.md §3.6; streaming_api._source_detail ``history`` and ``spend_month``) ──
const CAUSES = { check: 'Found by a check', machine: 'Found by its machine', stream: 'Found by a stream on it', change: 'Its address or sign-in was changed', push: 'Its camera started or stopped sending to AADML' };

// A camera's state changes, newest first, as the page lists them: when, the state as a badge, the reason and what
// found it; ``told`` when the workspace's Admins were sent a notice about it.
export function historyRows(history, now = Date.now()) {
  return (Array.isArray(history) ? history : []).filter(e => e && e.at).map((e, i) => ({
    key: `${e.at}-${i}`, at: e.at, when: timeAgo(e.at, now), badge: sourceState({ state: e.state }),
    reason: typeof e.reason === 'string' ? e.reason : '', cause: CAUSES[e.cause] || e.cause_label || '',
    told: e.notice === 'offline' ? 'Admins were told it went offline.' : e.notice === 'online' ? 'Admins were told it is back.' : '',
  }));
}

// "November 2026" for the answer's "2026-11"; '' when it cannot be read.
export function monthText(month) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
  if (!m) return '';
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

// What the camera cost this workspace this month: its streams' answered frames, its kept recordings, and the total.
export function spendItems(spend) {
  if (!spend || typeof spend !== 'object') return [];
  // Under a cent is said as it is (live, 2026-11-19: a day of 200 MB kept, $0.0002, showed as $0.00, as if not charged).
  const money = v => {
    const n = Number(v) || 0;
    if (n > 0 && n < 0.0001) return 'under $0.0001';
    if (n > 0 && n < 0.01) return `$${n.toFixed(4)}`;
    return usdText(n) || '$0.00';
  };
  const frames = Number(spend.frames) || 0; const days = Number(spend.recording_days) || 0;
  return [
    { key: 'frames', label: 'Frames answered', value: money(spend.frames_usd), hint: `${frames.toLocaleString('en-US')} frame${frames === 1 ? '' : 's'}` },
    { key: 'recording', label: 'Recording storage', value: money(spend.recording_usd), hint: `${days} day${days === 1 ? '' : 's'} charged` },
    { key: 'total', label: 'Total', value: money(spend.total_usd), hint: '' },
  ];
}

// The Connectors card: the workspace's machines that have cameras (the sources' ``machine``), with what the machines
// list says of each (its state and agent version) and how many cameras it has. A removed machine is said as removed.
export function connectorRows(machines, sources) {
  const cameras = new Map(); const named = new Map();
  for (const s of sources || []) {
    const m = s && s.kind === 'connector' && !isPublic(s) ? s.machine : null;
    if (!m || m.id === undefined || m.id === null) continue;
    const id = String(m.id);
    cameras.set(id, (cameras.get(id) || 0) + 1);
    if (!named.has(id)) named.set(id, m);
  }
  const known = new Map((machines || []).filter(m => m && m.id !== undefined && m.id !== null).map(m => [String(m.id), m]));
  // Every machine of the workspace that is not removed (one with no camera yet too: it can be removed or given cameras
  // here), and a removed one still named by a camera. Live, 2026-11-18: the owner found no way to remove a machine.
  const ids = new Set([...cameras.keys(), ...[...known.values()].filter(m => m.state !== 'removed').map(m => String(m.id))]);
  return [...ids].map(id => {
    const m = known.get(id) || named.get(id) || {};
    const state = m.state === 'online' ? 'online' : m.state === 'removed' ? 'removed' : 'offline';
    return { id, name: m.name || 'A machine', state, badge: state === 'online' ? ['green', 'Online'] : ['neutral', state === 'removed' ? 'Removed' : 'Offline'],
      agent: typeof m.agent_version === 'string' ? m.agent_version : '', cameras: cameras.get(id) || 0 };
  }).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export function connectorLine(row) {
  const n = Number(row?.cameras) || 0;
  return [`${n} camera${n === 1 ? '' : 's'}`, row?.agent ? `agent ${row.agent}` : ''].filter(Boolean).join(' · ');
}

// ── a camera's events (stream_events_api.py; CLOUD_STREAMING_PLAN.md §3.5; CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §10.4) ─
// An event is raised by a Raise event step of a camera workflow (ADM-1448): it has a name ("intrusion") and names the
// workflow that raised it. Camera rules are gone: what a rule did (tracking, zones, lines, time in zone, alerts, a
// device) is a step on the workflow canvas now. Only the workspace's own cameras have events; they are newest first,
// each with a 15-minute link to its snapshot.
export const streamEvents = {
  list: (source, { page = 1, limit = 20 } = {}) => {
    const query = new URLSearchParams({ page: String(Math.max(1, Number(page) || 1)), limit: String(Math.max(1, Number(limit) || 20)) });
    return apiFetch(`${SOURCES}${enc(source)}/events/?${query.toString()}`);
  },
  // "Wrong? Fix it" (Phase B): a camera manager marks an event right or wrong; '' clears the mark.
  verdict: (event, verdict) => apiFetch(`${APP}/stream-events/${enc(event)}/verdict/`, { method: 'POST', body: { verdict }, timeoutMs: SLOW }),
};

// A person's own camera-alert settings: quiet hours (Pakistan time) and whether alerts e-mail them. An Alert people step
// of a camera workflow reaches each person by these (a critical alert e-mails even in quiet hours).
export const myCameraAlerts = {
  get: () => apiFetch(`${APP}/workspace/camera-alerts/me/`),
  save: body => apiFetch(`${APP}/workspace/camera-alerts/me/`, { method: 'POST', body, timeoutMs: SLOW }),
};

// An event's name, as its Raise event step named it ("intrusion"). An event kept from before camera workflows has the
// words of the rule it came from (`rule_text`, or an older answer's `rule.text`, or the timeline's `rule`).
export function eventName(event) {
  const name = [event?.name, event?.rule_text, event?.rule?.text, event?.rule].find(v => typeof v === 'string' && v.trim());
  return name ? name.trim() : 'Camera event';
}
// The workflow that raised an event ({ id, name }), or null for an event kept from before camera workflows.
export function eventWorkflow(event) {
  const w = event?.workflow;
  if (!w || typeof w !== 'object') return null;
  const name = typeof w.name === 'string' && w.name.trim() ? w.name.trim() : (w.id !== undefined && w.id !== null ? `Workflow ${w.id}` : '');
  return name ? { id: w.id ?? null, name } : null;
}
// The Workflow Builder's address of a workflow, to open the one that raised an event ('' when it is not known).
export function workflowLinkOf(workflow) {
  const id = workflow?.id;
  return /^[1-9][0-9]{0,11}$/.test(String(id ?? '')) ? `/dashboard/workflow-builder/${id}` : '';
}

// What an event found: "wall 2" (what the step that raised it matched), and when, in UTC.
export function matchedText(event) {
  const matched = event?.matched || {};
  const skip = ['zone', 'line', 'direction', 'track', 'tracks', 'seconds'];
  const found = Object.entries(matched).filter(([name, count]) => !skip.includes(name) && typeof count === 'number').map(([name, count]) => `${name} ${count}`);
  let text = found.join(', ') + (typeof matched.zone === 'string' && matched.zone ? ` in ${matched.zone}` : '');
  if (typeof matched.line === 'string') text += ` across ${matched.line}${matched.direction ? ` (${matched.direction})` : ''}`;
  if (Number(matched.seconds) > 0) text += ` for ${Math.round(Number(matched.seconds) / 60) >= 1 ? `${Math.round(Number(matched.seconds) / 60)} min` : `${matched.seconds} s`}`;
  return text;
}
export function eventTime(event) {
  const iso = event?.frame_at || event?.at;
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 19)} UTC`;
}

// The Workflow Builder, opened with a camera-event trigger of this camera already on the canvas (WorkflowsList.vue
// reads these; src/utils/cameraWorkflow.js makes the canvas). The link carries the camera's own workspace
// (``source.workspace``, as the server says it), so the workflow is made there and nowhere else.
export const CAMERA_TRIGGER = 'training.stream_event';
export function workflowFromCamera(source) {
  const query = new URLSearchParams({ trigger: CAMERA_TRIGGER, source: String(source?.id ?? '') });
  if (source?.name) query.set('camera', String(source.name).slice(0, 80));
  const workspace = source?.workspace?.id;
  if (workspace != null && /^[1-9][0-9]{0,11}$/.test(String(workspace))) query.set('workspace', String(workspace));
  return `/dashboard/workflow-builder?${query.toString()}`;
}

// ── a camera's zones, privacy masks and lines (camera_zones_api.py; SMART_CAMERA_AI_PLAN.md Phase A) ───────────────
// Points are fractions of the picture (0..1). Listed by anyone who may see the workspace's cameras, changed by its
// camera managers; only the workspace's own cameras have them. A saved zone or line is picked in a camera workflow's
// In zone, Time in zone or Line counter step, which copies its points in. The shape rules are shared with the Workflow
// Builder's shape editor (src/utils/frameShapes.js), one copy.
export const cameraZones = {
  list: source => apiFetch(`${SOURCES}${enc(source)}/zones/`),
  add: (source, body) => apiFetch(`${SOURCES}${enc(source)}/zones/`, { method: 'POST', body, timeoutMs: SLOW }),
  update: (source, zone, body) => apiFetch(`${SOURCES}${enc(source)}/zones/${enc(zone)}/`, { method: 'PATCH', body, timeoutMs: SLOW }),
  remove: (source, zone) => apiFetch(`${SOURCES}${enc(source)}/zones/${enc(zone)}/`, { method: 'DELETE', timeoutMs: SLOW }),
};
export const ZONE_KINDS = [
  { key: 'zone', label: 'Zone', help: 'An area, such as a desk or a door. A camera workflow\'s In zone or Time in zone step can use it.' },
  { key: 'mask', label: 'Privacy mask', help: 'Painted black on every frame before any model, the detector, a workflow or a snapshot sees it.' },
  { key: 'line', label: 'Line', help: 'Two points. A camera workflow\'s Line counter step can count what crosses it, in and out.' },
];
export { ZONE_POINTS_MAX, zonePoint, zoneSvgPoints, zoneProblems } from '../../../src/utils/frameShapes.js';

// ── searching the workspace's camera events (camera_search.py; SMART_CAMERA_AI_PLAN.md Phase E) ─────────────────────
// A time from a datetime-local field has no zone: the server reads it as Pakistan time.
function eventQuery({ q = '', camera = '', class: klass = '', since = '', until = '', unusual = false, page = 1 } = {}) {
  const query = new URLSearchParams();
  if (String(q).trim()) query.set('q', String(q).trim());
  if (camera) query.append('camera', String(camera));
  if (String(klass).trim()) query.set('class', String(klass).trim());
  if (since) query.set('since', since);
  if (until) query.set('until', until);
  if (unusual) query.set('unusual', '1');
  if (Number(page) > 1) query.set('page', String(page));
  return query.toString();
}
export const cameraEvents = {
  search: (filters = {}) => { const text = eventQuery(filters); return apiFetch(`${APP}/workspace/stream-events/${text ? `?${text}` : ''}`, { timeoutMs: SLOW }); },
  similar: event => apiFetch(`${APP}/stream-events/${enc(event)}/similar/`, { timeoutMs: SLOW }),
  timeline: ({ since = '', until = '' } = {}) => {
    const query = new URLSearchParams();
    if (since) query.set('since', since);
    if (until) query.set('until', until);
    const text = query.toString();
    return apiFetch(`${APP}/workspace/stream-events/timeline/${text ? `?${text}` : ''}`, { timeoutMs: SLOW });
  },
};
export { eventQuery };
// The workspace's camera event list (ADM-1448 Phase 2; backend camera_event_types_api.py): the standard events, its
// custom ones and the names its published workflows use, each with where it is used ({ events, limits, may: {
// change } }). A camera manager adds, renames, describes and deletes custom events; every answer carries the list
// again. 409 `exists` (the name is taken) and `in_use` (a published workflow raises it) come with the server's words.
export const cameraEventTypes = {
  list: () => apiFetch(`${APP}/workspace/camera-event-types/`),
  add: ({ name, description = '' }) => apiFetch(`${APP}/workspace/camera-event-types/`, { method: 'POST', body: { name, description } }),
  change: (id, changes) => apiFetch(`${APP}/workspace/camera-event-types/${enc(id)}/`, { method: 'PATCH', body: changes }),
  remove: id => apiFetch(`${APP}/workspace/camera-event-types/${enc(id)}/`, { method: 'DELETE' }),
};
// Where an event name is used, in words: "Raised by Gate watch; waited for by Alert the guard".
export function eventUsesText(event) {
  const uses = Array.isArray(event?.used_by) ? event.used_by : [];
  const names = as => [...new Set(uses.filter(u => u?.as === as).map(u => String(u?.workflow?.name || '').trim()).filter(Boolean))];
  const raised = names('raise'); const waited = names('trigger');
  return [raised.length ? `Raised by ${raised.join(', ')}` : '', waited.length ? `Starts ${waited.join(', ')}` : ''].filter(Boolean).join('; ');
}
// Where each event sits on its camera's strip (0..100 % of the time range), with its words for a tooltip.
export function timelineDots(line) {
  if (!line?.cameras) return [];
  const start = Date.parse(line.since); const end = Date.parse(line.until);
  const span = Math.max(1, end - start);
  return line.cameras.map(c => ({ id: c.id, name: c.name, dots: (c.events || []).map(e => ({
    id: e.id, name: eventName(e), unusual: !!e.unusual,
    left: Math.min(100, Math.max(0, ((Date.parse(e.at) - start) / span) * 100)),
    when: new Date(e.at).toLocaleString('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }),
  })) }));
}
