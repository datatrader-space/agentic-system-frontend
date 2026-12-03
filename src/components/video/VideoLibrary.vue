<template>
  <!-- The Library (VIDEO_STUDIO_AGENT_FLOW_PLAN.md D4): every file the user uploaded or generated in Video Studio,
       and their named Ingredients. One Library is shared by every origin and never mixed (backend
       ASSET_LIBRARY_ORIGINS_PLAN.md): AADML's chats and Training Data list their own. "Use" links a file to this
       video's project and adds it to the composer. -->
  <Teleport to="body" :disabled="isPage">
    <div class="lib-backdrop" :class="{ page: isPage }" @click.self="!isPage && close()">
      <section ref="panelEl" class="lib" :role="isPage ? 'region' : 'dialog'" :aria-modal="isPage ? undefined : 'true'"
               aria-labelledby="lib-title" tabindex="-1" data-test="video-library" @keydown.esc="!isPage && close()">
        <header class="lib-head">
          <component :is="isPage ? 'h1' : 'h2'" id="lib-title">{{ isPage ? (initialTab === 'ingredients' ? 'Elements' : 'Your creative library.') : 'Library' }}</component>
          <p v-if="isPage" class="lib-lead">{{ initialTab === 'ingredients'
            ? 'Characters, products, places, styles, brands and voices you named. Approve one, then write its token in any prompt.'
            : 'Every image, video, sound and document you uploaded or made in Video Studio.' }}</p>
          <button v-if="!isPage" type="button" class="lib-x" aria-label="Close Library" @click="close">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </header>
        <!-- On the Studio's own pages the side navigation picks Library or Ingredients; the drawer has both as tabs. -->
        <div v-if="!isPage" class="lib-tabs" role="tablist" aria-label="Library">
          <button v-for="t in tabs" :key="t.value" type="button" role="tab" class="lib-tab" :class="{ on: tab === t.value }"
                  :aria-selected="tab === t.value ? 'true' : 'false'" :data-test="'lib-tab-' + t.value" @click="tab = t.value">
            {{ t.label }}</button>
        </div>

        <!-- FILES -->
        <div v-show="tab === 'files'" class="lib-body" role="tabpanel" aria-label="Files">
          <div class="lib-filters">
            <div class="lib-types" role="group" aria-label="Type">
              <button v-for="t in visibleTypes" :key="t.value" type="button" class="lib-chip" :class="{ on: lib.type === t.value }"
                      :aria-pressed="lib.type === t.value ? 'true' : 'false'" @click="setType(t.value)">{{ t.label }}</button>
            </div>
            <div class="lib-types" role="group" aria-label="Made or uploaded">
              <button v-for="s in sources" :key="s.value" type="button" class="lib-chip" :class="{ on: lib.source === s.value }"
                      :aria-pressed="lib.source === s.value ? 'true' : 'false'" :data-test="'lib-source-' + s.value"
                      @click="setSource(s.value)">{{ s.label }}</button>
            </div>
            <!-- One project's files: its chats and what was linked to it (owner, 2026-10-20). -->
            <VideoChoice v-if="video.libraryProjects.length" class="lib-project" :model-value="lib.project" :options="projectOptions"
                         label="Project" :icon="PROJECT_ICON" drop="down" test-id="lib-project" @update:model-value="setProject" />
            <!-- One look's files: those made in chats started from it ("See all" on a look). -->
            <p v-if="lib.preset" class="lib-look" data-test="lib-look">Made with {{ lookTitle }}
              <button type="button" class="lib-chip" data-test="lib-look-clear" @click="clearLook">Show all files</button></p>
            <label class="lib-field lib-search"><span class="lib-sr">Search the Library</span>
              <input type="search" :value="lib.q" placeholder="Search by name…" data-test="lib-search" @input="onSearch($event.target.value)" /></label>
          </div>
          <p v-if="lib.loading" class="lib-empty" role="status">Loading files...</p>
          <p v-if="lib.error" class="lib-error" role="alert">{{ lib.error }}</p>
          <p v-else-if="!lib.loading && !visibleItems.length" class="lib-empty">
            {{ lib.q ? 'Nothing matches that search.' : lib.preset ? 'Nothing made with this look yet.' : 'Files and documents you upload or make in Video Studio appear here.' }}</p>
          <ul class="lib-grid" aria-label="Files">
            <li v-for="it in visibleItems" :key="it.attachment_id" class="lib-card" :class="{ picked: picked.has(it.attachment_id) }"
                :data-test="'lib-item'">
              <!-- Click to see it whole, or play it (owner, 2026-10-20). -->
              <!-- Until its picture has loaded a card shows a placeholder that shimmers (still with reduced motion), and
                   a picture that cannot be loaded says so, never a black box (ISSUE-9). Offscreen pictures load as they
                   come near the view. -->
              <button v-if="it.media_type !== 'document'" type="button" class="lib-thumb-btn" :class="{ 'is-loading': thumbLoading(it) }"
                      :aria-label="'Preview ' + it.title" :aria-busy="thumbLoading(it) ? 'true' : undefined"
                      data-test="lib-preview" @click="openViewer(it)">
                <!-- A small picture from the server (not the whole file); the file itself when there is none. -->
                <img v-if="it.thumbnail_url && !thumbFailed.has(it.attachment_id)" :src="it.thumbnail_url" alt="" class="lib-thumb"
                     loading="lazy" decoding="async" data-test="lib-thumbnail" @load="thumbDone(it)" @error="noThumbnail(it)" />
                <span v-else-if="isPicker" class="lib-thumb lib-audio" aria-hidden="true">{{ fileKind(it.media_type) }}</span>
                <span v-else-if="fileFailed.has(it.attachment_id)" class="lib-thumb lib-audio lib-thumb-failed" data-test="lib-thumb-failed">Preview unavailable</span>
                <video v-else-if="it.media_type === 'video'" :ref="el => watchVideo(el)" :src="it.url" muted preload="none" class="lib-thumb" aria-hidden="true"
                       @loadeddata="thumbDone(it)" @error="noFile(it)"></video>
                <span v-else-if="it.media_type === 'audio'" class="lib-thumb lib-audio" aria-hidden="true">Audio</span>
                <img v-else :src="it.url" alt="" class="lib-thumb" loading="lazy" decoding="async" @load="thumbDone(it)" @error="noFile(it)" />
                <span v-if="it.media_type === 'video'" class="lib-play" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg></span>
              </button>
              <!-- A document: a page with its file type, not a broken image. -->
              <span v-else-if="it.media_type === 'document'" class="lib-thumb lib-doc" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4" /></svg>
                <span class="lib-doc-ext">{{ (it.ext || 'file').toUpperCase() }}</span>
              </span>
              <!-- Select sits on the picture, so every card's buttons are one row in the same place. -->
              <!-- Images and clips make an Element; one sound makes a Voice Element. -->
              <label v-if="!isPicker && it.media_type !== 'document' && usingId !== it.attachment_id" class="lib-pick">
                <input type="checkbox" :checked="picked.has(it.attachment_id)" :aria-label="'Select ' + it.title" @change="togglePick(it, $event)" />
                <span aria-hidden="true">Select</span></label>
              <span class="lib-name" :title="it.title">{{ it.title }}</span>
              <span class="lib-meta">{{ it.source === 'generated' ? 'Made with AI' : 'Uploaded' }}, {{ day(it.created_at) }}{{ it.size_bytes ? ', ' + size(it.size_bytes) : '' }}</span>
              <!-- The chat it came from, one click away (owner, 2026-10-20). -->
              <router-link v-if="it.conversation_id" :to="chatLink(it)" class="lib-chat" :title="'Open the chat: ' + fromChat(it)"
                           data-test="lib-chat" @click="leave">From {{ fromChat(it) }}</router-link>
              <!-- Every other file says where it came from too (owner, 2026-11-16, ADM-1247): a Studio page, an MCP client,
                   the API, Canvas, a workflow, the system, or that it was not recorded. The server writes the words. -->
              <span v-else-if="it.origin && it.origin.label" class="lib-origin" :title="it.origin.label"
                    data-test="lib-origin">{{ it.origin.label }}</span>
              <span v-if="it.ingredients && it.ingredients.length" class="lib-ing">{{ it.ingredients.join(', ') }}</span>
              <!-- A document is listed to open; a video uses images, clips and sounds. -->
              <div v-if="it.media_type === 'document'" class="lib-actions">
                <a :href="it.url" class="lib-btn" target="_blank" rel="noopener noreferrer" data-test="lib-open">Open</a>
              </div>
              <div v-else-if="usingId === it.attachment_id" class="lib-use">
                <VideoChoice v-model="useRole" :options="rolesFor(it)" label="Use as" drop="down" test-id="lib-role" />
                <button type="button" class="lib-btn primary" data-test="lib-use-confirm" @click="confirmUse(it)">Add</button>
                <button type="button" class="lib-btn" @click="usingId = ''">Cancel</button>
              </div>
              <div v-else class="lib-actions">
                <button type="button" class="lib-btn primary" data-test="lib-use" @click="startUse(it)">Use</button>
                <!-- What made it, back in the composer (nothing runs until Generate), and this file as an edit's base. -->
                <button v-if="!isPicker && it.generation" type="button" class="lib-btn" data-test="lib-use-again" @click="useAgain(it)">Use again</button>
                <button v-if="!isPicker && ['image', 'video'].includes(it.media_type)" type="button" class="lib-btn" data-test="lib-edit" @click="editItem(it)">Edit</button>
              </div>
            </li>
          </ul>
          <MediaViewer v-if="viewIndex >= 0 && viewable[viewIndex]" :items="viewable" v-model:index="viewIndex" @close="viewIndex = -1" @leave="leave" />
          <button v-if="lib.hasMore" type="button" class="lib-btn wide" :disabled="lib.loading" @click="video.loadLibrary({ more: true })">
            {{ lib.loading ? 'Loading…' : 'Load more' }}</button>

          <p v-if="pickNote" class="lib-pick-note" role="status" data-test="lib-pick-note">{{ pickNote }}</p>
          <form v-if="picked.size" class="lib-save" data-test="lib-save-ingredient" @submit.prevent="saveIngredient">
            <p class="lib-save-title">Save {{ picked.size }} file{{ picked.size === 1 ? '' : 's' }} as an Element</p>
            <label class="lib-field"><span>Name</span><input v-model="draft.name" maxlength="80" required data-test="lib-ing-name" /></label>
            <div class="lib-field"><span>Kind</span>
              <VideoChoice v-model="draft.kind" :options="kinds" label="Kind" test-id="lib-ing-kind" /></div>
            <label class="lib-field"><span>Description (optional)</span><textarea v-model="draft.description" rows="2" maxlength="1000"></textarea></label>
            <p v-if="pickProblem" class="lib-pick-note" role="status" data-test="lib-pick-problem">{{ pickProblem }}</p>
            <div class="lib-actions">
              <button type="submit" class="lib-btn primary" :disabled="!draft.name.trim() || !!pickProblem || saving">{{ saving ? 'Saving…' : 'Save Element' }}</button>
              <button type="button" class="lib-btn" @click="clearPicked">Clear selection</button>
            </div>
          </form>
        </div>

        <!-- ELEMENTS (ElementsPanel: status, token, folders, pin, versions, rights) -->
        <div v-show="tab === 'ingredients'" class="lib-body" role="tabpanel" aria-label="Elements">
          <ElementsPanel :mode="mode" @use="useIngredient">
            <template #empty>
              <router-link v-if="isPage" :to="studioPath('library')" class="lib-btn primary">Open the Library</router-link>
              <button v-else type="button" class="lib-btn" @click="tab = 'files'">Show my files</button>
            </template>
          </ElementsPanel>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<script setup>
import { studioChatName } from '../../services/studioMessagePresentation'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { allLooks, loadAllPresets } from '../../services/studioPresets'
import { useVideoStore } from '../../stores/useVideoStore'
import { useChatStore } from '../../stores/useChatStore'
import VideoChoice from './VideoChoice.vue'
import MediaViewer from './MediaViewer.vue'
import ElementsPanel from './ElementsPanel.vue'
import { KINDS } from './elementKinds'
import { studioPath } from '../../services/studioPaths'

// mode 'drawer': over the Create page, "Use" adds the file at once. mode 'page': Video Studio's Library and
// Ingredients pages, where "Use" queues the file and opens Create, which applies it to its project.
const props = defineProps({
  mode: { type: String, default: 'drawer' },
  initialTab: { type: String, default: 'files' },
  allowedKinds: { type: Array, default: () => [] },
  // The Library page opened from a look's "See all": only the files made with that look.
  preset: { type: String, default: '' },
})
const emit = defineEmits(['pick', 'pick-element', 'close', 'clear-preset'])
const isPicker = computed(() => props.mode === 'picker')
const isPage = computed(() => props.mode === 'page')
const router = useRouter()
const video = useVideoStore()
const chat = useChatStore()
const lib = computed(() => video.library)
const panelEl = ref(null)
const tab = ref(props.initialTab === 'ingredients' ? 'ingredients' : 'files')
const tabs = [{ value: 'files', label: 'Files' }, { value: 'ingredients', label: 'Elements' }]
const sources = [{ value: 'all', label: 'All sources' }, { value: 'generated', label: 'Made with AI' }, { value: 'uploaded', label: 'Uploaded' }]
const types = [{ value: 'all', label: 'All' }, { value: 'image', label: 'Images' }, { value: 'video', label: 'Videos' },
               { value: 'audio', label: 'Audio' }, { value: 'document', label: 'Documents' }]
const visibleItems = computed(() => lib.value.items.filter(item => !isPicker.value || !props.allowedKinds.length || props.allowedKinds.includes(item.media_type)))
const visibleTypes = computed(() => types.filter(type => type.value === 'all' || !isPicker.value || !props.allowedKinds.length || props.allowedKinds.includes(type.value)))
const kinds = KINDS
// What a file can be used as. The composer then shows whether the chosen model takes it.
const ROLES = {
  image: [{ value: 'subject', label: 'Product, character or place' }, { value: 'style', label: 'Style' },
          { value: 'first_frame', label: 'Opening shot' }, { value: 'last_frame', label: 'Closing shot' }],
  video: [{ value: 'subject', label: 'Product, character or place' }, { value: 'style', label: 'Style' },
          { value: 'motion', label: 'Motion' }],
  audio: [{ value: 'audio', label: 'Sound reference' }, { value: 'music', label: 'Music' }],
}
const usingId = ref('')
const useRole = ref('subject')
// The files selected for an Element: attachment id -> its media type (image, video or audio).
const picked = ref(new Map())
const pickNote = ref('')
const draft = reactive({ name: '', kind: 'product', description: '' })
const saving = ref(false)
let searchTimer = null

function close() { if (isPicker.value) emit('close'); else video.libraryOpen = false }
function day(iso) { return iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '' }
function size(n) {
  const b = Number(n) || 0
  return b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : b >= 1024 ? `${Math.round(b / 1024)} KB` : `${b} B`
}
// The preview: every loaded image, video and sound, in the order shown; a document opens in its own tab instead.
// Thumbnails that could not be loaded: those cards show the file itself.
const thumbFailed = ref(new Set())
// What a file is, for the picker's placeholder when it has no small picture (an audio file is never "Image").
function fileKind(type) { return { video: 'Video', image: 'Image', audio: 'Audio', document: 'Document' }[type] || 'File' }
function noThumbnail(it) { thumbFailed.value = new Set([...thumbFailed.value, it.attachment_id]) }
// Pictures that have loaded, and files whose own picture could not be shown either (ISSUE-9).
const thumbLoaded = ref(new Set()), fileFailed = ref(new Set())
function thumbDone(it) { if (!thumbLoaded.value.has(it.attachment_id)) thumbLoaded.value = new Set([...thumbLoaded.value, it.attachment_id]) }
function noFile(it) { fileFailed.value = new Set([...fileFailed.value, it.attachment_id]) }
// A card waits for a picture only when it shows one: an image or a video that has not loaded or failed yet.
function thumbLoading(it) {
  const id = it.attachment_id
  if (thumbLoaded.value.has(id) || fileFailed.value.has(id)) return false
  if (it.thumbnail_url && !thumbFailed.value.has(id)) return true
  return !isPicker.value && ['image', 'video'].includes(it.media_type)
}
// A video card reads its first frame only once it is near the view; until then it asks the server for nothing.
let videoObserver = null
function watchVideo(el) {
  if (!el || el.dataset.watched) return
  el.dataset.watched = '1'
  if (typeof IntersectionObserver === 'undefined') { el.preload = 'metadata'; return }
  videoObserver ||= new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) { entry.target.preload = 'metadata'; entry.target.load?.(); videoObserver?.unobserve(entry.target) }
  }, { rootMargin: '300px' })
  videoObserver.observe(el)
}
const viewIndex = ref(-1)
const viewable = computed(() => lib.value.items.filter((i) => i.media_type !== 'document'))
function openViewer(it) { viewIndex.value = viewable.value.findIndex((i) => i.attachment_id === it.attachment_id) }
// Following a link to a chat leaves the Library: the drawer closes so the chat is in view (it stays on the page).
function leave() { viewIndex.value = -1; if (!isPage.value) close() }
// The chat's name (the server names it by what the person asked for); a Studio chat opens in the Studio, any other
// in the main chat.
function fromChat(it) { return studioChatName(it.conversation_name, 'its chat') }
function chatLink(it) {
  return it.conversation_in_studio ? { path: studioPath(), query: { conversation: String(it.conversation_id) } }
    : `/dashboard/chat/${it.conversation_id}`
}
function rolesFor(it) { return ROLES[it.media_type] || ROLES.image }
loadAllPresets()
const lookTitle = computed(() => allLooks().find(look => look.id === lib.value.preset)?.title || 'this look')
// Only the page is filtered by a look; the drawer and the picker always list every file.
const lookFilter = () => (isPage.value ? props.preset || '' : '')
// The page owns the look filter (it is in its address): it is asked to drop it, and the new address reloads the list.
function clearLook() { if (isPage.value && props.preset) emit('clear-preset'); else video.loadLibrary({ preset: '' }) }
watch(() => props.preset, () => { if (isPage.value) video.loadLibrary({ preset: lookFilter() }) })
function setType(t) { video.library.type = t; video.loadLibrary() }
function setSource(s) { video.library.source = s; video.loadLibrary() }
function setProject(id) { video.library.project = id; video.loadLibrary() }
const PROJECT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h7l2 2h9v10H3z"/></svg>'
const projectOptions = computed(() => [{ value: '', label: 'All projects' },
  ...video.libraryProjects.map((p) => ({ value: p.project_id, label: p.title }))])
function onSearch(q) {
  video.library.q = q
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => video.loadLibrary(), 300)
}
function startUse(it) { if (isPicker.value) { emit('pick', it); return }; usingId.value = it.attachment_id; useRole.value = rolesFor(it)[0].value }
async function confirmUse(it) {
  if (isPage.value) {
    video.queueUse({ kind: 'file', item: it, role: useRole.value })
    usingId.value = ''
    router.push({ name: 'video-studio-dashboard' })
    return
  }
  if (await video.useLibraryItem(it, useRole.value, { chat })) usingId.value = ''
}
// "Use again": the prompt and settings that made this file go back into the composer; it never runs or spends.
function useAgain(it) {
  if (!video.useAgain(it.generation)) return
  if (isPage.value) router.push({ name: 'video-studio-dashboard' })
  else leave()
}
// "Edit": the edit flow opens with this file as its base (Enhance for a video, Image edit for a picture).
function editItem(it) {
  window.dispatchEvent(new Event('studio-save-draft'))
  const to = video.editFrom(it, { conversationId: isPage.value ? null : chat.conversationId })
  if (!to) return
  leave()
  router.push(to)
}
// An Element holds at most 8 files (backend library.MAX_INGREDIENT_FILES); a ninth is not added and the person is told.
const MAX_ELEMENT_FILES = 8
function togglePick(it, ev) {
  const next = new Map(picked.value)
  pickNote.value = ''
  if (next.has(it.attachment_id)) next.delete(it.attachment_id)
  else if (next.size < MAX_ELEMENT_FILES) next.set(it.attachment_id, it.media_type)
  else {
    pickNote.value = `An Element holds at most ${MAX_ELEMENT_FILES} files, so ${it.title || 'this file'} was not added. Clear one to add another.`
    if (ev?.target) ev.target.checked = false
  }
  picked.value = next
}
function clearPicked() { picked.value = new Map(); pickNote.value = '' }
// What the chosen Kind takes (backend library._files): a Voice is exactly one audio file; every other kind is images
// and video clips. Said in words, and Save waits until the selection fits.
const pickProblem = computed(() => {
  const types = [...picked.value.values()]
  const sounds = types.filter(t => t === 'audio').length
  if (draft.kind === 'voice') {
    if (sounds !== types.length) return 'A Voice Element is one audio file (a voice sample). Clear the images and videos from the selection.'
    if (sounds > 1) return `A Voice Element takes exactly one audio file; ${sounds} are selected. Keep one.`
    return ''
  }
  return sounds ? 'Audio files make a Voice Element only. Choose Voice as the Kind, or clear the audio files from the selection.' : ''
})
async function saveIngredient() {
  saving.value = true
  try {
    const ing = await video.createIngredient({ kind: draft.kind, name: draft.name.trim(), description: draft.description.trim(),
                                               attachmentIds: [...picked.value.keys()] })
    if (ing) {
      clearPicked()
      Object.assign(draft, { name: '', kind: 'product', description: '' })
      // A page has no tabs (the side navigation picks Library or Ingredients), so it goes to the Ingredients page.
      if (isPage.value) { router.push(studioPath('elements')); return }
      tab.value = 'ingredients'
      video.loadLibrary()
    }
  } finally { saving.value = false }
}
async function useIngredient(ing) {
  if (isPicker.value) { emit('pick-element', ing); return }
  if (isPage.value) {
    video.queueUse({ kind: 'ingredient', ingredient: ing })
    router.push({ name: 'video-studio-dashboard' })
    return
  }
  await video.useIngredient(ing, { chat })
}

onMounted(async () => {
  video.loadLibrary({ preset: lookFilter() })
  video.loadIngredients()
  video.loadLibraryProjects()
  await nextTick()
  if (!isPage.value) panelEl.value?.focus()
})
onBeforeUnmount(() => { clearTimeout(searchTimer); videoObserver?.disconnect(); videoObserver = null })
</script>

<style scoped>
/* Drawer over Create, or a page of the Studio. Files are a contact sheet: the frame is the content, the name and
   source sit under it, actions after. Colours come from the --vm-* tokens. */
.lib-pick-note { margin: 0; font-size: 13px; line-height: 1.5; color: var(--vs-warn-ink, var(--vm-ink, #0f172a)); }
.lib-backdrop { position: fixed; inset: 0; z-index: 1900; background: var(--vs-scrim, rgba(15, 23, 42, .4)); display: flex; justify-content: flex-end; }
.lib-backdrop.page { position: static; inset: auto; z-index: auto; background: transparent; width: 100%; min-height: 100%; }
.lib { width: min(520px, 100vw); height: 100%; display: flex; flex-direction: column; outline: none;
  background: var(--vm-surface, #fff); color: var(--vm-ink, #0f172a); box-shadow: var(--vm-shadow-l, -12px 0 40px rgba(15, 23, 42, .2)); }
.lib-backdrop.page .lib { width: 100%; height: auto; min-height: 100%; background: transparent; box-shadow: none; }
.lib-head { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 8px 8px 20px;
  min-height: 60px; box-sizing: border-box; border-bottom: 1px solid var(--vm-line-2, #e5e7eb); }
.lib-head h1, .lib-head h2 { margin: 0; font-size: 18px; font-weight: 600; letter-spacing: -.015em; }
.lib-backdrop.page .lib-head { display: block; padding: 12px 20px; }
.lib-lead { margin: 2px 0 0; font-size: 12.5px; color: var(--vm-ink-soft, #64748b); }
.lib-x { display: grid; place-items: center; width: 44px; height: 44px; border: none; border-radius: 6px; background: transparent; color: var(--vm-ink-soft, #64748b); cursor: pointer; }
.lib-x:hover { color: var(--vm-ink, #0f172a); }
.lib-x svg { width: 18px; height: 18px; }
.lib-tabs { display: flex; gap: 4px; padding: 0 14px; border-bottom: 1px solid var(--vm-line-2, #e5e7eb); }
.lib-tab { min-height: 44px; padding: 0 10px; border: none; border-bottom: 2px solid transparent; background: transparent; color: var(--vm-ink-soft, #64748b);
  font: inherit; font-size: 13.5px; font-weight: 500; cursor: pointer; }
.lib-tab.on { color: var(--vm-ink, #0f172a); border-bottom-color: var(--vm-violet, #4f46e5); }
.lib-body { flex: 1; min-height: 0; overflow-y: auto; padding: 16px 20px 24px; display: grid; gap: 14px; align-content: start; }
.lib-filters { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.lib-look { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0; font-size: 13px; color: var(--vm-ink, #0f172a); }
.lib-project :deep(.vch-pill) { min-height: 40px; border-radius: 8px; max-width: 240px; }
.lib-types { display: flex; flex-wrap: wrap; gap: 2px; padding: 3px; border: 1px solid var(--vm-line-2, #e5e7eb); border-radius: 8px; }
.lib-chip { min-height: 34px; padding: 0 12px; border: 0; border-radius: 6px; background: transparent; color: var(--vm-ink-soft, #64748b);
  font: inherit; font-size: 13px; font-weight: 500; cursor: pointer; }
.lib-chip:hover { color: var(--vm-ink, #0f172a); }
.lib-chip.on { background: var(--vm-surface-2, #f1f5f9); color: var(--vm-ink, #0f172a); box-shadow: inset 0 0 0 1px var(--vm-line, #dce3ee); }
.lib-field { display: grid; gap: 6px; min-width: 0; font-size: 12.5px; font-weight: 500; color: var(--vm-ink-soft, #64748b); }
.lib-search { flex: 1 1 200px; max-width: 360px; }
.lib-field input, .lib-field select, .lib-field textarea { width: 100%; min-height: 40px; box-sizing: border-box; padding: 8px 10px; border: 1px solid var(--vm-line, #e5e7eb);
  border-radius: 6px; background: var(--vm-surface-2, #fff); color: var(--vm-ink, #0f172a); font: inherit; font-size: 13.5px; font-weight: 400; }
.lib-grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(196px, 1fr)); gap: 22px 16px; }
/* A column whose buttons sit at the bottom: cards in one row line their buttons up whatever text is above. */
.lib-card { position: relative; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.lib-card > .lib-actions, .lib-card > .lib-use { margin-top: auto; padding-top: 6px; }
.lib-card > .lib-actions { flex-wrap: nowrap; }
.lib-card > .lib-actions .lib-btn { flex: 1 1 auto; justify-content: center; min-height: 34px; padding: 0 10px; font-size: 12.5px; }
.lib-card.picked .lib-thumb { outline: 2px solid var(--vm-violet, #4f46e5); outline-offset: 2px; }
.lib-thumb { width: 100%; aspect-ratio: 16/10; object-fit: cover; border-radius: 4px; background: #000; display: grid; place-items: center; color: #a7a8ae; font-size: 12px; }
.lib-name { font-size: 13px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lib-meta { margin: 0; font-size: 12px; color: var(--vm-ink-soft, #64748b); }
/* The thumbnail opens the preview: a quiet button the size of the picture, a play mark on videos. */
.lib-thumb-btn { position: relative; display: block; width: 100%; padding: 0; border: 0; border-radius: 4px; background: transparent; cursor: zoom-in; }
.lib-thumb-btn:focus-visible { outline: 2px solid var(--vm-violet, #4f46e5); outline-offset: 2px; }
.lib-thumb-btn:hover .lib-thumb { filter: brightness(1.08); }
/* Loading: a soft placeholder the size of the picture, with the app's loading shimmer (vmShimmer, style.css) that stops
   for reduced motion (ISSUE-9). */
.lib-thumb-btn.is-loading { overflow: hidden; }
.lib-thumb-btn.is-loading .lib-thumb { background: var(--vm-surface-2, #e5e7eb); }
.lib-thumb-btn.is-loading::after { content: ""; position: absolute; inset: 0; border-radius: 4px; pointer-events: none;
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, .12), transparent); transform: translateX(-100%); animation: vmShimmer 1.4s ease-in-out infinite; }
.lib-thumb-failed { border: 1px dashed var(--vm-line, #cbd5e1); background: var(--vm-surface, #f8fafc); color: var(--vm-ink-soft, #64748b); }
@media (prefers-reduced-motion: reduce) { .lib-thumb-btn.is-loading::after { animation: none; transform: none; background: transparent; } }
.lib-play { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); display: grid; place-items: center; width: 40px; height: 40px;
  border-radius: 999px; background: rgba(0, 0, 0, .55); color: #fff; pointer-events: none; }
.lib-play svg { width: 18px; height: 18px; margin-left: 2px; }
.lib-chat { font-size: 12px; color: var(--vs-accent-ink, var(--vm-violet-d, #4f46e5)); text-decoration: none; overflow: hidden; text-overflow: ellipsis;
  white-space: nowrap; }
.lib-chat:hover { text-decoration: underline; text-underline-offset: 2px; }
.lib-chat:focus-visible { outline: 2px solid var(--vm-violet, #4f46e5); outline-offset: 2px; }
.lib-origin { font-size: 12px; color: var(--vm-ink-soft, #64748b); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.lib-doc { display: grid; place-items: center; align-content: center; gap: 4px; background: var(--vm-surface-2, #f1f5f9); color: var(--vm-ink-soft, #64748b); }
.lib-doc svg { width: 34px; height: 34px; }
.lib-doc-ext { font-size: 11.5px; font-weight: 600; letter-spacing: .02em; color: var(--vm-ink, #0f172a); }
a.lib-btn { display: inline-flex; align-items: center; text-decoration: none; }
.lib-ing { font-size: 12px; color: var(--vs-accent-ink, var(--vm-violet-d, #4f46e5)); }
.lib-actions, .lib-use { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.lib-use { display: grid; }
.lib-btn { min-height: 36px; padding: 0 12px; border: 1px solid var(--vm-line, #e5e7eb); border-radius: 6px; background: transparent; color: var(--vm-ink, #0f172a);
  font: inherit; font-size: 13px; font-weight: 500; cursor: pointer; }
.lib-btn:hover:not(:disabled) { background: var(--vm-surface-2, #f1f5f9); }
.lib-btn.primary { background: var(--vm-violet-d, #4f46e5); color: #fff; border-color: transparent; font-weight: 600; }
.lib-btn.primary:hover:not(:disabled) { background: var(--vm-violet, #6366f1); }
.lib-btn.danger { background: #c53030; color: #fff; border-color: transparent; }
.lib-btn.wide { width: 100%; }
.lib-btn:disabled { opacity: .45; cursor: not-allowed; }
.lib-pick { position: absolute; top: 8px; left: 8px; z-index: 2; display: inline-flex; align-items: center; gap: 6px; min-height: 30px; padding: 0 9px; border: 1px solid #ffffff40; border-radius: 6px; background: #0b111bcc; font-size: 12px; color: #e6edf8; cursor: pointer; }
.lib-card.picked .lib-pick { background: var(--vm-violet-d, #4f46e5); border-color: transparent; }
.lib-pick:focus-within { outline: 2px solid var(--vm-violet, #4f46e5); outline-offset: 2px; }
.lib-pick input { width: 16px; height: 16px; accent-color: var(--vm-violet-d, #4f46e5); }
.lib-save { position: sticky; bottom: 0; display: grid; gap: 10px; padding: 14px; border: 1px solid var(--vm-line, #e5e7eb); border-radius: 8px;
  background: var(--vm-surface, #fff); box-shadow: var(--vm-shadow-m, 0 8px 22px rgba(15, 23, 42, .08)); }
.lib-save-title { margin: 0; font-weight: 600; font-size: 13.5px; }
.lib-btn { display: inline-flex; align-items: center; text-decoration: none; }
.lib-empty, .lib-error { margin: 0; max-width: 40em; font-size: 13.5px; line-height: 1.6; color: var(--vm-ink-soft, #64748b); }
.lib-error { color: var(--vs-bad-ink, #b91c1c); }
.lib-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.lib button:focus-visible, .lib input:focus-visible, .lib select:focus-visible, .lib textarea:focus-visible { outline: 2px solid var(--vm-violet, #4f46e5); outline-offset: 2px; }
@media (max-width: 1023px) { .lib-backdrop.page .lib-head { padding-left: calc(12px + var(--vs-bar-inset, 0px)); } }
@media (pointer: coarse) { .lib-btn, .lib-chip, .lib-pick, .lib-field input, .lib-field select { min-height: 44px; }
  .lib-chat { display: flex; align-items: center; min-height: 44px; } }
@media (max-width: 640px) {
  .lib-body { padding: 12px 16px 20px; }
  .lib-field input, .lib-field select, .lib-field textarea { font-size: 16px; }
  .lib-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 10px; }
  /* On a phone: Use fills the first row, the others share the row below, each label on one line. */
  .lib-card > .lib-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .lib-card > .lib-actions .lib-btn { padding: 0 4px; font-size: 12px; white-space: nowrap; }
  .lib-card > .lib-actions .lib-btn.primary { grid-column: 1 / -1; }
  .lib-search { max-width: none; }
}
@media (prefers-reduced-motion: reduce) { .lib * { transition: none !important; } }
</style>
