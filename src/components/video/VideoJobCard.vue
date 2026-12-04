<template>
  <!-- One video job (plan section 4.3): the estimate with Generate / Decline, then honest phase labels while it
       renders (never an invented percentage), then the result or the reason it failed. -->
  <article class="vjc" :class="'is-' + job.state" :data-test="'video-job-' + job.state">
    <header class="vjc-head">
      <span class="vjc-op">{{ opLabel }}</span>
      <span class="vjc-model" v-if="job.model_name || job.model">{{ job.model_name || job.model }}</span>
      <span class="vjc-state" :class="stateClass">{{ stateLabel }}</span>
    </header>

    <!-- The prompt: two lines, the rest behind "Show prompt" (owner, 2026-12-01: a long prompt made the card take the
         whole chat). -->
    <div v-if="prompt" class="vjc-prompt-wrap">
      <p :id="promptId" class="vjc-prompt" :class="{ 'is-open': promptOpen || !longPrompt }" data-test="job-prompt">{{ prompt }}</p>
      <button v-if="longPrompt" type="button" class="vjc-link" data-test="job-prompt-toggle"
              :aria-expanded="String(promptOpen)" :aria-controls="promptId" @click="promptOpen = !promptOpen">
        {{ promptOpen ? 'Hide prompt' : 'Show prompt' }}</button>
    </div>
    <p class="vjc-config">{{ configLine }}</p>
    <!-- Where a job with no chat came from (a Studio page, an MCP client, the API, ...; ADM-1247). -->
    <p v-if="!job.conversation_id && job.origin && job.origin.label" class="vjc-origin" data-test="video-job-origin">{{ job.origin.label }}</p>

    <!-- Estimate -->
    <template v-if="job.state === 'awaiting_authorization'">
      <div v-if="adjustments.length" class="vjc-adj" role="group" aria-label="Changes the model needs">
        <p class="vjc-adj-title">This model needs a few changes:</p>
        <ul>
          <li v-for="a in adjustments" :key="a.field">
            <strong>{{ fieldLabel(a.field) }}</strong>: {{ a.requested }} → {{ a.proposed }}
            <span class="vjc-why">({{ a.reason }})</span>
          </li>
        </ul>
      </div>
      <p class="vjc-price" v-if="job.quote">
        <!-- The person pays what it costs, never more than the most shown, nothing for a failure (owner, 2026-11-11). -->
        <template v-if="job.quote.pricing_status === 'unknown'">The provider publishes no price for this request. {{ priceRule(job.quote.max_usd) }}</template>
        <template v-else><strong>{{ priceAmount({ status: job.quote.pricing_status, estimate: job.quote.estimate_usd, most: job.quote.max_usd }) }}</strong>. {{ priceRule(job.quote.max_usd) }}</template>
      </p>
      <!-- An estimate holds for a short time so the price stays current; the server refuses an expired one,
           so the card says so instead of offering a Generate that can only fail. -->
      <p v-if="heldUntil" class="vjc-note" data-test="video-estimate-held">Price held until {{ heldUntil }}</p>
      <template v-if="expired">
        <p class="vjc-warn" data-test="video-estimate-expired">This estimate has expired. Get a new one to see the current price.</p>
        <div class="vjc-actions">
          <button type="button" class="vjc-btn primary" data-test="video-reestimate" :disabled="pending" @click="reestimate">Get a new estimate</button>
        </div>
      </template>
      <div v-else-if="allows('start') || allows('decline')" class="vjc-actions">
        <button v-if="allows('start')" type="button" class="vjc-btn primary" data-test="video-generate" :disabled="pending" @click="go">
          {{ adjustments.length ? 'Accept changes and generate' : 'Generate' }}
        </button>
        <button v-if="allows('decline')" type="button" class="vjc-btn" data-test="video-decline" :disabled="pending" @click="decline">Decline</button>
      </div>
    </template>

    <!-- In flight -->
    <template v-else-if="!terminal">
      <p class="vjc-phase">{{ job.phase || 'Working' }}<span v-if="elapsed"> · {{ elapsed }}</span></p>
      <!-- After "Stop waiting" the render goes on at the provider: said in full, not only that the result is kept. -->
      <p v-if="job.stopped_waiting" class="vjc-note" data-test="video-job-stopped">{{ STOPPED_WAITING }}</p>
      <p v-if="job.state === 'provider_status_unknown'" class="vjc-warn">
        The provider is not answering about this render right now. It is still tracked; nothing is lost.
      </p>
      <div class="vjc-actions" v-if="allows('stop')">
        <button type="button" class="vjc-btn" data-test="video-stop" :disabled="pending" @click="act('stop')">Stop waiting</button>
      </div>
    </template>

    <!-- Done -->
    <template v-else-if="job.state === 'ready' && job.output">
      <!-- Shown by what the file IS (output.media_type from the jobs API): a frame job's PNG is a picture although the
           job works on a video, a caption job's WebVTT file is a link (live 2026-11-17). -->
      <video v-if="outputKind === 'video'" class="vjc-video" :src="job.output.url" :poster="poster || undefined"
             controls preload="none" playsinline></video>
      <audio v-else-if="outputKind === 'audio'" class="vjc-audio" :src="job.output.url" controls preload="metadata" />
      <MediaThumb v-else-if="outputKind === 'image'" eager class="vjc-video" :item="{ ...job.output, media_type: 'image' }" :src="job.output.url" :alt="job.operation === 'frame' ? 'Saved frame' : (job.effective_config && job.effective_config.prompt) || 'The result'" />
      <a v-else :href="job.output.url" target="_blank" rel="noopener noreferrer">Open the {{ fileWord }}</a>
      <!-- A clip shorter than the length asked, or an edit whose result is not the length it was predicted to be
           (ADM-1291): said in words from the server (output.length_note), never hidden behind a plain "Ready". -->
      <p v-if="lengthNote" class="vjc-warn" role="status" data-test="video-job-length-note">{{ lengthNote }}</p>
      <!-- The other pictures of the same request (extra_outputs), beside the first one. -->
      <ul v-if="extras.length" class="vjc-extras" :aria-label="`${extras.length} more result${extras.length > 1 ? 's' : ''}`" data-test="video-job-extras">
        <li v-for="(x, i) in extras" :key="x.attachment_id">
          <button v-if="inStudio" type="button" class="vjc-extra" :aria-label="`Open result ${i + 2}`" @click="emit('open', i + 1)">
            <MediaThumb eager :item="{ ...x, media_type: kindOf(x) }" :src="x.url" alt="" /></button>
          <a v-else class="vjc-extra" :href="x.url" target="_blank" rel="noopener noreferrer" :aria-label="`Open result ${i + 2}`">
            <MediaThumb eager :item="{ ...x, media_type: kindOf(x) }" :src="x.url" alt="" /></a>
        </li>
      </ul>
      <div class="vjc-actions">
        <!-- Every finished result opens in the Studio's preview (an image or a sound too, ADM-1247); outside the Studio a
             video still offers to open it there. -->
        <button v-if="inStudio || outputKind === 'video'" type="button" class="vjc-btn primary" @click="openPanel">{{ inStudio ? 'View result' : 'Open in Video Studio' }}</button>
        <span v-if="job.actual_cost_usd" class="vjc-cost">Cost ${{ money(job.actual_cost_usd) }}</span>
      </div>
    </template>
    <template v-else-if="job.state === 'failed'">
      <p class="vjc-err" role="alert">{{ (job.error && job.error.message) || 'The job failed.' }}</p>
      <div class="vjc-actions"><button type="button" class="vjc-btn" @click="video.dismiss(job.job_id)">Dismiss</button></div>
    </template>
    <template v-else>
      <!-- A card the agent replaced with a newer one for the same clip (ADM-1469), told apart from one the person declined. -->
      <p v-if="replaced" class="vjc-note" data-test="video-job-replaced">Replaced by a newer estimate for the same clip: use that card.</p>
      <div class="vjc-actions"><button type="button" class="vjc-btn" @click="video.dismiss(job.job_id)">Dismiss</button></div>
    </template>
    <div v-if="otherActions.length" class="vjc-actions" data-test="video-job-other-actions">
      <button v-for="a in otherActions" :key="a" type="button" class="vjc-btn" :disabled="pending" @click="act(a)">{{ actionLabel(a) }}</button>
    </div>
  </article>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import MediaThumb from '../common/MediaThumb.vue'
import { jobOutputKind, thumbnailFor } from '../../utils/mediaThumb'
import { priceAmount, priceRule } from '../../utils/studioPrice'
import { useRouter } from 'vue-router'
import { STOPPED_WAITING, useVideoStore } from '../../stores/useVideoStore'
import { studioPath } from '../../services/studioPaths'

const props = defineProps({ job: { type: Object, required: true }, inStudio: { type: Boolean, default: false } })
const emit = defineEmits(['open'])
const video = useVideoStore()
const router = useRouter()
const pending = ref(false)
// The prompt shows two lines; a longer one opens with "Show prompt".
const promptId = useId()
const promptOpen = ref(false)
const prompt = computed(() => String((props.job.effective_config && props.job.effective_config.prompt) || '').trim())
const longPrompt = computed(() => prompt.value.length > 160 || prompt.value.split(/\r?\n/).length > 2)

const OPS = { generate: 'New clip', change: 'Video change', extend: 'Continue clip', trim: 'Trim', split: 'Split',
              join: 'Join', retime: 'Speed', crop: 'Reframe', overlay: 'Overlay', caption: 'Captions',
              audio: 'Sound', frame: 'Save frame', export: 'Export',
              // Media jobs (media_ops.OPERATIONS) share this card.
              speech: 'Speech', sound: 'Sound effect', sfx: 'Sound effect', music: 'Music', voice_change: 'Voice change',
              transcribe: 'Transcript', image: 'Image', edit_image: 'Image edit', upscale: 'Upscale', lipsync: 'Lip-sync',
              motion: 'Motion transfer', avatar: 'Talking avatar', train: 'Identity training', segment: 'Area selection' }
// An operation this list does not name yet is titled by what the job makes, never as a video by default.
const KINDS = { video: 'Video', image: 'Image', audio: 'Audio', text: 'Transcript', training: 'Identity training' }
const STATES = { awaiting_authorization: 'Estimate', queued: 'Queued', submitting: 'Sending', running: 'Rendering',
                 ingesting: 'Saving', ready: 'Ready', failed: 'Failed', cancelled: 'Cancelled',
                 provider_status_unknown: 'Checking' }
const opLabel = computed(() => OPS[props.job.operation] || KINDS[props.job.modality] || 'Video')
const replaced = computed(() => props.job.state === 'cancelled' && props.job.phase === 'Replaced')
const stateLabel = computed(() => (replaced.value ? 'Replaced' : (STATES[props.job.state] || props.job.state)))
const terminal = computed(() => ['ready', 'failed', 'cancelled'].includes(props.job.state))
// What the person may do is the server's call (job.allowed_actions): no list, no buttons.
const allowed = computed(() => (Array.isArray(props.job.allowed_actions) ? props.job.allowed_actions : []))
const allows = (action) => allowed.value.includes(action)
const KNOWN = ['start', 'decline', 'stop', 'reestimate']
const otherActions = computed(() => allowed.value.filter((a) => !KNOWN.includes(a) && /^[a-z][a-z_]{0,31}$/.test(a)))
const actionLabel = (a) => { const t = a.replace(/_/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1) }
const extras = computed(() => (props.job.state === 'ready' && Array.isArray(props.job.extra_outputs)
  ? props.job.extra_outputs.filter((x) => x && x.attachment_id && x.url) : []))
// What each result file is, read from the file's own media type (ADM-1161), never from the operation name.
const outputKind = computed(() => jobOutputKind(props.job))
// The video's small picture, loaded before it is shown. A job that has just finished may not have one yet (the
// Library makes it a moment later), and a <video> never asks for its poster again: the card showed an empty box
// (live, 2026-11-20). So it is asked for again, a few times, further apart each time.
const posterUrl = computed(() => (outputKind.value === 'video' && props.job.output
  ? thumbnailFor({ ...props.job.output, media_type: 'video' }) : null))
const poster = ref('')
let posterTimer = 0
function loadPoster(url, attempt = 0) {
  clearTimeout(posterTimer)
  if (!url || typeof Image === 'undefined') { poster.value = url || ''; return }
  const src = attempt ? `${url}${url.includes('?') ? '&' : '?'}try=${attempt}` : url
  const img = new Image()
  img.onload = () => { if (posterUrl.value === url) poster.value = src }
  img.onerror = () => {
    if (attempt < 4 && posterUrl.value === url) posterTimer = setTimeout(() => loadPoster(url, attempt + 1), 1500 * 2 ** attempt)
  }
  img.src = src
}
watch(posterUrl, url => { poster.value = ''; loadPoster(url) }, { immediate: true })
onBeforeUnmount(() => clearTimeout(posterTimer))
const lengthNote = computed(() => (props.job.output && typeof props.job.output.length_note === 'string' ? props.job.output.length_note : ''))
const kindOf = (x) => jobOutputKind(props.job, x)
const fileWord = computed(() => (props.job.output && /vtt|srt/i.test(String(props.job.output.mime_type || '')) ? 'captions' : 'file'))
const stateClass = computed(() => ({ ok: props.job.state === 'ready', bad: props.job.state === 'failed',
                                     wait: props.job.state === 'awaiting_authorization' }))
const adjustments = computed(() => (props.job.quote && props.job.quote.adjustments) || [])
const configLine = computed(() => {
  const c = props.job.effective_config || {}
  const bits = []
  if (c.duration) bits.push(`${c.duration} s`)
  if (c.aspect_ratio) bits.push(c.aspect_ratio)
  if (c.size) bits.push(c.size)
  if (c.resolution) bits.push(c.resolution)
  if (c.audio) bits.push('with sound')
  if (c.fallback === 'new_adjacent_shot') bits.push('continues as a new shot from the last frame')
  const refs = (props.job.references || []).length
  if (refs) bits.push(`${refs} reference${refs > 1 ? 's' : ''}`)
  return bits.join(' · ')
})
function fieldLabel(f) {
  return { duration: 'Length', resolution: 'Resolution', aspect_ratio: 'Shape', sound: 'Sound',
           continuation: 'Continue' }[f] || f
}
// Cents, with a third digit only when it says something: $0.039, but $0.09, not "$0.090" (live 2026-10-28).
function money(v) {
  const n = Number(v || 0)
  return n >= 0.1 ? n.toFixed(2) : n.toFixed(3).replace(/0$/, '')
}
async function act(action) {
  if (pending.value || !allows(action)) return null
  pending.value = true
  try { return await video.jobAction(props.job, action) } finally { pending.value = false }
}
const go = () => act('start')
const decline = () => act('decline')
function openPanel() {
  if (props.inStudio) {
    video.previewAttachmentId = props.job.output?.attachment_id || null
    video.panelTab = 'preview'
    emit('open')
    return
  }
  router.push({ path: studioPath(), query: { conversation: props.job.conversation_id || undefined } })
}

const now = ref(Date.now())
const timer = setInterval(() => { now.value = Date.now() }, 1000)
onBeforeUnmount(() => clearInterval(timer))
const expired = computed(() => {
  const at = props.job.quote && props.job.quote.expires_at
  return props.job.state === 'awaiting_authorization' && !!at && Date.parse(at) <= now.value
})
// End the stale estimate and hand its description back to the composer, where Get estimate asks again
// with the settings the person already chose.
async function reestimate() {
  // A workflow step's job (ADM-1399): the server quotes the step again on a new card and the run keeps waiting.
  // Declining it, as below, failed the run ("The image job was cancelled.") on a page with no composer to refill.
  if (allows('reestimate')) { await act('reestimate'); return }
  const prompt = (props.job.effective_config && props.job.effective_config.prompt) || ''
  if (allows('decline')) await act('decline')
  if (prompt) window.dispatchEvent(new CustomEvent('video-compose', { detail: { text: prompt } }))
}
// While the estimate is valid: when its price stops holding, in the person's own time (ADM-1444 B9).
const heldUntil = computed(() => {
  const at = props.job.quote && props.job.quote.expires_at
  if (props.job.state !== 'awaiting_authorization' || !at || expired.value || Number.isNaN(Date.parse(at))) return ''
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
})
// Counted from the person's Generate (authorized_at), never from when the estimate was made (ADM-1444 M10).
const elapsed = computed(() => {
  if (!props.job.authorized_at || terminal.value) return ''
  const s = Math.max(0, Math.round((now.value - Date.parse(props.job.authorized_at)) / 1000))
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`
})
</script>

<style scoped>
.vjc { border: 1px solid var(--vm-line-2, #e5e7eb); border-radius: 8px; padding: 10px 12px; background: var(--vm-surface, #fff); color: var(--vm-ink, #0f172a);
  /* One column that can shrink below its content: a player's own default width (an <audio> is 300 px) never widens the
     card past the tray at phone width (live 2026-11-17: the Jobs tray scrolled sideways at 375 px). */
  display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; max-width: 560px; min-width: 0;
  /* A provider's message can carry a long URL with no spaces; it wraps inside the card instead of widening the agent
     column (owner, 2026-10-20). */
  overflow-wrap: anywhere; }
.vjc.is-awaiting_authorization { border-color: var(--vm-violet, #6366f1); }
.vjc-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.vjc-op { font-weight: 600; font-size: 13.5px; }
.vjc-model { font-size: 12px; color: var(--vm-ink-soft, #64748b); }
.vjc-state { margin-left: auto; font-size: 11.5px; font-weight: 600; padding: 3px 8px; border-radius: 4px; background: var(--vm-surface-2, #f1f5f9); }
.vjc-state.ok { background: var(--vs-ok-bg, #dcfce7); color: var(--vs-ok-ink, #166534); }
.vjc-state.bad { background: var(--vs-bad-bg, #fee2e2); color: var(--vs-bad-ink, #991b1b); }
.vjc-state.wait { background: var(--vm-violet-soft, #eef2ff); color: var(--vs-accent-ink, var(--vm-violet-d, #4f46e5)); }
.vjc-prompt-wrap { display: grid; gap: 2px; justify-items: start; }
.vjc-prompt { margin: 0; font-size: 13px; line-height: 1.45; color: var(--vm-ink, #0f172a); white-space: pre-line;
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
.vjc-prompt.is-open { display: block; -webkit-line-clamp: unset; line-clamp: unset; overflow: visible; }
.vjc-link { padding: 2px 0; border: 0; background: none; font: inherit; font-size: 12.5px; font-weight: 600;
  color: var(--vm-violet-d, #4f46e5); cursor: pointer; }
.vjc-link:hover { text-decoration: underline; }
.vjc-link:focus-visible { outline: 2px solid var(--vm-violet-d, #4f46e5); outline-offset: 2px; border-radius: 2px; }
.vjc-config, .vjc-phase, .vjc-cost, .vjc-origin, .vjc-note { margin: 0; font-size: 12.5px; color: var(--vm-ink-soft, #64748b); }
.vjc-origin { overflow-wrap: anywhere; }
.vjc-price { margin: 0; font-size: 12.5px; color: var(--vm-ink-soft, #64748b); }
.vjc-price strong { font-size: 13.5px; color: var(--vm-ink, #0f172a); }
.vjc-adj { background: var(--vs-warn-bg, #fffbeb); border: 1px solid var(--vs-warn-line, #fde68a); border-radius: 6px; padding: 8px 10px; font-size: 12.5px; }
.vjc-adj-title { margin: 0 0 4px; font-weight: 600; }
.vjc-adj ul { margin: 0; padding-left: 18px; }
.vjc-why { color: var(--vm-ink-soft, #64748b); }
.vjc-warn { margin: 0; font-size: 12.5px; color: var(--vs-warn-ink, #92400e); }
.vjc-err { margin: 0; font-size: 13px; color: var(--vs-bad-ink, #991b1b); }
.vjc-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.vjc-btn { min-height: 36px; padding: 0 14px; border-radius: 6px; border: 1px solid var(--vm-line, #e5e7eb); background: transparent;
  color: var(--vm-ink, #0f172a); font: inherit; font-weight: 500; font-size: 13px; cursor: pointer; }
.vjc-btn.primary { font-weight: 600; }
.vjc-btn.primary { background: var(--vm-violet-d, #4f46e5); color: #fff; border-color: transparent; }
.vjc-btn:disabled { opacity: .55; cursor: not-allowed; }
@media (pointer: coarse) { .vjc-btn { min-height: 44px; } .vjc-link { min-height: 44px; } }
.vjc-btn:focus-visible { outline: 2px solid var(--vm-violet-d, #4f46e5); outline-offset: 2px; }
.vjc-video { width: 100%; max-height: 320px; border-radius: 4px; background: #000; }
.vjc-audio { width: 100%; min-width: 0; }
.vjc-extras { display: grid; grid-template-columns: repeat(auto-fill, minmax(72px, 1fr)); gap: 6px; margin: 0; padding: 0; list-style: none; }
.vjc-extra { display: block; width: 100%; aspect-ratio: 1; padding: 0; border: 1px solid var(--vm-line, #e5e7eb); border-radius: 4px; overflow: hidden;
  background: var(--vm-surface-2, #f1f5f9); cursor: pointer; }
.vjc-extra :deep(img), .vjc-extra :deep(video) { width: 100%; height: 100%; object-fit: cover; display: block; }
.vjc-extra:focus-visible { outline: 2px solid var(--vm-violet-d, #4f46e5); outline-offset: 2px; }
</style>
