<template>
  <div class="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
    <div class="bg-white rounded-2xl shadow-xl max-w-lg w-full max-h-[90vh] overflow-y-auto">
      <!-- Header -->
      <div class="px-6 py-5 border-b border-slate-100 flex justify-between items-start">
        <div>
          <h2 class="text-lg font-bold text-slate-900">{{ isEditMode ? 'Edit' : 'Add a' }} tool server</h2>
          <p class="text-[13px] text-slate-500 mt-0.5">Connect an MCP server to give your agents more tools.</p>
        </div>
        <button @click="$emit('close')" class="text-slate-400 hover:text-slate-600 text-2xl leading-none">&times;</button>
      </div>

      <div class="p-6 space-y-5">
        <!-- Step 1: choose type -->
        <div>
          <label class="block text-[13px] font-semibold text-slate-700 mb-2">How do you connect to it?</label>
          <!-- A local program is a command the SERVER runs; only a platform admin may add one (the API
               refuses anyone else). It is shown to a non-admin only when they are viewing such a server. -->
          <div class="grid gap-3" :class="showLocalMode ? 'grid-cols-2' : 'grid-cols-1'">
            <button type="button" @click="form.mode = 'hosted'"
              class="text-left px-4 py-3 rounded-xl border-2 transition-colors"
              :class="form.mode === 'hosted' ? 'border-indigo-500 bg-indigo-50/40' : 'border-slate-200 hover:border-slate-300'">
              <div class="text-[13px] font-semibold text-slate-800">🌐 Hosted (URL)</div>
              <div class="text-[11px] text-slate-500 mt-0.5">A server you reach over the web.</div>
            </button>
            <button v-if="showLocalMode" type="button" @click="form.mode = 'local'"
              class="text-left px-4 py-3 rounded-xl border-2 transition-colors"
              :class="form.mode === 'local' ? 'border-indigo-500 bg-indigo-50/40' : 'border-slate-200 hover:border-slate-300'">
              <div class="text-[13px] font-semibold text-slate-800">💻 Local program</div>
              <div class="text-[11px] text-slate-500 mt-0.5">Runs a command on the server. Advanced.</div>
            </button>
          </div>
        </div>

        <!-- Name -->
        <div>
          <label class="block text-[13px] font-semibold text-slate-700 mb-1">Name</label>
          <input v-model="form.name" type="text" placeholder="e.g. My Company API"
            class="w-full px-3 py-2 text-[14px] border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 focus:outline-none">
        </div>

        <!-- Hosted path -->
        <template v-if="form.mode === 'hosted'">
          <div>
            <label class="block text-[13px] font-semibold text-slate-700 mb-1">Server URL</label>
            <input v-model="form.endpoint_url" type="url" placeholder="https://example.com/mcp"
              class="w-full px-3 py-2 text-[14px] border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 focus:outline-none font-mono">
          </div>

          <!-- Auth -->
          <div>
            <label class="block text-[13px] font-semibold text-slate-700 mb-1">Does it need a key?</label>
            <select v-model="form.auth.type" @change="headersTouched = true"
              class="w-full px-3 py-2 text-[14px] border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 focus:outline-none bg-white">
              <option value="none">No — it's open</option>
              <option value="oauth">OAuth — sign in</option>
              <option value="bearer">Bearer token</option>
              <option value="api_key">API key (header)</option>
              <option value="custom">Custom header</option>
            </select>
            <p v-if="isEditMode && form.auth.type === 'none'" class="text-[11px] text-slate-400 mt-1">
              Existing credentials are kept unless you choose a type and enter a new value.
            </p>
            <!-- OAuth connect: sign in to the server instead of pasting a key -->
            <div v-if="form.auth.type === 'oauth'" class="mt-2">
              <div v-if="oauth.connected"
                class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-[13px] text-emerald-700">
                <span><span>✅</span> Connected — you can add the server now.</span>
                <button type="button" @click="oauth.connected = false; oauth.connectionId = null"
                  class="text-[12px] font-semibold text-slate-500 hover:text-slate-700">Reconnect</button>
              </div>
              <template v-else>
                <button type="button" @click="startOauth"
                  :disabled="!form.endpoint_url.trim() || oauth.busy"
                  class="w-full px-3 py-2 text-[14px] font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed">
                  {{ oauth.busy ? 'Waiting for authorization…' : 'Connect with OAuth' }}
                </button>
                <p v-if="oauth.error" class="text-[12px] text-red-600 mt-1.5">{{ oauth.error }}</p>
                <p v-else class="text-[11px] text-slate-400 mt-1.5">
                  Enter the server URL above, then Connect — its sign-in page opens in a new window.
                </p>
                <!-- Advanced: for servers without automatic client registration -->
                <button type="button" @click="oauth.showManual = !oauth.showManual"
                  class="text-[11px] font-semibold text-indigo-600 hover:text-indigo-700 mt-1.5">
                  {{ oauth.showManual ? 'Hide' : 'Server needs a client ID?' }}
                </button>
                <input v-if="oauth.showManual" v-model="oauth.clientId" autocomplete="off" type="text"
                  placeholder="Client ID (optional — only if auto-registration fails)"
                  class="w-full mt-1.5 px-3 py-2 text-[13px] border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500 font-mono">
              </template>
            </div>
            <div v-else-if="form.auth.type !== 'none'" class="mt-2 space-y-2">
              <input v-if="form.auth.type === 'api_key' || form.auth.type === 'custom'"
                v-model="form.auth.header_name" @input="headersTouched = true" type="text"
                :placeholder="form.auth.type === 'api_key' ? 'Header name (e.g. X-API-Key)' : 'Header name (e.g. Authorization)'"
                class="w-full px-3 py-2 text-[14px] border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 focus:outline-none font-mono">
              <input v-model="form.auth.token" @input="headersTouched = true" type="password" autocomplete="new-password"
                placeholder="Paste the token / key"
                class="w-full px-3 py-2 text-[14px] border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 focus:outline-none font-mono">
            </div>
          </div>

          <!-- Extra headers — for things like ngrok-skip-browser-warning that must be sent on every
               request (in addition to auth). -->
          <div>
            <label class="block text-[13px] font-semibold text-slate-700 mb-1">
              Extra headers <span class="text-[11px] font-normal text-slate-400">— optional</span>
            </label>
            <p class="text-[11px] text-slate-400 mb-2 leading-snug">
              Sent on every request. Use this for things like
              <code class="bg-slate-100 px-1 rounded">ngrok-skip-browser-warning</code> = <code class="bg-slate-100 px-1 rounded">true</code>.
            </p>
            <div v-for="(row, i) in form.extraHeaders" :key="i" class="flex gap-2 mb-2">
              <input v-model="row.name" @input="headersTouched = true" type="text" placeholder="Header name"
                class="flex-1 px-3 py-2 text-[13px] border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500 font-mono">
              <input v-model="row.value" @input="headersTouched = true" type="text" placeholder="value"
                class="flex-1 px-3 py-2 text-[13px] border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500 font-mono">
              <button type="button" @click="form.extraHeaders.splice(i, 1); headersTouched = true" class="px-2 text-slate-400 hover:text-red-500">✕</button>
            </div>
            <button type="button" @click="form.extraHeaders.push({ name: '', value: '' }); headersTouched = true"
              class="text-[12px] font-semibold text-indigo-600 hover:text-indigo-700">+ Add header</button>
          </div>
        </template>

        <!-- Local path -->
        <template v-else>
          <div>
            <label class="block text-[13px] font-semibold text-slate-700 mb-1">Command</label>
            <input v-model="form.command" type="text" placeholder="npx"
              class="w-full px-3 py-2 text-[14px] border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 focus:outline-none font-mono">
            <p class="text-[11px] text-slate-400 mt-1">The program to run, e.g. <code class="bg-slate-100 px-1 rounded">npx</code>, <code class="bg-slate-100 px-1 rounded">uvx</code>, <code class="bg-slate-100 px-1 rounded">python</code>.</p>
          </div>
          <div>
            <label class="block text-[13px] font-semibold text-slate-700 mb-1">Arguments</label>
            <textarea v-model="argsText" rows="3" placeholder="-y&#10;@modelcontextprotocol/server-github"
              class="w-full px-3 py-2 text-[13px] border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 focus:outline-none font-mono"></textarea>
            <p class="text-[11px] text-slate-400 mt-1">One per line.</p>
          </div>
          <!-- Simple env vars (key/value) -->
          <div>
            <label class="block text-[13px] font-semibold text-slate-700 mb-1">Keys &amp; secrets <span class="text-[11px] font-normal text-slate-400">— optional</span></label>
            <div v-for="(row, i) in form.envVars" :key="i" class="flex gap-2 mb-2">
              <input v-model="row.key" type="text" placeholder="GITHUB_TOKEN"
                class="flex-1 px-3 py-2 text-[13px] border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500 font-mono">
              <input v-model="row.value" type="password" autocomplete="new-password" placeholder="value"
                class="flex-1 px-3 py-2 text-[13px] border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500 font-mono">
              <button type="button" @click="form.envVars.splice(i, 1)" class="px-2 text-slate-400 hover:text-red-500">✕</button>
            </div>
            <button type="button" @click="form.envVars.push({ key: '', value: '' })" class="text-[12px] font-semibold text-indigo-600 hover:text-indigo-700">+ Add</button>
          </div>
        </template>

        <!-- Description (optional, both) -->
        <div>
          <label class="block text-[13px] font-semibold text-slate-700 mb-1">What is it for? <span class="text-[11px] font-normal text-slate-400">— optional</span></label>
          <input v-model="form.description" type="text" placeholder="Short description"
            class="w-full px-3 py-2 text-[14px] border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 focus:outline-none">
        </div>

        <!-- Tool discovery (both) — how the agent runtime keeps this server's tools fresh -->
        <div>
          <label class="block text-[13px] font-semibold text-slate-700 mb-1">Tool discovery <span class="text-[11px] font-normal text-slate-400">— how the agent refreshes this server's tools</span></label>
          <select v-model="form.discovery_mode"
            class="w-full px-3 py-2 text-[14px] border border-slate-200 rounded-lg bg-white focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 focus:outline-none">
            <option value="hybrid">Hybrid — cache, re-check when stale (recommended)</option>
            <option value="dynamic">Dynamic — re-check every run (freshest, slight latency)</option>
            <option value="cached">Cached — only on manual / scheduled refresh</option>
          </select>
          <div v-if="form.discovery_mode === 'hybrid'" class="mt-2 flex items-center gap-2">
            <span class="text-[12px] text-slate-600">Refresh after</span>
            <input v-model.number="form.tools_cache_ttl_minutes" type="number" min="1" placeholder="15"
              class="w-20 px-2 py-1.5 text-[13px] border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 focus:outline-none">
            <span class="text-[12px] text-slate-500">minutes <span class="text-slate-400">(blank = default 15)</span></span>
          </div>
        </div>

        <!-- Result -->
        <div v-if="testResult" class="p-3 rounded-xl text-[13px]"
          :class="testResult.success ? 'bg-emerald-50 border border-emerald-200' : 'bg-red-50 border border-red-200'">
          <p class="font-semibold" :class="testResult.success ? 'text-emerald-800' : 'text-red-800'">
            {{ testResult.success ? '✓ Connected' : '✗ Could not connect' }}
          </p>
          <p :class="testResult.success ? 'text-emerald-700' : 'text-red-700'">{{ testResult.message }}</p>
          <ul v-if="testResult.remediation?.steps" class="list-disc ml-4 mt-1 text-red-600 text-[12px]">
            <li v-for="(s, i) in testResult.remediation.steps" :key="i">{{ s }}</li>
          </ul>
        </div>
      </div>

      <!-- Footer -->
      <div class="px-6 py-4 border-t border-slate-100 flex justify-end gap-3">
        <template v-if="savedOk">
          <button @click="finish" class="px-5 py-2 bg-slate-900 text-white rounded-lg text-[13px] font-semibold hover:bg-slate-800">Done</button>
        </template>
        <template v-else>
          <button @click="$emit('close')" class="px-4 py-2 text-slate-700 bg-slate-100 rounded-lg text-[13px] font-semibold hover:bg-slate-200">Cancel</button>
          <button @click="handleSubmit" :disabled="saving || !canSave"
            class="px-5 py-2 bg-indigo-600 text-white rounded-lg text-[13px] font-semibold hover:bg-indigo-700 disabled:opacity-50">
            {{ saving ? 'Connecting…' : (isEditMode ? 'Save changes' : 'Add server') }}
          </button>
        </template>
      </div>
    </div>
  </div>
</template>

<script>
import { ref, reactive, computed, watch, onMounted, onUnmounted } from 'vue'
import { useOAuthPopup } from '@/composables/useOAuthPopup'
import api from '../../services/api'
import { notify } from '@/composables/useNotify'

// Reverse-map an existing env_config (when present) into the friendly auth picker.
function deriveAuth(env) {
  for (const [k, v] of Object.entries(env || {})) {
    if (k.toLowerCase() === 'authorization') {
      if (typeof v === 'string' && v.startsWith('Bearer ')) return { type: 'bearer', token: '', header_name: '' }
      return { type: 'custom', header_name: 'Authorization', token: '' }
    }
    if (k.toUpperCase().startsWith('HEADER_')) return { type: 'api_key', header_name: k.slice(7), token: '' }
  }
  return { type: 'none', token: '', header_name: '' }
}

export default {
  name: 'MCPServerModal',
  props: { server: { type: Object, default: null } },
  emits: ['close', 'saved'],
  setup(props, { emit }) {
    const saving = ref(false)
    const savedOk = ref(false)
    const testResult = ref(null)
    const headersTouched = ref(false)
    const isEditMode = computed(() => !!props.server)

    const s = props.server || {}
    const form = reactive({
      mode: (s.transport_type === 'stdio') ? 'local' : 'hosted',
      name: s.name || '',
      description: s.description || '',
      endpoint_url: s.endpoint_url || '',
      command: s.command || '',
      auth: deriveAuth(s.env_config),
      // Extra request headers (hosted) beyond the single auth header. The FIRST HEADER_*/Authorization
      // is treated as auth (deriveAuth); any others would be extra — but env_config isn't returned in
      // the safe dict, so on edit these start empty and are re-entered if changed.
      extraHeaders: [],
      envVars: Object.entries(s.env_config || {})
        .filter(([k]) => k.toLowerCase() !== 'authorization' && !k.toUpperCase().startsWith('HEADER_'))
        .map(([key]) => ({ key, value: '' })),
      // Tool-discovery freshness — how the agent runtime refreshes THIS server's tools before use.
      discovery_mode: s.discovery_mode || 'hybrid',
      tools_cache_ttl_minutes: s.tools_cache_ttl_minutes || null,
    })

    const argsText = computed({
      get: () => (Array.isArray(s.args) && !form._argsEdited ? s.args.join('\n') : (form._argsRaw ?? '')),
      set: (val) => { form._argsRaw = val; form._argsEdited = true },
    })
    const argsArray = () => (form._argsEdited ? (form._argsRaw || '') : (Array.isArray(s.args) ? s.args.join('\n') : ''))
      .split('\n').map(a => a.trim()).filter(Boolean)

    // ── MCP OAuth connect ──────────────────────────────────────────────────────────────────────
    const oauth = reactive({ connected: false, busy: false, error: '', connectionId: null, showManual: false, clientId: '' })
    let _pollIv = null
    function _clearPoll() { if (_pollIv) { clearInterval(_pollIv); _pollIv = null } }
    function _finishOauth(connId) {
      if (oauth.connected) return                 // dedupe: poll vs postMessage
      _clearPoll()
      oauth.busy = false; oauth.connected = true; oauth.connectionId = connId; oauth.error = ''
      // Authorizing IS the last thing the user has to supply, so finish the job rather than parking them
      // on a half-done form. Previously this only flipped a green "Connected — you can add the server now"
      // banner at the TOP of a scrolling dialog while the actual "Add server" button sat below the fold:
      // the popup closed, the banner said connected, and people reasonably stopped there — so the server
      // was never created, no toast fired, and the connector list stayed empty. Auto-submitting removes
      // the step that was being missed.
      // Guarded on `canSave` because OAuth can only have been started from a valid name + URL; if some
      // other field is somehow incomplete, fall back to the manual button rather than firing a doomed POST.
      if (!isEditMode.value && canSave.value && !savedOk.value && !saving.value) handleSubmit()
    }
    // Fail closed: without proof of platform admin, the local-program option stays hidden.
    const isPlatformAdmin = ref(false)
    const showLocalMode = computed(() => isPlatformAdmin.value || form.mode === 'local')
    onMounted(() => {
      api.getCurrentUser()
        .then(({ data }) => { isPlatformAdmin.value = !!(data?.user?.is_platform_admin ?? data?.is_platform_admin) })
        .catch(() => { isPlatformAdmin.value = false })
    })
    onUnmounted(() => { _clearPoll() })
    // Changing the URL invalidates any prior connection (tokens are bound to the server URL).
    watch(() => form.endpoint_url, () => { _clearPoll(); oauth.connected = false; oauth.connectionId = null; oauth.error = ''; oauth.busy = false })

    // The popup's postMessage is usually severed by the browser's Cross-Origin-Opener-Policy after a
    // cross-origin OAuth redirect, so the connection status is polled while the popup is open (backend =
    // source of truth). The shared popup flow (useOAuthPopup) opens the window inside the click and always
    // settles: message, closed popup (then the server is asked once more) or timeout.
    function _startStatusPoll(connId) {
      _clearPoll()
      _pollIv = setInterval(async () => {
        try {
          const { data: st } = await api.mcpOauthStatus(connId)
          if (st?.connected) return _finishOauth(connId)
          if (st?.status === 'error') { _clearPoll(); oauth.busy = false; oauth.error = st.error || 'Authorization failed.' }
        } catch { /* keep polling */ }
      }, 2000)
    }
    const oauthPopup = useOAuthPopup()
    async function startOauth() {
      if (oauth.busy) return
      _clearPoll()
      oauth.error = ''; oauth.connected = false; oauth.connectionId = null; oauth.busy = true
      let connId = null
      try {
        const result = await oauthPopup.run(async () => {
          const _body = { endpoint_url: form.endpoint_url.trim(), name: form.name.trim() }
          if (oauth.clientId.trim()) _body.client_id = oauth.clientId.trim()   // manual client fallback (no DCR)
          let res
          try {
            res = await api.mcpOauthInitiate(_body)
          } catch (e) {
            throw new Error(e.response?.data?.error || e.message || 'Could not start OAuth for this server.', { cause: e })
          }
          const url = res.data && res.data.authorize_url
          connId = (res.data && res.data.connection_id) || null
          if (!url) throw new Error('No authorization URL returned.')
          if (connId) _startStatusPoll(connId)
          return url
        }, {
          name: 'mcp_oauth',
          features: 'width=560,height=720',
          messageTypes: ['mcp_oauth_result'],
          isSuccess: (d) => !!(d?.ok && d.connection_id),
          timeoutMs: 300000,
          verify: async () => {
            if (!connId) return false
            const { data: st } = await api.mcpOauthStatus(connId)
            return !!st?.connected
          },
        })
        if (result.status === 'cancelled') return
        if (result.ok) {
          _finishOauth(result.data?.connection_id || connId)
        } else if (!oauth.connected) {
          _clearPoll()
          oauth.error = result.status === 'blocked'
            ? 'Popup blocked — allow popups for this site and try again.'
            : (result.error || 'Authorization failed.')
        }
      } finally {
        if (!oauth.connected) _clearPoll()
        oauth.busy = false
      }
    }

    const canSave = computed(() => {
      if (!form.name.trim()) return false
      if (form.mode === 'local') return !!form.command.trim()
      if (!form.endpoint_url.trim()) return false
      if (form.auth.type === 'oauth') return oauth.connected   // must complete the sign-in first
      return true
    })

    function buildPayload() {
      // Tool-discovery freshness — sent on every branch. Empty TTL → omit (backend falls back to default).
      const discovery = { discovery_mode: form.discovery_mode }
      if (form.discovery_mode === 'hybrid' && form.tools_cache_ttl_minutes) {
        discovery.tools_cache_ttl_minutes = Number(form.tools_cache_ttl_minutes)
      }
      if (form.mode === 'hosted') {
        const p = { name: form.name, description: form.description, transport_type: 'http', endpoint_url: form.endpoint_url, ...discovery }
        // OAuth: auth is handled server-side via the linked connection — send its id, not a key/header set.
        if (form.auth.type === 'oauth') {
          if (oauth.connectionId) p.oauth_connection_id = oauth.connectionId
          return p
        }
        // Only send headers when the user set/changed them (so editing doesn't wipe stored ones).
        // auth + extra_headers are sent together as the full header set.
        if (!isEditMode.value || headersTouched.value) {
          p.auth = { type: form.auth.type, token: form.auth.token, header_name: form.auth.header_name }
          p.extra_headers = form.extraHeaders
            .filter(h => h.name.trim() && h.value)
            .map(h => ({ name: h.name.trim(), value: h.value }))
        }
        return p
      }
      const env = {}
      form.envVars.forEach(r => { if (r.key.trim() && r.value) env[r.key.trim()] = r.value })
      return { name: form.name, description: form.description, transport_type: 'stdio',
               command: form.command, args: argsArray(), env_config: env, ...discovery }
    }

    async function handleSubmit() {
      saving.value = true
      testResult.value = null
      try {
        const payload = buildPayload()
        let serverId = props.server?.id
        if (isEditMode.value) {
          await api.updateMCPServer(serverId, payload)
        } else {
          const res = await api.createMCPServer(payload)
          serverId = res.data?.server?.id
        }
        savedOk.value = true
        // Verify + discover tools so the user sees it worked.
        if (serverId) {
          try {
            const t = await api.testMCPConnection(serverId)
            const d = t.data || {}
            const n = d.tools_count ?? (Array.isArray(d.tools) ? d.tools.length : 0)
            testResult.value = d.success !== false
              ? { success: true, message: `${n} tool${n === 1 ? '' : 's'} found.` }
              : { success: false, message: d.error || 'Saved, but the connection test failed.', remediation: d.remediation }
          } catch (e) {
            const d = e.response?.data || {}
            testResult.value = { success: false, message: d.error || e.message, remediation: d.remediation }
          }
        }
        // A saved server whose connection test failed is not a success: say what happened, and keep the
        // red test result on screen (the dialog stays open) instead of a green toast.
        if (testResult.value && !testResult.value.success) {
          notify.warning(isEditMode.value ? 'Server updated, but the connection test failed' : 'Server added, but the connection test failed')
        } else {
          notify.success(isEditMode.value ? 'Server updated' : 'Server added')
        }
        // Tell the parent to reload NOW, not when "Done" is finally clicked. The dialog deliberately stays
        // open to show the connection test ("N tools found"), and while it did, the connector list behind
        // it still showed the old set — so a server that had genuinely been created looked like it had not.
        // `finish()` still emits this on close; the listener reloads, so emitting twice is harmless.
        emit('saved')
      } catch (error) {
        notify.error('Failed to save: ' + (error.response?.data?.error || error.message))
      } finally {
        saving.value = false
      }
    }

    const finish = () => { emit('saved'); emit('close') }

    return { form, argsText, saving, savedOk, testResult, headersTouched, isEditMode, canSave, handleSubmit, finish, oauth, startOauth, showLocalMode }
  }
}
</script>
