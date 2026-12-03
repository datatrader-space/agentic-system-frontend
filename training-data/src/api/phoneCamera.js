// A phone's own camera sent to AADML from its browser, no app (CLOUD_STREAMING_PLAN.md §16; backend phone_camera.py):
// WebRTC with WHIP. The phone page (PhoneCameraSend.vue) opens the camera with getUserMedia, makes one send-only
// RTCPeerConnection, POSTs its SDP offer to the camera's WHIP address (/live-publish/src<id>/whip, which nginx passes to
// AADML's media relay) with the phone link's secret as the Bearer credential, and sets the relay's answer. Stopping
// DELETEs the session the relay answered with. H.264 is asked for first (the relay's live view and recordings play it
// in every browser), then VP9 and AV1; a phone with none of them sends what its browser offers.
//
// This file imports nothing, so the same code runs in the phone page and, unchanged, in the local WebRTC test page.

// What the phone's camera is asked for: the back camera by default, at the quality AADML asks for (backend
// camera_quality.ask: the camera's recording settings; 1280x720 at 25 frames a second unless chosen) where it can.
export const DEFAULT_ASK = { width: 1280, height: 720, fps: 25 };
export function cameraConstraints(facing = 'environment', ask = DEFAULT_ASK) {
  const a = { ...DEFAULT_ASK, ...(ask || {}) };
  return {
    video: { facingMode: { ideal: facing === 'user' ? 'user' : 'environment' }, width: { ideal: a.width }, height: { ideal: a.height }, frameRate: { ideal: a.fps } },
    audio: false,
  };
}
// A computer's own camera (the Webcam source, ADM-1448, CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §10.7): the one the person
// picked (`deviceId`), else the browser's own choice, at the same asked quality, no sound. It is sent by the same
// publish() as a phone's camera.
export function webcamConstraints(deviceId = '', ask = DEFAULT_ASK) {
  const a = { ...DEFAULT_ASK, ...(ask || {}) };
  return {
    video: { ...(deviceId ? { deviceId: { exact: String(deviceId) } } : {}), width: { ideal: a.width }, height: { ideal: a.height }, frameRate: { ideal: a.fps } },
    audio: false,
  };
}
// The computer's cameras, as the browser lists them: [{ id, label }]. Their names stay hidden until the person allows a
// camera once ("Camera 1", "Camera 2" until then). [] where the browser cannot tell.
export async function videoInputs(devices = globalThis.navigator?.mediaDevices) {
  try {
    const list = ((await devices?.enumerateDevices?.()) || []).filter(d => d?.kind === 'videoinput');
    return list.map((d, i) => ({ id: String(d.deviceId || ''), label: String(d.label || '').trim() || `Camera ${i + 1}` }));
  } catch { return []; }
}
// The asked quality as one value, to tell when it changed.
export const askKey = ask => (ask ? `${ask.width}x${ask.height}@${ask.fps}/${ask.max_kbps || ''}` : '');

// Whether the phone has a microphone at all: the browser lists its devices without asking (their names stay hidden until
// the person allows one), so the page knows before it asks. False where the browser cannot tell.
export async function hasMicrophone(devices = globalThis.navigator?.mediaDevices) {
  try { return ((await devices?.enumerateDevices?.()) || []).some(d => d?.kind === 'audioinput'); }
  catch { return false; }
}

// What the phone's microphone is asked for: sound alone, RAW, one channel. A call's filters (echo cancellation, noise
// suppression, automatic gain) remove exactly what is listened for: a siren, an alarm, breaking glass (live, 2026-11-23:
// 61 windows of a phone's sound with them on, and nothing heard).
export const SOUND_CONSTRAINTS = { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 }, video: false };

// Open the phone's other camera. A phone opens one camera at a time: asking for the front one while the back one is
// still open fails with NotReadableError ("the camera is in use by another app"), live on a phone, 2026-11-18. So the
// open camera is let go first, then the other one is asked for; the page puts its track on the sender already sending
// (RTCRtpSender.replaceTrack), so the WHIP session goes on. When the other camera cannot be opened, the one that was
// open (`back`) is opened again so the phone keeps sending, and the first error is thrown with `reopened`: that stream,
// or null when it could not be opened either.
export async function swapCamera({ stream, facing, back, getUserMedia, ask = DEFAULT_ASK }) {
  for (const track of stream?.getTracks?.() || []) { try { track.stop(); } catch { /* already stopped */ } }
  try { return await getUserMedia(cameraConstraints(facing, ask)); }
  catch (error) {
    let reopened = null;
    try { reopened = await getUserMedia(cameraConstraints(back, ask)); } catch { reopened = null; }
    const failed = error instanceof Error ? error : new Error(String(error));
    try { failed.reopened = reopened; } catch { /* a frozen error: the caller sees no reopened stream */ }
    throw failed;
  }
}

// A picture's shape from its size: 'landscape', 'portrait' or '' while not known. The browser turns the camera's frames
// itself before it sends them (the relay's WebRTC answer takes no urn:3gpp:video-orientation, so nothing is sent
// unturned: seen in MediaMTX 1.15.4's answer, 2026-11-18), so what the phone shows is what AADML gets.
export function shapeOf(width, height) {
  const w = Number(width) || 0; const h = Number(height) || 0;
  if (!w || !h) return '';
  return w >= h ? 'landscape' : 'portrait';
}

// A phone whose screen does not turn (Android's Auto-rotate off, the iPhone's Portrait Orientation Lock on) sends a
// portrait picture however it is held: the browser turns the frames by the screen, not by how the phone is held. Where
// the browser can hold the screen in landscape itself (Android Chrome: full screen, then screen.orientation.lock), the
// page offers it; elsewhere (an iPhone) it says how to let the screen turn.
export function canHoldLandscape(doc = globalThis.document, scr = globalThis.screen) {
  return !!(doc?.fullscreenEnabled && typeof doc.documentElement?.requestFullscreen === 'function'
    && typeof scr?.orientation?.lock === 'function');
}
export async function holdLandscape(doc = globalThis.document, scr = globalThis.screen) {
  if (!canHoldLandscape(doc, scr)) return false;
  let entered = false;
  try {
    if (!doc.fullscreenElement) { await doc.documentElement.requestFullscreen({ navigationUI: 'hide' }); entered = true; }
    await scr.orientation.lock('landscape');
    return true;
  } catch {
    if (entered) { try { await doc.exitFullscreen(); } catch { /* already left */ } }
    return false;
  }
}
export async function releaseLandscape(doc = globalThis.document, scr = globalThis.screen) {
  try { scr?.orientation?.unlock?.(); } catch { /* not held */ }
  if (doc?.fullscreenElement) { try { await doc.exitFullscreen(); } catch { /* already left */ } }
}

// The codecs the relay's live view and recordings can carry (MediaMTX 1.15.4's HLS muxer takes AV1, VP9, H265 and
// H264, never VP8: "the stream doesn't contain any supported codec", seen in the local test with a browser that had no
// H.264 encoder), in the order they are asked for: H.264 first (every browser plays it), then VP9 and AV1.
const WANTED = ['video/h264', 'video/vp9', 'video/av1'];

// The browser's video codecs in that order (H.264 with packetization-mode 1 before 0, as the relay prefers), the others
// after in the browser's own order; the list as it was when it has none of them.
export function codecOrder(codecs) {
  const list = Array.isArray(codecs) ? codecs.filter(c => c && typeof c.mimeType === 'string') : [];
  const rank = c => { const i = WANTED.indexOf(c.mimeType.toLowerCase()); return i < 0 ? WANTED.length : i; };
  const mode1 = c => /packetization-mode=1/.test(c.sdpFmtpLine || '');
  return list.map((c, i) => [c, i]).sort(([a, i], [b, j]) => (rank(a) - rank(b)) || (Number(mode1(b)) - Number(mode1(a))) || (i - j))
    .map(([c]) => c);
}

// Ask for that order on a transceiver when the browser lets a page choose (setCodecPreferences); returns the codec now
// asked for first ('H264', 'VP9', 'AV1'), or '' when the browser's own order is kept.
export function preferCodecs(transceiver, Sender = globalThis.RTCRtpSender) {
  try {
    const codecs = Sender?.getCapabilities?.('video')?.codecs;
    if (!codecs?.length || typeof transceiver?.setCodecPreferences !== 'function') return '';
    const ordered = codecOrder(codecs);
    const first = ordered[0]?.mimeType.toLowerCase();
    if (!WANTED.includes(first)) return '';
    transceiver.setCodecPreferences(ordered);
    return first.slice('video/'.length).toUpperCase();
  } catch { return ''; }
}

// The session's own address, from the relay's Location answer: always under /live-publish/ on this site (the relay
// says /src<id>/whip/<session>; AADML's nginx already gives it back under /live-publish/). '' when it is not one.
export function sessionUrlOf(location, whipUrl) {
  const raw = String(location || '').trim();
  const path = raw.replace(/^https?:\/\/[^/]+/i, '').split('?')[0];
  const m = /^(?:\/live-publish)?\/(src[1-9][0-9]{0,11}a?)\/whip\/([0-9a-fA-F-]{36})$/.exec(path);
  const whip = /^(?:https?:\/\/[^/]+)?\/live-publish\/(src[1-9][0-9]{0,11}a?)\/whip$/.exec(String(whipUrl || ''));
  if (!m || !whip || m[1] !== whip[1]) return '';
  return `/live-publish/${m[1]}/whip/${m[2]}`;
}

// The WHIP address the phone page was told (GET phone-camera/): this site's /live-publish/src<id>/whip only.
export function whipUrlOk(url) {
  return /^\/live-publish\/src[1-9][0-9]{0,11}\/whip$/.test(String(url || ''));
}

// Where the phone sends its SOUND (POST phone-camera/sound/): its camera's own sound path, src<id>a, never the video's:
// AADML records the video and viewers watch it, and neither ever gets the sound (backend media_relay.sound_path_of).
export function soundWhipUrlOk(url) {
  return /^\/live-publish\/src[1-9][0-9]{0,11}a\/whip$/.test(String(url || ''));
}

export class PublishError extends Error {
  constructor(code, message, status = 0) { super(message); this.code = code; this.status = status; }
}

export const REFUSED_TEXT = 'AADML refused this phone link. It may have been replaced by a new one or ended: open the new link from the camera\'s page.';
export const RELAY_TEXT = 'AADML could not take the video right now. It tries again by itself.';
export const NETWORK_TEXT = 'Could not reach AADML. Check the phone\'s connection; it tries again by itself.';

// Wait until the browser has gathered its candidates (the whole offer goes in one POST), at most `ms`.
export function gathered(pc, ms = 2500) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise(resolve => {
    const done = () => { clearTimeout(timer); pc.removeEventListener?.('icegatheringstatechange', check); resolve(); };
    const check = () => { if (pc.iceGatheringState === 'complete') done(); };
    const timer = setTimeout(done, ms);
    pc.addEventListener?.('icegatheringstatechange', check);
  });
}

// Send `stream`'s video to `whipUrl` with `secret`. Returns { pc, sender, sessionUrl, codec, stop() }; throws a
// PublishError: 'refused' (the link is not taken: do not try again), 'relay' or 'network' (try again later). MediaMTX
// 1.15.4 answers an offer its auth hook refused with 400, not 401 (internal/servers/webrtc/http_server.go tests the
// wrong error), so a 'relay' failure can be a refused link too: the phone page asks AADML about its link before it
// tries again (PhoneCameraSend.vue).
// `onState(state)` hears the connection's state: 'connecting', 'connected', 'disconnected', 'failed', 'closed'.
// `sound`: send `stream`'s microphone alone, to the camera's sound path (soundWhipUrlOk), instead of its video.
export async function publish({ whipUrl, secret, stream, onState = () => {}, fetchImpl = globalThis.fetch, PeerConnection = globalThis.RTCPeerConnection, Sender = globalThis.RTCRtpSender, gatherMs = 2500, sound = false, maxKbps = 0 } = {}) {
  if (!(sound ? soundWhipUrlOk(whipUrl) : whipUrlOk(whipUrl))) throw new PublishError('refused', 'This phone link does not lead to an AADML camera.');
  const track = sound ? stream?.getAudioTracks?.()[0] : stream?.getVideoTracks?.()[0];
  if (!track) throw new PublishError('camera', sound ? 'The microphone gave no sound.' : 'The camera gave no video.');
  const pc = new PeerConnection({ bundlePolicy: 'max-bundle' });
  let closed = false;
  const close = () => { if (!closed) { closed = true; try { pc.close(); } catch { /* already closed */ } } };
  pc.addEventListener?.('connectionstatechange', () => onState(pc.connectionState));
  try {
    // The video is capped at the asked quality's bitrate (a 1080p picture needs more than the browser's own default).
    const capped = !sound && Number(maxKbps) > 0 ? { sendEncodings: [{ maxBitrate: Math.round(Number(maxKbps) * 1000) }] } : {};
    const transceiver = pc.addTransceiver(track, { direction: 'sendonly', streams: [stream], ...capped });
    const asked = sound ? '' : preferCodecs(transceiver, Sender);
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc, gatherMs);
    let response;
    try {
      response = await fetchImpl(whipUrl, {
        method: 'POST', body: pc.localDescription.sdp,
        headers: { 'Content-Type': 'application/sdp', Authorization: `Bearer ${secret}` },
        credentials: 'omit', cache: 'no-store', redirect: 'error',
      });
    } catch { throw new PublishError('network', NETWORK_TEXT); }
    if (response.status === 401 || response.status === 403 || response.status === 404) throw new PublishError('refused', REFUSED_TEXT, response.status);
    if (response.status !== 201) throw new PublishError('relay', RELAY_TEXT, response.status);
    const answer = await response.text();
    const sessionUrl = sessionUrlOf(response.headers.get('Location'), whipUrl);
    await pc.setRemoteDescription({ type: 'answer', sdp: answer });
    const codec = (/a=rtpmap:\d+ (H264|VP8|VP9|AV1|H265|opus)\//i.exec(answer) || [])[1] || '';
    return {
      pc, sender: transceiver.sender, sessionUrl, codec: codec.toUpperCase(), asked,
      // Tell the relay the phone stopped (so the camera goes offline at once), then close. `keepalive` lets it leave
      // while the page itself is closing.
      stop: async () => {
        close();
        if (!sessionUrl) return;
        try { await fetchImpl(sessionUrl, { method: 'DELETE', credentials: 'omit', cache: 'no-store', keepalive: true }); } catch { /* the relay ends it by itself */ }
      },
    };
  } catch (e) {
    close();
    throw e instanceof PublishError ? e : new PublishError('relay', RELAY_TEXT);
  }
}

// How long to wait before trying again after the n-th failure in a row: 2, 4, 8, then 15 seconds.
export const retryDelay = n => Math.min(15000, 2000 * 2 ** Math.max(0, Math.min(3, n - 1)));
