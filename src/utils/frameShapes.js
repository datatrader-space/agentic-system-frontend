// Shapes drawn on a camera's frame (ADM-1448, plan §10.2): pure rules, no Vue and no imports, so the Workflow Builder
// (the In zone, Time in zone and Line counter steps' shape editor) and the Training Data page (a camera's Zones tab,
// training-data/src/components/CameraZones.vue, through api/streaming.js) share one tested copy.
//
// Points are FRACTIONS of the frame, [[x, y], ...], 0..1, rounded to 4 places, as the backend's CameraZone.points are.
// A zone (and a privacy mask) is a polygon of 3 to 50 points; a line is exactly 2 points, its "in" side the left of the
// line from point 1 to point 2 (camera_zones.side_of). A road (Speed and direction's road area, ADM-1490) is exactly 4
// points: 1 and 2 across the road, then 3 and 4 further along it (analytics_steps.road_of).

export const ZONE_POINTS_MIN = 3;
export const ZONE_POINTS_MAX = 50;
export const LINE_POINTS = 2;
export const ROAD_POINTS = 4;
export const SHAPE_NAME_MAX = 60;
// A Speed step's road area has been started (anything drawn or saved for it), as the server's road_of reads it.
export const roadStarted = (road) => road !== null && road !== undefined && road !== '' && !(typeof road === 'object' && !Object.keys(road).length);
// One arrow key press moves a point this much (1 % of the frame); with Shift, ten times as much.
export const NUDGE_STEP = 0.01;

const clamp01 = v => Math.min(1, Math.max(0, v));
const round4 = v => Math.round(v * 10000) / 10000;

// A point clicked on the picture, as fractions rounded to 4 places and kept inside it.
export function zonePoint(x, y, width, height) {
  return [round4(clamp01(x / (width || 1))), round4(clamp01(y / (height || 1)))];
}

// A point as given (fractions), kept inside the frame and rounded; null when it is not two numbers.
export function cleanPoint(point) {
  if (!Array.isArray(point) || point.length < 2) return null;
  const x = Number(point[0]); const y = Number(point[1]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return [round4(clamp01(x)), round4(clamp01(y))];
}

// The points of a shape as saved: every well-formed point, cleaned; [] for anything else.
export function cleanPoints(points) {
  return (Array.isArray(points) ? points : []).map(cleanPoint).filter(Boolean);
}

// The points as an SVG "points" attribute on a 1000 x 1000 view box (the picture is stretched to it).
export function zoneSvgPoints(points) {
  return (Array.isArray(points) ? points : []).map(([x, y]) => `${Math.round(x * 1000)},${Math.round(y * 1000)}`).join(' ');
}

// How many points a shape of `kind` may still take ('line': up to 2; 'road': up to 4; a zone or mask: up to 50).
export function pointsLeft(kind, points) {
  const most = kind === 'line' ? LINE_POINTS : kind === 'road' ? ROAD_POINTS : ZONE_POINTS_MAX;
  return Math.max(0, most - (Array.isArray(points) ? points.length : 0));
}

// The points with one more at the end, unless the shape is full.
export function addPoint(kind, points, point) {
  const list = cleanPoints(points);
  const p = cleanPoint(point);
  if (!p || pointsLeft(kind, list) <= 0) return list;
  return [...list, p];
}

// The points with point `index` moved to `point` (kept inside the frame).
export function movePoint(points, index, point) {
  const p = cleanPoint(point);
  return cleanPoints(points).map((q, i) => (i === index && p ? p : q));
}

// The points with point `index` moved by (dx, dy) fractions of the frame (an arrow key), kept inside the frame.
export function nudgePoint(points, index, dx, dy) {
  return cleanPoints(points).map((q, i) => (i === index ? cleanPoint([q[0] + dx, q[1] + dy]) : q));
}

// The points without point `index`.
export function removePoint(points, index) {
  return cleanPoints(points).filter((_, i) => i !== index);
}

// The arrow key's move for a point: [dx, dy], or null for another key. Shift moves ten times as far.
export function arrowNudge(key, shift = false) {
  const step = shift ? NUDGE_STEP * 10 : NUDGE_STEP;
  return { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[key] || null;
}

// "x 12 %, y 40 %": a point in words for a list and a screen reader.
export function pointText(point) {
  const p = cleanPoint(point);
  if (!p) return '';
  return `x ${Math.round(p[0] * 100)} %, y ${Math.round(p[1] * 100)} %`;
}

// A camera's still (its newest frame, the picture a shape is drawn on): its thumbnail link when it is an https address
// (the API's signed link) or a path of this site, else ''.
export function frameStill(source) {
  const link = String(source?.thumbnail_url || source?.thumbnail || '');
  return /^(https:\/\/|\/(?!\/))/i.test(link) ? link : '';
}

// Whether four points go round a real four-sided shape in order: convex, no side crossing another, no three in a line
// (camera_core.convex_quad).
export function convexQuad(points) {
  if (!Array.isArray(points) || points.length !== 4) return false;
  const turns = points.map((p, i) => {
    const [x1, y1] = p; const [x2, y2] = points[(i + 1) % 4]; const [x3, y3] = points[(i + 2) % 4];
    return (x2 - x1) * (y3 - y2) - (y2 - y1) * (x3 - x2);
  });
  return turns.every(t => t > 1e-9) || turns.every(t => t < -1e-9);
}

// What is wrong with a shape before it is saved, as the server checks it. `kind`: 'zone', 'mask', 'line' or 'road'.
export function zoneProblems({ name, kind, points }) {
  const problems = {};
  const clean = String(name || '').trim();
  if (!clean) problems.name = 'Name the shape.';
  else if (clean.length > SHAPE_NAME_MAX) problems.name = `A name is at most ${SHAPE_NAME_MAX} characters.`;
  const count = Array.isArray(points) ? points.length : 0;
  if (kind === 'line') { if (count !== LINE_POINTS) problems.points = 'Click two points on the picture for a line.'; }
  else if (kind === 'road') {
    if (count !== ROAD_POINTS) problems.points = 'Click the road\'s four corners: 1 and 2 across the road, then 3 and 4 further along it.';
    else if (!convexQuad(points)) problems.points = 'The four corners go round the road in order (1, 2 across it, then 3, 4 further along), with no side crossing another.';
  }
  else if (count < ZONE_POINTS_MIN) problems.points = 'Click at least three points on the picture.';
  else if (count > ZONE_POINTS_MAX) problems.points = `A shape has at most ${ZONE_POINTS_MAX} points.`;
  return problems;
}
