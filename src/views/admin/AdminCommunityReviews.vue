<template>
  <div class="cr admin-page">
    <header class="cr-head admin-page-header">
      <div>
        <h1 class="admin-page-title">Community Reviews</h1>
        <p><span translate="no">Video Studio</span> community templates that people reported. A template is hidden from the gallery as soon as three
          people report it, and it stays hidden until you decide here.</p>
        <p class="hint-line"><strong>Restore</strong> puts it back in the gallery. <strong>Remove</strong> takes it down
          for good: the publisher sees “Removed by moderation”. Remixes people already made stay with them either way.</p>
      </div>
      <button class="btn ghost" type="button" :disabled="loading" data-test="cr-refresh" @click="load">
        {{ loading ? 'Loading…' : 'Refresh' }}
      </button>
    </header>

    <section class="card admin-surface" aria-labelledby="cr-list-title" :aria-busy="loading ? 'true' : 'false'">
      <div class="toolbar admin-toolbar">
        <h2 id="cr-list-title" class="admin-section-title">Waiting for a Decision</h2>
        <span v-if="!loading && !loadError && !denied" class="count tabular" aria-live="polite" data-test="cr-count">
          {{ rows.length }} template{{ rows.length === 1 ? '' : 's' }}</span>
      </div>

      <div v-if="loading" class="state" role="status">Loading the templates under review…</div>
      <div v-else-if="denied" class="state" role="alert" data-test="cr-denied">Only platform administrators can see
        this queue. Sign in with an administrator account to review it.</div>
      <div v-else-if="loadError" class="state err" role="alert" data-test="cr-error">Couldn’t load the review queue.
        <button class="link" type="button" @click="load">Try Again</button></div>
      <div v-else-if="!rows.length" class="state" data-test="cr-empty">Nothing is waiting. A template appears here
        when three people report it.</div>

      <ul v-else class="cr-list">
        <li v-for="t in rows" :key="t.template_id" class="cr-item" :data-test="`cr-item-${t.template_id}`">
          <article :aria-labelledby="`cr-title-${t.template_id}`">
            <div class="cr-top">
              <div class="cr-main">
                <h3 :id="`cr-title-${t.template_id}`" class="cr-title">{{ t.title }}</h3>
                <p class="sub">By {{ t.publisher || 'a Studio member' }}<template v-if="t.created_at">, shared
                  <span class="tabular">{{ shortDate(t.created_at) }}</span></template>.
                  {{ includes(t) }} <span class="tabular">{{ t.remix_count || 0 }}</span>
                  remix{{ t.remix_count === 1 ? '' : 'es' }} so far.</p>
                <p v-if="t.tags?.length" class="tags"><span v-for="tag in t.tags" :key="tag" class="tag">{{ tag }}</span></p>
              </div>
              <div class="actions">
                <button class="btn ghost small" type="button" :disabled="busy.has(t.template_id)"
                        :aria-label="`Restore ${t.title} to the gallery`" data-test="cr-restore" @click="decide(t, 'published')">
                  {{ busy.get(t.template_id) === 'published' ? 'Restoring…' : 'Restore' }}</button>
                <button class="btn danger small" type="button" :disabled="busy.has(t.template_id)"
                        :aria-label="`Remove ${t.title}`" data-test="cr-remove" @click="decide(t, 'removed')">
                  {{ busy.get(t.template_id) === 'removed' ? 'Removing…' : 'Remove' }}</button>
              </div>
            </div>
            <dl class="cr-text">
              <template v-if="t.description"><dt>Description</dt><dd>{{ t.description }}</dd></template>
              <dt>Rights statement</dt><dd>{{ t.rights_statement || '—' }}</dd>
              <template v-if="t.scenes?.length"><dt>Scenes</dt>
                <dd><ol class="cr-scenes"><li v-for="(s, i) in t.scenes" :key="i"><strong>{{ s.title || 'Untitled scene' }}</strong><span v-if="s.intent">: {{ s.intent }}</span></li></ol></dd></template>
            </dl>
            <h4 class="cr-reports-title">Reports <span class="tabular">({{ (t.reports || []).length }})</span></h4>
            <ul class="cr-reports" data-test="cr-reports">
              <li v-for="(r, i) in t.reports || []" :key="i">
                <span :class="['reason', r.reason]">{{ reasonLabel(r.reason) }}</span>
                <span class="tabular muted">{{ shortDate(r.created_at) }}</span>
                <p v-if="r.details" class="cr-details">{{ r.details }}</p>
              </li>
            </ul>
          </article>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup>
// The platform administrators' Video Studio community moderation queue (backend video_studio/publishing_views.py:
// GET /api/video/community/admin/reviews/ and POST .../community/admin/templates/<id>/moderate/ {status}). The route
// sits under the admin shell's requiresAdmin guard (is_staff, the same flag the server's IsAdminUser checks); the
// server still decides every call, and a 403 shows the not-allowed state instead of the queue.
import { ref, onMounted } from 'vue'
import api from '../../services/api'
import { notify } from '@/composables/useNotify'
import { confirm } from '@/composables/useConfirm'

const REASONS = { rights: 'Uses others’ work', unsafe: 'Harmful or unsafe', spam: 'Spam', other: 'Something else' }
const rows = ref([])
const loading = ref(true)
const loadError = ref(false)
const denied = ref(false)
const busy = ref(new Map())

const reasonLabel = (r) => REASONS[r] || r || 'Not given'
const shortDate = (d) => d ? new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(d)) : ''
const errorText = (e, fallback) => e?.response?.data?.error?.message || fallback
function includes(t) {
  const parts = []
  if (t.includes?.brief) parts.push('the brief')
  const scenes = t.includes?.scenes || 0
  if (scenes) parts.push(`${scenes} scene${scenes === 1 ? '' : 's'}`)
  if (t.includes?.timeline) parts.push('the timeline')
  const files = t.includes?.files?.length || 0
  if (files) parts.push(`${files} file${files === 1 ? '' : 's'}`)
  return parts.length ? `Includes ${parts.join(', ')}.` : ''
}

async function load() {
  loading.value = true
  loadError.value = false
  denied.value = false
  try {
    const { data } = await api.getCommunityReviews()
    rows.value = Array.isArray(data?.templates) ? data.templates : []
  } catch (e) {
    if (e?.response?.status === 403) denied.value = true
    else loadError.value = true
    rows.value = []
  } finally {
    loading.value = false
  }
}

function setBusy(id, status) {
  const next = new Map(busy.value)
  if (status) next.set(id, status)
  else next.delete(id)
  busy.value = next
}
const drop = (id) => { rows.value = rows.value.filter(t => t.template_id !== id) }

async function decide(t, status) {
  const restore = status === 'published'
  const ok = await confirm(restore
    ? { title: `Restore “${t.title}”?`, message: 'It goes back in the community gallery, where anyone can remix it again.', confirmText: 'Restore' }
    : { title: `Remove “${t.title}”?`, message: 'It leaves the gallery for good and can no longer be remixed. The publisher sees that it was removed by moderation. Remixes already made stay with their makers.', confirmText: 'Remove', danger: true })
  if (!ok) return
  setBusy(t.template_id, status)
  try {
    await api.moderateCommunityTemplate(t.template_id, status)
    drop(t.template_id)
    notify.success(restore ? `“${t.title}” is back in the gallery.` : `“${t.title}” is removed.`)
  } catch (e) {
    const code = e?.response?.status
    if (code === 404) { drop(t.template_id); notify.error('This template no longer exists.') }
    else if (code === 403) { denied.value = true; notify.error('Only platform administrators can moderate templates.') }
    else notify.error(errorText(e, restore ? 'Could not restore the template.' : 'Could not remove the template.'))
  } finally {
    setBusy(t.template_id, '')
  }
}

onMounted(load)
</script>

<style scoped>
.cr { padding: 28px 32px 60px; }
.cr-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; margin-bottom: 20px; }
.cr-head h1 { margin: 0; font-size: 22px; font-weight: 800; text-wrap: balance; }
.cr-head p { margin: 6px 0 0; color: var(--admin-muted, #64748b); font-size: 13px; max-width: 720px; line-height: 1.5; }
.cr-head p.hint-line { margin-top: 4px; font-size: 12px; }
.btn { display: inline-flex; align-items: center; gap: 7px; min-height: 38px; border-radius: 9px; padding: 0 15px; font-size: 13px; font-weight: 700; border: 1px solid transparent; cursor: pointer; transition: background-color .15s, border-color .15s; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
.btn.ghost { background: var(--admin-surface, #fff); border-color: var(--admin-line, #d8e2f0); color: var(--admin-ink, #334155); }
.btn.ghost:hover:not(:disabled) { background: var(--admin-soft, #f1f5f9); }
.btn.danger { background: #b91c1c; color: #fff; } .btn.danger:hover:not(:disabled) { background: #991b1b; }
.btn.small { min-height: 36px; padding: 0 12px; font-size: 12.5px; }
.btn:disabled { opacity: .6; cursor: not-allowed; }
.btn:focus-visible, .link:focus-visible { outline: 2px solid #4f46e5; outline-offset: 2px; }
.link { min-height: 32px; border: 0; touch-action: manipulation; -webkit-tap-highlight-color: transparent; background: transparent; color: #4f46e5; font-weight: 700; cursor: pointer; } .link:hover { text-decoration: underline; }
.card { background: var(--admin-surface, #fff); border: 1px solid #e5ebf3; border-radius: 14px; box-shadow: 0 1px 2px rgba(15,23,42,.04); overflow: hidden; }
.toolbar { display: flex; align-items: center; gap: 12px; padding: 12px 16px; border-bottom: 1px solid var(--admin-line, #eef2f7); background: var(--admin-soft, #f8fafc); }
.toolbar h2 { margin: 0; font-size: 14px; }
.count { margin-left: auto; color: var(--admin-muted, #64748b); font-size: 12px; font-weight: 600; }
.tabular { font-variant-numeric: tabular-nums; }
.state { padding: 44px; text-align: center; color: var(--admin-muted, #64748b); } .state.err { color: #b45309; }
.cr-list { list-style: none; margin: 0; padding: 0; }
.cr-item { padding: 18px 20px; border-bottom: 1px solid #f1f5f9; } .cr-item:last-child { border-bottom: 0; }
.cr-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.cr-main { min-width: 0; }
.cr-title { margin: 0; text-wrap: balance; font-size: 15px; font-weight: 800; overflow-wrap: anywhere; }
.sub { margin: 4px 0 0; color: var(--admin-muted, #64748b); font-size: 12.5px; line-height: 1.5; }
.tags { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0 0; }
.tag { border-radius: 6px; padding: 2px 8px; font-size: 11px; background: var(--admin-soft, #f1f5f9); color: var(--admin-ink, #334155); }
.actions { display: flex; gap: 8px; flex-shrink: 0; }
.cr-text { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 6px 14px; margin: 14px 0 0; font-size: 13px; }
.cr-text dt { font-weight: 700; color: var(--admin-ink, #334155); }
.cr-text dd { margin: 0; line-height: 1.5; max-width: 75ch; overflow-wrap: anywhere; white-space: pre-line; }
.cr-scenes { margin: 0; padding-left: 18px; }
.cr-reports-title { margin: 14px 0 6px; font-size: 12.5px; font-weight: 800; }
.cr-reports { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.cr-reports li { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; font-size: 12.5px; }
.cr-details { flex-basis: 100%; margin: 0; line-height: 1.5; overflow-wrap: anywhere; white-space: pre-line; }
.muted { color: var(--admin-muted, #64748b); }
.reason { display: inline-block; border-radius: 6px; padding: 3px 9px; font-size: 10.5px; font-weight: 850; white-space: nowrap; }
.reason.rights { background: #e0e7ff; color: #3730a3; }
.reason.unsafe { background: #fee2e2; color: #b91c1c; }
.reason.spam { background: #fef3c7; color: #92400e; }
.reason.other { background: var(--admin-soft, #f1f5f9); color: var(--admin-muted, #475569); }
@media (max-width: 680px) {
  .cr { padding: 20px 16px; }
  .cr-head, .cr-top { flex-direction: column; }
  .btn, .btn.small { min-height: 44px; }
  .cr-text { grid-template-columns: 1fr; }
}
@media (prefers-reduced-motion: reduce) { .btn { transition: none; } }
</style>
