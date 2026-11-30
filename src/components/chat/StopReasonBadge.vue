<template>
  <!-- Why the run ended (backend-determined stop reason + confidence). Nothing for an ordinary end. -->
  <div v-if="badge" class="mt-1.5" data-test="stop-badge">
    <span class="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full ring-1"
          :class="[badge.tone.bg, badge.tone.text, badge.tone.ring]" :title="badge.title">
      <span class="w-1.5 h-1.5 rounded-full" :class="badge.tone.dot"></span>
      {{ badge.label }}
      <span class="opacity-60">· {{ badge.confidence }}</span>
    </span>
  </div>
</template>

<script setup>
// The stop-reason badge, shared by the main chat's ChatMessage and the Let's Code chat.
import { computed } from 'vue'
import { stopReasonBadge } from '../../composables/stopReason'

const props = defineProps({
  stopReason: { type: String, default: '' },
  confidence: { type: [String, Number], default: null },
})
const badge = computed(() => stopReasonBadge(props.stopReason, props.confidence))
</script>
