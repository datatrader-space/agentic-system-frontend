<!--
  The Test tab of the builder's console for a frame workflow (ADM-1448 Phase 4, CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md
  §3.4; backend workflow_preview_views.py). It tests the DRAFT on screen, exactly as a stream would run it, three ways:

    File    a photo answers at once; a video (its first 60 s) starts a test that is read every 1.5 s
    Webcam  this browser's camera: a session is opened on the draft, and a JPEG of the camera is sent at most max_fps a
            second (each at most max_bytes), one at a time; every answer shows as it comes. Stop, leaving the tab or
            leaving the page ends the session and lets the camera go.
    Stream  one of the workspace's cameras, at most 2 minutes, read every 1.5 s; Stop ends it

  Every frame shows every step's output (numbers, text, JSON folded, each picture a step made), with a scrubber over
  the frames. The trigger's Inputs are the Parameters, sent with each test; a draft with Sounds heard asks the listening
  consent before a video or a camera test. A test raises no event and writes nothing ("test: events are not raised");
  its model calls are charged to the person testing (the cost so far is shown when the server says it).
  The pure rules are in frameTest.js; the camera is opened by src/utils/webcamDevices.js (shared with Training Data).
-->
<template>
  <div class="wft">
    <div class="wft-head">
      <div class="wft-tabs" role="tablist" aria-label="Test with">
        <button
          v-for="t in TEST_TABS" :id="`wft-tab-${t.id}`" :key="t.id" type="button" role="tab" class="wfb-tab"
          :aria-selected="mode === t.id ? 'true' : 'false'" :aria-controls="`wft-panel-${t.id}`" :tabindex="mode === t.id ? 0 : -1"
          :disabled="busy && mode !== t.id" @click="setMode(t.id)" @keydown="onTabKey"
        ><Icon :icon="t.icon" aria-hidden="true" />{{ t.label }}</button>
      </div>
      <span class="wft-note" role="note"><Icon icon="lucide:bell-off" aria-hidden="true" />{{ NOT_RAISED }}</span>
      <span v-if="cost.known" class="wft-cost">Cost so far: <strong>{{ costText(cost.usd) }}</strong></span>
    </div>

    <div class="wft-body">
      <form :id="`wft-panel-${mode}`" class="wft-controls" role="tabpanel" :aria-labelledby="`wft-tab-${mode}`" novalidate @submit.prevent>
        <p v-if="!canRun" class="wfb-console__empty">Only people who may run this workflow can test it.</p>

        <fieldset v-if="inputs.length" class="wft-params" :disabled="busy">
          <legend class="wft-legend">Parameters</legend>
          <div v-for="i in inputs" :key="i.name" class="wft-param">
            <label v-if="i.type === 'boolean'" class="wft-check">
              <input :id="`wft-in-${i.name}`" v-model="values[i.name]" type="checkbox" :name="i.name">
              <span translate="no">{{ i.name }}</span>
            </label>
            <template v-else>
              <label class="wfb-field__label" :for="`wft-in-${i.name}`"><span translate="no">{{ i.name }}</span><span v-if="i.type === 'list'" class="wft-hint"> (comma separated)</span></label>
              <input
                :id="`wft-in-${i.name}`" v-model="values[i.name]" class="wfb-input" type="text" :name="i.name" autocomplete="off"
                :inputmode="i.type === 'number' ? 'decimal' : undefined" :spellcheck="i.type === 'text' ? undefined : 'false'"
                :aria-invalid="inputErrors[i.name] ? 'true' : undefined" :aria-describedby="inputErrors[i.name] ? `wft-in-${i.name}-err` : undefined"
              >
            </template>
            <p v-if="inputErrors[i.name]" :id="`wft-in-${i.name}-err`" class="wfb-field__error" role="alert"><Icon icon="lucide:circle-alert" aria-hidden="true" /><span>{{ inputErrors[i.name] }}</span></p>
          </div>
        </fieldset>

        <!-- File: a photo or a video -->
        <template v-if="mode === 'file'">
          <div class="wfb-field">
            <label class="wfb-field__label" for="wft-file">Photo or video</label>
            <input
              id="wft-file" ref="fileInput" class="wfb-input wfb-file" type="file" name="file" :disabled="busy || !canRun"
              :accept="[...PHOTO_TYPES, ...VIDEO_TYPES, '.mp4,.webm,.mov'].join(',')" aria-describedby="wft-file-help" @change="pickFile"
            >
            <p id="wft-file-help" class="wfb-field__help">A JPEG, PNG or WebP photo up to 2 MB answers at once. An MP4, WebM or MOV video up to 100 MB is tested on its first 60 seconds.</p>
          </div>
          <div v-if="file.kind === 'video'" class="wfb-field">
            <label class="wfb-field__label" for="wft-fps">Frames a second</label>
            <select id="wft-fps" v-model.number="fps" class="wfb-input" :disabled="busy"><option v-for="f in FPS_CHOICES" :key="f" :value="f">{{ f }}</option></select>
          </div>
        </template>

        <!-- Webcam -->
        <template v-else-if="mode === 'webcam'">
          <p v-if="!webcamSupported" class="wfb-field__error" role="alert"><Icon icon="lucide:circle-alert" aria-hidden="true" /><span>This browser cannot open a camera here. Use a recent Chrome, Edge, Firefox or Safari over HTTPS.</span></p>
          <div class="wfb-field">
            <label class="wfb-field__label" for="wft-camera">Camera</label>
            <select id="wft-camera" v-model="deviceId" class="wfb-input" :disabled="busy || !devices.length">
              <option value="">{{ devices.length ? 'The browser\'s choice' : 'No camera found yet' }}</option>
              <option v-for="d in devices" :key="d.id || d.label" :value="d.id">{{ d.label }}</option>
            </select>
          </div>
          <div class="wft-cam">
            <video ref="camVideo" autoplay muted playsinline aria-label="What the webcam sees" />
            <span v-if="!camLive" class="wft-cam__off" aria-hidden="true"><Icon icon="lucide:webcam" /></span>
          </div>
          <p class="wfb-field__help">At most {{ session.maxFps || 2 }} frames a second are sent. The draft and the Parameters are fixed when you press Start.</p>
        </template>

        <!-- Stream: one of the workspace's cameras -->
        <template v-else>
          <p v-if="cameras.error" class="wfb-console__error" role="alert">{{ cameras.error }} <button type="button" class="wfb-btn is-small" @click="loadCameras">Try again</button></p>
          <p v-else-if="cameras.loading" class="wfb-console__empty" role="status">Loading the cameras…</p>
          <p v-else-if="cameras.loaded && !cameras.rows.length" class="wfb-console__empty">This workspace has no camera yet. Add one in Training Data, Cameras.</p>
          <template v-else-if="cameras.rows.length">
            <div class="wfb-field">
              <label class="wfb-field__label" for="wft-source">Camera</label>
              <select id="wft-source" v-model="source" class="wfb-input" :disabled="busy" aria-describedby="wft-source-help">
                <option value="" disabled>Choose a camera</option>
                <option v-for="c in cameras.rows" :key="c.id" :value="String(c.id)">{{ c.name }}{{ c.public ? ' (public)' : '' }}{{ c.state && c.state !== 'ok' ? ` (${c.state})` : '' }}</option>
              </select>
              <p id="wft-source-help" class="wfb-field__help">The test reads it for at most {{ Math.round(cameras.seconds / 60) || 2 }} minutes.</p>
            </div>
            <div class="wfb-field">
              <label class="wfb-field__label" for="wft-sfps">Frames a second</label>
              <select id="wft-sfps" v-model.number="fps" class="wfb-input" :disabled="busy"><option v-for="f in FPS_CHOICES" :key="f" :value="f">{{ f }}</option></select>
            </div>
          </template>
        </template>

        <label v-if="listens && (mode === 'stream' || (mode === 'file' && file.kind === 'video'))" class="wft-check wft-consent">
          <input v-model="listenConsent" type="checkbox" name="listen_consent" :disabled="busy">
          <span>The people near this camera are told that its sound is analysed. Nothing of the sound is kept, only what was heard.</span>
        </label>

        <p v-if="problem" class="wfb-field__error" role="alert">
          <Icon icon="lucide:circle-alert" aria-hidden="true" /><span>{{ problem.text }}</span>
          <button v-if="problem.step && hasNode(problem.step)" type="button" class="wfb-link-btn" @click="emit('focus-node', problem.step)">Show the step</button>
        </p>

        <div class="wft-acts">
          <button v-if="!busy" type="button" class="wfb-btn is-primary" :disabled="!canStart" @click="start">
            <Icon icon="lucide:flask-conical" aria-hidden="true" />{{ startLabel }}
          </button>
          <button v-else type="button" class="wfb-btn is-stop" :disabled="stopping" @click="stop()">
            <Icon :icon="stopping ? 'lucide:loader-circle' : 'lucide:square'" :class="{ 'wf-spin': stopping }" aria-hidden="true" />{{ stopping ? 'Stopping…' : 'Stop' }}
          </button>
          <button v-if="frames.length && !busy" type="button" class="wfb-btn" @click="clearResults">Clear</button>
        </div>
      </form>

      <section class="wft-results" aria-label="Test results">
        <p class="wf-sr" role="status" aria-live="polite" aria-atomic="true">{{ live }}</p>
        <p v-if="stateText" class="wft-state" aria-hidden="true">
          <Icon v-if="busy" icon="lucide:loader-circle" class="wf-spin" aria-hidden="true" />{{ stateText }}
        </p>
        <p v-if="!frames.length" class="wfb-console__empty">{{ busy ? 'Waiting for the first frame…' : 'Choose a photo, a video, your webcam or a camera, then press Start test. Each step\'s output shows here, frame by frame.' }}</p>

        <template v-else>
          <div class="wft-scrub" role="group" aria-label="Frames">
            <button type="button" class="wfb-icon-btn" :disabled="index <= 0" aria-label="Previous frame" @click="go(index - 1)"><Icon icon="lucide:chevron-left" aria-hidden="true" /></button>
            <input
              v-model.number="index" class="wft-range" type="range" min="0" :max="frames.length - 1" step="1"
              :aria-label="`Frame ${index + 1} of ${frames.length}`" :aria-valuetext="`Frame ${(current?.frame ?? 0) + 1}, at ${clockText(current?.t)}`"
              @input="follow = index === frames.length - 1"
            >
            <button type="button" class="wfb-icon-btn" :disabled="index >= frames.length - 1" aria-label="Next frame" @click="go(index + 1)"><Icon icon="lucide:chevron-right" aria-hidden="true" /></button>
            <span class="wft-scrub__at">Frame {{ (current?.frame ?? 0) + 1 }} at {{ clockText(current?.t) }} ({{ index + 1 }} of {{ frames.length }})</span>
            <button v-if="!follow && busy" type="button" class="wfb-btn is-small" @click="go(frames.length - 1)">Newest</button>
          </div>

          <p class="wft-summary" :class="{ 'is-failed': current?.error }">{{ frameSummary(current, titleOf) }}</p>

          <div class="wft-view">
            <figure v-if="mainPicture" class="wft-main">
              <img :src="mainPicture.picture" :width="mainPicture.width || undefined" :height="mainPicture.height || undefined" :alt="`The picture of ${titleOf(mainPicture.step)} on frame ${(current?.frame ?? 0) + 1}`">
              <figcaption>{{ titleOf(mainPicture.step) }}</figcaption>
            </figure>
            <div class="wft-steps">
              <section v-for="row in rows" :key="row.id" class="wft-step" :class="{ 'is-failed': row.failed }" :aria-labelledby="`wft-step-${row.id}`">
                <h4 :id="`wft-step-${row.id}`" class="wft-step__h">
                  <button type="button" class="wfb-link-btn" title="Show the step on the canvas" @click="emit('focus-node', row.id)">{{ row.title }}</button>
                  <span v-if="row.failed" class="wft-step__bad">failed</span>
                </h4>
                <dl v-if="row.values.length" class="wft-vals">
                  <div v-for="v in row.values" :key="v.key" class="wft-val" :class="`is-${v.kind}`">
                    <dt translate="no">{{ v.key }}</dt>
                    <dd>
                      <img v-if="v.kind === 'picture' && v.picture" :src="v.picture" :width="v.width || undefined" :height="v.height || undefined" loading="lazy" :alt="`${row.title}: ${v.key}`" class="wft-val__pic">
                      <details v-else-if="v.kind === 'json'"><summary>{{ v.summary }}</summary><pre translate="no">{{ v.text }}</pre></details>
                      <span v-else :class="{ 'is-muted': v.kind === 'empty' || v.kind === 'picture' }">{{ v.text }}</span>
                    </dd>
                  </div>
                </dl>
                <p v-else class="wfb-console__empty">{{ row.failed ? current?.error : 'No output.' }}</p>
              </section>
            </div>
          </div>

          <div v-if="test && test.annotated_video" class="wft-video">
            <p v-if="test.annotated_video.state === 'making'" class="wfb-console__empty" role="status">Making the drawn video…</p>
            <p v-else-if="test.annotated_video.state === 'failed'" class="wfb-console__error">The drawn video was not made{{ test.annotated_video.error ? `: ${test.annotated_video.error}` : '.' }}</p>
            <template v-else-if="test.annotated_video.state === 'ready'">
              <button v-if="!videoUrl" type="button" class="wfb-btn is-small" :disabled="videoLoading" @click="loadVideo"><Icon icon="lucide:film" aria-hidden="true" />{{ videoLoading ? 'Opening…' : 'Watch the drawn video' }}</button>
              <video v-else :src="videoUrl" controls playsinline class="wft-video__player" aria-label="The drawn video of the test" />
            </template>
          </div>
        </template>
      </section>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { Icon } from '@iconify/vue'
import defaultApi from '@/services/api'
import { cleanInputs, frameInputRows, inputFormValues, inputsPayload } from '@/utils/frameInputs'
import { cameraProblem, captureJpeg, videoInputs, webcamConstraints } from '@/utils/webcamDevices'
import { nodeTitle } from './wfNodeData'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)
import {
  FPS_CHOICES, NOT_RAISED, PHOTO_TYPES, POLL_MS, TEST_TABS, VIDEO_TYPES, clockText, costText, draftListens, fileKind,
  frameSummary, lastFrame, mergeFrames, previewError, stepRows, testActive, testStateText,
} from './frameTest'

const props = defineProps({
  graphId: { type: [String, Number], required: true },
  doc: { type: Object, required: true },
  api: { type: Object, default: () => defaultApi },
  canRun: { type: Boolean, default: true },
})
const emit = defineEmits(['focus-node'])

// Webcam frames carry their pictures inline (data: URLs): only the newest this many keep them, so a long session does
// not fill the browser's memory. Every frame's numbers and text stay.
const WEBCAM_PICTURES_KEPT = 60

const mode = ref('file')
const nodes = computed(() => props.doc.nodes.value || [])
const titleOf = (id) => {
  const n = nodes.value.find((x) => x.id === id)
  return n ? nodeTitle(n.type, n.data) : id
}
const hasNode = (id) => nodes.value.some((n) => n.id === id)

// ── Parameters: the trigger's Inputs ──
const inputs = computed(() => cleanInputs(frameInputRows(nodes.value)))
const values = reactive({})
const inputErrors = reactive({})
watch(inputs, (list) => {
  const first = inputFormValues(list)
  for (const k of Object.keys(values)) if (!(k in first)) delete values[k]
  for (const [k, v] of Object.entries(first)) if (!(k in values)) values[k] = v
}, { immediate: true, deep: true })
function readInputs() {
  for (const k of Object.keys(inputErrors)) delete inputErrors[k]
  const res = inputsPayload(inputs.value, values)
  if (!res.ok) { Object.assign(inputErrors, res.errors); return null }
  return res.inputs
}
const listens = computed(() => draftListens(nodes.value))
const listenConsent = ref(false)

// ── state ──
const busy = ref(false)          // a test runs (a photo is sent, a webcam session or a test stream is open)
const stopping = ref(false)
const problem = ref(null)        // { text, step }
const frames = ref([])
const index = ref(0)
const follow = ref(true)
const test = ref(null)           // a test stream's own row (video / stream)
const cost = reactive({ known: false, usd: 0 })
const live = ref('')
let run = 0                      // a newer start or a stop makes an older loop let go

const current = computed(() => frames.value[index.value] || null)
const rows = computed(() => stepRows(current.value, nodes.value, titleOf))
// The picture shown large: the Outputs step's, else the last a step made on this frame.
const mainPicture = computed(() => {
  const steps = current.value?.steps || {}
  const pictures = []
  for (const r of rows.value) for (const v of r.values) if (v.kind === 'picture' && v.picture) pictures.push({ ...v, step: r.id })
  const out = nodes.value.find((n) => n.type === 'output.frame' && steps[n.id])
  return pictures.find((p) => out && p.step === out.id) || pictures[pictures.length - 1] || null
})
const stateText = computed(() => {
  if (test.value) return testStateText(test.value)
  if (busy.value && mode.value === 'webcam') return camLive.value ? `Testing your webcam: ${frames.value.length} frame${frames.value.length === 1 ? '' : 's'} so far.` : 'Opening the camera…'
  if (busy.value) return 'Testing the photo…'
  return ''
})
const startLabel = computed(() => (mode.value === 'webcam' ? 'Start webcam test' : mode.value === 'file' && file.kind === 'photo' ? 'Test the photo' : 'Start test'))

function go(i) {
  index.value = Math.max(0, Math.min(frames.value.length - 1, i))
  follow.value = index.value === frames.value.length - 1
}
function addFrames(list) {
  frames.value = mergeFrames(frames.value, list)
  if (follow.value) index.value = frames.value.length - 1
  const newest = frames.value[frames.value.length - 1]
  if (newest) live.value = `Frame ${newest.frame + 1}: ${frameSummary(newest, titleOf)}`
}
function clearResults() {
  frames.value = []; index.value = 0; follow.value = true; test.value = null; videoUrl.value = ''
  cost.known = false; cost.usd = 0; problem.value = null; live.value = ''
}
function setMode(id) { if (!busy.value) { mode.value = id; problem.value = null } }
function onTabKey(e) {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
  e.preventDefault()
  const i = TEST_TABS.findIndex((t) => t.id === mode.value)
  setMode(TEST_TABS[(i + (e.key === 'ArrowRight' ? 1 : TEST_TABS.length - 1)) % TEST_TABS.length].id)
  nextTick(() => document.getElementById(`wft-tab-${mode.value}`)?.focus())
}
function fail(e) { problem.value = previewError(e, titleOf); live.value = problem.value.text }

/** The draft as it is on screen, or null with the step to fix named. */
function draft() {
  try { return props.doc.currentGraph() } catch (e) {
    problem.value = { text: e?.nodeId ? `${titleOf(e.nodeId)}: ${e.message}` : (e?.message || 'The draft cannot be read.'), step: e?.nodeId || '' }
    return null
  }
}

// ── File ──
const fileInput = ref(null)
const file = reactive({ value: null, kind: '', problem: '' })
const fps = ref(1)
function pickFile(e) {
  const f = e?.target?.files?.[0] || null
  const k = fileKind(f)
  Object.assign(file, { value: f, kind: k.kind, problem: f ? k.problem : '' })
  problem.value = f && k.problem ? { text: k.problem, step: '' } : null
}

const canStart = computed(() => {
  if (!props.canRun || busy.value) return false
  if (mode.value === 'file') return !!file.value && !!file.kind
  if (mode.value === 'webcam') return webcamSupported
  return !!source.value
})

async function start() {
  if (!canStart.value) return
  problem.value = null
  const given = readInputs()
  if (!given) { problem.value = { text: 'Fix the Parameters marked above.', step: '' }; return }
  const graph = draft()
  if (!graph) return
  const needsConsent = listens.value && (mode.value === 'stream' || (mode.value === 'file' && file.kind === 'video'))
  if (needsConsent && !listenConsent.value) { problem.value = { text: 'This draft listens (Sounds heard): tick that the people near the camera are told, or turn the step off.', step: '' }; return }
  clearResults()
  const mine = ++run
  if (mode.value === 'file' && file.kind === 'photo') return testPhoto(mine, graph, given)
  if (mode.value === 'webcam') return startWebcam(mine, graph, given)
  return startTestStream(mine, graph, given)
}

async function testPhoto(mine, graph, given) {
  busy.value = true
  try {
    const { data } = await props.api.previewWorkflowPhoto(props.graphId, { file: file.value, graph, inputs: given })
    if (mine !== run) return
    if (data?.frame) addFrames([data.frame])
    cost.known = true; cost.usd = Number(data?.cost_usd) || 0
  } catch (e) { if (mine === run) fail(e) } finally { if (mine === run) busy.value = false }
}

// ── Video and Stream: a test stream, read every POLL_MS ──
let pollTimer = null
async function startTestStream(mine, graph, given) {
  busy.value = true
  try {
    const opts = { graph, inputs: given, fps: fps.value, listenConsent: listens.value && listenConsent.value }
    const { data } = mode.value === 'file'
      ? await props.api.previewWorkflowVideo(props.graphId, { ...opts, file: file.value })
      : await props.api.previewWorkflowStream(props.graphId, { ...opts, source: source.value })
    if (mine !== run) { if (data?.test?.id) props.api.stopWorkflowPreviewTest(props.graphId, data.test.id).catch(() => {}); return }
    take(data)
    schedule(mine)
  } catch (e) { if (mine === run) { fail(e); busy.value = false } }
}
function take(data) {
  if (data?.test) test.value = data.test
  if (Array.isArray(data?.frames) && data.frames.length) addFrames(data.frames)
  if (data?.test && !testActive(data.test)) {
    busy.value = false
    live.value = testStateText(data.test)
  }
}
function schedule(mine) {
  clearTimeout(pollTimer)
  // After it ends, the drawn video may still be in the making: read until it is ready or failed.
  const making = test.value?.annotated_video?.state === 'making'
  if (!test.value || (!testActive(test.value) && !making)) return
  pollTimer = setTimeout(() => poll(mine), POLL_MS)
}
async function poll(mine) {
  if (mine !== run || !test.value) return
  try {
    const { data } = await props.api.getWorkflowPreviewTest(props.graphId, test.value.id, lastFrame(frames.value))
    if (mine !== run) return
    take(data)
  } catch (e) {
    if (mine !== run) return
    if (e?.response?.status === 404) { fail(e); busy.value = false; return }
    // A dropped read is tried again at the next beat.
  }
  schedule(mine)
}
const videoUrl = ref('')
const videoLoading = ref(false)
async function loadVideo() {
  if (!test.value) return
  videoLoading.value = true
  try { videoUrl.value = (await props.api.getWorkflowPreviewVideo(props.graphId, test.value.id)).data?.url || '' } catch (e) { fail(e) } finally { videoLoading.value = false }
}

// ── Stream: the cameras ──
const cameras = reactive({ rows: [], seconds: 120, loading: false, loaded: false, error: '' })
const source = ref('')
async function loadCameras() {
  if (cameras.loading) return
  cameras.loading = true; cameras.error = ''
  try {
    const { data } = await props.api.getWorkflowPreviewCameras(props.graphId)
    if (!Array.isArray(data?.cameras)) throw new Error('AADML sent the camera list in a shape this page does not read.')
    cameras.rows = data.cameras
    cameras.seconds = Number(data.seconds) || 120
    cameras.loaded = true
    if (!cameras.rows.some((c) => String(c.id) === source.value)) source.value = cameras.rows.length === 1 ? String(cameras.rows[0].id) : ''
  } catch (e) { cameras.error = previewError(e).text } finally { cameras.loading = false }
}
watch(mode, (m) => { if (m === 'stream' && !cameras.loaded) loadCameras(); if (m === 'webcam') listCameras() }, { immediate: true })

// ── Webcam ──
const webcamSupported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
const camVideo = ref(null)
const camLive = ref(false)
const devices = ref([])
const deviceId = ref('')
const session = reactive({ id: '', maxFps: 2, maxBytes: 2 * 1024 * 1024 })
let camStream = null
async function listCameras() {
  devices.value = await videoInputs()
  if (deviceId.value && !devices.value.some((d) => d.id === deviceId.value)) deviceId.value = ''
}
function releaseCamera() {
  if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null }
  if (camVideo.value) camVideo.value.srcObject = null
  camLive.value = false
}
async function startWebcam(mine, graph, given) {
  busy.value = true
  try {
    camStream = await navigator.mediaDevices.getUserMedia(webcamConstraints(deviceId.value, { width: 1280, height: 720, fps: 15 }))
  } catch (e) {
    if (mine === run) { busy.value = false; problem.value = { text: cameraProblem(e, 'Start webcam test'), step: '' } }
    return
  }
  if (mine !== run) { releaseCamera(); return }
  if (camVideo.value) { camVideo.value.srcObject = camStream; camVideo.value.play?.()?.catch?.(() => {}) }
  camLive.value = true
  listCameras()
  try {
    const { data } = await props.api.openWorkflowPreviewSession(props.graphId, { graph, inputs: given })
    if (mine !== run) { if (data?.session) props.api.closeWorkflowPreviewSession(props.graphId, data.session).catch(() => {}); return }
    Object.assign(session, { id: data.session, maxFps: Number(data.max_fps) || 2, maxBytes: Number(data.max_bytes) || 2 * 1024 * 1024 })
  } catch (e) {
    if (mine === run) { fail(e); releaseCamera(); busy.value = false }
    return
  }
  sendLoop(mine)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
async function sendLoop(mine) {
  const gap = 1000 / Math.max(1, Math.min(2, session.maxFps))
  while (mine === run && session.id) {
    const began = Date.now()
    const blob = camVideo.value ? await captureJpeg(camVideo.value, { maxBytes: session.maxBytes }) : null
    if (mine !== run) return
    if (blob) {
      try {
        const { data } = await props.api.sendWorkflowPreviewFrame(props.graphId, session.id, blob)
        if (mine !== run) return
        if (data?.frame) addWebcamFrame(data.frame)
        cost.known = true; cost.usd += Number(data?.cost_usd) || 0
      } catch (e) {
        if (mine !== run) return
        const status = e?.response?.status
        if (status !== 429) { fail(e); await stop({ quiet: true }); return }
      }
    }
    await wait(Math.max(0, gap - (Date.now() - began)) + 25)
  }
}
function addWebcamFrame(frame) {
  addFrames([frame])
  const cut = frames.value.length - WEBCAM_PICTURES_KEPT
  if (cut <= 0) return
  const old = frames.value[cut - 1]
  if (!old?.steps) return
  for (const out of Object.values(old.steps)) {
    if (out && typeof out === 'object') for (const v of Object.values(out)) if (v && v.kind === 'image') v.picture = ''
  }
}
watch(deviceId, async (id) => {
  if (!camLive.value || !camStream) return
  try {
    const next = await navigator.mediaDevices.getUserMedia(webcamConstraints(id, { width: 1280, height: 720, fps: 15 }))
    const old = camStream
    camStream = next
    if (camVideo.value) { camVideo.value.srcObject = next; camVideo.value.play?.()?.catch?.(() => {}) }
    old.getTracks().forEach((t) => t.stop())
  } catch (e) { problem.value = { text: cameraProblem(e, 'Start webcam test'), step: '' } }
})

// ── Stop: the session or the test stream ends, the camera is let go ──
async function stop({ quiet = false } = {}) {
  const was = { session: session.id, test: testActive(test.value) ? test.value.id : null }
  run += 1
  clearTimeout(pollTimer)
  stopping.value = !quiet
  session.id = ''
  releaseCamera()
  try {
    if (was.session) await props.api.closeWorkflowPreviewSession(props.graphId, was.session).catch(() => {})
    if (was.test) {
      const { data } = await props.api.stopWorkflowPreviewTest(props.graphId, was.test)
      if (data?.test) test.value = data.test
      if (Array.isArray(data?.frames)) addFrames(data.frames)
      const mine = run
      schedule(mine)
    }
  } catch (e) { if (!quiet) fail(e) } finally {
    stopping.value = false
    busy.value = false
    if (!quiet) live.value = 'Stopped.'
  }
}

// Leaving the tab, the console or the page stops the test: nothing keeps sending or reading unseen.
function onLeave() { if (busy.value) stop({ quiet: true }) }
onMounted(() => window.addEventListener('pagehide', onLeave))
onBeforeUnmount(() => { window.removeEventListener('pagehide', onLeave); onLeave(); clearTimeout(pollTimer); run += 1 })

defineExpose({ stop, start, setMode })
</script>

<style scoped>
.wft { display: flex; flex-direction: column; gap: 8px; min-height: 0; height: 100%; }
.wft-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.wft-tabs { display: flex; gap: 4px; }
.wft-tabs .wfb-tab { display: inline-flex; align-items: center; gap: 6px; }
.wft-note, .wft-cost { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--wf-muted); }
.wft-note { padding: 2px 8px; border-radius: 999px; background: var(--wf-warn-soft); color: var(--wf-warn-ink); }
.wft-cost strong { color: var(--wf-ink); font-variant-numeric: tabular-nums; }
.wft-body { display: grid; grid-template-columns: minmax(220px, 300px) minmax(0, 1fr); gap: 12px; min-height: 0; flex: 1; }
.wft-controls { display: flex; flex-direction: column; gap: 10px; min-width: 0; overflow: auto; padding-right: 4px; }
.wft-params { display: grid; gap: 8px; margin: 0; padding: 8px 10px; border: 1px solid var(--wf-line); border-radius: 8px; }
.wft-legend { padding: 0 4px; font-size: 12px; font-weight: 600; color: var(--wf-ink-soft); }
.wft-param { display: grid; gap: 4px; }
.wft-hint { font-weight: 400; color: var(--wf-muted); }
.wft-check { display: flex; align-items: flex-start; gap: 8px; font-size: 12.5px; line-height: 1.45; color: var(--wf-ink-soft); cursor: pointer; }
.wft-check input { width: 16px; height: 16px; margin-top: 1px; flex-shrink: 0; accent-color: var(--wf-accent); }
.wft-check:focus-within { outline: 2px solid var(--wf-focus); outline-offset: 2px; border-radius: 4px; }
.wft-consent { padding: 8px 10px; border: 1px solid var(--wf-line-2); border-radius: 8px; background: var(--wf-surface-soft); }
.wft-cam { position: relative; width: 100%; aspect-ratio: 16 / 9; border-radius: 8px; overflow: hidden; background: #0f172a; }
.wft-cam video { width: 100%; height: 100%; object-fit: contain; }
.wft-cam__off { position: absolute; inset: 0; display: grid; place-items: center; color: #cbd5e1; font-size: 22px; }
.wft-acts { display: flex; flex-wrap: wrap; gap: 8px; }
.wft-results { display: flex; flex-direction: column; gap: 8px; min-width: 0; overflow: auto; }
.wft-state { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 12px; color: var(--wf-ink-soft); }
.wft-scrub { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.wft-range { flex: 1 1 160px; min-width: 120px; accent-color: var(--wf-accent); }
.wft-range:focus-visible { outline: 2px solid var(--wf-focus); outline-offset: 2px; }
.wft-scrub__at { font-size: 12px; color: var(--wf-muted); font-variant-numeric: tabular-nums; }
.wft-summary { margin: 0; font-size: 12.5px; color: var(--wf-ink); }
.wft-summary.is-failed { color: var(--wf-danger-ink); }
.wft-view { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 12px; align-items: start; }
.wft-main { margin: 0; display: grid; gap: 4px; }
.wft-main img { width: 100%; height: auto; border-radius: 8px; border: 1px solid var(--wf-line); background: var(--wf-surface-soft); }
.wft-main figcaption { font-size: 11.5px; color: var(--wf-muted); }
.wft-steps { display: grid; gap: 8px; min-width: 0; }
.wft-step { padding: 8px 10px; border: 1px solid var(--wf-line); border-radius: 8px; background: var(--wf-surface); min-width: 0; }
.wft-step.is-failed { border-color: var(--wf-danger-line); background: var(--wf-danger-soft); }
.wft-step__h { display: flex; align-items: center; gap: 8px; margin: 0 0 6px; font-size: 12.5px; font-weight: 600; }
.wft-step__bad { font-size: 11px; font-weight: 550; color: var(--wf-danger-ink); }
.wft-vals { display: grid; gap: 4px; margin: 0; }
.wft-val { display: grid; grid-template-columns: minmax(70px, max-content) minmax(0, 1fr); gap: 8px; font-size: 12px; }
.wft-val dt { color: var(--wf-muted); font-family: var(--wf-font-mono, ui-monospace, monospace); overflow-wrap: anywhere; }
.wft-val dd { margin: 0; min-width: 0; color: var(--wf-ink); overflow-wrap: anywhere; }
.wft-val.is-number dd { font-variant-numeric: tabular-nums; }
.wft-val .is-muted { color: var(--wf-muted); }
.wft-val details summary { cursor: pointer; color: var(--wf-ink-soft); }
.wft-val details summary:focus-visible { outline: 2px solid var(--wf-focus); outline-offset: 1px; }
.wft-val pre { max-height: 220px; margin: 4px 0 0; padding: 6px 8px; overflow: auto; border-radius: 6px; background: var(--wf-surface-soft); font-size: 11.5px; white-space: pre-wrap; }
.wft-val__pic { display: block; max-width: 100%; height: auto; border-radius: 6px; border: 1px solid var(--wf-line); }
.wft-video__player { width: 100%; max-width: 640px; border-radius: 8px; background: #0f172a; }
@media (max-width: 900px) { .wft-body, .wft-view { grid-template-columns: minmax(0, 1fr); } }
@media (pointer: coarse) { .wft .wfb-btn, .wft .wfb-tab, .wft .wfb-input, .wft .wfb-icon-btn { min-height: 44px; } .wft .wfb-icon-btn { min-width: 44px; } }
@media (prefers-reduced-motion: reduce) { .wft .wf-spin { animation: none; } }
</style>
