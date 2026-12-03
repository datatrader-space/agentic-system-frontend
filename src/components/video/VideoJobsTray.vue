<template>
  <!-- The open video jobs of this conversation, just above the composer. Finished renders are posted into
       the chat by the server; this tray keeps the estimates waiting for a decision and the renders in
       flight in view. State changes are announced politely for screen readers. -->
  <div v-if="visible.length || openPlans.length" class="vjt" data-test="video-jobs-tray">
    <div class="vjt-live" aria-live="polite" role="status">{{ announcement }}</div>
    <!-- A storyboard plan waiting or being made is ONE card for all its scenes (ADM-1146, ADM-1170). -->
    <VideoPlanCard v-for="p in openPlans" :key="p.plan_id" :plan="p" />
    <!-- Two or more renders are ONE card with their summary and total, which opens and closes (owner, 2026-12-01: "if
         multiple card should be inside one card and collapseable"). One render is its own card, as before. -->
    <section v-if="visible.length > 1" class="vjt-group" :class="{ 'is-open': groupOpen }" data-test="video-jobs-group"
             :aria-labelledby="groupTitleId">
      <button type="button" class="vjt-ghead" data-test="video-jobs-group-toggle" :aria-expanded="String(groupOpen)"
              :aria-controls="groupListId" @click="groupOpen = !groupOpen">
        <Icon class="vjt-gicon" icon="lucide:clapperboard" aria-hidden="true" />
        <span class="vjt-gtext">
          <span :id="groupTitleId" class="vjt-gtitle">{{ groupTitle }}</span>
          <span v-if="groupTotal" class="vjt-gtotal" data-test="video-jobs-group-total">{{ groupTotal }}</span>
        </span>
        <Icon class="vjt-chev" icon="lucide:chevron-down" aria-hidden="true" />
      </button>
      <div v-show="groupOpen" :id="groupListId" class="vjt-glist">
        <VideoJobCard v-for="j in visible" :key="j.job_id" class="vjt-item" :job="j" :in-studio="inStudio" @open="emit('open')" />
      </div>
    </section>
    <VideoJobCard v-else v-for="j in visible" :key="j.job_id" :job="j" :in-studio="inStudio" @open="emit('open')" />
  </div>
</template>

<script setup>
import { computed, ref, useId, watch } from 'vue'
import { Icon } from '@iconify/vue'
import { usd } from '../../utils/studioPrice'
import { useVideoStore } from '../../stores/useVideoStore'
import VideoJobCard from './VideoJobCard.vue'
import VideoPlanCard from './VideoPlanCard.vue'

const props = defineProps({ conversationId: { type: [String, Number], default: null }, inStudio: { type: Boolean, default: false } })
const emit = defineEmits(['open'])
const video = useVideoStore()

// Open work, plus failures (so the reason stays next to the job until dismissed or a newer job replaces it) and
// results that could not be posted to a chat (a job with no conversation). A failure is SUPERSEDED once a newer job
// starts in this chat: the person asked again, so the old reason no longer stands above the box (owner, 2026-10-20:
// a refused render's card stayed after the retry had rendered).
// The plans still waiting for the person or being made. Their scene jobs are shown inside the plan's card, never as
// cards of their own (each has its own Generate, which would bypass the plan's one approval).
const openPlans = computed(() => (video.plansFor?.(props.conversationId) || []).filter(p => ['waiting', 'approved'].includes(p.state)))
const visible = computed(() => {
  const inPlan = new Set(openPlans.value.map(p => String(p.plan_id)))
  const jobs = video.jobsFor(props.conversationId).filter(j => !(j.plan_id && inPlan.has(String(j.plan_id))))   // oldest first
  return jobs.filter((j, i) => {
    if (j.state === 'failed') return !jobs.slice(i + 1).length
    return !['ready', 'cancelled'].includes(j.state) || (j.state === 'ready' && !j.conversation_id)
  })
})

// The group of two or more renders: open by default, so every Generate is in view; the person can close it.
const groupOpen = ref(true)
const groupTitleId = useId()
const groupListId = useId()
const WAITING = 'awaiting_authorization'
const groupTitle = computed(() => {
  const all = visible.value
  const waiting = all.filter((j) => j.state === WAITING).length
  const failed = all.filter((j) => j.state === 'failed').length
  const making = all.length - waiting - failed
  if (waiting === all.length) return `${all.length} renders waiting for you`
  const parts = []
  if (waiting) parts.push(`${waiting} waiting for you`)
  if (making) parts.push(`${making} being made`)
  if (failed) parts.push(`${failed} failed`)
  return `${all.length} renders: ${parts.join(', ')}`
})
// The most the waiting ones can cost together, from each one's own quote (never a price of our own).
const groupTotal = computed(() => {
  const most = visible.value.filter((j) => j.state === WAITING && j.quote && j.quote.max_usd != null)
    .reduce((sum, j) => sum + Number(j.quote.max_usd || 0), 0)
  return most > 0 ? `Up to ${usd(most, { up: true })} in all` : ''
})

const announcement = ref('')
const seen = {}
watch(() => visible.value.map((j) => `${j.job_id}:${j.state}`).join('|'), () => {
  for (const j of video.jobsFor(props.conversationId)) {
    if (seen[j.job_id] && seen[j.job_id] !== j.state) {
      // Said by what the job makes: a song or a speech take is never announced as a video.
      const kind = { image: 'image', audio: 'audio', text: 'transcript', training: 'identity training' }[j.modality] || 'video'
      announcement.value = j.state === 'ready' ? `Your ${kind} is ready.` : `${kind[0].toUpperCase()}${kind.slice(1)}: ${j.phase || j.state}.`
    }
    seen[j.job_id] = j.state
  }
}, { immediate: true })      // the states shown at first are recorded, so the first change after them is announced too
</script>

<style scoped>
.vjt { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 6px 0 8px; }
.vjt-group { max-width: 560px; min-width: 0; border: 1px solid var(--vm-violet, #6366f1); border-radius: 10px;
  background: var(--vm-surface, #fff); overflow: hidden; }
.vjt-ghead { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 44px; padding: 8px 12px; border: 0;
  background: var(--vm-violet-soft, #eef2ff); color: var(--vm-ink, #0f172a); font: inherit; text-align: left; cursor: pointer; }
.vjt-ghead:focus-visible { outline: 2px solid var(--vm-violet-d, #4f46e5); outline-offset: -2px; }
.vjt-gicon { flex: 0 0 auto; width: 18px; height: 18px; color: var(--vm-violet-d, #4f46e5); }
.vjt-gtext { display: flex; flex: 1 1 auto; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; min-width: 0; }
.vjt-gtitle { font-size: 13.5px; font-weight: 600; }
.vjt-gtotal { font-size: 12.5px; color: var(--vm-ink-soft, #64748b); }
.vjt-chev { flex: 0 0 auto; width: 18px; height: 18px; color: var(--vm-ink-soft, #64748b); transition: transform .15s ease; }
.vjt-group:not(.is-open) .vjt-chev { transform: rotate(-90deg); }
@media (prefers-reduced-motion: reduce) { .vjt-chev { transition: none; } }
.vjt-glist { display: grid; grid-template-columns: minmax(0, 1fr); }
/* Inside the group the cards are rows of it: no own border or radius, a line between them. */
.vjt-glist :deep(.vjt-item) { max-width: none; border: 0; border-radius: 0; border-top: 1px solid var(--vm-line-2, #e5e7eb); }
.vjt-live { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
</style>
