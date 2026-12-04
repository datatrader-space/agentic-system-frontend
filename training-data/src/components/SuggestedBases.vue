<script setup>
// The base model that trained this project's kind on AADML, offered on a Train page while the workspace has added none
// for it (training() ``suggested``; ADM-1462 A6). "Add it" opens the Models page's Open models tab with it searched, so
// it is added through the one Add dialog (where it is downloaded and what that costs), never added from here.
import { Plus } from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import UiBadge from './UiBadge.vue';
import { askToAdd } from '../api/openModels.js';

defineProps({ suggested: { type: Array, default: () => [] } });
</script>

<template>
  <section v-if="suggested.length" class="suggested-bases" aria-labelledby="suggested-bases-title" data-test="suggested-bases">
    <h3 id="suggested-bases-title">Start from a model that trains this kind</h3>
    <p>Add it to the workspace once, then choose it here. It is downloaded where you choose when you add it.</p>
    <ul>
      <li v-for="m in suggested" :key="m.repo">
        <span class="suggested-text"><strong>{{ m.name }}</strong><small>{{ m.repo }}{{ m.note ? ` · ${m.note}` : '' }}</small></span>
        <UiBadge :tone="m.research_only ? 'purple' : 'green'">{{ m.licence }}</UiBadge>
        <UiButton :data-test="`add-${m.repo}`" @click="askToAdd(m.repo)"><Plus :size="14" aria-hidden="true"/> Add it on Open models</UiButton>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.suggested-bases{margin:12px 0 0;padding:14px 16px;border:1px solid var(--aadml-soft);border-radius:10px;background:var(--aadml-tint)}
.suggested-bases h3{font-size:14px}.suggested-bases p{font-size:12px;margin:4px 0 10px}
.suggested-bases ul{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.suggested-bases li{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.suggested-text{display:flex;flex-direction:column;flex:1 1 220px;min-width:0}
.suggested-text small{font-size:11px;color:var(--muted);overflow-wrap:anywhere}
</style>
