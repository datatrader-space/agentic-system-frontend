<!--
  The Run panel of a frame workflow (ADM-1517, agentic-docs/WORKFLOW_BUILDER_LIVE_RUN_PANEL_PLAN.md Phase 3, D1-D8;
  contract WORKFLOW_BUILDER_LIVE_RUN_CONTRACT.md). A right-hand, resizable panel beside the canvas, like Roboflow's Run
  Workflow panel, and the builder's ONLY test surface (it replaced the console's Test tab, ADM-1448 Phase 4). It opens
  on Run, Ctrl/⌘+Enter and a step's "Test up to here" (which shows that step's results).

  It tests the DRAFT on screen on one of four sources:
    Photo   answered at once
    Video   a file from this computer, played as a real video; each answer carries its time in the video
    Webcam  this browser's camera; a JPEG is sent at the chosen rate, one at a time, and answered on the test's socket
    Camera  one of the workspace's cameras, played live (WebRTC, else HLS) with the test's answers on its socket
  The shared player (src/live/AnnotatedPlayer.vue) draws each frame's boxes, labels, scores, track ids and skeletons of
  the step chosen in "Show results of" (default: the last step that finds or tracks objects), with no Draw step; a step
  that makes a picture (a blur, a crop) can be shown instead. Under it, the JSON of the frame on the picture.

  A camera or the webcam runs at the server's live rates (2 to 30 frames a second, 5 pre-selected; the hourly cost is
  shown for each), at most 10 minutes (owner decision O1), with the cost so far and Stop. The picture size the models
  look at is chosen too (ADM-1531, 720p pre-selected); a rate or a size above what the chosen camera sends, or a size
  above the chosen video's own, is shown greyed out with the reason (src/live/streamChoices.js). The video watched is
  not changed: it plays as the camera sends it. Closing the panel, leaving the page or Stop ends the
  test (the server ends it too when its socket closes).

  Pause and draw: on the paused frame (a camera's exact frame comes from the server, held 15 minutes) the person draws
    Find objects like this  boxes become examples of the chosen Find objects like this step, found at once on the next
                            frames; "Save as a labelled photo" saves the frame and its boxes to a project, which the
                            workflow remembers (owner decision O2); nothing is saved without that button
    Zone / Line             points fill an In zone, Time in zone or Line counter step's settings: an unsaved draft change
  A test raises no event and writes nothing else; its model calls are charged to the person testing. Every request goes
  through src/services/api.js (X-Workspace-ID); the socket is built with socketUrl (runTestSocket.js).
-->
<template>
  <aside
    v-if="open" ref="root" class="wrp" :class="{ 'is-sheet': sheet }" :style="sheet ? null : { width: `${width}px` }"
    aria-labelledby="wrp-title" @keydown.esc="onEsc"
  >
    <div
      v-if="!sheet" class="wrp-grip" role="separator" aria-orientation="vertical" aria-label="Resize the Run panel"
      :aria-valuenow="width" :aria-valuemin="MIN_WIDTH" :aria-valuemax="maxWidth" tabindex="0"
      @pointerdown="startResize" @keydown="resizeKey"
    />
    <header class="wrp-head">
      <h2 id="wrp-title" class="wrp-title"><Icon icon="lucide:play" aria-hidden="true" />Run</h2>
      <span class="wrp-note" role="note"><Icon icon="lucide:bell-off" aria-hidden="true" />{{ NOT_RAISED }}</span>
      <span v-if="cost.known" class="wrp-cost" data-test="wrp-cost">Cost so far <strong>{{ costText(cost.usd) }}</strong></span>
      <button type="button" class="wfb-icon-btn" aria-label="Close the Run panel" title="Close" @click="close"><Icon icon="lucide:x" aria-hidden="true" /></button>
    </header>

    <div class="wrp-body" :class="{ 'has-media': !!media }">
      <p v-if="!canRun" class="wfb-console__empty">Only people who may run this workflow can test it.</p>

      <!-- The test's settings: open until a picture is shown, then folded to one line under the video (owner
           2026-12-16: the video first, like Roboflow's Run Workflow). -->
      <details class="wrp-setup" :open="setupOpen" @toggle="setupOpen = $event.target.open">
      <summary class="wrp-setup__sum" data-test="wrp-setup"><Icon icon="lucide:sliders-horizontal" aria-hidden="true" /><span>Test settings</span><small>{{ setupText }}</small></summary>
      <div class="wrp-setup__body">
      <!-- the source -->
      <div class="wrp-sources" role="radiogroup" aria-label="Test with">
        <button
          v-for="s in SOURCES" :id="`wrp-src-${s.id}`" :key="s.id" type="button" role="radio" class="wrp-source"
          :aria-checked="source === s.id ? 'true' : 'false'" :tabindex="source === s.id ? 0 : -1" :disabled="busy && source !== s.id"
          :data-test="`wrp-src-${s.id}`" @click="setSource(s.id)" @keydown="sourceKey"
        ><Icon :icon="s.icon" aria-hidden="true" />{{ s.label }}</button>
      </div>

      <form class="wrp-form" novalidate @submit.prevent="start">
        <div v-if="source === 'photo'" class="wfb-field">
          <label class="wfb-field__label" for="wrp-file">Photo</label>
          <input
            id="wrp-file" :key="source" class="wfb-input wfb-file" type="file" name="file" :disabled="busy || !canRun"
            :accept="PHOTO_TYPES.join(',')" aria-describedby="wrp-file-help" data-test="wrp-file" @change="pickFile"
          >
          <p id="wrp-file-help" class="wfb-field__help">A JPEG, PNG or WebP photo up to 2 MB, answered at once.</p>
        </div>

        <!-- A video (ADM-1556): from this computer, uploaded into the Asset Library first (in parts, up to 20 GB, and
             it survives a refresh), or one already in the Asset Library. The server reads it from storage. -->
        <template v-else-if="source === 'video'">
          <div class="wrp-modes" role="radiogroup" aria-label="Video from">
            <button
              v-for="w in VIDEO_FROM" :key="w.id" type="button" role="radio" class="wrp-mode" :aria-checked="videoFrom === w.id ? 'true' : 'false'"
              :disabled="busy" :data-test="`wrp-from-${w.id}`" @click="setVideoFrom(w.id)"
            ><Icon :icon="w.icon" aria-hidden="true" />{{ w.label }}</button>
          </div>
          <div v-if="videoFrom === 'computer'" class="wfb-field">
            <label class="wfb-field__label" for="wrp-file">Video</label>
            <input
              id="wrp-file" class="wfb-input wfb-file" type="file" name="file" :disabled="busy || !canRun"
              :accept="VIDEO_ACCEPT" aria-describedby="wrp-file-help" data-test="wrp-file" @change="pickFile"
            >
            <p id="wrp-file-help" class="wfb-field__help">An MP4, WebM or MOV video up to 20 GB. It is saved to your Asset Library as it uploads; you can test it when it has arrived.</p>
            <UploadQueue :kinds="['video']" />
          </div>
          <div v-else class="wfb-field">
            <label class="wfb-field__label" for="wrp-library-q">Video of your Asset Library</label>
            <input id="wrp-library-q" v-model="libraryQ" class="wfb-input" type="search" placeholder="Search by name…" autocomplete="off" :disabled="busy">
            <p v-if="library.error" class="wfb-field__error" role="alert"><Icon icon="lucide:circle-alert" aria-hidden="true" /><span>{{ library.error }}</span></p>
            <p v-else-if="library.loaded && !library.rows.length" class="wfb-console__empty">{{ libraryQ ? 'No video of your Asset Library has that name.' : 'Your Asset Library has no uploaded video yet. Upload one from this computer.' }}</p>
            <ul v-else class="wrp-lib" role="listbox" aria-label="Videos of your Asset Library" data-test="wrp-library">
              <li
                v-for="v in library.rows" :key="v.attachment_id" role="option" class="wrp-lib__row" :aria-selected="libraryFile?.attachment_id === v.attachment_id ? 'true' : 'false'"
                tabindex="0" @click="chooseLibrary(v)" @keydown.enter.prevent="chooseLibrary(v)" @keydown.space.prevent="chooseLibrary(v)"
              ><Icon icon="lucide:film" aria-hidden="true" /><span class="wrp-lib__name" :title="v.title">{{ v.title }}</span><small>{{ formatBytes(v.size_bytes) }}</small></li>
            </ul>
            <button v-if="library.more" type="button" class="wfb-btn is-small" :disabled="library.loading" @click="loadLibrary(true)">{{ library.loading ? 'Loading…' : 'Show more' }}</button>
          </div>
          <fieldset class="wrp-rates" :disabled="busy || !canRun">
            <legend class="wfb-field__label">How much of it</legend>
            <label class="wrp-check"><input v-model="whole" type="radio" name="whole" :value="false" data-test="wrp-minute"><span>The first 60 seconds, as a test you watch here</span></label>
            <label class="wrp-check"><input v-model="whole" type="radio" name="whole" :value="true" data-test="wrp-whole"><span>The whole video, in the background: it keeps running after you close this page. You see its price before it starts.</span></label>
          </fieldset>
        </template>

        <template v-else-if="source === 'webcam'">
          <p v-if="!webcamSupported" class="wfb-field__error" role="alert"><Icon icon="lucide:circle-alert" aria-hidden="true" /><span>This browser cannot open a camera here. Use a recent Chrome, Edge, Firefox or Safari over HTTPS.</span></p>
          <div class="wfb-field">
            <label class="wfb-field__label" for="wrp-device">Webcam</label>
            <select id="wrp-device" v-model="deviceId" class="wfb-input" name="device" :disabled="busy || !devices.length">
              <option value="">{{ devices.length ? 'The browser\'s choice' : 'No camera found yet' }}</option>
              <option v-for="d in devices" :key="d.id || d.label" :value="d.id">{{ d.label }}</option>
            </select>
          </div>
        </template>

        <template v-else>
          <p v-if="cameras.error" class="wfb-console__error" role="alert">{{ cameras.error }} <button type="button" class="wfb-btn is-small" @click="loadCameras">Try again</button></p>
          <p v-else-if="cameras.loading" class="wfb-console__empty" role="status">Loading the cameras…</p>
          <p v-else-if="cameras.loaded && !cameras.rows.length" class="wfb-console__empty">This workspace has no camera yet. Add one in Training Data, Cameras.</p>
          <div v-else-if="cameras.rows.length" class="wfb-field">
            <label class="wfb-field__label" for="wrp-camera">Camera</label>
            <select id="wrp-camera" v-model="cameraId" class="wfb-input" name="camera" :disabled="busy" data-test="wrp-camera">
              <option value="" disabled>Choose a camera…</option>
              <option v-for="c in cameras.rows" :key="c.id" :value="String(c.id)">{{ c.name }}{{ c.state && c.state !== 'ok' ? ` (${c.state})` : '' }}</option>
            </select>
          </div>
        </template>

        <fieldset v-if="source !== 'photo'" class="wrp-rates" :disabled="!canRun">
          <legend class="wfb-field__label">Frames a second</legend>
          <label v-for="f in rates" :key="f" class="wrp-rate" :class="{ 'is-on': rate === f, 'is-off': !!rateWhy(f) }" :title="rateWhy(f) || undefined" :data-test="`wrp-rate-${f}`">
            <input
              v-model.number="rate" type="radio" name="rate" :value="f" :disabled="(busy && !live) || !!rateWhy(f)"
              :aria-describedby="rateWhy(f) ? `wrp-rate-${f}-why` : undefined" @change="rateChanged"
            >
            <span class="wrp-rate__n">{{ f }}</span>
            <small v-if="rateWhy(f)" :id="`wrp-rate-${f}-why`" class="wf-sr">{{ rateWhy(f) }}</small>
            <small v-else-if="live && hourly(f)">{{ hourly(f) }}</small>
          </label>
          <p v-if="live" class="wfb-field__help">At most {{ Math.round(LIVE_MAX_SECONDS / 60) }} minutes. You can change the rate while it runs.</p>
        </fieldset>

        <fieldset v-if="source !== 'photo'" class="wrp-rates" :disabled="!canRun || busy">
          <legend class="wfb-field__label">Picture size the workflow looks at</legend>
          <label v-for="z in frameSizes" :key="z.value" class="wrp-rate" :class="{ 'is-on': frameSize === z.value, 'is-off': !!sizeWhy(z) }" :title="sizeWhy(z) || undefined" :data-test="`wrp-size-${z.value}`">
            <input
              v-model="frameSize" type="radio" name="frame_size" :value="z.value" :disabled="!!sizeWhy(z)"
              :aria-describedby="sizeWhy(z) ? `wrp-size-${z.value}-why` : undefined"
            >
            <span class="wrp-rate__n">{{ z.value }}</span>
            <small v-if="sizeWhy(z)" :id="`wrp-size-${z.value}-why`" class="wf-sr">{{ sizeWhy(z) }}</small>
            <small v-else>{{ z.width }}x{{ z.height }}</small>
          </label>
          <p class="wfb-field__help">The video you watch is not changed: it plays as the camera sends it.</p>
        </fieldset>

        <details v-if="inputs.length" class="wrp-params" :open="Object.keys(inputErrors).length > 0">
          <summary>Parameters ({{ inputs.length }})</summary>
          <fieldset class="wrp-params__set" :disabled="busy">
            <legend class="wf-sr">Parameters</legend>
            <div v-for="i in inputs" :key="i.name" class="wfb-field">
              <label v-if="i.type === 'boolean'" class="wrp-check">
                <input :id="`wrp-in-${i.name}`" v-model="values[i.name]" type="checkbox" :name="i.name">
                <span translate="no">{{ i.name }}</span>
              </label>
              <template v-else>
                <label class="wfb-field__label" :for="`wrp-in-${i.name}`"><span translate="no">{{ i.name }}</span><span v-if="i.type === 'list'" class="wrp-hint"> (comma separated)</span></label>
                <input
                  :id="`wrp-in-${i.name}`" v-model="values[i.name]" class="wfb-input" type="text" :name="i.name" autocomplete="off"
                  :inputmode="i.type === 'number' ? 'decimal' : undefined" :spellcheck="i.type === 'text' ? undefined : 'false'"
                  :aria-invalid="inputErrors[i.name] ? 'true' : undefined" :aria-describedby="inputErrors[i.name] ? `wrp-in-${i.name}-err` : undefined"
                >
              </template>
              <p v-if="inputErrors[i.name]" :id="`wrp-in-${i.name}-err`" class="wfb-field__error" role="alert"><Icon icon="lucide:circle-alert" aria-hidden="true" /><span>{{ inputErrors[i.name] }}</span></p>
            </div>
          </fieldset>
        </details>

        <label v-if="listens && (source === 'camera' || source === 'video')" class="wrp-check wrp-consent">
          <input v-model="listenConsent" type="checkbox" name="listen_consent" :disabled="busy">
          <span>The people near this camera are told that its sound is analysed. Nothing of the sound is kept, only what was heard.</span>
        </label>

      </form>
      </div>
      </details>

      <!-- Start or Stop, and what went wrong: always in reach, under the video once one shows. -->
      <div class="wrp-run">
      <p v-if="problem" class="wfb-field__error" role="alert" data-test="wrp-problem">
        <Icon icon="lucide:circle-alert" aria-hidden="true" /><span>{{ problem.text }}</span>
        <button v-if="problem.step && hasNode(problem.step)" type="button" class="wfb-link-btn" @click="emit('focus-node', problem.step)">Show the step</button>
      </p>

      <div class="wrp-acts">
        <button v-if="!busy" type="button" class="wfb-btn is-primary" :disabled="!canStart" data-test="wrp-start" @click="start">
          <Icon icon="lucide:flask-conical" aria-hidden="true" />{{ startLabel }}
        </button>
        <button v-else type="button" class="wfb-btn is-stop" :disabled="stopping" data-test="wrp-stop" @click="stop()">
          <Icon :icon="stopping ? 'lucide:loader-circle' : 'lucide:square'" :class="{ 'wf-spin': stopping }" aria-hidden="true" />{{ stopping ? 'Stopping…' : 'Stop' }}
        </button>
        <span v-if="busy && timeLeft" class="wrp-left" data-test="wrp-left">{{ timeLeft }}</span>
        <span class="wrp-state" aria-hidden="true">{{ stateText }}</span>
      </div>
      </div>

      <p class="wf-sr" role="status" aria-live="polite" aria-atomic="true">{{ said }}</p>

      <!-- the player -->
      <section class="wrp-view" aria-label="Test results">
        <div class="wrp-show">
          <label class="wfb-field__label" for="wrp-show">Show results of</label>
          <select id="wrp-show" v-model="shownStep" class="wfb-input" name="show" data-test="wrp-show">
            <option value="">The workflow's output</option>
            <optgroup v-if="finders.length" label="Steps that find or track">
              <option v-for="n in finders" :key="n.id" :value="n.id">{{ titleOf(n.id) }}</option>
            </optgroup>
            <optgroup v-if="painters.length" label="Pictures a step makes">
              <option v-for="n in painters" :key="n.id" :value="n.id">{{ titleOf(n.id) }}</option>
            </optgroup>
          </select>
        </div>

        <AnnotatedPlayer
          ref="player" :source="media" :token="liveToken" :timeline="timeline" :revision="revision" :fps="source === 'video' ? rate : 0" :waiting="source === 'video' && busy"
          :boxes="!shownPicture" :shapes-of="shapesOf" :square="true" :label="playerLabel" @frame="(f) => { shown = f }" @lost="liveLost"
        >
          <template #overlay>
            <img v-if="shownPicture" class="wrp-pic" :src="linkOf(shownPicture.picture)" :alt="`${titleOf(shownStep)} on this frame`" :width="shownPicture.width || undefined" :height="shownPicture.height || undefined">
            <div v-if="!media" class="wrp-empty" aria-hidden="true"><Icon icon="lucide:aperture" /><span>{{ emptyText }}</span></div>
            <div v-else-if="liveState === 'starting'" class="wrp-empty" role="status"><Icon icon="lucide:loader-circle" class="wf-spin" aria-hidden="true" /><span>{{ liveSaid || 'Connecting to the camera…' }}</span></div>
          </template>
          <template #actions>
            <button
              v-if="media" type="button" class="wrp-draw-btn" :disabled="pauseBusy || !!paused" aria-label="Pause and draw"
              title="Pause and draw: box an object or draw a zone on this frame" data-test="wrp-pause" @click="pauseAndDraw"
            ><Icon icon="lucide:pencil" aria-hidden="true" /></button>
          </template>
        </AnnotatedPlayer>
        <p class="wrp-summary" :class="{ 'is-failed': shown?.error }">{{ shown ? frameSummary(shown, titleOf, summaryObjectsOf) : '' }}</p>
        <p v-if="pauseError" class="wfb-field__error" role="alert"><Icon icon="lucide:circle-alert" aria-hidden="true" /><span>{{ pauseError }}</span></p>

        <!-- pause and draw -->
        <section v-if="paused" class="wrp-draw" aria-labelledby="wrp-draw-h" data-test="wrp-draw">
          <div class="wrp-draw__head">
            <h3 id="wrp-draw-h" class="wrp-draw__title">Draw on the paused frame</h3>
            <div class="wrp-modes" role="radiogroup" aria-label="Draw">
              <button
                v-for="m in DRAW_MODES" :key="m.id" type="button" role="radio" class="wrp-mode" :aria-checked="drawMode === m.id ? 'true' : 'false'"
                :data-test="`wrp-mode-${m.id}`" @click="drawMode = m.id"
              ><Icon :icon="m.icon" aria-hidden="true" />{{ m.label }}</button>
            </div>
          </div>

          <template v-if="drawMode === 'find'">
            <p v-if="source === 'photo'" class="wfb-field__help">Finding objects like a drawn one works on a video, the webcam or a camera. Draw a zone or a line on this photo instead.</p>
            <template v-else>
              <BoxDrawer v-model="drawn" :src="paused.url" alt="The paused test frame" />
              <div v-if="findSteps.length > 1" class="wfb-field">
                <label class="wfb-field__label" for="wrp-find-step">Add them to</label>
                <select id="wrp-find-step" v-model="findStep" class="wfb-input" name="find-step">
                  <option v-for="n in findSteps" :key="n.id" :value="n.id">{{ titleOf(n.id) }}</option>
                </select>
              </div>
              <p v-else-if="!findSteps.length" class="wfb-field__help">This draft has no "Find objects like this" step: add one to find objects like these on the next frames. You can still save the frame as a labelled photo.</p>

              <div class="wrp-project">
                <span v-if="photoProject.value" class="wrp-project__now">Labelled photos go to <strong>{{ photoProject.value.name }}</strong></span>
                <button v-if="photoProject.value && !photoProject.choosing" type="button" class="wfb-link-btn" @click="chooseProject">Change</button>
                <div v-if="photoProject.choosing || !photoProject.value" class="wfb-field wrp-project__pick">
                  <label class="wfb-field__label" for="wrp-project">Save labelled photos to</label>
                  <select id="wrp-project" v-model="projectPick" class="wfb-input" name="project" :disabled="projects.loading" data-test="wrp-project" @focus="loadProjects">
                    <option value="">{{ projects.loading ? 'Loading the projects…' : 'Choose a project…' }}</option>
                    <option v-for="p in projects.rows" :key="p.id" :value="p.id">{{ p.name }}</option>
                  </select>
                  <p v-if="projects.error" class="wfb-field__error" role="alert">{{ projects.error }}</p>
                  <p class="wfb-field__help">The workflow remembers it for the next time.</p>
                </div>
              </div>

              <div class="wrp-acts">
                <button type="button" class="wfb-btn is-primary" :disabled="!boxesReady || !findSteps.length || pauseBusy" data-test="wrp-find" @click="sendDrawing({ find: true })">
                  <Icon icon="lucide:scan-search" aria-hidden="true" />Find objects like this
                </button>
                <button type="button" class="wfb-btn" :disabled="!boxesReady || pauseBusy || (!photoProject.value && !projectPick)" data-test="wrp-save-photo" @click="sendDrawing({ savePhoto: true })">
                  <Icon icon="lucide:image-plus" aria-hidden="true" />Save as a labelled photo
                </button>
              </div>
            </template>
          </template>

          <template v-else>
            <p v-if="!shapeSteps.length" class="wfb-field__help">This draft has no {{ drawMode === 'line' ? 'Line counter' : drawMode === 'road' ? 'Speed and direction' : 'In zone or Time in zone' }} step. Add one, then draw its {{ drawMode === 'road' ? 'road area' : drawMode }} here.</p>
            <template v-else>
              <div v-if="shapeSteps.length > 1" class="wfb-field">
                <label class="wfb-field__label" for="wrp-shape-step">Step</label>
                <select id="wrp-shape-step" v-model="shapeStep" class="wfb-input" name="shape-step">
                  <option v-for="n in shapeSteps" :key="n.id" :value="n.id">{{ titleOf(n.id) }}</option>
                </select>
              </div>
              <p v-if="!canEdit" class="wfb-field__help">Only people who may edit this workflow can change its steps.</p>
              <FrameShapeEditor
                :key="`${drawMode}-${shapeStep}`" :kind="drawMode" :model-value="shapeValue" id-base="wrp-shape" :still="paused.url"
                :workspace="doc.meta?.workspace ?? null" :disabled="!canEdit" @update:model-value="setShape"
              />
              <!-- The road area's real size (ADM-1490): corner 1 to 2 across the road, corner 2 to 3 along it. -->
              <div v-if="drawMode === 'road'" class="wrp-road">
                <div class="wfb-field">
                  <label class="wfb-field__label" for="wrp-road-width">Road width (metres)</label>
                  <input
                    id="wrp-road-width" class="wfb-input" type="number" min="0.5" max="10000" step="0.1" inputmode="decimal" :disabled="!canEdit"
                    :value="roadSize('road_width')" data-test="wrp-road-width" @change="setRoadSize('road_width', $event.target.value)"
                  >
                  <p class="wfb-field__help">Corner 1 to corner 2, straight across the road. A lane is about 3.5 m.</p>
                </div>
                <div class="wfb-field">
                  <label class="wfb-field__label" for="wrp-road-length">Road length (metres)</label>
                  <input
                    id="wrp-road-length" class="wfb-input" type="number" min="0.5" max="10000" step="0.1" inputmode="decimal" :disabled="!canEdit"
                    :value="roadSize('road_length')" data-test="wrp-road-length" @change="setRoadSize('road_length', $event.target.value)"
                  >
                  <p class="wfb-field__help">Corner 2 to corner 3, along the road: count lane marks, or measure on a map.</p>
                </div>
              </div>
              <p class="wfb-field__help">The {{ drawMode === 'road' ? 'road area' : drawMode }} is a change of the draft, not saved until you save. Start the test again to run with it.</p>
            </template>
          </template>

          <div class="wrp-acts">
            <button type="button" class="wfb-btn" :disabled="pauseBusy" data-test="wrp-resume" @click="resume"><Icon icon="lucide:play" aria-hidden="true" />Back to the video</button>
          </div>
        </section>
      </section>

      <!-- Under Start/Stop and the settings once a video shows: the frame's JSON, the report, the analyses. -->
      <section class="wrp-after" aria-label="The frame and the report">
        <WfJsonView :frame="shown" :title-of="titleOf" :name="doc.name?.value || 'workflow'" />

        <!-- The report of the test's frames (ADM-1490): live while they arrive, final at the end. -->
        <WfRunReport
          v-if="source !== 'photo'" :timeline="timeline" :revision="revision" :nodes="nodes" :title-of="titleOf" :running="busy"
          :video-url="media?.kind === 'file' ? media.url : ''" :name="doc.name?.value || 'workflow'" @seek="showMoment"
        />

        <!-- Whole-video analyses (ADM-1556): they run on after the page closes; here when the person comes back. -->
        <section v-if="source === 'video' && analyses.rows.length" class="wrp-bg" aria-labelledby="wrp-bg-h" data-test="wrp-analyses">
          <h3 id="wrp-bg-h" class="wrp-draw__title">Whole-video analyses</h3>
          <ul class="wrp-bg__list">
            <li v-for="a in analyses.rows" :key="a.id" class="wrp-bg__row">
              <div class="wrp-bg__main">
                <strong :title="a.source">{{ a.source }}</strong>
                <small>{{ analysisText(a) }}</small>
                <div v-if="a.state === 'queued' || a.state === 'running'" class="wrp-bg__bar" role="progressbar" :aria-label="`${a.source} analysed`" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="analysisPercent(a)"><span :style="{ width: `${analysisPercent(a)}%` }" /></div>
              </div>
              <button type="button" class="wfb-btn is-small" :disabled="busy" @click="openAnalysis(a)">Show results</button>
              <button v-if="a.state === 'queued' || a.state === 'running'" type="button" class="wfb-btn is-small" @click="stopAnalysis(a)">Stop</button>
            </li>
          </ul>
        </section>

        <div v-if="test && test.annotated_video" class="wrp-video">
          <button v-if="!videoUrl" type="button" class="wfb-btn is-small" :disabled="videoLoading" @click="loadVideo"><Icon icon="lucide:film" aria-hidden="true" />{{ videoLoading ? 'Opening…' : 'Watch the drawn video' }}</button>
          <video v-else :src="videoUrl" controls playsinline class="wrp-video__player" aria-label="The drawn video of the test" />
        </div>
      </section>
    </div>
  </aside>
</template>

<script setup>
import { computed, markRaw, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import { Icon } from '@iconify/vue'
import defaultApi from '@/services/api'
import { cleanInputs, frameInputRows, inputFormValues, inputsPayload } from '@/utils/frameInputs'
import { cameraProblem, captureJpeg, videoInputs, webcamConstraints } from '@/utils/webcamDevices'
import AnnotatedPlayer from '@/live/AnnotatedPlayer.vue'
import BoxDrawer from '@/live/BoxDrawer.vue'
import { BoxTimeline } from '@/live/liveBoxes.js'
import { liveAnswer } from '@/live/whep.js'
import FrameShapeEditor from './settings/FrameShapeEditor.vue'
import WfJsonView from './WfJsonView.vue'
import WfRunReport from './WfRunReport.vue'
import { nodeTitle } from './wfNodeData'
import { openTestSocket } from './runTestSocket'
import { withLinkWorkspace } from '@/services/activeWorkspace'
import UploadQueue from '@/components/library/UploadQueue.vue'
import { VIDEO_ACCEPT, addFiles, formatBytes, onUploaded } from '@/services/libraryUploads'
import { confirm as confirmDialog } from '@/composables/useConfirm'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)
import {
  LIVE_DEFAULT_RATE, LIVE_MAX_SECONDS, RATE_WINDOW_MS, answeredRate, liveRateText, LIVE_RATES, NOT_RAISED, PHOTO_TYPES, SOURCES, VIDEO_RATES, costText,
  defaultShownStep, draftListens, endedText, fileKind, findLikeSteps, findingSteps, frameStepStates, frameSummary, hourlyText, isLiveSource,
  lineSteps, pictureSteps, previewError, speedSteps, stepObjects, stepPicture, testActive, testStateText, timeLeftText, timelineFrame,
  zoneSteps,
} from './runTest'
import { frameShapes, labelled, labelStep, shapePlan } from './runDrawing.js'
import {
  DEFAULT_FRAME_SIZE, VIDEO_DEFAULT_RATE, rateWhyNot, ratesOf, settleRate, settleSize, sizeOf, sizeWhyNot, sizesOf, videoShortSide,
} from '@/live/streamChoices.js'

const props = defineProps({
  open: { type: Boolean, default: false },
  graphId: { type: [String, Number], required: true },
  doc: { type: Object, required: true },
  api: { type: Object, default: () => defaultApi },
  canRun: { type: Boolean, default: true },
  canEdit: { type: Boolean, default: false },
  sheet: { type: Boolean, default: false },          // below 1024 px: the panel covers the canvas
  focusStep: { type: String, default: '' },          // "Test up to here": the step whose results are shown
})
const emit = defineEmits(['update:open', 'focus-node', 'edit-step', 'announce', 'frame-states'])

const DRAW_MODES = [
  { id: 'find', label: 'Find objects like this', icon: 'lucide:scan-search' },
  { id: 'zone', label: 'Zone', icon: 'lucide:pentagon' },
  { id: 'line', label: 'Line', icon: 'lucide:minus' },
  { id: 'road', label: 'Road for speed', icon: 'lucide:ruler' },
]
// A connector camera is started on its machine: its live video is asked for again every START_POLL_MS, at most
// START_MOST_MS (as Training Data's live view waits).
const START_POLL_MS = 3000
const START_MOST_MS = 6 * 60 * 1000
const AGAIN_MS = 2000
const AGAIN_MOST = 20

// ── size: resizable, remembered ──
const PREFS_KEY = 'wfb_run_panel_v1'
const MIN_WIDTH = 340
const maxWidth = computed(() => Math.max(MIN_WIDTH, Math.round((typeof window !== 'undefined' ? window.innerWidth : 1600) * 0.6)))
function readPrefs() { try { return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {} } catch { return {} } }
function writePrefs(patch) { try { localStorage.setItem(PREFS_KEY, JSON.stringify({ ...readPrefs(), ...patch })) } catch { /* private mode */ } }
const prefs = readPrefs()
const width = ref(Number.isFinite(prefs.width) ? prefs.width : 460)
const clampWidth = (w) => Math.max(MIN_WIDTH, Math.min(maxWidth.value, Math.round(w)))
watch(width, (w) => writePrefs({ width: w }))
function startResize(event) {
  if (event.button !== 0) return
  const startX = event.clientX
  const startW = width.value
  const move = (e) => { width.value = clampWidth(startW + (startX - e.clientX)) }
  const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}
function resizeKey(event) {
  const step = event.shiftKey ? 64 : 16
  if (event.key === 'ArrowLeft') { event.preventDefault(); width.value = clampWidth(width.value + step) }
  else if (event.key === 'ArrowRight') { event.preventDefault(); width.value = clampWidth(width.value - step) }
}

// ── the draft ──
const nodes = computed(() => props.doc.nodes.value || [])
const titleOf = (id) => {
  const n = nodes.value.find((x) => x.id === id)
  return n ? nodeTitle(n.type, n.data) : id
}
const hasNode = (id) => nodes.value.some((n) => n.id === id)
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
/** The draft as it is on screen, or null with the step to fix named. */
function draft() {
  try { return props.doc.currentGraph() } catch (e) {
    problem.value = { text: e?.nodeId ? `${titleOf(e.nodeId)}: ${e.message}` : (e?.message || 'The draft cannot be read.'), step: e?.nodeId || '' }
    return null
  }
}

// ── the source ──
const source = ref(SOURCES.some((s) => s.id === prefs.source) ? prefs.source : 'video')
const live = computed(() => isLiveSource(source.value))
// The rates and the sizes are the server's (GET preview/cameras/, ADM-1531); these lists only until it answers.
const choices = shallowRef(null)
const rates = computed(() => (live.value ? ratesOf(choices.value?.fps, LIVE_RATES) : ratesOf(choices.value?.video_fps, VIDEO_RATES)))
const defaultRate = computed(() => (live.value ? Number(choices.value?.default_fps) || LIVE_DEFAULT_RATE : Number(choices.value?.video_default_fps) || VIDEO_DEFAULT_RATE))
const rate = ref(live.value ? LIVE_DEFAULT_RATE : VIDEO_DEFAULT_RATE)
const frameSizes = computed(() => sizesOf(choices.value?.frame_sizes))
const defaultSize = computed(() => choices.value?.default_frame_size || DEFAULT_FRAME_SIZE)
const frameSize = ref(DEFAULT_FRAME_SIZE)
function setSource(id) {
  if (busy.value || source.value === id) return
  source.value = id
  writePrefs({ source: id })
  problem.value = null
  rate.value = defaultRate.value
  file.value = null
  libraryFile.value = null
  videoShort.value = null
  if (!busy.value) clearResults()
}
function sourceKey(e) {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
  e.preventDefault()
  const i = SOURCES.findIndex((s) => s.id === source.value)
  setSource(SOURCES[(i + (e.key === 'ArrowRight' ? 1 : SOURCES.length - 1)) % SOURCES.length].id)
  document.getElementById(`wrp-src-${source.value}`)?.focus()
}
const file = shallowRef(null)
// The chosen video's own short side, read in this browser: the sizes above it are greyed out (its rates are checked by
// the server, which says why).
const videoShort = ref(null)
let shortRead = 0
async function readVideoShort(f) {
  const mine = ++shortRead
  videoShort.value = null
  if (!f) return
  const short = await videoShortSide(f)
  if (mine === shortRead) videoShort.value = short
}
function pickFile(e) {
  const f = e?.target?.files?.[0] || null
  const k = fileKind(f)
  problem.value = null
  readVideoShort(null)
  if (f && k.problem) { file.value = null; problem.value = { text: k.problem, step: '' }; return }
  if (f && k.kind !== source.value) { file.value = null; problem.value = { text: source.value === 'photo' ? 'Choose a photo here, or pick Video for a video.' : 'Choose a video here, or pick Photo for a photo.', step: '' }; return }
  file.value = f
  if (k.kind === 'video') {
    readVideoShort(f)
    startUpload(f)
    if (e?.target) e.target.value = ''
  }
}

// ── a video: from this computer (uploaded into the Asset Library) or of the Asset Library (ADM-1556) ──
const VIDEO_FROM = [{ id: 'computer', label: 'From this computer', icon: 'lucide:upload' }, { id: 'library', label: 'From the Asset Library', icon: 'lucide:images' }]
const videoFrom = ref('computer')
const whole = ref(false)
// The Asset Library file the test reads: { attachment_id, title, url, size_bytes }.
const libraryFile = shallowRef(null)
let uploadKey = -1
async function startUpload(f) {
  libraryFile.value = null
  const [item] = await addFiles([f])
  uploadKey = item ? item.key : -1
  if (item?.state === 'failed') problem.value = { text: item.error, step: '' }
}
// The upload of this panel arrived (or one picked again after a refresh, while no video is chosen): it is the video.
const stopUploads = onUploaded((item) => {
  if (!item.file_row || item.kind !== 'video') return
  if (item.key !== uploadKey && libraryFile.value) return
  libraryFile.value = item.file_row
  said.value = `${item.name} is in your Asset Library. You can start the test.`
})
function setVideoFrom(id) {
  if (busy.value || videoFrom.value === id) return
  videoFrom.value = id
  libraryFile.value = null
  file.value = null
  readVideoShort(null)
  problem.value = null
  if (id === 'library' && !library.loaded) loadLibrary()
}
const library = reactive({ rows: [], page: 0, more: false, loading: false, loaded: false, error: '' })
const libraryQ = ref('')
let libraryAsk = 0
async function loadLibrary(more = false) {
  if (library.loading && more) return
  const mine = ++libraryAsk
  library.loading = true; library.error = ''
  const page = more ? library.page + 1 : 1
  try {
    const { data } = await props.api.listLibraryVideos({ page, q: libraryQ.value.trim() })
    if (mine !== libraryAsk) return
    const rows = Array.isArray(data?.items) ? data.items : []
    library.rows = more ? [...library.rows, ...rows] : rows
    library.page = page; library.more = !!data?.has_more; library.loaded = true
  } catch (e) { if (mine === libraryAsk) library.error = previewError(e).text } finally { if (mine === libraryAsk) library.loading = false }
}
let libraryTimer = null
watch(libraryQ, () => { clearTimeout(libraryTimer); libraryTimer = setTimeout(() => loadLibrary(), 300) })
function chooseLibrary(v) {
  if (busy.value) return
  libraryFile.value = v
  file.value = null
  readVideoShort(null)
  problem.value = null
}
// A Library file's address on this site (the sign-in cookie goes with it): its path only, and only under /media/.
function libraryPath(url) {
  try { const p = new URL(url, window.location.origin); return /^\/media\//.test(p.pathname) ? `${p.pathname}${p.search}` : '' } catch { return '' }
}

// The whole video: its price is asked and confirmed before it starts. The confirmed total, or null when not confirmed.
async function confirmWhole(graph) {
  const { data } = await props.api.quoteWorkflowVideo(props.graphId, { attachmentId: libraryFile.value.attachment_id, graph, fps: rate.value })
  const seconds = Math.round(Number(data.seconds) || 0)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.round((seconds % 3600) / 60)
  const length = hours ? `${hours} h ${minutes} min` : `${Math.max(1, minutes)} min`
  const ok = await confirmDialog({
    title: 'Analyse the whole video?',
    message: `${libraryFile.value.title} is ${length} long: about ${Math.ceil(Number(data.frames) || 0).toLocaleString()} frames at ${data.fps} a second. It costs up to $${data.total_usd}, charged as the frames are answered. It keeps running after you close this page; its results stay under Whole-video analyses.`,
    confirmText: `Start for up to $${data.total_usd}`,
    cancelText: 'Not now',
  })
  return ok ? data.total_usd : null
}

// The person's whole-video analyses of this workflow: they run on after the page closes.
const analyses = reactive({ rows: [] })
async function loadAnalyses() {
  try { const { data } = await props.api.listWorkflowPreviewTests(props.graphId); analyses.rows = Array.isArray(data?.tests) ? data.tests : [] } catch { /* shown again on the next load */ }
}
function analysisRunning(a) { return a.state === 'queued' || a.state === 'running' }
function analysisPercent(a) { return a.max_frames ? Math.min(100, Math.floor((Number(a.frames || 0) / a.max_frames) * 100)) : 0 }
function analysisText(a) {
  const of = `${Number(a.frames || 0).toLocaleString()} of ${Number(a.max_frames || 0).toLocaleString()} frames`
  const usd = Number.isFinite(Number(a.cost_usd)) ? `, $${Number(a.cost_usd).toFixed(2)}` : ''
  if (analysisRunning(a)) return `Running: ${of}${usd ? `${usd} so far` : ''}.`
  return `${endedText({ state: a.state, ended_because: a.ended_because, error: a.error, whole: true })} ${of}${usd}.`
}
async function openAnalysis(a) {
  if (busy.value) return
  clearResults()
  problem.value = null
  const mine = ++run
  try {
    const { data } = await props.api.getWorkflowPreviewTest(props.graphId, a.id)
    if (mine !== run) return
    // Its video's link comes with it: the Asset Library list may not be read yet, or hold it on a later page (live
    // 2026-12-16: "Show results" opened with no video).
    const row = library.rows.find((v) => v.attachment_id === data?.test?.attachment_id)
    const url = libraryPath(data?.test?.video_url || '') || (row ? libraryPath(row.url) : '')
    // It starts by itself (muted); while it still runs, the video waits for its results (AnnotatedPlayer ``waiting``).
    if (url) media.value = { kind: 'file', url, autoplay: true }
    take(data)
    if (showEnded(data?.test)) return
    busy.value = true
    listen(mine, a.id)
  } catch (e) { if (mine === run) fail(e) }
}
// A whole-video analysis watched here: its stored frames read again, so the report holds every frame so far (the socket
// carries only the new ones; a frame already here is replaced, never doubled).
async function rereadAnalysis() {
  const id = test.value?.id
  if (!props.open || !busy.value || !test.value?.whole || !id) return
  const mine = run
  try { const { data } = await props.api.getWorkflowPreviewTest(props.graphId, id); if (mine === run && busy.value) take(data) } catch { /* read again on the next tick */ }
}
// The report's "Seen at": the video shows that moment, paused.
function showMoment(at) {
  player.value?.pause?.()
  player.value?.seek?.(at)
}
async function stopAnalysis(a) {
  try { await props.api.stopWorkflowPreviewTest(props.graphId, a.id) } catch (e) { fail(e) }
  loadAnalyses()
}
let analysesTimer = null

// ── the cameras of the workspace ──
const cameras = reactive({ rows: [], loading: false, loaded: false, error: '' })
const cameraId = ref('')
async function loadCameras() {
  if (cameras.loading) return
  cameras.loading = true; cameras.error = ''
  try {
    const { data } = await props.api.getWorkflowPreviewCameras(props.graphId)
    if (!Array.isArray(data?.cameras)) throw new Error('AADML sent the camera list in a shape this page does not read.')
    cameras.rows = data.cameras
    cameras.loaded = true
    choices.value = data
    if (!busy.value) {
      if (!rates.value.includes(Number(rate.value))) rate.value = defaultRate.value
      if (!sizeOf(frameSize.value, frameSizes.value)) frameSize.value = defaultSize.value
    }
    if (!cameras.rows.some((c) => String(c.id) === cameraId.value)) cameraId.value = cameras.rows.length === 1 ? String(cameras.rows[0].id) : ''
  } catch (e) { cameras.error = previewError(e).text } finally { cameras.loading = false }
}

// What the chosen camera sends (measured; null while not), and the chosen video's own size: a rate or a size above it
// is greyed out with the reason, and a choice that became greyed moves to the largest allowed one not above the default.
const cameraSends = computed(() => (source.value === 'camera' ? cameras.rows.find((c) => String(c.id) === cameraId.value)?.sends || null : null))
const sizeSends = computed(() => (source.value === 'video' ? (videoShort.value ? { short: videoShort.value } : null) : cameraSends.value))
const rateWhy = (f) => rateWhyNot(f, cameraSends.value)
const sizeWhy = (z) => sizeWhyNot(z, sizeSends.value, source.value === 'video' ? 'This video' : 'This camera', frameSizes.value)
watch([cameraSends, sizeSends, rates, frameSizes], () => {
  if (busy.value) return
  rate.value = settleRate(rate.value, rates.value, cameraSends.value, defaultRate.value)
  frameSize.value = settleSize(frameSize.value, frameSizes.value, sizeSends.value, defaultSize.value)
})

// ── the webcam ──
const webcamSupported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
const devices = ref([])
const deviceId = ref('')
async function listDevices() {
  devices.value = await videoInputs()
  if (deviceId.value && !devices.value.some((d) => d.id === deviceId.value)) deviceId.value = ''
}
let camStream = null
function releaseCamera() {
  if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null }
}

// ── the hourly cost of each rate (the workflow's frame price) ──
const frameCost = shallowRef(null)
async function loadCost() {
  try { frameCost.value = (await props.api.getWorkflowFrameCost(props.graphId, LIVE_DEFAULT_RATE)).data || null } catch { frameCost.value = null }
}
const hourly = (f) => hourlyText(frameCost.value, f)

// ── what the test shows ──
const timeline = shallowRef(markRaw(new BoxTimeline({ keepSeconds: Infinity })))
const revision = ref(0)
const shown = shallowRef(null)
const media = shallowRef(null)
const liveToken = ref('')
const liveState = ref('')
const liveSaid = ref('')
const player = ref(null)
const finders = computed(() => findingSteps(nodes.value))
const painters = computed(() => pictureSteps(nodes.value))
const shownStep = ref('')
// The summary line counts what the drawn step found (empty for a step that makes a picture), as the boxes do.
const summaryObjectsOf = (f) => (shownIsPicture.value ? [] : (shownStep.value ? stepObjects(f, shownStep.value) : (f.objects || [])))
const shownIsPicture = computed(() => painters.value.some((n) => n.id === shownStep.value))
// A step's picture on the socket is an AADML path the browser fetches itself: it names the active workspace (ADM-1418).
const linkOf = (url) => (typeof url === 'string' && url.startsWith('/') ? withLinkWorkspace(url) : url)
const shownPicture = computed(() => (shownIsPicture.value ? stepPicture(shown.value, shownStep.value) : null))
watch(() => [finders.value.map((n) => n.id).join(), painters.value.map((n) => n.id).join()], () => {
  if (shownStep.value && !hasNode(shownStep.value)) shownStep.value = ''
  if (!shownStep.value) shownStep.value = defaultShownStep(nodes.value)
}, { immediate: true })
watch(() => props.focusStep, (id) => {
  if (id && (finders.value.some((n) => n.id === id) || painters.value.some((n) => n.id === id))) shownStep.value = id
}, { immediate: true })
// The boxes say what the workflow writes on them (owner 2026-12-16, "why box not showing speeds"): its Draw labels
// step's text on the objects it labels (or on the workflow's output); any other step's boxes keep "car #3 92%".
const drawLabels = computed(() => labelStep(nodes.value))
const shownObjectsOf = (id) => {
  if (shownIsPicture.value) return () => []
  const label = drawLabels.value
  const own = label && (id === label.source || !id) ? label : null
  return (f) => labelled(stepObjects(f, id), own, f)
}
// The workflow's zones and lines (its Draw zones and lines step) drawn on the video, each with its count on the frame.
const shapes = computed(() => shapePlan(nodes.value))
const shapesOf = computed(() => (shapes.value ? (f) => frameShapes(shapes.value, f) : null))
watch([shownStep, drawLabels], ([id]) => {
  timeline.value.setObjectsOf(shownObjectsOf(id))
  revision.value += 1
}, { immediate: true })

function newTimeline() {
  const t = markRaw(new BoxTimeline({ keepSeconds: source.value === 'video' || source.value === 'photo' ? Infinity : 30 }))
  t.setObjectsOf(shownObjectsOf(shownStep.value))
  timeline.value = t
  revision.value += 1
}
function addFrame(frame) {
  const entry = timelineFrame(frame, source.value)
  if (!entry) return
  timeline.value.add(entry)
  revision.value += 1
  if (Number.isFinite(Number(frame.cost_usd))) { cost.known = true; cost.usd = Math.max(cost.usd, Number(frame.cost_usd)) }
  // A frame means the test runs, and its count follows the frames that reach the page ("Testing: N frames so far"):
  // live 2026-12-10 it said "Waiting for the test to start…" while the frames played, then "Done: 0 frames".
  const seen = Number(frame.frame) + 1
  if (test.value && (test.value.state === 'queued' || seen > Number(test.value.frames || 0))) {
    test.value = { ...test.value,
                   state: test.value.state === 'queued' ? 'running' : test.value.state,
                   frames: Number.isFinite(seen) ? Math.max(seen, Number(test.value.frames || 0)) : test.value.frames }
  }
  said.value = `Frame ${Number(frame.frame) + 1}: ${frameSummary(frame, titleOf, summaryObjectsOf)}`
}

const emptyText = computed(() => {
  if (source.value === 'photo') return 'Choose a photo, then press Test the photo.'
  if (source.value === 'video') return 'Choose a video, then press Start test. It plays here with each frame\'s results.'
  if (source.value === 'webcam') return 'Press Start webcam test: your webcam plays here with its results.'
  return 'Choose a camera, then press Start test: it plays here live with its results.'
})
const setupOpen = ref(true)
watch(() => !!media.value, (has) => { setupOpen.value = !has })
const setupText = computed(() => {
  const named = SOURCES.find((x) => x.id === source.value)?.label || ''
  if (source.value === 'photo') return named
  return [named, `${rate.value} a second`, frameSize.value].filter(Boolean).join(', ')
})
const playerLabel = computed(() => ({ photo: 'The test photo', video: 'The test video', webcam: 'Your webcam', camera: 'The camera, live' }[source.value]))

// ── the test ──
const busy = ref(false)
const stopping = ref(false)
const problem = ref(null)
const said = ref('')
const test = ref(null)
const session = reactive({ id: '', fps: LIVE_DEFAULT_RATE, maxBytes: 2 * 1024 * 1024, maxSide: 0, shortSide: 0 })
// The canvas follows the frame on screen (ADM-1517, owner 2026-12-11): each step lit by its answer on that frame, and
// the wires flowing while a test runs. Nothing on screen, or the panel closed: the canvas goes back to the last run.
watch([shown, busy, () => props.open], ([frame, running, open]) => {
  emit('frame-states', open && frame
    ? { states: frameStepStates(frame, nodes.value.map((n) => n.id)), live: !!running }
    : null)
})
onBeforeUnmount(() => emit('frame-states', null))
const cost = reactive({ known: false, usd: 0 })
const answeredAt = ref([])          // when each live answer came (epoch ms), for the real rate
const endsAt = ref('')
const now = ref(Date.now())
let ticker = null
let closeSocket = null
let run = 0
const timeLeft = computed(() => (live.value && endsAt.value ? timeLeftText(endsAt.value, now.value) : ''))
const stateText = computed(() => {
  if (test.value) {
    // A camera test says its real rate too (live 2026-12-10: 5 a second chosen, about 2.2 answered, nothing said).
    const real = source.value === 'camera' && test.value.state === 'running' && busy.value
      ? liveRateText(answeredRate(answeredAt.value, now.value), rate.value) : ''
    return real ? `Testing: ${test.value.frames || 0} frames so far, ${real}.` : testStateText(test.value)
  }
  if (busy.value && source.value === 'webcam') {
    if (!session.id) return 'Opening the camera…'
    const real = liveRateText(answeredRate(answeredAt.value, now.value), rate.value)
    return real ? `Testing your webcam: ${real}.` : 'Testing your webcam…'
  }
  if (busy.value) return 'Testing the photo…'
  return ''
})
const startLabel = computed(() => (source.value === 'photo' ? 'Test the photo' : source.value === 'webcam' ? 'Start webcam test' : 'Start test'))
const canStart = computed(() => {
  if (!props.canRun || busy.value) return false
  if (source.value === 'photo') return !!file.value
  if (source.value === 'video') return !!libraryFile.value
  if (source.value === 'webcam') return webcamSupported
  return !!cameraId.value
})

let objectUrl = ''
function dropObjectUrl() { if (objectUrl) { try { URL.revokeObjectURL(objectUrl) } catch { /* gone */ } objectUrl = '' } }
function clearResults() {
  closePaused()
  newTimeline()
  shown.value = null; test.value = null; videoUrl.value = ''
  cost.known = false; cost.usd = 0; endsAt.value = ''
  media.value = null; dropObjectUrl()
}
function fail(e) { problem.value = previewError(e, titleOf); said.value = problem.value.text }

async function start() {
  if (!canStart.value) return
  problem.value = null
  const given = readInputs()
  if (!given) { problem.value = { text: 'Fix the Parameters marked above.', step: '' }; return }
  const graph = draft()
  if (!graph) return
  const needsConsent = listens.value && (source.value === 'camera' || source.value === 'video')
  if (needsConsent && !listenConsent.value) { problem.value = { text: 'This draft listens (Sounds heard): tick that the people near the camera are told, or turn the step off.', step: '' }; return }
  clearResults()
  const mine = ++run
  if (source.value === 'photo') return testPhoto(mine, graph, given)
  if (source.value === 'webcam') return startWebcam(mine, graph, given)
  return startTest(mine, graph, given)
}

async function testPhoto(mine, graph, given) {
  busy.value = true
  objectUrl = URL.createObjectURL(file.value)
  media.value = { kind: 'photo', url: objectUrl }
  try {
    const { data } = await props.api.previewWorkflowPhoto(props.graphId, { file: file.value, graph, inputs: given })
    if (mine !== run) return
    if (data?.frame) addFrame(data.frame)
    cost.known = true; cost.usd = Number(data?.cost_usd) || 0
  } catch (e) { if (mine === run) fail(e) } finally { if (mine === run) busy.value = false }
}

// ── Video and Camera: a test, its answers over its socket ──
async function startTest(mine, graph, given) {
  busy.value = true
  answeredAt.value = []
  try {
    const opts = { graph, inputs: given, fps: rate.value, frameSize: frameSize.value, listenConsent: listens.value && listenConsent.value }
    let confirmTotal = null
    if (source.value === 'video' && whole.value) {
      confirmTotal = await confirmWhole(graph)
      if (mine !== run) return
      if (confirmTotal == null) { busy.value = false; return }
    }
    if (source.value === 'video') {
      // The file on this computer plays from here; a file of the Asset Library from its address on this site.
      if (file.value) objectUrl = URL.createObjectURL(file.value)
      const url = objectUrl || libraryPath(libraryFile.value.url)
      // The video starts by itself with the test (muted) and waits for its results where it runs ahead of them.
      if (url) media.value = { kind: 'file', url, autoplay: true }
    }
    const { data } = source.value === 'video'
      ? await props.api.previewWorkflowVideo(props.graphId, { ...opts, attachmentId: libraryFile.value.attachment_id, whole: whole.value, confirmTotal })
      : await props.api.previewWorkflowStream(props.graphId, { ...opts, source: cameraId.value })
    if (mine !== run) { if (data?.test?.id && !data.test.whole) props.api.stopWorkflowPreviewTest(props.graphId, data.test.id).catch(() => {}); return }
    if (data?.test?.whole) loadAnalyses()
    take(data)
    endsAt.value = data?.test?.ends_at || ''
    if (showEnded(data?.test)) return
    listen(mine, data?.test?.id)
    if (source.value === 'camera') playCamera(mine, data?.test?.camera?.id || cameraId.value)
  } catch (e) { if (mine === run) { fail(e); finish() } }
}
function take(data) {
  if (data?.test) test.value = data.test
  for (const line of Array.isArray(data?.frames) ? data.frames : []) addFrame(line)
  if (Number.isFinite(Number(data?.cost_usd))) { cost.known = true; cost.usd = Math.max(cost.usd, Number(data.cost_usd)) }
}
function listen(mine, id) {
  closeSocket?.()
  closeSocket = openTestSocket(props.graphId, id, {
    onMessage: (body) => { if (mine === run) onSocket(mine, body) },
    onClose: async ({ reason }) => {
      if (mine !== run || !busy.value) return
      if (reason === 'refused') {
        problem.value = { text: 'You may no longer test this workflow in this workspace. The test ended.', step: '' }
        finish(); return
      }
      if (reason === 'ended') { finish(); return }
      // A test that ended before its socket joined (its model was offline, live 2026-12-10) is refused as gone: its own
      // ending is read once and said, never "the connection was lost".
      try {
        const { data } = await props.api.getWorkflowPreviewTest(props.graphId, id)
        if (mine !== run) return
        take(data)
        if (showEnded(data?.test)) return
      } catch { /* said below */ }
      if (mine !== run) return
      problem.value = { text: 'The connection to the test was lost, so the test ended. Start it again.', step: '' }
      finish()
    },
  })
  if (!closeSocket) { problem.value = { text: 'AADML named a test this page cannot open.', step: '' }; finish() }
}
/** A test the server already ended: its ending is said (a failure as the problem) and the panel stops. */
function showEnded(t) {
  if (!t || t.state === 'queued' || t.state === 'running') return false
  const body = { state: t.state, ended_because: t.ended_because, error: t.error, whole: t.whole }
  said.value = endedText(body)
  if (t.state === 'failed' || t.ended_because === 'balance') problem.value = { text: endedText(body), step: '' }
  finish({ keepMedia: source.value === 'video' })
  return true
}
async function onSocket(mine, body) {
  if (body.type === 'ready') {
    if (body.ends_at) endsAt.value = body.ends_at
    // Once, after the socket joined: the frames answered before it.
    if (test.value?.id) {
      try { const { data } = await props.api.getWorkflowPreviewTest(props.graphId, test.value.id); if (mine === run) take(data) } catch { /* the socket carries the next ones */ }
    }
    return
  }
  if (body.type === 'frame') {
    addFrame(body)
    // A camera's frames come only here (a webcam's answers are counted where they are sent, sendFrame).
    if (source.value === 'camera') { const at = Date.now(); answeredAt.value = [...answeredAt.value.filter((t) => at - t <= RATE_WINDOW_MS), at] }
    return
  }
  if (body.type === 'rate') { if (rates.value.includes(Number(body.fps))) rate.value = Number(body.fps); return }
  if (body.type === 'ended') {
    if (test.value) {
      // The server's count at the end: "Done: 0 frames" after a video whose frames were answered (live 2026-12-10).
      const frames = Number.isFinite(Number(body.frames)) ? Number(body.frames) : test.value.frames
      test.value = { ...test.value, state: body.state, ended_because: body.ended_because, error: body.error, frames }
    }
    if (Number.isFinite(Number(body.cost_usd))) { cost.known = true; cost.usd = Number(body.cost_usd) }
    const ending = { ...body, whole: body.whole ?? test.value?.whole }
    said.value = endedText(ending)
    if (body.state === 'failed' || body.ended_because === 'balance') problem.value = { text: endedText(ending), step: '' }
    finish({ keepMedia: source.value === 'video' })
  }
}

// The camera's live video (its existing live view, ADM-843): asked again until its machine sends it, the token renewed.
let renewTimer = null
let followJob = null
let liveAgains = 0
async function playCamera(mine, id) {
  liveState.value = 'starting'; liveSaid.value = ''
  const began = Date.now()
  let answer = null
  for (;;) {
    try { answer = liveAnswer((await props.api.getCameraLive(id, { job: followJob, again: !!answer })).data) } catch (e) {
      if (mine === run) { liveState.value = 'failed'; problem.value = { text: previewError(e).text, step: '' } }
      return
    }
    if (mine !== run) return
    if (!answer) { liveState.value = 'failed'; problem.value = { text: 'The camera\'s live video did not answer. The test still runs: its results show in the JSON.', step: '' }; return }
    followJob = answer.job || followJob
    if (answer.ready) break
    liveSaid.value = answer.said || 'Starting the camera on its machine…'
    if (Date.now() - began > START_MOST_MS) { liveState.value = 'failed'; problem.value = { text: 'The camera did not start sending its video within 6 minutes.', step: '' }; return }
    await new Promise((r) => { setTimeout(r, START_POLL_MS) })
    if (mine !== run) return
  }
  liveToken.value = answer.token
  liveState.value = ''
  media.value = { kind: 'live', whep: answer.whep, playlist: answer.playlist, token: answer.token, camera: id }
  renew(mine, id, answer.renewInMs)
}
function renew(mine, id, ms) {
  clearTimeout(renewTimer)
  renewTimer = setTimeout(async () => {
    try {
      const next = liveAnswer((await props.api.getCameraLive(id, { job: followJob, again: true })).data)
      if (mine !== run || !next) return
      liveToken.value = next.token
      renew(mine, id, next.renewInMs)
    } catch { if (mine === run) renew(mine, id, 15000) }
  }, ms)
}
function liveLost() {
  if (!busy.value || source.value !== 'camera' || !media.value) return
  if (liveAgains >= AGAIN_MOST) { problem.value = { text: 'The camera\'s live video stopped. The test still runs: its results show in the JSON.', step: '' }; return }
  liveAgains += 1
  const mine = run
  const id = media.value.camera
  media.value = null
  liveState.value = 'starting'; liveSaid.value = 'The connection to the camera was lost: connecting again…'
  setTimeout(() => { if (mine === run && busy.value) playCamera(mine, id) }, AGAIN_MS)
}

// ── Webcam: a session; JPEGs sent at the chosen rate, one at a time ──
async function startWebcam(mine, graph, given) {
  busy.value = true
  try {
    // The webcam is asked for the chosen picture size (it may send less); each frame is scaled to it before it is sent.
    const size = sizeOf(frameSize.value, frameSizes.value) || sizeOf(DEFAULT_FRAME_SIZE)
    camStream = await navigator.mediaDevices.getUserMedia(webcamConstraints(deviceId.value, { width: size.width, height: size.height, fps: rate.value > 15 ? 30 : 15 }))
  } catch (e) {
    if (mine === run) { busy.value = false; problem.value = { text: cameraProblem(e, 'Start webcam test'), step: '' } }
    return
  }
  if (mine !== run) { releaseCamera(); return }
  media.value = { kind: 'webcam', stream: camStream }
  listDevices()
  try {
    const { data } = await props.api.openWorkflowPreviewSession(props.graphId, { graph, inputs: given, fps: rate.value, frameSize: frameSize.value })
    if (mine !== run) { if (data?.session) props.api.closeWorkflowPreviewSession(props.graphId, data.session).catch(() => {}); return }
    // The session's picture size (ADM-1531): each frame is sent with its short side at most `short_side`.
    Object.assign(session, { id: data.session, fps: Number(data.fps) || rate.value, maxBytes: Number(data.max_bytes) || 2 * 1024 * 1024,
                             maxSide: Number(data.max_side) || 0, shortSide: Number(data.short_side) || 0 })
    endsAt.value = new Date(Date.now() + (Number(data.max_seconds) || LIVE_MAX_SECONDS) * 1000).toISOString()
  } catch (e) {
    if (mine === run) { fail(e); finish() }
    return
  }
  listen(mine, session.id)
  sendLoop(mine)
}
const wait = (ms) => new Promise((r) => { setTimeout(r, ms) })
let sendCount = 0
// Four frames on the way at most, still sent no faster than the chosen rate: the next ones upload while the last is
// answered (the server runs them in turn and skips one captured before a frame it answered). Live 2026-12-10: one at a
// time, 5 a second chosen and 0.45 answered; two on the way, 1.0 answered, as the upload from the person's PC took
// about 2 s a frame while the server answered in 0.5 s.
const IN_FLIGHT = 4
async function sendLoop(mine) {
  let onTheWay = 0
  answeredAt.value = []
  while (mine === run && session.id) {
    const began = Date.now()
    if (onTheWay < IN_FLIGHT) {
      const el = player.value?.video
      const sentAt = Date.now()
      const blob = el ? await captureJpeg(el, { maxBytes: session.maxBytes, side: session.maxSide || 1280, short: session.shortSide }) : null
      if (mine !== run) return
      if (blob) {
        sendCount += 1
        onTheWay += 1
        sendFrame(mine, blob, `f${sendCount}`, sentAt).finally(() => { onTheWay -= 1 })
      }
    }
    const gap = 1000 / Math.max(1, Math.min(30, rate.value))
    await wait(Math.max(0, gap - (Date.now() - began)) + 25)
  }
}
async function sendFrame(mine, blob, sendId, sentAt) {
  try {
    const { data } = await props.api.sendWorkflowPreviewFrame(props.graphId, session.id, blob, { sendId, sentAt })
    if (mine !== run || data?.skipped) return
    if (data?.frame) {
      addFrame(data.frame)
      const at = Date.now()
      answeredAt.value = [...answeredAt.value.filter((t) => at - t <= RATE_WINDOW_MS), at]
    }
    if (Number.isFinite(Number(data?.cost_usd))) { cost.known = true; cost.usd = Math.max(cost.usd, Number(data.cost_usd)) }
  } catch (e) {
    if (mine !== run) return
    const status = e?.response?.status
    if (status === 410) { said.value = 'The webcam test reached its time limit and ended.'; finish(); return }
    if (status !== 429) { fail(e); await stop({ quiet: true }) }
  }
}

// ── the rate while it runs ──
async function rateChanged() {
  if (!busy.value || !live.value) return
  try {
    if (source.value === 'webcam' && session.id) { await props.api.setWorkflowPreviewSessionRate(props.graphId, session.id, rate.value); session.fps = rate.value }
    else if (test.value?.id && testActive(test.value)) await props.api.setWorkflowPreviewRate(props.graphId, test.value.id, rate.value)
    said.value = `Now ${rate.value} frames a second.`
  } catch (e) { fail(e) }
}

// ── Stop: the test or the session ends, the camera is let go ──
function finish({ keepMedia = false } = {}) {
  run += 1
  closeSocket?.(); closeSocket = null
  clearTimeout(renewTimer); renewTimer = null
  session.id = ''
  releaseCamera()
  liveState.value = ''; liveAgains = 0; followJob = null
  if (!keepMedia && source.value !== 'video' && source.value !== 'photo') media.value = null
  busy.value = false
}
async function stop({ quiet = false } = {}) {
  const was = { session: session.id, test: testActive(test.value) ? test.value.id : null }
  stopping.value = !quiet
  finish({ keepMedia: true })
  try {
    if (was.session) await props.api.closeWorkflowPreviewSession(props.graphId, was.session).catch(() => {})
    if (was.test) {
      // The socket is closed already, which ends the test on the server too: a Stop that fails (a 502 while AADML
      // restarts, live 2026-12-10) no longer leaves "Testing: 92 frames so far…" on the panel.
      test.value = { ...test.value, state: 'cancelled', ended_because: 'stopped' }
      const { data } = await props.api.stopWorkflowPreviewTest(props.graphId, was.test)
      if (data?.test) test.value = data.test
      for (const line of Array.isArray(data?.frames) ? data.frames : []) addFrame(line)
      if (Number.isFinite(Number(data?.cost_usd))) { cost.known = true; cost.usd = Number(data.cost_usd) }
    }
  } catch (e) { if (!quiet) fail(e) } finally {
    stopping.value = false
    if (source.value !== 'video' && source.value !== 'photo') media.value = null
    if (!quiet) said.value = 'Stopped.'
  }
}

const videoUrl = ref('')
const videoLoading = ref(false)
async function loadVideo() {
  if (!test.value) return
  videoLoading.value = true
  try { videoUrl.value = (await props.api.getWorkflowPreviewVideo(props.graphId, test.value.id)).data?.url || '' } catch (e) { fail(e) } finally { videoLoading.value = false }
}

// ── pause and draw ──
const paused = shallowRef(null)      // { url, blob, wall } of the frame drawn on
const pauseBusy = ref(false)
const pauseError = ref('')
const drawMode = ref('find')
const drawn = ref([])
const boxesReady = computed(() => drawn.value.length > 0 && drawn.value.every((b) => String(b.name || '').trim()))
const findSteps = computed(() => findLikeSteps(nodes.value))
const findStep = ref('')
watch(findSteps, (list) => { if (!list.some((n) => n.id === findStep.value)) findStep.value = list[0]?.id || '' }, { immediate: true })
// The key of the shape a draw mode edits on its step: a zone, a line, or Speed and direction's road area.
const SHAPE_KEY = { zone: 'zone', line: 'line', road: 'road' }
const shapeSteps = computed(() => (drawMode.value === 'line' ? lineSteps(nodes.value) : drawMode.value === 'zone' ? zoneSteps(nodes.value) : drawMode.value === 'road' ? speedSteps(nodes.value) : []))
const shapeStep = ref('')
watch(shapeSteps, (list) => { if (!list.some((n) => n.id === shapeStep.value)) shapeStep.value = list[0]?.id || '' }, { immediate: true })
const shapeValue = computed(() => {
  const n = nodes.value.find((x) => x.id === shapeStep.value)
  return n?.data?.[SHAPE_KEY[drawMode.value]] || null
})
function setShape(value) {
  if (!props.canEdit || !shapeStep.value) return
  const key = SHAPE_KEY[drawMode.value]
  const what = key === 'road' ? 'road area' : key
  emit('edit-step', shapeStep.value, { [key]: value }, `Draw the ${what} of ${titleOf(shapeStep.value)} on the test frame`)
}
// The road area's real width and length, in metres, on its Speed and direction step.
function roadSize(key) {
  const v = nodes.value.find((x) => x.id === shapeStep.value)?.data?.[key]
  return v === null || v === undefined ? '' : v
}
function setRoadSize(key, raw) {
  if (!props.canEdit || !shapeStep.value) return
  const text = String(raw ?? '').trim()
  const n = Number(text)
  const value = text === '' ? null : Number.isFinite(n) ? n : null
  emit('edit-step', shapeStep.value, { [key]: value }, `Set the road ${key === 'road_width' ? 'width' : 'length'} of ${titleOf(shapeStep.value)}`)
}

function closePaused() {
  if (paused.value?.own) { try { URL.revokeObjectURL(paused.value.url) } catch { /* gone */ } }
  paused.value = null
  drawn.value = []
}
async function pauseAndDraw() {
  if (!media.value || pauseBusy.value) return
  pauseError.value = ''
  pauseBusy.value = true
  player.value?.pause()
  try {
    if (source.value === 'photo') {
      paused.value = { url: media.value.url, blob: file.value, own: false }
    } else if (source.value === 'camera') {
      if (!test.value?.id) throw new Error('Start the test first: the paused frame comes from it.')
      const at = player.value?.momentShown?.() ?? Date.now() / 1000
      const res = await props.api.getWorkflowPreviewFrame(props.graphId, test.value.id, at)
      const wall = Number(res?.headers?.['x-frame-wall'])
      paused.value = { url: URL.createObjectURL(res.data), blob: null, wall: Number.isFinite(wall) ? wall : at, own: true }
    } else {
      const blob = await player.value?.snapshot?.()
      if (!blob) throw new Error('This frame could not be read. Pause on another one.')
      paused.value = { url: URL.createObjectURL(blob), blob, own: true }
    }
    drawn.value = []
    if (drawMode.value === 'find' && source.value === 'photo') drawMode.value = zoneSteps(nodes.value).length ? 'zone' : 'line'
    said.value = 'Paused. Draw on the frame.'
  } catch (e) {
    pauseError.value = e?.response ? previewError(e, titleOf).text : (e?.message || 'That frame could not be read. Pause again.')
    player.value?.play()
  } finally { pauseBusy.value = false }
}
function resume() {
  closePaused()
  if (source.value !== 'photo') player.value?.play()
}
// Esc leaves the drawing (and only then is kept from the builder's own Esc).
function onEsc(event) { if (paused.value) { event.stopPropagation(); resume() } }

// "Save as a labelled photo": the workflow's remembered project, else the one picked here (owner decision O2).
const photoProject = reactive({ value: null, loaded: false, choosing: false })
const projects = reactive({ rows: [], loading: false, loaded: false, error: '' })
const projectPick = ref('')
async function loadPhotoProject() {
  try { photoProject.value = (await props.api.getWorkflowPhotoProject(props.graphId)).data?.project || null } catch { photoProject.value = null }
  photoProject.loaded = true
}
async function loadProjects() {
  if (projects.loading || projects.loaded) return
  projects.loading = true; projects.error = ''
  try {
    const rows = (await props.api.getTrainingProjects()).data?.projects
    projects.rows = (Array.isArray(rows) ? rows : []).filter((p) => p && p.family !== 'llm' && (!Array.isArray(p.rights) || p.rights.includes('upload')))
    projects.loaded = true
  } catch (e) { projects.error = previewError(e).text } finally { projects.loading = false }
}
function chooseProject() { photoProject.choosing = true; loadProjects() }

async function sendDrawing({ find = false, savePhoto = false }) {
  if (!paused.value || !boxesReady.value || pauseBusy.value) return
  pauseBusy.value = true; pauseError.value = ''
  const boxes = drawn.value.map((b) => ({ box: b.box, name: String(b.name).trim() }))
  const project = savePhoto ? (projectPick.value || photoProject.value?.id || '') : ''
  try {
    const where = source.value === 'webcam' ? { session: session.id } : { test: test.value?.id }
    if (!where.session && !where.test) throw new Error('The test has ended. Start it again to find objects or save a photo.')
    const body = source.value === 'camera' ? { ...where, at: paused.value.wall } : { ...where, file: paused.value.blob }
    const { data } = await props.api.drawOnWorkflowPreview(props.graphId, { ...body, boxes, find, savePhoto, step: find ? findStep.value : undefined, project: project || undefined })
    said.value = data?.said || (find ? 'Objects like these are found from the next frame.' : 'Saved as a labelled photo.')
    if (find && data?.find?.step) addExamples(data.find.step, data.find.examples)
    if (data?.photo?.project) { photoProject.value = data.photo.project; photoProject.choosing = false; projectPick.value = '' }
    emit('announce', said.value)
    resume()
  } catch (e) {
    if (e?.response?.data?.code === 'project_required') { photoProject.value = null; chooseProject(); pauseError.value = 'Choose the project the labelled photo is saved to.' }
    else pauseError.value = e?.response ? previewError(e, titleOf).text : (e?.message || 'The drawing was not sent.')
  } finally { pauseBusy.value = false }
}
// The step's examples in the draft gain the drawn ones (newest 10), an unsaved change, so a save keeps them.
function addExamples(stepId, examples) {
  if (!props.canEdit || !Array.isArray(examples) || !hasNode(stepId)) return
  const node = nodes.value.find((n) => n.id === stepId)
  const known = Array.isArray(node?.data?.examples) ? node.data.examples : []
  const idOf = (x) => x?.image?.id || JSON.stringify(x)
  const merged = [...known.filter((x) => !examples.some((y) => idOf(y) === idOf(x))), ...examples].slice(-10)
  emit('edit-step', stepId, { examples: merged }, `Add examples to ${titleOf(stepId)} from the test`)
}

// ── open, close and leave ──
function close() { emit('update:open', false) }
watch(() => props.open, (isOpen) => {
  if (isOpen) { onOpen(); return }
  leaveTest()
  closePaused()
})
watch(source, (s) => { if (props.open) onSource(s) })
function onSource(s) {
  // The cameras answer carries every source's rates and sizes too (a video's, the webcam's): read once.
  if (s !== 'photo' && !cameras.loaded) loadCameras()
  if (s === 'webcam') listDevices()
}
function onOpen() {
  onSource(source.value)
  loadAnalyses()
  if (!frameCost.value) loadCost()
  if (!photoProject.loaded) loadPhotoProject()
}
function onLeave() { leaveTest() }
// The page or the panel closes: a test ends, but a whole-video analysis runs on (ADM-1556): only its socket closes.
function leaveTest() {
  if (!busy.value) return
  if (test.value?.whole) finish({ keepMedia: true }); else stop({ quiet: true })
}
onMounted(() => {
  window.addEventListener('pagehide', onLeave)
  ticker = setInterval(() => { now.value = Date.now() }, 1000)
  // The whole-video analyses' progress, every 15 seconds while one runs and the panel is open.
  analysesTimer = setInterval(() => {
    if (props.open && source.value === 'video' && analyses.rows.some(analysisRunning)) loadAnalyses()
    rereadAnalysis()
  }, 15000)
  if (props.open) onOpen()
})
onBeforeUnmount(() => {
  window.removeEventListener('pagehide', onLeave)
  clearInterval(ticker)
  clearInterval(analysesTimer)
  clearTimeout(libraryTimer)
  stopUploads()
  onLeave()
  finish()
  closePaused()
  dropObjectUrl()
})

defineExpose({ start, stop, setSource })
</script>

<style scoped>
.wrp {
  position: relative; display: flex; flex-direction: column; flex-shrink: 0; min-width: 0; height: 100%;
  border-left: 1px solid var(--wf-line); background: var(--wf-surface); color: var(--wf-ink);
}
.wrp.is-sheet { position: absolute; inset: 0; z-index: 40; width: 100%; border-left: 0; }
.wrp-grip { position: absolute; top: 0; bottom: 0; left: -4px; width: 8px; cursor: col-resize; z-index: 2; touch-action: none; }
.wrp-grip:hover, .wrp-grip:focus-visible { background: color-mix(in srgb, var(--wf-accent) 35%, transparent); outline: none; }
.wrp-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 10px 12px; border-bottom: 1px solid var(--wf-line); }
.wrp-title { display: inline-flex; align-items: center; gap: 6px; margin: 0; font-size: 14px; font-weight: 650; }
.wrp-note { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 999px; background: var(--wf-warn-soft); color: var(--wf-warn-ink); font-size: 11.5px; }
.wrp-cost { margin-left: auto; font-size: 12px; color: var(--wf-ink-soft); }
.wrp-cost strong { color: var(--wf-ink); font-variant-numeric: tabular-nums; }
.wrp-head .wfb-icon-btn { margin-left: auto; }
.wrp-cost + .wfb-icon-btn { margin-left: 0; }
.wrp-body { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; display: grid; align-content: start; gap: 12px; padding: 12px; }
.wrp-sources { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; padding: 3px; border-radius: 8px; background: var(--wf-surface-soft); }
.wrp-source {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-height: 32px; padding: 4px 6px; border: 0; border-radius: 6px;
  background: transparent; color: var(--wf-ink-soft); font-size: 12.5px; font-weight: 550; transition: background-color .15s, color .15s;
}
.wrp-source:hover { background: var(--wf-hover); color: var(--wf-ink); }
.wrp-source[aria-checked='true'] { background: var(--wf-surface); color: var(--wf-accent-ink); box-shadow: 0 1px 2px var(--wf-shadow-tint); }
.wrp-form { display: grid; gap: 10px; }
.wrp-rates { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; border: 0; }
.wrp-rates legend { margin-bottom: 4px; }
.wrp-rate {
  position: relative; display: grid; gap: 1px; min-width: 64px; padding: 6px 10px; border: 1px solid var(--wf-line-2); border-radius: 8px; cursor: pointer;
  font-size: 12px; color: var(--wf-ink-soft); transition: border-color .15s, background-color .15s;
}
.wrp-rate input { position: absolute; opacity: 0; pointer-events: none; }
.wrp-rate:focus-within { outline: 2px solid var(--wf-focus); outline-offset: 2px; }
.wrp-rate.is-on { border-color: var(--wf-accent); background: var(--wf-accent-soft); color: var(--wf-accent-ink); }
.wrp-rate.is-off { cursor: not-allowed; border-style: dashed; background: var(--wf-surface-soft); color: var(--wf-muted); }
.wrp-rate__n { font-size: 14px; font-weight: 650; font-variant-numeric: tabular-nums; }
.wrp-rate small { font-size: 11px; color: var(--wf-ink-soft); }
.wrp-rates .wfb-field__help { flex-basis: 100%; margin: 0; }
.wrp-params summary { cursor: pointer; font-size: 12.5px; font-weight: 600; color: var(--wf-ink-soft); }
.wrp-params__set { display: grid; gap: 8px; margin: 8px 0 0; padding: 8px 10px; border: 1px solid var(--wf-line); border-radius: 8px; }
.wrp-hint { font-weight: 400; color: var(--wf-muted); }
.wrp-check { display: flex; align-items: flex-start; gap: 8px; font-size: 12.5px; line-height: 1.45; color: var(--wf-ink-soft); cursor: pointer; }
.wrp-check input { width: 16px; height: 16px; margin-top: 1px; flex-shrink: 0; accent-color: var(--wf-accent); }
.wrp-consent { padding: 8px 10px; border: 1px solid var(--wf-line-2); border-radius: 8px; background: var(--wf-surface-soft); }
.wrp-acts { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.wrp-road { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; }
.wrp-left { font-size: 12px; font-weight: 600; color: var(--wf-ink); font-variant-numeric: tabular-nums; }
.wrp-state { font-size: 12px; color: var(--wf-muted); }
.wrp-view, .wrp-after { display: grid; gap: 8px; min-width: 0; }
.wrp-show { display: flex; align-items: center; gap: 8px; }
.wrp-show .wfb-field__label { margin: 0; white-space: nowrap; }
.wrp-show select { flex: 1; min-width: 0; }
/* The video first once one shows (owner 2026-12-16), across the panel's whole width; Start or Stop under it; the
   settings folded to one line under that. */
.wrp-body.has-media .wrp-view { order: -3; }
.wrp-body.has-media .wrp-run { order: -2; }
.wrp-body.has-media .wrp-setup { order: -1; }
.wrp-view :deep(.ap) { margin-inline: -12px; }
.wrp-run { display: grid; gap: 8px; }
.wrp-setup { border: 1px solid var(--wf-line); border-radius: 8px; background: var(--wf-surface); }
.wrp-setup__sum {
  display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 10px; cursor: pointer; list-style: none;
  font-size: 13px; font-weight: 600; color: var(--wf-ink); border-radius: 8px;
}
.wrp-setup__sum::-webkit-details-marker { display: none; }
.wrp-setup__sum :deep(svg) { width: 16px; height: 16px; flex: none; color: var(--wf-ink-soft); }
.wrp-setup__sum small { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: right; font-weight: 400; color: var(--wf-ink-soft); }
.wrp-setup__sum::after { content: ''; flex: none; width: 7px; height: 7px; border-right: 2px solid var(--wf-ink-soft); border-bottom: 2px solid var(--wf-ink-soft); transform: rotate(45deg) translateY(-2px); transition: transform .15s; }
.wrp-setup[open] > .wrp-setup__sum::after { transform: rotate(225deg) translateY(-2px); }
.wrp-setup__sum:hover { background: var(--wf-hover); }
.wrp-setup__sum:focus-visible { outline: 2px solid var(--wf-accent); outline-offset: 2px; }
.wrp-setup__body { display: grid; gap: 12px; padding: 4px 10px 12px; }
@media (prefers-reduced-motion: reduce) { .wrp-setup__sum::after { transition: none; } }
.wrp-show select, .wrp-form select { background-color: var(--wf-surface); color: var(--wf-ink); }
.wrp-pic { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; background: #0d1320; }
.wrp-empty { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 8px; padding: 16px; text-align: center; color: #c7d0de; font-size: 12.5px; line-height: 1.5; }
.wrp-empty :deep(svg) { width: 24px; height: 24px; }
.wrp-draw-btn {
  display: inline-grid; place-items: center; min-width: 32px; min-height: 32px; padding: 0 6px; border: 0; border-radius: 6px;
  background: transparent; color: #e6ebf3; cursor: pointer; transition: background-color .15s;
}
.wrp-draw-btn :deep(svg) { width: 18px; height: 18px; }
.wrp-draw-btn:disabled { opacity: .45; cursor: default; }
@media (pointer: coarse) { .wrp-draw-btn { min-width: 44px; min-height: 44px; } }
.wrp-draw-btn:hover { background: #ffffff1f; }
.wrp-draw-btn:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
.wrp-summary { margin: 0; font-size: 12.5px; color: var(--wf-ink); min-height: 1.4em; }
.wrp-summary.is-failed { color: var(--wf-danger-ink); }
.wrp-draw { display: grid; gap: 10px; padding: 10px 12px; border: 1px solid var(--wf-accent-line); border-radius: 10px; background: var(--wf-surface); }
.wrp-draw__head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; justify-content: space-between; }
.wrp-draw__title { margin: 0; font-size: 13px; font-weight: 650; }
.wrp-modes { display: inline-flex; flex-wrap: wrap; gap: 4px; }
.wrp-mode {
  display: inline-flex; align-items: center; gap: 5px; min-height: 30px; padding: 3px 9px; border: 1px solid var(--wf-line-2); border-radius: 6px;
  background: var(--wf-surface); color: var(--wf-ink-soft); font-size: 12px;
}
.wrp-mode:hover { background: var(--wf-hover); }
.wrp-mode[aria-checked='true'] { border-color: var(--wf-accent); background: var(--wf-accent-soft); color: var(--wf-accent-ink); font-weight: 600; }
.wrp-project { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; font-size: 12.5px; }
.wrp-project__pick { flex-basis: 100%; }
.wrp-video__player { width: 100%; border-radius: 8px; background: #0f172a; }
.wrp-mode:focus-visible, .wrp-lib__row:focus-visible { outline: 2px solid var(--wf-accent); outline-offset: 1px; }
.wrp-lib { display: grid; gap: 2px; max-height: 220px; overflow-y: auto; margin: 4px 0 0; padding: 4px; list-style: none; border: 1px solid var(--wf-line-2); border-radius: 8px; background: var(--wf-surface); }
.wrp-lib__row {
  display: flex; align-items: center; gap: 8px; min-height: 34px; padding: 4px 8px; border-radius: 6px; cursor: pointer;
  font-size: 12.5px; color: var(--wf-ink);
}
.wrp-lib__row:hover { background: var(--wf-hover); }
.wrp-lib__row[aria-selected='true'] { background: var(--wf-accent-soft); color: var(--wf-accent-ink); font-weight: 600; }
.wrp-lib__row small { margin-left: auto; color: var(--wf-ink-soft); font-variant-numeric: tabular-nums; white-space: nowrap; }
.wrp-lib__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wrp-bg { display: grid; gap: 8px; padding: 10px 12px; border: 1px solid var(--wf-line-2); border-radius: 10px; background: var(--wf-surface); }
.wrp-bg__list { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.wrp-bg__row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
.wrp-bg__main { display: grid; gap: 3px; flex: 1 1 200px; min-width: 0; font-size: 12.5px; }
.wrp-bg__main strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.wrp-bg__main small { color: var(--wf-ink-soft); font-variant-numeric: tabular-nums; }
.wrp-bg__bar { height: 4px; border-radius: 2px; background: var(--wf-line-2); overflow: hidden; }
.wrp-bg__bar span { display: block; height: 100%; background: var(--wf-accent); transition: width .3s; }
@media (pointer: coarse) {
  .wrp .wfb-btn, .wrp .wfb-input, .wrp .wfb-icon-btn, .wrp-source, .wrp-mode, .wrp-draw-btn { min-height: 44px; }
  .wrp .wfb-icon-btn { min-width: 44px; }
  .wrp-grip { width: 16px; left: -8px; }
}
@media (prefers-reduced-motion: reduce) { .wrp .wf-spin { animation: none; } .wrp-source, .wrp-rate, .wrp-draw-btn, .wrp-bg__bar span { transition: none; } }
</style>
