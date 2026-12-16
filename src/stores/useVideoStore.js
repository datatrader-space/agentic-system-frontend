/**
 * Video Studio (agentic-docs/VIDEO_WORKSPACE_PLAN.md and VIDEO_STUDIO_AGENT_FLOW_PLAN.md in the backend repo).
 *
 * One store for the Studio's composer, the reference slots, the settings row, the estimate/job cards, the
 * Video panel (Preview / Storyboard / Assets / Versions) and the Library. It talks to /api/video/*; the job state
 * itself is the server's — this store mirrors it from responses and from `media_job` socket frames, and
 * never invents progress.
 */
import { defineStore } from 'pinia'
import { thumbnailFor } from '../utils/mediaThumb'
import api from '../services/api'
import { allProjects } from '../services/videoProjects'
import { LOOK_ID } from '../services/studioLooks'
import { notify } from '../composables/useNotify'
import { studioPath } from '../services/studioPaths'

const TERMINAL = new Set(['ready', 'failed', 'cancelled'])
// What Edit footage says while it has no source video (the composer's line and the refusal both say it).
export const EDIT_SOURCE_NEEDED = 'Add the video to edit first (Edit footage needs a source video).'
// "Stop waiting" (jobs.stop_waiting): nothing can stop a render at the provider, so a late result is still stored and
// charged as usual (jobs.finalize settles it, never more than the most shown), and until it ends it is still one of
// the person's paid jobs being made (jobs.authorize counts it against conf.max_active_paid_jobs).
export const STOPPED_WAITING = 'If the provider still finishes, the result is kept in Versions and charged as usual. Until it ends, it still counts toward your paid jobs being made at once.'
// Versions are read 50 at a time, newest first (GET /video/versions/); "Load older versions" asks for the next page.
const VERSIONS_PAGE_SIZE = 50
const blankVersions = () => ({ page: 0, hasMore: false, loading: false, error: '', activeAttachmentId: null })
// The newest read of each version list wins: a late answer for an earlier conversation or page is dropped.
const versionReads = { video: 0, image: 0 }
// The job actions the server names in `allowed_actions` (POST /video/jobs/<id>/<action>/): a plain word only.
const JOB_ACTION = /^[a-z][a-z_]{0,31}$/
// Agent or Manual (VIDEO_STUDIO_AGENT_FLOW_PLAN.md D15), remembered per person in this browser. Agent is the default.
const MODE_KEY = 'aadml.studio.mode'
function savedMode() {
  try { return localStorage.getItem(MODE_KEY) === 'manual' ? 'manual' : 'agent' } catch { return 'agent' }
}

function findRoute(routes, id) {
  return routes.find((r) => (r.connections || []).some((c) => String(c.route_id) === String(id)))
    || routes.find((r) => String(r.route_id) === String(id)) || null
}
// What a route's settings row may offer: only values it declares (plan 4.1).
export function optionsFor(route) {
  const out = (route && route.outputs) || {}
  return {
    // The catalog lists durations in its own order (Veo: 8, 4, 6); a person reads them shortest first.
    durations: [...(out.durations || [])].sort((a, b) => a - b),
    resolutions: out.resolutions || [],
    aspectRatios: out.aspect_ratios || [],
    audio: !!out.audio,
    // The model never renders silently (every price it publishes is with sound, ADM-1395): sound is shown on, fixed.
    audioAlways: !!out.audio && !!out.audio_always,
  }
}
// Which features a route really offers (its `offered` tasks: declared by the provider's catalog or proven
// by a conformance render; merely advertised does not count).
const RESOLUTION_ORDER = ['480p', '540p', '720p', '768p', '1080p', '2K', '4K']
// The resolution a model starts on: 720p when it offers it (the common default and a modest price), else its lowest.
export function defaultResolution(list) {
  if (!list || !list.length) return ''
  if (list.includes('720p')) return '720p'
  return list.slice().sort((a, b) => RESOLUTION_ORDER.indexOf(a) - RESOLUTION_ORDER.indexOf(b))[0]
}
export function canFor(route) {
  const off = new Set((route && route.offered) || [])
  return {
    references: off.has('reference_to_video'),
    startFrame: off.has('image_to_video') || off.has('first_last_frame'),
    endFrame: off.has('first_last_frame'),
    edit: off.has('edit_uploaded') || off.has('edit_generated'),
    // Native continuation, or a new shot started from the clip's last frame (labelled as such).
    extend: off.has('native_extend') || off.has('image_to_video'),
  }
}
const ROLE_NEEDS = { subject: 'references', style: 'references', motion: 'references', audio: 'references',
                     first_frame: 'startFrame', last_frame: 'endFrame' }
const ROLE_WORDS = { subject: 'reference images', style: 'style references', motion: 'motion references',
                     audio: 'audio references', first_frame: 'an opening shot', last_frame: 'a closing shot' }
/** Why a reference cannot be used by a route ('' when it can), from what the route offers. */
function refProblem(ref, can, task) {
  if (ref.role === 'edit_source') return task === 'edit' && !can.edit ? 'cannot edit footage' : ''
  const need = ROLE_NEEDS[ref.role]
  // A subject is named by what the file is: a video or a sound is not a "reference image".
  const word = ref.role === 'subject' ? KIND_WORDS[refKind(ref)][1] : ROLE_WORDS[ref.role]
  return need && !can[need] ? `does not take ${word}` : ''
}
const FRAME_ROLES = ['first_frame', 'last_frame']
const refKind = (ref) => (ref.isVideo ? 'video' : /^audio\//.test(String(ref.mime || '')) ? 'audio' : 'image')
const KIND_COUNT = { image: 'images', video: 'videos', audio: 'audio' }
const KIND_WORDS = { image: ['reference image', 'reference images'], video: ['reference video', 'reference videos'],
                     audio: ['reference sound', 'reference sounds'] }
/**
 * Why each reference cannot be used by a route ({ key: problem }), from the route's own `references` limits (the
 * backend's per-model data: a count, 0 for none, null when the maker publishes no limit) and what it offers. A frame
 * is always an image; with `together: false` frames and references never go in the same video.
 */
export function referenceProblems(refs, route, task) {
  const can = canFor(route), spec = (route && route.references) || null, out = {}
  const used = { images: 0, videos: 0, audio: 0 }
  const frames = refs.some((r) => FRAME_ROLES.includes(r.role))
  const others = refs.some((r) => r.role !== 'edit_source' && !FRAME_ROLES.includes(r.role))
  for (const r of refs) {
    let problem = refProblem(r, can, task)
    const kind = refKind(r)
    if (!problem && FRAME_ROLES.includes(r.role) && kind !== 'image') problem = 'takes only an image as an opening or closing shot'
    if (!problem && spec && FRAME_ROLES.includes(r.role) && Array.isArray(spec.frames) && !spec.frames.includes(r.role)) problem = `does not take ${ROLE_WORDS[r.role]}`
    if (!problem && spec && r.role !== 'edit_source' && !FRAME_ROLES.includes(r.role)) {
      const key = KIND_COUNT[kind], limit = spec[key]
      used[key] += 1
      if (limit === 0) problem = `does not take ${KIND_WORDS[kind][1]}`
      else if (limit != null && used[key] > limit) problem = `takes up to ${limit} ${KIND_WORDS[kind][limit === 1 ? 0 : 1]}`
      else if (spec.together === false && frames) problem = 'takes start and end frames or references, not both'
    }
    if (problem) out[r.key] = problem
  }
  if (spec && spec.together === false && frames && others) {
    for (const r of refs) if (FRAME_ROLES.includes(r.role) && !out[r.key]) out[r.key] = 'takes start and end frames or references, not both'
  }
  return out
}

// Image mode (VIDEO_STUDIO_AGENT_FLOW_PLAN.md D14): references are images only, up to what the model takes.
/** Why a reference cannot be used by an image model ('' when it can). index: its place among the references. */
function imageRefProblem(ref, model, index) {
  if (ref.isVideo || /^audio\//.test(String(ref.mime || ''))) return 'uses images only'
  const max = model ? Number(model.max_references || 0) : 4
  if (!max) return 'makes images from words only'
  return index >= max ? `takes up to ${max} reference image${max === 1 ? '' : 's'}` : ''
}
export const IMAGE_ROLES = ['subject', 'style']

function errText(e, fallback) {
  const d = e && e.response && e.response.data
  const err = d && d.error
  if (err && err.message) {
    const alts = (err.alternatives || []).map((a) => a.name || a.model_id).filter(Boolean)
    return alts.length ? `${err.message} Models that can do it: ${alts.join(', ')}.` : err.message
  }
  return fallback
}

export const useVideoStore = defineStore('video', {
  state: () => ({
    // The Studio composer: its draft, what it makes (image | video) and the chosen video task (quick | story | edit).
    studioDraft: '',
    // 'agent': the agent runs the work from the conversation; 'manual': the person picks every setting (D15).
    studioMode: savedMode(),
    kind: 'video',
    task: 'quick',
    // Image mode (D14): the image models this person may pick (/video/image-capabilities/), the pick ('' = Auto,
    // the agent's image model), the shape and how many. Shapes come from the chosen model only.
    image: { models: [], defaultModelId: null, loadedFor: null, modelId: '', aspect_ratio: '1:1', n: 1 },
    // Images made in this session, newest first (the canvas's Images tab).
    sessionImages: [],
    // Settings row. '' = let the route decide; values come from the chosen route's declared outputs.
    routeId: '',
    settings: { aspect_ratio: '16:9', duration: 5, resolution: '', sound: false },
    targetSeconds: 12,
    // Reference slots: [{ key, role, name, url, file?, attachment_id? }]
    refs: [],
    // Capabilities for the current agent (from /video/capabilities/).
    routes: [],
    defaultRouteId: null,
    capsLoadedFor: null,
    // Jobs by id (mirrors the server) and the conversation they belong to.
    jobs: {},
    // Storyboard plans by id (ADM-1146): one approval for every scene, shown as one card (ADM-1170).
    plans: {},
    // The stages of a brand or product read from its website, by the read_id the page sent (`video_stage` frames).
    stages: {},
    busy: false,
    // The open project and the panel. conversationId is the chat they were loaded for.
    conversationId: null,
    project: null,
    versions: [],
    // The open chat's image versions (the Image page's Versions tab), kept apart from the video takes above so a
    // picture never becomes the active video.
    imageVersions: [],
    // Paging and read state of each version list: { page, hasMore, loading, error, activeAttachmentId }.
    versionsMeta: { video: blankVersions(), image: blankVersions() },
    panelOpen: false,
    panelTab: 'preview',
    previewAttachmentId: null,
    compareAttachmentId: null,
    // A model switch that would change settings or leave references unused, waiting for the user to apply
    // it or keep the previous model (owner review 2026-10-19: never change or drop inputs silently).
    pendingSwitch: null,
    // The Library: every file the user uploaded or generated, in any chat, and their named Ingredients
    // (VIDEO_STUDIO_AGENT_FLOW_PLAN.md D4).
    libraryOpen: false,
    library: { items: [], page: 1, hasMore: false, loading: false, error: '', type: 'all', source: 'all', q: '', project: '', preset: '' },
    // The person's video projects, for the Library's project filter: [{ project_id, title }].
    libraryProjects: [],
    ingredients: [],
    ingredientFolders: [],
    ingredientSchema: null,
    ingredientsLoading: false,
    ingredientsError: '',
    // Files chosen on the Library / Ingredients pages, applied by the Create page once it has an agent and a
    // project: [{ kind: 'file', item, role } | { kind: 'ingredient', ingredient }].
    queuedUse: [],
  }),

  getters: {
    route(state) { return findRoute(state.routes, state.routeId || state.defaultRouteId) },
    options() { return optionsFor(this.route) },
    // The sound a request sends: on for a model that always makes sound, the person's choice for one that may, nothing
    // for a silent model. Every video request reads this one value (ADM-1395: "no sound" was sent to Gemini Omni).
    soundParam() { const o = optionsFor(this.route); return o.audio ? (o.audioAlways || !!this.settings.sound) : undefined },
    // The panel shows ONLY what the chosen model offers, so a person is never offered a reference slot, an
    // edit or a continuation the model cannot do.
    can() { return canFor(this.route) },
    // References the current model cannot use (e.g. after the agent's default model changed). They are
    // never removed behind the user's back: the chip is flagged and the request waits until it is resolved.
    unusableRefs() {
      if (this.kind === 'image') {
        const m = this.imageModel
        // In Agent mode the agent picks the model: a file is unusable only when no offered model takes it.
        const models = this.studioMode === 'agent' ? this.image.models : [m]
        return this.refs.map((r, i) => ({ ...r, problem: models.every((x) => imageRefProblem(r, x, i)) ? imageRefProblem(r, m, i) : '' }))
          .filter((r) => r.problem)
      }
      const mine = referenceProblems(this.refs, this.route, this.task)
      if (this.studioMode !== 'agent') return this.refs.map((r) => ({ ...r, problem: mine[r.key] || '' })).filter((r) => r.problem)
      const all = this.routes.filter((x) => x.state === 'active').map((x) => referenceProblems(this.refs, x, this.task))
      return this.refs.map((r) => ({ ...r, problem: all.length && all.every((p) => p[r.key]) ? (mine[r.key] || all[0][r.key]) : '' }))
        .filter((r) => r.problem)
    },
    // The references the chosen model takes (Manual), or the most any offered model takes (Agent: the agent picks).
    // Counts: a number, 0 for none, null for no published limit. `frames`: the frame roles it takes.
    referenceLimits() {
      const pick = this.studioMode === 'agent' ? this.routes.filter((x) => x.state === 'active') : [this.route].filter(Boolean)
      const specs = pick.map((x) => x.references).filter(Boolean)
      if (!specs.length) return null
      const most = (key) => (specs.some((s) => s[key] == null) ? null : Math.max(...specs.map((s) => Number(s[key]) || 0)))
      return { images: most('images'), videos: most('videos'), audio: most('audio'),
               frames: [...new Set(specs.flatMap((s) => s.frames || []))],
               together: specs.some((s) => s.together !== false) ? (specs.some((s) => s.together == null) ? null : true) : false,
               summary: pick.length === 1 ? (pick[0].references || {}).summary || '' : '' }
    },
    // The image model a request uses: the person's pick, else the agent's (Auto).
    imageModel(state) {
      const id = state.image.modelId || state.image.defaultModelId
      return state.image.models.find((m) => String(m.model_id) === String(id)) || null
    },
    imageShapes() { return (this.imageModel && this.imageModel.shapes) || ['1:1'] },
    // Edit footage has its "Video to edit" (a file with the edit_source role).
    hasEditSource() { return this.refs.some((r) => r.role === 'edit_source') },
    // An offered model that can edit footage (Edit footage proposes it when the chosen model cannot).
    editRoute() { return this.routes.find((r) => r.state === 'active' && canFor(r).edit) || null },
    // A model the person could switch to so this file can be used (the switch still goes through the
    // model-switch notice), or null when no offered model takes it.
    alternativeFor() {
      return (ref) => {
        if (this.kind === 'image') {
          const i = this.refs.findIndex((r) => r.key === ref.key)
          const m = this.image.models.find((x) => x !== this.imageModel && !imageRefProblem(ref, x, i))
          return m ? { id: String(m.model_id), name: m.name, kind: 'image' } : null
        }
        const r = this.routes.find((x) => x.state === 'active' && x !== this.route && !referenceProblems(this.refs, x, this.task)[ref.key])
        return r ? { id: String(r.route_id), name: r.name, kind: 'video' } : null
      }
    },
    // A chat's own plans and jobs. A chat not made yet (no id) has none, and a plan or job of no chat (made by MCP, the
    // canvas, the system) is in no chat: live, 2026-12-04 (ADM-1460), an MCP picture showed in a brand-new chat because
    // '' equalled ''. A page that makes chat-less jobs keeps their ids itself (VideoStudioCreative).
    plansFor: (state) => (conversationId) => (!conversationId ? [] : Object.values(state.plans)
      .filter((p) => p.conversation_id && String(p.conversation_id) === String(conversationId))
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))),
    jobsFor: (state) => (conversationId) => (!conversationId ? [] : Object.values(state.jobs)
      .filter((j) => j.conversation_id && String(j.conversation_id) === String(conversationId))
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))),
    activeVideo(state) {
      if (state.previewAttachmentId) {
        const v = state.versions.find((x) => x.attachment_id === state.previewAttachmentId)
        if (v) return v
        // A scene's take chosen in the panel's story strip (shown only, never restored; ADM-1444 B11).
        const take = ((state.project && state.project.scenes) || []).map((s) => s.selected_take)
          .find((t) => t && t.attachment_id === state.previewAttachmentId)
        if (take) return take
      }
      if (state.project && state.project.active_video) return state.project.active_video
      const chosen = state.versions.find((x) => x.is_active)
      if (chosen) return chosen
      const ready = Object.values(state.jobs).filter((j) => j.state === 'ready' && j.output && j.output.url
        && (j.operation !== 'frame'))
      ready.sort((a, b) => String(b.completed_at).localeCompare(String(a.completed_at)))
      return ready[0] ? ready[0].output : null
    },
  },

  actions: {
    setTask(t) { this.task = t },

    // ── capabilities ──────────────────────────────────────────────────────────────────────────────
    async loadCapabilities(agentId, { force = false } = {}) {
      if (!force && this.capsLoadedFor === String(agentId || '')) return
      try {
        const res = await api.get('/video/capabilities/', { params: agentId ? { agent_id: agentId } : {} })
        this.routes = res.data.routes || []
        this.defaultRouteId = res.data.default_route_id
        this.capsLoadedFor = String(agentId || '')
        this._fitSettings()
      } catch {
        this.routes = []
      }
    },
    async loadImageCapabilities(agentId, { force = false } = {}) {
      if (!force && this.image.loadedFor === String(agentId || '')) return
      try {
        const res = await api.get('/video/image-capabilities/', { params: agentId ? { agent_id: agentId } : {} })
        this.image.models = res.data.models || []
        this.image.defaultModelId = res.data.default_model_id
        this.image.loadedFor = String(agentId || '')
        if (this.image.modelId && !this.image.models.some((m) => String(m.model_id) === String(this.image.modelId))) this.image.modelId = ''
        if (!this.imageShapes.includes(this.image.aspect_ratio)) this.image.aspect_ratio = this.imageShapes[0]
      } catch {
        this.image.models = []
      }
    },
    setStudioMode(mode) {
      this.studioMode = mode === 'manual' ? 'manual' : 'agent'
      this.pendingSwitch = null
      try { localStorage.setItem(MODE_KEY, this.studioMode) } catch { /* the choice still holds for this visit */ }
    },
    /**
     * Agent mode: a plain message to the agent, with the files added by "+" bound to it like any chat attachment
     * (D15). The agent asks what it needs, picks the models and settings, and every paid step waits on a card.
     */
    async sendAgentMessage({ prompt, chat }) {
      const text = (prompt || '').trim()
      if (!text && !this.refs.length) return false
      // On the Image and Video pages the files are that request's references: one no offered model can take is
      // refused here, as in Manual mode. Other pages' files are for their own operations and are not counted here.
      if (['image', 'video'].includes(chat.studioContext && chat.studioContext.page) && this.unusableRefs.length) {
        notify.warning(`${this.unusableRefs[0].name}: no model you can use takes this file here. Remove it before sending.`)
        return false
      }
      const before = chat.pendingAttachments.length
      for (const r of this.refs) {
        if (r.attachment_id) {
          chat.addExistingMedia([{ attachment_id: r.attachment_id, filename: r.name, url: r.url,
                                   type: r.isVideo ? 'video' : 'image' }])
        } else if (r.file) {
          chat.addAttachments([r.file])
        }
      }
      const sent = await chat.sendMessage(text)
      if (sent) this.refs = []
      else chat.pendingAttachments.splice(before)
      return !!sent
    },
    setKind(kind) {
      this.kind = kind === 'image' ? 'image' : 'video'
      this.pendingSwitch = null
      // A video role an image request has no word for keeps the file as the thing to show.
      if (this.kind === 'image') for (const r of this.refs) if (!IMAGE_ROLES.includes(r.role)) r.role = 'subject'
    },
    /**
     * Choose an image model. A model that keeps the shape and every reference is switched to at once; one that
     * cannot goes through the same switch notice as a video model (never applied silently).
     */
    pickImageModel(modelId) {
      const id = modelId || ''
      const m = this.image.models.find((x) => String(x.model_id) === String(id || this.image.defaultModelId)) || null
      const name = m ? m.name : 'Auto'
      const shapes = (m && m.shapes) || ['1:1']
      const changes = shapes.includes(this.image.aspect_ratio) ? [] : [{
        field: 'aspect_ratio', label: 'Shape', from: this.image.aspect_ratio, to: shapes[0], toLabel: shapes[0],
        reason: `${name} makes ${shapes.join(', ')}` }]
      const unusable = this.refs.map((r, i) => ({ key: r.key, name: r.name, problem: imageRefProblem(r, m, i) }))
        .filter((r) => r.problem).map((r) => ({ ...r, reason: `${name} ${r.problem}` }))
      if (!changes.length && !unusable.length) {
        this.image.modelId = id
        this.pendingSwitch = null
        return
      }
      this.pendingSwitch = { kind: 'image', modelId: id, name, changes, unusable, task: null }
    },
    /**
     * Choose a video model. A model that keeps every setting and reference is switched to at once; one
     * that cannot (another clip length, no references, no editing…) is NOT applied: `pendingSwitch` lists
     * each change and why, and nothing changes until applySwitch() or keepCurrentModel().
     */
    pickRoute(routeId) {
      // The model already in use (Auto stays Auto, e.g. when a chat's draft is restored) is no switch: no notice.
      if ((routeId || '') === (this.routeId || '')) {
        this.pendingSwitch = null
        this._fillResolution()
        return
      }
      const plan = this._switchPlan(routeId || '')
      if (!plan.changes.length && !plan.unusable.length && !plan.task) {
        this.routeId = routeId || ''
        this.pendingSwitch = null
        this._fillResolution()
        return
      }
      this.pendingSwitch = plan
    },
    applySwitch() {
      const p = this.pendingSwitch
      if (!p) return
      if (p.kind === 'image') {
        this.image.modelId = p.modelId
        for (const c of p.changes) this.image[c.field] = c.to
        const drop = new Set(p.unusable.map((r) => r.key))
        this.refs = this.refs.filter((r) => !drop.has(r.key))
        this.pendingSwitch = null
        return
      }
      this.routeId = p.routeId
      for (const c of p.changes) this.settings[c.field] = c.to
      if (p.task) this.task = p.task.to
      const drop = new Set(p.unusable.map((r) => r.key))
      this.refs = this.refs.filter((r) => !drop.has(r.key))
      this.pendingSwitch = null
      this._fillResolution()
    },
    keepCurrentModel() { this.pendingSwitch = null },
    /** What switching to `routeId` would change: settings it cannot honor, references it cannot use. */
    _switchPlan(routeId) {
      const route = findRoute(this.routes, routeId || this.defaultRouteId)
      const o = optionsFor(route)
      const c = canFor(route)
      const name = route ? route.name : 'Auto'
      const changes = this._settingChanges(o, name)
      const task = this.task === 'edit' && !c.edit
        ? { from: 'Edit footage', to: 'quick', reason: `${name} cannot edit footage` } : null
      const problems = referenceProblems(this.refs, route, task ? 'quick' : this.task)
      const unusable = this.refs.map((r) => ({ key: r.key, name: r.name, role: r.role, problem: problems[r.key] || '' }))
        .filter((r) => r.problem).map((r) => ({ ...r, reason: `${name} ${r.problem}` }))
      return { routeId, name, changes, unusable, task }
    },
    _settingChanges(o, name) {
      const out = []
      const s = this.settings
      if (o.durations.length && !o.durations.includes(Number(s.duration))) {
        out.push({ field: 'duration', label: 'Clip length', from: `${s.duration} s`,
                   to: o.durations.includes(5) ? 5 : o.durations[0], reason: `${name} makes ${o.durations.join(', ')} s clips` })
      }
      if (o.aspectRatios.length && !o.aspectRatios.includes(s.aspect_ratio)) {
        out.push({ field: 'aspect_ratio', label: 'Shape', from: s.aspect_ratio, to: o.aspectRatios[0],
                   reason: `${name} renders ${o.aspectRatios.join(', ')}` })
      }
      if (o.resolutions.length && s.resolution && !o.resolutions.includes(s.resolution)) {
        out.push({ field: 'resolution', label: 'Resolution', from: s.resolution, to: defaultResolution(o.resolutions),
                   reason: `${name} renders ${o.resolutions.join(', ')}` })
      }
      if (!o.audio && s.sound) {
        out.push({ field: 'sound', label: 'Sound', from: 'on', to: false, reason: `${name} renders silent video` })
      }
      return out.map((x) => ({ ...x, toLabel: x.field === 'duration' ? `${x.to} s` : x.field === 'sound' ? 'off' : String(x.to) }))
    },
    // On first load the settings are still the defaults, so they are simply fitted to the model; a change
    // the user would notice goes through pickRoute's switch plan instead.
    _fitSettings() {
      for (const c of this._settingChanges(this.options, this.route ? this.route.name : 'Auto')) {
        this.settings[c.field] = c.to
      }
      this._fillResolution()
    },
    // Resolution is always one the chosen model offers (720p when it has it, else its lowest), never an unnamed
    // "model default", so what the settings show is what the render asks for. A model that declares none: none.
    _fillResolution() {
      const list = this.options.resolutions
      if (!list.length) this.settings.resolution = ''
      else if (!list.includes(this.settings.resolution)) this.settings.resolution = defaultResolution(list)
    },

    // ── reference slots ───────────────────────────────────────────────────────────────────────────
    addRef(file, role = 'subject') {
      if (!file) return
      const url = typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(file) : ''
      // Start / end frame are single slots: a new one replaces the old.
      if (role === 'first_frame' || role === 'last_frame' || role === 'edit_source') {
        this.refs = this.refs.filter((r) => r.role !== role)
      }
      this.refs.push({ key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, role, name: file.name,
                       url, file, mime: file.type || '', isVideo: /^video\//.test(file.type || '') })
    },
    addExistingRef(item, role = 'subject') {
      if (!item || !item.attachment_id) return
      if (this.refs.some((r) => r.attachment_id === item.attachment_id && r.role === role)) return
      this.refs.push({ key: item.attachment_id + role, role, name: item.title || item.filename || 'file',
                       url: item.url, attachment_id: item.attachment_id, isVideo: item.media_type === 'video',
                       mime: item.media_type === 'audio' ? 'audio/' : '' })
    },
    setRefRole(key, role) {
      const r = this.refs.find((x) => x.key === key)
      if (r) r.role = role
    },
    removeRef(key) { this.refs = this.refs.filter((r) => r.key !== key) },

    // Uploads go to the conversation like any chat attachment, so the server owns, scans and resolves
    // them; the job then names them by id.
    async _uploadRefs(conversationId) {
      const out = []
      for (const r of this.refs) {
        if (!r.attachment_id && r.file) {
          const res = await api.uploadConversationFile(conversationId, r.file)
          r.attachment_id = res && res.data && res.data.attachment_id
          if (!r.attachment_id) throw new Error(`"${r.name}" could not be uploaded.`)
        }
        if (r.attachment_id) out.push({ attachment_id: r.attachment_id, role: r.role })
      }
      return out
    },

    // ── jobs ──────────────────────────────────────────────────────────────────────────────────────
    _put(job) {
      if (!job || !job.job_id) return job
      const previousState = this.jobs[job.job_id]?.state
      this.jobs = { ...this.jobs, [job.job_id]: { ...(this.jobs[job.job_id] || {}), ...job } }
      if (previousState !== 'ready' && job.state === 'ready' && job.output && job.operation !== 'frame' && job.operation !== 'export') {
        this.previewAttachmentId = null
      }
      return this.jobs[job.job_id]
    },
    _putPlan(plan) {
      if (!plan || !plan.plan_id) return plan
      this.plans = { ...this.plans, [plan.plan_id]: { ...(this.plans[plan.plan_id] || {}), ...plan } }
      return this.plans[plan.plan_id]
    },
    // A `video_plan` frame: the plan as its card shows it, pushed on every change (ADM-1146).
    onPlanFrame(data) { this._putPlan(data) },
    // A `video_stage` frame (ADS_STUDIO_V2_PLAN.md section 5): every stage of the read so far, replaced whole.
    onStageFrame(data) { if (data?.read_id && Array.isArray(data.stages)) this.stages = { ...this.stages, [data.read_id]: data.stages } },
    // A conversation's plans, so a page opened again shows its plan card. Errors leave the cards as they were.
    async loadPlans(conversationId) {
      if (!conversationId) return false
      try { for (const p of ((await api.get('/video/plans/', { params: { conversation_id: conversationId } })).data?.plans || [])) this._putPlan(p); return true }
      catch { return false }
    },
    // The plan's own actions only (start = the one Generate for every scene, decline, stop), as the server allows.
    async planAction(plan, action) {
      if (!plan || !plan.plan_id || !['start', 'decline', 'stop'].includes(action) || !(plan.allowed_actions || []).includes(action)) return null
      try { return this._putPlan((await api.post(`/video/plans/${plan.plan_id}/${action}/`, {})).data) }
      catch (e) { notify.error(errText(e, 'That could not be done. Try again.')); return null }
    },
    onFrame(data) {
      const prev = this.jobs[data.job_id]
      const job = this._put(data)
      // A free local edit (trim, speed) can finish before its first frame arrives: no earlier state counts.
      if ((!prev || !TERMINAL.has(prev.state)) && job.state === 'ready') {
        if (job.project_id && this.project && String(this.project.project_id) === String(job.project_id)) {
          this.loadProject(job.conversation_id)
        } else if (String(job.conversation_id || '') === String(this.conversationId || '')) {
          if (job.modality === 'image') { if (this.versionsMeta.image.page) this.loadVersions({ type: 'image' }) }
          else this.loadVersions()
        }
      }
    },
    // One page of the person's jobs, newest first: of one conversation, or of all their chats when none is named.
    // Returns { jobs, page, hasMore }; throws when the read fails.
    async fetchJobs({ conversationId = null, page = 1 } = {}) {
      const params = { page }
      if (conversationId) params.conversation_id = conversationId
      const res = await api.get('/video/jobs/', { params })
      const data = (res && res.data) || {}
      return { jobs: data.jobs || [], page: data.page || page, hasMore: !!data.has_more }
    },
    // A conversation's jobs into the store. A reopened chat follows `has_more` to its first job so no older result
    // is lost; `{ pages: 1 }` reads only the newest page (a background refresh). Returns false when a read failed.
    async loadJobs(conversationId, { pages = Infinity } = {}) {
      if (!conversationId) return false
      // A full read also reads its plan cards (not awaited: independent); a background beat reads jobs only.
      if (pages === Infinity) this.loadPlans(conversationId)
      try {
        let page = 1
        for (;;) {
          const res = await this.fetchJobs({ conversationId, page })
          for (const j of res.jobs) this._put(j)
          if (!res.hasMore || !res.jobs.length || page >= pages) return true
          page = res.page + 1
        }
      } catch { return false /* the chat still works without the cards */ }
    },
    // One of the actions the server allows on this job right now (job.allowed_actions). Nothing else is sent.
    async jobAction(job, action) {
      if (!job || !job.job_id || !JOB_ACTION.test(String(action || '')) || !(job.allowed_actions || []).includes(action)) return null
      if (action === 'start') return this.start(job, true)
      if (action === 'decline') return this.decline(job)
      if (action === 'stop') return this.stopWaiting(job)
      try { return this._put((await api.post(`/video/jobs/${job.job_id}/${action}/`, {})).data) }
      catch (e) { notify.error(errText(e, 'That could not be done. Try again.')); return null }
    },

    /**
     * "Get estimate": send the person's words to the AGENT as their chat message, with the panel's choices
     * beside it. The agent writes a production-quality video prompt and calls GENERATE_VIDEO / EDIT_VIDEO;
     * the backend applies these choices (the model, settings, references) over the agent's arguments. The
     * estimate card arrives as a `media_job` frame and nothing is spent until Generate. Works like
     * Create-Image: the request, the agent's reply and the result all stay in the conversation.
     * task: 'quick' (new clip) | 'edit' (change footage) | 'extend' (continue a clip).
     */
    async request({ prompt, chat, task = null, baseAttachmentId = null, sceneId = null }) {
      if (this.busy) return false
      const kind = task || (this.task === 'edit' ? 'edit' : 'quick')
      const text = (prompt || '').trim()
      if (!text) return false
      if (this.pendingSwitch) {
        notify.warning('Apply the model change or keep the current model first.')
        return false
      }
      if (this.unusableRefs.length) {
        notify.warning(`${this.unusableRefs[0].name}: this model ${this.unusableRefs[0].problem}. Remove it or choose another model.`)
        return false
      }
      this.busy = true
      try {
        const cid = await chat.ensureConversation()
        if (!cid) return false
        const references = await this._uploadRefs(cid)
        const edit = references.find((r) => r.role === 'edit_source')
        const base = baseAttachmentId || (edit && edit.attachment_id) || undefined
        if (kind === 'edit' && !base) {
          notify.warning(EDIT_SOURCE_NEEDED)
          return false
        }
        const videoRequest = {
          task: kind,
          route_id: this.routeId || undefined,
          duration: Number(this.settings.duration) || undefined,
          aspect_ratio: this.settings.aspect_ratio || undefined,
          resolution: this.settings.resolution || undefined,
          size: this.settings.size || undefined,
          sound: this.soundParam,
          references: references.filter((r) => r.role !== 'edit_source'),
          base_attachment_id: base,
          scene_id: sceneId || undefined,
        }
        const sent = await chat.sendMessage(text, { videoRequest })
        if (sent) this.refs = []
        return !!sent
      } catch (e) {
        notify.error((e && e.message) || 'Could not send the video request.')
        return false
      } finally {
        this.busy = false
      }
    },
    /**
     * "Create image": send the person's words to the AGENT with the Image panel's choices beside it (D14). The agent
     * writes the image prompt and calls GENERATE_IMAGE once; the backend applies the model, shape, count and
     * references over the agent's arguments. The images arrive in the chat and on the canvas's Images tab.
     */
    async requestImage({ prompt, chat }) {
      if (this.busy) return false
      const text = (prompt || '').trim()
      if (!text) return false
      if (this.pendingSwitch) {
        notify.warning('Apply the model change or keep the current model first.')
        return false
      }
      if (this.unusableRefs.length) {
        notify.warning(`${this.unusableRefs[0].name}: this model ${this.unusableRefs[0].problem}. Remove it or choose another model.`)
        return false
      }
      this.busy = true
      try {
        const cid = await chat.ensureConversation()
        if (!cid) return false
        const references = (await this._uploadRefs(cid)).map((r) => ({ attachment_id: r.attachment_id,
          role: IMAGE_ROLES.includes(r.role) ? r.role : 'subject' }))
        const imageRequest = {
          model_id: this.image.modelId ? String(this.image.modelId) : undefined,

          aspect_ratio: this.image.aspect_ratio || undefined,
          n: Number(this.image.n) || 1,
          references,
        }
        const sent = await chat.sendMessage(text, { imageRequest, imageMode: true })
        if (sent) this.refs = []
        return !!sent
      } catch (e) {
        notify.error((e && e.message) || 'Could not send the image request.')
        return false
      } finally {
        this.busy = false
      }
    },
    /**
     * Manual mode makes the job itself (owner, 2026-11-04: "Manual go directly", ADM-1170): the person's own words,
     * model, settings and references go to `POST /video/jobs/` (a video) or `POST /video/media/jobs/` (pictures, on the
     * model's proven Studio route). The job comes back waiting on its card with its price; nothing is spent until
     * Generate there. No agent turn is involved. Returns the job, or null with the reason told.
     */
    async requestDirect({ prompt, chat, studioContext = null }) {
      if (this.busy) return null
      const text = (prompt || '').trim()
      if (!text) return null
      if (this.pendingSwitch) { notify.warning('Apply the model change or keep the current model first.'); return null }
      // Edit footage with no "Video to edit" is refused, never sent as a new paid clip (ADM-1444 B1: it became 'generate').
      if (this.task === 'edit' && !this.hasEditSource) { notify.warning(EDIT_SOURCE_NEEDED); return null }
      if (this.unusableRefs.length) {
        notify.warning(`${this.unusableRefs[0].name}: this model ${this.unusableRefs[0].problem}. Remove it or choose another model.`)
        return null
      }
      this.busy = true
      try {
        const cid = await chat.ensureConversation()
        if (!cid) return null
        const references = await this._uploadRefs(cid)
        const base = references.find((r) => r.role === 'edit_source')
        const body = {
          operation: base ? 'change' : 'generate', route_id: this.routeId || undefined, prompt: text,
          params: { duration: Number(this.settings.duration) || undefined, aspect_ratio: this.settings.aspect_ratio || undefined,
                    resolution: this.settings.resolution || undefined, size: this.settings.size || undefined, sound: this.soundParam },
          references: references.filter((r) => r.role !== 'edit_source').map((r) => ({ attachment_id: r.attachment_id, role: r.role })),
          base_attachment_id: base ? base.attachment_id : undefined,
          conversation_id: cid, ...(studioContext ? { studio_context: studioContext } : {}),
        }
        const job = this._put((await api.post('/video/jobs/', body)).data)
        this.refs = []
        return job
      } catch (e) {
        notify.error(errText(e, 'The request could not be prepared. Nothing was started.'))
        return null
      } finally {
        this.busy = false
      }
    },
    // The Manual image job's request (``/video/media/jobs/``, operation image), from a prompt and the uploaded
    // references. The page's live price asks the quote with the same request (kind 'media'), so the price shown
    // is the job's own (ADM-1170: a second, older quote said about $0.03 where the job said about $0.09).
    imageJob(prompt, references = []) {
      return {
        operation: 'image', route_id: this.imageModel && this.imageModel.route_id,
        request: { prompt: (prompt || '').trim(), n: Number(this.image.n) || 1, aspect_ratio: this.image.aspect_ratio || undefined },
        references: references.filter((r) => r.attachment_id).map((r) => ({ attachment_id: r.attachment_id,
          role: IMAGE_ROLES.includes(r.role) ? r.role : 'subject' })),
      }
    },
    async requestImageDirect({ prompt, chat, studioContext = null }) {
      if (this.busy) return null
      const text = (prompt || '').trim()
      if (!text) return null
      if (this.unusableRefs.length) {
        notify.warning(`${this.unusableRefs[0].name}: this model ${this.unusableRefs[0].problem}. Remove it or choose another model.`)
        return null
      }
      const routeId = this.imageModel && this.imageModel.route_id
      if (!routeId) { notify.warning('This image model is not ready for Manual mode yet. Choose another model.'); return null }
      this.busy = true
      try {
        const cid = await chat.ensureConversation()
        if (!cid) return null
        const references = await this._uploadRefs(cid)
        const body = { ...this.imageJob(text, references), conversation_id: cid,
          ...(studioContext ? { studio_context: studioContext } : {}) }
        const job = this._put((await api.post('/video/media/jobs/', body)).data)
        this.refs = []
        return job
      } catch (e) {
        notify.error(errText(e, 'The request could not be prepared. Nothing was started.'))
        return null
      } finally {
        this.busy = false
      }
    },
    // The images made in this chat, newest first (generated only: an upload is not a result).
    async loadSessionImages(conversationId) {
      if (!conversationId) { this.sessionImages = []; return }
      try {
        const res = await api.getConversationMedia(conversationId, { source: 'generated', type: 'image' })
        this.sessionImages = (res.data.media || []).filter((m) => m.attachment_id && m.url)
          .map((m) => ({ attachment_id: m.attachment_id, url: m.url, title: m.title || m.filename || 'Image',
                         media_type: 'image', created_at: m.created_at,
                         // The card shows this, never the whole image (MEDIA_THUMBNAILS_EVERYWHERE_PLAN.md).
                         thumbnail_url: thumbnailFor({ ...m, media_type: 'image' }) }))
      } catch { /* keep what is shown */ }
    },
    async local(operation, params, { chat, baseAttachmentId = null, sceneId = null } = {}) {
      try {
        const cid = chat ? await chat.ensureConversation() : null
        const res = await api.post('/video/jobs/', {
          operation, params, conversation_id: cid || undefined, base_attachment_id: baseAttachmentId || undefined,
          project_id: this.project ? this.project.project_id : undefined, scene_id: sceneId || undefined,
        })
        return this._put(res.data)
      } catch (e) {
        notify.error(errText(e, 'That edit could not start.'))
        return null
      }
    },
    async start(job, accept = true) {
      try {
        const res = await api.post(`/video/jobs/${job.job_id}/start/`, { accept })
        return this._put(res.data)
      } catch (e) {
        notify.error(errText(e, 'The render could not start.'))
        if (e && e.response && e.response.status === 409) this.refreshJob(job.job_id)
        return null
      }
    },
    async decline(job) {
      try { return this._put((await api.post(`/video/jobs/${job.job_id}/decline/`)).data) }
      catch (e) { notify.error(errText(e, 'The proposal could not be declined. Try again.')); return null }
    },
    async stopWaiting(job) {
      try {
        this._put((await api.post(`/video/jobs/${job.job_id}/stop/`)).data)
        notify.info(`Stopped waiting. ${STOPPED_WAITING}`)
      } catch (e) {
        notify.error(errText(e, 'Could not stop waiting.'))
      }
    },
    async refreshJob(jobId) {
      try { this._put((await api.get(`/video/jobs/${jobId}/`)).data) } catch { /* keep the last state */ }
    },
    dismiss(jobId) {
      const next = { ...this.jobs }
      delete next[jobId]
      this.jobs = next
    },

    // ── project & panel ───────────────────────────────────────────────────────────────────────────
    async loadProject(conversationId) {
      const switched = String(this.conversationId || '') !== String(conversationId || '')
      this.conversationId = conversationId || null
      if (!conversationId) { this.project = null; this.versions = []; return null }
      try {
        const res = await api.get('/video/projects/', { params: { conversation_id: conversationId } })
        // Another conversation was opened while this read was in flight: leave its project alone.
        if (String(this.conversationId) !== String(conversationId)) return this.project
        this.project = res.data.project || null
      } catch {
        if (String(this.conversationId) !== String(conversationId)) return this.project
        // A failed BACKGROUND refresh of the same conversation keeps the project on screen (it used to
        // blank it until the next poll); only a switch to another conversation clears it.
        if (switched) this.project = null
      }
      this.loadVersions()
      return this.project
    },
    async createProject({ chat, title, prompt, targetSeconds }) {
      const cid = await chat.ensureConversation()
      if (!cid) return null
      try {
        const res = await api.post('/video/projects/', {
          conversation_id: cid, title: (title || prompt || 'Untitled video').slice(0, 120),
          aspect_ratio: this.settings.aspect_ratio, target_duration_ms: Math.round((targetSeconds ?? this.targetSeconds) * 1000),
          brief: { goal: prompt || '' },
        })
        this.project = res.data
        this.panelOpen = true
        this.panelTab = 'storyboard'
        return this.project
      } catch (e) {
        notify.error(errText(e, 'Could not create the project.'))
        return null
      }
    },
    // Story video: the project holds the plan; the agent writes the scenes (planning is free) and the
    // user renders scene by scene from the Storyboard.
    async planStory({ prompt, chat }) {
      const text = (prompt || '').trim()
      if (!text) { notify.warning('Describe the story first.'); return false }
      const p = this.project || await this.createProject({ chat, title: text, prompt: text })
      if (!p) return false
      const msg = `Plan a ${this.targetSeconds}-second story video in the open video project: ${text}\n` +
        `Use UPDATE_VIDEO_PROJECT to write the brief and the scenes (aspect ${this.settings.aspect_ratio}). ` +
        `Do not render anything yet.`
      return chat.sendMessage(msg)
    },
    async patchProject(changes) {
      if (!this.project) return null
      try {
        const res = await api.patch(`/video/projects/${this.project.project_id}/`, {
          ...changes, revision: this.project.revision,
        })
        this.project = res.data
        return this.project
      } catch (e) {
        if (e && e.response && e.response.status === 409 && e.response.data.project) {
          this.project = e.response.data.project
          notify.warning('The project changed meanwhile (the assistant may have edited it). Showing the latest.')
        } else {
          notify.error(errText(e, 'Could not save the project.'))
        }
        return null
      }
    },
    async moveScene(index, delta) {
      const scenes = (this.project && this.project.scenes) || []
      const j = index + delta
      if (j < 0 || j >= scenes.length) return
      const next = scenes.slice()
      const [s] = next.splice(index, 1)
      next.splice(j, 0, s)
      await this.patchProject({ scenes: next.map((x) => ({ scene_id: x.scene_id, title: x.title, intent: x.intent,
                                                          planned_ms: x.planned_ms, references: x.references })) })
    },
    // A project's versions, or, in a chat with no project, the chat's own generated and edited videos (the
    // chat keeps its own active video, so Restore works there too).
    // ── Library and Ingredients ───────────────────────────────────────────────────────────────────
    async loadLibraryProjects() {
      try {
        // Every page (the filter lists them all; the list used to stop at 100, ADM-1444 B3).
        this.libraryProjects = (await allProjects()).map((p) => ({ project_id: p.project_id, title: p.title || 'Untitled video' }))
      } catch {
        this.libraryProjects = []
      }
    },
    // `preset`: only the files made in chats started from that look (a look id the backend accepts; anything else
    // lists every file). Left out, the filter already set stays, so "Load more" and the other filters keep it.
    async loadLibrary({ more = false, preset } = {}) {
      const lib = this.library
      if (preset !== undefined) lib.preset = typeof preset === 'string' && LOOK_ID.test(preset) ? preset : ''
      const page = more ? lib.page + 1 : 1
      lib.loading = true
      lib.error = ''
      try {
        const res = await api.get('/video/library/', { params: {
          type: lib.type, source: lib.source, q: lib.q || undefined, project_id: lib.project || undefined, preset: lib.preset || undefined, page, limit: 40 } })
        lib.items = more ? [...lib.items, ...(res.data.items || [])] : (res.data.items || [])
        lib.page = page
        lib.hasMore = !!res.data.has_more
      } catch (e) {
        lib.error = errText(e, 'Could not load your Library.')
      } finally {
        lib.loading = false
      }
    },
    // Elements (the backend's Ingredients, ELEMENTS_V2_PLAN.md): a filter narrows the list; folders come with it.
    async loadIngredients(q = '', { status = '', folder } = {}) {
      this.ingredientsLoading = true
      this.ingredientsError = ''
      try {
        const params = { ...(q ? { q } : {}), ...(status ? { status } : {}), ...(folder !== undefined && folder !== null ? { folder } : {}) }
        const data = (await api.get('/video/ingredients/', { params })).data
        this.ingredients = data.ingredients || []
        this.ingredientFolders = data.folders || []
        return true
      } catch {
        this.ingredients = []
        this.ingredientsError = 'Could not load your Elements.'
        return false
      } finally { this.ingredientsLoading = false }
    },
    async loadIngredientSchema() {
      if (this.ingredientSchema) return this.ingredientSchema
      try { this.ingredientSchema = (await api.get('/video/ingredients/schema/')).data } catch { this.ingredientSchema = null }
      return this.ingredientSchema
    },
    _putIngredient(row) {
      if (!row) return row
      const known = this.ingredients.some((i) => i.ingredient_id === row.ingredient_id)
      this.ingredients = known ? this.ingredients.map((i) => (i.ingredient_id === row.ingredient_id ? row : i)) : [row, ...this.ingredients]
      if (row.folder && !this.ingredientFolders.includes(row.folder)) this.ingredientFolders = [...this.ingredientFolders, row.folder].sort()
      return row
    },
    async createIngredient({ kind, name, description, attachmentIds }) {
      try {
        const res = await api.post('/video/ingredients/', { kind, name, description, attachment_ids: attachmentIds })
        this._putIngredient(res.data)
        notify.success(`Saved "${res.data.name}" as a draft Element. Approve it on Elements to use it.`)
        return res.data
      } catch (e) {
        notify.error(errText(e, 'Could not save the Element.'))
        return null
      }
    },
    async updateIngredient(id, changes) {
      try {
        return this._putIngredient((await api.patch(`/video/ingredients/${id}/`, changes)).data)
      } catch (e) {
        notify.error(errText(e, 'Could not save the Element.'))
        return null
      }
    },
    async deleteIngredient(id) {
      try {
        await api.delete(`/video/ingredients/${id}/`)
        this.ingredients = this.ingredients.filter((i) => i.ingredient_id !== id)
        return true
      } catch (e) {
        notify.error(errText(e, 'Could not delete the Element.'))
        return false
      }
    },
    // Approve answers { row } or { error } so the approval form can show the refusal next to its fields.
    async approveIngredient(id, { rights, likeness } = {}) {
      try {
        const row = this._putIngredient((await api.post(`/video/ingredients/${id}/approve/`, {
          ...(rights ? { rights } : {}), ...(likeness ? { likeness } : {}) })).data)
        notify.success(`Approved "${row.name}".`)
        return { row }
      } catch (e) {
        return { error: e.response?.data?.error || { message: 'Could not approve the Element.' } }
      }
    },
    async setIngredientStatus(id, status) {
      try {
        return this._putIngredient((await api.post(`/video/ingredients/${id}/status/`, { status })).data)
      } catch (e) {
        notify.error(errText(e, 'Could not change the Element.'))
        return null
      }
    },
    async revokeIngredientRights(id) {
      try {
        return this._putIngredient((await api.delete(`/video/ingredients/${id}/rights/`)).data)
      } catch (e) {
        notify.error(errText(e, 'Could not withdraw the rights record.'))
        return null
      }
    },
    async loadIngredientVersions(id) {
      try { return (await api.get(`/video/ingredients/${id}/versions/`)).data.versions || [] } catch (e) {
        notify.error(errText(e, 'Could not load the versions.'))
        return null
      }
    },
    async loadIngredientVersion(id, number) {
      try { return (await api.get(`/video/ingredients/${id}/versions/${number}/`)).data } catch (e) {
        notify.error(errText(e, 'Could not load that version.'))
        return null
      }
    },
    async restoreIngredientVersion(id, number) {
      try {
        const row = this._putIngredient((await api.post(`/video/ingredients/${id}/versions/${number}/restore/`)).data)
        notify.success(`Restored version ${number} of "${row.name}" as a draft.`)
        return row
      } catch (e) {
        notify.error(errText(e, 'Could not restore that version.'))
        return null
      }
    },
    // A Library file is used in the open project (one is created when none is open); it is linked to the
    // project on the server, which is what lets the project's renders use it, and added to the composer.
    async _projectForLibrary(chat, title) {
      if (this.project) return this.project
      const tab = this.panelTab
      const p = await this.createProject({ chat, title: title || 'Untitled video', prompt: '' })
      this.panelTab = tab
      return p
    },
    async useLibraryItem(item, role, { chat } = {}) {
      const p = await this._projectForLibrary(chat, item.title)
      if (!p) return false
      try {
        const res = await api.post(`/video/projects/${p.project_id}/assets/`, {
          attachment_id: item.attachment_id, role, source: 'library' })
        this.project = res.data
        this.addExistingRef(item, role)
        notify.success(`${item.title || 'File'} added to this video.`)
        return true
      } catch (e) {
        notify.error(errText(e, 'Could not use that file.'))
        return false
      }
    },
    async useIngredient(ing, { chat } = {}) {
      const p = await this._projectForLibrary(chat, ing.name)
      if (!p) return false
      try {
        const res = await api.post(`/video/ingredients/${ing.ingredient_id}/use/`, { project_id: p.project_id })
        this.project = res.data.project
        for (const f of ing.files || []) this.addExistingRef(f, ing.role)
        notify.success(`${ing.name} added to this video.`)
        return true
      } catch (e) {
        notify.error(errText(e, 'Could not use that Element.'))
        return false
      }
    },
    queueUse(entry) { if (entry) this.queuedUse = [...this.queuedUse, entry] },
    // Apply what the Library pages queued. Each entry is removed only once it is applied, so a failure keeps
    // it for the next try instead of losing the user's choice.
    async applyQueuedUse({ chat } = {}) {
      while (this.queuedUse.length) {
        const [entry] = this.queuedUse
        const ok = entry.kind === 'ingredient'
          ? await this.useIngredient(entry.ingredient, { chat })
          : await this.useLibraryItem(entry.item, entry.role, { chat })
        if (!ok) return false
        this.queuedUse = this.queuedUse.slice(1)
      }
      return true
    },
    // The open chat's versions, newest first: video takes (a project's takes when one is open) or, with
    // `{ type: 'image' }`, its pictures. Both reads are paged the same way ({versions, page, page_size, has_more,
    // active_attachment_id}); `{ more: true }` adds the next older page. A failed read sets the list's
    // `error` (shown as an error, never as an empty list).
    async loadVersions({ type = 'video', more = false } = {}) {
      const kind = type === 'image' ? 'image' : 'video'
      const key = kind === 'image' ? 'imageVersions' : 'versions'
      const projectId = kind === 'video' ? (this.project?.project_id || null) : null
      const conversationId = this.conversationId || null
      const meta = this.versionsMeta[kind]
      const page = more ? (meta.page || 1) + 1 : 1
      const read = ++versionReads[kind]
      const stillCurrent = () => read === versionReads[kind] && (this.conversationId || null) === conversationId
        && (kind === 'image' || (this.project?.project_id || null) === projectId)
      if (!projectId && !conversationId) { this[key] = []; this.versionsMeta[kind] = blankVersions(); return }
      this.versionsMeta[kind] = { ...meta, loading: true, error: '' }
      try {
        const res = projectId
          ? await api.get(`/video/projects/${projectId}/versions/`, { params: { page, page_size: VERSIONS_PAGE_SIZE } })
          : await api.get('/video/versions/', { params: { conversation_id: conversationId, type: kind, page, page_size: VERSIONS_PAGE_SIZE } })
        if (!stillCurrent()) return
        const data = (res && res.data) || {}
        const rows = data.versions || []
        const seen = new Set(more ? this[key].map((v) => String(v.attachment_id)) : [])
        this[key] = more ? [...this[key], ...rows.filter((v) => !seen.has(String(v.attachment_id)))] : rows
        const active = data.active_attachment_id ?? (this[key].find((v) => v.is_active) || {}).attachment_id ?? null
        this.versionsMeta[kind] = { page: data.page || page, hasMore: !!data.has_more, loading: false, error: '', activeAttachmentId: active }
      } catch {
        if (!stillCurrent()) return
        if (!more) this[key] = []
        this.versionsMeta[kind] = { ...this.versionsMeta[kind], loading: false,
          error: more ? 'Could not load older versions. Try again.' : 'Could not load versions. Try again.' }
      }
    },
    async pin(item, role, conversationId) {
      if (!this.project) return
      try {
        const res = await api.post(`/video/projects/${this.project.project_id}/assets/`, {
          attachment_id: item.attachment_id, role, conversation_id: conversationId,
        })
        this.project = res.data
      } catch (e) { notify.error(errText(e, 'Could not add that file to the project.')) }
    },
    async unpin(asset) {
      if (!this.project) return
      try {
        const res = await api.delete(`/video/projects/${this.project.project_id}/assets/`, { data: { asset_id: asset.asset_id } })
        this.project = res.data
      } catch { /* unchanged */ }
    },
    // Restore: moves the active pointer only, for an image or a video: no render, no cost (plan F16).
    async restore(version, { conversationId, sceneId, type } = {}) {
      const kind = type === 'image' || version.media_type === 'image' ? 'image' : 'video'
      const key = kind === 'image' ? 'imageVersions' : 'versions'
      const label = version.version ? `Version v${version.version}` : 'That version'
      try {
        const res = await api.post('/video/selection/', {
          attachment_id: version.attachment_id, conversation_id: conversationId || undefined,
          ...(kind === 'video' ? { project_id: this.project ? this.project.project_id : undefined, scene_id: sceneId || undefined } : {}),
        })
        const data = (res && res.data) || {}
        if (data.ok === false) throw new Error('refused')
        const active = data.active_attachment_id || version.attachment_id
        this[key] = this[key].map((v) => ({ ...v, is_active: String(v.attachment_id) === String(active) }))
        this.versionsMeta[kind] = { ...this.versionsMeta[kind], activeAttachmentId: active }
        if (kind === 'video') {
          this.previewAttachmentId = null
          if (this.project) await this.loadProject(conversationId)
        }
        notify.success(`${label} is now the active ${kind}.`)
        return true
      } catch (e) {
        notify.error(errText(e, 'Could not restore that version.'))
        return false
      }
    },
    // "Use again": a result's prompt and settings back into the composer (and the Manual form's store settings).
    // It never runs or spends anything: the person still presses Generate and approves the priced card.
    useAgain(generation) {
      if (!generation || typeof generation !== 'object') return false
      const prompt = String(generation.prompt || '').slice(0, 8000)
      const s = generation.settings || {}
      if (generation.modality === 'image') {
        this.setKind('image')
        const model = this.image.models.find((m) => String(m.model_id) === String(generation.model || ''))
        if (model) this.image.modelId = String(model.model_id)
        if (s.aspect_ratio) this.image.aspect_ratio = String(s.aspect_ratio)
        if (Number(s.n) > 0) this.image.n = Number(s.n)
      } else if (generation.modality === 'video') {
        this.setKind('video')
        const route = generation.route_id != null ? findRoute(this.routes, generation.route_id) : null
        if (route) this.routeId = String(generation.route_id)
        const o = optionsFor(this.route)
        const fits = (list, v) => !list.length || list.map(String).includes(String(v))
        if (s.aspect_ratio && fits(o.aspectRatios, s.aspect_ratio)) this.settings.aspect_ratio = String(s.aspect_ratio)
        if (s.duration && fits(o.durations, s.duration)) this.settings.duration = Number(s.duration)
        if (s.resolution && fits(o.resolutions, s.resolution)) this.settings.resolution = String(s.resolution)
        const sound = s.sound ?? s.audio
        if (typeof sound === 'boolean') this.settings.sound = sound
      }
      this.studioDraft = prompt
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('video-compose', { detail: { text: prompt, generation } }))
      return true
    },
    // "Edit": this result becomes the base of the edit flow (base_attachment_id = its attachment_id). Returns where
    // that flow is: Enhance for a video, Image edit for a picture. Nothing is sent or spent.
    editFrom(item, { conversationId } = {}) {
      if (!item || !item.attachment_id) return null
      const kind = item.media_type === 'video' ? 'video' : 'image'
      this.refs = []
      this.addExistingRef({ ...item, media_type: kind }, 'edit_source')
      const ref = this.refs.find((r) => r.attachment_id === item.attachment_id)
      if (ref) { ref.base_attachment_id = item.attachment_id; ref.thumbnail_url = item.thumbnail_url }
      return { path: kind === 'video' ? studioPath('enhance') : studioPath('edit'),
               query: { ...(conversationId ? { conversation: String(conversationId) } : {}), useIn: '1', mode: this.studioMode } }
    },
    openPanel(tab) {
      this.panelOpen = true
      if (tab) this.panelTab = tab
    },
    closePanel() { this.panelOpen = false },
    reset() {
      this.jobs = {}
      this.sessionImages = []
      this.conversationId = null
      this.pendingSwitch = null
      this.project = null
      this.versions = []
      this.imageVersions = []
      this.versionsMeta = { video: blankVersions(), image: blankVersions() }
      this.refs = []
      this.previewAttachmentId = null
      this.compareAttachmentId = null
      this.panelOpen = false
    },
  },
})
