<template>
  <div class="iq admin-page">
    <header class="iq-head admin-page-header">
      <div>
        <h1 class="admin-page-title">Issues</h1>
        <p>Problems reported by people and agents, and failures the platform files by itself: each distinct failure is
          one automatic issue with a count, the people and workspaces it reached, and the evidence of its latest
          occurrence. Only administrators see this queue.</p>
      </div>
      <div class="counts" v-if="counts">
        <span class="pill open">{{ counts.open }} open</span>
        <span class="pill crit" v-if="counts.critical_open">{{ counts.critical_open }} critical</span>
        <span class="pill muted admin-muted">{{ counts.total }} total</span>
      </div>
    </header>

    <section class="card admin-surface">
      <div class="toolbar admin-toolbar">
        <select aria-label="Status" v-model="filters.status" @change="load">
          <option value="open_only">Open only</option>
          <option value="all">All statuses</option>
          <option v-for="(label, value) in STATUS_LABELS" :key="value" :value="value">{{ label }}</option>
        </select>
        <select aria-label="Severity" v-model="filters.severity" @change="load">
          <option value="">Any severity</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
        <select aria-label="Source" v-model="filters.source" @change="load">
          <option value="">Any source</option>
          <option v-for="(label, value) in SOURCE_LABELS" :key="value" :value="value">{{ label }}</option>
        </select>
        <select aria-label="Kind" v-model="filters.kind" @change="load">
          <option value="">Any kind</option>
          <option v-for="(label, value) in KIND_LABELS" :key="value" :value="value">{{ label }}</option>
        </select>
        <select aria-label="Where" v-model="filters.surface" @change="load">
          <option value="">Anywhere</option>
          <option v-for="(label, value) in SURFACE_LABELS" :key="value" :value="value">{{ label }}</option>
        </select>
        <select aria-label="Regression" v-model="filters.regression" @change="load">
          <option value="">Regressions or not</option>
          <option value="true">Regressions only</option>
          <option value="false">Not regressions</option>
        </select>
        <select aria-label="Sort" v-model="filters.sort" @change="load">
          <option value="created">Newest filed</option>
          <option value="last_seen">Last seen</option>
          <option value="occurrences">Most occurrences</option>
        </select>
        <input aria-label="Search" v-model="filters.search" class="search" type="search" name="issue-search"
               autocomplete="off" spellcheck="false" placeholder="Search title, body or RPT- reference…"
               @keyup.enter="load" />
        <button class="btn ghost" @click="load">Refresh</button>
      </div>

      <div v-if="loading" class="state">Loading…</div>
      <div v-else-if="error" class="state err">Couldn’t load the issues. <button class="link" @click="load">Retry</button></div>
      <div v-else-if="!items.length" class="state">
        Nothing here. <span class="muted admin-muted">An empty queue means no issue matches these filters, not that
        nothing was ever reported.</span>
      </div>
      <div class="admin-table-scroll" v-else><table class="tbl admin-table">
        <thead>
          <tr>
            <th>Issue</th><th>Severity</th><th>Occurrences</th><th>Seen</th><th>Affected</th><th>Status</th>
            <th class="r">Actions</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="row in items" :key="row.id">
            <tr :class="{ crit: row.severity === 'critical' && row.is_open }" :data-issue="row.id">
              <td class="issue-cell">
                <button class="titlebtn" :aria-expanded="expanded === row.id" :aria-controls="`issue-${row.id}`"
                        @click="toggle(row)">
                  {{ row.title }}
                </button>
                <div class="chips">
                  <span class="chip src">{{ SOURCE_LABELS[row.source] || row.source }}</span>
                  <span class="chip" v-if="row.kind">{{ KIND_LABELS[row.kind] || row.kind }}</span>
                  <span class="chip" v-if="row.surface">{{ SURFACE_LABELS[row.surface] || row.surface }}</span>
                  <span class="chip regress" v-if="row.regression" title="It came back after it was resolved">Regression</span>
                  <a v-if="row.jira_key && safeUrl(row.jira_url)" class="chip jira" :href="row.jira_url"
                     target="_blank" rel="noopener noreferrer">{{ row.jira_key }}</a>
                  <span class="chip jira" v-else-if="row.jira_key">{{ row.jira_key }}</span>
                </div>
                <div class="sub admin-muted" v-if="row.context && row.context.tool">tool: {{ row.context.tool }}</div>
              </td>
              <td><span :class="['sev', row.severity]">{{ row.severity }}</span></td>
              <td class="occ">
                <template v-if="row.occurrences">
                  <strong class="num">{{ row.occurrences.toLocaleString() }}</strong>
                  <IssueTrend v-if="row.trend" :trend="row.trend" />
                </template>
                <span v-else class="muted admin-muted">—</span>
              </td>
              <td class="seen">
                <template v-if="row.last_seen_at">
                  <span :title="fullDate(row.last_seen_at)">{{ relativeTime(row.last_seen_at) }}</span>
                  <div class="sub admin-muted" :title="fullDate(row.first_seen_at)">first {{ relativeTime(row.first_seen_at) }}</div>
                </template>
                <template v-else>
                  <span :title="fullDate(row.created_at)">{{ relativeTime(row.created_at) }}</span>
                  <div class="sub admin-muted">{{ row.reported_by_name || row.reporter_label || 'reported' }}</div>
                </template>
              </td>
              <td class="aff">
                <template v-if="row.affected_users || row.affected_workspaces">
                  <div>{{ plural(row.affected_users, 'person', 'people') }}</div>
                  <div class="sub admin-muted">{{ plural(row.affected_workspaces, 'workspace', 'workspaces') }}</div>
                </template>
                <span v-else class="muted admin-muted">—</span>
              </td>
              <td><span :class="['st', row.status]">{{ STATUS_LABELS[row.status] || row.status }}</span></td>
              <td class="actions">
                <button v-if="row.is_open" class="btn tiny" @click="setStatus(row, 'investigating')"
                        :disabled="row.status === 'investigating'">Investigating</button>
                <button v-if="row.is_open" class="btn tiny primary" @click="resolve(row)">Resolve</button>
                <button v-else class="btn tiny ghost" @click="setStatus(row, 'open')">Reopen</button>
              </td>
            </tr>
            <tr v-if="expanded === row.id" class="detail" :id="`issue-${row.id}`">
              <td colspan="7">
                <div v-if="detailLoading" class="state small">Loading the issue…</div>
                <div v-else-if="detailError" class="state small err">
                  Couldn’t load this issue. <button class="link" @click="loadDetail(row)">Retry</button>
                </div>
                <div v-else-if="detail" class="dv">
                  <div class="dv-actions">
                    <button class="btn ghost" :disabled="copying" @click="copyForDeveloper(row)">
                      {{ copying ? 'Copying…' : 'Copy for developer' }}
                    </button>
                    <a v-if="detail.jira_key && safeUrl(detail.jira_url)" class="btn ghost" :href="detail.jira_url"
                       target="_blank" rel="noopener noreferrer">Open {{ detail.jira_key }} in Jira</a>
                    <span v-else-if="detail.jira_key" class="chip jira">{{ detail.jira_key }}</span>
                    <button v-else class="btn" :disabled="jiraBusy" @click="createJira(row)">
                      {{ jiraBusy ? 'Creating…' : 'Create Jira issue' }}
                    </button>
                    <span class="ref admin-muted" v-if="detail.reference">{{ detail.reference }}</span>
                  </div>

                  <div class="dv-grid">
                    <div class="dv-main">
                      <p v-if="detail.body" class="body">{{ detail.body }}</p>
                      <p v-else class="muted admin-muted">No description was supplied.</p>
                      <p v-if="detail.resolution" class="resolution">
                        <strong>Resolution:</strong> {{ detail.resolution }}
                        <span class="muted admin-muted" v-if="detail.resolved_by_name"> by {{ detail.resolved_by_name }}</span>
                      </p>

                      <section v-if="detail.source === 'automatic'" class="block" aria-label="Latest occurrence">
                        <h3>Latest occurrence</h3>
                        <p v-if="!latest" class="muted admin-muted">No occurrence is stored for this issue.</p>
                        <template v-else>
                          <p class="when admin-muted">
                            {{ fullDate(latest.occurred_at) }}
                            <span v-if="latest.release"> on release <code>{{ shortSha(latest.release) }}</code></span>
                          </p>
                          <div v-if="ev.exception" class="exc">
                            <code class="exc-type">{{ ev.exception.module ? `${ev.exception.module}.` : '' }}{{ ev.exception.type }}</code>
                            <span v-if="ev.exception.message" class="exc-msg">{{ ev.exception.message }}</span>
                          </div>
                          <div v-else-if="ev.error_name || ev.error_message" class="exc">
                            <code class="exc-type">{{ ev.error_name }}</code>
                            <span v-if="ev.error_message" class="exc-msg">{{ ev.error_message }}</span>
                          </div>
                          <dl class="kv" v-if="evidenceFacts.length">
                            <template v-for="f in evidenceFacts" :key="f.key">
                              <dt>{{ f.label }}</dt><dd><code>{{ f.value }}</code></dd>
                            </template>
                          </dl>
                          <ol v-if="frames.length" class="frames" aria-label="Stack frames">
                            <li v-for="(fr, i) in frames" :key="i">
                              <code>{{ fr.function || '(anonymous)' }}</code>
                              <span>{{ fr.file }}<template v-if="fr.line">:{{ fr.line }}</template></span>
                            </li>
                          </ol>
                          <dl class="kv" v-if="latestIds.length">
                            <template v-for="f in latestIds" :key="f.key">
                              <dt>{{ f.label }}</dt><dd><code>{{ f.value }}</code></dd>
                            </template>
                          </dl>
                        </template>
                      </section>

                      <section v-if="detail.source === 'automatic'" class="block" aria-label="Occurrences">
                        <h3>Occurrences
                          <span class="admin-muted" v-if="occ.total !== null">
                            ({{ occ.total.toLocaleString() }} stored of {{ (occ.occurrences || 0).toLocaleString() }})
                          </span>
                        </h3>
                        <p class="muted admin-muted small" v-if="!occ.loaded">
                          The list names the person and the workspace of each occurrence; opening it is recorded.
                        </p>
                        <button v-if="!occ.loaded" class="btn ghost" :disabled="occ.loading" @click="loadOccurrences(row)">
                          {{ occ.loading ? 'Loading…' : 'Show occurrences' }}
                        </button>
                        <p v-if="occ.error" class="err small">Couldn’t load the occurrences.
                          <button class="link" @click="loadOccurrences(row, occ.items.length ? occ.nextOffset : 0)">Retry</button></p>
                        <table v-if="occ.items.length" class="otbl">
                          <thead><tr><th>When</th><th>Person</th><th>Workspace</th><th>Release</th><th>Where</th><th>Request</th></tr></thead>
                          <tbody>
                            <tr v-for="o in occ.items" :key="o.id" class="occ-row">
                              <td :title="fullDate(o.occurred_at)">{{ relativeTime(o.occurred_at) }}</td>
                              <td>{{ o.user ? o.user.name : '—' }}</td>
                              <td>{{ o.workspace ? o.workspace.name : '—' }}</td>
                              <td><code v-if="o.release">{{ shortSha(o.release) }}</code><span v-else>—</span></td>
                              <td>{{ SURFACE_LABELS[o.surface] || o.surface || '—' }}{{ o.evidence && o.evidence.route ? ` ${o.evidence.route}` : '' }}</td>
                              <td><code v-if="o.request_id">{{ o.request_id }}</code><span v-else>—</span></td>
                            </tr>
                          </tbody>
                        </table>
                        <button v-if="occ.nextOffset !== null && occ.loaded" class="btn ghost more" :disabled="occ.loading"
                                @click="loadOccurrences(row, occ.nextOffset)">{{ occ.loading ? 'Loading…' : 'Load more' }}</button>
                      </section>

                      <details v-if="detail.context && Object.keys(detail.context).length">
                        <summary>Report context</summary>
                        <pre>{{ JSON.stringify(detail.context, null, 2) }}</pre>
                      </details>
                    </div>

                    <aside class="dv-side">
                      <dl class="facts">
                        <template v-if="detail.source === 'automatic'">
                          <dt>Occurrences</dt><dd>{{ (detail.occurrences || 0).toLocaleString() }}</dd>
                          <dt>First seen</dt><dd :title="fullDate(detail.first_seen_at)">{{ relativeTime(detail.first_seen_at) || '—' }}</dd>
                          <dt>Last seen</dt><dd :title="fullDate(detail.last_seen_at)">{{ relativeTime(detail.last_seen_at) || '—' }}</dd>
                          <dt>Affected</dt>
                          <dd>{{ plural(detail.affected_users, 'person', 'people') }},
                            {{ plural(detail.affected_workspaces, 'workspace', 'workspaces') }}</dd>
                          <dt>Releases</dt>
                          <dd><code>{{ shortSha(detail.first_release) || '?' }}</code> to <code>{{ shortSha(detail.last_release) || '?' }}</code></dd>
                        </template>
                        <template v-else>
                          <dt>Reported</dt><dd :title="fullDate(detail.created_at)">{{ relativeTime(detail.created_at) }}</dd>
                          <dt>By</dt><dd>{{ detail.reported_by_name || detail.reporter_label || '—' }}</dd>
                        </template>
                      </dl>
                      <IssueTrend v-if="detail.trend" :trend="detail.trend" class="side-trend" />

                      <h3>History</h3>
                      <ol class="timeline" v-if="history.length">
                        <li v-for="(h, i) in history" :key="i" :class="['ev', h.event]">
                          <span class="dot" aria-hidden="true"></span>
                          <div>
                            <div class="ev-what">{{ historyLabel(h) }}</div>
                            <div class="ev-when admin-muted" :title="fullDate(h.at)">
                              {{ relativeTime(h.at) }}<template v-if="h.by"> by {{ h.by }}</template>
                            </div>
                            <div class="ev-note" v-if="h.note && h.event !== 'status'">{{ h.note }}</div>
                          </div>
                        </li>
                      </ol>
                      <p v-else class="muted admin-muted small">Nothing is recorded for this issue yet.</p>
                    </aside>
                  </div>
                </div>
              </td>
            </tr>
          </template>
        </tbody>
      </table></div>
    </section>
  </div>
</template>

<script setup>
// Admin-only queue (platform administrators; the server enforces it on every endpoint). Reports filed by people and
// agents (MCP, AADML Code, dashboard) and the automatic issues the platform files itself (ADM-1575): one issue per
// distinct failure with a count, a 14-day trend, the people and workspaces it reached and the latest occurrence's
// evidence. The evidence is another person's operational detail, which is why only this page shows it, and why the
// per-occurrence list (naming each person and workspace, an audited read on the server) loads only when asked.
// A filed report has none of the automatic fields (zero, empty or null): every one of them is optional here.
import { ref, reactive, computed, onMounted } from 'vue'
import api from '../../services/api'
import { notify } from '@/composables/useNotify'
import { confirm } from '@/composables/useConfirm'
import { useRelativeTime } from '@/composables/useRelativeTime'
import IssueTrend from '@/components/admin/IssueTrend.vue'

const STATUS_LABELS = { open: 'Open', investigating: 'Investigating', resolved: 'Resolved', wont_fix: "Won't fix", duplicate: 'Duplicate' }
const SOURCE_LABELS = { automatic: 'Automatic', mcp: 'MCP client', agent: 'Agent', code: 'AADML Code', dashboard: 'Dashboard', system: 'System' }
const KIND_LABELS = {
  http_5xx: 'Server error (5xx)', task_failure: 'Background task failed', run_crash: 'Run crashed', tool_error: 'Tool error',
  unsupported_claim: 'Unsupported claim', connector_down: 'Connector down', sandbox_failure: 'Sandbox failure',
  client_crash: 'Web app crash', code_crash: 'AADML Code crash',
}
const SURFACE_LABELS = {
  web_api: 'Web API', worker: 'Background worker', chat_turn: 'Chat turn', tool: 'Tool', connector: 'Connector',
  sandbox: 'Sandbox', web_app: 'Web app', aadml_code: 'AADML Code',
}
// Evidence fields shown as facts, in this order (the exception and the frames have their own blocks).
const EVIDENCE_FIELDS = [
  ['method', 'Method'], ['route', 'Route'], ['status', 'Status'], ['task', 'Task'], ['tool', 'Tool'],
  ['error_code', 'Error code'], ['error_class', 'Error class'], ['side', 'Side'], ['operation', 'Operation'],
  ['source', 'Caught by'], ['component', 'Component'], ['agent_kind', 'Agent'], ['tools', 'Tools'],
  ['app_version', 'App version'],
]
const ID_FIELDS = [['request_id', 'Request id'], ['run_id', 'Run id'], ['conversation_id', 'Conversation id'], ['trace_id', 'Trace id']]
const OCC_PAGE = 25

const { relativeTime } = useRelativeTime()

const items = ref([])
const counts = ref(null)
const loading = ref(true)
const error = ref(false)
const expanded = ref(null)
const filters = reactive({ status: 'open_only', severity: '', source: '', kind: '', surface: '', regression: '', sort: 'created', search: '' })

const detail = ref(null)
const detailLoading = ref(false)
const detailError = ref(false)
const copying = ref(false)
const jiraBusy = ref(false)
const occ = reactive({ items: [], total: null, occurrences: 0, nextOffset: null, loaded: false, loading: false, error: false })

const fullDate = (d) => (d ? new Date(d).toLocaleString() : '')
const shortSha = (s) => (s ? String(s).slice(0, 10) : '')
const plural = (n, one, many) => `${(n || 0).toLocaleString()} ${n === 1 ? one : many}`
// Only an https link is rendered as a link: a stored value never becomes a javascript: or data: URL.
const safeUrl = (u) => typeof u === 'string' && /^https:\/\//i.test(u)

const latest = computed(() => detail.value?.latest_occurrence || null)
const ev = computed(() => latest.value?.evidence || {})
const frames = computed(() => (Array.isArray(ev.value.frames) ? ev.value.frames : []))
const evidenceFacts = computed(() => EVIDENCE_FIELDS
  .filter(([k]) => ev.value[k] !== undefined && ev.value[k] !== null && ev.value[k] !== '')
  .map(([key, label]) => ({ key, label, value: Array.isArray(ev.value[key]) ? ev.value[key].join(', ') : String(ev.value[key]) })))
const latestIds = computed(() => ID_FIELDS
  .filter(([k]) => latest.value && latest.value[k])
  .map(([key, label]) => ({ key, label, value: latest.value[key] })))
const history = computed(() => (Array.isArray(detail.value?.history) ? detail.value.history : []))

function historyLabel(h) {
  switch (h.event) {
    case 'filed': return 'Filed'
    case 'regression': return 'Came back after it was resolved'
    case 'auto_resolved': return 'Resolved itself: no occurrence for 14 days'
    case 'status': return `Status set to ${STATUS_LABELS[h.note] || h.note || 'a new value'}`
    case 'raised': return 'Severity raised'
    case 'jira': return 'Sent to Jira'
    default: return h.event
  }
}

function params() {
  const p = { limit: 100 }
  for (const [k, v] of Object.entries(filters)) if (v !== '') p[k] = v
  return p
}

async function load() {
  loading.value = true
  error.value = false
  try {
    const { data } = await api.adminIssues(params())
    items.value = data.items || []
    counts.value = data.counts || null
  } catch {
    error.value = true
  } finally {
    loading.value = false
  }
}

function resetOccurrences() {
  Object.assign(occ, { items: [], total: null, occurrences: 0, nextOffset: null, loaded: false, loading: false, error: false })
}

async function loadDetail(row) {
  detailLoading.value = true
  detailError.value = false
  try {
    const { data } = await api.adminIssue(row.id)
    if (expanded.value === row.id) detail.value = data
  } catch {
    if (expanded.value === row.id) detailError.value = true
  } finally {
    detailLoading.value = false
  }
}

function toggle(row) {
  if (expanded.value === row.id) {
    expanded.value = null
    detail.value = null
    return
  }
  expanded.value = row.id
  detail.value = null
  resetOccurrences()
  loadDetail(row)
}

async function loadOccurrences(row, offset = 0) {
  occ.loading = true
  occ.error = false
  try {
    const { data } = await api.adminIssueOccurrences(row.id, { limit: OCC_PAGE, offset })
    if (expanded.value !== row.id) return
    occ.items = offset ? [...occ.items, ...(data.items || [])] : (data.items || [])
    occ.total = data.total ?? null
    occ.occurrences = data.occurrences ?? 0
    occ.nextOffset = data.next_offset ?? null
    occ.loaded = true
  } catch {
    occ.error = true
  } finally {
    occ.loading = false
  }
}

async function copyForDeveloper(row) {
  copying.value = true
  try {
    const { data } = await api.adminIssueDeveloperText(row.id)
    const text = data?.markdown || ''
    if (!text || !navigator.clipboard?.writeText) throw new Error('no clipboard')
    await navigator.clipboard.writeText(text)
    notify.success('Copied the issue for a developer, as Markdown.')
  } catch {
    notify.error('Could not copy the issue. Check that the page may use the clipboard and try again.')
  } finally {
    copying.value = false
  }
}

/** The person-facing reason a "Create Jira issue" press failed, from the server's answer. */
function jiraErrorMessage(err) {
  const status = err?.response?.status
  const data = err?.response?.data || {}
  if (status === 503 || data.error === 'jira_not_configured') return 'Jira is not set up for the platform yet.'
  if (status === 409 || data.error === 'jira_in_progress') return 'A Jira issue is already being created for this issue. Refresh in a moment to see it.'
  if (status === 502 || data.error === 'jira_failed') {
    const detailText = data.detail ? `: ${String(data.detail).slice(0, 200)}` : '.'
    return `Jira refused the new issue${data.jira_status ? ` (HTTP ${data.jira_status})` : ''}${detailText}`
  }
  return 'Could not create the Jira issue.'
}

async function createJira(row) {
  jiraBusy.value = true
  try {
    const { data } = await api.adminIssueCreateJira(row.id)
    for (const target of [row, detail.value]) {
      if (target) Object.assign(target, { jira_key: data.jira_key, jira_url: data.jira_url })
    }
    notify.success(data.created ? `Created ${data.jira_key} in Jira.` : `This issue is already in Jira as ${data.jira_key}.`)
  } catch (err) {
    notify.error(jiraErrorMessage(err))
  } finally {
    jiraBusy.value = false
  }
}

async function setStatus(row, status, resolution = '') {
  try {
    const { data } = await api.adminIssueUpdate(row.id, { status, resolution })
    Object.assign(row, data)
    if (detail.value && expanded.value === row.id) detail.value = data
    // A row that leaves the current filter should disappear from it, or the list lies about what it shows.
    if (filters.status === 'open_only' && !data.is_open) {
      items.value = items.value.filter(i => i.id !== row.id)
      if (expanded.value === row.id) { expanded.value = null; detail.value = null }
    }
    if (counts.value) load()
  } catch {
    notify.error('Could not update the issue.')
  }
}

async function resolve(row) {
  const ok = await confirm({
    title: 'Resolve this issue',
    message: `Mark "${row.title}" resolved? The reporter is not notified: this closes it for the queue. An automatic issue that happens again opens as a regression.`,
    confirmText: 'Resolve',
  })
  if (ok) setStatus(row, 'resolved')
}

onMounted(load)
</script>

<style scoped>
.iq { padding: 28px 32px 60px; }
.iq-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; margin-bottom: 20px; }
.iq-head h1 { margin: 0; font-size: 22px; font-weight: 800; }
.iq-head p { margin: 6px 0 0; color: var(--admin-muted, #64748b); font-size: 13px; max-width: 680px; line-height: 1.5; }
.counts { display: flex; gap: 8px; flex-shrink: 0; }
.pill { border-radius: 999px; padding: 4px 12px; font-size: 12px; font-weight: 800; }
.pill.open { background: #eef4ff; color: #2563eb; } .pill.crit { background: #fee2e2; color: #dc2626; }
.pill.muted { background: var(--admin-soft, #f1f5f9); color: var(--admin-muted, #64748b); }
.card { background: var(--admin-surface, #fff); border: 1px solid #e5ebf3; border-radius: 14px; box-shadow: 0 1px 2px rgba(15,23,42,.04); overflow: hidden; }
.toolbar { display: flex; flex-wrap: wrap; gap: 10px; padding: 12px 16px; border-bottom: 1px solid var(--admin-line, #eef2f7); background: var(--admin-soft, #f8fafc); }
.toolbar select, .search { border: 1px solid #e5ebf3; border-radius: 9px; padding: 7px 11px; font-size: 13px; background: var(--admin-surface, #fff); }
.search { flex: 1; min-width: 200px; }
.btn { border-radius: 9px; padding: 7px 13px; font-size: 12.5px; font-weight: 700; border: 1px solid transparent; cursor: pointer; background: #4f46e5; color: #fff; text-decoration: none; display: inline-flex; align-items: center; }
.btn.ghost { background: var(--admin-surface, #fff); border-color: var(--admin-line, #d8e2f0); color: var(--admin-ink, #334155); }
.btn.tiny { padding: 4px 9px; font-size: 11.5px; background: var(--admin-surface, #fff); border-color: var(--admin-line, #d8e2f0); color: var(--admin-ink, #334155); }
.btn.tiny.primary { background: #4f46e5; color: #fff; border-color: transparent; }
.btn:disabled { opacity: .45; cursor: default; }
.btn:focus-visible, .titlebtn:focus-visible, .link:focus-visible, .chip.jira:focus-visible { outline: 2px solid #4f46e5; outline-offset: 2px; }
.state { padding: 44px; text-align: center; color: var(--admin-muted, #64748b); } .state.err, .err { color: #b45309; }
.state.small { padding: 18px; }
.small { font-size: 12px; }
.link { border: 0; background: transparent; color: #4f46e5; font-weight: 700; cursor: pointer; }
.tbl { width: 100%; border-collapse: collapse; }
.tbl > thead th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: .03em; color: var(--admin-muted, #64748b); padding: 11px 16px; border-bottom: 1px solid var(--admin-line, #eef2f7); background: var(--admin-soft, #f8fafc); }
.tbl th.r { text-align: right; }
.tbl > tbody > tr > td { padding: 12px 16px; border-bottom: 1px solid #f1f5f9; font-size: 13px; vertical-align: top; }
tr.crit td { background: #fff7f7; }
.issue-cell { min-width: 260px; }
.titlebtn { border: 0; background: transparent; padding: 0; font: inherit; font-weight: 700; color: var(--admin-ink, #0f172a); cursor: pointer; text-align: left; }
.titlebtn:hover { color: #4f46e5; }
.chips { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 6px; }
.chip { border-radius: 6px; padding: 2px 7px; font-size: 10.5px; font-weight: 700; background: var(--admin-soft, #f1f5f9); color: var(--admin-muted, #475569); border: 1px solid var(--admin-line, #e5ebf3); }
.chip.src { background: transparent; }
.chip.regress { background: #fdf2f8; color: #be185d; border-color: #fbcfe8; }
.chip.jira { background: #eef4ff; color: #1d4ed8; border-color: #c7d7fe; text-decoration: none; }
.sub { color: var(--admin-muted, #94a3b8); font-size: 11.5px; margin-top: 3px; }
.muted { color: var(--admin-muted, #94a3b8); }
.num { font-variant-numeric: tabular-nums; display: block; margin-bottom: 4px; }
.seen, .aff { white-space: nowrap; }
.sev { border-radius: 6px; padding: 3px 9px; font-size: 10.5px; font-weight: 850; text-transform: capitalize; }
.sev.critical { background: #fee2e2; color: #b91c1c; } .sev.high { background: #ffedd5; color: #c2410c; }
.sev.medium { background: #fef3c7; color: #b45309; } .sev.low { background: var(--admin-soft, #f1f5f9); color: var(--admin-muted, #64748b); }
.st { border-radius: 6px; padding: 3px 9px; font-size: 10.5px; font-weight: 850; background: var(--admin-soft, #f1f5f9); color: var(--admin-muted, #475569); white-space: nowrap; }
.st.open { background: #eef4ff; color: #2563eb; } .st.resolved { background: #dcfce7; color: #16a34a; }
.st.investigating { background: #fef3c7; color: #b45309; }
.actions { text-align: right; white-space: nowrap; display: flex; gap: 6px; justify-content: flex-end; }
tr.detail > td { background: var(--admin-soft, #f8fafc); }
.dv-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 14px; }
.ref { font-size: 12px; font-variant-numeric: tabular-nums; margin-left: auto; }
.dv-grid { display: grid; grid-template-columns: minmax(0, 1fr) 280px; gap: 24px; }
.dv-side { border-left: 1px solid var(--admin-line, #e5ebf3); padding-left: 20px; }
h3 { font-size: 12.5px; font-weight: 800; margin: 18px 0 8px; color: var(--admin-ink, #0f172a); }
.dv-side h3 { margin-top: 16px; }
.block { margin-top: 4px; }
.body { white-space: pre-wrap; margin: 0 0 8px; color: var(--admin-ink, #334155); font-size: 13px; line-height: 1.55; }
.resolution { margin: 0 0 8px; font-size: 12.5px; color: var(--admin-ink, #334155); }
.when { font-size: 12px; margin: 0 0 8px; }
.exc { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; border-left: 3px solid #dc2626; background: var(--admin-surface, #fff); border-radius: 0 8px 8px 0; margin-bottom: 10px; }
.exc-type { font-weight: 700; color: #b91c1c; }
.exc-msg { font-size: 12.5px; color: var(--admin-ink, #334155); white-space: pre-wrap; word-break: break-word; }
.kv, .facts { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 14px; margin: 0 0 10px; font-size: 12.5px; }
.kv dt, .facts dt { color: var(--admin-muted, #64748b); }
.kv dd, .facts dd { margin: 0; word-break: break-all; color: var(--admin-ink, #334155); }
code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; }
.frames { list-style: none; margin: 0 0 10px; padding: 8px 12px; background: #0f172a; border-radius: 9px; max-height: 260px; overflow: auto; }
.frames li { display: flex; gap: 10px; font-size: 11.5px; line-height: 1.7; color: #e2e8f0; }
.frames li span { color: #94a3b8; word-break: break-all; }
.otbl { width: 100%; border-collapse: collapse; margin-top: 8px; background: var(--admin-surface, #fff); border-radius: 9px; overflow: hidden; }
.otbl th { text-align: left; font-size: 10.5px; font-weight: 700; color: var(--admin-muted, #64748b); padding: 7px 10px; border-bottom: 1px solid var(--admin-line, #eef2f7); }
.otbl td { font-size: 12px; padding: 7px 10px; border-bottom: 1px solid #f1f5f9; }
.more { margin-top: 10px; }
.side-trend { margin-top: 4px; }
.timeline { list-style: none; margin: 0; padding: 0; }
.timeline li { position: relative; display: flex; gap: 10px; padding-bottom: 12px; }
.timeline li:not(:last-child)::before { content: ''; position: absolute; left: 4px; top: 12px; bottom: 0; width: 1px; background: var(--admin-line, #d8e2f0); }
.dot { width: 9px; height: 9px; border-radius: 50%; margin-top: 4px; flex-shrink: 0; background: var(--admin-muted, #94a3b8); }
.ev.regression .dot, .ev.raised .dot { background: #be185d; }
.ev.auto_resolved .dot { background: #16a34a; }
.ev.jira .dot { background: #1d4ed8; }
.ev-what { font-size: 12.5px; font-weight: 700; color: var(--admin-ink, #0f172a); }
.ev-when { font-size: 11.5px; }
.ev-note { font-size: 12px; color: var(--admin-ink, #334155); margin-top: 2px; }
pre { background: #0f172a; color: #e2e8f0; padding: 12px; border-radius: 9px; font-size: 11.5px; overflow-x: auto; max-height: 320px; }
summary { cursor: pointer; font-size: 12px; font-weight: 700; color: var(--admin-muted, #475569); margin-top: 14px; }
@media (max-width: 900px) { .dv-grid { grid-template-columns: 1fr; } .dv-side { border-left: 0; padding-left: 0; } }
@media (max-width: 680px) { .iq { padding: 20px 16px; } }
</style>
