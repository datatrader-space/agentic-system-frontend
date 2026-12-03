// The Webcam video source (ADM-1448, CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §10.7): the computer's own camera, sent from
// this browser exactly as a phone camera sends (WebRTC WHIP to the camera's relay path; src/api/phoneCamera.js
// publish), while the page stays open. ONE place talks to AADML about it, so the shape of the answer is adjusted here
// only.
//
// WHAT THIS ASSUMES of the backend (being built beside this page; adjust here when the final shape differs):
//   1. Adding one is the same POST as a phone camera, workspace/video-sources/, with the phone kind and the device:
//        { name, kind: 'phone', device: 'webcam', consent: true, project? }
//      answered as a phone camera is: { said, source: { id, name, kind: 'phone', device: 'webcam',
//      phone: { url: 'https://<site>/dashboard/training-data/#phonecam=<secret>', ... } } }.
//   2. The camera's publish credentials are its phone link's secret (the fragment of source.phone.url), and its WHIP
//      address is read with that secret from GET phone-camera/ ({ whip: '/live-publish/src<id>/whip' }), as the phone
//      page reads it (src/api/phone.js phoneCameraApi.info).
// The secret stays in this page's memory only: never stored, never shown, never in an address (publish() sends it as
// the Bearer credential of the WHIP request).
import { phoneCamSecret, phoneCameraApi } from './phone.js';
import { whipUrlOk } from './phoneCamera.js';
import { videoSources } from './streaming.js';

export const WEBCAM_DEVICE = 'webcam';

// What is said when AADML's answer does not carry what this page needs to send (a server older or newer than it).
export const WEBCAM_ANSWER_TEXT = 'The webcam was added, but AADML did not say where to send it. Reload this page (Ctrl+Shift+R) and try again.';

// The body that adds a webcam: the phone kind with device "webcam" (§10.7), the same consent as every source.
export function webcamBody({ name, project = '', consent = false } = {}) {
  return { name: String(name || '').trim(), kind: 'phone', device: WEBCAM_DEVICE, ...(project ? { project } : {}), consent: consent === true };
}

// The phone link's secret in an answer's source ('' when there is none).
export function webcamSecretOf(source) {
  const url = typeof source?.phone?.url === 'string' ? source.phone.url : '';
  const hash = url.includes('#') ? url.slice(url.indexOf('#')) : '';
  return phoneCamSecret(hash);
}

/**
 * Add a webcam source and get what this page sends it with. Resolves { source, said, whipUrl, secret }; throws the
 * server's refusal (an ApiError, with `field` for a field it names), or an Error with WEBCAM_ANSWER_TEXT when the answer
 * does not carry a send address. `api` is for tests.
 */
export async function addWebcam(form, { sources = videoSources, phone = phoneCameraApi } = {}) {
  const answer = await sources.add(webcamBody(form));
  const source = answer?.source || null;
  const secret = webcamSecretOf(source);
  if (!source || !secret) throw Object.assign(new Error(WEBCAM_ANSWER_TEXT), { source, said: answer?.said || '' });
  const info = await phone.info(secret);
  if (!whipUrlOk(info?.whip)) throw Object.assign(new Error(WEBCAM_ANSWER_TEXT), { source, said: answer?.said || '' });
  return { source, said: answer?.said || '', whipUrl: info.whip, secret };
}
