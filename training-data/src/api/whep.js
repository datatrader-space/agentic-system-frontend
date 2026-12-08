// Live view over WebRTC (WHEP, RFC 9725; ADM-843 item 3, agentic-docs/CAMERA_LIVE_STREAMING_PRODUCTION_PLAN.md §3).
// The page offers to receive one video track; AADML's media relay answers through nginx's /live-watch/ after asking
// AADML's hook about the same short-lived view token the HLS player sends (Authorization: Bearer, never in a link).
// Plain RTCPeerConnection, no library. Well under a second behind, where HLS is a few seconds: LiveView.vue tries this
// first and plays the HLS playlist when it does not play.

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
