<script setup>
// Where an upload comes from and how its items are grouped (backend uploading / items: ``origin``, ``consent_source``,
// ``grouping``, ``group``), shared by the photo upload and the upload of recordings, clips, texts and tables. Items of
// one group always land on the same side (training, validation or test).
import { computed } from 'vue';
const props = defineProps({
  origin: String, consent: String, grouping: String, groupName: String,
  // What is uploaded and what a group is, in the page's words: photos and homes, or recordings and groups.
  noun: { type: String, default: 'photos' }, group: { type: String, default: 'home' },
  // The photo upload also groups by folder ('auto'); an item upload groups one by one or all together.
  folders: { type: Boolean, default: false },
});
const emit = defineEmits(['update:origin', 'update:consent', 'update:grouping', 'update:groupName']);
const Group = computed(() => props.group.charAt(0).toUpperCase() + props.group.slice(1));
const now = computed(() => [props.origin === 'customer' ? `Customer ${props.noun}` : 'Development / test data',
  { auto: `${props.group}s by folder`, one: `all one ${props.group}`, file: `each its own ${props.group}` }[props.grouping]].join(' · '));
</script>
<template>
  <details class="upload-provenance"><summary><span class="provenance-title">More options</span><span class="provenance-now">{{ now }}</span></summary>
    <p>Change these only when the defaults are wrong for this upload.</p>
    <div class="upload-fields">
      <label class="field-label">Source<select :value="origin" class="text-input" @change="emit('update:origin', $event.target.value)"><option value="customer">Customer {{ noun }} (consent given in the app)</option><option value="development">Development / test data</option></select></label>
      <label v-if="origin === 'development'" class="field-label">Permission source<input :value="consent" class="text-input" maxlength="200" autocomplete="off" placeholder="e.g. Synthetic test data, or our own recordings…" @input="emit('update:consent', $event.target.value)"></label>
      <label class="field-label">{{ Group }}s<select :value="grouping" class="text-input" @change="emit('update:grouping', $event.target.value)"><option v-if="folders" value="auto">Automatic: each folder is one {{ group }}, a loose one its own</option><option value="one">All these {{ noun }} are one {{ group }}</option><option value="file">Each is a different {{ group }}</option></select></label>
      <label v-if="grouping === 'one'" class="field-label">{{ Group }} name<input :value="groupName" class="text-input" maxlength="100" autocomplete="off" placeholder="e.g. Demo group 01…" @input="emit('update:groupName', $event.target.value)"></label>
    </div>
    <p class="group-note">{{ Group }}s keep related {{ noun }} together: one {{ group }} always lands on the same side (training, validation or test), so a model is never tested on what it trained on.</p>
  </details>
</template>
<style scoped>
.upload-provenance{margin-top:20px;border:1px solid #e2e8f0;background:white;border-radius:12px;padding:14px 20px}
.upload-provenance summary{display:flex;align-items:center;gap:12px;flex-wrap:wrap;cursor:pointer;min-height:44px}
.upload-provenance[open] summary{margin-bottom:6px}.upload-provenance>p{font-size:12px;margin:9px 0 20px}
.provenance-title{font-size:14px;font-weight:600;color:#24324a}.provenance-now{font-size:12px;color:#5f6d82}
.upload-fields{display:grid;grid-template-columns:1fr 1fr;gap:20px}.field-label{margin-top:0;font-weight:500}.field-label .text-input{margin-top:9px}
.group-note{font-size:12px;margin:20px 0 0;color:var(--aadml-primary)}
@media(max-width:600px){.upload-fields{grid-template-columns:1fr}.upload-provenance{padding:14px 16px}}
</style>
