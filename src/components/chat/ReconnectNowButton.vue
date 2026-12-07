<template>
  <button type="button" class="reconnect-now" @click="chat.reconnectNow()">Reconnect now</button>
</template>

<script setup>
// "Reconnect now": the chat socket keeps retrying on its own and never gives up; after a few failures in a row the
// chat shows this, and the person can make it try now (the store's reconnectNow: at once, with a fresh backoff).
// One button for every chat that shows the connection: the main chat and Let's Code (ADM-1484).
import { useChatStore } from '@/stores/useChatStore'

const chat = useChatStore()
</script>

<style scoped>
.reconnect-now {
  padding: 3px 10px; border: 1px solid var(--vm-border, var(--vm-line-2)); border-radius: 999px;
  background: transparent; color: var(--vm-text, var(--vm-ink)); font: inherit; font-weight: 600; cursor: pointer;
  touch-action: manipulation; transition: background-color .15s;
}
.reconnect-now:hover { background: var(--vm-bg-soft, var(--vm-surface-soft)); }
.reconnect-now:focus-visible { outline: 2px solid var(--vm-focus, var(--vm-accent, #2E90FA)); outline-offset: 2px; }
@media (max-width: 640px) { .reconnect-now { min-height: 44px; } }
@media (prefers-reduced-motion: reduce) { .reconnect-now { transition: none; } }
</style>
