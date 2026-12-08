// A running stream's boxes drawn on the live video (ADM-843 items 8-10; plan §4).
//
// The server pushes each answered frame over ws/training/stream/<id>/ (backend live_results.py): its objects (class,
// score, box as fractions of the frame, track) and ``wall``, the moment the stream worker took the frame (server
// clock, epoch seconds). The video is behind real time by its own delay (WebRTC: well under a second; HLS: a few
// seconds), so the boxes drawn are those of the frame taken at "now minus the video's delay" (server clock: the
// browser's clock is corrected by the smallest ``sent`` gap seen). Between two answered frames a box moves by its
// track, so movement stays smooth at 2, 5 or 10 answers a second.
import { socketUrl } from '@/services/activeWorkspace.js';
import { streamingApi } from './streaming.js';

const KEEP_SECONDS = 15;                  // frames kept to match against the video
const MATCH_SECONDS = 1.5;                // a frame further than this from the video's moment is not drawn
// ...except the NEWEST answer, up to this late: a model slower than the video can be held back (OWLv2 about 5 s,
// found live 2026-12-08) still shows where it last found things, with the "behind" note, instead of no boxes at all.
const LATE_SECONDS = 8;
// A late answer's tracked boxes are moved on along each object's path (its speed between its last two answers) to the
// moment the video shows, at most this far ahead: the box walks with the person instead of waiting where they were.
const PREDICT_SECONDS = 3;

export class BoxTimeline {
  constructor() { this.frames = []; this.offset = null; }

  // A frame from the socket. ``now`` (browser epoch seconds) only for tests.
  add(message, now = Date.now() / 1000) {
    if (!message || message.type !== 'frame' || typeof message.wall !== 'number') return;
    if (typeof message.sent === 'number') {
      const gap = now - message.sent;                      // browser clock minus server clock, plus the network
      this.offset = this.offset === null ? gap : Math.min(this.offset, gap);
    }
    this.frames.push(message);
    this.frames.sort((a, b) => a.wall - b.wall);
    const oldest = message.wall - KEEP_SECONDS;
    while (this.frames.length && this.frames[0].wall < oldest) this.frames.shift();
  }

  // The server-clock moment the video shows now, ``videoDelay`` seconds behind real time.
  shownAt(videoDelay, now = Date.now() / 1000) {
    return now - (this.offset || 0) - Math.max(0, videoDelay || 0);
  }

  newest() { return this.frames[this.frames.length - 1] || null; }

  // How far behind the video's moment the newest answer is (seconds; 0 when the boxes keep up).
  behind(videoDelay, now = Date.now() / 1000) {
    const last = this.newest();
    if (!last) return 0;
    return Math.max(0, this.shownAt(videoDelay, now) - last.wall);
  }

  // The objects to draw at server moment ``at``: those of the frame just before it, moved along their tracks toward
  // the frame just after it. [] when no frame is near enough.
  // The newest answer's objects at moment ``at`` (later than it): a tracked object moved on by its own speed (between
  // its two newest answers), for at most PREDICT_SECONDS; an untracked one, or one seen once, stays where it was.
  predicted(frame, at) {
    const ahead = Math.min(PREDICT_SECONDS, Math.max(0, at - frame.wall));
    const index = this.frames.indexOf(frame);
    const clamp = v => Math.min(1, Math.max(0, v));
    return (frame.objects || []).map((object) => {
      if (!Number.isInteger(object.track) || !Array.isArray(object.box) || !ahead) return object;
      let earlier = null;
      for (let i = index - 1; i >= 0 && !earlier; i -= 1) {
        const seen = (this.frames[i].objects || []).find(o => o.track === object.track);
        if (seen && Array.isArray(seen.box) && frame.wall - this.frames[i].wall > 0) earlier = { box: seen.box, wall: this.frames[i].wall };
      }
      if (!earlier) return object;
      const dt = frame.wall - earlier.wall;
      const box = object.box.map((v, k) => clamp(v + ((v - earlier.box[k]) / dt) * ahead));
      return box[2] > box[0] && box[3] > box[1] ? { ...object, box } : object;
    });
  }

  boxesAt(at) {
    let before = null; let after = null;
    for (const frame of this.frames) {
      if (frame.wall <= at) before = frame; else { after = frame; break; }
    }
    if (!before && !after) return [];
    if (!before) return Math.abs(after.wall - at) <= MATCH_SECONDS ? after.objects || [] : [];
    if (!after && at - before.wall > 0.05) return at - before.wall <= LATE_SECONDS ? this.predicted(before, at) : [];
    if (at - before.wall > MATCH_SECONDS) return [];
    if (!after || after.wall === before.wall) return before.objects || [];
    const share = Math.min(1, Math.max(0, (at - before.wall) / (after.wall - before.wall)));
    const next = new Map((after.objects || []).filter(o => Number.isInteger(o.track)).map(o => [o.track, o]));
    return (before.objects || []).map((object) => {
      const later = Number.isInteger(object.track) ? next.get(object.track) : null;
      if (!later) return object;
      return { ...object, box: object.box.map((value, i) => value + (later.box[i] - value) * share) };
    });
  }
}

// One colour a label keeps everywhere (readable on dark video).
const PALETTE = ['#22d3ee', '#f97316', '#a3e635', '#f472b6', '#facc15', '#818cf8', '#34d399', '#fb7185', '#38bdf8', '#c084fc'];
export function colourOf(label) {
  let hash = 0;
  for (const ch of String(label || '')) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[hash % PALETTE.length];
}

// The rectangle the video's picture fills inside its element (object-fit: contain).
export function pictureRect(elementWidth, elementHeight, videoWidth, videoHeight) {
  if (!elementWidth || !elementHeight || !videoWidth || !videoHeight) return { x: 0, y: 0, w: elementWidth, h: elementHeight };
  const scale = Math.min(elementWidth / videoWidth, elementHeight / videoHeight);
  const w = videoWidth * scale; const h = videoHeight * scale;
  return { x: (elementWidth - w) / 2, y: (elementHeight - h) / 2, w, h };
}

export function drawBoxes(context, objects, rect, ratio = 1) {
  context.clearRect(0, 0, context.canvas.width, context.canvas.height);
  context.lineWidth = 2 * ratio;
  context.font = `${12 * ratio}px system-ui, sans-serif`;
  context.textBaseline = 'top';
  for (const object of objects) {
    const [x1, y1, x2, y2] = object.box || [];
    if (![x1, y1, x2, y2].every(Number.isFinite)) continue;
    const colour = colourOf(object.class);
    const left = (rect.x + x1 * rect.w) * ratio; const top = (rect.y + y1 * rect.h) * ratio;
    const width = (x2 - x1) * rect.w * ratio; const height = (y2 - y1) * rect.h * ratio;
    context.strokeStyle = colour;
    context.strokeRect(left, top, width, height);
    const label = `${object.class}${Number.isFinite(object.score) ? ` ${Math.round(object.score * 100)}%` : ''}`;
    const textWidth = context.measureText(label).width + 8 * ratio;
    const labelTop = top - 18 * ratio >= 0 ? top - 18 * ratio : top;
    context.fillStyle = colour;
    context.fillRect(left, labelTop, textWidth, 18 * ratio);
    context.fillStyle = '#0d1320';
    context.fillText(label, left + 4 * ratio, labelTop + 3 * ratio);
  }
}

// Opens the stream's live answers: a token from the stream's live-token endpoint, sent as the socket's first message,
// a new one before it ends; the socket reconnects by itself (1, 2, 4 ... 30 s) while the page wants it. Returns close().
export function openLiveResults(streamId, { onFrame, onState = () => {}, fetchToken = id => streamingApi.liveToken(id), Socket = globalThis.WebSocket } = {}) {
  let socket = null; let closed = false; let renew = null; let again = null; let wait = 1000;
  const token = () => fetchToken(streamId);
  async function connect() {
    if (closed) return;
    let first;
    try { first = await token(); } catch (e) {
      onState(e?.status === 404 || e?.status === 403 ? 'refused' : 'retrying');
      if (e?.status !== 404 && e?.status !== 403) schedule();
      return;
    }
    if (closed) return;
    if (!/^\/ws\/training\/stream\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/$/i.test(String(first?.socket || ''))) { onState('refused'); return; }   // the stream's UUID (ADM-1452)
    socket = new Socket(socketUrl(first.socket));        // in the active workspace (ADM-1418): the server checks it
    socket.onopen = () => { socket.send(JSON.stringify({ token: first.token })); };
    socket.onmessage = (event) => {
      let body; try { body = JSON.parse(event.data); } catch { return; }
      if (body.type === 'ready') { wait = 1000; onState('live'); keepRenewing(first.renew_after); return; }
      onFrame?.(body);
    };
    socket.onclose = (event) => {
      clearTimeout(renew);
      if (closed) return;
      if (event.code === 4403) { onState('refused'); return; }
      onState('retrying'); schedule();
    };
  }
  function keepRenewing(seconds) {
    clearTimeout(renew);
    renew = setTimeout(async () => {
      try {
        const next = await token();
        if (!closed && socket?.readyState === 1) socket.send(JSON.stringify({ token: next.token }));
        keepRenewing(next.renew_after);
      } catch { keepRenewing(15); }
    }, Math.max(5, Number(seconds) || 240) * 1000);
  }
  function schedule() {
    clearTimeout(again);
    again = setTimeout(connect, wait);
    wait = Math.min(wait * 2, 30000);
  }
  connect();
  return () => { closed = true; clearTimeout(renew); clearTimeout(again); socket?.close(); };
}
