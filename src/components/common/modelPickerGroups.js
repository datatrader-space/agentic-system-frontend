// How the model picker groups, labels and judges models (backend ADM-1402). Kept apart from the component so the
// rules are testable on their own.
//
// - A model's GROUP is its maker (the "openai" of "openai/gpt-x"), and for a platform administrator also the
//   connection it runs through: "OpenRouter" (an OpenRouter connection) or "Standalone" (the maker's own or another
//   direct connection). People who are not administrators never see the connection (owner, 2026-10-29: people never
//   see which provider AADML runs a model on), so their rows carry no provider and their groups no tag.
// - A model FITS a slot when the server says so (`slots`, model_defaults.slots_for: the same rule the save checks).
//   A row without `slots` (a list the server already filtered for one slot) fits.

export const VENDOR_LABELS = {
  aadml: 'AADML',
  anthropic: 'Anthropic', openai: 'OpenAI', google: 'Google', 'meta-llama': 'Meta',
  meta: 'Meta', mistralai: 'Mistral', mistral: 'Mistral', deepseek: 'DeepSeek',
  'x-ai': 'xAI', qwen: 'Qwen', cohere: 'Cohere', perplexity: 'Perplexity',
  microsoft: 'Microsoft', nvidia: 'NVIDIA', amazon: 'Amazon', ai21: 'AI21',
  nousresearch: 'Nous', cognitivecomputations: 'Cognitive', liquid: 'Liquid', 'z-ai': 'Z.ai',
  minimax: 'MiniMax', moonshotai: 'Moonshot AI', 'black-forest-labs': 'Black Forest Labs', bytedance: 'ByteDance',
  'bytedance-seed': 'ByteDance Seed', elevenlabs: 'ElevenLabs', fal: 'Fal', openrouter: 'OpenRouter',
}
// A model id that starts with the ROUTE it runs through, not its maker ("fal-ai/flux-lora"): its maker is not in
// the id. For an administrator the group is that connection's provider; for anyone else "Other".
const ROUTE_PREFIXES = new Set(['fal-ai', 'fal', 'openrouter', 'elevenlabs'])
export const FREE_GROUP = 'free'

export const KIND_LABELS = {
  chat: 'Chat', unknown: 'Chat', speech: 'Speech', transcription: 'Transcription', image: 'Image', video: 'Video',
  embedding: 'Embedding', rerank: 'Rerank', decision: 'Decision', batch: 'Batch', other: 'Other',
}
// What each slot needs, in words, for a model that does not fit.
export const SLOT_NEEDS = {
  default_model: 'a chat model that can use tools',
  fast_model: 'a chat model that can use tools',
  dream_model: 'a chat model',
  vision_model: 'a model that reads images',
  video_input_model: 'a model that reads video',
  image_model: 'an image model',
  video_model: 'a video model',
  audio_model: 'a speech or audio model',
  audio_transcription_model: 'a transcription model',
  inline_completion_model: 'a fill-in-the-middle code model',
  ask_llm_model_id: 'a chat model', summarize_model_id: 'a chat model',
  artifact_summarize_model_id: 'a chat model', enrichment_model_id: 'a chat model', verifier_model_id: 'a chat model',
  rag_contextual_model_id: 'a chat model', planning_model_id: 'a chat model',
  embedding_model_id: 'an embedding model',
}

export function kindOf(m) {
  if (m?.is_embedding) return 'embedding'
  return m?.kind || 'unknown'
}
export const kindLabel = (m) => KIND_LABELS[kindOf(m)] || 'Other'

export function vendorKey(m) {
  if (m?.metadata?.ready_model) return 'aadml'           // AADML's own hosted models (aadml_provider.py)
  const id = m?.model_id || ''
  // "~anthropic/claude-sonnet-latest" is OpenRouter's alias of a maker's latest model: the same maker as "anthropic".
  const raw = (id.includes('/') ? id.split('/')[0] : (m?.metadata?.vendor || '')).toLowerCase().replace(/^~+/, '')
  if (raw && !ROUTE_PREFIXES.has(raw)) return raw
  // The id names a route or nothing: an administrator sees the connection's own provider type (fal, elevenlabs),
  // a person "other".
  return (m?.provider_type || 'other').toLowerCase()
}
export function vendorLabel(key) {
  return VENDOR_LABELS[key] || (key === 'other' ? 'Other' : key.charAt(0).toUpperCase() + key.slice(1))
}

// "openrouter" | "standalone" | "" (no provider on the row: not an administrator).
export function connectionOf(m) {
  if (!m?.provider_type) return ''
  return m.provider_type === 'openrouter' ? 'openrouter' : 'standalone'
}
export const CONNECTION_LABELS = { openrouter: 'OpenRouter', standalone: 'Standalone' }

export const isBatch = (m) => /:batch$/.test(m?.model_id || '')
// Free = OpenRouter's own free models only: a ":free" id, or the "openrouter/free" router. A token price of 0 is NOT
// free: OpenRouter lists its video models (Veo, Seedance, ...) with prompt and completion "0" because they are billed
// per second, a price /models does not give.
export function isFree(m) {
  const id = m?.model_id || ''
  return /:free$/.test(id) || id === 'openrouter/free'
}

export function fitsSlot(m, slot) {
  if (!slot) return true
  return Array.isArray(m?.slots) ? m.slots.includes(slot) : true
}

// Why a model cannot be picked for the slot, in words.
export function whyNot(m, slot) {
  if (m?.is_active === false) return 'Switched off'
  const kind = kindOf(m)
  if ((slot === 'default_model' || slot === 'fast_model') && (kind === 'chat' || kind === 'unknown') && m?.supports_tools === false) {
    return "Can't use tools, so an agent can't work on it"
  }
  const needs = SLOT_NEEDS[slot]
  const label = `${KIND_LABELS[kind] || 'Other'} model`
  return needs ? `${label}: this needs ${needs}` : `${label}: not for this setting`
}

// The provider rows: one per maker (and connection, when known), "Free" first, then the standalone groups, then the
// OpenRouter groups, each A to Z. `fit` counts the models the slot can take.
export function groupModels(models, slot) {
  const map = new Map()
  const free = { key: FREE_GROUP, vendor: FREE_GROUP, connection: '', label: 'Free', models: [], fit: 0 }
  for (const m of models) {
    const vendor = vendorKey(m)
    const connection = connectionOf(m)
    const key = `${connection}:${vendor}`
    if (!map.has(key)) map.set(key, { key, vendor, connection, label: vendorLabel(vendor), models: [], fit: 0 })
    const g = map.get(key)
    g.models.push(m)
    if (fitsSlot(m, slot)) g.fit += 1
    if (isFree(m)) {
      free.models.push(m)
      if (fitsSlot(m, slot)) free.fit += 1
    }
  }
  const order = { standalone: 0, '': 1, openrouter: 2 }
  const rest = [...map.values()].sort((a, b) => (order[a.connection] - order[b.connection]) || a.label.localeCompare(b.label))
  return free.models.length ? [free, ...rest] : rest
}

// A group's models, the ones the slot takes first; each part A to Z.
export function splitByFit(models, slot) {
  const byName = (a, b) => (a.name || '').localeCompare(b.name || '')
  return {
    fit: models.filter((m) => fitsSlot(m, slot)).sort(byName),
    other: models.filter((m) => !fitsSlot(m, slot)).sort(byName),
  }
}
