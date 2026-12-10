// A computer's own camera, opened in this browser (ADM-1448). ONE copy shared by Training Data's Webcam video source
// (training-data/src/components/WebcamSend.vue, through training-data/src/api/phoneCamera.js) and the workflow builder's
// Run panel (src/components/workflows/WfRunPanel.vue, Webcam). It imports nothing, so both builds and Node's test
// runner read it as it is.

// The quality a camera is asked for (backend camera_quality.ask: 1280x720 at 25 frames a second unless chosen).
export const DEFAULT_ASK = { width: 1280, height: 720, fps: 25 };

// The camera the person picked (`deviceId`), else the browser's own choice, at the asked quality, no sound.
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

// Why a camera could not be opened, in plain words (`action`: the button to press again).
export function cameraProblem(e, action = 'Start webcam') {
  if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') return `The camera was not allowed. Allow the camera for this site in the browser's settings, then press ${action} again.`;
  if (e?.name === 'NotReadableError') return `The camera is in use by another app. Close it, then press ${action} again.`;
  if (e?.name === 'OverconstrainedError' || e?.name === 'NotFoundError') return 'This camera could not be opened. Choose another one.';
  return `The camera could not be opened. Press ${action} to try again.`;
}

// The size a still is drawn at: the video's own, made smaller (never larger) so its longer side is at most `side` and,
// when `short` is given (the picture size chosen for the models, ADM-1531), its shorter side at most `short`; the
// aspect ratio is kept.
export function stillSize(width, height, side = 1280, short = 0) {
  const w = Number(width) || 0; const h = Number(height) || 0;
  if (!w || !h) return null;
  const most = Number(short) > 0 ? Number(short) / Math.min(w, h) : 1;
  const scale = Math.min(1, side / Math.max(w, h), most);
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/**
 * One still of a playing <video> as a JPEG Blob of at most `maxBytes`: drawn on a canvas, then encoded at a falling
 * quality and, when that is not enough, at a smaller size. Resolves null when the video has no picture yet or the
 * browser cannot encode one small enough.
 */
export async function captureJpeg(video, { maxBytes = 2 * 1024 * 1024, side = 1280, short = 0, doc = globalThis.document } = {}) {
  const size = stillSize(video?.videoWidth, video?.videoHeight, side, short);
  if (!size || !doc) return null;
  const canvas = doc.createElement('canvas');
  const encode = (quality) => new Promise(resolve => canvas.toBlob(b => resolve(b), 'image/jpeg', quality));
  for (const shrink of [1, 0.75, 0.5]) {
    canvas.width = Math.max(1, Math.round(size.width * shrink));
    canvas.height = Math.max(1, Math.round(size.height * shrink));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.7, 0.55]) {
      const blob = await encode(quality);
      if (blob && blob.size <= maxBytes) return blob;
    }
  }
  return null;
}
