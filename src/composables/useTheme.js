import { ref, computed } from 'vue'

// Theme state - shared across all components
const currentTheme = ref('light')
// The person's choice: 'light', 'dark' or 'system' (follow the device, ADM-1413 plan §10.1). `currentTheme` is the
// theme in effect.
const preference = ref('light')
let systemQuery = null
const onSystemChange = () => { if (preference.value === 'system') { currentTheme.value = systemTheme(); applyTheme(currentTheme.value) } }
const isInitialized = ref(false)

/**
 * Global theme management composable
 * 
 * This composable provides:
 * - Reactive theme state (light/dark)
 * - Theme toggle functionality
 * - Automatic persistence to localStorage
 * - System preference detection on first load
 * 
 * Usage in any component:
 * ```js
 * import { useTheme } from '@/composables/useTheme'
 * const { theme, toggleTheme, isDark } = useTheme()
 * ```
 */
export function useTheme() {
  // Initialize theme only once
  if (!isInitialized.value) {
    initializeTheme()
    isInitialized.value = true
  }

  // Reactive dark-mode flag (a real computed ref, so `isDark.value` in scripts and
  // `isDark` in templates both track the theme — previously a plain function, which
  // is always truthy in templates and has no `.value`, breaking the settings toggle).
  const isDark = computed(() => currentTheme.value === 'dark')

  /**
   * Toggle between light and dark themes
   */
  function toggleTheme() {
    currentTheme.value = currentTheme.value === 'dark' ? 'light' : 'dark'
    applyTheme(currentTheme.value)
    saveTheme(currentTheme.value)
  }

  /**
   * Set a specific theme
   * @param {string} theme - 'light', 'dark' or 'system' (follow the device's setting, and its changes)
   */
  function setTheme(theme) {
    if (theme !== 'light' && theme !== 'dark' && theme !== 'system') return
    preference.value = theme
    currentTheme.value = theme === 'system' ? systemTheme() : theme
    applyTheme(currentTheme.value)
    saveTheme(theme)
    watchSystem()
  }

  return {
    theme: currentTheme,
    preference,
    isDark,
    toggleTheme,
    setTheme
  }
}

/**
 * Initialize theme from localStorage or system preference
 */
function initializeTheme() {
  // Prerender (src/entry-prerender.js): no storage and no document. The page's boot script sets data-theme the
  // same way before the first paint (scripts/prerender.mjs).
  if (import.meta.env.SSR) {
    currentTheme.value = 'light'
    return
  }

  // Try to get saved theme from localStorage
  const savedTheme = localStorage.getItem('app-theme')
  
  if (savedTheme && (savedTheme === 'light' || savedTheme === 'dark')) {
    currentTheme.value = savedTheme
    preference.value = savedTheme
  } else if (savedTheme === 'system') {
    preference.value = 'system'
    currentTheme.value = systemTheme()
    watchSystem()
  } else {
    // Default to light theme
    currentTheme.value = 'light'
  }
  
  applyTheme(currentTheme.value)
}

/** The device's theme (prefers-color-scheme), light when the browser cannot say. */
function systemTheme() {
  try { return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light' } catch { return 'light' }
}
/** Follow the device's theme while the choice is 'system'. */
function watchSystem() {
  try {
    if (!systemQuery) systemQuery = window.matchMedia('(prefers-color-scheme: dark)')
    systemQuery.removeEventListener?.('change', onSystemChange)
    if (preference.value === 'system') systemQuery.addEventListener?.('change', onSystemChange)
  } catch { /* no matchMedia: the theme stays as set */ }
}

/**
 * Apply theme to document
 * @param {string} theme - 'light' or 'dark'
 */
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme)
}

/**
 * Save theme preference to localStorage
 * @param {string} theme - 'light' or 'dark'
 */
function saveTheme(theme) {
  try { localStorage.setItem('app-theme', theme) } catch { /* storage refused: the choice lasts this visit */ }
}
