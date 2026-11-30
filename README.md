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
