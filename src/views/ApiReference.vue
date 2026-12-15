<template>
  <main class="apiref-page">
    <section class="apiref-main">
      <RouterLink to="/dashboard/help-center/documentation" class="back-link">
        <Icon icon="lucide:arrow-left" /> Documentation
      </RouterLink>

      <header class="apiref-head">
        <div>
          <h1>API Reference</h1>
          <p>Stable, developer-facing endpoints. Curated — internal and admin routes are not listed.</p>
        </div>
        <div class="search">
          <Icon icon="lucide:search" />
          <input v-model="query" type="search" placeholder="Filter endpoints…" />
        </div>
      </header>

      <section class="auth-notes" aria-label="How requests are authenticated">
        <h2>How requests are authenticated</h2>
        <ul>
          <li><strong>Inside the app:</strong> requests use your signed-in session (cookie and CSRF token) and an <code>X-Workspace-ID</code> header. A workspace you cannot open is refused with <code>403 workspace_access_denied</code>.</li>
          <li><strong>Agent channels</strong> (the webhook, chat tokens and the WebSocket chat): use the agent's key and run in the agent's workspace.</li>
          <li><strong>Outside AI clients</strong> connect to the MCP server at <code>/api/mcp/</code> with OAuth.</li>
        </ul>
      </section>

      <div v-if="loading" class="empty">Loading reference…</div>
      <div v-else-if="!filteredGroups.length" class="empty">
        <Icon icon="lucide:plug" />
        <p>No documented endpoints match.</p>
      </div>

      <section v-for="group in filteredGroups" :key="group.name" class="api-group">
        <h2>{{ group.name }}</h2>
        <article v-for="ep in group.endpoints" :key="ep.method + ep.path" class="endpoint">
          <button class="ep-head" @click="toggle(ep)">
            <span :class="['method', ep.method.toLowerCase()]">{{ ep.method }}</span>
            <code class="path">{{ ep.path }}</code>
            <span :class="['badge', 'stab-' + ep.stability]">{{ ep.stability }}</span>
            <span class="badge auth" v-if="ep.auth_required"><Icon icon="lucide:lock" /> auth</span>
            <span class="badge auth open" v-else><Icon icon="lucide:globe" /> public</span>
            <Icon class="chev" :icon="isOpen(ep) ? 'lucide:chevron-down' : 'lucide:chevron-right'" />
          </button>

          <p class="ep-summary">{{ ep.summary }}</p>

          <div v-if="isOpen(ep)" class="ep-detail">
            <p v-if="ep.description" class="ep-desc">{{ ep.description }}</p>

            <div v-if="ep.parameters && ep.parameters.length" class="block">
              <h3>Parameters</h3>
              <ul class="params">
                <li v-for="p in ep.parameters" :key="p.name">
                  <code>{{ p.name }}</code>
                  <span class="pin">{{ p.in }}</span>
                  <span v-if="p.required" class="req">required</span>
                  <span class="pdesc">{{ p.description }}</span>
                </li>
              </ul>
            </div>

            <div v-if="ep.request_example" class="block">
              <h3>Request body</h3>
              <pre><code>{{ pretty(ep.request_example) }}</code></pre>
            </div>

            <div v-if="ep.response_example" class="block">
              <h3>Response</h3>
              <pre><code>{{ pretty(ep.response_example) }}</code></pre>
            </div>

            <div v-if="ep.responses && ep.responses.length" class="block">
              <h3>Status codes</h3>
              <span v-for="code in ep.responses" :key="code" class="status-code">{{ code }}</span>
            </div>
          </div>
        </article>
      </section>
    </section>
  </main>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import { Icon } from '@iconify/vue'
import api from '../services/api'

const groups = ref([])
const loading = ref(true)
const query = ref('')
const open = ref(new Set())

function key(ep) { return ep.method + ' ' + ep.path }
function isOpen(ep) { return open.value.has(key(ep)) }
function toggle(ep) {
  const k = key(ep)
  const s = new Set(open.value)
  s.has(k) ? s.delete(k) : s.add(k)
  open.value = s
}
function pretty(v) {
  try { return JSON.stringify(v, null, 2) } catch { return String(v) }
}

const filteredGroups = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return groups.value
  return groups.value
    .map(g => ({ ...g, endpoints: g.endpoints.filter(e => `${e.method} ${e.path} ${e.summary}`.toLowerCase().includes(q)) }))
    .filter(g => g.endpoints.length)
})

onMounted(async () => {
  try {
    const { data } = await api.getApiReference()
    groups.value = data?.groups || []
  } catch (e) { /* empty state */ }
  loading.value = false
})
</script>

<style scoped>
.apiref-page { min-height: 100%; padding: 30px 34px 56px; background: var(--vm-surface-soft); color: var(--vm-ink); }
.apiref-main { max-width: 960px; margin: 0 auto; }
.back-link { display: inline-flex; align-items: center; gap: 6px; color: var(--vm-link); font-size: 12.5px; font-weight: 800; text-decoration: none; margin-bottom: 16px; }
.back-link svg { width: 15px; height: 15px; }
.apiref-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; margin-bottom: 24px; }
.apiref-head h1 { margin: 0; font-size: 24px; font-weight: 850; }
.apiref-head p { margin: 7px 0 0; color: var(--vm-ink-faint); font-size: 13px; max-width: 520px; }
.search { display: flex; align-items: center; gap: 10px; height: 40px; border: 1px solid var(--vm-line-2); border-radius: 10px; background: var(--vm-surface); padding: 0 14px; min-width: 260px; }
.search svg { width: 16px; height: 16px; color: var(--vm-ink-faint); }
.search input { border: 0; outline: 0; flex: 1; font-size: 13px; background: transparent; }
.api-group { margin-bottom: 28px; }
.api-group > h2 { margin: 0 0 12px; font-size: 14px; font-weight: 850; color: var(--vm-ink-soft); text-transform: uppercase; letter-spacing: .04em; }
.endpoint { border: 1px solid var(--vm-line-2); border-radius: 11px; background: var(--vm-surface); padding: 14px 16px; margin-bottom: 10px; box-shadow: 0 1px 2px rgba(15, 23, 42, .03); }
.ep-head { display: flex; align-items: center; gap: 10px; width: 100%; border: 0; background: transparent; cursor: pointer; padding: 0; text-align: left; }
.method { display: inline-grid; place-items: center; min-width: 52px; height: 24px; border-radius: 6px; font-size: 11px; font-weight: 850; padding: 0 8px; }
.method.get { background: var(--vm-green-soft); color: var(--vm-green-ink); }
.method.post { background: var(--vm-surface-soft); color: var(--vm-link); }
.method.put, .method.patch { background: var(--vm-amber-soft); color: var(--vm-amber-ink); }
.method.delete { background: var(--vm-red-soft); color: var(--vm-red-ink); }
.path { flex: 1; min-width: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; color: var(--vm-ink); font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.badge { display: inline-flex; align-items: center; gap: 4px; border-radius: 6px; padding: 3px 8px; font-size: 10.5px; font-weight: 850; text-transform: capitalize; }
.badge svg { width: 11px; height: 11px; }
.stab-stable { background: var(--vm-green-soft); color: var(--vm-green-ink); }
.stab-beta { background: var(--vm-surface-soft); color: var(--vm-link); }
.stab-deprecated { background: var(--vm-red-soft); color: var(--vm-red-ink); }
.auth { background: var(--vm-surface-soft); color: var(--vm-ink-soft); }
.auth.open { background: var(--vm-surface-soft); color: var(--vm-teal-ink); }
.chev { width: 16px; height: 16px; color: var(--vm-ink-faint); }
.ep-summary { margin: 10px 0 0; color: var(--vm-ink-faint); font-size: 12.5px; }
.ep-detail { margin-top: 14px; border-top: 1px solid var(--vm-line-2); padding-top: 14px; }
.ep-desc { margin: 0 0 12px; color: var(--vm-ink-soft); font-size: 13px; line-height: 1.55; }
.block { margin-top: 14px; }
.block h3 { margin: 0 0 8px; font-size: 11.5px; font-weight: 850; text-transform: uppercase; letter-spacing: .04em; color: var(--vm-ink-faint); }
.params { list-style: none; margin: 0; padding: 0; display: grid; gap: 7px; }
.params li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 12.5px; }
.params code { background: var(--vm-surface-soft); padding: 2px 7px; border-radius: 5px; font-size: 12px; font-weight: 700; }
.pin { color: var(--vm-ink-faint); font-size: 11px; }
.req { color: var(--vm-red-ink); font-size: 10.5px; font-weight: 800; }
.pdesc { color: var(--vm-ink-faint); }
pre { margin: 0; background: #0f172a; color: #e2e8f0; border-radius: 9px; padding: 14px 16px; overflow: auto; font-size: 12px; line-height: 1.6; }
.status-code { display: inline-block; margin-right: 6px; border-radius: 6px; background: var(--vm-surface-soft); padding: 3px 9px; font-size: 11.5px; font-weight: 800; color: var(--vm-ink-soft); }
.auth-notes { margin: 0 0 24px; border: 1px solid var(--vm-line-2); border-radius: 10px; background: var(--vm-surface); padding: 14px 18px; }
.auth-notes h2 { margin: 0 0 8px; color: var(--vm-ink); font-size: 14px; font-weight: 850; }
.auth-notes ul { margin: 0; padding-left: 18px; display: grid; gap: 6px; color: var(--vm-ink-soft); font-size: 12.5px; line-height: 1.55; }
.auth-notes code { font-size: 11.5px; background: var(--vm-surface-soft); padding: 1px 5px; border-radius: 4px; }
.empty { display: grid; place-items: center; gap: 10px; padding: 50px 0; color: var(--vm-ink-faint); font-size: 13px; }
.empty svg { width: 32px; height: 32px; color: #cbd5e1; }
@media (max-width: 680px) {
  .apiref-page { padding: 22px 16px 56px; }
  .apiref-head { flex-direction: column; }
  .search { width: 100%; }
}
</style>
