<!--
  What an Automius step returned, drawn above its output tree (ADM-1520, automius.js; backend plan §5 and §6):
  - an AI Agent step's preview: "Open the preview" (output `preview_url`, a signed link good for 1 hour, with when it
    ends), or why it did not start (`preview_error`; the code work is done all the same);
  - a Visual check step (action.visual_diff): per page, the before, after and difference images side by side (workflow images, through
    WfImagePreview's short-lived viewer links), the difference percentage, and whether it passed the threshold: said
    with a word and an icon, never colour alone.
  Only http(s) links are shown.
-->
<template>
  <div v-if="preview || visual" class="ao">
    <div v-if="preview" class="ao-links">
      <a v-if="preview.url" class="ao-btn is-primary" :href="preview.url" target="_blank" rel="noopener noreferrer">
        <Icon icon="lucide:external-link" aria-hidden="true" />Open the preview<span class="ao-sr"> (opens in a new tab)</span>
      </a>
      <span v-if="preview.url && preview.expiresAt" class="ao-meta">Link ends {{ fmtTime(preview.expiresAt) }}</span>
      <p v-if="preview.error" class="ao-note" role="status"><Icon icon="lucide:triangle-alert" aria-hidden="true" />The preview did not start: {{ preview.error }}</p>
    </div>

    <section v-if="visual" class="ao-vr" :aria-labelledby="`${uid}-vr`">
      <header class="ao-vr-head">
        <h4 :id="`${uid}-vr`" class="ao-h">Visual check</h4>
        <span v-if="visual.passed !== null" class="ao-verdict" :class="visual.passed ? 'is-ok' : 'is-bad'">
          <Icon :icon="visual.passed ? 'lucide:circle-check' : 'lucide:circle-alert'" aria-hidden="true" />{{ visual.passed ? 'Passed' : 'Changed' }}
        </span>
        <span v-if="visual.max !== null" class="ao-meta">Largest difference {{ percentText(visual.max) }}</span>
      </header>
      <article v-for="(s, i) in visual.screens" :key="i" class="ao-screen">
        <p class="ao-screen-head">
          <span class="ao-screen-name" :title="s.name">{{ s.name }}</span>
          <span v-if="s.percent !== null" class="ao-pct" :class="{ 'is-bad': s.passed === false }">
            <Icon v-if="s.passed === false" icon="lucide:triangle-alert" aria-hidden="true" />{{ percentText(s.percent) }} different
          </span>
        </p>
        <div class="ao-imgs">
          <figure v-for="pic in pics(s)" :key="pic.key" class="ao-fig">
            <WfImagePreview v-if="pic.img?.ref" :image="pic.img.ref" :label="`${pic.label} of ${s.name}`" />
            <a v-else-if="pic.img?.url" :href="pic.img.url" target="_blank" rel="noopener noreferrer" class="ao-img-link" :aria-label="`${pic.label} of ${s.name}, full size`">
              <img :src="pic.img.url" :alt="`${pic.label} of ${s.name}`" width="320" height="200" loading="lazy" decoding="async">
            </a>
            <div v-else class="ao-img-none">No image.</div>
            <figcaption>
              {{ pic.label }}
              <a v-if="pic.page" class="ao-page" :href="pic.page" target="_blank" rel="noopener noreferrer" :title="pic.page">page<span class="ao-sr"> {{ pic.label }} (opens in a new tab)</span></a>
            </figcaption>
          </figure>
        </div>
      </article>
    </section>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import { Icon } from '@iconify/vue'
import WfImagePreview from './WfImagePreview.vue'
import { percentText, previewOf, readVisualDiff } from './automius'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({ output: { type: [Object, Array, String, Number, Boolean], default: null } })
const uid = `ao-${useId()}`
const preview = computed(() => previewOf(props.output))
const visual = computed(() => readVisualDiff(props.output))
const pics = (s) => [
  { key: 'before', label: 'Before', img: s.before, page: s.pageBefore },
  { key: 'after', label: 'After', img: s.after, page: s.pageAfter },
  { key: 'diff', label: 'Difference', img: s.diff, page: '' },
]
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const fmtTime = (iso) => { try { return timeFmt.format(new Date(iso)) } catch { return '' } }
</script>

<style scoped>
.ao { display: grid; gap: 12px; margin-bottom: 12px; min-width: 0; }
.ao-links { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.ao-btn {
  display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 0 12px; border: 1px solid var(--wf-accent);
  border-radius: 6px; background: var(--wf-accent); color: var(--wf-on-accent); font-size: 12.5px; text-decoration: none; transition: filter .15s;
}
.ao-btn:hover { filter: brightness(.94); }
.ao-btn :deep(svg) { width: 14px; height: 14px; }
.ao-note { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 12px; color: var(--vm-amber-ink); }
.ao-note :deep(svg) { width: 13px; height: 13px; flex-shrink: 0; }
.ao-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.ao-vr { display: grid; gap: 10px; }
.ao-vr-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
.ao-h { margin: 0; font-size: 12.5px; font-weight: 600; color: var(--vm-ink); }
.ao-verdict { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; font-weight: 600; }
.ao-verdict :deep(svg), .ao-pct :deep(svg) { width: 13px; height: 13px; }
.ao-verdict.is-ok { color: var(--vm-green-ink); }
.ao-verdict.is-bad, .ao-pct.is-bad { color: var(--vm-red-ink); }
.ao-meta { font-size: 12px; color: var(--vm-ink-faint); font-variant-numeric: tabular-nums; }
.ao-screen { display: grid; gap: 6px; padding: 8px; border: 1px solid var(--vm-line); border-radius: 8px; }
.ao-screen-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin: 0; min-width: 0; }
.ao-screen-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; color: var(--vm-ink); }
.ao-pct { display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0; font-size: 12px; color: var(--vm-ink-soft); font-variant-numeric: tabular-nums; }
.ao-imgs { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.ao-fig { display: grid; gap: 4px; margin: 0; min-width: 0; align-content: start; }
.ao-fig figcaption { display: flex; gap: 6px; font-size: 11.5px; color: var(--vm-ink-faint); }
.ao-page { color: var(--vm-link); }
.ao-img-link { display: block; border-radius: 6px; overflow: hidden; border: 1px solid var(--vm-line); background: var(--vm-surface-soft); }
.ao-img-link img { display: block; width: 100%; height: auto; aspect-ratio: 16 / 10; object-fit: cover; object-position: top; }
.ao-img-none { display: grid; place-items: center; aspect-ratio: 16 / 10; padding: 6px; border: 1px dashed var(--vm-line-2); border-radius: 6px; font-size: 11.5px; color: var(--vm-ink-faint); }
.ao-btn:focus-visible, .ao-img-link:focus-visible, .ao-page:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
@media (max-width: 560px) { .ao-imgs { grid-template-columns: 1fr; } }
@media (pointer: coarse) { .ao-btn { min-height: 44px; } }
@media (prefers-reduced-motion: reduce) { .ao-btn { transition: none; } }
</style>
