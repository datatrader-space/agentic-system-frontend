import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)
// The apps picker's coloured app badges (owner, 2026-12-02: "colourful modern icons and logos"): every app is a round
// badge in its own colour with a white mark, as a modern builder shows its apps. One place decides the colour:
//
//   * a known service, by its connector slug or its name: the brand's own colour (darkened where white on it would
//     not reach 4.5:1, so the mark always reads);
//   * a built-in tool app (`builtin.<slug>`): the colour of what it does;
//   * anything else: a steady colour made from its name, so an app keeps its colour between visits.
//
// The mark is the app's Iconify icon (simple-icons glyphs are one colour, made for exactly this). A colour is never
// the only thing that tells two apps apart: the name is always beside it.

const BRANDS = Object.freeze({
  github: '#24292F', gmail: '#C5221F', google: '#1A73E8', 'google-drive': '#188038', googledrive: '#188038',
  'google-analytics': '#B45309', 'google-analytics-ga4': '#B45309', 'google-sheets': '#188038', slack: '#4A154B',
  jira: '#0052CC', twilio: '#D61F3A', highlevel: '#155EEF', x: '#000000', twitter: '#000000', aws: '#232F3E',
  notion: '#191919', supabase: '#1F7A55', telegram: '#1A73AB', discord: '#4752C4', hubspot: '#C2410C',
  stripe: '#5851EA', shopify: '#4A7A31', salesforce: '#0B6EB0', openai: '#0B7A5F', mongodb: '#2F7D32',
  redis: '#C62828', postgres: '#3557B7', postgresql: '#3557B7', mysql: '#33638C', microsoft: '#0067B8',
  outlook: '#0067B8', teams: '#4B53BC', dropbox: '#0052D9', zoom: '#0B5CFF', whatsapp: '#0F7A6C',
  instagram: '#C13584', facebook: '#1464D2', linkedin: '#0A66C2', youtube: '#CC0000', trello: '#0052CC',
  asana: '#C2410C', monday: '#D6283F', airtable: '#1F6FD1', calendly: '#0057D9', mailchimp: '#241C15',
  gitlab: '#C2410C', bitbucket: '#0052CC', vercel: '#000000', cloudflare: '#B45309', figma: '#A3361F',
  zapier: '#C2410C', webflow: '#1F4FD8', wordpress: '#21759B', anthropic: '#A3542E', gemini: '#1A73E8',
  sendgrid: '#1A73B8', mailgun: '#C02E2E', intercom: '#1F6FEB', zendesk: '#03363D', freshdesk: '#1A73B8',
  clickup: '#6B46E5', linear: '#4B4FCC', sentry: '#362D59', datadog: '#632CA6', pagerduty: '#047C3F',
  quickbooks: '#2B7A0B', xero: '#0B7FAB', paypal: '#003087', square: '#1E1E1E', woocommerce: '#7F54B3',
})

const BUILTIN = Object.freeze({
  web: '#2563EB', files: '#B45309', email: '#DC2626', media: '#DB2777', server: '#334155', text: '#0F766E',
  'training-data': '#7C3AED', workflows: '#4F46E5', signals: '#C2410C', knowledge: '#0E7490', aadml: '#1D4ED8',
  code: '#6D28D9', automation: '#A16207', canvas: '#0369A1', ai: '#9333EA', other: '#475569',
  github: BRANDS.github, 'google-drive': BRANDS['google-drive'], 'google-analytics': BRANDS['google-analytics'],
  twilio: BRANDS.twilio, highlevel: BRANDS.highlevel, jira: BRANDS.jira, x: BRANDS.x, aws: BRANDS.aws,
})

const MCP = '#475569'

// The mark of each built-in app (the backend's apps.BUILTIN_APPS names the same icons). Written here so the page
// BUNDLES them (scripts/vite-icon-subset.js bundles the icon names written in src/): a built-in app's name is a
// constant of the backend's code, never a stored row, so AADML's /api/iconify does not have it and the badge would
// be empty (AWS and Canvas were). A connector's own icon is a stored row and is served by /api/iconify.
const BUILTIN_ICONS = Object.freeze({
  github: 'simple-icons:github', 'google-drive': 'simple-icons:googledrive',
  'google-analytics': 'simple-icons:googleanalytics', twilio: 'simple-icons:twilio', highlevel: 'lucide:briefcase-business',
  jira: 'simple-icons:jira', x: 'simple-icons:x', aws: 'simple-icons:amazonwebservices', web: 'lucide:globe',
  files: 'lucide:folder', email: 'lucide:mail', media: 'lucide:image', server: 'lucide:terminal', text: 'lucide:type',
  'training-data': 'lucide:database', workflows: 'lucide:workflow', signals: 'lucide:radio', knowledge: 'lucide:book-open',
  aadml: 'lucide:cpu', code: 'lucide:code', automation: 'lucide:zap', canvas: 'lucide:layout-template', ai: 'lucide:sparkles',
  other: 'lucide:wrench',
})

/** The bundled mark of a built-in app (key "builtin.<slug>"), or '' (then the app's own icon is drawn). */
export function builtinIcon(app) {
  const key = slug(app?.key)
  return key.startsWith('builtin.') ? BUILTIN_ICONS[key.slice('builtin.'.length)] || '' : ''
}

const slug = (v) => String(v || '').toLowerCase().trim()

// A steady, readable colour from a name: its hue from a small hash, saturation and lightness kept where white text
// on it stays legible.
function fromName(name) {
  let h = 0
  for (const ch of slug(name)) h = (h * 31 + ch.charCodeAt(0)) % 360
  return `hsl(${h} 55% 38%)`
}

/** The badge colour of an app read by `readApps` ({ key, name, kind, provider }). */
export function appColor(app) {
  const key = slug(app?.key)
  const [kind, rest = ''] = key.split(/\.(.*)/s)
  if (kind === 'builtin' && BUILTIN[rest]) return BUILTIN[rest]
  if (kind === 'connector') {
    const hit = BRANDS[rest] || BRANDS[rest.split(/[-_]/)[0]]
    if (hit) return hit
  }
  if (BRANDS[slug(app?.provider)]) return BRANDS[slug(app.provider)]
  // By the app's name: its first word that names a known brand ("Google Drive & Docs" -> google-drive or google).
  const words = slug(app?.name).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean)
  for (let i = 0; i < words.length; i++) {
    const two = words.slice(i, i + 2).join('-')
    if (BRANDS[two]) return BRANDS[two]
    if (BRANDS[words[i]]) return BRANDS[words[i]]
  }
  if (kind === 'mcp') return MCP
  return fromName(app?.name || key)
}
