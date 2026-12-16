<template>
  <div data-tour="connectors" class="connectors-container px-6 py-7 lg:px-8" :class="{ 'connectors-compact': compact }">
    <div class="mx-auto max-w-[1660px]">
      <!-- Header -->
      <div v-if="!compact" class="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 class="font-display text-[29px] font-bold leading-tight tracking-tight text-ink">
            Connectors
          </h1>
          <p class="mt-1.5 text-sm sm:text-base text-ink-soft">
            One home for tools, services &amp; MCP — connect with your account, scope globally or per agent.
          </p>
        </div>
        <button class="help-top-btn">
          <svg fill="none" viewBox="0 0 24 24" stroke="currentColor"><circle cx="12" cy="12" r="9" stroke-width="2" /><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9.75 9.75a2.25 2.25 0 114.08 1.3c-.85.7-1.58 1.18-1.58 2.45M12 17h.01" /></svg>
          How connectors work
        </button>
      </div>

      <p v-if="compact" class="compact-intro">Manage the tools and services your agents can access.</p>
      <!-- Toolbar: scope · summary · add connector -->
      <div class="conn-toolbar">
        <div class="scope-box">
          <span class="scope-label">Scope</span>
          <div class="scope-field">
            <svg class="ic" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3.6 9h16.8M3.6 15h16.8M12 3a15 15 0 010 18M12 3a15 15 0 000 18"/><circle cx="12" cy="12" r="9"/></svg>
            <select v-model="scope">
              <option value="global">Global — all your agents</option>
              <optgroup v-if="agents.length" label="Specific agent">
                <option v-for="a in agents" :key="a.id" :value="`agent:${a.id}`">{{ a.name }}</option>
              </optgroup>
            </select>
          </div>
          <span class="scope-hint">{{ scope === 'global' ? 'Available to every agent you own' : 'Only this agent' }}</span>
        </div>
        <div class="toolbar-right">
          <div class="stat-chips">
            <span class="stat-chip"><b class="ok">{{ connected.length }}</b> connected</span>
            <span class="stat-chip"><b>{{ notConnected.length }}</b> available</span>
            <span class="stat-chip"><b>{{ mcpCount }}</b> MCP</span>
            <span class="stat-chip"><b>{{ customCount }}</b> custom</span>
          </div>
          <button class="skills-btn" @click="openSkills" title="Reusable playbooks you assign to agents">
            <svg fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" /></svg>
            Skills
          </button>
          <div class="add-wrap">
            <button class="add-btn" @click="addMenuOpen = !addMenuOpen">
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M12 4v16m8-8H4"></path></svg>
              Add connector
            </button>
            <template v-if="addMenuOpen">
              <div class="fixed inset-0 z-10" @click="addMenuOpen = false"></div>
              <div class="add-menu">
                <button @click="openCustomMcp" class="add-menu-item">
                  <span class="add-menu-title">Custom MCP</span>
                  <span class="add-menu-sub">{{ isPlatformAdmin ? 'stdio · http · sse server' : 'http · sse server' }}</span>
                </button>
                <button @click="openRegisterService" class="add-menu-item">
                  <span class="add-menu-title">Register service</span>
                  <span class="add-menu-sub">From OpenAPI / Postman spec</span>
                </button>
                <button v-if="isPlatformAdmin" @click="openOAuthProvider" class="add-menu-item">
                  <span class="add-menu-title">Register OAuth Provider</span>
                  <span class="add-menu-sub">OAuth client and scopes flow</span>
                </button>
                <button @click="openDrafts" class="add-menu-item">
                  <span class="add-menu-title">Service drafts</span>
                  <span class="add-menu-sub">Resume or delete drafts</span>
                </button>
                <button @click="openBrowse" class="add-menu-item">
                  <span class="add-menu-title">Browse</span>
                  <span class="add-menu-sub">Integration directory</span>
                </button>
              </div>
            </template>
          </div>
        </div>
      </div>

      <!-- Filter tab strip + category/type dropdowns + search -->
      <ConnectorTabs v-if="!compact || !selected"
        v-model:active="activeTab"
        v-model:category="filterCategory"
        v-model:typeFilter="filterType"
        v-model:query="searchQuery"
        :tabs="tabDefs"
      />

      <!-- 3-pane: connector list · detail · getting started -->
      <div class="conn-grid">
        <!-- ── Connector list ── -->
        <section v-show="!compact || !selected" class="pane list-pane">
          <PageLoader v-if="loading" label="Loading connectors…" />
          <div v-else-if="error" class="pane-state err">{{ error }}</div>

          <template v-else>
            <p v-if="hasActiveFilters && !filteredConnectors.length" class="group-empty">
              No connectors match the current filters.
            </p>

            <!-- Connected -->
            <div v-if="!hasActiveFilters || filteredConnected.length" class="group-block">
              <div class="group-head">Connected <span>{{ filteredConnected.length }}</span></div>
              <p v-if="!filteredConnected.length" class="group-empty">Nothing connected in this scope yet.</p>
              <button v-for="c in filteredConnected" :key="c.kind + c.id" @click="select(c)" :class="['conn-row', { active: isActive(c) }]">
                <span class="connector-icon" :class="iconTint(c)"><Icon v-if="isIconify(c)" :icon="c.icon" class="w-5 h-5" /><template v-else>{{ iconFor(c) }}</template></span>
                <span class="row-text">
                  <span class="row-name">{{ c.name }}</span>
                  <span class="row-sub">{{ kindLabel(c) }} · {{ c.tool_count_total }} tool{{ c.tool_count_total === 1 ? '' : 's' }}</span>
                </span>
                <!-- ADM-1573: the last real call through this connection failed (its reason and time on hover). -->
                <span v-if="lastCallFailure(c)" class="status-pill warn" :title="callFailureText(c)" data-test="conn-call-failed">Last call failed</span>
                <span class="row-action">Manage <svg fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="m6 9 6 6 6-6" /></svg></span>
              </button>
            </div>

            <!-- Not connected -->
            <div v-if="!hasActiveFilters || filteredNotConnected.length" class="group-block">
              <div class="group-head">Available <span>{{ filteredNotConnected.length }}</span></div>
              <p v-if="!filteredNotConnected.length" class="group-empty">Everything available is connected.</p>
              <button v-for="c in filteredNotConnected" :key="c.kind + c.id" @click="select(c)" :class="['conn-row', { active: isActive(c) }]">
                <span class="connector-icon" :class="iconTint(c)"><Icon v-if="isIconify(c)" :icon="c.icon" class="w-5 h-5" /><template v-else>{{ iconFor(c) }}</template></span>
                <span class="row-text">
                  <span class="row-name">{{ c.name }}</span>
                  <span class="row-sub">{{ kindLabel(c) }} · {{ authLabel(c) }}</span>
                </span>
                <span class="connect-action" @click.stop="handleConnect(c)">Connect</span>
              </button>
            </div>
          </template>
        </section>

        <!-- ── Right: detail panel ── -->
        <section v-show="!compact || selected" class="pane detail-pane">
          <button v-if="compact && selected" class="compact-back" type="button" @click="selected = null">&larr; All connectors</button>
          <div v-if="!selected" class="detail-empty">
            <div class="de-orb">
              <svg fill="none" viewBox="0 0 24 24" stroke="#fff"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1"></path></svg>
            </div>
            <p class="de-title">No connector selected</p>
            <p class="de-sub">Choose a connector from the list to view details, configure settings, and assign it to agents.</p>
            <div class="de-notes">
              <p><svg fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4M12 3l7 4v5c0 5-3.5 8-7 9-3.5-1-7-4-7-9V7l7-4z" /></svg> Use connectors to securely access external tools and data.</p>
              <p><svg fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4M12 3l7 4v5c0 5-3.5 8-7 9-3.5-1-7-4-7-9V7l7-4z" /></svg> Scope determines whether a connector is available globally or only to specific agents.</p>
            </div>
          </div>

          <div v-else>
            <div class="flex items-start justify-between gap-3">
              <div class="flex items-center gap-3 min-w-0">
                <span class="w-11 h-11 rounded-xl bg-slate-50 border border-slate-200/60 flex items-center justify-center text-xl shrink-0"><Icon v-if="isIconify(selected)" :icon="selected.icon" class="w-6 h-6" /><template v-else>{{ iconFor(selected) }}</template></span>
                <div class="min-w-0">
                  <h2 class="text-lg font-bold text-ink truncate">{{ selected.name }}</h2>
                  <p class="text-[12px] text-ink-faint">
                    {{ kindLabel(selected) }} ·
                    <span :class="selected.connected ? 'text-emerald-600' : 'text-slate-400'">
                      {{ selected.connected ? 'Connected' : 'Not connected' }}
                    </span>
                    · {{ authLabel(selected) }}
                  </p>
                  <p v-if="lastCallFailure(selected)" class="call-failed-note" role="status" data-test="conn-call-failed-detail">
                    <span class="status-pill warn">Last call failed</span>
                    <span>{{ callFailureText(selected) }}</span>
                  </p>
                </div>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <!-- Built-in services are managed through the connector catalog. -->
                <button
                  v-if="selected.is_builtin"
                  @click="showHub = true"
                  class="px-3.5 py-2 rounded-xl text-[13px] font-semibold text-violet-700 bg-violet-50 border border-violet-200 hover:bg-violet-100"
                >
                  {{ selected.connected ? 'Manage connector' : 'Browse catalog' }}
                </button>
                <!-- OAuth: connect with your account / disconnect.
                     `provider_slug` exists only for connectors linked to a legacy shared
                     OAuthProvider row. A service registered through the wizard carries its own
                     inline OAuth2 client and has none, so this branch was skipped for exactly the
                     services it is meant to serve: the panel fell through to "Manage credentials"
                     (a generic global credential list) and offered NO Disconnect at all, while the
                     list row's Connect pill routed correctly. Two buttons for one connector, one of
                     them wrong. `auth_type` is the raw declared value and is carried in the payload
                     for precisely this decision. -->
                <template v-else-if="isOAuthConnector(selected)">
                  <button
                    v-if="!selected.connected"
                    @click="handleConnect(selected)"
                    :disabled="actionLoading"
                    class="px-3.5 py-2 rounded-xl text-[13px] font-semibold text-white bg-g-brand shadow-glow-v disabled:opacity-60 hover:opacity-95"
                  >
                    {{ actionLoading ? 'Connecting…' : 'Connect with your account' }}
                  </button>
                  <button
                    v-else
                    @click="handleDisconnect(selected)"
                    :disabled="actionLoading"
                    class="px-3.5 py-2 rounded-xl text-[13px] font-semibold text-red-600 bg-red-50 border border-red-200 disabled:opacity-60 hover:bg-red-100"
                  >
                    {{ actionLoading ? 'Working…' : 'Disconnect' }}
                  </button>
                </template>
                <!-- No-auth connectors -->
                <span v-else-if="selected.auth_kind === 'none'" class="text-[12px] text-ink-faint">
                  No connection required
                </span>
                <!-- Credential-backed (API key services, MCP env) -->
                <template v-else>
                  <button
                    @click="handleConnect(selected)"
                    class="px-3.5 py-2 rounded-xl text-[13px] font-semibold text-violet-700 bg-violet-50 border border-violet-200 hover:bg-violet-100"
                  >
                    {{ selected.kind === 'mcp' ? 'Manage server' : 'Manage credentials' }}
                  </button>
                  <button
                    v-if="selected.kind === 'mcp'"
                    @click="handleRemoveMcp(selected)"
                    :disabled="actionLoading"
                    class="px-3.5 py-2 rounded-xl text-[13px] font-semibold text-red-600 bg-red-50 border border-red-200 disabled:opacity-60 hover:bg-red-100"
                  >
                    {{ actionLoading ? 'Working…' : 'Remove' }}
                  </button>
                </template>
                <!-- Full service management (edit actions, test, share, activate, delete).
                     A BUILT-IN service belongs to the platform, not to the viewer: a regular user
                     connects it like GitHub or Slack and must not be offered edit/activate/DELETE on
                     something every other user depends on. Own (non-built-in) services are
                     unaffected. Shown beside "Browse catalog" for admins. -->
                <button
                  v-if="selected.kind === 'service' && (!selected.is_builtin || isPlatformAdmin)"
                  @click="openServiceManage(selected)"
                  class="px-3.5 py-2 rounded-xl text-[13px] font-semibold text-ink-soft bg-slate-100 border border-slate-200 hover:bg-slate-200"
                >
                  Manage service
                </button>
              </div>
            </div>

            <p v-if="selected.description" class="mt-4 text-[13px] text-ink-soft leading-relaxed">{{ selected.description }}</p>

            <!-- Tool permissions (P3) -->
            <div class="mt-6">
              <div class="flex items-center justify-between">
                <span class="text-[13px] font-bold text-ink">Tool permissions</span>
                <span class="text-[11px] text-ink-faint">{{ scope === 'global' ? 'Global' : (scopeAgent?.name || 'Agent') }} scope</span>
              </div>

              <div v-if="toolsLoading" class="py-6 text-center text-[12px] text-ink-faint">Loading tools…</div>
              <p v-else-if="!toolGroups.readonly.length && !toolGroups.write.length" class="py-6 text-center text-[12px] text-ink-faint">
                No tools discovered for this connector{{ selected.kind === 'mcp' ? ' — refresh it on the MCP page.' : '.' }}
              </p>

              <template v-else>
                <div class="tool-scroll vm-scroll">
                <!-- Read-only group -->
                <div v-if="toolGroups.readonly.length" class="mt-3">
                  <div class="flex items-center gap-2 px-1 mb-1.5">
                    <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                    <span class="text-[12px] font-bold text-ink">Read-only tools</span>
                    <span class="text-[11px] text-slate-400">{{ toolGroups.readonly.length }}</span>
                  </div>
                  <div
                    v-for="t in toolGroups.readonly"
                    :key="'ro-' + t.name"
                    class="flex items-center justify-between gap-3 px-3 py-2 rounded-lg hover:bg-slate-50"
                  >
                    <span class="min-w-0 flex-1">
                      <span class="flex items-center gap-1.5 min-w-0">
                        <span class="text-[12px] font-semibold text-ink truncate" :title="t.name">{{ t.name }}</span>
                        <span v-if="t.approval_policy && t.approval_policy !== 'none'" :class="['approval-badge', 'ap-' + t.approval_policy]">{{ approvalLabel(t.approval_policy) }}</span>
                      </span>
                      <span v-if="t.locked" class="text-[10px] text-amber-600">Locked by global policy</span>
                    </span>
                    <span class="perm-toggle">
                      <button v-for="opt in PERM_OPTS" :key="opt" :disabled="t.locked || savingTool === t.name"
                        @click="setPermission(t, opt)"
                        :class="['perm-btn', t.permission === opt ? ('perm-' + opt) : 'perm-off']">{{ opt }}</button>
                    </span>
                  </div>
                </div>

                <!-- Write/delete group -->
                <div v-if="toolGroups.write.length" class="mt-3">
                  <div class="flex items-center gap-2 px-1 mb-1.5">
                    <span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                    <span class="text-[12px] font-bold text-ink">Write / delete tools</span>
                    <span class="text-[11px] text-slate-400">{{ toolGroups.write.length }}</span>
                  </div>
                  <div
                    v-for="t in toolGroups.write"
                    :key="'wr-' + t.name"
                    class="flex items-center justify-between gap-3 px-3 py-2 rounded-lg hover:bg-slate-50"
                  >
                    <span class="min-w-0 flex-1">
                      <span class="flex items-center gap-1.5 min-w-0">
                        <span class="text-[12px] font-semibold text-ink truncate" :title="t.name">{{ t.name }}</span>
                        <span v-if="t.approval_policy && t.approval_policy !== 'none'" :class="['approval-badge', 'ap-' + t.approval_policy]">{{ approvalLabel(t.approval_policy) }}</span>
                      </span>
                      <span v-if="t.locked" class="text-[10px] text-amber-600">Locked by global policy</span>
                    </span>
                    <span class="perm-toggle">
                      <button v-for="opt in PERM_OPTS" :key="opt" :disabled="t.locked || savingTool === t.name"
                        @click="setPermission(t, opt)"
                        :class="['perm-btn', t.permission === opt ? ('perm-' + opt) : 'perm-off']">{{ opt }}</button>
                    </span>
                  </div>
                </div>
                </div>

                <p class="mt-3 text-[11px] text-ink-faint">
                  <strong>Allow</strong> runs automatically · <strong>Deny</strong> blocks the tool.
                  <span class="text-slate-400">“Ask” (human approval) is reserved — wiring lands in a later phase.</span>
                </p>
              </template>
            </div>
          </div>
        </section>

        <!-- ── Right: Getting started (static) ── -->
        <ConnectorGettingStartedSidebar v-if="!compact" class="getting-started-pane" @browse="openBrowse" />
      </div>

      <!-- ── Databases (ADM-1363): the connections workflow Data steps use ── -->
      <DatabaseConnectionsSection />

      <!-- ── Execution sandboxes (Workspace, distinct section) ── -->
      <details v-if="compact" class="compact-help"><summary>How connectors work</summary><ConnectorGettingStartedSidebar @browse="openBrowse" /></details>
      <section class="sandboxes">
        <div class="flex items-center justify-between mb-4">
          <div class="flex items-center gap-3">
            <span class="w-10 h-10 rounded-xl bg-g-teal flex items-center justify-center shrink-0 shadow-glow-v">
              <svg class="w-[18px] h-[18px] text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 17v-2m3 2v-4m3 4v-6M5 21h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v14a2 2 0 002 2z"></path></svg>
            </span>
            <div>
              <h2 class="font-display text-[16px] font-bold text-ink leading-tight">Execution sandboxes</h2>
              <p class="text-[12px] text-ink-faint mt-0.5">The machines agents run tools on — a distinct section inside Connectors.</p>
            </div>
          </div>
          <div class="flex items-center gap-3 shrink-0">
            <button
              v-if="workspaces.length"
              type="button"
              class="view-all-link"
              @click="toggleAllSandboxes"
            >
              {{ showAllSandboxes ? 'Show fewer' : 'View all sandboxes' }}
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M9 5l7 7-7 7"></path></svg>
            </button>
            <button @click="openCreateWs" class="add-btn">
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M12 4v16m8-8H4"></path></svg>
              New sandbox
            </button>
          </div>
        </div>

        <div v-if="wsLoading" class="py-8 text-center text-[13px] text-ink-faint">Loading sandboxes…</div>
        <div v-else-if="!workspaces.length" class="rounded-xl border border-dashed border-slate-200 bg-slate-50/40 py-8 text-center">
          <p class="text-[13px] font-medium text-ink-soft">No execution sandboxes yet</p>
          <p class="text-[11px] text-ink-faint mt-0.5">A sandbox is a machine an agent runs its tools on.</p>
          <button @click="openCreateWs" class="mt-3 px-3.5 py-1.5 rounded-lg text-[12px] font-semibold text-violet-700 bg-violet-50 hover:bg-violet-100">Create your first sandbox</button>
        </div>
        <div v-else class="space-y-3">
          <button v-for="w in visibleWorkspaces" :key="w.id" @click="manageWs = w"
            class="group text-left rounded-xl border border-slate-200/70 bg-white px-4 py-3.5 flex items-center gap-3 hover:border-violet-300 hover:shadow-sm transition-all">
            <span class="w-10 h-10 rounded-xl bg-gradient-to-br from-slate-100 to-slate-50 border border-slate-200/60 flex items-center justify-center text-slate-500 shrink-0">
              <svg class="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"></path></svg>
            </span>
            <div class="min-w-0 flex-1">
              <div class="text-[13px] font-bold text-ink truncate">{{ w.name }}</div>
              <div class="text-[11px] text-ink-faint truncate">
                <span :class="w.status === 'connected' ? 'text-emerald-600 font-semibold' : 'text-slate-400'">{{ wsStatusLabel(w.status) }}</span>
                · {{ (w.assigned_agents?.length || 0) }} agent{{ (w.assigned_agents?.length || 0) === 1 ? '' : 's' }}
              </div>
            </div>
            <span class="text-[11px] font-semibold text-violet-700 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">Manage →</span>
          </button>
        </div>
      </section>
    </div>

    <Teleport :to="settingsDialogHost || 'body'" :disabled="!compact">
    <div v-if="!compact || overlayOpen" :role="compact ? 'dialog' : undefined" :aria-modal="compact ? 'true' : undefined" :aria-label="compact ? 'Connector setup' : undefined" :tabindex="compact ? -1 : undefined" :data-settings-owned-dialog="compact ? '' : undefined" @keydown="overlayKey">
    <!-- Credential slide-over (reuses the existing CredentialManager) -->
    <div
      v-if="credModalConnector"
      class="fixed inset-0 z-50 flex justify-end bg-black/30"
      @click.self="closeCredModal"
    >
      <div class="w-full max-w-xl h-full bg-white shadow-2xl flex flex-col">
        <div class="flex items-center justify-between px-4 py-3 border-b border-slate-200 shrink-0">
          <div class="text-[13px] font-bold text-ink truncate">
            {{ credModalConnector.vault ? 'Credential vault' : `${credModalConnector.name} · credentials` }}
            <span class="text-ink-faint font-medium">({{ scope === 'global' ? 'Global' : (scopeAgent?.name || 'Agent') }})</span>
          </div>
          <button @click="closeCredModal" class="text-slate-400 hover:text-slate-600 text-2xl leading-none">&times;</button>
        </div>
        <div class="flex-1 min-h-0 overflow-hidden">
          <CredentialManager :agentProfile="scopeAgent" :key="scopeAgent?.id || 'global'" />
        </div>
      </div>
    </div>

    <!-- Add / edit MCP server (reuses the existing MCPServerModal) — no redirect -->
    <MCPServerModal v-if="showMcpModal" :server="editMcpServer" @close="showMcpModal = false; editMcpServer = null" @saved="onMcpSaved" />

    <!-- Connector catalog directory (opened from + -> Browse) -->
    <IntegrationHubModal v-if="showHub" :connectors="connectors" :initial-view="hubView" @close="closeHub" @installed="loadConnectors" />

    <!-- Manage MCP server in-page (reuses MCPServerDetailModal) — no redirect to /dashboard/mcp -->
    <div v-if="mcpOpening && !mcpDetail" class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" role="dialog" aria-modal="true" :aria-label="`Loading ${mcpOpening.name || 'MCP server'}`" @click.self="cancelMcpOpening">
      <div class="w-full max-w-sm bg-white rounded-2xl shadow-2xl p-5 flex items-center justify-between gap-3">
        <div class="flex items-center gap-3 min-w-0" role="status" aria-live="polite">
          <Icon icon="lucide:loader-2" class="w-4 h-4 animate-spin text-violet-600 shrink-0" />
          <span class="text-[13px] font-semibold text-ink truncate">Loading {{ mcpOpening.name || 'MCP server' }}…</span>
        </div>
        <button @click="cancelMcpOpening" class="text-slate-400 hover:text-slate-600 text-2xl leading-none" aria-label="Close">&times;</button>
      </div>
    </div>
    <MCPServerDetailModal v-if="mcpDetail" :server="mcpDetail" @close="closeMcpDetail" @updated="openMcpManageRefresh" @edit="onMcpDetailEdit" />

    <!-- Secure entry: a secret an agent asked for, typed here and never passed through the agent (?secure_entry=<id>) -->
    <SecureEntryModal v-if="secureEntryId" :key="secureEntryId" :request-id="secureEntryId" @close="closeSecureEntry" @done="loadConnectors" @renewed="onSecureEntryRenewed" />

    <!-- Full service management in-page (edit actions, test, share, activate, delete) -->
    <ServiceDetailModal v-if="serviceManage" :service="serviceManage" @close="closeServiceManage" @updated="loadConnectors" />

    <!-- Register service / tool integration (legacy backend flow restored) -->
    <ServiceRegistrationModal
      v-if="showServiceReg"
      @close="showServiceReg = false"
      @registered="onServiceRegistered"
    />

    <!-- Service drafts (resume / delete incomplete registrations) -->
    <div v-if="showDrafts" class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" @click.self="showDrafts = false">
      <div class="w-full max-w-lg bg-white rounded-2xl shadow-2xl p-5">
        <div class="flex items-center justify-between mb-3">
          <h3 class="text-[15px] font-bold text-ink">Service drafts</h3>
          <button @click="showDrafts = false" class="text-slate-400 hover:text-slate-600 text-2xl leading-none">&times;</button>
        </div>
        <p v-if="draftsLoading" class="py-6 text-center text-[13px] text-ink-faint">Loading…</p>
        <p v-else-if="!drafts.length" class="py-6 text-center text-[13px] text-ink-faint">No drafts. Start a new registration with “Register service”.</p>
        <div v-else class="space-y-2 max-h-80 overflow-y-auto">
          <div v-for="d in drafts" :key="d.id" class="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2.5">
            <div class="min-w-0">
              <div class="text-[13px] font-semibold text-ink truncate">{{ d.name || 'Untitled draft' }}</div>
              <div class="text-[11px] text-ink-faint">Step {{ d.last_saved_step || 1 }} · draft</div>
            </div>
            <div class="flex items-center gap-3 shrink-0">
              <!-- Open = the full service manager (activate, edit, publish as built-in). A draft is hidden from the
                   connector list, so without this a service registered over MCP had no way in from the dashboard. -->
              <button @click="showDrafts = false; openServiceManage(d)" class="text-[12px] font-semibold text-violet-700 hover:underline">Open</button>
              <button @click="deleteDraft(d)" class="text-[12px] font-semibold text-red-600 hover:underline">Delete</button>
            </div>
          </div>
        </div>
        <p class="mt-3 text-[11px] text-ink-faint">Open a draft to review its actions, activate it or publish it. Drafts from the registration wizard auto-save — start “Register service” to continue the latest one.</p>
      </div>
    </div>

    <!-- Manage an execution sandbox in-page — no redirect to /dashboard/workspaces -->
    <WorkspaceManageModal v-if="manageWs" :workspace="manageWs" @close="manageWs = null" @changed="loadWorkspaces" />

    <!-- Create a sandbox -->
    <div v-if="showCreateWs" class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" @click.self="showCreateWs = false">
      <div class="w-full max-w-md bg-white rounded-2xl shadow-2xl p-5">
        <h3 class="text-[15px] font-bold text-ink">New execution sandbox</h3>
        <p class="text-[12px] text-ink-faint mt-1">A sandbox represents a machine an agent runs its tools on.</p>
        <input
          v-model="newWsName"
          @keydown.enter="createWs"
          placeholder="e.g. Production server, Dev machine"
          class="mt-3 w-full px-3 py-2.5 text-[13px] text-ink bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-violet-300"
          autofocus
        />
        <div class="mt-4 flex justify-end gap-2">
          <button @click="showCreateWs = false" class="px-3.5 py-2 rounded-lg text-[13px] font-semibold text-ink-soft bg-slate-100 hover:bg-slate-200">Cancel</button>
          <button @click="createWs" :disabled="!newWsName.trim() || creatingWs" class="px-3.5 py-2 rounded-lg text-[13px] font-semibold text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-50">
            {{ creatingWs ? 'Creating…' : 'Create' }}
          </button>
        </div>
      </div>
    </div>
    </div>
    </Teleport>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onUnmounted, inject } from 'vue'
import { useOAuthPopup } from '@/composables/useOAuthPopup'
import { useRequestScope, isAbortError } from '@/composables/useRequestScope'
import { useRoute, useRouter } from 'vue-router'
import { Icon } from '@iconify/vue'
import api from '../services/api'
import PageLoader from '../components/common/PageLoader.vue'
import { notify } from '@/composables/useNotify'
import { confirm } from '@/composables/useConfirm'
import { connectOAuth } from '@/composables/useOAuthConnect'
import CredentialManager from '../components/tools/CredentialManager.vue'
import MCPServerModal from '../components/mcp/MCPServerModal.vue'
import MCPServerDetailModal from '../components/mcp/MCPServerDetailModal.vue'
import ServiceDetailModal from '../components/services/ServiceDetailModal.vue'
import ServiceRegistrationModal from '../components/services/ServiceRegistrationModal.vue'
import WorkspaceManageModal from '../components/connectors/WorkspaceManageModal.vue'
import IntegrationHubModal from '../components/connectors/IntegrationHubModal.vue'
import ConnectorTabs from '../components/connectors/ConnectorTabs.vue'
import ConnectorGettingStartedSidebar from '../components/connectors/ConnectorGettingStartedSidebar.vue'
import SecureEntryModal from '../components/connectors/SecureEntryModal.vue'
import DatabaseConnectionsSection from '../components/connectors/DatabaseConnectionsSection.vue'
import { lastCallFailure } from '@/utils/mcpCallHealth'
import { useRelativeTime } from '@/composables/useRelativeTime'

const props = defineProps({ compact: { type: Boolean, default: false } })
const settingsDialogHost = inject('settingsDialogHost', null)
const overlayActive = inject('settingsOverlayActive', () => {})
const route = useRoute()
const router = useRouter()

const loading = ref(true)
const error = ref('')
const connectors = ref([])
const agents = ref([])
const scope = ref('global')
const selected = ref(null)

const workspaces = ref([])
const wsLoading = ref(true)
const manageWs = ref(null)
const showCreateWs = ref(false)
const newWsName = ref('')
const creatingWs = ref(false)

const showAllSandboxes = ref(false)
const SANDBOX_PREVIEW_COUNT = 1
const visibleWorkspaces = computed(() =>
  showAllSandboxes.value ? workspaces.value : workspaces.value.slice(0, SANDBOX_PREVIEW_COUNT)
)
function toggleAllSandboxes() {
  showAllSandboxes.value = !showAllSandboxes.value
}

// ADM-1573: an MCP connection whose last call failed. The reason is the server's own scrubbed words; an older backend
// sends no call health and nothing is shown.
const { relativeTime } = useRelativeTime()
function callFailureText(c) {
  const f = lastCallFailure(c)
  if (!f) return ''
  const when = f.at ? relativeTime(f.at) : ''
  return [when && `Failed ${when}.`, f.reason].filter(Boolean).join(' ') || 'The last call to this server failed.'
}

const wsStatusLabel = (s) =>
  ({ connected: 'Connected', disconnected: 'Offline', pending: 'Pending' }[s] || s || 'Unknown')

function openCreateWs() {
  newWsName.value = ''
  showCreateWs.value = true
}
async function createWs() {
  if (!newWsName.value.trim()) return
  creatingWs.value = true
  try {
    const { data } = await api.post('/workspaces/', { name: newWsName.value.trim() })
    showCreateWs.value = false
    notify.success('Sandbox created')
    await loadWorkspaces()
    if (data?.id) manageWs.value = data
  } catch (e) {
    notify.error(e?.response?.data?.error || 'Failed to create sandbox')
  } finally {
    creatingWs.value = false
  }
}

const actionLoading = ref(false)
// Platform admin (is_staff OR is_superuser), resolved server-side into ONE field. Deliberately not
// the org role — signup makes everyone the owner of their personal org, so an org-role gate would
// hand platform-wide controls to almost every account.
const isPlatformAdmin = ref(false)

const credModalConnector = ref(null)
const addMenuOpen = ref(false)
const showMcpModal = ref(false)
const showHub = ref(false)
// Which tab the catalog opens on: 'hub' | 'installed' | 'skills'. Skills lives in this modal now —
// the retired /dashboard/skills route redirects here with ?tab=skills.
const hubView = ref('hub')
const showServiceReg = ref(false)
const mcpDetail = ref(null) // fetched { server, tools, ... } for the MCP manage modal
const editMcpServer = ref(null) // server object when editing config from the detail modal

function openCustomMcp() {
  addMenuOpen.value = false
  editMcpServer.value = null
  showMcpModal.value = true
}
function openBrowse() {
  addMenuOpen.value = false
  hubView.value = 'hub'
  showHub.value = true
}
function openSkills() {
  addMenuOpen.value = false
  hubView.value = 'skills'
  showHub.value = true
}
// Closing drops ?tab= as well, so a refresh (or the browser Back button) doesn't reopen the modal
// the user just dismissed.
function closeHub() {
  showHub.value = false
  if (!props.compact && route.query.tab) {
    const q = { ...route.query }
    delete q.tab
    router.replace({ path: route.path, query: q })
  }
}
// Deep-link from an agent: ?secure_entry=<id> opens the secure entry form for that request. Closing drops the
// query so a refresh does not reopen a request that is already answered.
const secureEntryId = ref(!props.compact && typeof route.query.secure_entry === 'string' ? route.query.secure_entry : '')
// A renewed link replaces the old id in the URL too, so a refresh opens the live request.
function onSecureEntryRenewed(newId) {
  if (!newId) return
  secureEntryId.value = newId
  if (!props.compact) router.replace({ path: route.path, query: { ...route.query, secure_entry: newId } })
}
function closeSecureEntry() {
  secureEntryId.value = ''
  if (!props.compact && route.query.secure_entry) {
    const q = { ...route.query }
    delete q.secure_entry
    router.replace({ path: route.path, query: q })
  }
}
function openRegisterService() {
  addMenuOpen.value = false
  showServiceReg.value = true
}
function openOAuthProvider() {
  addMenuOpen.value = false
  // A platform-wide provider is the admin's to add; only staff may create one on the server (ADM-1151).
  router.push('/admin-dashboard/oauth-providers/new')
}
function onServiceRegistered() {
  showServiceReg.value = false
  loadConnectors()
}

// ── Full service management (ServiceDetailModal: edit/test/share/activate/delete) ──
const serviceManage = ref(null)
// Opens AT ONCE with what the row already has: ServiceDetailModal loads the full service itself (with its
// own spinner, error and Retry), so fetching it here first only made the click look dead for a round trip.
function openServiceManage(c) {
  serviceManage.value = { id: c.id, name: c.name, slug: c.slug, icon: c.icon }
}
function closeServiceManage() {
  serviceManage.value = null
  loadConnectors()
}

// ── Service drafts ──
const showDrafts = ref(false)
const drafts = ref([])
const draftsLoading = ref(false)
async function openDrafts() {
  addMenuOpen.value = false
  showDrafts.value = true
  draftsLoading.value = true
  try {
    const { data } = await api.listDrafts()
    drafts.value = data.drafts || data.services || data || []
  } catch {
    drafts.value = []
  } finally {
    draftsLoading.value = false
  }
}
async function deleteDraft(d) {
  if (!(await confirm({ title: 'Delete draft?', message: `Delete the draft "${d.name || 'Untitled'}"?`, confirmText: 'Delete', danger: true }))) return
  try {
    await api.deleteService(d.id)
    drafts.value = drafts.value.filter((x) => x.id !== d.id)
    notify.success('Draft deleted')
  } catch (e) {
    notify.error(e?.response?.data?.error || 'Failed to delete draft')
  }
}
// The MCP dialog reports the save itself (a success, or a warning when its connection test failed) and
// stays open to show that test result; closing it is the dialog's own Done/close. Closing it here on
// `saved` hid a failed test behind a green "saved" toast.
function onMcpSaved() {
  loadConnectors()
}
// Remove (delete) an MCP server connector entirely — in-page, with confirm.
async function handleRemoveMcp(c) {
  if (!(await confirm({
    title: 'Remove connector?',
    message: `Remove "${c.name}"? This deletes the MCP server configuration and its tools. This cannot be undone.`,
    confirmText: 'Remove',
    danger: true,
  }))) return
  actionLoading.value = true
  try {
    await api.deleteMCPServer(c.id)
    notify.success(`Removed ${c.name}`)
    selected.value = null
    await loadConnectors()
  } catch (e) {
    notify.error(e?.response?.data?.error || 'Failed to remove connector')
  } finally {
    actionLoading.value = false
  }
}

// Open the MCP server manager IN-PAGE (no redirect to the old MCP page).
// The MCP detail modal needs the loaded server (it refreshes tools on mount when it has none), so a
// small loading dialog opens at once and the detail replaces it when it arrives. Closing the loading
// dialog, or opening another one, drops the late response (stale guard).
const mcpOpening = ref(null) // { name } while the MCP detail is loading
const mcpOpenScope = useRequestScope()
async function openMcpManage(c) {
  mcpOpening.value = { name: c.name }
  const signal = mcpOpenScope.next()
  try {
    const { data } = await api.getMCPServer(c.id)
    if (signal.aborted) return
    mcpDetail.value = data
  } catch (e) {
    if (signal.aborted || isAbortError(e)) return
    notify.error(e?.response?.data?.error || 'Failed to load MCP server')
  } finally {
    if (!signal.aborted) mcpOpening.value = null
  }
}
function cancelMcpOpening() {
  mcpOpenScope.abort()
  mcpOpening.value = null
}
function onMcpDetailEdit() {
  editMcpServer.value = mcpDetail.value?.server || null
  mcpDetail.value = null
  showMcpModal.value = true
}
async function openMcpManageRefresh() {
  const id = mcpDetail.value?.server?.id
  if (!id) return
  try {
    const { data } = await api.getMCPServer(id)
    mcpDetail.value = data
  } catch {
    /* keep the current view on refresh failure */
  }
}
function closeMcpDetail() {
  mcpDetail.value = null
  loadConnectors()
}

const connected = computed(() => connectors.value.filter((c) => c.connected))
const notConnected = computed(() => connectors.value.filter((c) => !c.connected))
const mcpCount = computed(() => connectors.value.filter((c) => c.kind === 'mcp').length)
const customCount = computed(() => connectors.value.filter((c) => c.kind === 'service').length)
const isActive = (c) => !!selected.value && selected.value.kind === c.kind && selected.value.id === c.id

// ── Client-side filtering (tab strip · category · type · search) ──
const activeTab = ref('all')          // all | connected | available | mcp | custom
const filterCategory = ref('all')     // all | builtin | service | mcp
const filterType = ref('all')         // all | oauth | api_key | env | none
const searchQuery = ref('')

const tabDefs = computed(() => [
  { value: 'all', label: 'All', count: connectors.value.length },
  { value: 'connected', label: 'Connected', count: connected.value.length },
  { value: 'available', label: 'Available', count: notConnected.value.length },
  { value: 'mcp', label: 'MCP', count: connectors.value.filter((c) => c.kind === 'mcp').length },
  { value: 'custom', label: 'Custom', count: connectors.value.filter((c) => c.kind === 'service').length },
])

function passesFilters(c) {
  // Tab
  if (activeTab.value === 'connected' && !c.connected) return false
  if (activeTab.value === 'available' && c.connected) return false
  if (activeTab.value === 'mcp' && c.kind !== 'mcp') return false
  if (activeTab.value === 'custom' && c.kind !== 'service') return false
  // Category (by kind)
  if (filterCategory.value !== 'all' && c.kind !== filterCategory.value) return false
  // Type (by auth_kind, OAuth covers oauth/oauth2)
  if (filterType.value !== 'all') {
    const ak = c.auth_kind === 'oauth2' ? 'oauth' : c.auth_kind
    if (ak !== filterType.value) return false
  }
  // Search
  const q = searchQuery.value.trim().toLowerCase()
  if (q) {
    const hay = `${c.name || ''} ${c.description || ''} ${kindLabel(c)}`.toLowerCase()
    if (!hay.includes(q)) return false
  }
  return true
}

const filteredConnectors = computed(() => connectors.value.filter(passesFilters))
const filteredConnected = computed(() => filteredConnectors.value.filter((c) => c.connected))
const filteredNotConnected = computed(() => filteredConnectors.value.filter((c) => !c.connected))
const hasActiveFilters = computed(
  () => activeTab.value !== 'all' || filterCategory.value !== 'all' || filterType.value !== 'all' || !!searchQuery.value.trim()
)

// The agent object backing the current scope (null = global). Passed to
// CredentialManager so created credentials land in the right scope.
const scopeAgent = computed(() => {
  if (scope.value === 'global') return null
  const id = scope.value.slice(scope.value.indexOf(':') + 1)   // the agent's UUID (ADM-1452)
  return agents.value.find((a) => String(a.id) === id) || null

})

// Per-service OAuth in a popup. `connectOAuth` is for the shared OAuthProvider registry and keys on
// a provider slug; a service registered through the wizard carries its OWN client config and has no
// slug, so it uses /api/oauth/start/<service_id>/ instead. The backend replies with the popup result
// via postMessage (`oauth_result`), which the shared popup flow below waits for.
// The shared popup flow (useOAuthPopup) opens the popup inside the click, always settles, clears the API
// cache when it ends, and the busy flag is reset in `finally` -- the button can no longer stay on
// "Connecting..." when the result message is lost.
const oauthPopup = useOAuthPopup()
async function startServiceOAuthPopup(c) {
  if (actionLoading.value) return
  actionLoading.value = true
  try {
    const result = await oauthPopup.run(async () => {
      try {
        const { data } = await api.startOAuth(c.id)
        return data?.redirect_url
      } catch (e) {
        const err = e?.response?.data
        // The backend names a missing prerequisite (e.g. no scopes) rather than letting the provider
        // reject it on a page the user then has to interpret.
        throw new Error(err?.detail || err?.error || e?.message || 'Could not start the connection', { cause: e })
      }
    }, {
      name: 'oauth_popup',
      messageTypes: ['oauth_result'],
      verify: async () => !!(await api.getOAuthStatus(c.id)).data?.connected,
    })
    if (result.status === 'cancelled') return
    if (result.ok) notify.success('Connected')
    else if (result.status === 'blocked') notify.error('Popup blocked. Allow popups for this site, then try Connect again.')
    else notify.error('Connection failed: ' + (result.error || 'unknown error'))
    await loadConnectors()
  } finally {
    actionLoading.value = false
  }
}

// Does this connector connect through an OAuth consent flow?
//
// Two things can make it so: a link to a shared OAuthProvider row (`provider_slug`, the legacy
// connectors) or the service declaring `auth_type: 'oauth2'` itself (everything registered through
// the wizard). Gating on `provider_slug` alone hid Connect/Disconnect from the second group.
function isOAuthConnector(c) {
  if (!c) return false
  const at = (c.auth_type || '').toLowerCase()
  return at === 'oauth2' || (c.auth_kind === 'oauth' && !!c.provider_slug)
}

async function handleConnect(c) {
  // A REGISTERED SERVICE connects the way IT declared at registration.
  //
  // This used to check `provider_slug` first, which only exists for services linked to a legacy
  // OAuthProvider row. A service registered through the wizard carries its own inline OAuth2 client
  // config and no such link, so Connect fell through to the generic global-credentials list — a list
  // of unrelated SSH keys — instead of the service's own consent flow.
  if (c.kind === 'service') {
    const authType = (c.auth_type || '').toLowerCase()
    if (authType === 'oauth2' || (c.auth_kind === 'oauth' && !c.provider_slug)) {
      // Connect means CONNECT. Opening the management panel first made the user hunt for a second
      // button inside it; a built-in service should behave like every other built-in connector and
      // go straight to the provider's consent screen.
      await startServiceOAuthPopup(c)
      return
    }
    if (c.provider_slug) {          // legacy: linked to a shared OAuthProvider connector
      actionLoading.value = true
      try {
        await connectOAuth(api, c.provider_slug, {})
        notify.success(`Connected to ${c.name}`)
        await loadConnectors()
      } catch (e) {
        notify.error(e.message || 'Connection failed')
      } finally {
        actionLoading.value = false
      }
      return
    }
    credModalConnector.value = c    // api_key / bearer / basic — per-agent credentials
    return
  }

  if (c.auth_kind === 'oauth' && c.provider_slug) {
    actionLoading.value = true
    try {
      await connectOAuth(api, c.provider_slug, {})
      notify.success(`Connected to ${c.name}`)
      await loadConnectors()
    } catch (e) {
      notify.error(e.message || 'Connection failed')
    } finally {
      actionLoading.value = false
    }
    return
  }
  if (c.kind === 'mcp') {
    openMcpManage(c)
  }
}

async function handleDisconnect(c) {
  // A wizard-registered OAuth2 service has no `provider_slug`; its connection is an AgentCredential
  // keyed on the service id, removed by /api/oauth/disconnect/<service_id>/. Routing it to
  // `disconnectConnection(provider_slug)` sent `undefined` as the slug.
  if (isOAuthConnector(c)) {
    if (!(await confirm(`Disconnect from ${c.name}? Agents using this connection will lose access.`))) return
    actionLoading.value = true
    try {
      if (c.provider_slug) {
        await api.disconnectConnection(c.provider_slug)
      } else {
        await api.disconnectOAuth(c.id)
      }
      notify.success(`Disconnected ${c.name}`)
      await loadConnectors()
    } catch (e) {
      notify.error(e?.response?.data?.error || 'Failed to disconnect')
    } finally {
      actionLoading.value = false
    }
    return
  }
  if (c.kind === 'service') {
    credModalConnector.value = c
  } else if (c.kind === 'mcp') {
    openMcpManage(c)
  }
}

function closeCredModal() {
  credModalConnector.value = null
  // The vault opened from a link (?panel=credentials) does not reopen on a refresh once it is closed.
  if (!props.compact && route.query.panel) {
    const q = { ...route.query }
    delete q.panel
    router.replace({ path: route.path, query: q })
  }
  loadConnectors()
}

// ── P3: per-tool permissions ──
const PERM_OPTS = ['allow', 'ask', 'deny']
const toolsLoading = ref(false)
const toolGroups = ref({ readonly: [], write: [] })
const savingTool = ref(null)
// WHOSE tools are on screen. A permission is written to this owner, never to whatever is selected at
// click time: a fast A->B click used to show A's (late) tools under B and PATCH B with A's tool names.
const toolsOwner = ref(null) // { kind, id, scope }
const toolsScope = useRequestScope()

async function loadConnectorTools() {
  const sel = selected.value
  const signal = toolsScope.next() // marks the previous connector's load stale
  toolGroups.value = { readonly: [], write: [] }
  toolsOwner.value = null
  if (!sel) {
    toolsLoading.value = false
    return
  }
  const owner = { kind: sel.kind, id: sel.id, scope: scope.value }
  toolsLoading.value = true
  try {
    const { data } = await api.getConnectorTools(owner.kind, owner.id, owner.scope, { signal })
    if (signal.aborted) return
    toolGroups.value = { readonly: data.readonly || [], write: data.write || [] }
    toolsOwner.value = owner
  } catch (e) {
    if (signal.aborted || isAbortError(e)) return
    toolGroups.value = { readonly: [], write: [] }
    notify.error(e?.response?.data?.error || 'Failed to load tools')
  } finally {
    if (!signal.aborted) toolsLoading.value = false
  }
}

async function setPermission(tool, perm) {
  if (tool.locked || tool.permission === perm) return
  const owner = toolsOwner.value
  const sel = selected.value
  // The tools on screen must belong to the selected connector, or the write would land on the wrong one.
  if (!owner || !sel || owner.kind !== sel.kind || owner.id !== sel.id || owner.scope !== scope.value) return
  savingTool.value = tool.name
  const prev = tool.permission
  tool.permission = perm // optimistic
  try {
    await api.updateConnectorPermissions(owner.kind, owner.id, owner.scope, {
      [tool.name]: perm,
    })
  } catch (e) {
    tool.permission = prev
    notify.error(e?.response?.data?.error || 'Failed to update permission')
  } finally {
    savingTool.value = null
  }
}

watch(selected, loadConnectorTools)

function kindLabel(c) {
  // A DB-registered service promoted by a platform admin IS a built-in service — it is in the
  // catalog, visible to every user, and connected the same way. Its `kind` stays 'service' because
  // that is what drives the connect/manage routing, so the LABEL has to read the promotion flag
  // rather than the kind, or a promoted connector keeps describing itself as a plain service.
  //
  // `kind: 'builtin'` was a third connector kind, produced from a code-defined catalog that is now
  // empty; the backend cannot emit it any more, so branching on it was dead.
  if (c.kind === 'service' && c.is_builtin) return 'Built-in service'
  return c.kind === 'mcp' ? 'MCP server' : 'Service'
}
function authLabel(c) {
  return {
    oauth: 'OAuth', oauth2: 'OAuth', api_key: 'API key', env: 'Env vars', none: 'No auth',
    personal_access_token: 'Personal token', github_app: 'GitHub App',
  }[c.auth_kind] || c.auth_kind || ''
}
function isIconify(c) {
  return !!c.icon && c.icon.includes(':')
}
function iconFor(c) {
  if (c.icon && /\p{Extended_Pictographic}/u.test(c.icon)) return c.icon
  if (c.icon && c.icon.length <= 2) return c.icon
  return (c.name || '?').trim().charAt(0).toUpperCase()
}
function iconTint(c) {
  return c.kind === 'mcp' ? 'tint-mcp' : 'tint-service'
}
function approvalLabel(p) {
  return { recommended: 'approval rec.', required: 'approval req.', hard: 'hard approval' }[p] || ''
}
function select(c) {
  selected.value = c
}

async function loadConnectors() {
  loading.value = true
  error.value = ''
  try {
    const { data } = await api.getConnectors(scope.value)
    connectors.value = data.connectors || []
    // Keep selection if it still exists in the new scope, else clear.
    if (selected.value) {
      const match = connectors.value.find(
        (c) => c.kind === selected.value.kind && c.id === selected.value.id
      )
      selected.value = match || null
    }
  } catch (e) {
    error.value = e?.response?.data?.error || 'Failed to load connectors.'
    notify.error(error.value)
  } finally {
    loading.value = false
  }
}

async function loadAgents() {
  try {
    const { data } = await api.getAgentPicker()
    agents.value = data?.results || data || []
  } catch {
    agents.value = []
  }
}

async function loadWorkspaces() {
  wsLoading.value = true
  try {
    const { data } = await api.getWorkspaces()
    workspaces.value = data?.results || data?.workspaces || data || []
  } catch {
    workspaces.value = []
  } finally {
    wsLoading.value = false
  }
}

watch(scope, loadConnectors)

// Initial load: one /connectors/bundle/ round-trip (agents + connectors + workspaces)
// instead of 3 parallel calls. Per-scope refresh after mount still uses loadConnectors
// via the watcher above. Falls back to the individual loads if the bundle fails.
async function loadConnectorsBundle() {
  loading.value = true
  wsLoading.value = true
  try {
    const { data } = await api.getConnectorsBundle(scope.value)
    agents.value = data.agents?.results || data.agents || []
    connectors.value = data.connectors?.connectors || []
    workspaces.value = data.workspaces?.workspaces || data.workspaces || []
    if (selected.value) {
      const match = connectors.value.find(
        (c) => c.kind === selected.value.kind && c.id === selected.value.id
      )
      selected.value = match || null
    }
  } catch (e) {
    console.error('Connectors bundle failed — falling back', e)
    await Promise.all([loadAgents(), loadConnectors(), loadWorkspaces()])
  } finally {
    loading.value = false
    wsLoading.value = false
  }
}

// Keep setup dialogs above the compact settings shell, with its focus trap paused underneath.
const overlayOpen = computed(() => !!(credModalConnector.value || showMcpModal.value || showHub.value || mcpDetail.value || mcpOpening.value || secureEntryId.value || serviceManage.value || showServiceReg.value || showDrafts.value || manageWs.value || showCreateWs.value))
watch(overlayOpen, open => { if (props.compact) overlayActive(open) })
onUnmounted(() => { if (props.compact) overlayActive(false) })
function overlayKey(event) {
  if (!props.compact || event.key !== 'Escape' || event.defaultPrevented) return
  event.preventDefault(); event.stopPropagation()
  if (showCreateWs.value) showCreateWs.value = false
  else if (manageWs.value) manageWs.value = null
  else if (showDrafts.value) showDrafts.value = false
  else if (showServiceReg.value) showServiceReg.value = false
  else if (serviceManage.value) closeServiceManage()
  else if (secureEntryId.value) closeSecureEntry()
  else if (showMcpModal.value) { showMcpModal.value = false; editMcpServer.value = null }
  else if (mcpDetail.value) closeMcpDetail()
  else if (mcpOpening.value) cancelMcpOpening()
  else if (showHub.value) closeHub()
  else if (credModalConnector.value) closeCredModal()
}

onMounted(() => {
  // Fail closed: without proof of platform admin, admin-only controls stay hidden.
  api.getCurrentUser()
    .then(({ data }) => { isPlatformAdmin.value = !!(data?.user?.is_platform_admin ?? data?.is_platform_admin) })
    .catch(() => { isPlatformAdmin.value = false })

  // Deep-link: ?scope=agent:<id> (e.g. opened from the agent builder Tools step).
  const qScope = route.query.scope
  if (!props.compact && typeof qScope === 'string' && (qScope === 'global' || qScope.startsWith('agent:'))) {
    scope.value = qScope
  }
  // Deep-link: ?tab=skills|installed|catalog opens the catalog modal straight onto that tab.
  const qTab = route.query.tab
  if (!props.compact && typeof qTab === 'string' && ['skills', 'installed', 'catalog'].includes(qTab)) {
    hubView.value = qTab === 'catalog' ? 'hub' : qTab
    showHub.value = true
  }
  // Deep-link: ?panel=credentials opens the credential vault (the agent editor's "Manage Vault", ADM-1151).
  if (!props.compact && route.query.panel === 'credentials') credModalConnector.value = { vault: true, name: 'Credential vault' }
  loadConnectorsBundle()
})
</script>

<style scoped>
/* ===== Connectors page — Vibrant Light Mesh layout ===== */
.conn-toolbar {
  display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap;
  margin-bottom: 18px; padding: 12px 14px;
  background: var(--vm-glass-strong); border: 1px solid var(--vm-line); border-radius: var(--vm-r);
  box-shadow: var(--vm-shadow-s);
}
.scope-box { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; min-width: 0; }
.scope-label { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: var(--vm-ink-faint); }
.scope-field { position: relative; display: flex; align-items: center; }
.scope-field .ic { position: absolute; left: 11px; width: 15px; height: 15px; color: var(--vm-ink-faint); pointer-events: none; }
.scope-field select {
  appearance: none; padding: 9px 30px 9px 33px; border-radius: 12px; border: 1px solid var(--vm-line-2);
  background: var(--vm-surface); font: 600 13px var(--vm-font-sans); color: var(--vm-ink); cursor: pointer; min-width: 210px;
}
.scope-field select:focus { outline: none; border-color: var(--vm-sky); box-shadow: 0 0 0 4px rgba(14,165,233,.16); }
.scope-hint { font-size: 12px; color: var(--vm-ink-faint); }
.toolbar-right { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.stat-chips { display: flex; gap: 8px; }
.stat-chip { font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); background: var(--vm-bg); border: 1px solid var(--vm-line); border-radius: 999px; padding: 5px 12px; }
.stat-chip b { color: var(--vm-ink); font-weight: 800; } .stat-chip b.ok { color: var(--vm-green); }
.add-wrap { position: relative; }
.add-btn {
  display: inline-flex; align-items: center; gap: 7px; border: none; cursor: pointer;
  padding: 9px 16px; border-radius: 12px; background: var(--vm-g-brand); color: #fff;
  font: 700 13px var(--vm-font-sans); box-shadow: var(--vm-glow-v); transition: transform .15s var(--vm-ease);
}
/* Secondary to "Add connector": same row, quieter weight — skills are a sibling of connectors here. */
.skills-btn {
  display: inline-flex; align-items: center; gap: 7px; border: 1px solid var(--vm-line); cursor: pointer;
  padding: 9px 14px; border-radius: 12px; background: var(--vm-glass-strong); color: var(--vm-ink);
  font: 700 13px var(--vm-font-sans); transition: background .15s var(--vm-ease);
}
.skills-btn:hover { background: rgba(99,102,241,.08); }
.skills-btn svg { width: 15px; height: 15px; }
.add-btn svg { width: 15px; height: 15px; }
.add-menu { position: absolute; right: 0; top: calc(100% + 8px); width: 230px; z-index: 20;
  background: var(--vm-glass-strong); backdrop-filter: blur(18px); border: 1px solid var(--vm-line);
  border-radius: 14px; box-shadow: var(--vm-shadow-l); padding: 6px; }

.conn-grid { display: grid; grid-template-columns: 1fr; gap: 18px; align-items: start; }
@media (min-width: 1024px) { .conn-grid { grid-template-columns: minmax(300px, 360px) 1fr; } }
@media (min-width: 1320px) { .conn-grid { grid-template-columns: minmax(300px, 340px) 1fr 280px; } }
/* Getting-started rail: 3rd pane only on wide screens (keeps 2-pane below). */
.getting-started-pane { display: none; }
@media (min-width: 1320px) { .getting-started-pane { display: flex; position: sticky; top: 18px; } }

.view-all-link {
  display: inline-flex; align-items: center; gap: 5px; cursor: pointer; border: none; background: transparent;
  font: 700 12.5px var(--vm-font-sans); color: var(--vm-sky); transition: opacity .15s;
}
.view-all-link:hover { opacity: .8; }
.view-all-link svg { width: 14px; height: 14px; }
.pane { background: var(--vm-glass-strong); border: 1px solid var(--vm-line); border-radius: var(--vm-r-l); box-shadow: var(--vm-shadow-m); }
.list-pane { padding: 12px; min-height: 460px; }
.detail-pane { padding: 22px; min-height: 460px; }
.pane-state { padding: 48px 12px; text-align: center; font-size: 13px; color: var(--vm-ink-faint); }
.pane-state.err { color: var(--vm-danger); }

.group-block + .group-block { margin-top: 16px; }
.group-head { display: flex; align-items: center; gap: 8px; padding: 6px 8px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: var(--vm-ink-faint); }
.group-head span { color: var(--vm-ink-faint); background: var(--vm-bg); border: 1px solid var(--vm-line); border-radius: 999px; padding: 0 7px; font-size: 10px; }
.group-empty { padding: 10px 12px; font-size: 12px; color: var(--vm-ink-faint); }

.conn-row {
  width: 100%; display: flex; align-items: center; gap: 12px; padding: 11px 12px; border: 1px solid transparent;
  border-radius: 15px; cursor: pointer; transition: background .15s var(--vm-ease2), box-shadow .15s, transform .15s var(--vm-ease2), border-color .15s;
}
.conn-row:hover { background: var(--vm-surface); box-shadow: var(--vm-shadow-s); }
.conn-row.active { background: var(--vm-surface); border-color: rgba(124,58,237,.3); box-shadow: var(--vm-shadow-m); }
.row-text { min-width: 0; flex: 1; text-align: left; display: flex; flex-direction: column; }
.row-name { font-size: 13px; font-weight: 700; color: var(--vm-ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row-sub { font-size: 11px; color: var(--vm-ink-faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 1px; }
.status-pill { display: inline-flex; align-items: center; gap: 6px; font-size: 10px; font-weight: 700; padding: 4px 9px; border-radius: 999px; flex-shrink: 0; }
.status-pill.on { color: var(--vm-green-ink); background: rgba(16,185,129,.12); }
.status-pill.off { color: var(--vm-ink-faint); background: var(--vm-bg); border: 1px solid var(--vm-line); }
.status-pill.warn { color: var(--vm-amber-ink); background: var(--vm-amber-soft); }
.call-failed-note { display: flex; align-items: center; gap: 8px; margin-top: 6px; font-size: 12px; color: var(--vm-ink-soft); }

.detail-empty { height: 100%; min-height: 380px; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
.de-orb { width: 64px; height: 64px; border-radius: 20px; background: var(--vm-g-brand); display: flex; align-items: center; justify-content: center; box-shadow: var(--vm-glow-v); margin-bottom: 16px; animation: vmFloat 5s ease-in-out infinite; }
.de-orb svg { width: 28px; height: 28px; }
.de-title { font-family: var(--vm-font-display); font-size: 15px; font-weight: 700; color: var(--vm-ink); }
.de-sub { font-size: 12.5px; color: var(--vm-ink-faint); margin-top: 6px; max-width: 260px; }

.sandboxes { margin-top: 18px; background: var(--vm-glass-strong); border: 1px solid var(--vm-line); border-radius: var(--vm-r-l); box-shadow: var(--vm-shadow-m); padding: 20px; }

/* Tool-permissions list scrolls within a fixed height (header + footer note stay put) */
.tool-scroll { max-height: 48vh; overflow-y: auto; margin-top: 4px; padding-right: 4px; }

.connector-icon {
  width: 34px;
  height: 34px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.95rem;
  font-weight: 800;
  border-radius: 11px;
}
.tint-service {
  background: linear-gradient(135deg, #ede9fe, #eef2ff);
  border: 1px solid #ddd6fe;
  color: var(--vm-link);
}
.tint-mcp {
  background: linear-gradient(135deg, #f1f5f9, #f8fafc);
  border: 1px solid var(--vm-line-2);
  color: var(--vm-ink-soft);
}
.add-menu-item {
  display: flex;
  flex-direction: column;
  width: 100%;
  text-align: left;
  padding: 8px 10px;
  border-radius: 9px;
  transition: background 0.12s;
}
.add-menu-item:not(.cursor-not-allowed):hover {
  background: var(--vm-surface-soft);
}
.add-menu-title {
  font-size: 0.8125rem;
  font-weight: 700;
  color: var(--vm-ink, var(--vm-ink));
}
.add-menu-sub {
  font-size: 0.6875rem;
  color: var(--vm-ink-faint, var(--vm-ink-faint));
  margin-top: 1px;
}

/* Per-tool permission segmented toggle */
.perm-toggle {
  display: inline-flex;
  flex-shrink: 0;
  gap: 2px;
  padding: 2px;
  background: var(--vm-surface-soft);
  border-radius: 9px;
}
.perm-btn {
  font-size: 0.6875rem;
  font-weight: 700;
  text-transform: capitalize;
  padding: 3px 9px;
  border: none;
  border-radius: 7px;
  cursor: pointer;
  color: var(--vm-ink-faint);
  background: transparent;
  transition: all 0.12s;
}
.perm-btn:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
.perm-off:hover:not(:disabled) {
  color: var(--vm-ink-soft);
}
.perm-allow {
  background: var(--vm-green-soft);
  color: var(--vm-green-ink);
}
.perm-ask {
  background: var(--vm-amber-soft);
  color: var(--vm-amber-ink);
}
.perm-deny {
  background: var(--vm-red-soft);
  color: var(--vm-red-ink);
}

/* Approval-policy badge on per-tool rows */
.approval-badge {
  flex-shrink: 0;
  font-size: 0.5625rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.02em;
  padding: 1px 5px;
  border-radius: 5px;
  white-space: nowrap;
}
.ap-recommended { background: var(--vm-amber-soft); color: var(--vm-amber-ink); }
.ap-required { background: var(--vm-amber-soft); color: var(--vm-amber-ink); }
.ap-hard { background: var(--vm-red-soft); color: var(--vm-red-ink); }

/* Screen 27 visual pass */
.connectors-container { min-height: 100%; background: var(--vm-surface-soft); color: var(--vm-ink); }
.help-top-btn {
  display: inline-flex; height: 40px; align-items: center; gap: 8px; border: 1px solid var(--vm-line-2); border-radius: 9px;
  background: var(--vm-surface); padding: 0 16px; color: var(--vm-ink-soft); font: 700 13px var(--vm-font-sans); box-shadow: 0 1px 2px rgba(16,24,40,.04);
}
.help-top-btn svg { width: 16px; height: 16px; color: var(--vm-ink-faint); }
.conn-toolbar {
  margin-bottom: 18px; padding: 14px 16px; background: var(--vm-surface); border: 1px solid var(--vm-line-2); border-radius: 12px;
  box-shadow: 0 1px 2px rgba(16,24,40,.04);
}
.scope-label { font-size: 12px; font-weight: 800; letter-spacing: .05em; color: var(--vm-ink-faint); }
.scope-field .ic { left: 12px; width: 16px; height: 16px; color: var(--vm-ink-faint); }
.scope-field select {
  padding: 10px 34px 10px 36px; border-radius: 10px; border-color: var(--vm-line-2); background: var(--vm-surface);
  font-weight: 800; color: var(--vm-ink); min-width: 285px;
}
.scope-hint { color: var(--vm-ink-faint); }
.stat-chip { padding: 7px 14px; background: var(--vm-surface-soft); border-color: var(--vm-line-2); color: var(--vm-ink); font-weight: 800; }
.stat-chip b.ok { color: var(--vm-green-ink); }
.add-btn { border-radius: 8px; background: #2563EB; box-shadow: 0 1px 2px rgba(37,99,235,.25); font-weight: 800; }
.skills-btn { border-radius: 8px; background: var(--vm-surface); border-color: var(--vm-line-2); color: var(--vm-ink); font-weight: 800; }
.add-menu { background: var(--vm-surface); border-color: var(--vm-line-2); border-radius: 12px; box-shadow: 0 18px 38px rgba(15,23,42,.14); }
.conn-grid { gap: 16px; }
@media (min-width: 1024px) { .conn-grid { grid-template-columns: minmax(330px, 390px) minmax(0, 1fr); } }
@media (min-width: 1320px) { .conn-grid { grid-template-columns: minmax(330px, 390px) minmax(0, 1fr) 290px; } }
.pane { background: var(--vm-surface); border-color: var(--vm-line-2); border-radius: 12px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.list-pane { min-height: 470px; padding: 14px; }
.detail-pane { min-height: 470px; padding: 24px; }
.group-block + .group-block { margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--vm-line-2); }
.group-head { padding: 0 2px 9px; color: var(--vm-ink); font-size: 14px; font-weight: 800; letter-spacing: 0; text-transform: none; }
.group-head span { border: 0; background: transparent; color: var(--vm-ink-faint); font-size: 13px; padding: 0; }
.conn-row { padding: 10px 0; border-radius: 10px; }
.conn-row:hover { background: var(--vm-surface-soft); box-shadow: none; transform: none; }
.conn-row.active { background: var(--vm-surface-soft); border-color: var(--vm-line-2); box-shadow: none; }
.connector-icon { width: 34px; height: 34px; border-radius: 10px; }
.row-name { font-size: 13px; font-weight: 800; }
.row-sub { font-size: 11px; color: var(--vm-ink-faint); }
.row-action, .connect-action {
  display: inline-flex; height: 34px; min-width: 82px; flex-shrink: 0; align-items: center; justify-content: center; gap: 6px;
  border: 1px solid var(--vm-line-2); border-radius: 9px; background: var(--vm-surface); padding: 0 12px; color: var(--vm-ink);
  font: 800 12px var(--vm-font-sans); box-shadow: 0 1px 2px rgba(16,24,40,.03);
}
.row-action svg { width: 14px; height: 14px; color: var(--vm-ink-faint); }
.connect-action { color: var(--vm-link); }
.detail-empty { min-height: 420px; }
.de-orb { width: 70px; height: 70px; border-radius: 999px; background: var(--vm-surface-soft); box-shadow: none; animation: none; }
.de-orb svg { width: 30px; height: 30px; stroke: #2563EB; }
.de-title { font-size: 17px; font-weight: 800; color: var(--vm-ink); }
.de-sub { max-width: 390px; color: var(--vm-ink-faint); font-size: 13px; line-height: 1.6; }
.de-notes { margin-top: 26px; display: flex; flex-direction: column; gap: 12px; text-align: left; color: var(--vm-ink-faint); font-size: 13px; }
.de-notes p { display: flex; align-items: flex-start; gap: 9px; max-width: 450px; }
.de-notes svg { margin-top: 2px; width: 15px; height: 15px; flex-shrink: 0; color: var(--vm-ink-faint); }
.sandboxes { margin-top: 16px; background: var(--vm-surface); border-color: var(--vm-line-2); border-radius: 12px; box-shadow: 0 1px 2px rgba(16,24,40,.04); padding: 18px 20px; }
.sandboxes > .space-y-3 { display: block; }
.sandboxes > .space-y-3 > button {
  min-height: 62px;
  width: 100%;
  border-radius: 12px;
  padding: 12px 16px;
}
.sandboxes > .space-y-3 > button + button { display: none; }

.connectors-container.connectors-compact{padding:16px 0 0;background:transparent}
.compact-intro{margin:0 0 16px;font-size:12px;line-height:1.5;color:var(--vm-ink-faint)}
.connectors-compact .conn-toolbar{padding:12px;gap:12px;margin-bottom:18px;box-shadow:none;border-radius:9px;background:var(--vm-surface-soft)}
.connectors-compact .scope-box{gap:8px}.connectors-compact .scope-hint{font-size:10px}.connectors-compact .scope-field select{min-width:180px;padding-block:7px;font-size:12px;border-radius:7px}
.connectors-compact .toolbar-right{width:100%;gap:8px}.connectors-compact .stat-chips{margin-right:auto;gap:5px;flex-wrap:wrap}.connectors-compact .stat-chip{font-size:10px;padding:3px 7px}.connectors-compact .stat-chip:nth-child(n+3){display:none}
.connectors-compact .add-btn,.connectors-compact .skills-btn{padding:7px 10px;border-radius:7px;box-shadow:none;font-size:11px}.connectors-compact .add-btn{background:#2563eb}
.connectors-compact .conn-grid{grid-template-columns:minmax(0,1fr);gap:0}.connectors-compact .pane{min-height:0;border:0;border-radius:0;padding:0;box-shadow:none;background:transparent}
.connectors-compact .conn-row{padding:12px 8px;border-radius:0;border-bottom:1px solid var(--vm-line-2);background:transparent;box-shadow:none}.connectors-compact .conn-row:hover{transform:none;background:var(--vm-surface-soft)}.connectors-compact .row-name{font-size:12px;font-weight:550}.connectors-compact .connector-icon{width:32px;height:32px;border-radius:8px}.connectors-compact .row-action,.connectors-compact .connect-action{font-size:11px}
.compact-back{display:inline-flex;margin:0 0 18px;padding:5px 0;border:0;background:none;color:var(--vm-link);font-size:12px;font-weight:500;cursor:pointer}.compact-back:hover{color:var(--vm-link)}
.connectors-compact .sandboxes{margin-top:20px;padding:14px;border-radius:9px;box-shadow:none}.connectors-compact .sandboxes>div:first-child{flex-wrap:wrap;gap:12px}.connectors-compact .sandboxes h2{font-size:13px}.connectors-compact .sandboxes .view-all-link{font-size:11px}
.compact-help{margin-top:20px;border:1px solid var(--vm-line-2);border-radius:8px;padding:12px;font-size:12px;color:var(--vm-ink-faint)}.compact-help summary{cursor:pointer;font-weight:500}.compact-help :deep(aside){margin-top:12px;position:static;width:auto;box-shadow:none}
.connectors-compact :deep(.ct-tabs){gap:16px;overflow-x:auto;flex-wrap:nowrap}.connectors-compact :deep(.ct-tab){font-size:12px;white-space:nowrap;padding-bottom:10px}.connectors-compact :deep(.ct-controls){gap:8px}.connectors-compact :deep(.ct-search){flex:1 1 100%}.connectors-compact :deep(.ct-search-input){width:100%;font-size:12px;height:34px}.connectors-compact :deep(.ct-select){flex:1;min-width:0}.connectors-compact :deep(.ct-select select){min-width:0;width:100%;font-size:11px;height:32px;padding-left:10px}
</style>
