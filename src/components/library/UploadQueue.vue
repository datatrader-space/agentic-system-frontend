<template>
  <!-- The Asset Library upload queue (ADM-1556, src/services/libraryUploads.js): each file's progress, and Pause,
       Resume, Cancel. A file of an upload left unfinished before a refresh is picked again to go on. -->
  <section v-if="items.length" class="upq" aria-label="Uploads" data-test="upload-queue">
    <ul class="upq__list">
      <li v-for="it in items" :key="it.key" class="upq__item" :class="`is-${it.state}`" data-test="upload-item">
        <Icon :icon="ICONS[it.kind] || 'lucide:file'" class="upq__icon" aria-hidden="true" />
        <div class="upq__main">
          <div class="upq__row">
            <strong class="upq__name" :title="it.name">{{ it.name }}</strong>
            <span class="upq__state" aria-live="polite">{{ stateWords(it) }}</span>
          </div>
          <div v-if="showsBar(it)" class="upq__bar" role="progressbar" :aria-label="`${it.name} uploaded`"
               aria-valuemin="0" aria-valuemax="100" :aria-valuenow="percent(it)">
            <span :style="{ width: `${percent(it)}%` }" />
          </div>
          <p class="upq__meta">
            {{ formatBytes(Math.min(it.sent, it.size)) }} of {{ formatBytes(it.size) }}<template v-if="timeLeft(it)">, {{ timeLeft(it).toLowerCase() }}</template>
          </p>
          <p v-if="it.error" class="upq__error" role="alert">{{ it.error }}</p>
          <p v-else-if="it.state === 'needs_file'" class="upq__hint">
            This upload stopped when the page was closed. Choose the same file to send the rest; it is kept until {{ day(it.keep_until) }}.
          </p>
        </div>
        <div class="upq__actions">
          <label v-if="it.state === 'needs_file'" class="upq__btn">
            <Icon icon="lucide:folder-open" aria-hidden="true" />Choose the file
            <input type="file" class="upq__file" :aria-label="`Choose ${it.name} again`" @change="(e) => pick(it, e)" />
          </label>
          <button v-if="['waiting', 'uploading'].includes(it.state)" type="button" class="upq__btn" @click="pause(it)">
            <Icon icon="lucide:pause" aria-hidden="true" />Pause
          </button>
          <button v-if="it.state === 'paused'" type="button" class="upq__btn" @click="resume(it)">
            <Icon icon="lucide:play" aria-hidden="true" />Resume
          </button>
          <button v-if="!['done', 'failed', 'finishing'].includes(it.state)" type="button" class="upq__btn is-quiet"
                  :aria-label="`Cancel the upload of ${it.name}`" @click="confirmCancel(it)">Cancel</button>
          <button v-else-if="it.state !== 'finishing'" type="button" class="upq__btn is-quiet"
                  :aria-label="`Remove ${it.name} from the list`" @click="remove(it)"><Icon icon="lucide:x" aria-hidden="true" /></button>
        </div>
      </li>
    </ul>
  </section>
</template>

<script setup>
import { computed, onMounted } from 'vue'
import { Icon } from '@iconify/vue'
import { confirm as confirmDialog } from '@/composables/useConfirm'
import { attachFile, cancel, formatBytes, pause, queue, remove, restore, resume, timeLeft } from '@/services/libraryUploads'
import { getActiveWorkspaceId } from '@/services/activeWorkspace'

const props = defineProps({
  // Show only these kinds (the Run panel shows videos); all when empty.
  kinds: { type: Array, default: () => [] },
})

const ICONS = { video: 'lucide:film', image: 'lucide:image', audio: 'lucide:music', document: 'lucide:file-text' }

// The uploads of the active workspace only: each was opened in it, and its server calls name it.
const items = computed(() => {
  const ws = getActiveWorkspaceId() || ''
  return queue.items.filter((i) => i.workspace === ws && (!props.kinds.length || !i.kind || props.kinds.includes(i.kind)))
})

onMounted(() => { restore().catch(() => {}) })

function percent(it) { return it.size ? Math.min(100, Math.floor((it.sent / it.size) * 100)) : 0 }
function showsBar(it) { return !['failed', 'cancelled'].includes(it.state) }
function day(iso) { return iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : 'a week after it began' }
function stateWords(it) {
  return {
    starting: 'Starting', waiting: 'Waiting', uploading: `${percent(it)}%`, paused: 'Paused', needs_file: 'Stopped',
    finishing: 'Checking the file', done: 'In your Asset Library', failed: 'Not uploaded', cancelled: 'Cancelled',
  }[it.state] || it.state
}
function pick(it, e) { attachFile(it, e.target.files?.[0]); e.target.value = '' }

async function confirmCancel(it) {
  const ok = await confirmDialog({ title: 'Cancel this upload?', message: `The parts of ${it.name} sent so far are deleted.`,
    confirmText: 'Cancel the upload', cancelText: 'Keep uploading', danger: true })
  if (ok) cancel(it)
}
</script>

<style scoped>
.upq { margin: 0 0 16px; border: 1px solid var(--vm-line-2); border-radius: 10px; background: var(--vm-surface); }
.upq__list { list-style: none; margin: 0; padding: 0; }
.upq__item { display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px; }
.upq__item + .upq__item { border-top: 1px solid var(--vm-line-2); }
.upq__icon { flex-shrink: 0; margin-top: 2px; font-size: 18px; color: var(--vm-ink-faint); }
.upq__main { flex: 1; min-width: 0; }
.upq__row { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.upq__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--vm-ink); font-size: 13px; }
.upq__state { flex-shrink: 0; color: var(--vm-ink-faint); font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums; }
.is-done .upq__state { color: var(--vm-link); }
.is-failed .upq__state { color: var(--vm-red-ink); }
.upq__bar { height: 6px; margin: 6px 0 4px; border-radius: 3px; background: var(--vm-surface-soft); overflow: hidden; }
.upq__bar span { display: block; height: 100%; background: #2563eb; transition: width .3s linear; }
.is-paused .upq__bar span, .is-needs_file .upq__bar span { background: var(--vm-ink-faint); }
.upq__meta { margin: 0; color: var(--vm-ink-faint); font-size: 11.5px; font-variant-numeric: tabular-nums; }
.upq__error { margin: 4px 0 0; color: var(--vm-red-ink); font-size: 12px; }
.upq__hint { margin: 4px 0 0; color: var(--vm-ink-faint); font-size: 12px; line-height: 1.45; }
.upq__actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
.upq__btn { position: relative; display: inline-flex; align-items: center; gap: 5px; height: 30px; padding: 0 10px; border: 1px solid var(--vm-line-2); border-radius: 7px; background: var(--vm-surface); color: var(--vm-ink); font-size: 12px; font-weight: 700; cursor: pointer; }
.upq__btn:hover { border-color: #2563eb; color: var(--vm-link); }
.upq__btn:focus-visible, .upq__btn:focus-within { outline: 3px solid #2563eb; outline-offset: 2px; }
.upq__btn.is-quiet { border-color: transparent; color: var(--vm-ink-faint); }
.upq__file { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
@media (max-width: 560px) {
  .upq__item { flex-wrap: wrap; }
  .upq__actions { width: 100%; justify-content: flex-end; }
}
@media (prefers-reduced-motion: reduce) { .upq__bar span { transition: none; } }
</style>
