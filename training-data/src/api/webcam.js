// The Webcam video source (ADM-1448, CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §10.7): the computer's own camera, sent from
// this browser exactly as a phone camera sends (WebRTC WHIP to the camera's relay path; src/api/phoneCamera.js
// publish), while the page stays open. ONE place talks to AADML about it, so the shape of the answer is adjusted here
// only.
//
// THE BACKEND'S SHAPE (training_models_data/phone_camera.py webcam_info / webcam_start, ADM-1448):
//   1. Adding one: POST workspace/video-sources/ { name, kind: 'phone', device: 'webcam', consent: true, project? }
//      answers 201 { said, source: { id, name, kind: 'phone', device: 'webcam', webcam: { whip, token, expires_at,
//      video, note } } }.
//   2. Each later Start: POST workspace/video-sources/<id>/webcam/ answers { said, source: { ..., webcam: { whip, token,
//      ... } } }; the camera's earlier token stops at once.
//   3. Sending: publish() POSTs the SDP offer to `whip` with `token` as the Bearer credential, as the phone page does.
// The token stays in this page's memory only: never stored, never shown, never in an address.
import { apiFetch } from './client.js';
import { whipUrlOk } from './phoneCamera.js';
import { videoSources } from './streaming.js';

export const WEBCAM_DEVICE = 'webcam';

// What is said when AADML's answer does not carry what this page needs to send (a server older or newer than it).
export const WEBCAM_ANSWER_TEXT = 'The webcam was added, but AADML did not say where to send it. Reload this page (Ctrl+Shift+R) and try again.';

// The body that adds a webcam: the phone kind with device "webcam" (§10.7), the same consent as every source.
export function webcamBody({ name, project = '', consent = false } = {}) {
  return { name: String(name || '').trim(), kind: 'phone', device: WEBCAM_DEVICE, ...(project ? { project } : {}), consent: consent === true };
}

// Where and with what this page sends, from an answer's source: { whipUrl, secret } or null.
export function webcamTargetOf(source) {
  const cam = source?.webcam;
  const token = typeof cam?.token === 'string' ? cam.token : '';
  return token && whipUrlOk(cam?.whip) ? { whipUrl: cam.whip, secret: token } : null;
}

function targetOrThrow(answer) {
  const source = answer?.source || null;
  const target = webcamTargetOf(source);
  if (!target) throw Object.assign(new Error(WEBCAM_ANSWER_TEXT), { source, said: answer?.said || '' });
  return { source, said: answer?.said || '', ...target };
}

/**
 * Add a webcam source and get what this page sends it with. Resolves { source, said, whipUrl, secret }; throws the
 * server's refusal (an ApiError, with `field` for a field it names), or an Error with WEBCAM_ANSWER_TEXT when the answer
 * does not carry a send address. `sources` is for tests.
 */
export async function addWebcam(form, { sources = videoSources } = {}) {
  return targetOrThrow(await sources.add(webcamBody(form)));
}

/** A fresh send credential for an added webcam (each Start after the first): resolves as addWebcam does. */
export async function startWebcam(id, { fetcher = apiFetch } = {}) {
  return targetOrThrow(await fetcher(`/training-data/app/workspace/video-sources/${encodeURIComponent(id)}/webcam/`,
    { method: 'POST', body: {}, timeoutMs: 30000 }));
}
