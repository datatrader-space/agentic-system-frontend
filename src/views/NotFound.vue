<template>
  <main class="nf" data-test="not-found">
    <Icon icon="lucide:file-question" class="nf-icon" aria-hidden="true" />
    <h1>Page not found</h1>
    <p>There is no page at <code>{{ route.path }}</code>. The link may be old or mistyped.</p>
    <router-link :to="home" class="nf-link">{{ inApp ? 'Go to your dashboard' : 'Go to the home page' }}</router-link>
  </main>
</template>
<script setup>
// Any address no route matches (an unknown /dashboard/... page showed a blank screen, 2026-11-30).
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { Icon } from '@iconify/vue'
const route = useRoute()
const inApp = computed(() => route.path.startsWith('/dashboard'))
const home = computed(() => (inApp.value ? '/dashboard' : '/'))
</script>
<style scoped>
.nf{display:grid;justify-items:center;gap:12px;max-width:520px;margin:12vh auto;padding:0 16px;text-align:center;color:var(--vm-ink,#0f172a)}
.nf-icon{width:48px;height:48px;color:var(--vm-ink-faint,#64748b)}
.nf h1{margin:0;font-size:24px;font-weight:700}
.nf p{margin:0;font-size:15px;line-height:1.6;color:var(--vm-ink-soft,#475569)}
.nf code{word-break:break-all}
.nf-link{min-height:44px;display:inline-flex;align-items:center;padding:0 16px;border-radius:8px;font-weight:600;color:#fff;background:var(--vm-accent,#4f46e5);text-decoration:none}
.nf-link:focus-visible{outline:2px solid var(--vm-accent,#4f46e5);outline-offset:2px}
</style>
