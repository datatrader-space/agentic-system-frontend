<script setup>
// A saved camera's live view (CLOUD_STREAMING_PLAN.md 3.3): AADML's media relay reads the camera and serves it as
// low-latency HLS under /live/, behind a short-lived token from workspace/video-sources/<id>/live/. The token goes in
// an Authorization header on every playlist and segment request (never in a link), and a new one replaces it before
// it runs out, without reloading the player. hls.js is loaded only when someone watches. The video starts muted.
// ``inline``: the player in a page (a source's own page, VideoSourcePage.vue) instead of a dialog; ``state`` tells the
// page how it stands, and the page may ask for it full screen.
// WebRTC first (ADM-843 item 3; api/whep.js): where the server gives a ``whep`` address and the browser has WebRTC, the
// camera is played over WebRTC, well under a second behind, with the same token; when that does not play within
// WHEP_FIRST_MS (refused, no WebRTC path through the person's network, a codec the browser cannot decode), the HLS
// playlist is played instead, a few seconds behind. The page says which.
// ``streamId``: a stream running on this camera (ADM-843 items 8-10; api/liveBoxes.js). Its answers come over a socket
// as each frame is answered and their boxes are drawn on the video, each frame's at the moment the video shows it
// (the frame's capture time against the video's own delay), moved along their tracks between answers. Over WebRTC
// the video is held back by the time the answers take (RTCRtpReceiver.jitterBufferTarget, at most 2 s), so the boxes
// sit on the objects; the page says how far behind they are when they cannot keep up. "Boxes" hides them.
// "Pause and draw" (ADM-843 items 11-14): the video stops on the frame it shows; that exact frame comes from the server
// (kept 30 seconds), the person draws around objects and names them, and chooses to have them found from now on (the
// workflow's Find objects like this step), kept as a labelled training photo, or both. The video then plays again.
import { computed, onUnmounted, ref, watch } from 'vue';
import { LoaderCircle, RefreshCw, VideoOff } from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import UiDialog from './UiDialog.vue';
import { videoSources, liveAnswer, liveErrorText, notPlayableText, sourceShown, LIVE_NO_ANSWER } from '../api/streaming.js';
import { whepOpen, webrtcSupported } from '../api/whep.js';
import { BoxTimeline, drawBoxes, openLiveResults, pictureRect } from '../api/liveBoxes.js';
import { streamFrame, streamingApi } from '../api/streaming.js';
import BoxDrawer from './BoxDrawer.vue';

const props = defineProps({ source: { type: Object, default: null }, inline: { type: Boolean, default: false },
  streamId: { type: [Number, String], default: null } });
const emit = defineEmits(['close', 'state']);

const video = ref(null);
// connecting | playing | failed (the camera or the relay stopped answering) | refused (the API said no)
const state = ref('connecting'); const message = ref('');
watch(state, value => emit('state', value), { immediate: true });
let hls = null; let renewTimer = null; let token = ''; let run = 0;
// How it plays: 'webrtc' (well under a second behind) or 'hls' (a few seconds behind); '' before it plays.
const mode = ref(''); let rtc = null; let rtcTimer = null;
// WebRTC gets this long to show its first picture: connecting takes about a second, and the camera's next full picture
// (keyframe) can take a few more. Only when nothing is decoded by then is the slower HLS stream played instead.
const WHEP_FIRST_MS = 10000;
// How often the WebRTC receiver is asked whether a frame was decoded yet.
const WHEP_FRAME_POLL_MS = 250;
const RETRY_MS = 15000;
// A connector camera (CLOUD_STREAMING_PLAN.md §12): its machine is asked to send it, and the page asks again every
// START_POLL_MS (following that live job) until the video has reached the relay, for at most START_MOST_MS. An RTMP
// stream (§14) is waited for the same way: nobody can be asked to send it, its camera or encoder pushes when it starts.
const START_POLL_MS = 3000; const START_MOST_MS = 6 * 60 * 1000;
let followJob = null;
const pause = ms => new Promise(resolve => { setTimeout(resolve, ms); });
// A pushed camera (an RTMP stream, a phone) whose stream ended while it played (its sender reconnected, or a phone
// turned and sent again in its new shape: PhoneCameraSend.vue), and any camera whose relay stream was made again, is
// played again by itself, AGAIN_MS later, at most AGAIN_MOST times a watch; a person's own Try again starts the count
// again.
const AGAIN_MS = 2000; const AGAIN_MOST = 50;
let agains = 0;

function stop() {
  run += 1;
  clearTimeout(renewTimer); renewTimer = null;
  token = '';
  mode.value = '';
  clearTimeout(rtcTimer); rtcTimer = null;
  if (rtc) { rtc.close(); rtc = null; }
  if (hls) { hls.destroy(); hls = null; }
  const el = video.value;
  if (el) { el.pause(); if ('srcObject' in el) el.srcObject = null; el.removeAttribute('src'); el.load?.(); }
}

function fail(kind, text) {
  stop();
  state.value = kind; message.value = text;
}

// A new token before the current one runs out; the player keeps going and its next request carries the new one.
// When asking fails, it is asked again shortly while the old token may still last.
function scheduleRenew(ms, mine) {
  clearTimeout(renewTimer);
  renewTimer = setTimeout(async () => {
    try {
      const next = liveAnswer(await videoSources.live(props.source.id, followJob, { again: true }));
      if (mine !== run) return;
      if (!next) { fail('failed', LIVE_NO_ANSWER); return; }
      token = next.token;
      scheduleRenew(next.renewInMs, mine);
    } catch (e) {
      if (mine !== run) return;
      if (e?.serverCode || e?.status === 404 || e?.status === 403) fail('refused', liveErrorText(e));
      else scheduleRenew(RETRY_MS, mine);
    }
  }, ms);
}

async function start({ again = false } = {}) {
  stop();
  if (!again) agains = 0;
  const mine = run;
  const id = props.source?.id;
  if (id === undefined || id === null) return;
  state.value = 'connecting'; message.value = ''; followJob = null;
  let live;
  try {
    live = liveAnswer(await videoSources.live(id));
  } catch (e) {
    if (mine === run) fail('refused', liveErrorText(e));
    return;
  }
  if (mine !== run) return;
  if (!live) { fail('failed', LIVE_NO_ANSWER); return; }
  followJob = live.job;
  const began = Date.now();
  const pushed = props.source?.kind === 'rtmp' || props.source?.kind === 'phone';
  const phone = props.source?.kind === 'phone';
  while (!live.ready) {
    state.value = 'starting';
    message.value = live.said || (phone ? 'Waiting for the phone to send its camera…' : pushed ? 'Waiting for your camera or encoder to send its video…' : 'Starting the camera on its machine…');
    await pause(START_POLL_MS);
    if (mine !== run) return;
    if (Date.now() - began > START_MOST_MS) {
      fail('failed', phone
        ? "The phone sent nothing to AADML within 6 minutes. Open the camera's phone link on the phone and tap Start, then try again."
        : pushed
        ? 'Nothing was sent to the AADML address of this camera within 6 minutes. Start the stream on your camera or encoder with its server and stream key, then try again.'
        : 'The machine did not start sending the camera within 6 minutes. Check that it is running, then try again.');
      return;
    }
    try {
      live = liveAnswer(await videoSources.live(id, followJob, { again: true }));
    } catch (e) {
      if (mine === run) fail('refused', liveErrorText(e));
      return;
    }
    if (mine !== run) return;
    if (!live) { fail('failed', LIVE_NO_ANSWER); return; }
    followJob = live.job || followJob;
  }
  state.value = 'connecting'; message.value = '';
  token = live.token;
  scheduleRenew(live.renewInMs, mine);
  if (live.whep && webrtcSupported(window) && await playWebrtc(live, mine, pushed)) return;
  if (mine !== run) return;
  await playHls(live, mine, pushed, phone);
}

// Plays over WebRTC; true when the video plays within WHEP_FIRST_MS, false (and nothing left open) otherwise.
async function playWebrtc(live, mine, pushed) {
  let opened;
  try {
    opened = await whepOpen({ url: live.whep, token, timeoutMs: WHEP_FIRST_MS });
  } catch {
    return false;
  }
  if (mine !== run || !video.value) { opened.close(); return mine === run ? false : true; }
  rtc = opened;
  // It plays once the video element says so OR the receiver has decoded a frame: a browser may hold the 'playing'
  // event back (a tab in the background), and a decoded frame is the real proof the camera reached this page.
  let framePoll = null;
  const playsInTime = new Promise((resolve) => {
    rtcTimer = setTimeout(() => resolve(false), WHEP_FIRST_MS);
    video.value.addEventListener('playing', () => resolve(true), { once: true });
    framePoll = setInterval(async () => {
      try {
        for (const receiver of opened.receivers?.() || []) {
          if (receiver.track?.kind !== 'video' || typeof receiver.getStats !== 'function') continue;
          (await receiver.getStats()).forEach((stat) => {
            if (stat.type === 'inbound-rtp' && Number(stat.framesDecoded) > 0) resolve(true);
          });
        }
      } catch { /* asked again on the next tick */ }
    }, WHEP_FRAME_POLL_MS);
  });
  video.value.srcObject = opened.stream;
  video.value.play().catch(() => { /* the controls can start it */ });
  const plays = await playsInTime;
  clearTimeout(rtcTimer); rtcTimer = null;
  clearInterval(framePoll);
  if (mine !== run) return true;
  if (!plays) { opened.close(); rtc = null; video.value.srcObject = null; return false; }
  mode.value = 'webrtc'; state.value = 'playing'; message.value = '';
  // The connection was lost while it played (the relay or the camera stopped, the person's network changed): played
  // again by itself, as a pushed camera is (start asks for a new token and tries WebRTC first again).
  opened.onLost(() => {
    if (mine !== run || rtc !== opened) return;
    if (agains >= AGAIN_MOST) { fail('failed', pushed ? LIVE_NO_ANSWER : notPlayableText(live)); return; }
    agains += 1;
    stop();
    const waiting = run;
    state.value = 'starting'; message.value = 'The connection to the camera was lost: connecting again…';
    setTimeout(() => { if (waiting === run) start({ again: true }); }, AGAIN_MS);
  });
  return true;
}

async function playHls(live, mine, pushed, phone) {
  let Hls;
  try { ({ default: Hls } = await import('hls.js')); }
  catch { if (mine === run) fail('failed', 'The video player could not be loaded. Check your connection and try again.'); return; }
  if (mine !== run || !video.value) return;
  // Native HLS (Safari without Media Source) cannot send the token header, so only hls.js plays it.
  if (!Hls.isSupported()) { fail('refused', 'This browser cannot play live video. Try a recent Chrome, Edge, Firefox or Safari.'); return; }
  const player = new Hls({
    lowLatencyMode: true,
    xhrSetup: xhr => { xhr.setRequestHeader('Authorization', `Bearer ${token}`); },
  });
  hls = player;
  let parsed = false;                                     // the relay reached the camera and served its playlist
  player.on(Hls.Events.MANIFEST_PARSED, () => { parsed = true; if (hls === player) video.value?.play().catch(() => { /* the controls can start it */ }); });
  const playAgain = () => {
    agains += 1;
    stop();
    const waiting = run;
    state.value = 'starting'; message.value = phone ? 'The phone turned or reconnected: waiting for its video…' : 'The camera reconnected: waiting for its video…';
    setTimeout(() => { if (waiting === run) start({ again: true }); }, AGAIN_MS);
  };
  player.on(Hls.Events.ERROR, (_event, data) => {
    if (!data?.fatal || hls !== player) return;
    if (parsed && pushed && agains < AGAIN_MOST) { playAgain(); return; }
    fail('failed', parsed ? notPlayableText(live) : LIVE_NO_ANSWER);
  });
  // A new init segment address is a new stream on the relay (MediaMTX makes a new HLS muxer, with new names, when its
  // publisher comes back). hls.js does not take it: it stalled on the old picture with only non-fatal errors (local
  // test, Google Chrome, 2026-11-18). A new player takes it, in its own size: a phone that turned is shown in its new
  // shape, not stretched to the first one.
  let firstInit = '';
  player.on(Hls.Events.LEVEL_LOADED, (_event, data) => {
    const init = data?.details?.fragments?.[0]?.initSegment;
    const name = init?.relurl || init?.url || '';
    if (!name || hls !== player) return;
    if (!firstInit) { firstInit = name; return; }
    if (name !== firstInit && agains < AGAIN_MOST) playAgain();
  });
  player.loadSource(live.playlist);
  player.attachMedia(video.value);
}

function playing() { if (hls) { mode.value = 'hls'; state.value = 'playing'; message.value = ''; } }

// ── the running stream's boxes on the video ────────────────────────────────────────────────────────────────────
const canvas = ref(null); const boxesOn = ref(true); const boxesBehindMs = ref(0); const boxesState = ref('');
let timeline = null; let boxesFor = null; let closeResults = null; let drawHandle = null; let videoDelay = 0; let delayTimer = null;
const MAX_HOLD_MS = 2000;

async function measureDelay() {
  if (mode.value === 'hls' && hls && Number.isFinite(hls.latency)) { videoDelay = hls.latency; return; }
  if (mode.value !== 'webrtc' || !rtc?.receivers) return;
  const receiver = rtc.receivers().find(r => r.track?.kind === 'video');
  if (!receiver) return;
  try {
    const stats = await receiver.getStats();
    stats.forEach((report) => {
      if (report.type === 'inbound-rtp' && report.kind === 'video' && report.jitterBufferEmittedCount > 0) {
        videoDelay = report.jitterBufferDelay / report.jitterBufferEmittedCount + 0.1;
      }
    });
  } catch { /* the delay stays as it was */ }
  // The answers take time: the video is held back by as much (at most MAX_HOLD_MS) so the boxes sit on the objects.
  const last = timeline?.newest();
  if (last && typeof last.sent === 'number' && 'jitterBufferTarget' in receiver) {
    const hold = Math.min(MAX_HOLD_MS, Math.max(0, Math.round((last.sent - last.wall) * 1000) + 100));
    if (Math.abs((receiver.jitterBufferTarget || 0) - hold) > 100) receiver.jitterBufferTarget = hold;
  }
}

function drawFrame() {
  drawHandle = null;
  const el = video.value; const board = canvas.value;
  if (!el || !board || !timeline) return;
  const ratio = window.devicePixelRatio || 1;
  const width = el.clientWidth; const height = el.clientHeight;
  if (board.width !== Math.round(width * ratio) || board.height !== Math.round(height * ratio)) {
    board.width = Math.round(width * ratio); board.height = Math.round(height * ratio);
  }
  const context = board.getContext('2d');
  if (context) {
    const objects = boxesOn.value && state.value === 'playing' ? timeline.boxesAt(timeline.shownAt(videoDelay)) : [];
    drawBoxes(context, objects, pictureRect(width, height, el.videoWidth, el.videoHeight), ratio);
  }
  boxesBehindMs.value = Math.round(timeline.behind(videoDelay) * 1000);
  scheduleDraw();
}

function scheduleDraw() {
  if (drawHandle !== null || !timeline) return;
  const el = video.value;
  if (el?.requestVideoFrameCallback && state.value === 'playing') drawHandle = { frame: el.requestVideoFrameCallback(drawFrame) };
  else drawHandle = { animation: window.requestAnimationFrame(drawFrame) };
}

function stopBoxes() {
  closeResults?.(); closeResults = null;
  clearInterval(delayTimer); delayTimer = null;
  if (drawHandle?.frame !== undefined) video.value?.cancelVideoFrameCallback?.(drawHandle.frame);
  if (drawHandle?.animation !== undefined) window.cancelAnimationFrame(drawHandle.animation);
  drawHandle = null; timeline = null; boxesFor = null; boxesState.value = ''; boxesBehindMs.value = 0;
  const board = canvas.value;
  board?.getContext('2d')?.clearRect(0, 0, board.width, board.height);
}

function startBoxes(id) {
  stopBoxes();
  if (id === null || id === undefined || id === '') return;
  timeline = new BoxTimeline(); boxesFor = id;
  boxesState.value = 'connecting';
  closeResults = openLiveResults(id, {
    onFrame: (message) => { timeline?.add(message); },
    onState: (value) => { boxesState.value = value; },
  });
  delayTimer = setInterval(measureDelay, 2000);
  scheduleDraw();
}

watch(() => [props.streamId, state.value === 'playing'], ([id, plays]) => {
  if (plays && id !== null && id !== undefined) { if (boxesFor !== id) startBoxes(id); }
  else stopBoxes();
});
// ── pause and draw ─────────────────────────────────────────────────────────────────────────────────────────────
const paused = ref(null);            // { src, wall } while a frame is drawn on
const drawn = ref([]); const findIt = ref(true); const keepIt = ref(true);
const pauseBusy = ref(false); const pauseError = ref(''); const pauseSaid = ref('');
async function pauseAndDraw() {
  if (!props.streamId || pauseBusy.value) return;
  pauseError.value = ''; pauseSaid.value = ''; pauseBusy.value = true;
  const at = timeline ? timeline.shownAt(videoDelay) : Date.now() / 1000;
  video.value?.pause();
  try {
    const { blob, wall } = await streamFrame(props.streamId, at);
    paused.value = { src: URL.createObjectURL(blob), wall };
    drawn.value = [];
  } catch (e) {
    pauseError.value = e?.message || 'That moment of the stream could not be read. Pause again.';
    video.value?.play().catch(() => { /* the controls can start it */ });
  } finally { pauseBusy.value = false; }
}
function resume() {
  if (paused.value) URL.revokeObjectURL(paused.value.src);
  paused.value = null; drawn.value = [];
  video.value?.play().catch(() => { /* the controls can start it */ });
}
const drawingReady = computed(() => drawn.value.length > 0 && drawn.value.every(b => String(b.name || '').trim()) && (findIt.value || keepIt.value));
async function saveDrawing() {
  if (!paused.value || !drawingReady.value) return;
  pauseBusy.value = true; pauseError.value = '';
  try {
    const answer = await streamingApi.saveExamples(props.streamId, {
      at: paused.value.wall, boxes: drawn.value.map(b => ({ box: b.box, name: String(b.name).trim() })),
      detect: findIt.value, keep_photo: keepIt.value,
    });
    pauseSaid.value = answer?.said || 'Saved.';
    resume();
  } catch (e) {
    pauseError.value = e?.message || 'The drawing could not be saved.';
  } finally { pauseBusy.value = false; }
}
const boxesBehindText = () => (boxesBehindMs.value > 300 ? `Boxes ${(boxesBehindMs.value / 1000).toFixed(1)} s behind the video` : '');
const behindText = () => (mode.value === 'webrtc' ? 'Live' : 'Live, a few seconds behind');
function close() { if (paused.value) URL.revokeObjectURL(paused.value.src); paused.value = null; stopBoxes(); stop(); emit('close'); }
function fullscreen() { video.value?.requestFullscreen?.().catch?.(() => { /* the browser said no: nothing to do */ }); }
defineExpose({ start, stop, fullscreen });

watch(() => props.source?.id, (id) => { if (id !== undefined && id !== null) start(); else stop(); }, { immediate: true });
onUnmounted(() => { stopBoxes(); stop(); });
</script>

<template>
  <div v-if="inline && source" class="lv-inline">
    <div class="lv-stage lv-stage-inline">
      <video ref="video" class="lv-video" muted playsinline controls :aria-label="`Live video from ${source.name}`" @playing="playing"></video>
      <span v-if="state === 'playing' && mode" class="lv-mode" :class="{ 'lv-mode-rtc': mode === 'webrtc' }">{{ behindText() }}</span>
      <canvas v-show="streamId" ref="canvas" class="lv-boxes" aria-hidden="true"></canvas>
      <div v-if="streamId && state === 'playing'" class="lv-boxbar">
        <span v-if="boxesBehindText()" class="lv-behind" role="status">{{ boxesBehindText() }}</span>
        <span v-else-if="boxesState === 'retrying'" class="lv-behind" role="status">Reconnecting to the stream's answers…</span>
        <button type="button" class="lv-toggle" :aria-pressed="boxesOn" @click="boxesOn = !boxesOn">{{ boxesOn ? 'Hide boxes' : 'Show boxes' }}</button>
        <button type="button" class="lv-toggle" :disabled="pauseBusy || !!paused" data-test="lv-pause" @click="pauseAndDraw">Pause and draw</button>
      </div>
      <div v-if="state !== 'playing'" class="lv-over" :role="state === 'connecting' || state === 'starting' ? 'status' : 'alert'">
        <template v-if="state === 'connecting' || state === 'starting'"><LoaderCircle class="spin" :size="22" aria-hidden="true"/><span>{{ state === 'starting' ? message : 'Connecting to the camera…' }}</span></template>
        <template v-else>
          <VideoOff :size="22" aria-hidden="true"/><span>{{ message }}</span>
          <UiButton class="small" @click="start()"><RefreshCw :size="14" aria-hidden="true"/> Try again</UiButton>
        </template>
      </div>
    </div>
    <p class="lv-sr" aria-live="polite">{{ state === 'playing' ? `Playing. ${behindText()}.` : '' }}</p>
    <section v-if="paused" class="lv-draw" aria-labelledby="lv-draw-h">
      <h4 id="lv-draw-h">Draw on the paused frame</h4>
      <BoxDrawer v-model="drawn" :src="paused.src" alt="The paused frame of the camera"/>
      <label class="lv-check"><input v-model="findIt" type="checkbox"> Find objects like these from now on <small>(adds them to the workflow's "Find objects like this" step)</small></label>
      <label class="lv-check"><input v-model="keepIt" type="checkbox"> Keep this frame as a labelled training photo</label>
      <p v-if="pauseError" class="field-error" role="alert">{{ pauseError }}</p>
      <div class="lv-draw-acts">
        <UiButton variant="primary" :disabled="!drawingReady || pauseBusy" data-test="lv-draw-save" @click="saveDrawing">Save</UiButton>
        <UiButton :disabled="pauseBusy" @click="resume">Cancel and play</UiButton>
      </div>
    </section>
    <p v-else-if="pauseError" class="field-error" role="alert">{{ pauseError }}</p>
    <p v-if="pauseSaid && !paused" class="lv-said" role="status">{{ pauseSaid }}</p>
  </div>
  <UiDialog v-else-if="!inline" class="lv-dialog" :open="!!source" :title="source ? `${source.name}, live` : 'Live view'" @close="close">
    <template v-if="source">
      <p class="dialog-description">{{ sourceShown(source) }}. The sound is off until you turn it on.</p>
      <div class="lv-stage">
        <video ref="video" class="lv-video" muted playsinline controls :aria-label="`Live video from ${source.name}`" @playing="playing"></video>
        <span v-if="state === 'playing' && mode" class="lv-mode" :class="{ 'lv-mode-rtc': mode === 'webrtc' }">{{ behindText() }}</span>
        <canvas v-show="streamId" ref="canvas" class="lv-boxes" aria-hidden="true"></canvas>
        <div v-if="streamId && state === 'playing'" class="lv-boxbar">
          <span v-if="boxesBehindText()" class="lv-behind" role="status">{{ boxesBehindText() }}</span>
          <span v-else-if="boxesState === 'retrying'" class="lv-behind" role="status">Reconnecting to the stream's answers…</span>
          <button type="button" class="lv-toggle" :aria-pressed="boxesOn" @click="boxesOn = !boxesOn">{{ boxesOn ? 'Hide boxes' : 'Show boxes' }}</button>
          <button type="button" class="lv-toggle" :disabled="pauseBusy || !!paused" @click="pauseAndDraw">Pause and draw</button>
        </div>
        <div v-if="state !== 'playing'" class="lv-over" :role="state === 'connecting' || state === 'starting' ? 'status' : 'alert'">
          <template v-if="state === 'connecting' || state === 'starting'"><LoaderCircle class="spin" :size="22" aria-hidden="true"/><span>{{ state === 'starting' ? message : 'Connecting to the camera…' }}</span></template>
          <template v-else><VideoOff :size="22" aria-hidden="true"/><span>{{ message }}</span></template>
        </div>
      </div>
      <p class="lv-sr" aria-live="polite">{{ state === 'playing' ? `Playing. ${behindText()}.` : '' }}</p>
      <section v-if="paused" class="lv-draw" aria-labelledby="lv-draw-h">
        <h4 id="lv-draw-h">Draw on the paused frame</h4>
        <BoxDrawer v-model="drawn" :src="paused.src" alt="The paused frame of the camera"/>
        <label class="lv-check"><input v-model="findIt" type="checkbox"> Find objects like these from now on <small>(adds them to the workflow's "Find objects like this" step)</small></label>
        <label class="lv-check"><input v-model="keepIt" type="checkbox"> Keep this frame as a labelled training photo</label>
        <p v-if="pauseError" class="field-error" role="alert">{{ pauseError }}</p>
        <div class="lv-draw-acts">
          <UiButton variant="primary" :disabled="!drawingReady || pauseBusy" data-test="lv-draw-save" @click="saveDrawing">Save</UiButton>
          <UiButton :disabled="pauseBusy" @click="resume">Cancel and play</UiButton>
        </div>
      </section>
      <p v-else-if="pauseError" class="field-error" role="alert">{{ pauseError }}</p>
      <p v-if="pauseSaid && !paused" class="lv-said" role="status">{{ pauseSaid }}</p>
      <div class="dialog-actions">
        <UiButton v-if="state === 'failed' || state === 'refused'" @click="start()"><RefreshCw :size="14" aria-hidden="true"/> Try again</UiButton>
        <UiButton variant="primary" @click="close">Close</UiButton>
      </div>
    </template>
  </UiDialog>
</template>

<style scoped>
.lv-dialog{width:min(860px,calc(100% - 32px))}
.lv-inline{position:relative}
.lv-stage-inline{margin-top:0;border-radius:0}
.lv-stage{position:relative;margin-top:14px;aspect-ratio:16/9;border-radius:10px;overflow:hidden;background:#0d1320}
.lv-video{display:block;width:100%;height:100%;background:#0d1320}
.lv-over{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:20px;text-align:center;background:#0d1320e6;color:#e6ebf3;font-size:14px;line-height:1.5}
.lv-over :deep(.button){background:#fff;color:#17243b;border-color:#fff}
.lv-over :deep(.button:hover){background:#e6ebf3}
.lv-draw{display:grid;gap:10px;margin-top:12px;padding:12px;border:1px solid var(--border,#d6dbe4);border-radius:10px}
.lv-draw h4{margin:0;font-size:15px}
.lv-check{display:flex;gap:8px;align-items:baseline;font-size:14px}
.lv-check small{color:var(--muted,#5b6475)}
.lv-draw-acts{display:flex;gap:8px;flex-wrap:wrap}
.lv-said{margin:8px 0 0;font-size:14px}
.lv-boxes{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.lv-boxbar{position:absolute;top:10px;right:10px;display:flex;gap:8px;align-items:center}
.lv-behind{padding:3px 8px;border-radius:6px;background:#0d1320cc;color:#e6ebf3;font-size:12px;line-height:1.4}
.lv-toggle{min-height:32px;padding:4px 10px;border-radius:6px;border:1px solid #e6ebf366;background:#0d1320cc;color:#e6ebf3;font-size:12px;font-weight:600;cursor:pointer}
.lv-toggle:hover{background:#17243b}
.lv-toggle:focus-visible{outline:2px solid #fff;outline-offset:2px}
.lv-mode{position:absolute;top:10px;left:10px;padding:3px 8px;border-radius:6px;background:#0d1320cc;color:#e6ebf3;font-size:12px;font-weight:600;line-height:1.4;pointer-events:none}
.lv-mode-rtc{background:#b42318e6;color:#fff}
.lv-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.dialog-actions .button{min-height:44px}
.spin{animation:lv-spin 1.1s linear infinite}
@keyframes lv-spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.spin{animation:none}}
</style>
