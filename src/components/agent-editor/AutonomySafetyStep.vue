<template>
  <div class="autonomy-page font-[Inter,system-ui,sans-serif] admin-subview">
    <div class="autonomy-head">
      <div>
        <h2 class="text-[21px] font-bold tracking-tight text-[#0F172A] admin-section-title">Configure Autonomy &amp; Safety</h2>
        <p class="mt-1 text-[13.5px] text-[#475569]">Set how your agent works, when it acts, and the boundaries it must follow.</p>
      </div>
      <!-- The documentation page is /dashboard/help-center/docs and reads ?area= (a product area) and ?q=.
           It has no per-topic address, so this opens the Agents area — the closest real destination.
           (The old target, /dashboard/docs?topic=autonomy-safety, was not a route at all.) -->
      <button class="guide-btn" @click="shell.openUserPage({ path: '/dashboard/help-center/docs', query: { area: 'Agents' } }, go)">
        <BookOpen :size="16" :stroke-width="2" /> View Autonomy Guide
      </button>
    </div>

    <section class="execution-panel">
      <div class="execution-layout">
        <div class="execution-copy">
          <h3 class="text-[16px] font-semibold text-[#0F172A] admin-section-title">Execution Mode &amp; Controls</h3>
          <p class="mt-2 text-[13px] leading-5 text-[#64748B]">Choose how your agent makes decisions, then fine-tune the advanced capabilities it can use.</p>
        </div>

        <div class="execution-options">
          <!-- Run mode — the single canonical agent_run_mode: manual or autonomous (ADM-1306). Planning first is
               chosen per message with Plan in the chat box, never per agent. -->
            <div class="mode-grid admin-responsive-grid">
            <button
              v-for="mode in runModes"
              :key="mode.key"
              type="button"
              class="mode-card"
              :class="runMode === mode.key ? 'mode-card-active' : ''"
              :aria-pressed="runMode === mode.key"
              @click="selectMode(mode.key)"
            >
              <span class="flex items-start justify-between gap-3">
                <component :is="mode.icon" :size="26" :stroke-width="2" :class="mode.iconClass" aria-hidden="true" />
                <span class="radio-dot" :class="runMode === mode.key ? 'radio-dot-active' : ''" aria-hidden="true">
                  <Check v-if="runMode === mode.key" :size="12" :stroke-width="3.5" />
                </span>
              </span>
              <span class="mt-3 block text-[15px] font-semibold text-[#0F172A]">{{ mode.title }}</span>
              <span class="mt-1 block text-[13px] leading-5 text-[#475569]">{{ mode.desc }}</span>
            </button>
          </div>
          <p class="mode-plan-hint">To have the agent write a plan for you to approve first, choose Plan in the chat box for that message. The approved plan then runs in this mode.</p>

          <!-- Advanced controls (Code Execution / Service Setup) -->
          <div class="capabilities-block">
            <p class="mb-3 text-[11px] font-bold uppercase tracking-wide text-[#94A3B8]">Controls &amp; limits</p>
            <div class="capability-grid">
              <!-- Code Execution (was "Code Mode"), off for a new agent (ADM-1530). Not offered for the Let's Code Coding Agent
                   (its one file system is the project's sandbox, ADM-1188) nor for the Platform Super Agent, which always has
                   these tools: the server ignores the switch for both. -->
              <div v-if="!isCodingAgent && !isSuperAgent" class="capability-card rounded-xl border transition-colors" :class="codeModeEnabled ? 'border-violet-300 bg-gradient-to-r from-violet-50 to-indigo-50' : 'border-[#E5E7EB] bg-white'">
                <div class="flex items-center justify-between gap-3">
                  <div class="flex items-center gap-3">
                    <span class="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-violet-100 text-violet-600">
                      <Code2 :size="18" :stroke-width="2" />
                    </span>
                    <div>
                      <div class="text-[13.5px] font-semibold text-[#0F172A]">Code Execution</div>
                      <div class="mt-0.5 text-[12px] text-[#64748B]">Run code, use files and a browser in a cloud sandbox, and call your services' APIs.</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    :aria-checked="codeModeEnabled"
                    @click="codeModeEnabled = !codeModeEnabled"
                    :class="['relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-violet-500 focus:ring-offset-2', codeModeEnabled ? 'bg-violet-600' : 'bg-gray-300']"
                  >
                    <span :class="['inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform', codeModeEnabled ? 'translate-x-6' : 'translate-x-1']" />
                  </button>
                </div>
                <div v-if="codeModeEnabled" class="mt-3 border-t border-violet-200/60 pt-3">
                  <div class="flex items-start gap-2 text-[12px] text-[#475569]">
                    <span class="mt-0.5 text-violet-500">ℹ</span>
                    <div>
                      <p class="mb-1">The agent gets its own cloud sandbox: it reads and edits files, runs commands, installs and tests there (<strong>CODE_*</strong>), writes and runs scripts (<strong>EXECUTE_SCRIPT</strong>), uses a browser (<strong>BROWSER_*</strong>), and calls an assigned service's API directly with <strong>CALL_SERVICE_API</strong> when no dedicated tool covers the endpoint. A sandbox starts only when the agent first uses one of these tools.</p>
                      <p class="text-[#94A3B8]">Only services assigned to this agent are reachable. Credentials stay on the server.</p>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Service Setup (was "Builder Mode") -->
              <div class="capability-card rounded-xl border transition-colors" :class="serviceSetupEnabled ? 'border-amber-300 bg-gradient-to-r from-amber-50 to-orange-50' : 'border-[#E5E7EB] bg-white'">
                <div class="flex items-center justify-between gap-3">
                  <div class="flex items-center gap-3">
                    <span class="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-amber-100 text-amber-600">
                      <PlugZap :size="18" :stroke-width="2" />
                    </span>
                    <div>
                      <div class="text-[13.5px] font-semibold text-[#0F172A]">Service Setup</div>
                      <div class="mt-0.5 text-[12px] text-[#64748B]">Let the agent register new sign-in providers (admins only).</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    :aria-checked="serviceSetupEnabled"
                    @click="serviceSetupEnabled = !serviceSetupEnabled"
                    :class="['relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-2', serviceSetupEnabled ? 'bg-amber-500' : 'bg-gray-300']"
                  >
                    <span :class="['inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform', serviceSetupEnabled ? 'translate-x-6' : 'translate-x-1']" />
                  </button>
                </div>
                <div v-if="serviceSetupEnabled" class="mt-3 border-t border-amber-200/60 pt-3">
                  <div class="flex items-start gap-2 text-[12px] text-[#475569]">
                    <span class="mt-0.5 text-amber-500">ℹ</span>
                    <div>
                      <p class="mb-1">For an admin, the agent can use <strong>REGISTER_OAUTH_PROVIDER</strong> to add a new OAuth provider. Asking someone to connect an account is the <strong>Connect accounts in chat</strong> switch below.</p>
                      <p class="text-[#94A3B8]">The agent never sees the actual credentials. New providers are created disabled until client credentials are added.</p>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Connect accounts in chat (CONNECT_SERVICE) -->
              <div class="capability-card rounded-xl border transition-colors" :class="connectInChatEnabled ? 'border-emerald-300 bg-gradient-to-r from-emerald-50 to-teal-50' : 'border-[#E5E7EB] bg-white'">
                <div class="flex items-center justify-between gap-3">
                  <div class="flex items-center gap-3">
                    <span class="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-emerald-100 text-emerald-600">
                      <Link2 :size="18" :stroke-width="2" />
                    </span>
                    <div>
                      <div class="text-[13.5px] font-semibold text-[#0F172A]">Connect accounts in chat</div>
                      <div class="mt-0.5 text-[12px] text-[#64748B]">Let the agent offer a one-click sign-in card when an account it needs isn't connected.</div>
                    </div>
                  </div>
                  <button
                    id="connect-in-chat-switch"
                    type="button"
                    role="switch"
                    :aria-checked="connectInChatEnabled"
                    aria-label="Connect accounts in chat"
                    @click="connectInChatEnabled = !connectInChatEnabled"
                    :class="['relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2', connectInChatEnabled ? 'bg-emerald-600' : 'bg-gray-300']"
                  >
                    <span :class="['inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform', connectInChatEnabled ? 'translate-x-6' : 'translate-x-1']" />
                  </button>
                </div>
                <div class="mt-3 border-t pt-3" :class="connectInChatEnabled ? 'border-emerald-200/60' : 'border-[#E5E7EB]'">
                  <div class="flex items-start gap-2 text-[12px] text-[#475569]">
                    <span class="mt-0.5" :class="connectInChatEnabled ? 'text-emerald-500' : 'text-[#94A3B8]'">ℹ</span>
                    <p v-if="connectInChatEnabled">The agent can use <strong>CONNECT_SERVICE</strong> to post an authorization link in the conversation. The user still approves on the provider's own sign-in screen.</p>
                    <p v-else>The agent won't start a connection from the chat. It will ask the user to connect the account on the Connectors page instead.</p>
                  </div>
                </div>
              </div>

              <!-- Canvas Mode -->
              <div class="capability-card rounded-xl border transition-colors" :class="canvasModeEnabled ? 'border-sky-300 bg-gradient-to-r from-sky-50 to-cyan-50' : 'border-[#E5E7EB] bg-white'">
                <div class="flex items-center justify-between gap-3">
                  <div class="flex items-center gap-3">
                    <span class="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-sky-100 text-sky-600">
                      <LayoutTemplate :size="18" :stroke-width="2" />
                    </span>
                    <div>
                      <div class="text-[13.5px] font-semibold text-[#0F172A]">Canvas Mode</div>
                      <div class="mt-0.5 text-[12px] text-[#64748B]">Always run in Canvas mode so the agent can design + preview pages — even when driven headlessly over WebSocket.</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    :aria-checked="canvasModeEnabled"
                    @click="canvasModeEnabled = !canvasModeEnabled"
                    :class="['relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-sky-500 focus:ring-offset-2', canvasModeEnabled ? 'bg-sky-600' : 'bg-gray-300']"
                  >
                    <span :class="['inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform', canvasModeEnabled ? 'translate-x-6' : 'translate-x-1']" />
                  </button>
                </div>
                <div v-if="canvasModeEnabled" class="mt-3 border-t border-sky-200/60 pt-3">
                  <div class="flex items-start gap-2 text-[12px] text-[#475569]">
                    <span class="mt-0.5 text-sky-500">ℹ</span>
                    <div>
                      <p class="mb-1">The agent's Canvas design + live-preview tools (e.g. <strong>OPEN_CANVAS_PREVIEW</strong>) are exposed on every turn and the Canvas prompt loads automatically.</p>
                      <p class="text-[#94A3B8]">Turn this on when another application operates the agent headlessly over WebSocket — there's no chat composer to toggle Canvas per message.</p>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Workflows (the WORKFLOW_* tools; ADM-1358) -->
              <div class="capability-card rounded-xl border transition-colors" :class="workflowsEnabled ? 'border-indigo-300 bg-gradient-to-r from-indigo-50 to-violet-50' : 'border-[#E5E7EB] bg-white'">
                <div class="flex items-center justify-between gap-3">
                  <div class="flex items-center gap-3">
                    <span class="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-indigo-100 text-indigo-600">
                      <Workflow :size="18" :stroke-width="2" />
                    </span>
                    <div>
                      <div class="text-[13.5px] font-semibold text-[#0F172A]">Workflows</div>
                      <div class="mt-0.5 text-[12px] text-[#64748B]">Let the agent build, check, publish, run and manage workflows for the person chatting.</div>
                    </div>
                  </div>
                  <button
                    id="workflows-switch"
                    type="button"
                    role="switch"
                    :aria-checked="workflowsEnabled"
                    aria-label="Workflows"
                    @click="workflowsEnabled = !workflowsEnabled"
                    :class="['relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2', workflowsEnabled ? 'bg-indigo-600' : 'bg-gray-300']"
                  >
                    <span :class="['inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform', workflowsEnabled ? 'translate-x-6' : 'translate-x-1']" />
                  </button>
                </div>
                <div class="mt-3 border-t pt-3" :class="workflowsEnabled ? 'border-indigo-200/60' : 'border-[#E5E7EB]'">
                  <div class="flex items-start gap-2 text-[12px] text-[#475569]">
                    <span class="mt-0.5" :class="workflowsEnabled ? 'text-indigo-500' : 'text-[#94A3B8]'">ℹ</span>
                    <p v-if="workflowsEnabled">The agent has every workflow tool: it lists and reads workflows, builds and checks a draft, publishes it, runs it, reads its runs and schedules, and sets which apps may call it. It reaches only the workflows the person chatting may reach, and asks before it publishes, runs or lets an app in.</p>
                    <p v-else>The agent has no workflow tools. It will point the person to the Workflow Builder instead.</p>
                  </div>
                </div>
              </div>

              <!-- Video Studio (ADM-1358) -->
              <div class="capability-card rounded-xl border transition-colors" :class="videoStudioEnabled ? 'border-rose-300 bg-gradient-to-r from-rose-50 to-white' : 'border-[#E5E7EB] bg-white'">
                <div class="flex items-center justify-between gap-3">
                  <div class="flex items-center gap-3">
                    <span class="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-rose-100 text-rose-600">
                      <Clapperboard :size="18" :stroke-width="2" />
                    </span>
                    <div>
                      <div class="text-[13.5px] font-semibold text-[#0F172A]">Video Studio</div>
                      <div class="mt-0.5 text-[12px] text-[#64748B]">Let the agent make and edit videos, images and audio with every Video Studio tool.</div>
                    </div>
                  </div>
                  <button
                    id="video-studio-switch"
                    type="button"
                    role="switch"
                    :aria-checked="videoStudioEnabled"
                    aria-label="Video Studio"
                    :disabled="videoStudioLocked"
                    :title="videoStudioLocked ? 'Always on for the Video Studio agent.' : ''"
                    @click="videoStudioEnabled = !videoStudioEnabled"
                    :class="['relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-rose-500 focus:ring-offset-2', videoStudioLocked ? 'cursor-not-allowed opacity-70' : 'cursor-pointer', videoStudioEnabled ? 'bg-rose-600' : 'bg-gray-300']"
                  >
                    <span :class="['inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform', videoStudioEnabled ? 'translate-x-6' : 'translate-x-1']" />
                  </button>
                </div>
                <div class="mt-3 border-t pt-3" :class="videoStudioEnabled ? 'border-rose-200/60' : 'border-[#E5E7EB]'">
                  <div class="flex items-start gap-2 text-[12px] text-[#475569]">
                    <span class="mt-0.5" :class="videoStudioEnabled ? 'text-rose-500' : 'text-[#94A3B8]'">ℹ</span>
                    <p v-if="videoStudioLocked">Always on for the Video Studio agent.</p>
                    <p v-else-if="videoStudioEnabled">The agent has every Video Studio tool: it makes and edits videos, runs recipes, storyboards, explainers, ads and characters, and quotes the price first. It uses its video model, or the platform default, and asks before anything that spends.</p>
                    <p v-else>The agent has no Video Studio tools. It will point the person to Video Studio instead.</p>
                  </div>
                </div>
              </div>

              <!-- Training Data (ADM-1358) -->
              <div class="capability-card rounded-xl border transition-colors" :class="trainingDataEnabled ? 'border-emerald-300 bg-gradient-to-r from-emerald-50 to-white' : 'border-[#E5E7EB] bg-white'">
                <div class="flex items-center justify-between gap-3">
                  <div class="flex items-center gap-3">
                    <span class="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-emerald-100 text-emerald-600">
                      <Database :size="18" :stroke-width="2" />
                    </span>
                    <div>
                      <div class="text-[13.5px] font-semibold text-[#0F172A]">Training Data</div>
                      <div class="mt-0.5 text-[12px] text-[#64748B]">Let the agent work in the Training Data app: projects, labelling, training, deploying, cameras and streams.</div>
                    </div>
                  </div>
                  <button
                    id="training-data-switch"
                    type="button"
                    role="switch"
                    :aria-checked="trainingDataEnabled"
                    aria-label="Training Data"
                    :disabled="trainingDataLocked"
                    :title="trainingDataLocked ? 'Always on for the Training Assistant.' : ''"
                    @click="trainingDataEnabled = !trainingDataEnabled"
                    :class="['relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2', trainingDataLocked ? 'cursor-not-allowed opacity-70' : 'cursor-pointer', trainingDataEnabled ? 'bg-emerald-600' : 'bg-gray-300']"
                  >
                    <span :class="['inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform', trainingDataEnabled ? 'translate-x-6' : 'translate-x-1']" />
                  </button>
                </div>
                <div class="mt-3 border-t pt-3" :class="trainingDataEnabled ? 'border-emerald-200/60' : 'border-[#E5E7EB]'">
                  <div class="flex items-start gap-2 text-[12px] text-[#475569]">
                    <span class="mt-0.5" :class="trainingDataEnabled ? 'text-emerald-500' : 'text-[#94A3B8]'">ℹ</span>
                    <p v-if="trainingDataLocked">Always on for the Training Assistant.</p>
                    <p v-else-if="trainingDataEnabled">The agent has every Training Data tool: projects and photos, labelling, datasets, training runs, evaluations, approvals, every way of deploying, streams, batches, cameras and recordings. It acts with the person's own role in each project and asks before it spends or changes what is deployed.</p>
                    <p v-else>The agent has no Training Data tools. It will point the person to the Training Data app instead.</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <div class="primary-grid">
      <!-- CARD 1 — Tool Permissions & Approvals (the tools chosen in Step 4) -->
      <section class="config-card permissions-card">
        <div class="flex items-start gap-3">
          <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-violet-50 text-violet-600">
            <ShieldCheck :size="21" :stroke-width="2" />
          </span>
          <div>
            <h3 class="text-[15px] font-semibold text-[#0F172A] admin-section-title">Tool Permissions &amp; Approvals</h3>
            <p class="mt-1 text-[12.5px] leading-5 text-[#64748B]">Decide when this agent needs human approval for the tools you selected.</p>
          </div>
        </div>

        <label class="mt-3 flex items-center justify-between gap-3 rounded-lg bg-[#F8FAFC] px-3 py-2">
          <span class="text-[12px] font-medium text-[#334155]">Require approval for actions above</span>
          <select v-model="riskCeiling" class="control !w-[140px] !py-1.5">
            <option value="low">Low impact</option>
            <option value="medium">Medium impact</option>
            <option value="high">High impact</option>
            <option value="critical">Critical only</option>
          </select>
        </label>

        <label class="mt-2 flex items-center justify-between gap-3 rounded-lg bg-[#F8FAFC] px-3 py-2">
          <span class="text-[12px] font-medium text-[#334155]">Approval from</span>
          <select v-model="approverRole" class="control !w-[160px] !py-1.5">
            <option value="agent_owner">Agent owner</option>
            <option value="org_owner">Organization owners</option>
            <option value="workspace_admin">Workspace admins</option>
          </select>
        </label>

        <div class="mt-3 flex items-center justify-between">
          <p class="policy-sec !mb-0">Per-tool approval</p>
          <div v-if="toolTotalPages > 1" class="flex items-center gap-1.5">
            <button class="pg-btn" :disabled="toolPage <= 1" @click="toolPage--"><ChevronRight :size="13" class="rotate-180" /></button>
            <span class="text-[11px] text-[#64748B]">{{ toolPage }}/{{ toolTotalPages }}</span>
            <button class="pg-btn" :disabled="toolPage >= toolTotalPages" @click="toolPage++"><ChevronRight :size="13" /></button>
          </div>
        </div>
        <ul class="mt-1.5 min-h-[132px] divide-y divide-[#F2F4F7]">
          <li v-for="row in pagedSelectedRows" :key="row.key" class="flex items-center gap-2.5 py-1.5">
            <span class="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#F1F5F9] text-[#64748B]"><Wrench :size="13" :stroke-width="2" /></span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-[12px] font-medium text-[#0F172A]">{{ row.label }}</span>
              <span class="block truncate text-[10px] text-[#98A2B3]">{{ row.name }}</span>
            </span>
            <span v-if="row.locked" class="perm-locked"><Lock :size="11" :stroke-width="2.4" /> Blocked</span>
            <select aria-label="Select an option" v-else class="control !w-[132px] !py-1" :value="row.agent" @change="setAgentToolPerm(row.key, $event.target.value)">
              <option value="">{{ row.org === 'ask' ? 'Inherit · Ask' : 'Inherit · Allow' }}</option>
              <option value="ask">Ask approval</option>
              <option value="deny">Block</option>
            </select>
          </li>
          <li v-if="!selectedToolRows.length" class="py-6 text-center text-[12px] text-[#98A2B3]">
            No tools selected yet — pick tools in the <button class="link-btn inline" @click="emit('open-step', 'tools')">Knowledge &amp; Tools</button> step first.
          </li>
        </ul>

        <div class="mt-4 border-t border-[#F2F4F7] pt-3">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-wrap items-center gap-2">
              <span class="prev-chip bg-amber-50 text-amber-600">{{ previewStats.by.ask || 0 }} approval</span>
              <span class="prev-chip bg-red-50 text-red-600">{{ previewStats.by.block || 0 }} blocked</span>
              <span class="text-[11px] text-[#98A2B3]">· {{ previewStats.total }} agent rule(s)</span>
            </div>
            <div class="flex items-center gap-3">
              <button class="link-btn" @click="go(shell.agentPage(agent.id, 'guardrails'))">Manage guardrails <ChevronRight :size="14" /></button>
              <button class="link-btn" @click="openRulesModal">View all rules <ChevronRight :size="15" /></button>
            </div>
          </div>
        </div>
      </section>

      <!-- CARD 2 — Guardrails (boundaries the agent must always follow) -->
      <section class="config-card guardrails-card">
        <div class="flex items-start gap-3">
          <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
            <ShieldCheck :size="21" :stroke-width="2" />
          </span>
          <div>
            <h3 class="text-[15px] font-semibold text-[#0F172A] admin-section-title">Guardrails</h3>
            <p class="mt-1 text-[12.5px] leading-5 text-[#64748B]">Boundaries the agent must always follow.</p>
          </div>
        </div>

        <p class="mt-3 rounded-lg bg-[#F8FAFC] px-3 py-2 text-[11px] leading-5 text-[#64748B]">
          Org policy is the safety floor — agent rules can only make it <strong>stricter</strong>, never weaker.
        </p>

        <p class="mt-4 text-[11.5px] leading-5 text-[#64748B]">
          Behavioral rules, blocked tools, external-write control, approvals, checkpoints and escalation
          are managed on the agent’s dedicated Guardrails page.
        </p>
        <button class="link-btn mt-3" @click="go(shell.agentPage(agent.id, 'guardrails'))">Manage guardrails <ChevronRight :size="14" /></button>
      </section>

    </div>

    <div class="secondary-grid">
      <section class="config-card spending-card">
        <div class="flex items-start gap-3">
          <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-orange-50 text-orange-600">
            <CircleDollarSign :size="21" :stroke-width="2" />
          </span>
          <div>
            <h3 class="text-[15px] font-semibold text-[#0F172A] admin-section-title">Spending Limits</h3>
            <p class="mt-1 text-[12.5px] leading-5 text-[#64748B]">Cap how much this agent can spend. Enforced by Budgets.</p>
          </div>
        </div>

        <div class="mt-5 space-y-4">
          <label class="field-row">
            <span>Per day</span>
            <div class="money-input"><span>$</span><input v-model="budgetPerDay" class="control !pl-5" inputmode="decimal" placeholder="No limit" /></div>
          </label>
        </div>

        <div class="mt-4 flex items-center justify-between border-t border-[#F2F4F7] pt-3">
          <div class="flex items-center gap-4">
            <button class="link-btn" @click="shell.openUserPage('/dashboard/budgets', go)">Budgets <ChevronRight :size="14" /></button>
            <!-- Re-homed from the removed Action Limits card so the activity telemetry stays reachable. -->
            <button class="link-btn" @click="openUsageModal">View usage <ChevronRight :size="15" /></button>
          </div>
          <button class="save-limit" :disabled="budgetSaving || !agent.id" @click="saveAgentBudget">{{ budgetSaving ? 'Saving…' : 'Save limit' }}</button>
        </div>
      </section>

      <section class="config-card planning-card">
        <div class="flex items-start gap-3">
          <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
            <ListChecks :size="21" :stroke-width="2" />
          </span>
          <div>
            <h3 class="text-[15px] font-semibold text-[#0F172A] admin-section-title">Planning</h3>
            <p class="mt-1 text-[12.5px] leading-5 text-[#64748B]">Whether the agent drafts a plan before running a complex task.</p>
          </div>
        </div>

        <div class="mt-5 space-y-4">
          <div class="field-row">
            <span>Planning gate
              <small class="block text-[11px] font-normal text-[#94A3B8]">Plans tasks that meet the complexity threshold. Simpler tasks run directly; in manual mode a risky step still asks first.</small>
            </span>
            <div class="flex shrink-0 items-center gap-3">
              <label v-if="planningGateEnabled" class="flex items-center gap-1.5 whitespace-nowrap text-[12px] font-medium text-[#64748B]">
                Complex when ops ≥
                <input v-model="planningMinSteps" class="control !w-[64px] !py-1 text-center" type="number" min="1" placeholder="3"
                       title="Number of operations at/above which a task is treated as complex and earns a plan. Blank = default (3)." />
              </label>
              <button
                type="button"
                role="switch"
                :aria-checked="planningGateEnabled"
                @click="planningGateEnabled = !planningGateEnabled"
                :class="['relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-sky-500 focus:ring-offset-2', planningGateEnabled ? 'bg-sky-600' : 'bg-gray-300']"
              >
                <span :class="['inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform', planningGateEnabled ? 'translate-x-6' : 'translate-x-1']" />
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>

    <div class="summary-wrap">
      <section class="config-card summary-card">
        <div class="flex items-start gap-3">
          <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-600">
            <Sparkles :size="21" :stroke-width="2" />
          </span>
          <div>
            <h3 class="text-[15px] font-semibold text-[#0F172A] admin-section-title">Autonomy Summary</h3>
            <p class="mt-1 text-[12.5px] leading-5 text-[#64748B]">A plain-language summary of how your agent will operate.</p>
          </div>
        </div>

        <div class="summary-grid">
          <p>Your agent will <strong class="text-[#2563EB]">{{ summaryMode }}</strong>.</p>
          <p>It can spend up to <strong class="text-[#2563EB]">{{ budgetPerDay ? '$' + budgetPerDay : 'unlimited' }}</strong> per day.</p>
          <p>It will follow <strong class="text-[#2563EB]">{{ activeGuardrailCount }} guardrails</strong> and ask for approval on <strong class="text-[#0F172A]">{{ riskCeiling }}</strong> impact actions.</p>
        </div>

        <div class="summary-actions">
          <span class="inline-flex items-center gap-2 rounded-lg bg-[#E6F7EE] px-3 py-2 text-[13px] font-semibold text-[#027A48]">
            <CheckCircle2 :size="16" :stroke-width="2.4" /> Configuration looks good
          </span>
          <button class="test-btn" @click="go(shell.agentPage(agent.id, 'monitor'))">
            <Play :size="15" :stroke-width="2" /> Test these settings
          </button>
        </div>
      </section>
    </div>
    <!-- Action usage — effective limits + real activity (TurnTelemetry) -->
    <Teleport to="body">
      <div v-if="usageModalOpen" class="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/45 px-5 py-8 backdrop-blur-sm" @click.self="usageModalOpen = false">
        <section role="dialog" aria-modal="true" tabindex="-1" aria-labelledby="admin-dialog-autonomysafetystep-13" class="flex max-h-[86vh] w-full max-w-[620px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl admin-dialog">
          <header class="flex items-center justify-between gap-4 border-b border-[#F1F5F9] px-6 py-4">
            <div>
              <h3 id="admin-dialog-autonomysafetystep-13" class="text-[17px] font-bold text-[#0F172A] admin-section-title">Action usage</h3>
              <p class="text-[12.5px] text-[#64748B]">Recent activity for this agent.</p>
            </div>
            <button class="rules-close" aria-label="Close" @click="usageModalOpen = false"><X :size="20" :stroke-width="1.8" /></button>
          </header>
          <div class="flex-1 overflow-y-auto px-6 py-5">
            <div v-if="usageLoading" class="py-10 text-center text-[13px] text-[#98A2B3]">Loading usage…</div>
            <div v-else-if="!usage" class="py-10 text-center text-[13px] text-[#98A2B3]">No usage recorded yet. Run the agent to see activity.</div>
            <template v-else>
              <div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div class="stat admin-metric">
                  <p class="stat-k">Runs today</p>
                  <p class="stat-v">{{ usage.today.runs }}</p>
                </div>
                <div class="stat admin-metric">
                  <p class="stat-k">Avg actions / run</p>
                  <p class="stat-v">{{ usage.today.avg_actions }}</p>
                </div>
                <div class="stat admin-metric">
                  <p class="stat-k">Peak actions</p>
                  <p class="stat-v">{{ usage.today.max_actions }}</p>
                </div>
              </div>

              <div class="mt-5 flex items-center justify-between">
                <p class="policy-sec !mb-0">Recent runs <span class="font-normal normal-case text-[#98A2B3]">({{ usage.recent_total }})</span></p>
                <div v-if="usageTotalPages > 1" class="flex items-center gap-1.5">
                  <button aria-label="Refresh" class="pg-btn" :disabled="usagePage <= 1 || usageLoading" @click="loadUsage(usagePage - 1)"><ChevronRight :size="13" class="rotate-180" /></button>
                  <span class="text-[11px] text-[#64748B]">{{ usagePage }}/{{ usageTotalPages }}</span>
                  <button aria-label="Refresh" class="pg-btn" :disabled="usagePage >= usageTotalPages || usageLoading" @click="loadUsage(usagePage + 1)"><ChevronRight :size="13" /></button>
                </div>
              </div>
              <ul class="mt-2 divide-y divide-[#F2F4F7]">
                <li v-for="(r, i) in usage.recent" :key="i" class="flex items-center gap-3 py-2 text-[12px]">
                  <span class="w-[104px] shrink-0 text-[#98A2B3]">{{ fmtWhen(r.at) }}</span>
                  <span class="flex-1 truncate text-[#334155]">{{ r.stop_reason || 'completed' }}</span>
                  <span class="shrink-0 text-[#98A2B3]">{{ fmtDur(r.duration_ms) }}</span>
                  <span class="w-[92px] shrink-0 text-right font-semibold text-[#0F172A]">{{ r.actions }} action{{ r.actions === 1 ? '' : 's' }}</span>
                </li>
                <li v-if="!usage.recent.length" class="py-4 text-center text-[12px] text-[#98A2B3]">No runs yet.</li>
              </ul>
            </template>
          </div>
          <footer class="flex items-center justify-end gap-3 border-t border-[#F1F5F9] px-6 py-4">
            <button class="rules-secondary" @click="usageModalOpen = false">Close</button>
          </footer>
        </section>
      </div>
    </Teleport>

    <!-- View all approval rules — the agent's complete effective policy, paginated -->
    <Teleport to="body">
      <div v-if="rulesModalOpen" class="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/45 px-5 py-8 backdrop-blur-sm" @click.self="rulesModalOpen = false">
        <section role="dialog" aria-modal="true" tabindex="-1" aria-labelledby="admin-dialog-autonomysafetystep-14" class="flex max-h-[86vh] w-full max-w-[680px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl admin-dialog">
          <header class="flex items-center justify-between gap-4 border-b border-[#F1F5F9] px-6 py-4">
            <div>
              <h3 id="admin-dialog-autonomysafetystep-14" class="text-[17px] font-bold text-[#0F172A] admin-section-title">Approval &amp; guardrail rules</h3>
              <p class="text-[12.5px] text-[#64748B]">This agent's own rules — {{ allRules.length }} rule(s).</p>
            </div>
            <button class="rules-close" aria-label="Close" @click="rulesModalOpen = false"><X :size="20" :stroke-width="1.8" /></button>
          </header>
          <div class="flex-1 divide-y divide-[#F1F5F9] overflow-y-auto">
            <div v-if="rulesLoading" class="px-6 py-10 text-center text-[13px] text-[#98A2B3]">Loading rules…</div>
            <div v-else-if="!allRules.length" class="px-6 py-10 text-center text-[13px] text-[#98A2B3]">No agent-specific rules yet.</div>
            <div v-for="(r, i) in pagedRules" :key="i" class="flex items-start gap-3 px-6 py-3">
              <span class="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg" :class="ruleKindClass(r.kind)"><ShieldCheck :size="16" :stroke-width="2" /></span>
              <div class="min-w-0 flex-1">
                <p class="text-[13px] font-medium text-[#0F172A]">{{ r.label }}</p>
                <p v-if="r.detail" class="text-[11.5px] text-[#98A2B3]">{{ r.detail }}</p>
                <p class="mt-0.5 text-[10.5px] text-[#B0B7C3]">key: {{ r.key }}</p>
              </div>
              <div class="flex shrink-0 flex-col items-end gap-1">
                <span class="rounded-full px-2 py-0.5 text-[10.5px] font-semibold" :class="ruleKindClass(r.kind)">{{ actionLabel(r.action) }}</span>
                <span class="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold capitalize text-slate-500">{{ r.source }}</span>
              </div>
            </div>
          </div>
          <footer class="flex items-center justify-between gap-3 border-t border-[#F1F5F9] px-6 py-4">
            <div v-if="rulesTotalPages > 1" class="flex items-center gap-1.5">
              <button class="rules-pg" :disabled="rulesPage <= 1" @click="rulesPage--"><ChevronRight :size="14" class="rotate-180" /></button>
              <span class="text-[12px] text-[#64748B]">Page {{ rulesPage }} of {{ rulesTotalPages }}</span>
              <button class="rules-pg" :disabled="rulesPage >= rulesTotalPages" @click="rulesPage++"><ChevronRight :size="14" /></button>
            </div>
            <span v-else class="text-[12px] text-[#98A2B3]">{{ allRules.length }} rule(s)</span>
            <button class="rules-secondary" @click="rulesModalOpen = false">Close</button>
          </footer>
        </section>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  Clapperboard,
  Code2,
  Database,
  Hand,
  LayoutTemplate,
  Link2,
  ListChecks,
  Lock,
  Play,
  PlugZap,
  ShieldCheck,
  Sparkles,
  Workflow,
  Wrench,
  X,
  Zap,
} from 'lucide-vue-next'
import api from '../../services/api'
import { notify } from '@/composables/useNotify'
import { useEditorShell } from '../../composables/editorShell'
import { normalizeRunMode, isAutonomous } from '../../composables/agentModes'

// The agent draft this step edits, the parent's own object (v-model:agent): the step changes its fields.
const agent = defineModel('agent', { type: Object, required: true })
const router = useRouter()
const go = (to) => router.push(to)
const shell = useEditorShell()
// Another step of THIS editor is asked for, not navigated to: the editor is already on its own route, so
// a push to `?step=tools` is a no-op whenever the URL already says so (arrived from the Overview's Tools
// card, then stepped forward to here) — and the link did nothing.
const emit = defineEmits(['open-step'])

const effectiveGuardrails = ref([])
// "View all rules" modal — the agent's complete EFFECTIVE policy (risk ceiling + external-write +
// forbidden tools + per-tool ask/deny + guardrails), paginated 10 per page.
const allRules = ref([])
const rulesModalOpen = ref(false)
const rulesLoading = ref(false)
const RULES_PAGE_SIZE = 10
const rulesPage = ref(1)
const rulesTotalPages = computed(() => Math.max(1, Math.ceil(allRules.value.length / RULES_PAGE_SIZE)))
const pagedRules = computed(() => allRules.value.slice((rulesPage.value - 1) * RULES_PAGE_SIZE, rulesPage.value * RULES_PAGE_SIZE))
function openRulesModal() {
  rulesPage.value = 1
  rulesModalOpen.value = true
  if (!allRules.value.length && agent.value.id) {
    rulesLoading.value = true
    loadGuardrails().finally(() => { rulesLoading.value = false })
  }
}
function ruleKindClass(kind) {
  if (kind === 'block') return 'bg-red-50 text-red-600'
  if (kind === 'approval') return 'bg-amber-50 text-amber-600'
  if (kind === 'behavioral') return 'bg-violet-50 text-violet-600'
  return 'bg-slate-100 text-slate-500'
}
function actionLabel(action) {
  return { ask: 'Ask approval', block: 'Block', guardrail: 'Guardrail', allow: 'Allow' }[action] || action
}

const runModes = [
  { key: 'manual', title: 'Manual', desc: 'Agent asks every time before taking action.', icon: Hand, iconClass: 'text-violet-600' },
  { key: 'autonomous', title: 'Autonomous', desc: 'Agent acts automatically within defined guardrails.', icon: Zap, iconClass: 'text-emerald-600' },
]
const policy = computed({
  // READ-ONLY getter: a missing/invalid policy reads as a fresh {} and is never written back. It used
  // to assign `agent.agent_policy = {}` on read, so merely rendering this step made the draft differ
  // from the server copy. Every writer below goes through the setter with a whole new object.
  get() {
    const p = agent.value.agent_policy
    return (p && typeof p === 'object' && !Array.isArray(p)) ? p : {}
  },
  set(value) {
    agent.value.agent_policy = value
  },
})

const runMode = computed({
  get: () => normalizeRunMode(agent.value.agent_run_mode),
  set: (value) => { agent.value.agent_run_mode = normalizeRunMode(value) },
})
const riskCeiling = computed({
  get: () => policy.value.risk_ceiling || 'high',
  set: (value) => { policy.value = { ...policy.value, risk_ceiling: value } },
})
// Approval routing — who approves when an action is gated (agent_policy.approver_role).
const approverRole = computed({
  get: () => policy.value.approver_role || 'agent_owner',
  set: (value) => { policy.value = { ...policy.value, approver_role: value } },
})
// Behavioral guardrails are now edited on the dedicated Guardrails page; step 5 only SUMMARIZES them.
// Legacy opaque keys map to sentences on read so old data displays as readable rules.
const GUARDRAIL_KEY_MAP = {
  no_external_email: 'Do not send external emails',
  no_pricing_changes: 'Do not modify pricing',
  respect_privacy: 'Respect data privacy policies',
}
const normGuardrail = (g) => GUARDRAIL_KEY_MAP[g] || g
const agentGuardrailsList = computed(() => (policy.value.guardrails || []).map(normGuardrail))
// Effective-policy preview counts (from the merged rules loaded via loadGuardrails).
const previewStats = computed(() => {
  const by = {}, src = {}
  for (const r of allRules.value) { by[r.action] = (by[r.action] || 0) + 1; src[r.source] = (src[r.source] || 0) + 1 }
  return { by, src, total: allRules.value.length }
})

// ── Per-agent Tool Permissions (tighten-only against the org floor) ──
const orgToolPerms = ref({})   // { TOOL: allow|ask|deny } — the org floor (loaded from the endpoint)
const _PERM_RANK = { allow: 0, ask: 1, deny: 2 }
const agentToolPerms = computed(() => policy.value.tool_permissions || {})
function setAgentToolPerm(tool, value) {
  const org = String(orgToolPerms.value[tool] || '').toLowerCase()
  if (org === 'deny') return                                    // org floor locks it — cannot change
  const v = String(value || '').toLowerCase()
  const cur = { ...(policy.value.tool_permissions || {}) }
  // Never let the agent WEAKEN the floor: only 'ask'/'deny' (tighten) or '' (inherit) are stored.
  if (v === 'ask' || v === 'deny') cur[tool] = v
  else delete cur[tool]                                         // inherit
  policy.value = { ...policy.value, tool_permissions: cur }
}

// ── Resolve the tools the user selected in Step 4 (agent.tool_ids) so Card 1 lists THOSE tools ──
//
// The agent record already carries its tools in full (`tools`: id, name, display_name — the agent
// serializer's ToolDefinitionSerializer), and every save refreshes it. So the names come from there; the
// whole tool catalog (every page of /tools/definitions/) is fetched only when an id is not on the record,
// which is a picked-but-not-yet-saved tool. It used to be fetched on every visit to this step.
const toolDefsById = ref({})
const recordToolsById = computed(() => {
  const map = {}
  for (const t of (Array.isArray(agent.value.tools) ? agent.value.tools : [])) if (t && t.id != null && t.name) map[t.id] = t
  return map
})
const toolById = (id) => recordToolsById.value[id] || toolDefsById.value[id]
let catalogRequested = false
function ensureToolDefs() {
  if (catalogRequested) return
  const missing = (agent.value.tool_ids || []).some(id => !toolById(id))
  if (!missing) return
  catalogRequested = true
  loadToolDefs()
}
async function loadToolDefs() {
  try {
    let all = [], next = '/tools/definitions/', guard = 0
    while (next && guard++ < 60) {
      const r = await api.get(next)
      const d = r.data
      if (Array.isArray(d)) { all = all.concat(d); break }
      all = all.concat(d.results || [])
      if (d.next) { const u = new URL(d.next, window.location.origin); next = u.pathname.replace(/^\/api/, '') + u.search }
      else next = null
    }
    const map = {}
    for (const t of all) map[t.id] = t
    toolDefsById.value = map
  } catch (e) { toolDefsById.value = {}; catalogRequested = false }
}
const selectedTools = computed(() => (agent.value.tool_ids || []).map(id => toolById(id)).filter(Boolean))
function _permRow(name, label) {
  const key = String(name).toUpperCase()
  return {
    key, name, label: label || name,
    org: String(orgToolPerms.value[key] || '').toLowerCase(),
    agent: String(agentToolPerms.value[key] || '').toLowerCase(),
    locked: String(orgToolPerms.value[key] || '').toLowerCase() === 'deny',
  }
}
const selectedToolRows = computed(() => selectedTools.value.map(t => _permRow(t.name, t.display_name || t.name)))
// Paginate the per-tool list at 3 rows/page (keeps the card compact).
const TOOL_PAGE_SIZE = 3
const toolPage = ref(1)
const toolTotalPages = computed(() => Math.max(1, Math.ceil(selectedToolRows.value.length / TOOL_PAGE_SIZE)))
const pagedSelectedRows = computed(() => {
  const start = (toolPage.value - 1) * TOOL_PAGE_SIZE
  return selectedToolRows.value.slice(start, start + TOOL_PAGE_SIZE)
})
// Platform ceiling for "max actions per run" (= max steps / tool iterations). Model B: the agent may only
// TIGHTEN below the platform ceiling; when the platform admin set nothing, that ceiling IS the absolute
// default (500). The platform value may itself exceed the absolute (admin is unbounded), so the agent cap
// = the platform value if set, else the absolute default.
// Empty = inherit the system default (env fallback). Only a positive number is stored as an override.
// `max` (when given) clamps the value so a user can never store more than the platform/absolute ceiling.
function _setLimit(key, value, max) {
  const n = Number(value)
  const p = { ...policy.value }
  if (Number.isFinite(n) && n > 0) p[key] = (max && n > max) ? max : n
  else delete p[key]
  policy.value = p
}
// Planning gate — the admin switch (agent_policy.planning_gate_enabled). ON (default): a complex multi-step
// task plans first; a simple task always runs straight through. OFF: every task runs straight through
// (manual mode's approvals are independent and still apply). ON is the default, so it stores nothing.
const planningGateEnabled = computed({
  get: () => policy.value.planning_gate_enabled !== false,
  set: (value) => {
    const p = { ...policy.value }
    if (value) delete p.planning_gate_enabled
    else p.planning_gate_enabled = false
    policy.value = p
  },
})
// The operation-count at/above which a task earns a plan (agent_policy.planning_min_steps, default 3).
const planningMinSteps = computed({
  get: () => policy.value.planning_min_steps ?? '',
  set: (value) => _setLimit('planning_min_steps', value),
})
// Advanced execution controls (mapped from the legacy "Code Mode" / "Builder Mode" fields).
// The shared Let's Code Coding Agent (built-in key `lets-code`) works only in a project's sandbox.
const isCodingAgent = computed(() => !!agent.value.is_builtin_agent && agent.value.builtin_key === 'lets-code')
// The Platform Super Agent holds everything without assignment, these tools included (ADM-1530).
const isSuperAgent = computed(() => !!agent.value.is_platform_super_agent)
const codeModeEnabled = computed({
  get: () => !!agent.value.code_mode_enabled,
  set: (value) => { agent.value.code_mode_enabled = value },
})
// In-chat account connection (CONNECT_SERVICE). ON by default, matching every agent before the switch existed.
const connectInChatEnabled = computed({
  get: () => agent.value.connect_service_enabled !== false,
  set: (value) => { agent.value.connect_service_enabled = value },
})
// The Workflows switch (the WORKFLOW_* tools; ADM-1358). Not chosen yet (null): the agent's default from the server,
// on for the Super Agent and the Coding Agent, off for every other agent.
const workflowsEnabled = computed({
  get: () => (agent.value.workflows_enabled ?? agent.value.workflows_default) === true,
  set: (value) => { agent.value.workflows_enabled = value },
})
// The Video Studio and Training Data switches (ADM-1358). Off unless chosen; the Video Studio agent's Video Studio and the
// Training Assistant's Training Data are always on and locked (switch_locks from the server).
const videoStudioLocked = computed(() => agent.value.switch_locks?.video_studio === true)
const videoStudioEnabled = computed({
  get: () => videoStudioLocked.value || agent.value.video_studio_enabled === true,
  set: (value) => { if (!videoStudioLocked.value) agent.value.video_studio_enabled = value },
})
const trainingDataLocked = computed(() => agent.value.switch_locks?.training_data === true)
const trainingDataEnabled = computed({
  get: () => trainingDataLocked.value || agent.value.training_data_enabled === true,
  set: (value) => { if (!trainingDataLocked.value) agent.value.training_data_enabled = value },
})
const serviceSetupEnabled = computed({
  get: () => !!agent.value.builder_mode_enabled,
  set: (value) => { agent.value.builder_mode_enabled = value },
})
// Canvas Mode — always run in Canvas mode (design/preview tools), even when the agent is driven headlessly
// over WebSocket by another application (no chat composer to toggle Canvas per message). Default off.
const canvasModeEnabled = computed({
  get: () => !!agent.value.canvas_mode,
  set: (value) => { agent.value.canvas_mode = value },
})
const activeGuardrailCount = computed(() => Math.max(agentGuardrailsList.value.length, effectiveGuardrails.value.length))
const summaryMode = computed(() => {
  if (isAutonomous(runMode.value)) return 'act automatically within guardrails'
  return 'ask before every action'
})

function selectMode(value) {
  runMode.value = value
}
async function loadGuardrails() {
  if (!agent.value.id) return
  try {
    const res = await api.getAgentGuardrails(agent.value.id)
    effectiveGuardrails.value = res.data?.guardrails || []
    allRules.value = res.data?.rules || []
    orgToolPerms.value = res.data?.org_tool_permissions || {}
  } catch (e) {
    effectiveGuardrails.value = []
    allRules.value = []
    orgToolPerms.value = {}
  }
}

// ── Spending limits — wired to the Budget system (agent-scoped Budget), not the agent record ──
const budgetId = ref(null)
const budgetPerDay = ref('')     // daily_limit_usd
const budgetSaving = ref(false)
function _money(v) {
  const s = String(v ?? '').replace(/[$,\s]/g, '')
  if (s === '') return null
  const n = Number(s)
  return Number.isFinite(n) && n >= 0 ? n : null
}
async function loadAgentBudget() {
  if (!agent.value.id) return
  try {
    const r = await api.getBudgets()
    const list = Array.isArray(r.data) ? r.data : (r.data?.results || r.data?.budgets || [])
    const b = (list || []).find(x => x.scope_type === 'agent' && String(x.scope_id) === String(agent.value.id))
    if (b) {
      budgetId.value = b.id
      budgetPerDay.value = b.daily_limit_usd != null ? String(b.daily_limit_usd) : ''
    } else {
      budgetId.value = null; budgetPerDay.value = ''
    }
  } catch (e) { /* budgets optional — never block the step */ }
}
async function saveAgentBudget() {
  if (!agent.value.id || budgetSaving.value) { if (!agent.value.id) notify.info('Save the agent first, then set its spending limit.'); return }
  budgetSaving.value = true
  try {
    // POST upserts the single enabled budget for (org, scope_type=agent, scope_id=agent.id).
    const r = await api.createBudget({
      scope_type: 'agent', scope_id: agent.value.id, name: `${agent.value.name || 'Agent'} spend limit`,
      daily_limit_usd: _money(budgetPerDay.value),
    })
    if (r.data?.id) budgetId.value = r.data.id
    notify.success('Spending limit saved')
  } catch (e) {
    notify.error(e.response?.status === 403 ? 'You need budget-manage permission for this organization' : 'Could not save spending limit')
  } finally { budgetSaving.value = false }
}

// ── Action-limit usage modal (real data from TurnTelemetry via the backend) ──
const usageModalOpen = ref(false)
const usageLoading = ref(false)
const usage = ref(null)
const USAGE_PAGE_SIZE = 10
const usagePage = ref(1)
const usageTotalPages = computed(() => Math.max(1, Math.ceil((usage.value?.recent_total || 0) / USAGE_PAGE_SIZE)))
async function loadUsage(page = 1) {
  if (!agent.value.id) { usage.value = null; return }
  usageLoading.value = true
  try {
    const r = await api.getAgentActionUsage(agent.value.id, { limit: USAGE_PAGE_SIZE, offset: (page - 1) * USAGE_PAGE_SIZE })
    usage.value = r.data; usagePage.value = page
  } catch (e) { usage.value = null }
  finally { usageLoading.value = false }
}
function openUsageModal() { usageModalOpen.value = true; loadUsage(1) }
function fmtWhen(iso) {
  if (!iso) return ''
  try { return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) } catch (e) { return '' }
}
function fmtDur(ms) { if (!ms) return '—'; return ms >= 1000 ? (ms / 1000).toFixed(1) + 's' : ms + 'ms' }

watch(() => agent.value.id, () => { loadGuardrails(); loadAgentBudget() })
// The catalog only when the record does not name a selected tool (see ensureToolDefs) — checked again
// when the selection or the record changes, and fetched at most once.
watch(() => [agent.value.tool_ids, agent.value.tools], ensureToolDefs, { deep: true })
onMounted(() => { loadGuardrails(); ensureToolDefs(); loadAgentBudget() })
</script>

<style scoped>
.legacy-safety-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.legacy-safety-card {
  min-height: 148px;
  border: 1px solid var(--admin-line, var(--vm-line-2));
  border-radius: 12px;
  background: var(--admin-surface, var(--vm-surface));
  padding: 16px 18px;
  box-shadow: 0 1px 3px rgba(16, 24, 40, .05);
}

.legacy-card-head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.legacy-icon {
  display: grid;
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  place-items: center;
  border-radius: 9px;
}

.legacy-icon.violet {
  background: var(--vm-surface-soft);
  color: var(--vm-link);
}

.legacy-icon.green {
  background: var(--vm-green-soft);
  color: var(--vm-green-ink);
}

.legacy-card-head h3 {
  margin: 0;
  color: var(--admin-ink, var(--vm-ink));
  font-size: 13.5px;
  font-weight: 850;
}

.legacy-card-head p {
  margin: 3px 0 0;
  color: var(--admin-muted, var(--vm-ink-faint));
  font-size: 11.5px;
  line-height: 1.35;
}

.legacy-form {
  display: grid;
  gap: 9px;
  margin-top: 14px;
}

.legacy-form label {
  display: grid;
  grid-template-columns: 132px minmax(0, 1fr);
  align-items: center;
  gap: 12px;
}

.legacy-form label > span {
  color: var(--admin-muted, var(--vm-ink-soft));
  font-size: 11px;
  font-weight: 750;
}

.legacy-select {
  height: 32px;
  width: 100%;
  border: 1px solid var(--admin-line, var(--vm-line-2));
  border-radius: 8px;
  background: var(--admin-surface, var(--vm-surface));
  padding: 0 10px;
  color: var(--admin-ink, var(--vm-ink-soft));
  font-size: 11.5px;
  font-weight: 700;
  outline: none;
}

.legacy-select:focus {
  border-color: #2563eb;
  box-shadow: 0 0 0 3px #eaf0ff;
}

.legacy-guardrails {
  display: grid;
  gap: 8px;
  margin: 14px 0 0;
  padding: 0;
  list-style: none;
}

.legacy-guardrails li {
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--admin-ink, var(--vm-ink-soft));
  font-size: 11.5px;
  font-weight: 600;
}

.legacy-guardrails li span {
  display: grid;
  width: 15px;
  height: 15px;
  flex-shrink: 0;
  place-items: center;
  border-radius: 999px;
  background: #10b981;
  color: #fff;
}

.legacy-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-top: 14px;
  border: 0;
  background: transparent;
  padding: 0;
  color: var(--vm-link);
  font-size: 11.5px;
  font-weight: 850;
}

.guide-btn { display: inline-flex; align-items: center; gap: 8px; height: 42px; border: 1px solid var(--admin-line, var(--vm-line-2)); border-radius: 10px; background: var(--admin-surface, var(--vm-surface)); padding: 0 16px; font-size: 13px; font-weight: 700; color: var(--admin-ink, var(--vm-ink-soft)); box-shadow: 0 1px 2px rgba(16,24,40,.03); }
.rules-close { display: grid; height: 36px; width: 36px; place-items: center; border: 0; border-radius: 10px; color: var(--admin-muted, var(--vm-ink-soft)); background: var(--admin-surface, var(--vm-surface)); }
.rules-close:hover { background: var(--admin-soft, var(--vm-surface-soft)); color: var(--admin-ink, var(--vm-ink)); }
.rules-pg { display: grid; place-items: center; height: 28px; width: 28px; border: 1px solid var(--admin-line, var(--vm-line-2)); border-radius: 8px; color: var(--admin-muted, var(--vm-ink-soft)); background: var(--admin-surface, var(--vm-surface)); }
.rules-pg:hover:not(:disabled) { border-color: #2563EB; color: var(--vm-link); }
.rules-pg:disabled { opacity: .4; cursor: not-allowed; }
.rules-secondary { height: 38px; border: 1px solid var(--admin-line, var(--vm-line-2)); border-radius: 9px; background: var(--admin-surface, var(--vm-surface)); padding: 0 20px; font-size: 13px; font-weight: 700; color: var(--admin-ink, var(--vm-ink-soft)); }
.rules-secondary:hover { border-color: #CBD5E1; color: var(--admin-ink, var(--vm-ink)); }
.policy-sec { font-size: 10.5px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; color: var(--admin-muted, var(--vm-ink-faint)); margin-bottom: 10px; }
.chip-x { display: inline-flex; align-items: center; gap: 5px; height: 24px; border: 0; border-radius: 6px; background: var(--vm-red-soft); color: var(--vm-red-ink); padding: 0 8px; font-size: 11px; font-weight: 700; cursor: pointer; }
.chip-x:hover { background: var(--vm-red-soft); }
.mini-add { display: grid; place-items: center; height: 30px; width: 32px; flex-shrink: 0; border: 1px solid var(--admin-line, var(--vm-line-2)); border-radius: 8px; background: var(--admin-surface, var(--vm-surface)); color: var(--vm-link); cursor: pointer; }
.mini-add:hover { border-color: #2563EB; }
.prev-chip { border-radius: 999px; padding: 3px 9px; font-size: 11px; font-weight: 700; }
.perm-locked { display: inline-flex; align-items: center; gap: 5px; border-radius: 6px; background: var(--vm-red-soft); color: var(--vm-red-ink); padding: 3px 9px; font-size: 11px; font-weight: 700; }
.stat { border: 1px solid var(--admin-line, var(--vm-line-2)); border-radius: 10px; background: var(--vm-surface-soft); padding: 10px 12px; }
.stat-k { font-size: 10.5px; font-weight: 700; color: var(--admin-muted, var(--vm-ink-faint)); text-transform: uppercase; letter-spacing: .03em; }
.stat-v { margin-top: 3px; font-size: 18px; font-weight: 800; color: var(--admin-ink, var(--vm-ink)); }
.src { display: inline-block; margin-top: 4px; border-radius: 999px; padding: 1px 7px; font-size: 10px; font-weight: 700; }
.src-a { background: var(--vm-blue-soft); color: var(--vm-violet-ink); }
.src-d { background: var(--admin-soft, var(--vm-surface-soft)); color: var(--admin-muted, var(--vm-ink-faint)); }
.pg-btn { display: grid; place-items: center; height: 24px; width: 24px; border: 1px solid var(--admin-line, var(--vm-line-2)); border-radius: 7px; color: var(--admin-muted, var(--vm-ink-soft)); background: var(--admin-surface, var(--vm-surface)); }
.pg-btn:hover:not(:disabled) { border-color: #2563EB; color: var(--vm-link); }
.pg-btn:disabled { opacity: .4; cursor: not-allowed; }
.money-input { position: relative; display: inline-block; }
.money-input > span { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); font-size: 12.5px; font-weight: 700; color: var(--admin-muted, var(--vm-ink-faint)); pointer-events: none; }
.save-limit { height: 32px; border: 0; border-radius: 8px; background: #2563EB; color: #fff; padding: 0 16px; font-size: 12px; font-weight: 700; cursor: pointer; }
.save-limit:hover:not(:disabled) { background: #1D4ED8; }
.save-limit:disabled { opacity: .5; cursor: not-allowed; }
.mode-card { min-height: 132px; border: 1px solid var(--admin-line, var(--vm-line-2)); border-radius: 12px; background: var(--admin-surface, var(--vm-surface)); padding: 16px; text-align: left; cursor: pointer; transition: border-color .15s, box-shadow .15s, background .15s; }
.mode-card:hover { border-color: #BFD0FF; box-shadow: 0 8px 20px rgba(16,24,40,.06); }
.mode-card-active { border-color: #2563EB; background: var(--vm-surface-soft); box-shadow: 0 0 0 1px #2563EB, 0 10px 24px rgba(37,99,235,.08); }
.radio-dot { display: grid; place-items: center; height: 20px; width: 20px; flex-shrink: 0; border-radius: 999px; border: 1.5px solid #CBD5E1; background: var(--admin-surface, var(--vm-surface)); color: #fff; transition: background .15s, border-color .15s; }
.radio-dot-active { border-color: #2563EB; background: #2563EB; }
.config-card { border: 1px solid var(--admin-line, var(--vm-line-2)); border-radius: 12px; background: var(--admin-surface, var(--vm-surface)); padding: 18px; box-shadow: 0 1px 3px rgba(16,24,40,.06); }
.field-row { display: grid; grid-template-columns: minmax(120px, .78fr) minmax(0, 1.22fr); align-items: center; gap: 16px; font-size: 13px; font-weight: 500; color: var(--admin-muted, var(--vm-ink-soft)); }
.control { height: 38px; width: 100%; border: 1px solid var(--admin-line, #D0D5DD); border-radius: 8px; background: var(--admin-surface, var(--vm-surface)); padding: 0 12px; font-size: 13px; font-weight: 600; color: var(--admin-ink, var(--vm-ink-soft)); outline: none; box-shadow: 0 1px 2px rgba(16,24,40,.03); }
.control:focus { border-color: #2563EB; box-shadow: 0 0 0 3px #EAF0FF; }
.check-row { display: flex; align-items: center; gap: 10px; font-size: 13px; font-weight: 500; color: var(--admin-muted, var(--vm-ink-soft)); }
.check-row input { height: 16px; width: 16px; accent-color: #12B76A; }
.link-btn { display: inline-flex; align-items: center; gap: 5px; color: var(--vm-link); font-size: 13px; font-weight: 700; }
.test-btn { display: inline-flex; align-items: center; gap: 7px; height: 40px; border: 1px solid var(--admin-line, var(--vm-line-2)); border-radius: 10px; background: var(--admin-surface, var(--vm-surface)); padding: 0 16px; color: var(--vm-link); font-size: 13px; font-weight: 700; }

/* Compact autonomy workspace */
.autonomy-page {
  width: 100%;
  max-width: 1480px;
  margin: 0 auto;
  padding: 0 20px 28px;
  box-sizing: border-box;
  color: var(--admin-ink, var(--vm-ink));
}
.autonomy-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 18px;
  margin-bottom: 12px;
}
.execution-panel,
.config-card {
  border: 1px solid var(--vm-line-2);
  border-radius: 12px;
  background: var(--admin-surface, var(--vm-surface));
  box-shadow: 0 1px 2px rgba(16,24,40,.045);
}
.execution-panel { padding: 16px; }
.execution-layout,
.execution-options { display: grid; gap: 14px; }
.execution-copy {
  display: flex;
  align-items: baseline;
  gap: 14px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--vm-line-2);
}
.execution-copy p { margin: 0; }
.mode-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.mode-card {
  min-height: 108px;
  padding: 13px;
  border-radius: 10px;
  box-shadow: none;
}
.mode-card:hover { box-shadow: 0 5px 14px rgba(16,24,40,.055); }
.mode-card-active { box-shadow: 0 0 0 1px #2563eb, 0 5px 14px rgba(37,99,235,.07); }
.mode-card svg { width: 22px; height: 22px; }
.mode-card > span:nth-child(2) { margin-top: 8px; font-size: 13.5px; }
.mode-card > span:nth-child(3) { margin-top: 3px; font-size: 11.5px; line-height: 1.4; }
.mode-card:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
.mode-plan-hint { margin-top: 8px; font-size: 12px; line-height: 1.5; color: #475569; }
.radio-dot { width: 18px; height: 18px; }
.capabilities-block {
  padding-top: 12px;
  border-top: 1px solid var(--vm-line-2);
}
.capability-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}
.capability-card { min-height: 76px; padding: 11px 12px; }
.capability-card > div:first-child { align-items: flex-start; }
.capability-card > div:first-child > div:first-child { min-width: 0; }
.capability-card > div:first-child > div:first-child > span { width: 32px; height: 32px; border-radius: 8px; }
.capability-card > div:first-child > div:first-child > div { min-width: 0; }
.capability-card [role="switch"] { margin-top: 4px; }
.primary-grid {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(280px, 1fr);
  gap: 14px;
  margin-top: 14px;
  align-items: stretch;
}
.secondary-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
  margin-top: 14px;
  align-items: stretch;
}
.summary-wrap { margin-top: 14px; }
.config-card { height: 100%; padding: 15px; }
.config-card > div:first-child > span:first-child { width: 36px; height: 36px; border-radius: 10px; }
.config-card h3 { font-size: 14px; }
.config-card .field-row { gap: 12px; font-size: 12px; }
.control { height: 36px; font-size: 12px; }
.planning-card .field-row { grid-template-columns: 1fr; align-items: start; gap: 12px; }
.planning-card .field-row > div { width: 100%; justify-content: space-between; }
.summary-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 22px;
  margin-top: 12px;
  border-radius: 10px;
  background: var(--vm-surface-soft);
  padding: 13px 15px;
  color: var(--admin-ink, var(--vm-ink-soft));
  font-size: 12px;
  line-height: 1.5;
}
.summary-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 12px;
}

@media (max-width: 1250px) {
  .secondary-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .planning-card { grid-column: 1 / -1; }
  .planning-card .field-row { grid-template-columns: minmax(0, 1fr) auto; align-items: center; }
}
@media (max-width: 1000px) {
  .primary-grid,
  .secondary-grid { grid-template-columns: 1fr; }
  .planning-card { grid-column: auto; }
  .capability-grid { grid-template-columns: 1fr; }
  .planning-card .field-row { grid-template-columns: 1fr; align-items: start; }
}
@media (max-width: 640px) {
  .autonomy-page { padding: 0 12px 22px; }
  .autonomy-head,
  .execution-copy { flex-direction: column; align-items: stretch; gap: 8px; }
  .guide-btn { width: 100%; justify-content: center; }
  .mode-grid,
  .summary-grid { grid-template-columns: 1fr; }
  .execution-panel,
  .config-card { padding: 13px; }
}
@media (max-width: 720px) {
  .legacy-safety-grid { grid-template-columns: 1fr; }
  .legacy-form label { grid-template-columns: 1fr; gap: 6px; }
  .field-row { grid-template-columns: 1fr; gap: 7px; }
}
</style>
