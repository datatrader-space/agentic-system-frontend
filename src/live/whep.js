// Live view over WebRTC (WHEP, RFC 9725; ADM-843 item 3, agentic-docs/CAMERA_LIVE_STREAMING_PRODUCTION_PLAN.md §3).
// The page offers to receive one video track; AADML's media relay answers through nginx's /live-watch/ after asking
// AADML's hook about the same short-lived view token the HLS player sends (Authorization: Bearer, never in a link).
// Plain RTCPeerConnection, no library. Well under a second behind, where HLS is a few seconds: the shared player
// (src/live/AnnotatedPlayer.vue, used by Training Data's LiveView.vue, the stream page and the Workflow Builder's Run
// panel; ADM-1517) tries this first and plays the HLS playlist when it does not play.

// Only the relay's own addresses are ever asked: a page never sends the token anywhere else.
// A camera's stream path is `src` + its UUID's 32 hex digits (ADM-1452), as the HLS playlist's.
const OFFER = /^\/live-watch\/src[0-9a-f]{32}\/whep$/;
const SESSION = /^\/live-watch\/src[0-9a-f]{32}\/whep\/[0-9a-fA-F-]{36}$/;

export function whepAddress(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  return OFFER.test(text) ? text : '';
}

export function webrtcSupported(win = globalThis) {
  return typeof win?.RTCPeerConnection === 'function';
}

class WhepError extends Error {
  constructor(code, status = 0) { super(code); this.code = code; this.status = status; }
}

// Every candidate in the offer (no trickle: the relay gives one public candidate, and one round trip is simpler than
// PATCHes), or what is there after waitMs.
function gathered(pc, waitMs) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise(resolve => {
    const done = () => { clearTimeout(timer); pc.removeEventListener?.('icegatheringstatechange', check); resolve(); };
    const check = () => { if (pc.iceGatheringState === 'complete') done(); };
    const timer = setTimeout(done, waitMs);
    pc.addEventListener('icegatheringstatechange', check);
  });
}

// Opens a session and resolves with { stream, close, onLost } once the relay's video track has arrived, within
// timeoutMs; rejects (and leaves nothing open) otherwise: refused (401/403/404), not supported, or no video in time.
export async function whepOpen({ url, token, timeoutMs = 5000, gatherMs = 1500, fetchImpl = globalThis.fetch,
  Peer = globalThis.RTCPeerConnection } = {}) {
  const address = whepAddress(url);
  if (!address || !token) throw new WhepError('no_address');
  if (typeof Peer !== 'function') throw new WhepError('unsupported');
  const pc = new Peer({ bundlePolicy: 'max-bundle' });
  let session = '';
  let closed = false;
  const lostHandlers = [];
  const close = () => {
    if (closed) return;
    closed = true;
    try { pc.close(); } catch { /* already closed */ }
    if (session) fetchImpl(session, { method: 'DELETE' }).catch(() => { /* the relay ends it by itself */ });
  };
  try {
    pc.addTransceiver('video', { direction: 'recvonly' });
    const track = new Promise((resolve) => {
      pc.addEventListener('track', (event) => { resolve(event.streams?.[0] || new MediaStream([event.track])); });
    });
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc, gatherMs);
    const answer = await fetchImpl(address, {
      method: 'POST',
      headers: { 'Content-Type': 'application/sdp', Authorization: `Bearer ${token}` },
      body: pc.localDescription.sdp,
    });
    if (answer.status !== 201) throw new WhepError(answer.status === 429 ? 'busy' : 'refused', answer.status);
    const location = answer.headers.get('Location') || '';
    session = SESSION.test(location) ? location : '';
    await pc.setRemoteDescription({ type: 'answer', sdp: await answer.text() });
    let timer;
    const late = new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new WhepError('no_video')), timeoutMs); });
    const stream = await Promise.race([track, late]).finally(() => clearTimeout(timer));
    pc.addEventListener('connectionstatechange', () => {
      if (!closed && (pc.connectionState === 'failed' || pc.connectionState === 'closed')) lostHandlers.forEach(fn => fn());
    });
    return { stream, close, onLost: (fn) => { lostHandlers.push(fn); }, receivers: () => pc.getReceivers() };
  } catch (error) {
    close();
    throw error instanceof WhepError ? error : new WhepError('failed');
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  const job = typeof body.job === 'string' && UUID.test(body.job) ? body.job : null;
  const said = typeof body.said === 'string' ? body.said.trim().slice(0, 300) : '';
  // What the server knows of the camera's video (CLOUD_STREAMING_PLAN.md §14); '' from a server before 2026-11-18.
  const video = ['reencoded', 'as_is', 'unknown', 'not_reencoded'].includes(body.video) ? body.video : '';
  const videoNote = typeof body.video_note === 'string' ? body.video_note.trim().slice(0, 300) : '';
  // Where it plays over WebRTC first (ADM-843): only the relay's own /live-watch/ address; '' when not offered.
  const whep = whepAddress(body.whep);
  return { playlist, whep, token, renewInMs: Math.round(seconds * 1000), ready: body.ready !== false, job, said, video, videoNote };
}
