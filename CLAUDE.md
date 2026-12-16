# Mandatory Northrays Engineering Policy

Before doing **any** work, read the repository-root `AGENTS.md` and follow its SOC 2–aligned engineering, security, evidence, approval and reporting rules throughout the task. Apply those rules to all agents, sub-agents and tools you delegate to. If `AGENTS.md` is missing, flag the gap and obtain the approved organizational policy; never assume that missing controls exist. A system/developer instruction or an authorized human approval workflow may impose stricter requirements.

Do not declare SOC 2 certification/compliance merely because code passes checks. The engineering check (`AGENTS.md` §12) is NOT printed at the end of chat replies (sajid, 2026-10-13): record it in the commit message and the work item, and show it in chat only when asked.

**Recorded exception (sajid, 2026-10-13): no second-person review gate.** The policy's requirement that another person review or approve code before it reaches `main` or goes live is NOT applied in this repo: `AGENTS.md` §7.1 (named branch, pull request, independent human review, CODEOWNERS, no self-approval) and the matching review wording in §0, §8.1, §8.2, §11 and §13. Do not stop, block, or ask for a reviewer on that ground. Every other part of the policy applies in full while coding. Commits, pushes, production deploys and destructive actions still need the user's own go-ahead. The exception is recorded by the user; no management approval is on record.

## Org and workspace scope (ADM-1418, mandatory for all future work)

Every page, list, socket and action follows the person's ACTIVE organization and workspace (backend design:
`agentic-docs/ORG_WORKSPACE_ISOLATION_PLAN.md` in agentic-system-backend).

- Every API call carries the active workspace: use `src/services/api.js` (it adds `X-Workspace-ID` through
  `src/services/activeWorkspace.js` `withWorkspaceId`); every socket URL is built with `socketUrl`. Never build a
  raw `fetch`/`WebSocket` that skips them.
- The active workspace comes from `src/composables/useWorkspace.js` (`ensureActiveWorkspace`, `recoverWorkspace`,
  `adoptEcho`, `adoptLinkWorkspace` for a link's `?ws=`). Switching workspace reloads the page; never keep
  another workspace's data in a store across a switch.
- Never show or send data of "all my workspaces" or "all my orgs"; no org/workspace picker on a page other than
  the switcher (pages show the active org/workspace as a label).
- A 403 `workspace_access_denied` / `workspace_required` is handled by `recoverWorkspace`, never retried with
  another workspace silently. Every new page gets a vitest that its requests carry the workspace.
- An organization's admin pages (settings, invitations, domains, SSO) work in the ACTIVE org only (the server answers
  403 `organization_not_active`). A page named by an org slug calls `ensureActiveOrg(slug)` first and calls nothing
  of that org until it says `'active'`; another org the person has a workspace in is opened through the switch path
  (the page reloads at the same address), one they have none in shows the not-allowed state. A 403
  `organization_not_active` from any org API does the same through `api.js` (`org_inactive` signal).

The policy text is loaded into every session by this import:

@AGENTS.md

## Every change keeps every in-app Help guide up to date

Owner's rules (sajid: 2026-12-03 Training Data ADM-1437, Video Studio ADM-1444; widened to EVERY Help page
2026-12-16). Anything added, changed or removed in a product that has a Help page (Training Data, Video Studio,
Workflow Builder, and any Help page added later): a page, a button, a label, a setting, a limit, a price rule, an idle
time, a kind, a model, a node or step, an app. It updates every guide it makes untrue, adds a guide for what is new and
removes the guide of what is gone, in the same release; work is not finished while a guide is out of date.

- The guides are data in the **backend**: `agent/training_help/`, `agent/video_studio_help/`, `agent/workflow_help/`
  (one module per topic), sections of `agent/help_guides/`. Change them there, from the code on origin/main, never from
  plans. After the backend deploy, `python manage.py seed_help_guides` publishes them (idempotent).
- This repo shows them with ONE page, `src/components/help/GuideHelp.vue` (logic `src/help/guides.js`, sanitiser
  `src/help/guideHtml.js`), hosted by `training-data/src/components/TrainingHelp.vue` (`#help/<guide>`),
  `src/views/VideoStudioHelp.vue` (`/dashboard/video-studio/help#guide/<guide>`, plus the live
  `src/components/video/StudioModelGuide.vue`) and `src/views/WorkflowBuilderHelp.vue`
  (`/dashboard/workflow-builder/help#guide/<guide>`, opened by the builder's ? button through `src/help/workflowHelp.js`).
  A new topic name needs its icon and blurb in the host's `CATEGORIES`; a new product Help page reuses `GuideHelp.vue`.
- Tests: `node --test training-data/tests/help.test.mjs`, `npx vitest run src/views/VideoStudioHelp.test.js
  src/components/video/StudioModelGuide.test.js src/views/WorkflowBuilderHelp.test.js src/help/workflowHelp.test.js`.
