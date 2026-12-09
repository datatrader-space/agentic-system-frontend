"# agentic-system-frontend" 

## Private packages: the AADML Code chat components

The Let's Code chat is drawn by the AADML Code chat packages, shared with the AADML Code VS Code extension
(repository `sajid-the-backend-engineer/aadml-code`). They are private packages on GitHub Packages and are installed
under their source names with npm aliases (`package.json`):

| Installed as | Published as |
|---|---|
| `@aadml/protocol` | `@sajid-the-backend-engineer/aadml-protocol` |
| `@aadml/chat-core` | `@sajid-the-backend-engineer/aadml-chat-core` |
| `@aadml/chat-ui` | `@sajid-the-backend-engineer/aadml-chat-ui` |

`npm install` / `npm ci` needs a token that can read them, in the `AADML_PACKAGES_TOKEN` environment variable.
`.npmrc` reads it from there; never write a token into `.npmrc` or any other file.

- With the GitHub CLI (signed in with the `read:packages` scope; add it with `gh auth refresh -s read:packages`):
  - bash: `export AADML_PACKAGES_TOKEN="$(gh auth token)"`
  - PowerShell: `$env:AADML_PACKAGES_TOKEN = (gh auth token)`
- Or a classic personal access token with only `read:packages` (GitHub, Settings, Developer settings, Personal access
  tokens, Tokens (classic)), set the same way. It needs access to the packages: you are the owner, or the owner has
  added you to them.

Commands that fetch nothing (`npm run dev`, `npm run build`, `npm test`) work without it.

CI: the `Build and push image` workflow passes the `AADML_PACKAGES_TOKEN` repository secret to `npm ci` on the runner
and to the image build as a BuildKit secret (`Dockerfile`), so it is never in an image layer, a build argument or the
logs. A local image build (`docker-compose.build.yml`) takes it from the same environment variable.

To update the packages: tag `chat-v<x.y.z>` in `aadml-code` (its `Publish chat packages` workflow publishes them), then
change the three versions in `package.json` and run `npm install` with the token set, which updates
`package-lock.json`.

## First-load JS budget (200 kB gzip) and the pre-push check

CI's `Bundle budget and Lighthouse` job (`.github/workflows/build.yml`) refuses the deploy when the first-load JS (the
entry script plus its modulepreloads, gzip) is over 200 kB: `scripts/check-bundle-size.mjs`. Every `vite build` also
writes `dist-report/bundle-modules.json` (`scripts/vite-bundle-modules.js`): the modules of the first-load chunks with
their sizes. The check prints them largest first, and the modules that grew against the committed baseline
`scripts/bundle-baseline.json` (`+X kB module`), with a hint for the usual causes:

- an icon named only by one feature: put it in that feature's icon module (`scripts/vite-icon-subset.js`);
- a static import of a feature module from an entry file (main.js, App.vue, router, stores, layouts): make it lazy;
- a new function in `src/services/api.js` used by one page: move it to a module that page loads lazily.

Locally: `npx vite build && npm run bundle:check`. When a first-load change is deliberate, refresh the baseline with
`npm run bundle:baseline` and commit `scripts/bundle-baseline.json` with the change.

### Pre-push hook (per clone)

`.githooks/pre-push` checks THE COMMIT BEING PUSHED to `main`, not the working tree (a push like
`git push origin <sha>:refs/heads/main` from a checkout on another commit checks `<sha>`). Enable it once per clone:

```sh
git config core.hooksPath .githooks
```

For a push to `refs/heads/main` whose changes touch `src/`, `scripts/`, `package*.json`, `vite.config.*` or
`index.html` (or whose base commit this clone has not fetched), it checks the pushed commit out into a temporary
detached worktree under `.prepush-build/` (gitignored), builds it with the repository's own `node_modules` (found by
Node's normal lookup from the parent folder; no junction or symlink is made) or, when the pushed `package-lock.json`
differs from what is installed, with its own `npm ci --prefer-offline`, runs the pushed commit's
`scripts/check-bundle-size.mjs`, removes the temporary worktree, and refuses the push (exit 1) with the report when the
commit is over budget. Other branches, tags and pushes that change nothing the build reads pass straight through.

It fails closed for `main`: when it cannot run (no `node`, checkout, install or build failure) the push is refused with
the reason. Measured on a Windows developer PC: about 3 to 4 minutes for a push to main that touches the build
(170 to 232 s with the repository's node_modules reused; an `npm ci` adds its own time); seconds for anything else. `git push --no-verify` skips the hook; CI still enforces the same budget before any deploy.
