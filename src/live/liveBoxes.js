// Boxes, labels, track ids and skeletons drawn on a video from each frame's answer (ADM-843 items 8-10; shared since
// ADM-1517, agentic-docs/WORKFLOW_BUILDER_LIVE_RUN_PANEL_PLAN.md D2-D5). One copy, used by Training Data's live view
// (training-data/src/components/LiveView.vue), the Cloud Streaming stream page and the Workflow Builder's Run panel,
// through the shared player (src/live/AnnotatedPlayer.vue).
//
// An answer is { type: 'frame', wall, sent?, objects: [{ class, score, box: [x1, y1, x2, y2] as fractions of the frame,
// track?, keypoints?: [[x, y, score]] as fractions }] }. ``wall`` is the moment the frame shows:
//   - a live camera: the moment the stream worker took the frame (server clock, epoch seconds). The video is behind real
//     time by its own delay (WebRTC: well under a second; HLS: a few seconds), so the boxes drawn are those of the frame
//     taken at "now minus the video's delay" (server clock: the browser's clock is corrected by the smallest ``sent``
//     gap seen);
//   - a video file: the frame's time in the video (``t``, seconds), matched against the player's currentTime;
//   - the webcam: the moment this browser sent the frame (its own clock).
// Between two answered frames a box moves by its track, so movement stays smooth at 2, 5 or 10 answers a second.
import { socketUrl } from '../services/activeWorkspace.js';
import { COCO_POINTS, COCO_SKELETON, POINT_MIN_SCORE } from './skeleton.js';

const KEEP_SECONDS = 15;                  // frames kept to match against a live video
const MATCH_SECONDS = 1.5;                // a frame further than this from the video's moment is not drawn
// ...except the NEWEST answer, up to this late: a model slower than the video can be held back (OWLv2 about 5 s,
// found live 2026-12-08) still shows where it last found things, with the "behind" note, instead of no boxes at all.
const LATE_SECONDS = 8;
// A late answer's tracked boxes are moved on along each object's path (its speed between its last two answers) to the
// moment the video shows, at most this far ahead: the box walks with the person instead of waiting where they were.
const PREDICT_SECONDS = 3;

const frameObjects = frame => (Array.isArray(frame?.objects) ? frame.objects : []);

export class BoxTimeline {
  // keepSeconds: how far back answers are kept (Infinity for a video file, whose every answer is scrubbed to);
  // lateSeconds: how long the newest answer is still drawn after its moment; objectsOf(frame): the objects drawn of a
  // frame (the Run panel's "Show results of" step), by default the frame's own ``objects``.
  constructor({ keepSeconds = KEEP_SECONDS, lateSeconds = LATE_SECONDS, objectsOf = frameObjects } = {}) {
    this.frames = []; this.offset = null;
    this.keepSeconds = keepSeconds; this.lateSeconds = lateSeconds; this.objectsOf = objectsOf;
  }

  setObjectsOf(fn) { this.objectsOf = typeof fn === 'function' ? fn : frameObjects; }

  // A frame from the socket or a test's answer. ``now`` (browser epoch seconds) only for tests.
  add(message, now = Date.now() / 1000) {
    if (!message || message.type !== 'frame' || typeof message.wall !== 'number') return;
    if (typeof message.sent === 'number') {
      const gap = now - message.sent;                      // browser clock minus server clock, plus the network
      this.offset = this.offset === null ? gap : Math.min(this.offset, gap);
    }
    const same = this.frames.findIndex(f => f.wall === message.wall);
    if (same >= 0) this.frames.splice(same, 1, message); else this.frames.push(message);
    this.frames.sort((a, b) => a.wall - b.wall);
    if (Number.isFinite(this.keepSeconds)) {
      const oldest = this.newest().wall - this.keepSeconds;
      while (this.frames.length && this.frames[0].wall < oldest) this.frames.shift();
    }
  }

  clear() { this.frames = []; this.offset = null; }

  // The server-clock moment the video shows now, ``videoDelay`` seconds behind real time.
  shownAt(videoDelay, now = Date.now() / 1000) {
    return now - (this.offset || 0) - Math.max(0, videoDelay || 0);
  }

  newest() { return this.frames[this.frames.length - 1] || null; }

  // The answered frame shown at moment ``at``: the last at or before it (a small margin for rounding), else the first.
  frameAt(at) {
    let shown = null;
    for (const frame of this.frames) { if (frame.wall <= at + 1e-3) shown = frame; else break; }
    return shown || this.frames[0] || null;
  }

  // How far behind the video's moment the newest answer is (seconds; 0 when the boxes keep up).
  behind(videoDelay, now = Date.now() / 1000) {
    const last = this.newest();
    if (!last) return 0;
    return Math.max(0, this.shownAt(videoDelay, now) - last.wall);
  }

  // The newest answer's objects at moment ``at`` (later than it): a tracked object moved on by its own speed (between
  // its two newest answers), for at most PREDICT_SECONDS; an untracked one, or one seen once, stays where it was.
  predicted(frame, at) {
    const ahead = Math.min(PREDICT_SECONDS, Math.max(0, at - frame.wall));
    const index = this.frames.indexOf(frame);
    const clamp = v => Math.min(1, Math.max(0, v));
    return this.objectsOf(frame).map((object) => {
      if (!Number.isInteger(object.track) || !Array.isArray(object.box) || !ahead) return object;
      let earlier = null;
      for (let i = index - 1; i >= 0 && !earlier; i -= 1) {
        const seen = this.objectsOf(this.frames[i]).find(o => o.track === object.track);
        if (seen && Array.isArray(seen.box) && frame.wall - this.frames[i].wall > 0) earlier = { box: seen.box, wall: this.frames[i].wall };
      }
      if (!earlier) return object;
      const dt = frame.wall - earlier.wall;
      const box = object.box.map((v, k) => clamp(v + ((v - earlier.box[k]) / dt) * ahead));
      return box[2] > box[0] && box[3] > box[1] ? { ...object, box } : object;
    });
  }

  // The objects to draw at moment ``at``: those of the frame just before it, moved along their tracks toward the frame
  // just after it. [] when no frame is near enough.
  boxesAt(at) {
    let before = null; let after = null;
    for (const frame of this.frames) {
      if (frame.wall <= at) before = frame; else { after = frame; break; }
    }
    if (!before && !after) return [];
    if (!before) return Math.abs(after.wall - at) <= MATCH_SECONDS ? this.objectsOf(after) : [];
    if (!after && at - before.wall > 0.05) return at - before.wall <= this.lateSeconds ? this.predicted(before, at) : [];
    if (at - before.wall > MATCH_SECONDS) return [];
    if (!after || after.wall === before.wall) return this.objectsOf(before);
    return this.blend(before, after, at);
  }

  // A video file's objects at moment ``at`` (ADM-1517, owner 2026-12-16: "the box stretches and shrinks with the
  // object"): between the two answered frames around it, each tracked object's box (and skeleton) slides and resizes
  // from where it was to where it will be. null when ``at`` is not between two answered frames at most
  // MATCH_SECONDS apart: the player then draws the frame on screen as it was answered.
  between(at) {
    let before = null; let after = null;
    for (const frame of this.frames) {
      if (frame.wall <= at) before = frame; else { after = frame; break; }
    }
    if (!before || !after || after.wall - before.wall > MATCH_SECONDS) return null;
    return this.blend(before, after, at);
  }

  // The objects of ``before`` moved ``share`` of the way to their own place in ``after``, matched by track number. An
  // untracked object, or one ``after`` no longer has, stays where it was; one only ``after`` has appears when its
  // frame is reached.
  blend(before, after, at) {
    const share = Math.min(1, Math.max(0, (at - before.wall) / (after.wall - before.wall)));
    const mix = (a, b) => a + (b - a) * share;
    const next = new Map(this.objectsOf(after).filter(o => Number.isInteger(o.track)).map(o => [o.track, o]));
    return this.objectsOf(before).map((object) => {
      const later = Number.isInteger(object.track) ? next.get(object.track) : null;
      if (!later || !Array.isArray(object.box) || !Array.isArray(later.box)) return object;
      const moved = { ...object, box: object.box.map((value, i) => mix(value, later.box[i])) };
      const points = object.keypoints; const laterPoints = later.keypoints;
      if (Array.isArray(points) && Array.isArray(laterPoints) && points.length === laterPoints.length) {
        moved.keypoints = points.map((p, i) => (Array.isArray(p) && Array.isArray(laterPoints[i])
          ? [mix(p[0], laterPoints[i][0]), mix(p[1], laterPoints[i][1]), ...p.slice(2)] : p));
      }
      return moved;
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

// An object's colour: a TRACKED object's own, by its track number (each person keeps one colour from frame to frame, and
// people next to each other differ; with more than ten they repeat, and the "#3" on the label tells them apart), else
// its class's.
export function objectColour(object) {
  const track = object?.track;
  if (Number.isInteger(track)) return PALETTE[(((track - 1) % PALETTE.length) + PALETTE.length) % PALETTE.length];
  return colourOf(object?.class ?? object?.label);
}

// The rectangle the video's picture fills inside its element (object-fit: contain).
export function pictureRect(elementWidth, elementHeight, videoWidth, videoHeight) {
  if (!elementWidth || !elementHeight || !videoWidth || !videoHeight) return { x: 0, y: 0, w: elementWidth, h: elementHeight };
  const scale = Math.min(elementWidth / videoWidth, elementHeight / videoHeight);
  const w = videoWidth * scale; const h = videoHeight * scale;
  return { x: (elementWidth - w) / 2, y: (elementHeight - h) / 2, w, h };
}

// The pose skeleton (COCO's 17 points and lines) is in skeleton.js, which imports nothing: Training Data's camera try
// (training-data/src/api/cameraTry.js, run by Node's tests) reads the same lines.
export { COCO_POINTS, COCO_SKELETON, POINT_MIN_SCORE } from './skeleton.js';

// An object's body points as [[x, y, score]] (fractions), from [[x, y, score?]] or [{ x, y, score? }]; null for a point
// that is not two numbers (so the numbering of the others stays).
export function pointsOf(object) {
  const list = Array.isArray(object?.keypoints) ? object.keypoints : [];
  return list.map((p) => {
    if (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) return [p[0], p[1], Number.isFinite(p[2]) ? p[2] : 1];
    if (p && typeof p === 'object' && Number.isFinite(p.x) && Number.isFinite(p.y)) return [p.x, p.y, Number.isFinite(p.score) ? p.score : 1];
    return null;
  });
}

// The skeleton's lines of an object to draw: [[[x, y, s], [x, y, s]]], both ends sure enough. COCO's 17 points only.
export function skeletonOf(object) {
  const points = pointsOf(object);
  if (points.length !== COCO_POINTS) return [];
  return COCO_SKELETON.map(([a, b]) => [points[a - 1], points[b - 1]])
    .filter(([p, q]) => p && q && p[2] >= POINT_MIN_SCORE && q[2] >= POINT_MIN_SCORE);
}

// The label drawn over a box: the workflow's own (``drawn_label``, its Draw labels step's text: "car 32 km/h"; '' draws
// the box alone), else "person #3 92%" (class, track id, score).
export function boxLabel(object) {
  if (typeof object?.drawn_label === 'string') return object.drawn_label;
  const track = Number.isInteger(object?.track) ? ` #${object.track}` : '';
  const score = Number.isFinite(object?.score) ? ` ${Math.round(object.score * 100)}%` : '';
  return `${object?.class ?? object?.label ?? 'object'}${track}${score}`;
}

// A filled label with white text, its bottom-left corner at (x, y) (or its top-left when it would leave the picture).
// A label that would cover one already drawn (counters sharing one line, live 2026-12-16) moves up past it, or down
// when there is no room above, so every count can be read. "placed" collects the drawn ones.
function shapeLabel(context, text, x, y, colour, ratio, placed = []) {
  const h = 18 * ratio;
  const w = context.measureText(text).width + 8 * ratio;
  const covers = (t) => placed.some((r) => x < r.x + r.w && r.x < x + w && t < r.y + r.h && r.y < t + h);
  let top = y - h >= 0 ? y - h : y;
  const step = h + 2 * ratio;
  for (let i = 0; covers(top) && i <= placed.length; i += 1) top -= step;
  if (top < 0) { top = y; for (let i = 0; covers(top) && i <= placed.length; i += 1) top += step; }
  placed.push({ x, y: top, w, h });
  context.fillStyle = colour;
  context.fillRect(x, top, w, h);
  context.fillStyle = '#fff';
  context.fillText(text, x + 4 * ratio, top + 3 * ratio);
}

// The workflow's zones and lines (its Draw zones and lines step, src/components/workflows/runDrawing.js): a zone filled
// lightly and outlined, a line with an arrow from its middle to its "in" side, each named with its count.
export function drawShapes(context, shapes, rect, ratio = 1) {
  const at = (x, y) => [(rect.x + x * rect.w) * ratio, (rect.y + y * rect.h) * ratio];
  context.font = `600 ${12 * ratio}px system-ui, sans-serif`;
  context.textBaseline = 'top';
  const placed = [];
  for (const shape of shapes || []) {
    const points = (shape.points || []).map(([x, y]) => at(x, y));
    if (points.length < 2) continue;
    context.strokeStyle = shape.colour; context.lineWidth = (shape.kind === 'line' ? 3 : 2) * ratio;
    context.beginPath();
    points.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)));
    if (shape.kind === 'zone') {
      context.closePath();
      context.globalAlpha = 0.24; context.fillStyle = shape.colour; context.fill(); context.globalAlpha = 1;
    }
    context.stroke();
    if (shape.kind === 'line') {
      // camera_core.side_of: "in" is the right-hand side walking from the first point to the second, y downwards.
      const [[x1, y1], [x2, y2]] = points;
      const length = Math.max(1, Math.hypot(x2 - x1, y2 - y1));
      const reach = Math.max(8 * ratio, Math.min(rect.w, rect.h) * ratio / 15);
      const mx = (x1 + x2) / 2; const my = (y1 + y2) / 2;
      const nx = -(y2 - y1) / length; const ny = (x2 - x1) / length;
      const tip = [mx + nx * reach, my + ny * reach];
      context.lineWidth = 2 * ratio;
      context.beginPath(); context.moveTo(mx, my); context.lineTo(...tip); context.stroke();
      context.fillStyle = shape.colour;
      context.beginPath(); context.arc(tip[0], tip[1], 3.5 * ratio, 0, Math.PI * 2); context.fill();
    }
    const anchor = shape.kind === 'zone' ? points.reduce((a, b) => (b[1] < a[1] || (b[1] === a[1] && b[0] < a[0]) ? b : a)) : points[0];
    if (shape.text) shapeLabel(context, shape.text, Math.max(0, anchor[0]), anchor[1], shape.colour, ratio, placed);
  }
}

export function drawBoxes(context, objects, rect, ratio = 1, shapes = []) {
  context.clearRect(0, 0, context.canvas.width, context.canvas.height);
  if (shapes?.length) drawShapes(context, shapes, rect, ratio);
  context.lineWidth = 2 * ratio;
  context.font = `600 ${12 * ratio}px system-ui, sans-serif`;
  context.textBaseline = 'top';
  const at = (x, y) => [(rect.x + x * rect.w) * ratio, (rect.y + y * rect.h) * ratio];
  for (const object of objects || []) {
    const colour = objectColour(object);
    // The skeleton first, so the box and its label stay on top.
    const points = pointsOf(object);
    if (points.length) {
      context.strokeStyle = colour; context.fillStyle = colour;
      for (const [p, q] of skeletonOf(object)) {
        context.beginPath(); context.moveTo(...at(p[0], p[1])); context.lineTo(...at(q[0], q[1])); context.stroke();
      }
      for (const p of points) {
        if (!p || p[2] < POINT_MIN_SCORE) continue;
        const [x, y] = at(p[0], p[1]);
        context.beginPath(); context.arc(x, y, 3 * ratio, 0, Math.PI * 2); context.fill();
      }
    }
    const [x1, y1, x2, y2] = object.box || [];
    if (![x1, y1, x2, y2].every(Number.isFinite)) continue;
    const [left, top] = at(x1, y1);
    const width = (x2 - x1) * rect.w * ratio; const height = (y2 - y1) * rect.h * ratio;
    context.strokeStyle = colour;
    context.strokeRect(left, top, width, height);
    const label = boxLabel(object);
    if (!label) continue;
    const textWidth = context.measureText(label).width + 8 * ratio;
    const labelTop = top - 18 * ratio >= 0 ? top - 18 * ratio : top;
    context.fillStyle = colour;
    context.fillRect(left, labelTop, textWidth, 18 * ratio);
    context.fillStyle = '#0d1320';
    context.fillText(label, left + 4 * ratio, labelTop + 3 * ratio);
  }
}

const statusOf = e => e?.status ?? e?.response?.status;

// Opens a socket of live answers: a token from ``fetchToken()`` ({ socket, token, renew_after }), sent as the socket's
// first message, a new one before it ends; the socket reconnects by itself (1, 2, 4 ... 30 s) while the page wants it.
// ``socketPattern``: the only socket paths accepted (a stream's or a builder test session's, by its UUID). The URL is
// built with socketUrl, in the active workspace (ADM-1418): the server checks it. Returns close().
export function openLiveSocket({ fetchToken, socketPattern, onFrame, onState = () => {}, Socket = globalThis.WebSocket } = {}) {
  let socket = null; let closed = false; let renew = null; let again = null; let wait = 1000;
  async function connect() {
    if (closed) return;
    let first;
    try { first = await fetchToken(); } catch (e) {
      const refused = statusOf(e) === 404 || statusOf(e) === 403;
      onState(refused ? 'refused' : 'retrying');
      if (!refused) schedule();
      return;
    }
    if (closed) return;
    if (!socketPattern?.test(String(first?.socket || ''))) { onState('refused'); return; }
    socket = new Socket(socketUrl(first.socket));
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
      if (event.code === 4410) { onState('ended'); return; }          // the session ended (Stop, its time limit)
      onState('retrying'); schedule();
    };
  }
  function keepRenewing(seconds) {
    clearTimeout(renew);
    renew = setTimeout(async () => {
      try {
        const next = await fetchToken();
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

// A running stream's socket path (a training stream, by its UUID; ADM-1452).
export const STREAM_SOCKET = /^\/ws\/training\/stream\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/$/i;
