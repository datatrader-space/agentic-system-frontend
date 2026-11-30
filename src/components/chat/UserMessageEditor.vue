<template>
  <!-- Edit the person's message and send it again: Enter saves, Shift+Enter is a new line, Esc cancels. -->
  <div class="user-edit" data-test="user-edit">
    <textarea ref="area" v-model="text" class="user-edit-area" rows="2" aria-label="Edit your message"
              @keydown="onKey" @input="grow"></textarea>
    <div class="user-edit-actions">
      <button type="button" class="ue-cancel" @click="emit('cancel')">Cancel</button>
      <button type="button" class="ue-save" :disabled="!text.trim()" @click="save">Save &amp; submit</button>
    </div>
  </div>
</template>

<script setup>
// The message editor, shared by the main chat's ChatMessage and the Let's Code chat. `save` gives the new text.
import { nextTick, onMounted, ref } from 'vue'

const props = defineProps({ initial: { type: String, default: '' } })
const emit = defineEmits(['save', 'cancel'])
const text = ref(props.initial)
const area = ref(null)
function grow() {
  const el = area.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = Math.min(el.scrollHeight, 240) + 'px'
}
function save() {
  const t = text.value.trim()
  if (t) emit('save', t)
}
function onKey(e) {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save() }
  else if (e.key === 'Escape') emit('cancel')
}
onMounted(async () => { await nextTick(); area.value?.focus(); grow() })
</script>

<style scoped>
/* Viewport-based width (not %-of-auto-parent, which would collapse). */
.user-edit { width: min(520px, 70vw); }
.user-edit-area {
  width: 100%;
  border: 1.5px solid var(--vm-sky, #0ea5e9);
  border-radius: 14px;
  padding: 10px 13px;
  font-size: 0.9375rem;
  font-family: inherit;
  line-height: 1.5;
  color: var(--vm-ink, var(--vm-ink));
  background: var(--vm-surface);
  outline: none;
  resize: none;
  box-shadow: 0 0 0 4px rgba(14, 165, 233, .12);
}
.user-edit-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px; }
.ue-cancel, .ue-save {
  font-size: 0.8125rem; font-weight: 600; padding: 6px 14px; border-radius: 9px; cursor: pointer;
  border: 1px solid var(--vm-line, var(--vm-line-2));
}
.ue-cancel { background: var(--vm-surface); color: var(--vm-ink-soft); }
.ue-cancel:hover { background: var(--vm-surface-soft); }
.ue-save { background: var(--vm-g-brand); color: #fff; border-color: transparent; }
.ue-save:disabled { opacity: .5; cursor: not-allowed; }
</style>
