<template>
  <!-- The public top bar of signed-out pages that are not marketing pages (app.vue shows it only with no signed-in
       person). Signed-in people live in the AppShell, which has its own header: the signed-in half that was here
       (account menu, workspace switcher, signed-in links) was never shown and was removed (2026-12-08). -->
  <header
    class="app-header"
    :class="{
      'header-scrolled': isScrolled
    }"
  >
    <div class="header-container">
      <div class="header-content">
        <!-- Left Section: Logo + Navigation -->
        <div class="header-left">
          <!-- Logo -->
          <router-link
            to="/"
            class="logo-link"
            @click="closeMobileMenu"
          >
            <div class="logo-wrapper">
              <div class="logo-glow"></div>
              <div class="logo-icon"><BrandMark /></div>
            </div>
            <div class="logo-text">
              <span class="logo-text-main">AADML</span>
            </div>
          </router-link>

          <!-- Desktop Navigation -->
          <nav class="desktop-nav">
            <!-- Divider -->
            <div class="nav-divider"></div>

            <router-link
              v-for="link in publicLinks"
              :key="link.to"
              :to="link.to"
              class="nav-link"
              :class="{ 'nav-link-active': isActiveRoute(link.to, link.exact) }"
            >
              <component :is="link.iconComponent" v-if="link.iconComponent" class="nav-link-icon" />
              <span>{{ link.label }}</span>
            </router-link>
          </nav>
        </div>

        <!-- Right Section: Sign In / Get Started -->
        <div class="header-right">
          <div class="auth-buttons">
            <router-link to="/login" class="btn-ghost">
              Sign In
            </router-link>
            <router-link to="/login" class="btn-primary">
              <span>Get Started</span>
              <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 7l5 5m0 0l-5 5m5-5H6" />
              </svg>
            </router-link>
          </div>

          <!-- Mobile Menu Toggle -->
          <button
            @click="toggleMobileMenu"
            class="mobile-toggle"
            :class="{ 'mobile-toggle-active': showMobileMenu }"
            aria-label="Toggle navigation menu"
            :aria-expanded="showMobileMenu"
          >
            <span class="toggle-line"></span>
            <span class="toggle-line"></span>
            <span class="toggle-line"></span>
          </button>
        </div>
      </div>
    </div>

    <!-- Mobile Navigation Drawer -->
    <Transition name="mobile-drawer">
      <div v-if="showMobileMenu" class="mobile-overlay" @click.self="closeMobileMenu">
        <nav class="mobile-drawer">
          <!-- Mobile Header -->
          <div class="mobile-header">
            <div class="mobile-logo">
              <div class="logo-icon-small"><BrandMark /></div>
              <span>AADML</span>
            </div>
          </div>

          <!-- Mobile Nav Content -->
          <div class="mobile-content">
            <div class="mobile-nav-section">
              <router-link
                v-for="link in publicLinks"
                :key="link.to"
                :to="link.to"
                class="mobile-link"
                :class="{ 'mobile-link-active': isActiveRoute(link.to, link.exact) }"
                @click="closeMobileMenu"
              >
                <component :is="link.iconComponent" v-if="link.iconComponent" class="mobile-link-icon" />
                <span>{{ link.label }}</span>
              </router-link>
            </div>

            <div class="mobile-divider"></div>

            <div class="mobile-auth">
              <router-link to="/login" class="mobile-btn-ghost" @click="closeMobileMenu">
                Sign In
              </router-link>
              <router-link to="/login" class="mobile-btn-primary" @click="closeMobileMenu">
                Get Started Free
              </router-link>
            </div>
          </div>
        </nav>
      </div>
    </Transition>

  </header>
</template>

<script setup>
import { ref, onMounted, onUnmounted, watch, h } from 'vue'
import { useRoute } from 'vue-router'
import BrandMark from '../common/BrandMark.vue'

// Icon Components (inline SVG as render functions)
const HomeIcon = {
  render: () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' }, [
    h('path', { d: 'M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z' }),
    h('polyline', { points: '9 22 9 12 15 12 15 22' })
  ])
}

const FeaturesIcon = {
  render: () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' }, [
    h('polygon', { points: '12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2' })
  ])
}

const PricingIcon = {
  render: () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' }, [
    h('line', { x1: '12', y1: '1', x2: '12', y2: '23' }),
    h('path', { d: 'M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6' })
  ])
}

const BlogIcon = {
  render: () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' }, [
    h('path', { d: 'M2 3h6a4 4 0 014 4v14a3 3 0 00-3-3H2z' }),
    h('path', { d: 'M22 3h-6a4 4 0 00-4 4v14a3 3 0 013-3h7z' })
  ])
}

const DocsIcon = {
  render: () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' }, [
    h('path', { d: 'M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z' }),
    h('polyline', { points: '14 2 14 8 20 8' }),
    h('line', { x1: '16', y1: '13', x2: '8', y2: '13' }),
    h('line', { x1: '16', y1: '17', x2: '8', y2: '17' })
  ])
}

// Route
const route = useRoute()

// Refs
const showMobileMenu = ref(false)
const isScrolled = ref(false)

// Navigation Links
const publicLinks = [
  { to: '/', label: 'Home', exact: true, iconComponent: HomeIcon },
  { to: '/features', label: 'Features', exact: true, iconComponent: FeaturesIcon },
  { to: '/docs', label: 'Docs', exact: false, iconComponent: DocsIcon },
  { to: '/pricing', label: 'Pricing', exact: true, iconComponent: PricingIcon },
  { to: '/blog', label: 'Blog', exact: false, iconComponent: BlogIcon }
]

// Methods
const isActiveRoute = (path, exact = false) => {
  if (exact) return route.path === path
  return route.path.startsWith(path)
}

const toggleMobileMenu = () => {
  showMobileMenu.value = !showMobileMenu.value
  document.body.style.overflow = showMobileMenu.value ? 'hidden' : ''
}

const closeMobileMenu = () => {
  showMobileMenu.value = false
  document.body.style.overflow = ''
}

// Scroll handler
const handleScroll = () => {
  isScrolled.value = window.scrollY > 10
}

// Keyboard handler
const handleKeydown = (event) => {
  if (event.key === 'Escape') {
    closeMobileMenu()
  }
}

// Watch for route changes
watch(() => route.path, () => {
  closeMobileMenu()
})

// Lifecycle
onMounted(() => {
  window.addEventListener('scroll', handleScroll, { passive: true })
  window.addEventListener('keydown', handleKeydown)
  handleScroll()
})

onUnmounted(() => {
  window.removeEventListener('scroll', handleScroll)
  window.removeEventListener('keydown', handleKeydown)
  document.body.style.overflow = ''
})
</script>

<style scoped>
/* ===== CSS Variables ===== */
.app-header {
  --header-height: 64px;
  --header-bg: rgba(255, 255, 255, 0.8);
  --header-bg-solid: #ffffff;
  --primary: #6366f1;
  --primary-dark: #4f46e5;
  --primary-light: #eef2ff;
  --accent: #2563EB;
  --text-primary: #0f172a;
  --text-secondary: #475569;
  --text-muted: #94a3b8;
  --border: #e2e8f0;
  --border-light: #f1f5f9;
  --success: #10b981;
  --warning: #f59e0b;
  --danger: #ef4444;
  --shadow-sm: 0 1px 2px 0 rgb(0 0 0 / 0.05);
  --shadow-md: 0 4px 6px -1px rgb(0 0 0 / 0.1);
  --shadow-lg: 0 10px 25px -5px rgb(0 0 0 / 0.1);
  --shadow-xl: 0 20px 40px -10px rgb(0 0 0 / 0.15);
  --radius-sm: 6px;
  --radius-md: 10px;
  --radius-lg: 14px;
  --radius-xl: 20px;
  --transition-fast: 150ms ease;
  --transition-normal: 250ms ease;
  --transition-slow: 350ms ease;
}

/* ===== Header Base ===== */
.app-header {
  position: sticky;
  top: 0;
  z-index: 1000;
  background: var(--header-bg);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  transition: all var(--transition-normal);
}

.app-header.header-scrolled {
  background: var(--header-bg-solid);
}

.header-container {
  max-width: 100%;
  padding: 0 16px;
}

@media (min-width: 768px) {
  .header-container { padding: 0 24px; }
}

.header-content {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: var(--header-height);
  gap: 12px;
}

@media (min-width: 1280px) {
  .header-content { gap: 24px; }
}

/* ===== Logo ===== */
.header-left {
  display: flex;
  align-items: center;
  gap: 16px;
  min-width: 0;
  flex: 1;
  overflow: hidden;
}

@media (min-width: 1280px) {
  .header-left { gap: 32px; }
}

.logo-link {
  display: flex;
  align-items: center;
  gap: 12px;
  text-decoration: none;
  transition: transform var(--transition-fast);
}

.logo-wrapper {
  position: relative;
  width: 36px;
  height: 36px;
}

.logo-glow {
  position: absolute;
  inset: -4px;
  background: linear-gradient(135deg, rgba(99, 102, 241, 0.3), rgba(217, 70, 239, 0.3));
  border-radius: 12px;
  filter: blur(8px);
  opacity: 0;
  transition: opacity var(--transition-normal);
}

.logo-link:hover .logo-glow { opacity: 1; }

.logo-icon {
  position: relative;
  width: 36px;
  height: 36px;
}

.logo-text {
  display: flex;
  flex-direction: column;
  line-height: 1.1;
}

.logo-text-main {
  font-size: 1.125rem;
  font-weight: 700;
  background: linear-gradient(135deg, var(--primary) 0%, var(--accent) 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}

/* ===== Desktop Navigation ===== */
.desktop-nav {
  display: none;
  align-items: center;
  gap: 4px;
}

@media (min-width: 1600px) {
  .desktop-nav { display: flex; }
}

.nav-divider {
  width: 1px;
  height: 24px;
  background: var(--border);
  margin-right: 12px;
}

.nav-link {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--text-secondary);
  text-decoration: none;
  white-space: nowrap;
  border-radius: var(--radius-md);
  transition: all var(--transition-fast);
}

@media (min-width: 1280px) {
  .nav-link {
    gap: 8px;
    padding: 8px 14px;
    font-size: 0.875rem;
  }
}

.nav-link:hover {
  color: var(--text-primary);
  background: var(--border-light);
}

.nav-link-active {
  color: var(--primary);
  background: var(--primary-light);
}

.nav-link-icon {
  width: 18px;
  height: 18px;
  opacity: 0.7;
}

.nav-link:hover .nav-link-icon,
.nav-link-active .nav-link-icon {
  opacity: 1;
}

/* ===== Header Right ===== */
.header-right {
  display: flex;
  align-items: center;
  gap: 12px;
}

/* Auth Buttons */
.auth-buttons {
  display: none;
  align-items: center;
  gap: 8px;
}

@media (min-width: 640px) {
  .auth-buttons { display: flex; }
}

.btn-ghost {
  padding: 8px 16px;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--text-secondary);
  text-decoration: none;
  border-radius: var(--radius-md);
  transition: all var(--transition-fast);
}

.btn-ghost:hover {
  color: var(--text-primary);
  background: var(--border-light);
}

.btn-primary {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 20px;
  font-size: 0.875rem;
  font-weight: 600;
  color: white;
  background: linear-gradient(135deg, var(--primary) 0%, var(--accent) 100%);
  text-decoration: none;
  border-radius: var(--radius-md);
  box-shadow: 0 4px 14px rgba(99, 102, 241, 0.35);
  transition: all var(--transition-fast);
}

.btn-primary:hover {
  box-shadow: 0 6px 20px rgba(99, 102, 241, 0.45);
}

.btn-icon {
  width: 16px;
  height: 16px;
  transition: transform var(--transition-fast);
}

/* ===== Mobile Toggle ===== */
.mobile-toggle {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 5px;
  width: 40px;
  height: 40px;
  padding: 10px;
  background: transparent;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  cursor: pointer;
  transition: all var(--transition-fast);
}

@media (min-width: 1600px) {
  .mobile-toggle { display: none; }
}

.mobile-toggle:hover {
  background: var(--border-light);
}

.toggle-line {
  width: 18px;
  height: 2px;
  background: var(--text-primary);
  border-radius: 1px;
  transition: all var(--transition-normal);
}

.mobile-toggle-active .toggle-line:first-child {
  transform: translateY(7px) rotate(45deg);
}

.mobile-toggle-active .toggle-line:nth-child(2) {
  opacity: 0;
  transform: scaleX(0);
}

.mobile-toggle-active .toggle-line:last-child {
  transform: translateY(-7px) rotate(-45deg);
}

/* ===== Mobile Drawer ===== */
.mobile-overlay {
  position: fixed;
  inset: 0;
  top: var(--header-height);
  background: rgba(0, 0, 0, 0.6);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  z-index: 1001;
}

.mobile-drawer {
  position: absolute;
  top: 0;
  right: 0;
  width: 100%;
  max-width: 340px;
  height: calc(100dvh - var(--header-height));
  background: var(--header-bg-solid);
  display: flex;
  flex-direction: column;
  box-shadow: -10px 10px 25px -5px rgba(0, 0, 0, 0.2);
}

.mobile-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-bottom: 1px solid var(--border);
}

.mobile-logo {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--text-primary);
}

.logo-icon-small {
  width: 28px;
  height: 28px;
}

.mobile-content {
  flex: 1;
  overflow-y: auto;
  padding: 16px;
}

.mobile-nav-section {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.mobile-link {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  font-size: 0.9375rem;
  font-weight: 500;
  color: var(--text-secondary);
  text-decoration: none;
  border-radius: var(--radius-md);
  transition: all var(--transition-fast);
}

.mobile-link:hover,
.mobile-link-active {
  background: var(--primary-light);
  color: var(--primary);
}

.mobile-link-icon {
  width: 20px;
  height: 20px;
  opacity: 0.7;
}

.mobile-link:hover .mobile-link-icon,
.mobile-link-active .mobile-link-icon {
  opacity: 1;
}

.mobile-divider {
  height: 1px;
  margin: 16px 0;
  background: var(--border);
}

.mobile-auth {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.mobile-btn-ghost {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 14px;
  font-size: 0.9375rem;
  font-weight: 500;
  color: var(--text-secondary);
  text-decoration: none;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  transition: all var(--transition-fast);
}

.mobile-btn-ghost:hover {
  background: var(--border-light);
  color: var(--text-primary);
}

.mobile-btn-primary {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 14px;
  font-size: 0.9375rem;
  font-weight: 600;
  color: white;
  background: linear-gradient(135deg, var(--primary) 0%, var(--accent) 100%);
  text-decoration: none;
  border-radius: var(--radius-md);
  transition: all var(--transition-fast);
}

.mobile-btn-primary:hover {
  opacity: 0.9;
}

.mobile-drawer-enter-active,
.mobile-drawer-leave-active {
  transition: all var(--transition-slow);
}

.mobile-drawer-enter-active .mobile-drawer,
.mobile-drawer-leave-active .mobile-drawer {
  transition: transform var(--transition-slow);
}

.mobile-drawer-enter-from,
.mobile-drawer-leave-to {
  opacity: 0;
}

.mobile-drawer-enter-from .mobile-drawer,
.mobile-drawer-leave-to .mobile-drawer {
  transform: translateX(100%);
}

/* ===== Focus States ===== */
.nav-link:focus-visible,
.btn-ghost:focus-visible,
.btn-primary:focus-visible,
.mobile-toggle:focus-visible,
.mobile-link:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}

/* ===== Reduced Motion ===== */
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}
</style>
