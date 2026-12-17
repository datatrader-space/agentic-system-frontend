import { studioChildRoutes, legacyStudioRoute } from './services/studioRoutes'
import { STUDIO_BASE, isStudioPath } from './services/studioPaths'
import { createApp, createSSRApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHistory } from 'vue-router'
// import App from './App.vue'
import App from './app.vue'
import './assets/fonts/inter.css'
import './style.css'
import './styles/theme-layer.css'
import Toast, { useToast } from 'vue-toastification'
import { TOAST_OPTIONS } from './config/toastOptions'
import 'vue-toastification/dist/index.css'
import api from './services/api'
import axios from 'axios'
import 'virtual:icon-subset'
import { useAadmlIconApi } from './services/iconifyProvider'
import { startNavProgress, doneNavProgress } from './components/app-shell/NavProgress.vue'
import { prefetchRoute } from './utils/prefetchRoute'
import { installChunkReload } from './services/chunkReload'
import { installCrashReporter } from './services/crashReporter'
import { prerenderedRoutes, redirectsSignedIn, SIGNED_IN_HINT_KEY, takeOverPrerendered } from './prerenderedPages'
import reveal, { keepOnScreenShown } from './directives/reveal'
import { useWorkspace } from './composables/useWorkspace'
import { legacyOrgSettingsTarget, legacyWorkspaceTarget } from './config/legacyOrgRoutes'

// The Kurumera connector's own mark (`kurumera:logo`) is served by /api/iconify from the backend's
// icon_store.LOCAL_ICONS, like any other runtime icon, so its markup lives in one place.

// Set global axios defaults
axios.defaults.withCredentials = true

// Views — lazy-loaded for route-level code-splitting (Phase 7 optimization).
// Vue Router accepts async component factories, so each view ships in its own chunk
// instead of one giant bundle; heavy deps (Monaco, pdf.js, highlight.js) only load
// on the routes that need them.
const LetsCode = () => import('./views/LetsCode.vue')
const ForgotPassword = () => import('./views/ForgotPassword.vue')
const ResetPassword = () => import('./views/ResetPassword.vue')
const VerifyEmail = () => import('./views/VerifyEmail.vue')
const LLMDashboard = () => import('./views/LLMDashboard.vue')
const LLMContextDashboard = () => import('./views/LLMContextDashboard.vue')
const ConnectorsPage = () => import('./views/ConnectorsPage.vue')
const IntegrationsPage = () => import('./views/IntegrationsPage.vue')
const ToolsPage = () => import('./views/ToolsPage.vue')
const HelpCenter = () => import('./views/HelpCenter.vue')
const DocumentationHome = () => import('./views/DocumentationHome.vue')
const TutorialsLibrary = () => import('./views/TutorialsLibrary.vue')
const TutorialDetail = () => import('./views/TutorialDetail.vue')
const HelpArticle = () => import('./views/HelpArticle.vue')
const LearningPaths = () => import('./views/LearningPaths.vue')
const LearningPathDetail = () => import('./views/LearningPathDetail.vue')
const HelpTopics = () => import('./views/HelpTopics.vue')
const GuidedToursLibrary = () => import('./views/GuidedToursLibrary.vue')
const GuidedTourDetail = () => import('./views/GuidedTourDetail.vue')
const SupportCenter = () => import('./views/SupportCenter.vue')
const ApiReference = () => import('./views/ApiReference.vue')
const GettingStarted = () => import('./views/GettingStarted.vue')
const BudgetsPage = () => import('./views/BudgetsPage.vue')
const OrganizationPage = () => import('./views/OrganizationPage.vue')
const OrganizationModulePage = () => import('./views/OrganizationModulePage.vue')
const AgentApprovalsPage = () => import('./views/AgentApprovalsPage.vue')
const SchedulesPage = () => import('./views/SchedulesPage.vue')
const AgentLibrary = () => import('./views/AgentLibrary.vue')
const SuperAgentView = () => import('./views/SuperAgentView.vue')
const DelegationsPage = () => import('./views/DelegationsPage.vue')
const AgentEditor = () => import('./views/AgentEditor.vue')
const AgentMonitor = () => import('./views/AgentMonitor.vue')
const HowItWorks = () => import('./views/HowItWorks.vue')
const Blog = () => import('./views/Blog.vue')
const BlogPost = () => import('./views/BlogPost.vue')
const About = () => import('./views/About.vue')
const Contact = () => import('./views/Contact.vue')
// One registration wizard. `ServiceRegistrationV2` was a SECOND, divergent implementation:
// it had the auth step the Connectors modal lacked, while the modal (mounted on Connectors)
// had the working selection/enrichment UI. Both routes now serve the single hardened wizard.
const ServiceRegistration = () => import('./views/ServiceRegistration.vue')
const OAuthProviderRegistration = () => import('./views/OAuthProviderRegistration.vue')
const ServiceDrafts = () => import('./views/ServiceDrafts.vue')
const InviteAccept = () => import('./views/InviteAccept.vue')
const NotFound = () => import('./views/NotFound.vue')
const IntegrationGuide = () => import('./views/IntegrationGuide.vue')
const PublicChat = () => import('./views/PublicChat.vue')
const SharedConversation = () => import('./views/SharedConversation.vue')
const Docs = () => import('./views/Docs.vue')
// Backend-managed legal documents (privacy policy, and anything else seeded as page_type='legal').
const LegalPage = () => import('./views/LegalPage.vue')
const AdminPanel = () => import('./views/AdminPanel.vue')
const ModelPricingPage = () => import('./views/ModelPricingPage.vue')
const AdminShell = () => import('./components/admin-shell/AdminShell.vue')
const AdminOverview = () => import('./views/admin/AdminOverview.vue')
const CrawlerExportAPI = () => import('./views/admin/CrawlerExportAPI.vue')
const AdminKnowledge = () => import('./views/admin/AdminKnowledge.vue')
const Billing = () => import('./views/Billing.vue')

// v2 app shell + chat workspace + tabbed settings (also lazy)
const AppShell = () => import('./components/app-shell/AppShell.vue')
const HomeDashboard = () => import('./components/app-shell/HomeDashboard.vue')
const ChatWorkspace = () => import('./components/chat/ChatWorkspace.vue')
const SettingsLayout = () => import('./components/settings/SettingsLayout.vue')

// Iconify: only the icons this app names in src/ (lucide, logos, simple-icons) are bundled and registered
// offline by `virtual:icon-subset` (imported at the top) and `virtual:icon-subset-logos` (after mount), both
// built by scripts/vite-icon-subset.js. Not the full collections (~7.9 MB). An icon name that only arrives at
// runtime (never written in src/, e.g. a connector's logo) is fetched from AADML's own /api/iconify, which serves
// the icons the backend stored when it handed the name out (ADM-1342): no browser ever asks api.iconify.design.
// A file that names a bundled logo imports the logos chunk itself (services/iconifyProvider.js).
useAadmlIconApi()

// Create router
const router = createRouter({
  history: createWebHistory(),
  routes: [
    // /, /features, /pricing, /login and /signup: their HTML is also written at build time (prerenderedPages.js).
    ...prerenderedRoutes,
    // Public shareable webchat (no login): full page + embed (runs in the widget iframe).
    // Shared conversation snapshot (ChatGPT-style link). Public + read-only; "Continue this chat"
    // forks it into the viewer's own account and bounces them through login if needed.
    { path: '/share/:token', name: 'shared-conversation', component: SharedConversation,
      meta: { requiresAuth: false, public: true } },
    { path: '/a/:token', name: 'public-chat', component: PublicChat, meta: { requiresAuth: false, public: true } },
    { path: '/embed/:token', name: 'public-chat-embed', component: PublicChat, meta: { requiresAuth: false, public: true } },
    {
      path: '/how-it-works',
      name: 'how-it-works',
      component: HowItWorks,
      meta: { requiresAuth: false, public: true }
    },
    {
      path: '/blog',
      name: 'blog',
      component: Blog,
      meta: { requiresAuth: false, public: true }
    },
    {
      path: '/blog/:slug',
      name: 'blog-post',
      component: BlogPost,
      meta: { requiresAuth: false, public: true }
    },
    {
      path: '/about',
      name: 'about',
      component: About,
      meta: { requiresAuth: false, public: true }
    },
    {
      path: '/contact',
      name: 'contact',
      component: Contact,
      meta: { requiresAuth: false, public: true }
    },
    {
      path: '/docs',
      name: 'docs',
      component: Docs,
      meta: { requiresAuth: false, public: true }
    },
    {
      path: '/docs/:slug',
      name: 'docs-page',
      component: Docs,
      meta: { requiresAuth: false, public: true }
    },
    // ── Legal ──────────────────────────────────────────────────────────────
    // /privacy is the permanent public URL (footer + cookie banner); the CMS slug it
    // resolves to lives in meta so a rename never breaks the link.
    {
      path: '/privacy',
      name: 'privacy-policy',
      component: LegalPage,
      meta: { requiresAuth: false, public: true, legalSlug: 'privacy-policy' }
    },
    {
      path: '/legal/:slug',
      name: 'legal-page',
      component: LegalPage,
      meta: { requiresAuth: false, public: true }
    },
    // The cookie banner used to link at /docs/privacy. Static segments outrank the
    // /docs/:slug param route, so this redirect wins wherever it is declared.
    { path: '/docs/privacy', redirect: '/privacy' },
    { path: '/admin', name: 'admin', redirect: '/admin-dashboard/overview' },
    {
      path: '/forgot-password',
      name: 'forgot-password',
      component: ForgotPassword,
      meta: { requiresAuth: false, public: true }
    },
    {
      path: '/reset-password',
      name: 'reset-password',
      component: ResetPassword,
      meta: { requiresAuth: false, public: true }
    },
    {
      path: '/verify-email',
      name: 'verify-email',
      component: VerifyEmail,
      meta: { requiresAuth: false, public: true }
    },
    // AADML's preview page for a Let's Code app: signed-in only (a signed-out visit returns here after sign-in), and
    // every visit asks for a fresh link to the person's OWN project's app (owner, 2026-11-09).
    { path: '/preview/lets-code/:repoId/:port', name: 'lets-code-preview',
      component: () => import('./views/LetsCodePreview.vue'), meta: { requiresAuth: true } },
    {
      // v2 chat-first dashboard: AppShell wraps all /dashboard/* children.
      // Existing top-level routes (/services, /mcp, …) stay alive until Phase 5.
      path: '/dashboard',
      component: AppShell,
      meta: { requiresAuth: true },
      children: [
        { path: '', name: 'dashboard-home', component: HomeDashboard },
        // Bare /dashboard/chat matched NOTHING, so the shell rendered an empty page rather than a
        // chat. It is a natural thing to type and to link to, so it lands where a new chat starts.
        { path: 'chat', redirect: '/dashboard/chat/new' },
        // One viewKey for both: AppShell keeps the same ChatWorkspace when a new chat gets its id.
        { path: 'chat/new', name: 'dashboard-chat-new', component: ChatWorkspace, meta: { viewKey: 'chat' } },
        { path: 'chat/:sessionId', name: 'dashboard-chat', component: ChatWorkspace, meta: { viewKey: 'chat' } },
        // A chat project's own page: its instructions and its chats (agentic-docs/CHAT_PROJECTS_PLAN.md).
        { path: 'projects/:id', name: 'dashboard-project', component: () => import('./views/ProjectPage.vue') },
        { path: 'lets-code', name: 'dashboard-lets-code', component: LetsCode },
        { path: 'systems', redirect: '/dashboard/lets-code' },
        // Remote chats (AADML Code Remote Control, RC4): the person's AADML Code chats on their PCs, continued from
        // here. One view for the list and an open chat (viewKey), so opening a chat keeps the page's socket.
        { path: 'code/tokens', name: 'dashboard-code-tokens', component: () => import('./views/CodeCiTokens.vue') },
        { path: 'code/:deviceId?/:sessionId?', name: 'dashboard-code', component: () => import('./views/CodeRemote.vue'), meta: { viewKey: 'code' } },
        // Legacy pages re-housed inside the shell so navigation never leaves it.
        // (The old top-level routes below remain for back-compat / deep links.)
        { path: 'agents', name: 'dashboard-agents', component: AgentLibrary },
        { path: 'super-agent', name: 'dashboard-super-agent', component: SuperAgentView },
        // Skills moved INTO the connector catalog modal (its Skills tab) — one home for the things
        // you attach to an agent. Old links/bookmarks land on that tab.
        { path: 'skills', name: 'dashboard-skills', redirect: '/dashboard/connectors?tab=skills' },
        { path: 'delegations', name: 'dashboard-delegations', component: DelegationsPage },
        { path: 'built-in-agents', name: 'builtin-agent-library', component: () => import('./views/BuiltinAgentLibrary.vue') },
        { path: 'agents/new', name: 'dashboard-agent-new', component: AgentEditor },
        { path: 'agents/:id/editor', name: 'dashboard-agent-editor', component: AgentEditor },
        { path: 'agents/:id/workspace', name: 'dashboard-agent-workspace', component: () => import('./views/AgentWorkspacePage.vue') },
        { path: 'agents/:id/guardrails', name: 'dashboard-agent-guardrails', component: AgentApprovalsPage },
        { path: 'agents/:id/configure', redirect: to => `/dashboard/agents/${to.params.id}/editor` },
        { path: 'agents/:id/advanced', redirect: to => `/dashboard/agents/${to.params.id}/editor` },
        { path: 'agents/:id/monitor', name: 'dashboard-agent-monitor', component: AgentMonitor },
        // The agent Overview page was removed (owner, 2026-10-16): an agent opens in its editor, and its Deploy
        // settings live on Integrations & Deploy. These addresses stay so old links and bookmarks still land.
        { path: 'agents/:id/playground', redirect: to => `/dashboard/agents/${to.params.id}/editor` },
        { path: 'agents/:id', name: 'dashboard-agent-overview', redirect: to => `/dashboard/agents/${to.params.id}/editor` },
        // Tools library (Screen 24) — revived standalone page; Services / MCP / Workspaces still fold into Connectors.
        { path: 'tools', name: 'dashboard-tools', component: ToolsPage },
        { path: 'services', name: 'dashboard-services', redirect: '/dashboard/connectors' },
        { path: 'mcp', name: 'dashboard-mcp', redirect: '/dashboard/connectors' },
        { path: 'connectors', name: 'dashboard-connectors', component: ConnectorsPage },
        // Integrations — the consolidated home (INTEGRATIONS_HUB_PLAN.md). Ships with the AADML-MCP
        // section only, so `connectors` stays a real page rather than a redirect: retiring it now would
        // orphan services, MCP servers and tools before their sections exist.
        { path: 'integrations', name: 'dashboard-integrations', component: IntegrationsPage },
        // One agent's channels (WebSocket, Webhook, Widget): switches, settings and the guide. Reached from the
        // agent list on Integrations and from the agent editor (owner, 2026-10-16).
        { path: 'integrations/agents/:agentId', name: 'dashboard-integrations-agent', component: IntegrationGuide },
        { path: 'knowledge', name: 'dashboard-knowledge', component: () => import('./views/KnowledgeRag.vue') },
        { path: 'assets', name: 'dashboard-assets', component: () => import('./views/AssetLibraryPage.vue') },
        { path: 'integration-hub', redirect: '/dashboard/connectors' },
        // Workflow Builder (NEW node-canvas system — lazy-loaded; separate from old /workflows feature)
        { path: 'workflow-builder', name: 'dashboard-workflow-builder', component: () => import('./views/WorkflowsList.vue') },
        // Templates gallery (ADM-1413): before `workflow-builder/:id`, so "templates" is never read as a workflow id.
        { path: 'workflow-builder/templates', name: 'dashboard-workflow-templates', component: () => import('./views/WorkflowTemplatesPage.vue') },
        // The builder's Help (ADM-1570), before `workflow-builder/:id` for the same reason.
        { path: 'workflow-builder/help', name: 'dashboard-workflow-help', component: () => import('./views/WorkflowBuilderHelp.vue') },
        { path: 'workflow-builder/:id', name: 'dashboard-workflow-canvas', component: () => import('./views/WorkflowBuilder.vue') },
        // One workflow's dashboard (ADM-1520): active runs, cost per run and per task, QA pass rate, failures, time per task.
        { path: 'workflow-builder/:id/dashboard', name: 'dashboard-workflow-dashboard', component: () => import('./views/WorkflowDashboardPage.vue') },
        // Operations view (ADM-278 / P7) — cross-workflow, because "what needs me right now" cannot be
        // asked of a single workflow; the dead run is on whichever one you were not looking at.
        { path: 'workflow-runs', name: 'dashboard-workflow-runs', component: () => import('./views/WorkflowRunsPage.vue') },
        // Data Tables (ADM-1363): the workspace's built-in tables the workflows' Data table steps read and write.
        { path: 'workflow-tables', name: 'dashboard-workflow-tables', component: () => import('./views/WorkflowTablesPage.vue') },
        { path: 'workflow-tables/:id', name: 'dashboard-workflow-table', component: () => import('./views/WorkflowTablesPage.vue') },
        { path: 'schedules', name: 'dashboard-schedules', component: SchedulesPage },
        // ADM-1557: "Workspaces" is the organization's workspaces (it opened Connectors, a leftover of ADM-1151).
        { path: 'workspaces', name: 'dashboard-workspaces', redirect: '/dashboard/organization/workspaces' },
        { path: 'budgets', name: 'dashboard-budgets', component: BudgetsPage },
        { path: 'organization', name: 'dashboard-organization', component: OrganizationPage },
        // ADM-1557: the empty Policies & Controls tab became Guardrails.
        { path: 'organization/policies-controls', redirect: '/dashboard/organization/guardrails' },
        // ADM-1560: Cloud Resources and Procurement were placeholders with no feature behind them.
        { path: 'organization/:gone(cloud-resources|procurement)', redirect: '/dashboard/organization' },
        { path: 'organization/:module', name: 'dashboard-organization-module', component: OrganizationModulePage },
        // ADM-1534: one workspace of the active organization, inside the organization page (tabs in :wsTab).
        { path: 'organization/:module(workspaces)/:wsId/:wsTab?', name: 'dashboard-organization-workspace', component: OrganizationModulePage },
        { path: 'activity', name: 'dashboard-activity', component: LLMDashboard },
        // The person's runs across their chats (LONG_RUN_LIKE_CLAUDE_CODE_PLAN.md 3.6).
        { path: 'sessions', name: 'dashboard-sessions', component: () => import('./views/SessionsPage.vue') },
        { path: 'help-center', name: 'dashboard-help-center', component: HelpCenter },
        { path: 'help-center/get-started', name: 'dashboard-help-get-started', component: GettingStarted },
        { path: 'help-center/documentation', name: 'dashboard-help-documentation', component: DocumentationHome },
        { path: 'help-center/topics', name: 'dashboard-help-topics', component: HelpTopics },
        { path: 'help-center/api-reference', name: 'dashboard-help-api-reference', component: ApiReference },
        { path: 'help-center/tutorials', name: 'dashboard-help-tutorials', component: TutorialsLibrary },
        { path: 'help-center/tutorials/:slug', name: 'dashboard-help-tutorial-detail', component: TutorialDetail },
        { path: 'help-center/article/:slug', name: 'dashboard-help-article', component: HelpArticle },
        { path: 'help-center/learning-paths', name: 'dashboard-help-learning-paths', component: LearningPaths },
        { path: 'help-center/learning-paths/:slug', name: 'dashboard-help-learning-path', component: LearningPathDetail },
        // One doc system: the docs URLs now render the new DocumentationHome (it reads
        // :productArea to pre-filter). The legacy DocsBrowser cards page is retired.
        { path: 'help-center/docs', name: 'dashboard-help-docs', component: DocumentationHome },
        { path: 'help-center/docs/:productArea', name: 'dashboard-help-docs-area', component: DocumentationHome },
        { path: 'help-center/guided-tours', name: 'dashboard-help-guided-tours', component: GuidedToursLibrary },
        { path: 'help-center/guided-tours/:slug', name: 'dashboard-help-guided-tour', component: GuidedTourDetail },
        { path: 'help-center/support', name: 'dashboard-help-support', component: SupportCenter },
        { path: 'documentation', name: 'dashboard-documentation', component: DocumentationHome },
        { path: 'tutorials', name: 'dashboard-tutorials', redirect: '/dashboard/help-center/tutorials' },
        { path: 'guided-tours', name: 'dashboard-guided-tours', redirect: '/dashboard/help-center/guided-tours' },
        { path: 'get-started', name: 'dashboard-get-started', redirect: '/dashboard/help-center/get-started' },
        { path: 'llm-context', name: 'dashboard-llm-context', redirect: '/admin-dashboard/llm-context' },
        // Phase 5: previously top-level authed pages, re-housed inside the single shell.
        // The System and Repository pages were retired with the server clone (ADM-1200): code lives only in a
        // Let's Code project's sandbox. An old link opens Let's Code.
        { path: 'systems/:id', redirect: '/dashboard/lets-code' },
        { path: 'systems/:systemId/repositories/:repoId', redirect: '/dashboard/lets-code' },
        { path: 'services/register', name: 'dashboard-service-register', component: ServiceRegistration },
        // Registering an OAuth provider is a platform admin's job and lives in the admin dashboard (ADM-1151).
        { path: 'connectors/oauth-provider/new', name: 'dashboard-oauth-provider-new', redirect: '/admin-dashboard/oauth-providers/new' },
        { path: 'services/wizard', name: 'dashboard-service-wizard', component: ServiceRegistration },
        { path: 'services/drafts', name: 'dashboard-service-drafts', component: ServiceDrafts },
        // ADM-1534: the old workspace page moved into the organization page; saved links land there.
        { path: 'workspace/:wsId/:tab?', name: 'dashboard-workspace', redirect: to => legacyWorkspaceTarget(to.params.wsId, to.params.tab) },
        // The old Connections page is retired (ADM-1151): connectors are on Connectors, OAuth providers in the admin
        // dashboard. Old links and bookmarks still land somewhere useful; a ?tab=credentials link opens the vault.
        { path: 'connections', name: 'dashboard-connections', redirect: to => ({ path: '/dashboard/connectors', query: to.query.tab === 'credentials' ? { panel: 'credentials' } : {} }) },
        { path: 'connections/docs', name: 'dashboard-connection-docs', redirect: '/dashboard/connectors' },
        // The page moved under Integrations; old links and bookmarks keep working (the tab is kept).
        { path: 'integration-guide/:agentId?', name: 'dashboard-integration-guide',
          redirect: to => ({ path: to.params.agentId ? `/dashboard/integrations/agents/${to.params.agentId}` : '/dashboard/integrations', query: to.query }) },
        // ADM-1534: the old org settings page moved into the organization page; saved links land there.
        { path: 'org/:orgSlug/settings/:tab?', name: 'dashboard-org-settings', redirect: to => legacyOrgSettingsTarget(to.params.orgSlug, to.params.tab) },
        // ADM-1557: the organization's guardrails moved into the organization page; saved links land on its tab.
        { path: 'org-guardrails', name: 'dashboard-org-guardrails', redirect: '/dashboard/organization/guardrails' },
        { path: 'admin', name: 'dashboard-admin', redirect: '/admin-dashboard/platform' },
        { path: 'model-pricing', name: 'dashboard-model-pricing', redirect: '/admin-dashboard/model-pricing' },
        { path: 'billing', name: 'dashboard-billing', component: Billing },
        { path: 'settings', redirect: '/dashboard/settings/general' },
        { path: 'settings/:tab', name: 'dashboard-settings', component: SettingsLayout },
        // Any /dashboard address no page matches: said, inside the app, never a blank screen (2026-11-30).
        { path: ':pathMatch(.*)*', name: 'dashboard-not-found', component: NotFound },
      ]
    },
    // ── Separate ADMIN dashboard (own shell + sidebar, staff-gated). Admin pages live here, not in
    //    the user /dashboard. requiresAdmin on the parent gates every child.
    {
      // Video Studio: its own dashboard with its own side navigation, inside this app (owner, 2026-10-19), at
      // /dashboard/video-studio (CR-2, 2026-11-19). A top-level route, not an AppShell child: the Studio has its own
      // shell. The router ranks this static path above every /dashboard child.
      path: STUDIO_BASE,
      component: () => import('./components/video-shell/VideoStudioShell.vue'),
      meta: { requiresAuth: true },
      children: studioChildRoutes,
    },
    // The old /video-studio address redirects to the same page, keeping its query and hash.
    legacyStudioRoute,
    {
      path: '/admin-dashboard',
      component: AdminShell,
      meta: { requiresAuth: true, requiresAdmin: true },
      children: [
        { path: '', redirect: '/admin-dashboard/overview' },
        { path: 'overview', name: 'admin-overview', component: AdminOverview },
        { path: 'operations', name: 'admin-operations', component: () => import('./views/admin/AdminOperations.vue') },
        { path: 'platform', name: 'admin-platform', component: AdminPanel },
        { path: 'guardrails', name: 'admin-guardrails', component: () => import('./views/admin/AdminGuardrails.vue') },
        { path: 'sandbox-network', name: 'admin-sandbox-network', component: () => import('./views/admin/AdminSandboxNetwork.vue') },
        { path: 'knowledge', name: 'admin-knowledge', component: AdminKnowledge },
        { path: 'model-pricing', name: 'admin-model-pricing', component: ModelPricingPage },
        // The platform's AI APIs (backend PAYMENTS_TOPUP_PLAN.md §7): the only place AI keys are set. Super admin only;
        // people never add keys of their own.
        { path: 'platform-apis', name: 'admin-platform-apis', component: () => import('./views/LLMSettings.vue') },
        // The OpenRouter account's management key (backend ADM-1396, OPENROUTER_ACCOUNT_ADMIN_PLAN.md): added here, checked
        // with OpenRouter before it is kept, never shown again.
        { path: 'openrouter-management', name: 'admin-openrouter-management', component: () => import('./views/admin/AdminOpenRouterManagement.vue') },
        // The platform's OAuth providers: the sign-in apps connectors use (ADM-1151).
        { path: 'oauth-providers', name: 'admin-oauth-providers', component: () => import('./views/admin/AdminOAuthProviders.vue') },
        { path: 'oauth-providers/new', name: 'admin-oauth-provider-new', component: OAuthProviderRegistration },
        // The model every agent runs on for each job unless its owner picks another (PLATFORM_MODEL_DEFAULTS_PLAN.md).
        { path: 'model-defaults', name: 'admin-model-defaults', component: () => import('./views/admin/AdminModelDefaults.vue') },
        // Ready-to-use models (SAM 3 ...): only the platform admin starts, stops and prices them; they run on RunPod or
        // on one of his own GPU machines until he stops them (backend FIND_OBJECTS_AND_OWN_CLASSES_PLAN.md section 10).
        { path: 'ready-models', name: 'admin-ready-models', component: () => import('./views/admin/AdminReadyModels.vue') },
        // Where the platform's own work runs (backend platform_work.py, ADM-1365): the platform machine and where images are built.
        { path: 'platform-work', name: 'admin-platform-work', component: () => import('./views/admin/AdminPlatformWork.vue') },
        // The prepaid wallet: markup and top-up limits, people's balances, pricing coverage, revenue.
        { path: 'billing', name: 'admin-billing', component: () => import('./views/admin/AdminBilling.vue') },
        // What AWS charged the AADML account and the ML account, by service and tag (backend billing/services/infra_cost.py).
        { path: 'infra-cost', name: 'admin-infra-cost', component: () => import('./views/admin/AdminInfraCost.vue') },
        { path: 'llm-context', name: 'admin-llm-context', component: LLMContextDashboard },
        { path: 'conversation-steps', name: 'admin-conversation-steps', component: () => import('./views/admin/AdminConversationSteps.vue') },
        { path: 'training-data', name: 'admin-training-data', component: () => import('./views/TrainingDataPage.vue') },
        { path: 'crawler-export', name: 'admin-crawler-export', component: CrawlerExportAPI },
        { path: 'partner-keys', name: 'admin-partner-keys', component: () => import('./views/admin/AdminPartnerKeys.vue') },
        { path: 'partner-keys/guide', name: 'admin-partner-guide', component: () => import('./views/admin/AdminPartnerGuide.vue') },
        { path: 'api-reference', name: 'admin-api-reference', component: () => import('./views/admin/AdminApiReference.vue') },
        { path: 'help-analytics', name: 'admin-help-analytics', component: () => import('./views/admin/AdminHelpAnalytics.vue') },
        // Unified Help Center CMS hub (Content · Guided Tours · API Reference as tabs).
        { path: 'help-center', name: 'admin-help-center', component: () => import('./views/admin/AdminHelpCms.vue') },
        // Individual routes kept for deep links; the hub renders the same components as tabs.
        { path: 'help-content', name: 'admin-help-content', component: () => import('./views/admin/AdminHelpContent.vue') },
        { path: 'guided-tours', name: 'admin-guided-tours', component: () => import('./views/admin/AdminGuidedTours.vue') },
        { path: 'builtin-agents', name: 'admin-builtin-agents', component: () => import('./views/admin/AdminBuiltinAgents.vue') },
        { path: 'builtin-skills', name: 'admin-builtin-skills', component: () => import('./views/admin/AdminBuiltinSkills.vue') },
        // AADML's plugin blocklist (backend ADM-1429, code_api/plugin_blocklist.py): every AADML Code reads it hourly.
        { path: 'plugin-blocklist', name: 'admin-plugin-blocklist', component: () => import('./views/admin/AdminPluginBlocklist.vue') },
        { path: 'issues', name: 'admin-issues', component: () => import('./views/admin/AdminIssues.vue') },
        // Video Studio community templates hidden after reports: restore or remove (platform administrators).
        { path: 'community-reviews', name: 'admin-community-reviews', component: () => import('./views/admin/AdminCommunityReviews.vue') },
        // Agent builder inside the ADMIN shell. Same AgentEditor component as /dashboard (ONE editor,
        // no fork) — admins editing a system/built-in agent stay on the admin side instead of being
        // bounced into the user dashboard. AgentEditor derives its breadcrumb/redirect base from the
        // active route, so both mounts navigate within their own shell. AdminShell keys a page on its
        // path, so the editor's ?step= changes never rebuild it (and lose unsaved edits).
        { path: 'agents/new', name: 'admin-agent-new', component: AgentEditor },
        { path: 'agents/:id/editor', name: 'admin-agent-editor', component: AgentEditor },
        // An agent's own pages, reached from links inside the editor's steps. Same views as /dashboard,
        // so an admin working on a built-in agent is not sent out of the admin shell to see them.
        { path: 'agents/:id/guardrails', name: 'admin-agent-guardrails', component: AgentApprovalsPage },
        { path: 'agents/:id/monitor', name: 'admin-agent-monitor', component: AgentMonitor },
        // The shared Platform Super Agent overview — the SAME view as /dashboard/super-agent, surfaced
        // in the admin shell (the super agent is admin-configured; users just chat with it).
        { path: 'super-agent', name: 'admin-super-agent', component: SuperAgentView },
        // Phase 0 observability — trace waterfall (runs → spans/ledger/receipts) + eval snapshot.
        { path: 'trace-waterfall', name: 'admin-trace-waterfall', component: () => import('./views/admin/AdminTraceWaterfall.vue') },
        { path: 'eval-snapshot', name: 'admin-eval-snapshot', component: () => import('./views/admin/AdminEvalSnapshot.vue') },
        // Continuous learning: what the platform learned per run, the Memory v3 ledger, instincts,
        // spend — plus the admin-owned cadence for the learning sweep (live, no redeploy).
        { path: 'learning', name: 'admin-learning-monitor', component: () => import('./views/admin/AdminLearningMonitor.vue') },
        // Phase 5/7 ops dashboards — cost per org, speed & cache, registry governance.
        { path: 'cost', name: 'admin-cost-dashboard', component: () => import('./views/admin/AdminCostDashboard.vue') },
        { path: 'speed-cache', name: 'admin-speed-cache', component: () => import('./views/admin/AdminSpeedCache.vue') },
        { path: 'registry-governance', name: 'admin-registry-governance', component: () => import('./views/admin/AdminRegistryGovernance.vue') },
        // Phase 1 follow-up — capability graph curation (lifecycle, aliases, edges, seed-from-tools).
        { path: 'capability-graph', name: 'admin-capability-graph', component: () => import('./views/admin/AdminCapabilityGraph.vue') },
        // Runtime metrics + scale proofs (backpressure, circuit breakers, thread-pool saturation).
        { path: 'runtime-metrics', name: 'admin-runtime-metrics', component: () => import('./views/admin/AdminRuntimeMetrics.vue') },
      ],
    },
    // ── Phase 5: legacy top-level authed paths now REDIRECT into the single shell.
    //    Names are kept so name-based navigation keeps working; bookmarks/deep links too.
    { path: '/systems/:id', redirect: '/dashboard/lets-code' },
    { path: '/systems/:systemId/repositories/:repoId', redirect: '/dashboard/lets-code' },
    { path: '/ai-dashboard', name: 'ai-dashboard', redirect: '/dashboard/activity' },
    { path: '/tools', name: 'tools', redirect: '/dashboard' },
    { path: '/services', name: 'services', redirect: '/dashboard/services' },
    { path: '/mcp', name: 'mcp-servers', redirect: '/dashboard/mcp' },
    { path: '/agents', name: 'agent-library', redirect: '/dashboard/agents' },
    { path: '/agents/:id', name: 'agent-playground', redirect: to => `/dashboard/agents/${to.params.id}/editor` },
    { path: '/services/register', name: 'service-registration-v2', redirect: '/dashboard/services/register' },
    { path: '/services/wizard', name: 'service-wizard', redirect: '/dashboard/services/wizard' },
    { path: '/services/drafts', name: 'service-drafts', redirect: '/dashboard/services/drafts' },
    { path: '/workspaces', name: 'workspace-hub', redirect: '/dashboard/organization/workspaces' },
    { path: '/org/:orgSlug/settings/:tab?', name: 'org-settings', redirect: to => legacyOrgSettingsTarget(to.params.orgSlug, to.params.tab) },
    { path: '/workspace/:wsId/:tab?', name: 'workspace-dashboard', redirect: to => legacyWorkspaceTarget(to.params.wsId, to.params.tab) },
    { path: '/connections', name: 'connections', redirect: '/dashboard/connectors' },
    { path: '/docs/connections', name: 'connection-docs', redirect: '/dashboard/connectors' },
    { path: '/integration-guide/:agentId?', name: 'integration-guide', redirect: to => ({ path: to.params.agentId ? `/dashboard/integrations/agents/${to.params.agentId}` : '/dashboard/integrations', query: to.query }) },
    {
      path: '/invite/accept/:token',
      name: 'invite-accept',
      component: InviteAccept,
      meta: { requiresAuth: false, public: true }
    },
    // Any other address no route matches (it rendered a blank page, 2026-11-30). Matched last by the router.
    { path: '/:pathMatch(.*)*', name: 'not-found', component: NotFound, meta: { requiresAuth: false, public: true } }
  ]
})

// ── Route guards: CACHE-FIRST OPTIMISTIC auth ────────────────────────────────────────────────────
// The old guard awaited /auth/check before EVERY authed navigation. During that await nothing on
// screen changes (the <Suspense> skeletons only render once route resolution starts, which is AFTER
// the guard) — the "click does nothing for seconds" hang. Best-practice replacement:
//   • Block on the network exactly ONCE per app load (auth snapshot unknown).
//   • Every later navigation passes immediately from the in-memory snapshot and revalidates in the
//     BACKGROUND (fire-and-forget — the api layer's 60s cache + in-flight dedup make it ~free).
//   • Security is not the guard's job: the backend enforces auth/IsAdminUser on every API call, and
//     the api.js 401 interceptor bounces a dead session to /login no matter what page is showing.
let _auth = null   // { authenticated: bool, isStaff: bool } — populated by the first real check

function _snapshotFrom(response) {
  _auth = {
    authenticated: !!response?.data?.authenticated,
    isStaff: !!response?.data?.user?.is_staff,
  }
  try {
    if (_auth.authenticated) localStorage.setItem(SIGNED_IN_HINT_KEY, '1')
    else localStorage.removeItem(SIGNED_IN_HINT_KEY)
  } catch { /* storage off: prerendered pages simply show */ }
  return _auth
}

router.beforeEach(async (to, from, next) => {
  // Training Data is its own page (training-data/index.html), not a route of this app. Anything that pushes its
  // path here hands it to the browser, which loads that page; the router would otherwise render the dashboard.
  if (to.path === '/dashboard/training-data' || to.path.startsWith('/dashboard/training-data/')) {
    window.location.assign(to.fullPath)
    return next(false)
  }

  // Progress bar + perf mark for every navigation (the bar only shows past its 120ms delay,
  // so cached/instant navigations never flash it).
  startNavProgress()
  if (typeof performance !== 'undefined' && performance.mark) performance.mark('nav:start')

  // Start downloading the page's code NOW, alongside the auth check below. The router asks for a lazy route
  // component only after every beforeEach guard has finished, so on a first load the page's code waited for
  // /auth/check: two round trips in a row, each long for a person far from the server. The router then reuses
  // the module the browser already has.
  prefetchRoute(router, to)

  // For routes that don't require auth, allow access immediately
  if (!to.meta.requiresAuth) {
    // Already-authenticated users shouldn't see the marketing landing page or the
    // login page — send them straight into the app.
    if (redirectsSignedIn(to)) {
      if (_auth) {
        if (_auth.authenticated) return next('/dashboard')
        return next()
      }
      try {
        const response = await api.checkAuth()
        if (_snapshotFrom(response).authenticated) {
          return next('/dashboard')
        }
      } catch (error) {
        // Not authenticated, allow access to the public/login page
      }
    }
    return next()
  }

  // ── Fast path: snapshot known-AUTHENTICATED → navigate NOW, revalidate in background ──
  // A NEGATIVE snapshot deliberately falls through to the server check below instead of bouncing:
  // after an in-SPA login (router.push, no reload) the stale negative would otherwise loop the user
  // straight back to /login. The login POST cleared the auth cache, so the check is a real one.
  if (_auth && _auth.authenticated) {
    if (to.meta.requiresAdmin && !_auth.isStaff) {
      console.warn('Admin route blocked for non-staff user:', to.path)
      return next('/dashboard/chat/new')
    }
    // Fire-and-forget revalidation. Served from the 60s api cache most of the time; when it does hit
    // the network and the session is gone, redirect from here (the 401 interceptor covers API 401s,
    // but /auth/check answers {authenticated:false} with HTTP 200, so handle that shape too).
    api.checkAuth().then((response) => {
      if (!_snapshotFrom(response).authenticated) {
        localStorage.clear()
        sessionStorage.clear()
        router.push('/login')
      } else if (to.meta.requiresAdmin && !_auth.isStaff) {
        router.push('/dashboard/chat/new')
      }
    }).catch(() => { /* network blip — keep the session; the 401 interceptor handles real rejections */ })
    return next()
  }

  // ── Slow path (once per app load): auth unknown → verify with the server before entering ──
  try {
    const response = await api.checkAuth()
    if (_snapshotFrom(response).authenticated) {
      // Admin-only routes (e.g. Model Pricing) additionally require is_staff.
      // Backend already enforces IsAdminUser; this blocks direct-URL access for UX/security.
      if (to.meta.requiresAdmin && !_auth.isStaff) {
        console.warn('Admin route blocked for non-staff user:', to.path)
        return next('/dashboard/chat/new')
      }
      // User is authenticated, allow access
      next()
    } else {
      // Server explicitly says not authenticated. Carry the destination so a deep link — a secure entry
      // link an agent handed the person, a shared page — opens after sign-in instead of being lost.
      localStorage.clear()
      sessionStorage.clear()
      next({ path: '/login', query: { next: to.fullPath } })
    }
  } catch (error) {
    // Distinguish between auth failures and network errors
    const status = error?.response?.status
    if (status === 401 || status === 403) {
      // Explicit auth rejection — clear state and redirect
      console.warn('Authentication rejected (HTTP', status, ')')
      _auth = { authenticated: false, isStaff: false }
      localStorage.clear()
      sessionStorage.clear()
      next({ path: '/login', query: { next: to.fullPath } })
    } else {
      // Network error, server restart, timeout, etc.
      // Don't nuke the session — allow through and let the page try (snapshot stays unknown so the
      // next navigation re-checks).
      console.warn('Auth check failed (network/server error), allowing through:', error?.message)
      next()
    }
  }
})

// A link that names its workspace (`?ws=<id>`: an e-mail, a notification, a copied URL) opens in that workspace when
// the person can open it, and says so when they cannot (ADM-1418, useWorkspace.js adoptLinkWorkspace). After the
// sign-in guard above, so it runs only for a signed-in person on a signed-in route; on load and on every route change.
router.beforeEach((to) => {
  if (to.query?.ws === undefined || !to.meta?.requiresAuth || !_auth?.authenticated) return undefined
  return useWorkspace().adoptLinkWorkspace(to)
})

// First-party analytics: record a pageview on public/marketing routes only
// (no-op until the user grants cookie consent; never fires under Do-Not-Track).
router.afterEach((to) => {
  // Navigation finished (route component resolved) — complete the progress bar + measure.
  doneNavProgress()
  // index.html paints a Studio page dark before the app loads (ISSUE-3); anywhere else (a redirect to sign in, the
  // main dashboard) takes the app's own background back.
  if (typeof document !== 'undefined' && !isStudioPath(to.path)) document.documentElement.classList.remove('vs-boot')
  if (typeof performance !== 'undefined' && performance.mark) {
    performance.mark('nav:end')
    try { performance.measure('nav', 'nav:start', 'nav:end') } catch { /* no matching start */ }
  }
  if (to.meta?.public && !to.path.startsWith('/a/') && !to.path.startsWith('/embed/')) {
    // Loaded when first needed, not with the page (the first-load JS budget, 2026-12-08).
    import('./composables/useAnalytics').then((m) => m.trackPageview(to)).catch(() => {})
  }
})

// A failed/aborted navigation must never leave the bar spinning.
router.onError(() => doneNavProgress())
// A route chunk that no longer exists (deploy while the tab was open) reloads the target page once.
installChunkReload(router)

// Create app. A prerendered page (scripts/prerender.mjs) is hydrated: the app adopts the markup already on screen
// instead of replacing it with an identical tree, so the browser has nothing to paint again once the code has run
// (that repaint was the page's Largest Contentful Paint on a slow phone, ADM-1079).
const appRoot = document.getElementById('app')
const prerendered = appRoot.hasAttribute('data-prerendered')
const app = prerendered ? createSSRApp(App) : createApp(App)

// State management (Pinia) — required by the v2 app shell
app.use(createPinia())

// v-reveal — scroll-reveal directive (Vibrant Light Mesh power-up)
app.directive('reveal', reveal)

// Global toast notifications (replaces native browser alert popups everywhere)
app.use(Toast, TOAST_OPTIONS)

// Route ALL native alert() calls app-wide to custom toasts — no browser popups anywhere.
const _toast = useToast()
const _origAlert = window.alert.bind(window)
window.alert = (msg) => {
  try {
    const text = String(msg == null ? '' : msg)
    if (/(fail|error|invalid|denied|unable|could ?n.?t|wrong|exceed|missing|not found)/i.test(text)) {
      _toast.error(text, { timeout: 6000 })
    } else if (/(success|saved|created|updated|deleted|done|copied|added)/i.test(text)) {
      _toast.success(text)
    } else {
      _toast.info(text)
    }
  } catch (e) {
    _origAlert(msg)
  }
}

// Global notify() helper now uses toasts.
app.provide('notify', (message, type = 'info') => {
  const fn = _toast[type] || _toast.info
  fn(String(message))
})

app.use(router)

// The web app reports its own crashes (ADM-1575): Vue's errorHandler, window 'error' and 'unhandledrejection' post to
// /api/issues/client-errors/ with the route PATTERN only, while signed in. No app version is built into the bundle,
// so none is sent.
installCrashReporter(app, { router, isSignedIn: () => _auth?.authenticated === true,
  appVersion: import.meta.env.VITE_APP_VERSION || '' })   // the image's commit id, set at build (Dockerfile)

// A prerendered page is already on screen. The app takes it over once the route has resolved, auth check and page
// code included, so it hydrates the page it renders: mounting at once would clear it to an empty page until then.
// When the route ended elsewhere (a signed-in visitor sent on to /dashboard) the markup is another page's: it is
// emptied and the app mounts afresh. Elements already on screen stay shown instead of starting their scroll-reveal
// from hidden, and what the visitor typed meanwhile is kept.
const prerenderedPage = router.resolve(location.pathname).name
if (prerendered) {
  router.isReady().catch(() => { /* a failed first navigation still gets the app */ }).then(() => {
    try {
      if (router.currentRoute.value.name !== prerenderedPage) appRoot.replaceChildren()
      keepOnScreenShown(() => takeOverPrerendered(appRoot, () => app.mount(appRoot)))
    } finally {
      // Also when the mount throws: a page hidden for a signed-in visitor must not stay hidden.
      appRoot.removeAttribute('data-prerendered')
    }
  })
} else {
  app.mount(appRoot)
}

// The brand logos (`logos:*`, ~55 kB gzipped, the largest file of a first load) are their own chunk, registered
// once the browser is idle after the first render, so they do not compete with the first page's own code on a slow
// link. A file that names a bundled logo imports this chunk itself, so it never waits for the idle load.
const _loadLogos = () => import('virtual:icon-subset-logos').catch(() => { /* a stored logo still draws from /api/iconify */ })
if (typeof requestIdleCallback === 'function') requestIdleCallback(_loadLogos, { timeout: 3000 })
else setTimeout(_loadLogos, 1000)

// Real-user page-speed numbers (services/rum.js). Loaded once the browser is idle after the first render,
// so web-vitals is never part of the entry bundle or the first paint.
const _startRum = () => {
  import('./services/rum')
    // TTFB (and sometimes FCP) is final before the first navigation has settled, when the current route has
    // no name yet and the report said "unknown": resolve the name from the URL itself in that case.
    .then(({ startRum }) => startRum(() => router.currentRoute.value.name
      || router.resolve(location.pathname + location.search).name))
    .catch(() => { /* page-speed reporting must never break the app */ })
}
if (typeof requestIdleCallback === 'function') requestIdleCallback(_startRum, { timeout: 5000 })
else setTimeout(_startRum, 2000)
