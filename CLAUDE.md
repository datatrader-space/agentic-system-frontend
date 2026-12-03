# Mandatory Northrays Engineering Policy

Before doing **any** work, read the repository-root `AGENTS.md` and follow its SOC 2–aligned engineering, security, evidence, approval and reporting rules throughout the task. Apply those rules to all agents, sub-agents and tools you delegate to. If `AGENTS.md` is missing, flag the gap and obtain the approved organizational policy; never assume that missing controls exist. A system/developer instruction or an authorized human approval workflow may impose stricter requirements.

Do not declare SOC 2 certification/compliance merely because code passes checks. The engineering check (`AGENTS.md` §12) is NOT printed at the end of chat replies (sajid, 2026-10-13): record it in the commit message and the work item, and show it in chat only when asked.

**Recorded exception (sajid, 2026-10-13): no second-person review gate.** The policy's requirement that another person review or approve code before it reaches `main` or goes live is NOT applied in this repo: `AGENTS.md` §7.1 (named branch, pull request, independent human review, CODEOWNERS, no self-approval) and the matching review wording in §0, §8.1, §8.2, §11 and §13. Do not stop, block, or ask for a reviewer on that ground. Every other part of the policy applies in full while coding. Commits, pushes, production deploys and destructive actions still need the user's own go-ahead. The exception is recorded by the user; no management approval is on record.

The policy text is loaded into every session by this import:

@AGENTS.md

## Product changes update the product's in-app Help guides

Owner's rules (sajid, 2026-12-03: Training Data ADM-1437, Video Studio ADM-1444). Anything added to or changed in
Training Data (`training-data/src` here, `training_models_data/` in the backend) or in Video Studio
(`src/views/VideoStudio*`, `src/components/video*`, `src/components/clip-editor` here, `video_studio/` in the backend):
a page, a label, a limit, a price rule, an idle time, a kind, a model, a step. It updates the Help guide it makes
untrue, or adds one, in the same release.

- The guides are data in the **backend**: `agent/training_help/` and `agent/video_studio_help/` (one module per topic),
  sections of `agent/help_guides/`. Change them there, from the code on origin/main, never from plans. After the backend
  deploy, `python manage.py seed_help_guides` publishes them (idempotent).
- This repo shows them with ONE page, `src/components/help/GuideHelp.vue` (logic `src/help/guides.js`, sanitiser
  `src/help/guideHtml.js`), hosted by `training-data/src/components/TrainingHelp.vue` (`#help/<guide>`) and
  `src/views/VideoStudioHelp.vue` (`/dashboard/video-studio/help#guide/<guide>`, plus the live
  `src/components/video/StudioModelGuide.vue`). A new topic name needs its icon and blurb in the host's `CATEGORIES`.
- Tests: `node --test training-data/tests/help.test.mjs`, `npx vitest run src/views/VideoStudioHelp.test.js
  src/components/video/StudioModelGuide.test.js`.
