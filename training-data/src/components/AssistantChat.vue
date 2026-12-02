<script setup>
// The chat on Training Data's pages: the Training Assistant on the Agent page and on Auto-label, and a model's Try
// (agentic-docs/TRAINING_DATA_AGENT_CHAT_PLAN.md). THE ONE CHAT (ADM-1419, agentic-docs/ONE_CHAT_EVERYWHERE_PLAN.md):
// it is AADML's own chat, embedded (src/components/chat/EmbeddedChat.vue): the same store, Work timeline, answer,
// question and approval cards, labels card, task list and composer as AADML's Chat. This file only says what the page
// brings to it: who answers, the page's context, what may be attached, the page's own start, and its intro.
//
// Before the first message the page's greeting and suggestions sit around the message box (slots `intro` and `below`);
// once the conversation has anything in it, the conversation fills the column and the box stays at its foot.
import { computed, defineAsyncComponent, nextTick, ref, watch } from 'vue';

// AADML's chat (its store, timeline, cards, file viewer, icons and styles: ./embeddedChat.js) is loaded only when a
// page with a chat opens, never with the rest of Training Data.
const EmbeddedChat = defineAsyncComponent(() => import('./embeddedChat.js'));

// What may go with a message: photos (JPEG, PNG, WebP; four at most), and one MP4 for a model that watches video.
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const VIDEO_TYPE = 'video/mp4';
const MAX_PHOTOS = 4;
const MAX_BYTES = 20 * 1024 * 1024;

// startConversation: how a new conversation is made when the page makes it its own way (a model's Try: the Try agent
// bound to the model, ADM-1365), returning { conversation_id, agent_id }; else the first message makes one, as in Chat.
// assistantName: who answers, as the page names it. requestContext: the page's context sent with each message
// (Auto-label's batch configuration), untrusted data, never shown as the person's words.
// acceptsVideo / acceptsPhotos: what may be attached (a text-only chat model's Try takes nothing).
const props = defineProps({ agentId: { type: [Number, String], default: null }, requestContext: { type: String, default: '' },
  messagePlaceholder: { type: String, default: '' }, startConversation: { type: Function, default: null },
  assistantName: { type: String, default: 'Training Assistant' }, acceptsVideo: { type: Boolean, default: false },
  acceptsPhotos: { type: Boolean, default: true } });
// started: a new conversation was made (the page lists it); conversation: the one shown now, or null for a new one;
// empty: whether nothing is in the conversation yet (the page shows its start screen); settled: a turn ended.
const emit = defineEmits(['started', 'conversation', 'empty', 'settled']);
// The page puts a suggestion in the message box by setting the draft.
const draft = defineModel('draft', { default: '' });

const chatRef = ref(null);
const pageContext = computed(() => (props.requestContext ? { label: 'Auto Label', text: props.requestContext } : null));
const limits = computed(() => ({
  types: props.acceptsVideo ? [...PHOTO_TYPES, VIDEO_TYPE] : PHOTO_TYPES,
  max: props.acceptsVideo ? { 'image/*': MAX_PHOTOS, [VIDEO_TYPE]: 1 } : { 'image/*': MAX_PHOTOS },
  maxBytes: MAX_BYTES,
  words: props.acceptsVideo ? 'a JPEG, PNG or WebP photo, or an MP4 video' : 'a JPEG, PNG or WebP photo',
}));
const placeholder = computed(() => props.messagePlaceholder || `Message the ${props.assistantName}…`);

watch(draft, (text) => {
  if (!text) return;
  nextTick(() => chatRef.value?.setDraft(text));
  draft.value = '';                    // taken: the same suggestion can be picked again
});

defineExpose({
  newChat: () => chatRef.value?.newChat(),
  openConversation: (id) => chatRef.value?.openConversation(id),
  focus: () => chatRef.value?.focus(),
});
</script>

<template>
  <EmbeddedChat ref="chatRef" class="chat" :agent-id="agentId" :page-context="pageContext" :limits="limits"
                :allow-attachments="acceptsPhotos" :start-conversation="startConversation" :placeholder="placeholder"
                :label="`Conversation with the ${assistantName}`"
                @started="id => emit('started', id)" @conversation="id => emit('conversation', id)"
                @empty="value => emit('empty', value)" @settled="emit('settled')">
    <template #intro><div class="chat-intro"><slot name="intro" /></div></template>
    <template v-if="$slots.below" #below><slot name="below" /></template>
  </EmbeddedChat>
</template>

<style scoped>
/* The chat fills the column the page gives it; AADML's own type and colours draw inside it. */
.chat { flex: 1; min-height: 0; width: 100%; max-width: 860px; margin: 0 auto; font-family: var(--vm-font-sans, Inter, system-ui, sans-serif); color: var(--vm-ink); }
.chat-intro { margin: auto 0; }
</style>
