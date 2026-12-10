// What a workflow's models look at (ADM-1531): how many frames a second and the picture size, the person's choice.
// One copy, used by Training Data's Cloud Streaming tab (training-data/src/components/StreamingTab.vue), a saved
// camera's page (VideoSourcePage.vue) and the Workflow Builder's Run panel (src/components/workflows/WfRunPanel.vue).
//
// Every option is open to everyone and charged per frame. An option above what the camera sends (its measured
// `sends: {short, fps}`, each null while not measured) or above an uploaded video's own size is shown but greyed out,
// with the reason. The server checks again with the same slack (backend streaming.fits_camera) and says why.
// The video the person watches is not changed by any of this: it plays at the camera's own rate.

// The server's lists (backend streaming.FPS_CHOICES, LIVE_FPS_CHOICES, FRAME_SIZES): used only when it sent none.
export const VIDEO_RATES = [1, 2, 5, 10, 15, 30];
export const VIDEO_DEFAULT_RATE = 1;
export const LIVE_RATES = [2, 5, 10, 15, 30];
export const LIVE_DEFAULT_RATE = 5;
export const FRAME_SIZES = [
  { value: '360p', label: '360p (640x360)', width: 640, height: 360 },
  { value: '480p', label: '480p (854x480)', width: 854, height: 480 },
  { value: '720p', label: '720p (1280x720)', width: 1280, height: 720 },
  { value: '1080p', label: '1080p (1920x1080)', width: 1920, height: 1080 },
];
export const DEFAULT_FRAME_SIZE = '720p';

const listOf = (given, fallback) => (Array.isArray(given) && given.length ? given : fallback);
/** The server's rates, else the fallback list; each a number. */
export const ratesOf = (given, fallback = VIDEO_RATES) => listOf(given, fallback).map(Number).filter(Number.isFinite);
/** The server's sizes ({value, label, width, height}), else the fallback list. */
export const sizesOf = (given) => listOf(given, FRAME_SIZES).filter((s) => s && s.value);
/** A size of `sizes` by its value, or null. */
export const sizeOf = (value, sizes = FRAME_SIZES) => sizes.find((s) => s.value === value) || null;

const number = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
const shown = (n) => String(Math.round(n * 100) / 100);

/** Whether `rate` is within what the camera sends (29.97 measured is 30). Nothing is greyed while not measured. */
export function rateAllowed(rate, sends) {
  const most = number(sends?.fps);
  return !most || Number(rate) <= most * 1.05 + 0.5;
}

/** Whether `size` ({height} or a value of FRAME_SIZES) is within the short side the camera (or the video) sends. */
export function sizeAllowed(size, sends, sizes = FRAME_SIZES) {
  const short = number(sends?.short);
  const height = typeof size === 'object' ? Number(size?.height) : Number(sizeOf(size, sizes)?.height);
  return !short || !Number.isFinite(height) || height <= short * 1.05;
}

/** Why a rate is greyed out ("This camera sends 25 frames a second"), or '' when it is not. */
export function rateWhyNot(rate, sends, what = 'This camera') {
  return rateAllowed(rate, sends) ? '' : `${what} sends ${shown(number(sends.fps))} frames a second`;
}

/** Why a size is greyed out ("This camera sends 720p", "This video is 480p"), or '' when it is not. */
export function sizeWhyNot(size, sends, what = 'This camera', sizes = FRAME_SIZES) {
  if (sizeAllowed(size, sends, sizes)) return '';
  const short = Math.round(number(sends.short));
  return what === 'This video' ? `This video is ${short}p` : `${what} sends ${short}p`;
}

/**
 * The choice kept when it is allowed; else the largest allowed value not above the default, else the largest allowed,
 * else the choice as it was (the server then says why). `rank` orders the values (a size by its height).
 */
export function settleChoice(current, values, allowed, fallback, rank = Number) {
  if (values.some((v) => v === current) && allowed(current)) return current;
  const open = values.filter(allowed);
  if (!open.length) return current;
  const most = (list) => list.reduce((a, b) => (rank(b) > rank(a) ? b : a));
  const below = open.filter((v) => rank(v) <= rank(fallback));
  return below.length ? most(below) : most(open);
}

/** A rate kept or moved to an allowed one (settleChoice). */
export function settleRate(current, rates, sends, fallback) {
  return settleChoice(Number(current), rates, (r) => rateAllowed(r, sends), Number(fallback));
}

/** A size's value kept or moved to an allowed one (settleChoice). */
export function settleSize(current, sizes, sends, fallback = DEFAULT_FRAME_SIZE) {
  const height = (value) => Number(sizeOf(value, sizes)?.height) || 0;
  return settleChoice(current, sizes.map((s) => s.value), (v) => sizeAllowed(v, sends, sizes), fallback, height);
}

/**
 * The short side of a chosen video file, read in this browser from a <video>'s metadata; null when it cannot be read.
 * The object URL is revoked once read.
 */
export function videoShortSide(file, { doc = globalThis.document, urls = globalThis.URL, timeoutMs = 10000 } = {}) {
  if (!file || !doc || !urls?.createObjectURL) return Promise.resolve(null);
  return new Promise((resolve) => {
    const video = doc.createElement('video');
    let url = '';
    let timer = null;
    const done = (value) => {
      clearTimeout(timer);
      video.onloadedmetadata = null; video.onerror = null;
      try { video.removeAttribute('src'); video.load?.(); } catch { /* nothing to let go */ }
      if (url) { try { urls.revokeObjectURL(url); } catch { /* gone */ } url = ''; }
      resolve(value);
    };
    video.preload = 'metadata';
    video.muted = true;
    video.onloadedmetadata = () => {
      const short = Math.min(Number(video.videoWidth) || 0, Number(video.videoHeight) || 0);
      done(short > 0 ? short : null);
    };
    video.onerror = () => done(null);
    timer = setTimeout(() => done(null), timeoutMs);
    try { url = urls.createObjectURL(file); video.src = url; } catch { done(null); }
  });
}
