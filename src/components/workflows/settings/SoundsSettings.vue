<!--
  Sounds heard (vision.sounds, ADM-1448 Phase 2): the sounds the step listens for are ticked from the server's list
  (`soundLabels` of GET …/vision-models/) and saved as the comma-separated text the engine reads ("glass breaking,
  scream"; empty = every sound). Until the list is read, or when it cannot be, the text is typed. The step's other
  settings (How sure, Sound model) are the registry's fields, drawn by SchemaForm.
-->
<template>
  <SchemaForm v-if="fields" :fields="fields">
    <template #field-sounds="{ id }">
      <fieldset v-if="labels.length" :id="id" class="snd" :aria-describedby="`${id}-said`">
        <legend class="snd-sr">Sounds</legend>
        <label v-for="s in labels" :key="s" class="snd-chip" :class="{ on: picked.includes(s) }">
          <input type="checkbox" :checked="picked.includes(s)" :disabled="editor.readOnly.value" @change="pick(s, $event.target.checked)">
          <span>{{ s }}</span>
        </label>
        <p :id="`${id}-said`" class="snd-said">{{ picked.length ? `Listens for ${picked.join(', ')}.` : 'None ticked: it listens for every sound.' }}</p>
      </fieldset>
      <input
        v-else :id="id" class="snd-in" type="text" autocomplete="off" spellcheck="false" placeholder="glass breaking, scream…"
        :value="data.sounds ?? ''" :disabled="editor.readOnly.value" @input="editor.set('sounds', $event.target.value)"
      >
    </template>
  </SchemaForm>
</template>

<script setup>
import { computed } from 'vue'
import { WF_NODE_DEFS } from '@/config/wfNodeDefinitions'
import SchemaForm from '../SchemaForm.vue'
import { useNodeEditor } from './nodeEditor'
import { soundsPicked, toggleSound } from './visionModels'

const editor = useNodeEditor()
const data = computed(() => editor.data.value)
const fields = computed(() => WF_NODE_DEFS[editor.type.value]?.fields || null)
const labels = computed(() => editor.lists.value.soundLabels || [])
const picked = computed(() => soundsPicked(data.value.sounds))
function pick(label, on) { editor.set('sounds', toggleSound(data.value.sounds, label, on, labels.value)) }
</script>

<style scoped>
.snd { display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; margin: 0; padding: 0; border: 0; }
.snd-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.snd-chip {
  display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 4px 10px; border: 1px solid var(--vm-line-2); border-radius: 999px;
  background: var(--vm-surface); color: var(--vm-ink-soft); font-size: 12.5px; cursor: pointer;
}
.snd-chip.on { border-color: var(--vm-primary-line); background: var(--vm-primary-soft); color: var(--vm-ink); }
.snd-chip input { width: 14px; height: 14px; margin: 0; accent-color: var(--vm-primary); }
.snd-chip:focus-within { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.snd-said { flex-basis: 100%; margin: 2px 0 0; font-size: 12px; color: var(--vm-ink-faint); }
.snd-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.snd-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
@media (pointer: coarse) { .snd-chip, .snd-in { min-height: 44px; } }
</style>
