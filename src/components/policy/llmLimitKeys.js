// ADM-1557: the model-limit keys an ORGANIZATION or a WORKSPACE may set (agent/services/llm_policy.py:
// SCOPED_LLM_KEYS). Everything else in an llm_policy is a platform-only setting; the server refuses it from them.
export const LIMIT_KEYS = ['max_input_tokens', 'max_images_per_turn', 'max_image_bytes', 'max_image_width', 'max_image_height']
export const SCOPED_LLM_KEYS = [...LIMIT_KEYS, 'image_downscale_enabled']

// Only the keys an organization or a workspace may set. An older save may hold a platform-only switch; sending it
// back would be refused, so it is dropped on load.
export function scopedLlmPolicy(policy) {
  const out = {}
  if (!policy || typeof policy !== 'object') return out
  for (const k of SCOPED_LLM_KEYS) if (policy[k] !== undefined && policy[k] !== null) out[k] = policy[k]
  return out
}
