<script setup>
// A Classification project's photos from a .zip with a folder per class (backend photos/import/class-folders/): each
// photo is taken in as every upload is and labelled with the class of the folder nearest it ("train/cat/a.jpg" is a
// cat). A folder that is not one of the project's classes is never guessed: it is added only when asked, by a person
// who may change the classes.
import { computed, ref } from 'vue';
import { FileArchive, Check } from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import { itemsApi } from '../api/items.js';
import { importWords, importProblems } from '../allKinds.js';
const props = defineProps({ project: Object, origin: String, consent: String, grouping: String, groupName: String });
const emit = defineEmits(['imported']);
const mayApprove = computed(() => (props.project?.rights || []).includes('batch'));
const input = ref(null); const archive = ref(null); const approve = ref(false); const addClasses = ref(false);
const busy = ref(false); const error = ref(''); const done = ref(null);
async function send() {
  error.value = ''; done.value = null;
  if (!archive.value) { error.value = 'Choose the .zip file.'; return; }
  if (props.origin === 'development' && !props.consent?.trim()) { error.value = 'Describe where permission to use these images comes from (More options).'; return; }
  busy.value = true;
  try {
    const body = await itemsApi.classFolders(props.project.ref, archive.value, { origin: props.origin, consent_source: props.consent?.trim(),
      grouping: props.grouping === 'auto' ? 'file' : props.grouping, group: props.groupName?.trim(), approve: approve.value ? '1' : '', add_classes: addClasses.value ? '1' : '' });
    done.value = { words: importWords(body.summary), problems: importProblems(body.results) }; archive.value = null; emit('imported');
  } catch (e) { error.value = e.message; } finally { busy.value = false; }
}
</script>
<template>
  <div class="class-folders">
    <p>A .zip with a folder for each class: <code>cat/a.jpg</code>, <code>dog/b.jpg</code>. The folder nearest a photo is its class, so <code>train/cat/a.jpg</code> reads too. Each photo is labelled with its folder’s class.</p>
    <input ref="input" type="file" accept=".zip,application/zip" hidden @change="archive = $event.target.files?.[0] || null; error = ''; $event.target.value = ''">
    <UiButton :disabled="busy" @click="input.click()"><FileArchive :size="16" aria-hidden="true" /> {{ archive ? archive.name : 'Choose the .zip' }}</UiButton>
    <label v-if="mayApprove" class="check-line"><input v-model="approve" type="checkbox"> Approve every label without a fault</label>
    <label v-if="mayApprove" class="check-line"><input v-model="addClasses" type="checkbox"> Add the folders that are not classes yet as new classes</label>
    <UiButton variant="primary" :disabled="busy || !archive" @click="send">{{ busy ? 'Importing…' : 'Import the photos' }}</UiButton>
    <p v-if="error" class="field-error" role="alert">{{ error }}</p>
    <div v-if="done" role="status"><p><Check :size="14" aria-hidden="true" /> {{ done.words }}</p><ul v-if="done.problems.length"><li v-for="(p, i) in done.problems" :key="i"><strong>{{ p.name }}</strong>: {{ p.why }}</li></ul></div>
  </div>
</template>
<style scoped>
.class-folders{display:grid;gap:10px;font-size:13px}.class-folders code{background:#f1f5f9;padding:1px 4px;border-radius:4px}
.check-line{display:flex;align-items:center;gap:8px;min-height:44px}.button{min-height:44px;justify-self:start}ul{margin:4px 0 0;padding-left:18px;font-size:12px}
</style>
