<script setup>
// What labels a WHOLE photo, in the label editor (backend labels.photo_extras, saved with the editor's own save):
// Classification's labels (one or several), Picture and text's question and answer or description, Image to image's
// photo wanted and instruction, Depth's depth map. The two files are uploaded first (label-files/) and named by their
// id in the save. Only once the person changes something here does the save send these keys: a save without them keeps
// what the label held.
import { computed, onBeforeUnmount, ref } from 'vue';
import { ImageUp, Check } from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import { itemsApi } from '../api/items.js';
import { wholeMissing, toggleLabel } from '../allKinds.js';
const props = defineProps({ task: String, classes: Array, modelValue: Object, readonly: Boolean, projectRef: String, single: Boolean });
const emit = defineEmits(['update:modelValue', 'changed']);
const w = computed(() => props.modelValue || {});
function set(patch) { emit('update:modelValue', { ...w.value, ...patch }); emit('changed'); }
// One label, or several: the project's choice (its ``multi_label``; ``single`` when it takes one).
function toggle(name) { set({ labels: toggleLabel(w.value.labels, name, props.single) }); }
const fileInput = ref(null); const busy = ref(false); const error = ref(''); const uploaded = ref('');
const role = computed(() => (props.task === 'depth' ? 'depth' : 'edit_output'));
async function upload(list) {
  const file = list?.[0]; if (!file) return; busy.value = true; error.value = ''; uploaded.value = '';
  try {
    const body = await itemsApi.labelFile(props.projectRef, file, role.value);
    // The new file is shown from the person's own copy until the label is saved and read again with its link.
    const saved = { width: body.file.width, height: body.file.height, url: URL.createObjectURL(file), local: true };
    const before = props.task === 'depth' ? w.value.depthSaved : w.value.editSaved;
    if (before?.local) URL.revokeObjectURL(before.url);
    set(props.task === 'depth' ? { depth: body.file.id, depthSaved: saved } : { editOutput: body.file.id, editSaved: saved });
    uploaded.value = `${file.name} uploaded (${body.file.width} × ${body.file.height}). Save the label to keep it.`;
  } catch (e) { error.value = e.message; } finally { busy.value = false; }
}
const missing = computed(() => wholeMissing(props.task, w.value));
const savedFile = computed(() => (props.task === 'depth' ? w.value.depthSaved : w.value.editSaved));
onBeforeUnmount(() => { if (savedFile.value?.local) URL.revokeObjectURL(savedFile.value.url); });
</script>
<template>
  <section class="whole-label" aria-labelledby="whole-heading">
    <h4 id="whole-heading">{{ { classify: single ? 'Label of the photo (one)' : 'Labels of the photo (one or more)', vision_qa: 'Question and answer, or description', image_edit: 'The edit', depth: 'Depth map' }[task] }}</h4>
    <fieldset v-if="task === 'classify'" class="label-chips"><legend class="sr-only">{{ single ? 'One label' : 'One or more labels' }}</legend>
      <p v-if="!classes?.length" class="field-help">No classes yet. Add the labels on the Classes &amp; tags page.</p>
      <label v-for="c in classes" :key="c.name" :class="{ on: w.labels?.includes(c.name) }"><input :type="single ? 'radio' : 'checkbox'" name="photo-label" :checked="w.labels?.includes(c.name)" :disabled="readonly" @change="toggle(c.name)"><i :style="{ background: c.color }" aria-hidden="true" />{{ c.name }}</label>
    </fieldset>
    <template v-else-if="task === 'vision_qa'">
      <div class="mode" role="radiogroup" aria-label="What the photo gets"><label><input type="radio" name="qa-mode" value="qa" :checked="w.mode !== 'description'" :disabled="readonly" @change="set({ mode: 'qa' })"> A question and its answer</label><label><input type="radio" name="qa-mode" value="description" :checked="w.mode === 'description'" :disabled="readonly" @change="set({ mode: 'description' })"> A description</label></div>
      <template v-if="w.mode !== 'description'">
        <label class="field-label" for="qa-question">Question</label><textarea id="qa-question" class="text-input" rows="2" maxlength="4000" :value="w.question" :readonly="readonly" placeholder="e.g. Is there a window?…" @input="set({ question: $event.target.value })" />
        <label class="field-label" for="qa-answer">Answer</label><textarea id="qa-answer" class="text-input" rows="3" maxlength="8000" :value="w.answer" :readonly="readonly" placeholder="e.g. Yes, one, on the left wall…" @input="set({ answer: $event.target.value })" />
      </template>
      <template v-else><label class="field-label" for="qa-description">Description</label><textarea id="qa-description" class="text-input" rows="4" maxlength="8000" :value="w.description" :readonly="readonly" placeholder="What the photo shows, in plain words…" @input="set({ description: $event.target.value })" /></template>
    </template>
    <template v-else>
      <p class="field-help">{{ task === 'depth' ? 'A 16-bit greyscale PNG of the same size as the photo: each pixel’s value is its distance.' : 'The photo as it should look after the edit. It is cleaned as every photo is: turned upright, its metadata removed.' }}</p>
      <figure v-if="savedFile" class="saved-file">
        <a v-if="savedFile.url" :href="savedFile.url" target="_blank" rel="noopener" :aria-label="`Open the ${task === 'depth' ? 'depth map' : 'photo wanted'} in a new tab`"><img :src="savedFile.url" :width="savedFile.width" :height="savedFile.height" :alt="task === 'depth' ? 'The depth map of this photo: lighter is a higher value' : 'The photo as it should look after the edit'" loading="lazy" decoding="async"></a>
        <figcaption class="field-help"><Check :size="14" aria-hidden="true" /> {{ task === 'depth' ? 'Depth map' : 'Photo wanted' }}: {{ savedFile.width }} × {{ savedFile.height }}{{ savedFile.local ? ', not saved yet' : '' }}</figcaption>
      </figure>
      <input ref="fileInput" type="file" :accept="task === 'depth' ? 'image/png,.png' : 'image/*'" hidden @change="upload($event.target.files); $event.target.value = ''">
      <UiButton :disabled="readonly || busy" @click="fileInput.click()"><ImageUp :size="15" aria-hidden="true" /> {{ busy ? 'Uploading…' : savedFile ? 'Replace it' : task === 'depth' ? 'Upload the depth map' : 'Upload the photo wanted' }}</UiButton>
      <template v-if="task === 'image_edit'"><label class="field-label" for="edit-instruction">Instruction</label><textarea id="edit-instruction" class="text-input" rows="3" maxlength="2000" :value="w.instruction" :readonly="readonly" placeholder="e.g. Paint the walls light blue…" @input="set({ instruction: $event.target.value })" /></template>
      <p v-if="uploaded" class="said" role="status">{{ uploaded }}</p>
      <p v-if="error" class="field-error" role="alert">{{ error }}</p>
    </template>
    <p v-if="missing && !readonly" class="field-help" aria-live="polite">{{ missing }}</p>
  </section>
</template>
<style scoped>
.whole-label{display:grid;gap:8px;margin:14px 0;padding:12px;border:1px solid var(--border);border-radius:12px;background:#fff}
.whole-label h4{font-size:13px;margin:0}.label-chips{border:0;padding:0;margin:0;display:flex;flex-wrap:wrap;gap:6px}
.label-chips label{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 12px;border:1px solid #d9dce5;border-radius:999px;font-size:13px;cursor:pointer}
.label-chips label.on{background:var(--aadml-tint);border-color:var(--aadml-focus)}.label-chips input{accent-color:var(--accent)}
.label-chips i{width:10px;height:10px;border-radius:3px}.mode{display:grid;gap:2px}.mode label{display:flex;align-items:center;gap:8px;min-height:44px;font-size:13px}
.field-label{margin-top:4px}.button{min-height:44px;justify-self:start}.field-help{font-size:12px;color:#475569;display:flex;gap:6px;align-items:center}.said{font-size:12px;color:#166534}
.saved-file{margin:0;display:grid;gap:6px}.saved-file a{display:block;border-radius:8px;overflow:hidden;border:1px solid var(--border);background:#f8fafc;max-width:320px}
.saved-file a:focus-visible{outline:2px solid var(--aadml-focus);outline-offset:2px}.saved-file img{display:block;width:100%;height:auto;max-height:240px;object-fit:contain}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
</style>
