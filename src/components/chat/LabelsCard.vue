<!--
  The Training Assistant's labels card in the chat (ADM-1419; utils/trainingLabelsCard.js): each label over its photo,
  the photo's name and its first fault, and "Open in Review" for the assignment. Drawn live, as the assistant draws,
  looks at, fixes and sends them, and from history.

    <LabelsCard :action="action" />
-->
<template>
  <section v-if="card" class="lc" :aria-label="card.title" data-test="labels-card">
    <header class="lc-head">
      <strong>{{ card.title }}</strong>
      <span v-if="card.assignment">Assignment {{ card.assignment }} · {{ card.labels.length }} photo{{ card.labels.length === 1 ? '' : 's' }}</span>
    </header>
    <ul class="lc-grid">
      <li v-for="l in card.labels" :key="l.id">
        <a :href="l.image" target="_blank" rel="noopener" :aria-label="`Open ${l.file || 'the photo'} with its label, full size`">
          <img :src="l.image" :alt="`${l.file || 'Photo'}: the label drawn over the photo`" loading="lazy" width="160" height="120">
        </a>
        <span class="lc-file">{{ l.file || 'Photo' }}</span>
        <span v-if="l.faults.length" class="lc-fault">
          <Icon icon="lucide:circle-alert" aria-hidden="true" /> {{ l.faults[0] }}
        </span>
      </li>
    </ul>
    <a class="lc-open" :href="card.review"><Icon icon="lucide:external-link" aria-hidden="true" /> Open in Review</a>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { Icon } from '@iconify/vue'
import { labelsCard } from '../../utils/trainingLabelsCard'

const props = defineProps({ action: { type: Object, required: true } })
const card = computed(() => labelsCard(props.action))
</script>

<style scoped>
.lc { display: flex; flex-direction: column; gap: 10px; margin-top: 10px; padding: 12px; border: 1px solid var(--vm-line); border-radius: 12px; background: var(--vm-surface); }
.lc-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; color: var(--vm-ink); font-size: 13px; }
.lc-head span { color: var(--vm-ink-soft); font-size: 12px; }
.lc-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 10px; margin: 0; padding: 0; list-style: none; }
.lc-grid li { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.lc-grid a { display: block; overflow: hidden; border: 1px solid var(--vm-line); border-radius: 8px; }
.lc-grid img { display: block; width: 100%; height: auto; aspect-ratio: 4 / 3; object-fit: contain; background: var(--vm-bg); }
.lc-file { overflow: hidden; color: var(--vm-ink); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.lc-fault { display: flex; align-items: center; gap: 4px; color: var(--vm-amber-ink); font-size: 12px; }
.lc-open { display: inline-flex; align-self: flex-start; align-items: center; gap: 6px; min-height: 40px; padding: 0 14px; border-radius: 8px; background: var(--vm-primary); color: var(--vm-on-primary, #fff); font-size: 13px; font-weight: 600; text-decoration: none; }
.lc-open:hover { background: var(--vm-primary-d); }
.lc-grid a:focus-visible, .lc-open:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
</style>
