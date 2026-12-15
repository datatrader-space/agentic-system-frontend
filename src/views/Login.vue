<template>
  <div class="login-page">
    <!-- Background Effects -->
    <div class="bg-effects">
      <div class="bg-orb bg-orb-1"></div>
      <div class="bg-orb bg-orb-2"></div>
      <div class="bg-grid"></div>
    </div>

    <div class="login-container">
      <!-- Left Side - Branding -->
      <div class="branding-section">
        <div class="branding-content">
          <!-- Logo -->
          <router-link to="/" class="logo-link">
            <div class="logo-icon"><BrandMark /></div>
            <div class="logo-text">
              <span class="logo-main">AADML</span>
            </div>
          </router-link>

          <!-- Tagline -->
          <h1 class="branding-title">
            Build & Deploy
            <span class="gradient-text">AI Agents</span>
            That Work For You
          </h1>

          <p class="branding-subtitle">
            Agents that code in a safe sandbox, answer from your knowledge, make videos and run your workflows. One balance for your whole organization.
          </p>

          <!-- Features List -->
          <div class="features-list">
            <div class="feature-item">
              <div class="feature-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/>
                </svg>
              </div>
              <span>Coding Agent on web, VS Code &amp; CLI</span>
            </div>
            <div class="feature-item">
              <div class="feature-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
                </svg>
              </div>
              <span>Enterprise Security</span>
            </div>
            <div class="feature-item">
              <div class="feature-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <circle cx="12" cy="12" r="3"/>
                  <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-2 2 2 2 0 01-2-2v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83 0 2 2 0 010-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 01-2-2 2 2 0 012-2h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 010-2.83 2 2 0 012.83 0l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 012-2 2 2 0 012 2v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 0 2 2 0 010 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 012 2 2 2 0 01-2 2h-.09a1.65 1.65 0 00-1.51 1z"/>
                </svg>
              </div>
              <span>Workflow Automation</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Right Side - Form -->
      <div class="form-section">
        <div class="form-card">
          <!-- Back Link -->
          <router-link to="/" class="back-link">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M19 12H5M12 19l-7-7 7-7"/>
            </svg>
            Back to Home
          </router-link>

          <!-- Form Header -->
          <div class="form-header">
            <h2 class="form-title">{{ isLogin ? 'Welcome back' : 'Create account' }}</h2>
            <p class="form-subtitle">
              {{ isLogin ? 'Enter your credentials to access your account' : 'Start your journey with AADML' }}
            </p>
          </div>

          <!-- Error Message -->
          <Transition name="message">
            <div v-if="error" class="message message-error">
              <svg class="message-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="10"/>
                <line x1="15" y1="9" x2="9" y2="15"/>
                <line x1="9" y1="9" x2="15" y2="15"/>
              </svg>
              <span>{{ error }}</span>
              <button @click="error = null" class="message-close">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M6 18L18 6M6 6l12 12"/>
                </svg>
              </button>
            </div>
          </Transition>

          <!-- Success Message -->
          <Transition name="message">
            <div v-if="success" class="message message-success">
              <svg class="message-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M22 11.08V12a10 10 0 11-5.93-9.14"/>
                <polyline points="22 4 12 14.01 9 11.01"/>
              </svg>
              <span>{{ success }}</span>
            </div>
          </Transition>

          <!-- Verify your email first (ADM-1141): after sign-up, or when sign-in is refused for it. -->
          <div v-if="verify.pending" class="verify-box" role="status">
            <p>Didn't get the email? Check your spam folder, or send it again.</p>
            <button type="button" class="verify-resend" :disabled="verify.sending" @click="resendLink">
              <span v-if="verify.sending" class="btn-loader"></span>
              <span v-else>Send the link again</span>
            </button>
            <p v-if="verify.sent" class="verify-sent">{{ verify.sent }}</p>
          </div>

          <!-- Form -->
          <form v-if="!twoFA.active" @submit.prevent="handleSubmit" class="login-form">
            <!-- Name: asked at sign-up, so people are called by it instead of their e-mail address -->
            <div v-if="!isLogin" class="form-group">
              <label class="form-label">Your name</label>
              <div class="input-wrapper" :class="{ 'input-focused': focusedField === 'name', 'input-error': validationErrors.name }">
                <svg class="input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>
                </svg>
                <input
                  v-model="formData.name"
                  type="text"
                  required
                  maxlength="150"
                  placeholder="First and last name"
                  @focus="focusedField = 'name'"
                  @blur="focusedField = null"
                  autocomplete="name"
                />
              </div>
              <span v-if="validationErrors.name" class="field-error">{{ validationErrors.name }}</span>
            </div>

            <!-- Email/Username Field -->
            <div class="form-group">
              <label class="form-label">
                {{ isLogin ? 'Email or Username' : 'Email Address' }}
              </label>
              <div class="input-wrapper" :class="{ 'input-focused': focusedField === 'username', 'input-error': validationErrors.username }">
                <svg class="input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/>
                  <polyline points="22,6 12,13 2,6"/>
                </svg>
                <input
                  v-model="formData.username"
                  :type="isLogin ? 'text' : 'email'"
                  required
                  :placeholder="isLogin ? 'name@example.com' : 'Enter your email'"
                  @focus="focusedField = 'username'"
                  @blur="handleBlur('username')"
                  autocomplete="username"
                />
              </div>
              <span v-if="validationErrors.username" class="field-error">{{ validationErrors.username }}</span>
            </div>

            <!-- Password Field -->
            <div class="form-group">
              <label class="form-label">
                Password
                <router-link v-if="isLogin" to="/forgot-password" class="forgot-link">Forgot password?</router-link>
              </label>
              <div class="input-wrapper" :class="{ 'input-focused': focusedField === 'password', 'input-error': validationErrors.password }">
                <svg class="input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
                  <path d="M7 11V7a5 5 0 0110 0v4"/>
                </svg>
                <input
                  v-model="formData.password"
                  :type="showPassword ? 'text' : 'password'"
                  required
                  placeholder="Enter your password"
                  @focus="focusedField = 'password'"
                  @blur="handleBlur('password')"
                  :autocomplete="isLogin ? 'current-password' : 'new-password'"
                />
                <button type="button" class="password-toggle" @click="showPassword = !showPassword">
                  <svg v-if="!showPassword" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                    <circle cx="12" cy="12" r="3"/>
                  </svg>
                  <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24"/>
                    <line x1="1" y1="1" x2="23" y2="23"/>
                  </svg>
                </button>
              </div>
              <span v-if="validationErrors.password" class="field-error">{{ validationErrors.password }}</span>

              <!-- Password Strength (only for registration) -->
              <div v-if="!isLogin && formData.password" class="password-strength">
                <div class="strength-bar">
                  <div class="strength-fill" :class="passwordStrengthClass" :style="{ width: passwordStrength + '%' }"></div>
                </div>
                <span class="strength-text" :class="passwordStrengthClass">{{ passwordStrengthText }}</span>
              </div>
            </div>

            <!-- Remember Me (Login only) -->
            <div v-if="isLogin" class="form-options">
              <label class="checkbox-label">
                <input type="checkbox" v-model="rememberMe" />
                <span class="checkbox-custom"></span>
                <span>Remember me for 30 days</span>
              </label>
            </div>

            <!-- Submit Button -->
            <button type="submit" class="submit-btn" :disabled="loading || !isFormValid">
              <span v-if="loading" class="btn-loader"></span>
              <span v-else>{{ isLogin ? 'Sign In' : 'Create Account' }}</span>
              <svg v-if="!loading" class="btn-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M5 12h14M12 5l7 7-7 7"/>
              </svg>
            </button>
          </form>

          <!-- Two-Factor Challenge -->
          <form v-if="twoFA.active" @submit.prevent="verify2fa" class="login-form">
            <div class="form-group">
              <label class="form-label">Authentication code</label>
              <div class="input-wrapper" :class="{ 'input-focused': focusedField === 'code' }">
                <svg class="input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
                  <path d="M7 11V7a5 5 0 0110 0v4"/>
                </svg>
                <input
                  v-model="twoFA.code"
                  type="text"
                  inputmode="numeric"
                  autocomplete="one-time-code"
                  maxlength="14"
                  placeholder="6-digit code or recovery code"
                  @focus="focusedField = 'code'"
                  @blur="focusedField = null"
                />
              </div>
              <span class="field-hint">Open your authenticator app, or enter a recovery code.</span>
            </div>
            <button type="submit" class="submit-btn" :disabled="loading || !twoFA.code">
              <span v-if="loading" class="btn-loader"></span>
              <span v-else>Verify &amp; sign in</span>
            </button>
            <button type="button" class="link-btn" @click="cancel2fa">← Back to sign in</button>
          </form>

          <!-- Divider -->
          <div v-if="!twoFA.active" class="divider">
            <span>or continue with</span>
          </div>

          <!-- Social Login -->
          <div v-if="!twoFA.active" class="social-buttons">
            <button
              type="button"
              class="social-btn"
              :disabled="!socialProviders.includes('github')"
              :title="socialProviders.includes('github') ? 'Continue with GitHub' : 'GitHub sign-in not configured'"
              @click="socialLogin('github')"
            >
              <svg viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z"/>
              </svg>
              <span>GitHub</span>
            </button>
            <button
              type="button"
              class="social-btn"
              :disabled="!socialProviders.includes('google')"
              :title="socialProviders.includes('google') ? 'Continue with Google' : 'Google sign-in not configured'"
              @click="socialLogin('google')"
            >
              <svg viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
              </svg>
              <span>Google</span>
            </button>
          </div>

          <!-- Single sign-on (ADM-1248): the work email finds the organization's identity provider. -->
          <div v-if="!twoFA.active && isLogin" class="sso-block">
            <button v-if="!sso.open" type="button" class="social-btn sso-open" data-test="login-sso" @click="openSso">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>
              <span>Continue with single sign-on</span>
            </button>
            <form v-else class="sso-form" data-test="login-sso-form" @submit.prevent="startSso">
              <label for="sso-email" class="sso-label">Work email</label>
              <input id="sso-email" ref="ssoInput" v-model.trim="sso.email" type="email" autocomplete="email" class="sso-input" placeholder="you@company.com" required />
              <div class="sso-actions">
                <button type="submit" class="social-btn sso-go" :disabled="sso.busy || !sso.email">{{ sso.busy ? 'Finding your sign-in…' : 'Continue' }}</button>
                <button type="button" class="toggle-link" @click="sso.open = false">Cancel</button>
              </div>
              <p v-if="sso.message" class="sso-message" role="alert" data-test="login-sso-message">{{ sso.message }}</p>
            </form>
          </div>

          <!-- Toggle Mode -->
          <p v-if="!twoFA.active" class="toggle-text">
            {{ isLogin ? "Don't have an account?" : 'Already have an account?' }}
            <button type="button" @click="toggleMode" class="toggle-link">
              {{ isLogin ? 'Sign up' : 'Sign in' }}
            </button>
          </p>

          <!-- Terms -->
          <p v-if="!isLogin && !twoFA.active" class="terms-text">
            By creating an account, you agree to our
            <a href="#">Terms of Service</a> and <a href="#">Privacy Policy</a>
          </p>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, nextTick } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import BrandMark from '../components/common/BrandMark.vue'
import api from '../services/api'

const router = useRouter()
const route = useRoute()

/**
 * Go wherever `?next=` points — including OUT of the SPA.
 *
 * `router.push()` can only reach routes the Vue router owns. The MCP OAuth flow sends users here with
 * `next=/api/mcp/oauth/authorize?...`, a SERVER path: pushing that hits the SPA's catch-all and the user
 * lands on a 404 instead of the consent screen, having just logged in successfully. Anything outside the
 * SPA's own routes therefore needs a real navigation.
 *
 * Only SAME-ORIGIN relative paths are honoured. `next` arrives in the URL and is attacker-controllable,
 * so anything absolute (`https://evil.test`) or protocol-relative (`//evil.test`) is discarded rather
 * than followed — that is the open-redirect this guard exists to prevent.
 */
// Paths the SERVER answers even where a router route has a similar name: Django's admin lives at
// `/admin/` while this app has its own `/admin` route, so a `next` there must reach the server.
// `/dashboard/training-data` is the new Training Data page: its own index.html under a /dashboard path, which
// the router would otherwise match to the dashboard shell.
const SERVER_PATHS = ['/admin/', '/api/', '/dashboard/training-data']

function goNext(fallback = '/dashboard') {
  const next = route.query.next
  // Backslashes and control characters are refused too: browsers read `/\evil.test` as
  // `//evil.test`, which passed the old check and left the site after a real sign-in.
  const target = typeof next === 'string' && next.startsWith('/') && !next.startsWith('//')
    // eslint-disable-next-line no-control-regex -- refuses a redirect holding control characters on purpose
    && !/[\\\u0000-\u001F\u007F]/.test(next)
    ? next
    : fallback
  // A path the router does not recognise is a backend route — hard-navigate so the browser actually
  // requests it (and carries the freshly-issued session cookie with it).
  if (SERVER_PATHS.some((p) => target.startsWith(p)) || router.resolve(target).matched.length === 0) {
    window.location.assign(target)
    return
  }
  router.push(target)
}

// State
// By route NAME: /signup/ (trailing slash, which nginx serves the same page for) matches the signup route with
// route.path '/signup/', and a path test showed the sign-in form over the prerendered sign-up page.
const isLogin = ref(route.name !== 'signup' && route.query.mode !== 'signup')
const loading = ref(false)
const error = ref(null)
const success = ref(null)
const showPassword = ref(false)
const focusedField = ref(null)
const rememberMe = ref(false)
const validationErrors = ref({})
// Two-factor challenge: populated when login returns requires_2fa.
const twoFA = ref({ active: false, token: '', code: '' })
// AN ACCOUNT SIGNS IN ONLY ONCE ITS EMAIL IS VERIFIED (owner, 2026-11-02, ADM-1141). Sign-up sends the link and does
// not sign the person in; a sign-in the server refuses for it says so here, with a way to get a new link.
const verify = ref({ pending: false, email: '', sending: false, sent: '' })
const resendLink = async () => {
  verify.value.sending = true
  verify.value.sent = ''
  try {
    const { data } = await api.resendVerification(verify.value.email)
    verify.value.sent = data?.message || 'A new link is on its way.'
  } catch (e) {
    verify.value.sent = e.response?.data?.error || 'The link could not be sent. Please try again in a minute.'
  } finally {
    verify.value.sending = false
  }
}
// Social providers that are actually configured on the backend (buttons enable only for these).
const socialProviders = ref([])

const formData = ref({
  name: '',
  username: '',
  password: ''
})

// Computed
const passwordStrength = computed(() => {
  const password = formData.value.password
  if (!password) return 0

  let strength = 0
  if (password.length >= 8) strength += 25
  if (password.length >= 12) strength += 15
  if (/[a-z]/.test(password)) strength += 15
  if (/[A-Z]/.test(password)) strength += 15
  if (/[0-9]/.test(password)) strength += 15
  if (/[^a-zA-Z0-9]/.test(password)) strength += 15

  return Math.min(strength, 100)
})

const passwordStrengthClass = computed(() => {
  const strength = passwordStrength.value
  if (strength < 30) return 'weak'
  if (strength < 60) return 'medium'
  if (strength < 80) return 'good'
  return 'strong'
})

const passwordStrengthText = computed(() => {
  const strength = passwordStrength.value
  if (strength < 30) return 'Weak'
  if (strength < 60) return 'Medium'
  if (strength < 80) return 'Good'
  return 'Strong'
})

const isFormValid = computed(() => {
  const { username, password } = formData.value

  if (!username || !password) return false
  if (!isLogin.value && !(formData.value.name || '').trim()) return false
  if (!isLogin.value && password.length < 8) return false
  if (Object.keys(validationErrors.value).length > 0) return false

  return true
})

// Methods
const validateEmail = (email) => {
  const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  return re.test(email)
}

const handleBlur = (field) => {
  focusedField.value = null

  // Validate on blur
  if (field === 'username' && !isLogin.value) {
    if (!validateEmail(formData.value.username)) {
      validationErrors.value.username = 'Please enter a valid email address'
    } else {
      delete validationErrors.value.username
    }
  }

  if (field === 'password' && !isLogin.value) {
    if (formData.value.password.length < 8) {
      validationErrors.value.password = 'Password must be at least 8 characters'
    } else {
      delete validationErrors.value.password
    }
  }
}

const toggleMode = () => {
  isLogin.value = !isLogin.value
  error.value = null
  success.value = null
  validationErrors.value = {}
  formData.value = { name: '', username: '', password: '' }
  showPassword.value = false
}

const handleSubmit = async () => {
  // Clear previous messages
  error.value = null
  success.value = null
  validationErrors.value = {}
  verify.value = { pending: false, email: '', sending: false, sent: '' }

  // Validate before submit
  if (!isLogin.value) {
    if (!(formData.value.name || '').trim()) {
      validationErrors.value.name = 'Please enter your name'
      return
    }
    if (!validateEmail(formData.value.username)) {
      validationErrors.value.username = 'Please enter a valid email address'
      return
    }
    if (formData.value.password.length < 8) {
      validationErrors.value.password = 'Password must be at least 8 characters'
      return
    }
  }

  try {
    loading.value = true

    const data = {
      username: formData.value.username,
      password: formData.value.password,
      email: formData.value.username
    }
    if (!isLogin.value) data.name = (formData.value.name || '').trim()

    if (isLogin.value) {
      // Login
      const response = await api.login(data)

      // 2FA gate — switch to the code-entry step instead of completing login.
      if (response.data.requires_2fa) {
        twoFA.value = { active: true, token: response.data.ephemeral_token, code: '' }
        loading.value = false
        return
      }

      if (response.data.success) {
        success.value = 'Login successful! Redirecting...'
        localStorage.setItem('user', JSON.stringify(response.data.user))

        setTimeout(() => {
          goNext()
        }, 800)
      }
    } else {
      // Register: the account is not signed in until its email is verified. Show where the link went, and
      // switch to Sign in with the address filled in, ready for after the link is clicked.
      const response = await api.register(data)

      if (response.data.success) {
        const email = formData.value.username
        success.value = response.data.message || 'Check your inbox: we sent a link to verify your email.'
        verify.value = { pending: true, email, sending: false, sent: '' }
        isLogin.value = true
        formData.value = { name: '', username: email, password: '' }
      }
    }
  } catch (err) {
    console.error('Auth error:', err)
    error.value = err.response?.data?.error || 'An error occurred. Please try again.'
    if (err.response?.status === 403 && err.response?.data?.code === 'sso_required') {
      // The organization that verified this email's domain requires its identity provider.
      sso.value = { open: true, email: formData.value.username, busy: false, message: '', redirect: err.response.data.redirect_url || '' }
      if (sso.value.redirect) error.value = (err.response.data.error || 'Your organization signs you in through single sign-on.') + ' Select Continue to use it.'
    }
    if (err.response?.status === 403 && err.response?.data?.code === 'email_not_verified') {
      verify.value = { pending: true, email: formData.value.username, sending: false, sent: '' }
    }
  } finally {
    loading.value = false
  }
}

const verify2fa = async () => {
  error.value = null
  try {
    loading.value = true
    const response = await api.twofaVerify(twoFA.value.token, twoFA.value.code)
    if (response.data.success) {
      success.value = 'Login successful! Redirecting...'
      localStorage.setItem('user', JSON.stringify(response.data.user))
      setTimeout(() => goNext(), 600)
    }
  } catch (err) {
    error.value = err.response?.data?.error || 'Invalid code. Please try again.'
  } finally {
    loading.value = false
  }
}

const cancel2fa = () => {
  twoFA.value = { active: false, token: '', code: '' }
  error.value = null
}

// Full-page redirect into the backend's OAuth flow (proxied via /api in dev).
const socialLogin = (provider) => {
  if (!socialProviders.value.includes(provider)) return
  window.location.href = `/api/auth/social/${provider}/start`
}

// Single sign-on: the server finds the identity provider from the email's verified domain (POST discover).
const sso = ref({ open: false, email: '', busy: false, message: '', redirect: '' })
const ssoInput = ref(null)
async function openSso() {
  sso.value = { open: true, email: formData.value.username && validateEmail(formData.value.username) ? formData.value.username : '', busy: false, message: '', redirect: '' }
  await nextTick(); ssoInput.value?.focus?.()
}
async function startSso() {
  if (sso.value.redirect) { window.location.href = sso.value.redirect; return }
  sso.value.busy = true; sso.value.message = ''
  try {
    const { data } = await api.post('/auth/sso/discover/', { email: sso.value.email })
    if (data?.sso && data.redirect_url) { window.location.href = data.redirect_url; return }
    sso.value.message = 'Single sign-on is not set up for this email. Sign in with your password or another way above.'
  } catch (e) {
    sso.value.message = e?.response?.data?.error?.message || e?.response?.data?.error || 'Single sign-on could not be started. Please try again.'
  } finally { sso.value.busy = false }
}

const SOCIAL_ERRORS = {
  sso_required: 'Your organization signs you in through single sign-on. Continue with single sign-on below.',
  sso_failed: 'Single sign-on did not finish. Please try again.',
  sso_domain_not_verified: 'That email is not on a domain your organization has verified for single sign-on.',
  not_configured: 'That sign-in method isn’t configured yet.',
  no_email: 'We couldn’t read a verified email from that account.',
  exchange_failed: 'Sign-in failed. Please try again.',
  bad_state: 'Your sign-in session expired. Please try again.',
  missing_code: 'Sign-in was cancelled.',
  account_disabled: 'This account is disabled.',
}

onMounted(async () => {
  // Surface any social-login error passed back as ?social_error=...
  const se = route.query.social_error
  if (se) error.value = SOCIAL_ERRORS[se] || 'Social sign-in failed. Please try again.'
  if (se === 'sso_required') sso.value = { open: true, email: '', busy: false, message: '', redirect: '' }
  // A social sign-in for an account with two-factor on comes back here for the code. The challenge
  // token rides in the URL FRAGMENT, which the browser never sends to a server or a log, and is
  // removed from the address bar at once.
  const twofaToken = new URLSearchParams((window.location.hash || '').replace(/^#/, '')).get('twofa')
  if (twofaToken) {
    twoFA.value = { active: true, token: twofaToken, code: '' }
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
  }
  // Discover which provider buttons to enable.
  try {
    const { data } = await api.get('/auth/social/providers')
    socialProviders.value = data.providers || []
  } catch (e) {
    socialProviders.value = []
  }
})

// Clear validation errors when typing
watch(() => formData.value.username, () => {
  if (validationErrors.value.username) {
    delete validationErrors.value.username
  }
})

watch(() => formData.value.password, () => {
  if (validationErrors.value.password) {
    delete validationErrors.value.password
  }
})
</script>

<style scoped>
/* ===== Variables ===== */
.login-page {
  /* Using global theme variables from style.css */
  --radius: 12px;
  --transition: 200ms ease;
}

/* Link text on the card. The brand blue (#2563EB) is 2.8:1 on the dark card (#1f2937), under the 4.5:1 text needs
   (WCAG AA), so the dark theme (the default) uses a lighter blue of the same family: #60A5FA is 5.8:1, its hover
   #93C5FD 8.1:1; those are the fallbacks where the links read --login-link. The light theme sets the brand blue
   (4.7:1 on #f3f4f6), darker on hover (6.1:1), on the page root. It is set there and not on .login-page because
   Vue drops whatever follows :global(...), so ":global([data-theme=light]) .login-page" only ever styled the root. */
:global([data-theme="light"]) {
  --login-link: #2563EB;
  --login-link-hover: #1D4ED8;
}

/* ===== Page Layout ===== */
/* Its own scroller: html and body do not scroll (the app shell scrolls inside its panes), so a card taller than
   the screen (a 375x667 phone: the social buttons, the sign-up link and the terms) could not be reached. The card
   is centred with margin-block: auto, which centres it when there is room and, unlike align-items: center, never
   cuts its top when there is not. */
.login-page {
  height: 100vh;
  height: 100dvh;
  background: var(--bg-body);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 24px;
  position: relative;
  overflow-x: hidden;
  overflow-y: auto;
}

/* Background Effects */
.bg-effects {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
}

.bg-orb {
  position: absolute;
  border-radius: 50%;
  filter: blur(100px);
}

.bg-orb-1 {
  width: 600px;
  height: 600px;
  background: rgba(139, 92, 246, 0.15);
  top: -200px;
  right: -100px;
}

.bg-orb-2 {
  width: 500px;
  height: 500px;
  background: rgba(236, 72, 153, 0.1);
  bottom: -200px;
  left: -100px;
}

.bg-grid {
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(rgba(255, 255, 255, 0.02) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255, 255, 255, 0.02) 1px, transparent 1px);
  background-size: 60px 60px;
}

/* Container */
.login-container {
  width: 100%;
  max-width: 1100px;
  margin-block: auto;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 60px;
  align-items: center;
  position: relative;
  z-index: 1;
}

/* ===== Branding Section ===== */
.branding-section {
  display: none;
}

@media (min-width: 1024px) {
  .branding-section {
    display: block;
  }
}

.branding-content {
  padding-right: 40px;
}

.logo-link {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  text-decoration: none;
  margin-bottom: 48px;
}

.logo-icon {
  width: 44px;
  height: 44px;
}

.logo-text {
  display: flex;
  flex-direction: column;
  line-height: 1.1;
}

.logo-main {
  font-size: 1.25rem;
  font-weight: 700;
  background: linear-gradient(135deg, var(--primary) 0%, var(--accent) 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}

.logo-sub {
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--text-muted);
}

.branding-title {
  font-size: 2.5rem;
  font-weight: 700;
  line-height: 1.2;
  color: var(--text-primary);
  margin-bottom: 20px;
}

.gradient-text {
  display: block;
  background: var(--gradient-primary);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}

.branding-subtitle {
  font-size: 1.0625rem;
  line-height: 1.7;
  color: var(--text-muted);
  margin-bottom: 40px;
}

.features-list {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.feature-item {
  display: flex;
  align-items: center;
  gap: 14px;
  color: var(--text-secondary);
  font-size: 0.9375rem;
}

.feature-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  background: var(--primary-light);
  border-radius: 10px;
  color: var(--primary);
}

.feature-icon svg {
  width: 20px;
  height: 20px;
}

/* ===== Form Section ===== */
.form-section {
  display: flex;
  justify-content: center;
}

.form-card {
  width: 100%;
  max-width: 420px;
  background: var(--bg-card-solid);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  border: 1px solid var(--border);
  border-radius: 24px;
  padding: 40px;
  position: relative;
}

.back-link {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--text-muted);
  text-decoration: none;
  font-size: 0.875rem;
  font-weight: 500;
  margin-bottom: 24px;
  transition: color var(--transition);
}

.back-link:hover {
  color: var(--text-primary);
}

.back-link svg {
  width: 16px;
  height: 16px;
}

.form-header {
  text-align: center;
  margin-bottom: 32px;
}

.form-title {
  font-size: 1.75rem;
  font-weight: 700;
  color: var(--text-primary);
  margin-bottom: 8px;
}

.form-subtitle {
  font-size: 0.9375rem;
  color: var(--text-muted);
}

/* Messages */
.message {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  border-radius: var(--radius);
  margin-bottom: 24px;
  font-size: 0.875rem;
}

.message-error {
  background: rgba(239, 68, 68, 0.1);
  border: 1px solid rgba(239, 68, 68, 0.2);
  color: #b91c1c;     /* 4.5:1 or more on this light page; the old #fca5a5 was barely readable */
}

.message-success {
  background: rgba(16, 185, 129, 0.1);
  border: 1px solid rgba(16, 185, 129, 0.2);
  color: #047857;     /* 4.5:1 or more on this light page; the old #6ee7b7 was barely readable */
}

/* Verify-your-email box: under the message, with the one action it needs. */
.verify-box {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  padding: 14px 16px;
  margin: -12px 0 24px;
  border-radius: var(--radius);
  border: 1px solid rgba(148, 163, 184, 0.25);
  background: rgba(148, 163, 184, 0.08);
  font-size: 0.875rem;
}

.verify-box p {
  margin: 0;
}

.verify-resend {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 40px;
  padding: 8px 16px;
  border-radius: var(--radius);
  border: 1px solid rgba(148, 163, 184, 0.4);
  background: transparent;
  color: inherit;
  font-weight: 600;
  cursor: pointer;
  transition: background var(--transition);
}

.verify-resend:hover:not(:disabled) {
  background: rgba(148, 163, 184, 0.15);
}

.verify-resend:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}

.verify-resend:disabled {
  cursor: default;
  opacity: 0.7;
}

.verify-sent {
  opacity: 0.85;
}

.message-icon {
  width: 20px;
  height: 20px;
  flex-shrink: 0;
}

.message-close {
  margin-left: auto;
  padding: 4px;
  background: transparent;
  border: none;
  color: inherit;
  opacity: 0.7;
  cursor: pointer;
  transition: opacity var(--transition);
}

.message-close:hover {
  opacity: 1;
}

.message-close svg {
  width: 16px;
  height: 16px;
}

/* Form */
.login-form {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.form-label {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--text-secondary);
}

.forgot-link {
  font-size: 0.8125rem;
  color: var(--login-link, #60A5FA);
  cursor: pointer;
  transition: color var(--transition);
}

.forgot-link:hover {
  color: var(--login-link-hover, #93C5FD);
}

.input-wrapper {
  position: relative;
  display: flex;
  align-items: center;
  background: var(--bg-surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  transition: all var(--transition);
}

.input-wrapper.input-focused {
  border-color: var(--primary);
  box-shadow: 0 0 0 3px var(--primary-light);
}

.input-wrapper.input-error {
  border-color: var(--danger);
}

.input-icon {
  position: absolute;
  left: 14px;
  width: 20px;
  height: 20px;
  color: var(--text-muted);
  pointer-events: none;
  transition: color var(--transition);
}

.input-focused .input-icon {
  color: var(--login-link, #60A5FA);
}

.input-wrapper input {
  width: 100%;
  padding: 14px 14px 14px 46px;
  font-size: 0.9375rem;
  color: var(--text-primary);
  background: transparent;
  border: none;
  outline: none;
}

.input-wrapper input::placeholder {
  color: var(--text-muted);
}

.password-toggle {
  position: absolute;
  right: 12px;
  padding: 6px;
  background: transparent;
  border: none;
  color: var(--text-muted);
  cursor: pointer;
  transition: color var(--transition);
}

.password-toggle:hover {
  color: var(--text-secondary);
}

.password-toggle svg {
  width: 20px;
  height: 20px;
}

.field-error {
  font-size: 0.8125rem;
  color: var(--danger);
}

.field-hint {
  font-size: 0.8125rem;
  color: var(--text-muted);
}

.link-btn {
  align-self: center;
  margin-top: 4px;
  background: none;
  border: none;
  color: var(--text-muted);
  font-size: 0.8125rem;
  font-weight: 500;
  cursor: pointer;
  transition: color var(--transition);
}

.link-btn:hover {
  color: var(--login-link, #60A5FA);
}

/* Password Strength */
.password-strength {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 4px;
}

.strength-bar {
  flex: 1;
  height: 4px;
  background: rgba(255, 255, 255, 0.1);
  border-radius: 2px;
  overflow: hidden;
}

.strength-fill {
  height: 100%;
  transition: width 0.3s ease, background 0.3s ease;
}

.strength-fill.weak { background: var(--danger); }
.strength-fill.medium { background: var(--warning); }
.strength-fill.good { background: var(--info); }
.strength-fill.strong { background: var(--success); }

.strength-text {
  font-size: 0.75rem;
  font-weight: 500;
  min-width: 50px;
}

.strength-text.weak { color: var(--danger); }
.strength-text.medium { color: var(--warning); }
.strength-text.good { color: var(--info); }
.strength-text.strong { color: var(--success); }

/* Checkbox */
.form-options {
  margin-top: 4px;
}

.checkbox-label {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 0.875rem;
  color: var(--text-muted);
  cursor: pointer;
}

.checkbox-label input {
  display: none;
}

.checkbox-custom {
  width: 18px;
  height: 18px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--bg-surface);
  position: relative;
  transition: all var(--transition);
}

.checkbox-label input:checked + .checkbox-custom {
  background: var(--primary);
  border-color: var(--primary);
}

.checkbox-label input:checked + .checkbox-custom::after {
  content: '';
  position: absolute;
  left: 5px;
  top: 2px;
  width: 5px;
  height: 9px;
  border: solid white;
  border-width: 0 2px 2px 0;
  transform: rotate(45deg);
}

/* Submit Button */
.submit-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  width: 100%;
  padding: 14px 24px;
  margin-top: 8px;
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--text-inverse);
  background: var(--gradient-primary);
  border: none;
  border-radius: var(--radius);
  cursor: pointer;
  transition: all var(--transition);
  box-shadow: 0 4px 20px var(--primary-glow);
}

.submit-btn:hover:not(:disabled) {
  box-shadow: 0 6px 30px var(--primary-glow);
}

.submit-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
  transform: none;
}

.btn-loader {
  width: 20px;
  height: 20px;
  border: 2px solid rgba(255, 255, 255, 0.3);
  border-top-color: white;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

.btn-arrow {
  width: 18px;
  height: 18px;
  transition: transform var(--transition);
}


/* Divider */
.divider {
  display: flex;
  align-items: center;
  gap: 16px;
  margin: 28px 0;
  color: var(--text-muted);
  font-size: 0.8125rem;
}

.divider::before,
.divider::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--border);
}

/* Social Buttons */
.social-buttons {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.social-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 12px;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--text-secondary);
  background: var(--bg-surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  cursor: pointer;
  transition: all var(--transition);
}

.social-btn:hover:not(:disabled) {
  background: var(--bg-elevated);
  border-color: var(--border-strong);
}

.social-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.social-btn svg {
  width: 20px;
  height: 20px;
}

/* Single sign-on */
.sso-block { margin-top: 12px; }
.sso-open { width: 100%; }
.sso-form { display: grid; gap: 8px; }
.sso-label { font-size: 0.8125rem; font-weight: 500; color: var(--text-secondary); }
.sso-input { padding: 12px; font: inherit; font-size: 0.9375rem; color: var(--text-primary, inherit); background: var(--bg-surface); border: 1px solid var(--border); border-radius: var(--radius); }
.sso-input:focus-visible, .sso-open:focus-visible, .sso-go:focus-visible { outline: 2px solid var(--vm-sky, #2E90FA); outline-offset: 2px; }
.sso-actions { display: flex; align-items: center; gap: 12px; }
.sso-go { flex: 1; }
.sso-message { margin: 0; font-size: 0.8125rem; line-height: 1.5; color: var(--text-secondary); }

/* Toggle Text */
.toggle-text {
  text-align: center;
  margin-top: 24px;
  font-size: 0.875rem;
  color: var(--text-muted);
}

.toggle-link {
  background: none;
  border: none;
  color: var(--login-link, #60A5FA);
  font-weight: 600;
  cursor: pointer;
  transition: color var(--transition);
}

.toggle-link:hover {
  color: var(--login-link-hover, #93C5FD);
}

/* Terms */
.terms-text {
  text-align: center;
  margin-top: 20px;
  font-size: 0.8125rem;
  color: var(--text-muted);
  line-height: 1.5;
}

.terms-text a {
  color: var(--text-secondary);
  text-decoration: none;
  transition: color var(--transition);
}

.terms-text a:hover {
  color: var(--login-link, #60A5FA);
}

/* ===== Transitions ===== */
.message-enter-active,
.message-leave-active {
  transition: all 0.3s ease;
}

.message-enter-from,
.message-leave-to {
  opacity: 0;
  transform: translateY(-10px);
}

/* ===== Responsive ===== */
@media (max-width: 1023px) {
  .login-container {
    grid-template-columns: 1fr;
    max-width: 420px;
  }

  .form-card {
    padding: 32px 24px;
  }
}

@media (max-width: 480px) {
  /* The card starts at the top on a phone instead of being centred: on a slow link the browser paints the page
     while its HTML is still arriving, and a centred card moved everything already shown each time it grew
     (339 -> 617 -> 697 -> 744px at 60-250 kbps, a layout shift of about 0.18). From the top it only grows down. */
  .login-page {
    padding: 16px;
  }

  .login-container {
    margin-block: 0;
  }

  .form-card {
    padding: 28px 20px;
    border-radius: 20px;
  }

  .form-title {
    font-size: 1.5rem;
  }

  .social-buttons {
    grid-template-columns: 1fr;
  }
}
</style>
