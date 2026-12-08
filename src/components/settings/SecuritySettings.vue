<template>
  <div class="panel">
    <!-- The account's own username for the browser's password manager: the password fields below belong to this
         account, so it fills them here instead of treating the Settings search box as the username (ADM-1488). -->
    <input type="text" name="username" autocomplete="username" :value="currentUser?.email || currentUser?.username || ''"
           readonly hidden aria-hidden="true" tabindex="-1" class="pm-username" />
    <!-- Session -->
    <div class="card">
      <h3 class="card-title">Session</h3>
      <p class="card-sub">You're signed in as <strong>{{ currentUser?.username || 'this account' }}</strong>.</p>
      <div class="row">
        <div>
          <div class="row-label">Sign out</div>
          <div class="row-hint">End your session on this device.</div>
        </div>
        <button class="btn-danger" @click="logout">Sign out</button>
      </div>
      <div class="row">
        <div>
          <div class="row-label">Sign out everywhere else</div>
          <div class="row-hint">End every other session of this account, on any browser or device. This one stays signed in.</div>
        </div>
        <div class="confirm-row">
          <input v-model="others.password" type="password" placeholder="Password" class="inp" autocomplete="current-password" />
          <button class="btn-danger" :disabled="busy.others || !others.password" @click="signOutOthers">Sign out others</button>
        </div>
      </div>
    </div>

    <!-- Where you're signed in (ADM-1488) -->
    <div class="card">
      <h3 class="card-title">Where you're signed in</h3>
      <p class="card-sub" aria-live="polite">{{ sessionsSummary }}</p>

      <LoadError
        v-if="sessionsState === 'error'"
        compact
        title="Couldn't load your sessions"
        @retry="loadSessions"
      />
      <ul v-else-if="sessionsState === 'loading' && !sessions.length" class="sess-list" aria-busy="true">
        <li v-for="n in 2" :key="n" class="sess-row skeleton"><span class="sess-icon" /><span class="sk-line" /></li>
      </ul>
      <ul v-else class="sess-list">
        <li v-for="s in sessions" :key="s.id" class="sess-row">
          <span class="sess-icon" aria-hidden="true">
            <component :is="deviceIcon(s.device_type)" :size="18" :stroke-width="1.75" />
          </span>
          <div class="sess-body">
            <div class="row-label">
              {{ deviceName(s) }}
              <span v-if="s.current" class="chip ok sm">This device</span>
            </div>
            <div class="row-hint">
              <template v-if="s.current">Active now</template>
              <template v-else>Last active {{ relativeTime(s.last_active_at) }}</template>
              <template v-if="s.ip_address"> · {{ s.ip_address }}</template>
              · Signed in {{ fmtDate(s.signed_in_at) }}<template v-if="methodLabel(s.sign_in_method)"> with {{ methodLabel(s.sign_in_method) }}</template>
            </div>
          </div>
          <button
            v-if="!s.current"
            class="btn-danger sm"
            :disabled="endingId === s.id"
            :aria-label="`Sign out ${deviceName(s)}`"
            @click="signOutOne(s)"
          >{{ endingId === s.id ? 'Signing out…' : 'Sign out' }}</button>
        </li>
      </ul>

      <div v-if="appsCount > 0" class="apps-line">
        <Blocks :size="15" :stroke-width="1.75" aria-hidden="true" />
        <span>{{ appsCount }} app{{ appsCount === 1 ? '' : 's' }} connected to your account (AADML Code, AI assistants).</span>
        <router-link to="/dashboard/integrations" class="otp-link">Manage apps</router-link>
      </div>
    </div>

    <!-- Email verification -->
    <div class="card">
      <h3 class="card-title">Email</h3>
      <p class="card-sub">{{ currentUser?.email || currentUser?.username }}</p>
      <div class="row">
        <div>
          <div class="row-label">Verification</div>
          <div class="row-hint">Confirm your email to secure account recovery.</div>
        </div>
        <span v-if="currentUser?.email_verified" class="chip ok">Verified</span>
        <button v-else class="btn-soft" :disabled="busy.resend" @click="resendVerification">
          {{ busy.resend ? 'Sending…' : 'Resend verification' }}
        </button>
      </div>
    </div>

    <!-- Change password -->
    <div class="card">
      <h3 class="card-title">Password</h3>
      <p class="card-sub">Use a strong, unique password. Changing it keeps this session active.</p>
      <form class="form" @submit.prevent="changePassword">
        <input v-model="pw.current" type="password" placeholder="Current password" class="inp" autocomplete="current-password" />
        <input v-model="pw.next" type="password" placeholder="New password (min 8 chars)" class="inp" autocomplete="new-password" />
        <input v-model="pw.confirm" type="password" placeholder="Confirm new password" class="inp" autocomplete="new-password" />
        <button type="submit" class="btn-primary" :disabled="busy.pw || !pwValid">
          {{ busy.pw ? 'Updating…' : 'Update password' }}
        </button>
      </form>
    </div>

    <!-- Two-factor -->
    <div class="card">
      <h3 class="card-title">Two-factor authentication</h3>
      <p class="card-sub">Add a second step at sign-in with an authenticator app (TOTP).</p>

      <!-- Status unknown: never offer "Enable 2FA" because the status read failed (2FA may be ON). -->
      <LoadError
        v-if="twofa.step === 'idle' && twofaStatus === 'error'"
        compact
        title="Couldn't check two-factor authentication"
        :retrying="twofaStatus === 'loading'"
        @retry="refreshTwofa"
      />
      <div v-else-if="twofa.step === 'idle' && twofaStatus === 'loading'" class="row">
        <div class="row-hint">Checking…</div>
      </div>

      <!-- Enabled -->
      <div v-else-if="twofa.enabled && twofa.step === 'idle'" class="row">
        <div>
          <div class="row-label"><span class="chip ok">Enabled</span></div>
          <div class="row-hint">{{ twofa.recoveryRemaining }} recovery code(s) remaining.</div>
        </div>
        <button class="btn-danger" @click="twofa.step = 'disable'">Disable</button>
      </div>

      <!-- Disable: confirm with password -->
      <div v-else-if="twofa.step === 'disable'" class="setup">
        <p class="setup-step">Enter your password and a code from your authenticator app (or a recovery code) to turn off two-factor authentication.</p>
        <div class="confirm-row">
          <input v-model="twofa.disablePassword" type="password" placeholder="Password" class="inp" autocomplete="current-password" />
          <input v-model="twofa.disableCode" type="text" placeholder="Code" class="inp" autocomplete="one-time-code" inputmode="numeric" />
          <button class="btn-danger" :disabled="busy.twofa || !twofa.disablePassword || !twofa.disableCode" @click="disable2fa">Disable 2FA</button>
          <button class="btn-soft sm" @click="cancelDisable">Cancel</button>
        </div>
      </div>

      <!-- Disabled / not started -->
      <div v-else-if="twofa.step === 'idle'" class="row">
        <div>
          <div class="row-label"><span class="chip muted">Disabled</span></div>
          <div class="row-hint">Protect your account with an authenticator app.</div>
        </div>
        <button class="btn-primary" :disabled="busy.twofa" @click="startSetup">
          {{ busy.twofa ? 'Starting…' : 'Enable 2FA' }}
        </button>
      </div>

      <!-- Setup: show secret + confirm code -->
      <div v-else-if="twofa.step === 'setup'" class="setup">
        <p class="setup-step">1. Scan this QR code with your authenticator app (Google Authenticator, 1Password, etc.), or enter the secret below:</p>
        <svg v-if="qr" class="otp-qr" :viewBox="`0 0 ${qr.size} ${qr.size}`" shape-rendering="crispEdges"
             role="img" aria-label="QR code for your authenticator app">
          <rect :width="qr.size" :height="qr.size" fill="#ffffff" />
          <path :d="qr.path" fill="#0f172a" />
        </svg>
        <div class="secret-box">
          <code>{{ twofa.secret }}</code>
          <button class="btn-soft sm" @click="copy(twofa.secret)">Copy</button>
        </div>
        <a class="otp-link" :href="twofa.uri">Open in authenticator app</a>
        <p class="setup-step">2. Enter the 6-digit code it shows:</p>
        <div class="confirm-row">
          <input v-model="twofa.code" inputmode="numeric" maxlength="6" placeholder="123456" class="inp code-inp" />
          <button class="btn-primary" :disabled="busy.twofa || twofa.code.length < 6" @click="confirmSetup">
            {{ busy.twofa ? 'Verifying…' : 'Verify & enable' }}
          </button>
        </div>
        <button class="btn-soft sm" @click="cancelSetup">Cancel</button>
      </div>

      <!-- Recovery codes (shown once) -->
      <div v-else-if="twofa.step === 'recovery'" class="setup">
        <p class="setup-step"><strong>Save your recovery codes.</strong> Each works once if you lose your device — they won't be shown again.</p>
        <div class="codes">
          <code v-for="c in twofa.recoveryCodes" :key="c">{{ c }}</code>
        </div>
        <div class="confirm-row">
          <button class="btn-soft sm" @click="copy(twofa.recoveryCodes.join('\n'))">Copy all</button>
          <button class="btn-primary" @click="finishSetup">Done</button>
        </div>
      </div>
    </div>

    <!-- Connected accounts -->
    <div class="card">
      <h3 class="card-title">Connected accounts</h3>
      <p class="card-sub">External accounts connected in this workspace.</p>
      <!-- GitHub's own service sign-in in the ACTIVE workspace, the one record the platform reads for GitHub. A failed
           check is said as such, never as "Not connected". -->
      <LoadError
        v-if="github.state === 'error'"
        compact
        title="Couldn't check GitHub"
        @retry="loadGithub"
      />
      <div v-else class="row gh-row">
        <div class="row-label">GitHub</div>
        <span v-if="github.state === 'loading'" class="row-hint">Checking…</span>
        <span v-else-if="github.state === 'connected'" class="chip ok" data-test="github-status">
          {{ github.login ? `Connected as ${github.login}` : 'Connected' }}
        </span>
        <span v-else-if="github.state === 'unavailable'" class="chip muted" data-test="github-status">Not available</span>
        <span v-else class="gh-actions">
          <span class="chip muted" data-test="github-status">Not connected</span>
          <button type="button" class="btn-soft sm" data-test="github-connect" :disabled="github.busy" @click="connectGithub">
            {{ github.busy ? 'Connecting…' : 'Connect' }}
          </button>
        </span>
      </div>
    </div>
  </div>
</template>

<script setup>
import { inject, ref, reactive, computed, onMounted } from 'vue'
import api from '../../services/api'
import { notify } from '../../composables/useNotify'
import LoadError from '../common/LoadError.vue'
import { encode } from 'uqr'
import { Monitor, Smartphone, Tablet, Blocks } from 'lucide-vue-next'
import { confirm } from '@/composables/useConfirm'
import { useRelativeTime } from '@/composables/useRelativeTime'
import { connectGithubService, githubConnectionStatus } from '@/composables/useGithubConnect'

const currentUser = inject('currentUser', ref(null))
const logout = inject('logout', () => {})

const busy = reactive({ pw: false, twofa: false, resend: false, others: false })
const others = reactive({ password: '' })
const pw = reactive({ current: '', next: '', confirm: '' })
const twofa = reactive({ enabled: false, recoveryRemaining: 0, step: 'idle', secret: '', uri: '', code: '', recoveryCodes: [], disablePassword: '', disableCode: '' })

// The enrolment QR code, drawn here from the otpauth URI: the secret never goes to an outside QR service, and
// the modules become one SVG path Vue renders as an attribute (no v-html).
const qr = computed(() => {
  if (!twofa.uri) return null
  try {
    const { size, data } = encode(twofa.uri, { border: 2, ecc: 'M' })
    let d = ''
    data.forEach((row, y) => row.forEach((on, x) => { if (on) d += `M${x} ${y}h1v1h-1z` }))
    return { size, path: d }
  } catch { return null }
})

const pwValid = computed(() => pw.current && pw.next.length >= 8 && pw.next === pw.confirm)

onMounted(refreshTwofa)
onMounted(loadSessions)
onMounted(loadGithub)

// ── GitHub, in the active workspace ─────────────────────────────────────────────────────────────────
// 'loading' | 'connected' | 'not_connected' | 'unavailable' (no GitHub service on the platform) | 'error'
const github = reactive({ state: 'loading', login: '', busy: false })

async function loadGithub() {
  github.state = 'loading'
  try {
    const s = await githubConnectionStatus(api)
    github.login = s.login
    github.state = !s.available ? 'unavailable' : (s.connected ? 'connected' : 'not_connected')
  } catch {
    github.state = 'error'
  }
}

// The GitHub service's own sign-in, as the Connectors page and Let's Code use. Nothing is awaited before it: the
// sign-in popup must open inside the click (useOAuthPopup.js).
function connectGithub() {
  if (github.busy) return
  github.busy = true
  connectGithubService(api)
    .then(async () => {
      await loadGithub()
      notify.success(github.login ? `GitHub connected as ${github.login}` : 'GitHub connected')
    })
    .catch((e) => notify.error(e?.message || 'GitHub connection failed'))
    .finally(() => { github.busy = false })
}

// ── Where you're signed in (ADM-1488) ───────────────────────────────────────────────────────────────
const { relativeTime } = useRelativeTime()
const sessions = ref([])
const sessionsState = ref('loading')     // 'loading' | 'ok' | 'error'
const endingId = ref(null)
const appsCount = ref(0)

const sessionsSummary = computed(() => {
  if (sessionsState.value !== 'ok' && !sessions.value.length) return 'Browsers and devices signed in to this account.'
  const n = sessions.value.length
  if (n <= 1) return 'Signed in on this device only.'
  return `Signed in on ${n} devices. Sign out any you don't recognise, then change your password.`
})

async function loadSessions() {
  sessionsState.value = 'loading'
  const [sessRes, appsRes] = await Promise.allSettled([api.listSignedInSessions(), api.getAadmlMcpConnections()])
  if (sessRes.status === 'fulfilled') {
    sessions.value = sessRes.value.data?.sessions || []
    sessionsState.value = 'ok'
  } else {
    sessionsState.value = 'error'
  }
  // The apps line is extra: when it can't be read, it is left out rather than failing the list.
  appsCount.value = appsRes.status === 'fulfilled'
    ? (appsRes.value.data?.connections || []).filter((c) => c.is_active).length
    : 0
}

async function signOutOne(s) {
  const ok = await confirm({
    title: `Sign out ${deviceName(s)}?`,
    message: 'That browser or device is signed out now and has to sign in again to use your account.',
    confirmText: 'Sign out',
    danger: true,
  })
  if (!ok) return
  endingId.value = s.id
  try {
    await api.signOutSession(s.id)
    sessions.value = sessions.value.filter((x) => x.id !== s.id)
    notify.success(`${deviceName(s)} is signed out`)
  } catch (e) {
    notify.error(e.response?.data?.error || 'Could not sign out that session')
    await loadSessions()
  } finally { endingId.value = null }
}

function deviceIcon(type) {
  return type === 'mobile' ? Smartphone : type === 'tablet' ? Tablet : Monitor
}

function deviceName(s) {
  const browser = s.browser || 'Unknown browser'
  return s.os ? `${browser} on ${s.os}` : browser
}

const METHODS = { password: 'password', two_step: 'two-step code', google: 'Google', github: 'GitHub', sso: 'single sign-on' }
function methodLabel(m) { return METHODS[m] || '' }

function fmtDate(iso) {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

// 'loading' | 'ok' | 'error'. The 2FA controls show only once the status is known.
const twofaStatus = ref('loading')

async function refreshTwofa() {
  const known = twofaStatus.value === 'ok'
  if (!known) twofaStatus.value = 'loading'
  try {
    const { data } = await api.twofaStatus()
    twofa.enabled = data.enabled
    twofa.recoveryRemaining = data.recovery_codes_remaining || 0
    twofaStatus.value = 'ok'
  } catch (e) {
    // Once known (e.g. right after enabling/disabling here), keep the known state on a failed refresh.
    if (!known) twofaStatus.value = 'error'
  }
}

async function refreshUser() {
  try {
    const { data } = await api.getCurrentUser()
    if (data.user) currentUser.value = data.user
  } catch (e) { /* non-fatal */ }
}

async function changePassword() {
  if (!pwValid.value) { notify.error('Passwords must match and be at least 8 characters'); return }
  busy.pw = true
  try {
    await api.changePassword(pw.current, pw.next)
    notify.success('Password updated')
    pw.current = pw.next = pw.confirm = ''
    await loadSessions()          // a new password signs every other session out
  } catch (e) {
    notify.error(e.response?.data?.error || 'Could not update password')
  } finally { busy.pw = false }
}

async function signOutOthers() {
  if (!others.password) return
  busy.others = true
  try {
    await api.signOutOtherSessions(others.password)
    others.password = ''
    notify.success('Every other session is signed out')
    await loadSessions()
  } catch (e) {
    notify.error(e.response?.data?.error || 'Could not sign out the other sessions')
  } finally { busy.others = false }
}

async function resendVerification() {
  busy.resend = true
  try {
    await api.resendVerification()
    notify.success('Verification email sent')
  } catch (e) {
    notify.error(e.response?.data?.error || 'Could not send email')
  } finally { busy.resend = false }
}

async function startSetup() {
  busy.twofa = true
  try {
    const { data } = await api.twofaSetup()
    twofa.secret = data.secret
    twofa.uri = data.otpauth_uri
    twofa.code = ''
    twofa.step = 'setup'
  } catch (e) {
    notify.error(e.response?.data?.error || 'Could not start 2FA setup')
  } finally { busy.twofa = false }
}

async function confirmSetup() {
  busy.twofa = true
  try {
    const { data } = await api.twofaConfirm(twofa.code)
    twofa.recoveryCodes = data.recovery_codes || []
    twofa.step = 'recovery'
    twofa.enabled = true
    await refreshUser()
  } catch (e) {
    notify.error(e.response?.data?.error || 'Invalid code')
  } finally { busy.twofa = false }
}

function cancelSetup() { twofa.step = 'idle'; twofa.secret = ''; twofa.code = '' }

function finishSetup() {
  twofa.step = 'idle'
  twofa.secret = ''
  twofa.code = ''
  twofa.recoveryCodes = []
  notify.success('Two-factor authentication enabled')
  refreshTwofa()
}

function cancelDisable() { twofa.step = 'idle'; twofa.disablePassword = ''; twofa.disableCode = '' }

async function disable2fa() {
  if (!twofa.disablePassword || !twofa.disableCode) return
  busy.twofa = true
  try {
    await api.twofaDisable(twofa.disablePassword, twofa.disableCode)
    twofa.enabled = false
    twofa.step = 'idle'
    twofa.disablePassword = ''
    twofa.disableCode = ''
    notify.success('2FA disabled')
    await refreshUser()
    await refreshTwofa()
  } catch (e) {
    notify.error(e.response?.data?.error || 'Could not disable 2FA')
  } finally { busy.twofa = false }
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); notify.success('Copied') }
  catch (e) { notify.error('Copy failed') }
}
</script>

<style scoped>
.panel { display: flex; flex-direction: column; gap: 16px; }
.card { background: var(--vm-surface); border: 1px solid var(--vm-line-2); border-radius: 14px; padding: 20px; }
.card-title { font-size: 1rem; font-weight: 600; color: var(--vm-ink); margin: 0 0 2px; }
.card-sub { font-size: 0.8125rem; color: var(--vm-ink-faint); margin: 0 0 16px; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.row-label { font-size: 0.875rem; font-weight: 500; color: var(--vm-ink-soft); }
.row-hint { font-size: 0.75rem; color: var(--vm-ink-faint); margin-top: 2px; }
.form { display: flex; flex-direction: column; gap: 10px; max-width: 360px; }
.inp { padding: 10px 12px; border: 1px solid var(--vm-line-2); border-radius: 9px; font-size: 0.875rem; color: var(--vm-ink); outline: none; }
.inp:focus { border-color: #2563EB; box-shadow: 0 0 0 3px #EFF6FF; }
.code-inp { letter-spacing: 4px; font-family: monospace; text-align: center; max-width: 140px; }
.btn-primary { padding: 9px 16px; font-size: 0.8125rem; font-weight: 600; color: #fff; background: #2563EB; border: none; border-radius: 9px; cursor: pointer; width: fit-content; }
.btn-primary:disabled { opacity: 0.55; cursor: not-allowed; }
.btn-soft { padding: 8px 14px; font-size: 0.8125rem; font-weight: 600; color: var(--vm-link); background: var(--vm-surface-soft); border: 1px solid var(--vm-line-2); border-radius: 9px; cursor: pointer; }
.btn-soft.sm { padding: 6px 10px; font-size: 0.75rem; }
.btn-danger { padding: 8px 16px; font-size: 0.8125rem; font-weight: 600; color: var(--vm-red-ink); background: var(--vm-red-soft); border: 1px solid #fecaca; border-radius: 9px; cursor: pointer; }
.btn-danger:hover { background: var(--vm-red-soft); }
.chip { padding: 4px 11px; font-size: 0.75rem; font-weight: 500; border-radius: 999px; }
.chip.ok { color: var(--vm-green-ink); background: var(--vm-green-soft); }
.chip.muted { color: var(--vm-ink-faint); background: var(--vm-surface-soft); }
.gh-actions { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
.setup { display: flex; flex-direction: column; gap: 10px; }
.setup-step { font-size: 0.85rem; color: var(--vm-ink-soft); margin: 4px 0; }
.secret-box { display: flex; align-items: center; gap: 10px; padding: 10px 12px; background: var(--vm-surface-soft); border: 1px solid var(--vm-line-2); border-radius: 9px; }
.secret-box code { font-family: monospace; font-size: 0.9rem; letter-spacing: 1px; color: var(--vm-ink); word-break: break-all; }
.otp-qr { width: 184px; height: 184px; border: 1px solid var(--vm-line-2); border-radius: 9px; }
.otp-link { font-size: 0.8rem; font-weight: 600; color: var(--vm-link); text-decoration: none; }
.confirm-row { display: flex; align-items: center; gap: 10px; }
.codes { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; padding: 12px; background: var(--vm-surface-soft); border: 1px solid var(--vm-line-2); border-radius: 9px; }
.codes code { font-family: monospace; font-size: 0.85rem; color: var(--vm-ink); }
.btn-danger.sm { padding: 6px 12px; font-size: 0.75rem; }
.btn-danger:disabled { opacity: 0.55; cursor: not-allowed; }
.btn-danger:focus-visible, .btn-soft:focus-visible, .btn-primary:focus-visible { outline: 2px solid #2563EB; outline-offset: 2px; }
.chip.sm { padding: 2px 8px; font-size: 0.6875rem; margin-left: 6px; vertical-align: 1px; }
.sess-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.sess-row { display: flex; align-items: center; gap: 12px; padding: 12px 0; border-top: 1px solid var(--vm-line-2); }
.sess-row:first-child { border-top: none; padding-top: 0; }
.sess-icon { flex: none; width: 36px; height: 36px; display: grid; place-items: center; border-radius: 9px; background: var(--vm-surface-soft); color: var(--vm-ink-soft); }
.sess-body { flex: 1; min-width: 0; }
.sess-body .row-hint { overflow-wrap: anywhere; }
.skeleton .sk-line { flex: 1; height: 12px; max-width: 260px; border-radius: 6px; background: var(--vm-surface-soft); }
@media (prefers-reduced-motion: no-preference) {
  .skeleton .sk-line, .skeleton .sess-icon { animation: sk-pulse 1.4s ease-in-out infinite; }
}
@keyframes sk-pulse { 50% { opacity: 0.5; } }
.apps-line { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--vm-line-2); font-size: 0.8125rem; color: var(--vm-ink-soft); }
@media (max-width: 480px) {
  .sess-row { flex-wrap: wrap; }
  .sess-row .btn-danger { margin-left: 48px; }
}
</style>
