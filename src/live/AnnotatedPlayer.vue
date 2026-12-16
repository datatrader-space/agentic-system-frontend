<script setup>
// The shared annotated player (ADM-1517, agentic-docs/WORKFLOW_BUILDER_LIVE_RUN_PANEL_PLAN.md D2-D5, D9): ONE player for
// Training Data's live view (training-data/src/components/LiveView.vue), the Cloud Streaming stream page and the Workflow
// Builder's Run panel (src/components/workflows/WfRunPanel.vue).
//
// It plays one source and draws, on a canvas over the picture, the boxes, labels, scores, track ids and body skeletons of
// each frame's answer (src/live/liveBoxes.js), with no Draw step needed:
//   live    a camera through AADML's media relay: WebRTC (WHEP, src/live/whep.js) first, well under a second behind;
//           when that does not play within WHEP_FIRST_MS, the low-latency HLS playlist with the view token in an
//           Authorization header (never in a link). The answers are drawn at "now minus the video's delay"; over WebRTC
//           the video is held back by the time the answers take (jitterBufferTarget, at most 2 s).
//   file    a video chosen on this computer (an object URL): the answers carry their time in the video (``wall`` = t),
//           drawn as the player's currentTime passes them; scrubber, play/pause, +-1 and +-10 analysed frames.
//   webcam  this browser's camera (a MediaStream): the answers carry the moment the frame was sent (this clock).
//   photo   one picture (an object URL or data: URL), with the newest answer's boxes.
// The parent owns the answers (a BoxTimeline, ``timeline``) and bumps ``revision`` when it adds one; the player emits
// the answered frame shown now (``frame``), so the JSON under it follows the picture.
//
// The bar (owner 2026-12-16, like Roboflow's player): a thin timeline, then play, sound and time | back 10, back 1,
// "Frame N", forward 1, forward 10 | the parent's actions and full screen. ``shapesOf(frame)`` gives the workflow's zones
// and lines, drawn under the boxes; a box's ``drawn_label`` is the workflow's own label for it.
// Keyboard: the picture is focusable; Space or K plays and pauses, the arrows step one analysed frame (Shift: ten),
// Home and End go to the first and last, M turns the sound on or off, F fills the screen. A file plays by itself (muted) only when its source says ``autoplay``; under
// prefers-reduced-motion the boxes are not moved between answers (each answer's boxes are drawn where they were found).
// A file whose answers are still being made (``waiting``: a test or a whole-video analysis that runs) never plays past
// its newest answer: the video waits there, saying so, and plays on by itself once HOLD_RESUME_S more of it is answered
// (live 2026-12-15: the video ran ahead of a slower analysis and its boxes vanished).
// The parent restarts a lost live connection (``lost``) by giving a new ``source`` object.
import { computed, onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue';
import { whepOpen, webrtcSupported } from './whep.js';
import { drawBoxes, pictureRect } from './liveBoxes.js';

const props = defineProps({
  source: { type: Object, default: null },        // { kind: 'live'|'file'|'webcam'|'photo', ... } as above
  token: { type: String, default: '' },           // a live camera's current view token (renewed by the parent)
  timeline: { type: Object, default: null },      // BoxTimeline of the answers
  revision: { type: Number, default: 0 },         // bumped by the parent when an answer is added
  label: { type: String, default: 'Video' },      // what the picture shows, for screen readers
  fps: { type: Number, default: 0 },              // the answered rate of a file (a step without answers moves 1/fps s)
  boxes: { type: Boolean, default: true },        // the overlay is drawn
  controls: { type: Boolean, default: true },     // the bar under the picture
  aspect: { type: String, default: '16 / 9' },
  waiting: { type: Boolean, default: false },     // a file's answers are still being made: it waits for them
  shapesOf: { type: Function, default: null },    // (frame or null) => the workflow's zones and lines to draw (liveBoxes.drawShapes)
  square: { type: Boolean, default: false },      // no rounded corners (the player fills its panel's width)
});
const emit = defineEmits(['state', 'mode', 'frame', 'lost', 'time']);

const WHEP_FIRST_MS = 10000;    // WebRTC gets this long to show its first picture before HLS is played instead
const WHEP_FRAME_POLL_MS = 250; // how often the WebRTC receiver is asked whether a frame was decoded yet
const MAX_HOLD_MS = 2000;       // the most a live video is held back so the boxes sit on the objects
const NO_FRAME_STEP = 1 / 30;   // a file's step when it has no answers and no rate
const FILE_MATCH_S = 1.5;       // a file's answer is the one of the frame on screen when within this many seconds
const HOLD_AHEAD_S = 0.3;       // a file that waits for its answers stops this far past the newest one
const HOLD_RESUME_S = 2;        // ... and plays on once this many seconds more are answered (or the answers end)

const root = ref(null); const video = ref(null); const canvas = ref(null); const picture = ref(null);
const muted = ref(true);        // muted until the person turns the sound on (so a browser lets it start by itself)
const full = ref(false);        // the player fills the screen
// idle | connecting | playing | paused | failed
const state = ref('idle'); const mode = ref(''); const time = ref(0); const duration = ref(0);
const shown = ref(null);        // the answered frame shown now
const holding = ref(false);     // a file waits for its answers (``waiting``): paused by the player, not the person
const reduced = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
watch(state, v => emit('state', v));
watch(mode, v => emit('mode', v));

const kind = computed(() => props.source?.kind || '');
const isVideo = computed(() => ['live', 'file', 'webcam'].includes(kind.value));
const seekable = computed(() => kind.value === 'file');

let run = 0; let rtc = null; let hls = null; let rtcTimer = null; let framePoll = null;
let videoDelay = 0; let delayTimer = null; let drawHandle = null;

function stopMedia() {
  run += 1;
  clearTimeout(rtcTimer); rtcTimer = null; clearInterval(framePoll); framePoll = null;
  clearInterval(delayTimer); delayTimer = null;
  if (rtc) { rtc.close(); rtc = null; }
  if (hls) { hls.destroy(); hls = null; }
  mode.value = ''; videoDelay = 0;
  const el = video.value;
  if (el) {
    el.pause?.();
    if ('srcObject' in el) el.srcObject = null;
    if (el.getAttribute?.('src')) { el.removeAttribute('src'); el.load?.(); }
  }
}

async function load() {
  stopMedia();
  const mine = run;
  const src = props.source;
  time.value = 0; duration.value = 0;
  if (!src) { state.value = 'idle'; return; }
  if (src.kind === 'photo') { state.value = 'paused'; scheduleDraw(); return; }
  const el = video.value;
  if (!el) return;
  if (src.kind === 'file') {
    state.value = 'paused'; holding.value = false;
    el.src = src.url;
    el.load?.();
    // Muted (the element is), so a browser lets it start without a click.
    if (src.autoplay) el.play?.()?.catch?.(() => { /* the controls can start it */ });
    scheduleDraw();
    return;
  }
  if (src.kind === 'webcam') {
    el.srcObject = toRaw(src.stream) || null;          // the MediaStream itself, never a reactive proxy of it
    state.value = 'connecting';
    el.play?.()?.catch?.(() => { /* the controls can start it */ });
    scheduleDraw();
    return;
  }
  if (src.kind === 'live') {
    state.value = 'connecting';
    if (src.whep && webrtcSupported(window) && await playWebrtc(src, mine)) return;
    if (mine !== run) return;
    await playHls(src, mine);
  }
}

// Plays over WebRTC; true when the video plays within WHEP_FIRST_MS, false (and nothing left open) otherwise.
async function playWebrtc(src, mine) {
  let opened;
  try { opened = await whepOpen({ url: src.whep, token: props.token || src.token, timeoutMs: WHEP_FIRST_MS }); } catch { return false; }
  if (mine !== run || !video.value) { opened.close(); return mine === run ? false : true; }
  rtc = opened;
  // It plays once the video element says so OR the receiver has decoded a frame: a browser may hold the 'playing'
  // event back (a tab in the background), and a decoded frame is the real proof the camera reached this page.
  const playsInTime = new Promise((resolve) => {
    rtcTimer = setTimeout(() => resolve(false), WHEP_FIRST_MS);
    video.value.addEventListener('playing', () => resolve(true), { once: true });
    framePoll = setInterval(async () => {
      try {
        for (const receiver of opened.receivers?.() || []) {
          if (receiver.track?.kind !== 'video' || typeof receiver.getStats !== 'function') continue;
          (await receiver.getStats()).forEach((stat) => { if (stat.type === 'inbound-rtp' && Number(stat.framesDecoded) > 0) resolve(true); });
        }
      } catch { /* asked again on the next tick */ }
    }, WHEP_FRAME_POLL_MS);
  });
  video.value.srcObject = opened.stream;
  video.value.play().catch(() => { /* the controls can start it */ });
  const plays = await playsInTime;
  clearTimeout(rtcTimer); rtcTimer = null; clearInterval(framePoll); framePoll = null;
  if (mine !== run) return true;
  if (!plays) { opened.close(); rtc = null; if (video.value) video.value.srcObject = null; return false; }
  mode.value = 'webrtc'; state.value = 'playing';
  delayTimer = setInterval(measureDelay, 2000);
  scheduleDraw();
  opened.onLost(() => { if (mine === run && rtc === opened) emit('lost', { reason: 'connection' }); });
  return true;
}

async function playHls(src, mine) {
  let Hls;
  try { ({ default: Hls } = await import('hls.js')); } catch { if (mine === run) { state.value = 'failed'; emit('lost', { reason: 'player', fatal: true }); } return; }
  if (mine !== run || !video.value) return;
  // Native HLS (Safari without Media Source) cannot send the token header, so only hls.js plays it.
  if (!Hls.isSupported()) { state.value = 'failed'; emit('lost', { reason: 'unsupported', fatal: true }); return; }
  const player = new Hls({ lowLatencyMode: true, xhrSetup: (xhr) => { xhr.setRequestHeader('Authorization', `Bearer ${props.token || src.token}`); } });
  hls = player;
  let parsed = false;                                       // the relay reached the camera and served its playlist
  player.on(Hls.Events.MANIFEST_PARSED, () => { parsed = true; if (hls === player) video.value?.play().catch(() => { /* the controls can start it */ }); });
  player.on(Hls.Events.ERROR, (_event, data) => {
    if (!data?.fatal || hls !== player) return;
    state.value = 'failed';
    emit('lost', { reason: 'hls', parsed });
  });
  // A new init segment address is a new stream on the relay (its publisher came back): hls.js stalls on the old one,
  // so the parent plays it again with a new player, in its new size.
  let firstInit = '';
  player.on(Hls.Events.LEVEL_LOADED, (_event, data) => {
    const init = data?.details?.fragments?.[0]?.initSegment;
    const name = init?.relurl || init?.url || '';
    if (!name || hls !== player) return;
    if (!firstInit) { firstInit = name; return; }
    if (name !== firstInit) emit('lost', { reason: 'restarted', parsed });
  });
  player.loadSource(src.playlist);
  player.attachMedia(video.value);
  delayTimer = setInterval(measureDelay, 2000);
}

function onPlaying() {
  if (kind.value === 'live' && hls) mode.value = 'hls';
  state.value = 'playing';
  scheduleDraw();
}
function onPause() { if (state.value === 'playing') state.value = 'paused'; scheduleDraw(); }

// A file that waits for its answers: where they reach now (seconds), 0 before the first.
function answeredTo() { return props.timeline?.newest?.()?.wall ?? 0; }
// Played past its newest answer while they are still made: the video waits there.
function holdIfAhead() {
  if (kind.value !== 'file' || !props.waiting || state.value !== 'playing' || !video.value) return false;
  if ((video.value.currentTime || 0) <= answeredTo() + HOLD_AHEAD_S) return false;
  holding.value = true;
  video.value.pause?.();
  return true;
}
// Enough more is answered (or the answers ended): it plays on.
function resumeIfReady() {
  if (!holding.value || !video.value) return;
  const at = video.value.currentTime || 0;
  const end = duration.value || Number.POSITIVE_INFINITY;
  if (props.waiting && answeredTo() < Math.min(at + HOLD_RESUME_S, end - HOLD_AHEAD_S)) return;
  holding.value = false;
  video.value.play?.()?.catch?.(() => { /* the person can press Play */ });
}
function onTime() { time.value = video.value?.currentTime || 0; emit('time', time.value); if (state.value !== 'playing') scheduleDraw(); }
function onMeta() { duration.value = Number.isFinite(video.value?.duration) ? video.value.duration : 0; scheduleDraw(); }

async function measureDelay() {
  if (mode.value === 'hls' && hls && Number.isFinite(hls.latency)) { videoDelay = hls.latency; return; }
  if (mode.value !== 'webrtc' || !rtc?.receivers) return;
  const receiver = rtc.receivers().find(r => r.track?.kind === 'video');
  if (!receiver) return;
  try {
    (await receiver.getStats()).forEach((report) => {
      if (report.type === 'inbound-rtp' && report.kind === 'video' && report.jitterBufferEmittedCount > 0) {
        videoDelay = report.jitterBufferDelay / report.jitterBufferEmittedCount + 0.1;
      }
    });
  } catch { /* the delay stays as it was */ }
  // The answers take time: the video is held back by as much (at most MAX_HOLD_MS) so the boxes sit on the objects.
  const last = props.timeline?.newest?.();
  if (last && typeof last.sent === 'number' && 'jitterBufferTarget' in receiver) {
    const hold = Math.min(MAX_HOLD_MS, Math.max(0, Math.round((last.sent - last.wall) * 1000) + 100));
    if (Math.abs((receiver.jitterBufferTarget || 0) - hold) > 100) receiver.jitterBufferTarget = hold;
  }
}

// The moment the picture shows, on the answers' clock.
function momentShown() {
  const t = props.timeline;
  if (!t) return 0;
  if (kind.value === 'file') return video.value?.currentTime || 0;
  if (kind.value === 'live') return t.shownAt(videoDelay);
  if (kind.value === 'webcam') return t.shownAt(0);
  return t.newest()?.wall ?? 0;
}

// How far behind the picture the newest answer is, in ms (live and webcam only).
const behindMs = ref(0);

function objectsNow() {
  const t = props.timeline;
  if (!t || !props.boxes) return [];
  if (kind.value === 'photo') { const f = t.newest(); return f ? t.objectsOf(f) : []; }
  const at = momentShown();
  if (reduced || kind.value === 'file') {
    // Reduced motion draws each answer where it was found. A file draws the answer of the frame on screen, and between
    // two answered frames each tracked box slides and resizes toward the next (BoxTimeline.between, owner
    // 2026-12-16); the summary and the JSON under the picture still follow the frame on screen (matchedFrame).
    const f = matchedFrame(at);
    if (!f) return [];
    return (!reduced && kind.value === 'file' && t.between(at)) || t.objectsOf(f);
  }
  return t.boxesAt(at);
}

// The answered frame of the moment ``at``: a file's only when it is the frame on screen (within FILE_MATCH_S), so the
// summary and the JSON under the picture never show a newer answer than the picture (live 2026-12-15).
function matchedFrame(at) {
  const t = props.timeline;
  if (!t) return null;
  const f = t.frameAt(at);
  if (!f) return null;
  if (kind.value === 'file') return Math.abs(at - f.wall) > FILE_MATCH_S ? null : f;
  if (reduced && Math.abs(at - f.wall) > 8) return null;
  return f;
}

function drawNow() {
  drawHandle = null;
  if (holdIfAhead()) { scheduleDraw(); return; }
  const board = canvas.value;
  const host = kind.value === 'photo' ? picture.value : video.value;
  if (!board || !host) return;
  const ratio = window.devicePixelRatio || 1;
  const width = host.clientWidth; const height = host.clientHeight;
  if (board.width !== Math.round(width * ratio) || board.height !== Math.round(height * ratio)) {
    board.width = Math.round(width * ratio); board.height = Math.round(height * ratio);
  }
  const natW = kind.value === 'photo' ? host.naturalWidth : host.videoWidth;
  const natH = kind.value === 'photo' ? host.naturalHeight : host.videoHeight;
  const context = board.getContext?.('2d');
  const t = props.timeline;
  const frame = t ? (kind.value === 'photo' ? t.newest() : kind.value === 'file' ? matchedFrame(momentShown()) : t.frameAt(momentShown())) : null;
  const shapes = props.boxes && props.shapesOf && props.source ? props.shapesOf(frame) || [] : [];
  if (context) drawBoxes(context, objectsNow(), pictureRect(width, height, natW, natH), ratio, shapes);
  if (frame !== shown.value) { shown.value = frame; emit('frame', frame); }
  behindMs.value = t && (kind.value === 'live' || kind.value === 'webcam') ? Math.round(t.behind(kind.value === 'live' ? videoDelay : 0) * 1000) : 0;
  if (state.value === 'playing' && isVideo.value) scheduleDraw();
}

function scheduleDraw() {
  if (drawHandle !== null) return;
  const el = video.value;
  if (el?.requestVideoFrameCallback && state.value === 'playing' && isVideo.value) drawHandle = { frame: el.requestVideoFrameCallback(() => drawNow()) };
  else drawHandle = { animation: window.requestAnimationFrame(() => drawNow()) };
}
function cancelDraw() {
  if (drawHandle?.frame !== undefined) video.value?.cancelVideoFrameCallback?.(drawHandle.frame);
  if (drawHandle?.animation !== undefined) window.cancelAnimationFrame(drawHandle.animation);
  drawHandle = null;
}

// ── controls ──
function play() { if (isVideo.value) video.value?.play()?.catch?.(() => { /* the person can press Play again */ }); }
function pause() { holding.value = false; if (isVideo.value) video.value?.pause(); }
// While it waits for its answers the button pauses (the person's pause: it no longer plays on by itself).
function toggle() { if (state.value === 'playing' || holding.value) pause(); else play(); }
function seek(t) {
  if (!seekable.value || !video.value) return;
  holding.value = false;
  const end = duration.value || Number.POSITIVE_INFINITY;
  video.value.currentTime = Math.max(0, Math.min(end, Number(t) || 0));
  time.value = video.value.currentTime;
  scheduleDraw();
}
// Moves n analysed frames (an answered frame each), or n / fps seconds when there are no answers.
function step(n) {
  if (!seekable.value) return;
  pause();
  const frames = props.timeline?.frames || [];
  if (!frames.length) { seek((video.value?.currentTime || 0) + n * (props.fps > 0 ? 1 / props.fps : NO_FRAME_STEP)); return; }
  const now = props.timeline.frameAt(video.value?.currentTime || 0);
  let index = frames.indexOf(now);
  if (index < 0) index = 0;
  const next = frames[Math.max(0, Math.min(frames.length - 1, index + n))];
  seek(next.wall);
}
function toggleMute() {
  muted.value = !muted.value;
  if (video.value) video.value.muted = muted.value;
}
function toggleFull() {
  if (typeof document === 'undefined') return;
  if (document.fullscreenElement) document.exitFullscreen?.()?.catch?.(() => {});
  else root.value?.requestFullscreen?.()?.catch?.(() => { /* the browser refused: the player stays in the page */ });
}
function onFullChange() { full.value = !!document.fullscreenElement && document.fullscreenElement === root.value; scheduleDraw(); }
const canFull = typeof document !== 'undefined' && !!document.fullscreenEnabled;
const progress = computed(() => (duration.value > 0 ? Math.min(100, (time.value / duration.value) * 100) : 0));
function onKey(event) {
  if (!isVideo.value) return;
  const k = event.key;
  if (k === ' ' || k === 'k' || k === 'K') { event.preventDefault(); toggle(); return; }
  if (k === 'm' || k === 'M') { event.preventDefault(); toggleMute(); return; }
  if ((k === 'f' || k === 'F') && canFull) { event.preventDefault(); toggleFull(); return; }
  if (!seekable.value) return;
  if (k === 'ArrowRight' || k === 'ArrowLeft') { event.preventDefault(); step((k === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? 10 : 1)); return; }
  if (k === 'Home') { event.preventDefault(); const f = props.timeline?.frames?.[0]; seek(f ? f.wall : 0); return; }
  if (k === 'End') { event.preventDefault(); const f = props.timeline?.newest?.(); seek(f ? f.wall : duration.value); }
}

// The picture shown now, as a JPEG (pause and draw on a file or the webcam; a live camera's exact frame comes from the
// server). Null when it cannot be read.
async function snapshot({ type = 'image/jpeg', quality = 0.92 } = {}) {
  const host = kind.value === 'photo' ? picture.value : video.value;
  const w = kind.value === 'photo' ? host?.naturalWidth : host?.videoWidth;
  const h = kind.value === 'photo' ? host?.naturalHeight : host?.videoHeight;
  if (!host || !w || !h) return null;
  const board = document.createElement('canvas');
  board.width = w; board.height = h;
  const context = board.getContext('2d');
  if (!context) return null;
  try { context.drawImage(host, 0, 0, w, h); } catch { return null; }
  return new Promise((resolve) => { try { board.toBlob(b => resolve(b || null), type, quality); } catch { resolve(null); } });
}

const frameNumber = computed(() => {
  const f = shown.value;
  if (f && Number.isFinite(Number(f.frame))) return Number(f.frame) + 1;
  if (kind.value === 'file' && props.fps > 0) return Math.floor(time.value * props.fps) + 1;
  return null;
});
const clock = (t) => { const s = Math.max(0, Number(t) || 0); const m = Math.floor(s / 60); const r = s - m * 60; return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`; };
const behindText = computed(() => (behindMs.value > 300 ? `Boxes ${(behindMs.value / 1000).toFixed(1)} s behind the video` : ''));
const holdText = computed(() => (holding.value ? `Analysing: the video waits for its results (answered to ${clock(answeredTo())})` : ''));
const modeText = computed(() => (kind.value === 'live' && state.value === 'playing' ? (mode.value === 'webrtc' ? 'Live' : 'Live, a few seconds behind') : ''));

watch(() => props.source, () => { load(); }, { immediate: false });
watch(() => [props.revision, props.boxes], () => { resumeIfReady(); scheduleDraw(); });
watch(() => props.waiting, (on) => { if (!on) resumeIfReady(); });
watch(() => props.shapesOf, () => scheduleDraw());
onMounted(() => { load(); window.addEventListener('resize', scheduleDraw); document.addEventListener('fullscreenchange', onFullChange); });
onBeforeUnmount(() => { window.removeEventListener('resize', scheduleDraw); document.removeEventListener('fullscreenchange', onFullChange); cancelDraw(); stopMedia(); });

defineExpose({ play, pause, toggle, seek, step, snapshot, video, state, mode, frameNumber, momentShown, holding, reload: load });
</script>

<template>
  <div ref="root" class="ap" :class="{ 'is-empty': !source, 'is-square': square, 'is-full': full }">
    <div
      class="ap-stage" :style="{ aspectRatio: aspect }" tabindex="0" role="group"
      :aria-label="`${label}. ${seekable ? 'Space plays or pauses, the arrow keys step one analysed frame, Shift ten, M turns the sound on or off, F fills the screen.' : isVideo ? 'Space plays or pauses.' : ''}`"
      @keydown="onKey"
    >
      <img v-if="kind === 'photo'" ref="picture" class="ap-media" :src="source.url" :alt="label" @load="scheduleDraw">
      <video
        v-show="isVideo" ref="video" class="ap-media" :muted="muted" playsinline preload="metadata" :aria-label="label"
        @playing="onPlaying" @pause="onPause" @timeupdate="onTime" @seeked="onTime" @loadedmetadata="onMeta" @loadeddata="scheduleDraw"
      ></video>
      <canvas ref="canvas" class="ap-boxes" aria-hidden="true"></canvas>
      <span v-if="modeText" class="ap-mode" :class="{ 'is-rtc': mode === 'webrtc' }" data-test="ap-mode">{{ modeText }}</span>
      <span v-if="behindText" class="ap-behind" role="status">{{ behindText }}</span>
      <span v-if="holdText" class="ap-behind ap-hold" role="status" data-test="ap-hold">{{ holdText }}</span>
      <slot name="overlay"></slot>
    </div>

    <div v-if="controls && source && isVideo" class="ap-bar" role="group" aria-label="Player controls">
      <input
        v-if="seekable" class="ap-range" type="range" min="0" :max="duration || 0" step="0.01" :value="time" aria-label="Position in the video"
        :style="{ '--ap-progress': `${progress}%` }" :aria-valuetext="`${clock(time)} of ${clock(duration)}`" data-test="ap-scrub" @input="seek($event.target.value)"
      >
      <div class="ap-row">
        <div class="ap-side">
          <button type="button" class="ap-btn" :aria-label="state === 'playing' || holding ? 'Pause' : 'Play'" :title="state === 'playing' || holding ? 'Pause (Space)' : 'Play (Space)'" data-test="ap-play" @click="toggle">
            <svg v-if="state === 'playing' || holding" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" class="ap-fill"/><rect x="14" y="5" width="4" height="14" rx="1" class="ap-fill"/></svg>
            <svg v-else viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5l12 7-12 7z" class="ap-fill"/></svg>
          </button>
          <button
            v-if="kind !== 'webcam'" type="button" class="ap-btn" :aria-label="muted ? 'Turn the sound on' : 'Turn the sound off'"
            :title="muted ? 'Sound on (M)' : 'Sound off (M)'" data-test="ap-mute" @click="toggleMute"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4V5z"/><template v-if="muted"><path d="m22 9-6 6"/><path d="m16 9 6 6"/></template><template v-else><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/></template></svg>
          </button>
          <span v-if="seekable" class="ap-time">{{ clock(time) }} / {{ clock(duration) }}</span>
        </div>
        <div class="ap-mid">
          <template v-if="seekable">
            <button type="button" class="ap-btn" aria-label="Back ten analysed frames" title="Back 10 frames (Shift+Left)" data-test="ap-back10" @click="step(-10)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m11 17-5-5 5-5"/><path d="m18 17-5-5 5-5"/></svg>
            </button>
            <button type="button" class="ap-btn" aria-label="Back one analysed frame" title="Back 1 frame (Left)" data-test="ap-back1" @click="step(-1)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
            </button>
          </template>
          <span class="ap-frame" data-test="ap-frame" aria-live="off">{{ frameNumber ? `Frame ${frameNumber}` : 'No frame answered yet' }}</span>
          <template v-if="seekable">
            <button type="button" class="ap-btn" aria-label="Forward one analysed frame" title="Forward 1 frame (Right)" data-test="ap-fwd1" @click="step(1)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
            </button>
            <button type="button" class="ap-btn" aria-label="Forward ten analysed frames" title="Forward 10 frames (Shift+Right)" data-test="ap-fwd10" @click="step(10)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 17 5-5-5-5"/><path d="m13 17 5-5-5-5"/></svg>
            </button>
          </template>
        </div>
        <div class="ap-side ap-end">
          <slot name="actions"></slot>
          <button v-if="canFull" type="button" class="ap-btn" :aria-label="full ? 'Leave full screen' : 'Full screen'" :title="full ? 'Leave full screen (F)' : 'Full screen (F)'" data-test="ap-full" @click="toggleFull">
            <svg v-if="full" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/></svg>
            <svg v-else viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* A dark player like a video site's (owner 2026-12-16, Roboflow's Run Workflow as the example): the picture, a thin
   timeline across its width, then one row: play, sound and time | the frame steps | the panel's own actions and full
   screen. */
.ap{--ap-accent:#a5b4fc;--ap-bg:#0b0f19;display:grid;gap:0;min-width:0;background:var(--ap-bg);border-radius:10px;overflow:hidden}
.ap.is-square{border-radius:0}
.ap-stage{position:relative;width:100%;overflow:hidden;background:var(--ap-bg);outline:none}
.ap-stage:focus-visible{box-shadow:inset 0 0 0 2px var(--ap-accent)}
.ap-media{display:block;width:100%;height:100%;object-fit:contain;background:var(--ap-bg)}
.ap-boxes{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.ap-mode{position:absolute;top:10px;left:10px;padding:3px 8px;border-radius:6px;background:#0b0f19cc;color:#e6ebf3;font-size:12px;font-weight:600;line-height:1.4;pointer-events:none}
.ap-mode.is-rtc{background:#b42318e6;color:#fff}
.ap-behind{position:absolute;top:10px;right:10px;padding:3px 8px;border-radius:6px;background:#0b0f19cc;color:#e6ebf3;font-size:12px;line-height:1.4}
.ap-hold{left:10px;right:auto;top:auto;bottom:10px;max-width:calc(100% - 20px)}
.ap-bar{display:grid;gap:2px;padding:4px 10px 6px;color:#e6ebf3}
.ap-row{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:8px;min-height:36px}
.ap-side{display:flex;align-items:center;gap:2px;min-width:0}
.ap-end{justify-content:flex-end}
.ap-mid{display:flex;align-items:center;gap:2px}
.ap-btn{display:inline-grid;place-items:center;min-width:32px;min-height:32px;padding:0 6px;border:0;border-radius:6px;background:transparent;color:inherit;cursor:pointer;font:600 12px/1 system-ui,sans-serif;transition:background-color .15s}
.ap-btn svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.ap-btn svg .ap-fill{fill:currentColor;stroke:none}
.ap-btn:hover{background:#ffffff1a}
.ap-btn:focus-visible,.ap-range:focus-visible{outline:2px solid var(--ap-accent);outline-offset:1px}
.ap-range{-webkit-appearance:none;appearance:none;width:100%;height:16px;margin:0;background:transparent;cursor:pointer}
.ap-range::-webkit-slider-runnable-track{height:4px;border-radius:2px;background:linear-gradient(to right,var(--ap-accent) var(--ap-progress,0%),#ffffff33 var(--ap-progress,0%))}
.ap-range::-webkit-slider-thumb{-webkit-appearance:none;width:12px;height:12px;margin-top:-4px;border-radius:50%;background:var(--ap-accent);box-shadow:0 0 0 3px var(--ap-bg)}
.ap-range::-moz-range-track{height:4px;border-radius:2px;background:#ffffff33}
.ap-range::-moz-range-progress{height:4px;border-radius:2px;background:var(--ap-accent)}
.ap-range::-moz-range-thumb{width:12px;height:12px;border:0;border-radius:50%;background:var(--ap-accent);box-shadow:0 0 0 3px var(--ap-bg)}
.ap-time,.ap-frame{font-size:12px;font-variant-numeric:tabular-nums;white-space:nowrap;color:#c7d0de}
.ap-time{margin-left:4px}
.ap-frame{min-width:64px;text-align:center;font-weight:600;color:#fff}
.ap.is-full{display:flex;flex-direction:column;width:100vw;height:100vh;border-radius:0}
.ap.is-full .ap-stage{flex:1;aspect-ratio:auto !important}
@media (max-width:480px){.ap-row{grid-template-columns:auto 1fr auto}.ap-time{display:none}}
@media (pointer:coarse){.ap-btn{min-width:44px;min-height:44px}}
@media (prefers-reduced-motion:reduce){.ap-btn{transition:none}}
</style>
