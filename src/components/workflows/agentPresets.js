// The built-in agent steps of the AI tab (ADM-1471 part B; backend agent/services/workflow_graph/agent_presets.py):
// the Coding agent, the Video agent and the Training Data agent. Each is an Agent step (`agent.run`) whose
// `data.preset` names it; the server's step registry sends them with the Agent step (`presets`: id, label, sub, agent,
// defaults, outputs), so this file only knows how they LOOK (an icon each) and how a card, the picker and the Input
// pane read them. The agent is the built-in one, fixed: a preset step names no agent of the person's.
//
// Pure, so it is tested without a DOM.
import { wfDef } from '@/config/wfNodeDefinitions'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

export const PRESET_TYPE = 'agent.run'
// Each preset's Lucide icon (bundled with the page: an icon must be named in the page's code, ADM-1342).
export const PRESET_ICONS = Object.freeze({
  coding: 'lucide:code-xml',
  video: 'lucide:clapperboard',
  training_data: 'lucide:graduation-cap',
})

/** The presets the server offers, in its order ([] before the registry is read). */
export function agentPresets() {
  const list = wfDef(PRESET_TYPE)?.presets
  return Array.isArray(list) ? list.filter((p) => p && typeof p.id === 'string' && p.id) : []
}

/** The preset entry of a step (`{ id, label, sub, agent, defaults, outputs }`), or null for any other step. */
export function presetOf(type, data) {
  if (type !== PRESET_TYPE) return null
  const id = data && typeof data.preset === 'string' ? data.preset : ''
  return id ? agentPresets().find((p) => p.id === id) || null : null
}

const isSet = (v) => v !== null && v !== undefined && String(v).trim() !== ''

/** Whether a preset step has what it needs to run: its task, and the project of a Coding or Training Data agent. */
export function presetConfigured(data) {
  const d = data || {}
  if (!isSet(d.prompt)) return false
  if (d.preset === 'coding') return isSet(d.code_workspace)
  if (d.preset === 'training_data') return isSet(d.training_project)
  return true
}

/** The card's badge line for a configured preset step: its agent and the choice that matters most. */
export function presetBadge(preset, data) {
  const d = data || {}
  if (preset.id === 'coding') {
    // ADM-1548: a draft pull request, or pushing to an existing branch with no pull request.
    if (d.pull_request === 'draft') return `${preset.agent} · opens a draft pull request`
    if (d.pull_request) return `${preset.agent} · opens a pull request`
    return d.existing_branch === true ? `${preset.agent} · works on an existing branch` : preset.agent
  }
  if (preset.id === 'video') {
    const bits = [d.video_model || 'Default video model', Number(d.duration) > 0 ? `${Number(d.duration)} s` : '', d.aspect_ratio || '']
    return bits.filter(Boolean).join(' · ')
  }
  return d.dataset ? `${preset.agent} · ${d.dataset}` : preset.agent
}

const SAMPLE_BY_KIND = { text: '(text)', number: 0, list: [], object: {}, boolean: false }

/** What the Input pane shows for a preset step before it has run: each output it hands on, by kind. */
export function presetSample(preset) {
  const out = {}
  for (const [name, spec] of Object.entries(preset.outputs || {})) {
    const v = SAMPLE_BY_KIND[spec?.kind]
    out[name] = v === undefined ? `(${spec?.kind || 'value'})` : (Array.isArray(v) ? [] : (v && typeof v === 'object' ? {} : v))
  }
  return out
}

/** The picker items of the presets: an Agent step with the preset's own fields. */
export function presetPickItems(stepIcon = PRESET_ICONS.coding) {
  return agentPresets().map((p) => ({
    id: `preset:${p.id}`, kind: 'node', nodeType: PRESET_TYPE, data: { ...(p.defaults || {}), preset: p.id },
    label: p.label, description: p.sub || '', icon: PRESET_ICONS[p.id] || stepIcon, category: 'agent',
  }))
}

// ── the Video agent's model list and price (GET /api/video/routes/?task=text_to_video, POST /api/video/quote/) ──

/** Seconds a route's price label is for ("~$0.56 for 5 s at 720p" -> 5), or null. */
export function labelSeconds(label) {
  const m = /for (\d+(?:\.\d+)?) s\b/.exec(String(label || ''))
  return m ? Number(m[1]) : null
}

/** The price per second of a route entry in US dollars, or null when it has no published price. */
export function perSecond(route) {
  const usd = Number(route?.price_usd)
  const s = labelSeconds(route?.price_label)
  return Number.isFinite(usd) && usd > 0 && s ? usd / s : null
}

export function money(usd) {
  const n = Number(usd)
  if (!Number.isFinite(n)) return ''
  return n >= 1 ? `$${n.toFixed(2)}` : `$${n.toFixed(n >= 0.1 ? 2 : 3)}`
}

/** One model as the picker lists it: "Kling 3.0 Pro · $0.112/s". */
export function routeOption(route) {
  const each = perSecond(route)
  const name = route?.name || route?.model || ''
  // A second costs cents: three decimals say it ($0.134/s), where a whole video's two are enough.
  const rate = each ? `$${each.toFixed(each < 1 ? 3 : 2)}/s` : ''
  return { value: String(route?.model || ''), label: rate ? `${name} · ${rate}` : `${name} · price not published` }
}

/** The values a route makes for one setting (durations, resolutions, aspect ratios), from its schema. */
export function routeChoices(route, key) {
  const prop = route?.schema?.properties?.[key]
  return Array.isArray(prop?.enum) ? prop.enum : []
}

/** The cost line under the Video agent's settings, from a quote (or why there is none). */
export function costLine(quote, data) {
  if (!quote) return ''
  const what = [Number(data?.duration) > 0 ? `${Number(data.duration)} s` : '', data?.resolution || '', data?.aspect_ratio || '']
    .filter(Boolean).join(', ')
  if (quote.pricing_status === 'unknown') return `This model publishes no exact price: at most ${money(quote.max_usd)} is held for each video${what ? ` (${what})` : ''}.`
  const about = quote.pricing_status === 'exact' ? '' : 'about '
  return `Each video costs ${about}${money(quote.estimate_usd)}${what ? ` (${what})` : ''}. You pay what the provider charges.`
}
