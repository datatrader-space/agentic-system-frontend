<!--
  Quick Test on the Agent Monitor page: a live chat with the agent being monitored. THE ONE CHAT (ADM-1419): it is the
  main chat, embedded (chat/EmbeddedChat.vue: the shared store, the Work timeline, questions and approvals inline, the
  task list and the composer), so a test turn looks and behaves exactly as it will for the person in Chat.

    <AgentQuickTestPanel :agent-id="agentId" @ran="refresh" />     `ran`: a test turn ended (the page reloads its runs)
-->
<template>
  <div class="qt flex h-full flex-col rounded-2xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04),0_1px_3px_rgba(16,24,40,0.06)] admin-subview">
    <!-- header -->
    <div class="flex items-center justify-between gap-2 border-b border-[#F2F4F7] px-4 py-3">
      <div class="flex items-center gap-2">
        <span class="grid h-8 w-8 place-items-center rounded-[10px] bg-blue-50 text-[#2563EB]">
          <FlaskConical :size="17" :stroke-width="2.1" />
        </span>
        <div>
          <h2 class="text-[14px] font-semibold leading-tight text-[#0F172A] admin-section-title">Quick Test</h2>
          <p class="text-[11px] leading-tight text-[#64748B]">
            <span class="inline-flex items-center gap-1" data-test="qt-connection">
              <span class="h-1.5 w-1.5 rounded-full" :class="connected ? 'bg-emerald-500' : 'bg-slate-300'" />
              {{ connected ? 'Connected' : 'Reconnecting…' }}
            </span>
          </p>
        </div>
      </div>
      <button
        type="button"
        class="rounded-lg px-2 py-1 text-[12px] font-medium text-[#64748B] hover:bg-slate-50 disabled:opacity-40"
        :disabled="!chat.messages.length || chat.isBusy"
        data-test="qt-clear"
        @click="clearChat"
      >
        Clear
      </button>
    </div>

    <EmbeddedChat
      ref="chatRef"
      class="qt-chat"
      :agent-id="agentId"
      placeholder="Message the agent…"
      label="Quick test conversation"
      @settled="emit('ran')"
    >
      <template #intro>
        <p class="py-10 text-center text-[13px] text-[#64748B]">Send a message to test this agent live.</p>
      </template>
    </EmbeddedChat>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { FlaskConical } from 'lucide-vue-next'
import { useChatStore } from '../../stores/useChatStore'
import EmbeddedChat from '../chat/EmbeddedChat.vue'

defineProps({
  agentId: { type: [String, Number], required: true },
})
const emit = defineEmits(['ran'])   // a test turn ended, so the page can refresh its runs

const chat = useChatStore()
const chatRef = ref(null)
const connected = computed(() => !chat.connectionLost)

function clearChat() { chatRef.value?.newChat?.() }
</script>

<style scoped>
.qt-chat { flex: 1; min-height: 0; padding: 12px 14px; }
</style>
