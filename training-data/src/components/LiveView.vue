<script setup>
// A saved camera's live view (CLOUD_STREAMING_PLAN.md 3.3): AADML's media relay reads the camera and serves it as
// low-latency HLS under /live/, behind a short-lived token from workspace/video-sources/<id>/live/. The token goes in
// an Authorization header on every playlist and segment request (never in a link), and a new one replaces it before
// it runs out, without reloading the player. hls.js is loaded only when someone watches. The video starts muted.
// ``inline``: the player in a page (a source's own page, VideoSourcePage.vue) instead of a dialog; ``state`` tells the
// page how it stands, and the page may ask for it full screen.
// The video itself is played by the shared annotated player (src/live/AnnotatedPlayer.vue, ADM-1517: one player for
// this page, the stream page and the Workflow Builder's Run panel): WebRTC first (ADM-843 item 3; src/live/whep.js),
// well under a second behind, with the same token; when that does not play within 10 s, the HLS playlist, a few
// seconds behind. The page says which. This view asks for the camera, waits for it to start, renews the token and
// plays a lost connection again.
// ``streamId``: a stream running on this camera (ADM-843 items 8-10; src/live/liveBoxes.js). Its answers come over a
// socket as each frame is answered and the player draws their boxes on the video, each frame's at the moment the video
// shows it, moved along their tracks between answers. "Boxes" hides them.
// "Pause and draw" (ADM-843 items 11-14): the video stops on the frame it shows; that exact frame comes from the server
// (kept 30 seconds), the person draws around objects and names them, and chooses to have them found from now on (the
// workflow's Find objects like this step), kept as a labelled training photo, or both. The video then plays again.
// ``showJson`` (the Cloud Streaming stream page, ADM-1517 Phase 4): the JSON of the frame whose boxes are on the video,
// with Copy and Download.
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue';
import { LoaderCircle, RefreshCw, VideoOff } from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import UiDialog from './UiDialog.vue';
import { videoSources, liveAnswer, liveErrorText, notPlayableText, sourceShown, LIVE_NO_ANSWER } from '../api/streaming.js';
import { BoxTimeline, openLiveSocket, STREAM_SOCKET } from '../../../src/live/liveBoxes.js';
import { streamFrame, streamingApi } from '../api/streaming.js';
import AnnotatedPlayer from '../../../src/live/AnnotatedPlayer.vue';
import BoxDrawer from '../../../src/live/BoxDrawer.vue';

const props = defineProps({ source: { type: Object, default: null }, inline: { type: Boolean, default: false },
  streamId: { type: [Number, String], default: null }, showJson: { type: Boolean, default: false } });
const emit = defineEmits(['close', 'state']);

const player = ref(null);
// connecting | starting | playing | failed (the camera or the relay stopped answering) | refused (the API said no)
const state = ref('connecting'); const message = ref('');
watch(state, value => emit('state', value), { immediate: true });
let renewTimer = null; let run = 0;
const token = ref('');
// What the player plays: { kind: 'live', whep, playlist, token } once the camera sends; null before.
const media = ref(null); let current = null;
// How it plays: 'webrtc' (well under a second behind) or 'hls' (a few seconds behind); '' before it plays.
const mode = ref('');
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
  token.value = '';
  mode.value = '';
  media.value = null; current = null;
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
      token.value = next.token;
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
  token.value = live.token;
  scheduleRenew(live.renewInMs, mine);
  current = { live, pushed, phone };
  media.value = { kind: 'live', whep: live.whep, playlist: live.playlist, token: live.token };
}

function playerState(value) { if (value === 'playing' && media.value) { state.value = 'playing'; message.value = ''; } }

// The player lost the camera: a lost WebRTC connection, an HLS error, or a new stream on the relay. A pushed camera,
// and any lost connection, is played again by itself (start asks for a new token and tries WebRTC first again).
function playerLost(event) {
  if (!current) return;
  const { live, pushed, phone } = current;
  const reason = event?.reason;
  if (reason === 'unsupported') { fail('refused', 'This browser cannot play live video. Try a recent Chrome, Edge, Firefox or Safari.'); return; }
  if (reason === 'player') { fail('failed', 'The video player could not be loaded. Check your connection and try again.'); return; }
  const again = reason === 'connection' || reason === 'restarted' || (reason === 'hls' && event.parsed && pushed);
  if (!again || agains >= AGAIN_MOST) {
    if (reason === 'restarted') return;
    fail('failed', reason === 'connection' ? (pushed ? LIVE_NO_ANSWER : notPlayableText(live)) : event?.parsed ? notPlayableText(live) : LIVE_NO_ANSWER);
    return;
  }
  agains += 1;
  stop();
  const waiting = run;
  state.value = 'starting';
  message.value = reason === 'connection' ? 'The connection to the camera was lost: connecting again…'
    : phone ? 'The phone turned or reconnected: waiting for its video…' : 'The camera reconnected: waiting for its video…';
  setTimeout(() => { if (waiting === run) start({ again: true }); }, AGAIN_MS);
}

// ── the running stream's boxes on the video ────────────────────────────────────────────────────────────────────
const boxesOn = ref(true); const boxesState = ref(''); const revision = ref(0);
const timeline = ref(null); let boxesFor = null; let closeResults = null;

function stopBoxes() {
  closeResults?.(); closeResults = null;
  timeline.value = null; boxesFor = null; boxesState.value = '';
}

function startBoxes(id) {
  stopBoxes();
  if (id === null || id === undefined || id === '') return;
  const answers = new BoxTimeline(); boxesFor = id;
  timeline.value = answers;
  boxesState.value = 'connecting';
  closeResults = openLiveSocket({
    fetchToken: () => streamingApi.liveToken(id), socketPattern: STREAM_SOCKET,
    onFrame: (message) => { answers.add(message); revision.value += 1; },
    onState: (value) => { boxesState.value = value; },
  });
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
  const at = timeline.value ? player.value?.momentShown() ?? Date.now() / 1000 : Date.now() / 1000;
  player.value?.pause();
  try {
    const { blob, wall } = await streamFrame(props.streamId, at);
    paused.value = { src: URL.createObjectURL(blob), wall };
    drawn.value = [];
  } catch (e) {
    pauseError.value = e?.message || 'That moment of the stream could not be read. Pause again.';
    player.value?.play();
  } finally { pauseBusy.value = false; }
}
function resume() {
  if (paused.value) URL.revokeObjectURL(paused.value.src);
  paused.value = null; drawn.value = [];
  player.value?.play();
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
// ── the JSON of the frame on the video ─────────────────────────────────────────────────────────────────────────
const shownFrame = shallowRef(null); const jsonSaid = ref('');
const frameText = computed(() => {
  if (!shownFrame.value) return '';
  const { type, ...rest } = shownFrame.value;
  void type;
  return JSON.stringify(rest, null, 2);
});
const shownNumber = computed(() => (Number.isFinite(Number(shownFrame.value?.frame)) ? Number(shownFrame.value.frame) + 1 : null));
async function copyJson() {
  try { await navigator.clipboard.writeText(frameText.value); jsonSaid.value = 'The JSON was copied.'; } catch { jsonSaid.value = 'The browser did not allow copying. Select the JSON and copy it.'; }
}
function downloadJson() {
  const url = URL.createObjectURL(new Blob([frameText.value], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url; link.download = `stream-frame-${shownNumber.value || 'x'}.json`;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  jsonSaid.value = 'The JSON was downloaded.';
}
const behindText = () => (mode.value === 'webrtc' ? 'Live' : 'Live, a few seconds behind');
function close() { if (paused.value) URL.revokeObjectURL(paused.value.src); paused.value = null; stopBoxes(); stop(); emit('close'); }
function fullscreen() { player.value?.video?.requestFullscreen?.().catch?.(() => { /* the browser said no: nothing to do */ }); }
defineExpose({ start, stop, fullscreen });

watch(() => props.source?.id, (id) => { if (id !== undefined && id !== null) start(); else stop(); }, { immediate: true });
onUnmounted(() => { stopBoxes(); stop(); });
</script>

<template>
  <div v-if="inline && source" class="lv-inline">
    <AnnotatedPlayer ref="player" class="lv-player" :source="media" :token="token" :timeline="timeline" :revision="revision" :boxes="boxesOn && !!streamId"
                     :label="`Live video from ${source.name}`" @state="playerState" @mode="mode = $event" @lost="playerLost" @frame="shownFrame = $event">
      <template #overlay>
        <span v-if="streamId && state === 'playing' && boxesState === 'retrying'" class="lv-behind" role="status">Reconnecting to the stream's answers…</span>
        <div v-if="state !== 'playing'" class="lv-over" :role="state === 'connecting' || state === 'starting' ? 'status' : 'alert'">
          <template v-if="state === 'connecting' || state === 'starting'"><LoaderCircle class="spin" :size="22" aria-hidden="true"/><span>{{ state === 'starting' ? message : 'Connecting to the camera…' }}</span></template>
          <template v-else>
            <VideoOff :size="22" aria-hidden="true"/><span>{{ message }}</span>
            <UiButton class="small" @click="start()"><RefreshCw :size="14" aria-hidden="true"/> Try again</UiButton>
          </template>
        </div>
      </template>
      <template #actions>
        <template v-if="streamId && state === 'playing'">
          <button type="button" class="lv-toggle" :aria-pressed="boxesOn" @click="boxesOn = !boxesOn">{{ boxesOn ? 'Hide boxes' : 'Show boxes' }}</button>
          <button type="button" class="lv-toggle" :disabled="pauseBusy || !!paused" data-test="lv-pause" @click="pauseAndDraw">Pause and draw</button>
        </template>
      </template>
    </AnnotatedPlayer>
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
    <section v-if="showJson && streamId" class="lv-json" aria-labelledby="lv-json-h" data-test="lv-json">
      <div class="lv-json-head">
        <h4 id="lv-json-h">Frame JSON<span v-if="shownNumber" class="lv-json-no"> · Frame {{ shownNumber }}</span></h4>
        <button type="button" class="lv-json-btn" :disabled="!shownFrame" @click="copyJson">Copy</button>
        <button type="button" class="lv-json-btn" :disabled="!shownFrame" @click="downloadJson">Download</button>
      </div>
      <pre v-if="shownFrame" class="lv-json-body" translate="no">{{ frameText }}</pre>
      <p v-else class="lv-json-none">No frame answered yet: the JSON of the frame on the video shows here.</p>
      <p class="lv-sr" role="status" aria-live="polite">{{ jsonSaid }}</p>
    </section>
  </div>
  <UiDialog v-else-if="!inline" class="lv-dialog" :open="!!source" :title="source ? `${source.name}, live` : 'Live view'" @close="close">
    <template v-if="source">
      <p class="dialog-description">{{ sourceShown(source) }}. The sound is off until you turn it on.</p>
      <AnnotatedPlayer ref="player" class="lv-player lv-player-dialog" :source="media" :token="token" :timeline="timeline" :revision="revision" :boxes="boxesOn && !!streamId"
                     :label="`Live video from ${source.name}`" @state="playerState" @mode="mode = $event" @lost="playerLost" @frame="shownFrame = $event">
      <template #overlay>
        <span v-if="streamId && state === 'playing' && boxesState === 'retrying'" class="lv-behind" role="status">Reconnecting to the stream's answers…</span>
        <div v-if="state !== 'playing'" class="lv-over" :role="state === 'connecting' || state === 'starting' ? 'status' : 'alert'">
          <template v-if="state === 'connecting' || state === 'starting'"><LoaderCircle class="spin" :size="22" aria-hidden="true"/><span>{{ state === 'starting' ? message : 'Connecting to the camera…' }}</span></template>
          <template v-else>
            <VideoOff :size="22" aria-hidden="true"/><span>{{ message }}</span>
          </template>
        </div>
      </template>
      <template #actions>
        <template v-if="streamId && state === 'playing'">
          <button type="button" class="lv-toggle" :aria-pressed="boxesOn" @click="boxesOn = !boxesOn">{{ boxesOn ? 'Hide boxes' : 'Show boxes' }}</button>
          <button type="button" class="lv-toggle" :disabled="pauseBusy || !!paused" data-test="lv-pause" @click="pauseAndDraw">Pause and draw</button>
        </template>
      </template>
    </AnnotatedPlayer>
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
.lv-player-dialog{margin-top:14px}
.lv-over{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:20px;text-align:center;background:#0d1320e6;color:#e6ebf3;font-size:14px;line-height:1.5}
.lv-over :deep(.button){background:#fff;color:#17243b;border-color:#fff}
.lv-over :deep(.button:hover){background:#e6ebf3}
.lv-draw{display:grid;gap:10px;margin-top:12px;padding:12px;border:1px solid var(--border,#d6dbe4);border-radius:10px}
.lv-draw h4{margin:0;font-size:15px}
.lv-check{display:flex;gap:8px;align-items:baseline;font-size:14px}
.lv-check small{color:var(--muted,#5b6475)}
.lv-draw-acts{display:flex;gap:8px;flex-wrap:wrap}
.lv-said{margin:8px 0 0;font-size:14px}
.lv-behind{position:absolute;left:10px;bottom:10px;padding:3px 8px;border-radius:6px;background:#0d1320cc;color:#e6ebf3;font-size:12px;line-height:1.4}
.lv-toggle{min-height:32px;padding:4px 10px;border-radius:6px;border:1px solid #e6ebf366;background:transparent;color:#e6ebf3;font-size:12px;font-weight:600;cursor:pointer}
.lv-toggle:hover{background:#17243b}
.lv-toggle:focus-visible{outline:2px solid #fff;outline-offset:2px}
.lv-json{display:grid;gap:6px;margin-top:12px}
.lv-json-head{display:flex;align-items:center;gap:8px}
.lv-json-head h4{flex:1;margin:0;font-size:14px}
.lv-json-no{font-weight:500;color:var(--muted,#5b6475);font-variant-numeric:tabular-nums}
.lv-json-btn{min-height:32px;padding:4px 10px;border:1px solid var(--border,#d6dbe4);border-radius:6px;background:transparent;color:inherit;font-size:13px;cursor:pointer}
.lv-json-btn:hover{background:var(--aadml-tint,#f4f6fa)}
.lv-json-btn:focus-visible{outline:2px solid #17243b;outline-offset:2px}
.lv-json-body{max-height:280px;margin:0;padding:8px 10px;overflow:auto;border:1px solid var(--border,#d6dbe4);border-radius:8px;background:#f7f8fb;font:12px/1.5 ui-monospace,monospace;white-space:pre-wrap;overscroll-behavior:contain}
.lv-json-none{margin:0;font-size:13px;color:var(--muted,#5b6475)}
.lv-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.dialog-actions .button{min-height:44px}
.spin{animation:lv-spin 1.1s linear infinite}
@keyframes lv-spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.spin{animation:none}}
</style>
