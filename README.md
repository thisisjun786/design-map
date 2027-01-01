# design-map

> **Archived — Merged into [`thisisjun786/t3-daedalus`](https://github.com/thisisjun786/t3-daedalus) (Daedalus for T3).** Active development, reusable workflows, and the `daedalus` / `design-map` CLI now live in [`thisisjun786/t3-daedalus`](https://github.com/thisisjun786/t3-daedalus). This repository is preserved read-only for historical reference.

Zero-dependency Node.js (`>=22`, ESM) toolkit that turns `.design-map/` inside any repository into:

1. **Normalized Design Map & Drift Checker (`check`)** — enforces strict length caps, grounding rules, `verified` commit proof gates, live repository path checks, Cargo workspace coverage, and generated doc sync.
2. **Anti-Shallow Brief Compiler (`brief`)** — compiles concise Markdown briefs for coding agents (`--agent`, including `Pre-Code Gate`) or GitHub issues (`--issue`) with inlined code-matched evidence.
3. **2-Tab Human Web Viewer & Doc Generator (`build`)** — builds a static `설계 지도` · `결정 피드` viewer (`index.html` + `bundle.json`) with zero search box and one-click copy buttons, plus deterministic `docs/DESIGN-MAP.md` (`--write-doc`).
4. **10-Second Onboarding Scaffolder (`init`)** — idempotently scaffolds `.design-map/map.json`, `.design-map/decisions.json`, `.design-map/POLICY.md` (with `AGENTS.md` snippet), and `.github/workflows/design-map.yml`.
5. **Self-Hosted Multi-Project Hub (`project` + `serve`)** — runs a zero-dependency web hub with a sidebar project switcher and live shallow-count badges across all registered repositories, keeping private dialogues locally under `<data>/dialogues/<project-id>/`.

## Quick Start / 빠른 시작

```sh
# 1. Initialize .design-map/ in any repository (idempotent)
npx design-map init

# 2. Validate schema, policy caps, proof gates, and real repo drift
npx design-map check

# 3. Inspect mapped items or compile an anti-shallow agent brief
npx design-map brief --list
npx design-map brief core/bootstrap-guard --agent
npx design-map brief core/bootstrap-guard --issue

# 4. Build static 2-tab viewer + sync docs/DESIGN-MAP.md
npx design-map build --out .design-map/dist --write-doc
npx design-map check --check-doc
```

## Directory Layout Inside Target Repo

```text
.design-map/
  map.json              # v2 normalized engines + mechanism/pillar items + policy
  decisions.json        # v1 decision feed (gate | changed | decided)
  evidence/<id>.json    # optional code-matched public findings inlined into briefs
  POLICY.md             # repository documentation policy + AGENTS.md snippet
docs/DESIGN-MAP.md      # optional generated human summary (--write-doc / --check-doc)
.github/workflows/
  design-map.yml        # CI gate running design-map check
```

## Release milestones

New maps start with a `first-release` milestone and a starter card assigned to it.
Their `policy.require_milestone` setting also prevents accidental removal of the release list.
In an existing v2 map, add a top-level `milestones` array and assign **every** item a
`milestone` equal to one of the unique IDs in that array. The array order is the display order.

```json
[
  { "id": "first-release", "version": "0.0.1", "label": "첫 출시", "github_milestone": "Release 0.0.1" },
  { "id": "next", "version": "0.1.0", "label": "다음" },
  { "id": "later", "label": "후속", "note": "일정 미정" },
  { "id": "rolling", "label": "상시" }
]
```

For example, set `"milestone": "first-release"` on a launch card. The viewer and generated document
count only `verified` cards as complete. A release with no cards shows 0 / 0.
The viewer lets you select a release and then narrow by status, dialogue, tier or engine.
Live drafts use the same validation and display rules. After the main map adopts milestones,
the hub keeps older drafts on disk and shows the main map until a compatible draft is pushed.

Maps without the array still work unchanged. They can optionally use a version such as
`"milestone": "0.1.0-rc.1"` on individual cards. When adopting milestones, update any pinned
checker in the consuming repository and regenerate the document with `design-map build --write-doc`.

## GitHub issues

Run `design-map issue open <id> --dry-run` to preview the title and brief offline.
New maps set `project.issue_language` to `"en"`. The title comes from `--title`, then
`items[].en_title`, then a generated title such as `feat(core): bootstrap-guard`.
The CLI defaults to English even for older maps and rejects Hangul titles in English mode.
Set `"issue_language": "ko"` to keep the original engine, tier and card title.
Existing JavaScript callers of `openIssue` keep the original fallback unless they pass
`defaultIssueLanguage: 'en'`. Briefs keep the card's language.

Use `--milestone` to specify a GitHub milestone for one issue, or set `github_milestone`
on a release to map it by title. Otherwise the command checks open milestones in the target
repository for an exact match by version, label, then ID. An unmatched card keeps the
release in the issue body. A failed lookup stops publication. Existing issue links are reused.

## Documentation Policy Rules

- **Constitutional ADRs only (`adr_mode: "constitutional-only"`):** reserve ADRs for durable system boundaries, not feature specs.
- **No long spec docs (`long_spec_docs: "forbidden"`):** keep design intent concise (`scene <= 140`, bullets `<= 110`, gaps `<= 160` chars).
- **No shallow work:** every item declares `must_keep`, `not_enough` failure criteria, and verifiable `done_when` (`(test)` or `(check)`).
- **Reference lessons stay short:** evidence files may add optional `takeaway` (what to adopt) and `avoid` (what not to copy), each `<= 110` chars. Briefs render them as `배울 점` / `피할 점`, and the viewer groups them by `ref`.
- **Open gates are not decisions:** linked `gate` entries are prefixed with `[확인 필요]` in briefs.
- **No fake `verified`:** `status: "verified"` requires `proof: { commit, checked_at, evidence }`.
- **No silent drift:** every `live_paths` entry must exist on disk; `workspace: "cargo"` enforces that every root `Cargo.toml` `[workspace]` member is covered by `engines[].live_paths`.

## Multi-Project Hub & Self-Hosted Deployment (`core`)

Manage multiple repositories from one web app while keeping private dialogues local to the server (`/data/dialogues/<project-id>/`, never served publicly and never committed to project repos).

### Local Hub CLI

```sh
# Register repositories (reads .design-map/map.json for defaults, creates <data>/dialogues/<id>/)
design-map project add /path/to/repo-a --data ./data
design-map project add /path/to/repo-b --data ./data --id custom-slug --name "Custom Name"

# List or remove registered projects (remove preserves dialogues/<id>/)
design-map project list --data ./data
design-map project remove custom-slug --data ./data

# Start the zero-dependency hub server (default 127.0.0.1:8796)
design-map serve --data ./data --host 127.0.0.1 --port 8796
```

### Hub Data Directory Layout

```text
/data/
  projects.json            # v1 registry: [{ id, name, repo, dir, dialogue_dir }]
  draft-token.sha256       # optional SHA-256 verifier for draft writes
  drafts/<id>/draft.json   # one atomic snapshot per project
  dialogues/
    <project-id>/          # local-only private dialogue files (never served via HTTP)
```

### Live drafts

After each decision, edit the two local design files and run the first command. The second command discards an unfinished draft.

```sh
design-map draft push --hub https://hub.example.org --project example --dir /path/to/repo
design-map draft clear --hub https://hub.example.org --project example
```

Active hub tabs follow `/api/events` and check every second if the stream is unavailable. The hub checks for changes to synced files once a second while tabs are connected. The two views share the current tab and filters. `정식 main 보기` shows the checkout, and `초안 보기` returns to the draft. The existing repository sync schedule still controls when new commits reach the hub.

Writes are disabled until configured. Keep the hub private. Anyone with read access can view drafts. A single writer token covers all registered projects.

1. On the publishing machine, generate a random token and its verifier once. Replace the host with the hub's host including any non-default port. Keep the token file private.

   ```sh
   umask 077
   mkdir -p ~/.config/design-map/hubs
   token=~/.config/design-map/hubs/hub.example.org.token
   (set -C; openssl rand -hex 32 > "$token")
   tr -d '\n' < "$token" | openssl dgst -sha256 -r | cut -d' ' -f1 > draft-token.sha256
   ```

2. Install only the verifier as `<data>/draft-token.sha256`, readable by the server process. Remove it to revoke writes. The CLI also accepts `DESIGN_MAP_DRAFT_TOKEN` from the process environment. Use HTTPS outside loopback. No token goes into the browser.

`POST /api/projects/:id/draft` takes JSON `{map, decisions, baseCommit?, note?}` up to 2 MiB with Bearer authentication. The server checks project identity, the existing schema, paths and evidence against the checkout. Each valid push replaces the project's draft. The optional commit identifies the base and the note stays on disk. `DELETE` on the same route clears the draft. Both operations leave the repository untouched.

`GET /api/projects/:id/bundle` and project counts default to the draft. Append `?view=main` for the checkout. Both bundles include `draft` metadata while a draft exists. When both JSON documents match the checkout on a hub read, the server removes the draft automatically. Unrelated commits keep the draft active. If the merge changes the final documents, inspect the main view and clear the draft explicitly.

### Docker Compose & `core` Install

`compose.yaml` runs `design-map` as the non-root `node` user with `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges:true`, `tmpfs: [/tmp]`, and a `/api/health` container healthcheck, bound to `127.0.0.1:8796`.

```sh
# 1. Prepare /data/apps/design-map and start the hardened container
bash deploy/install-core.sh

# 2. Expose privately behind Tailscale Serve
tailscale serve --bg --https=443 http://127.0.0.1:8796

# 3. Register each repo checkout mounted under /repos
docker exec design-map node bin/design-map.mjs project add /repos/<repo-name> --data /data
```

## Reusable CI Kit

`design-map` ships 6 reusable GitHub Actions workflows backed by zero-dependency helpers in `src/ci-kit.mjs` (`design-map/ci-kit`), hardened with 40-char SHA-pinned actions, `persist-credentials: false` on every checkout, and top-level `permissions: {}` with explicit job-level permissions.

| Workflow | Purpose |
| --- | --- |
| `.github/workflows/reusable-lint-workflows.yml` | Downloads SHA-256-verified `actionlint` v1.7.12 and `zizmor` v1.33.1 (`--offline --persona=regular --min-severity=medium`, configurable via `run_zizmor` and `zizmor_min_severity`), lints and audits all `.github/workflows/*.yml`, and writes both status rows to the step summary. |
| `.github/workflows/reusable-design-map.yml` | Runs `design-map check` (with optional `--check-doc` sync verification) against any target directory and writes a step summary. |
| `.github/workflows/reusable-verify-card.yml` | Combines `design-map check`, irreversible-path review advisories (`[!WARNING]`, defaulting to CI/policy tamper paths `.github/workflows/`, `.design-map/POLICY.md`, `deny.toml` plus schema/contract boundaries), and metric ratchets into a single step summary and sticky PR comment (`<!-- design-map-verify-card -->`). |
| `.github/workflows/reusable-review-gate.yml` | Zero-secret, read-only (`contents: read`, `pull-requests: read`) PR check named `Automated review`. Polls until the automated review bot completes on the PR head SHA with 0 unresolved review threads and no unresolved findings, skips draft PRs, supports a configurable bypass label (`skip-review-gate`), and executes zero caller repository code. |
| `.github/workflows/reusable-scope-canary.yml` | When a default-branch lane fails, inspects merged PRs in the red range against your path classifier and posts idempotent alerts (`<!-- design-map-scope-canary:<sha>:<lane> -->`) on missed PRs and an optional tracking issue. |
| `.github/workflows/reusable-auto-revert.yml` | Enforces a 2-attempt repeat-failure gate: retries failed jobs once on attempt 1, and on confirmed repeat failure opens an `auto-revert/<short-sha>` revert PR (with `--auto --merge` when `GH_PAT` is provided, using transient per-command git auth without persisted credentials) or an idempotent manual-repair issue. Never reverts a revert commit. |

### Copy-Paste Caller Example

All reusable workflow calls are pinned to an immutable 40-char commit SHA (`v0.1.0`) with top-level `permissions: {}` and explicit job-level permissions.

```yaml
name: CI

on:
  pull_request:
  push:
    branches: [main]

permissions: {}

jobs:
  lint-workflows:
    permissions:
      contents: read
    uses: thisisjun786/design-map/.github/workflows/reusable-lint-workflows.yml@a5b4d6192d34bc99f97092aaf49ed9e5d6405fce # v0.1.0

  design-map:
    permissions:
      contents: read
    uses: thisisjun786/design-map/.github/workflows/reusable-design-map.yml@a5b4d6192d34bc99f97092aaf49ed9e5d6405fce # v0.1.0
    with:
      check_doc: true

  verify-card:
    permissions:
      contents: read
      pull-requests: write
    uses: thisisjun786/design-map/.github/workflows/reusable-verify-card.yml@a5b4d6192d34bc99f97092aaf49ed9e5d6405fce # v0.1.0
    with:
      design_map_check: true
      check_doc: true
      irreversible_prefixes: |
        .github/workflows/
        .design-map/POLICY.md
        deny.toml
        migrations/
        contracts/
        docs/decisions/
      post_pr_comment: true
```

## CLI Reference

```text
design-map init    [--dir <path>] [--name <name>] [--repo <owner/repo>] [--workspace cargo|npm|none] [--force]
design-map check   [--dir <path>] [--check-doc] [--doc <path>]
design-map brief   [id] [--dir <path>] [--list] [--agent | --issue]
design-map issue   open <id> [--dir <path>] [--dry-run] [--doc <path>] [--title <title>] [--milestone <title>]
design-map build   [--dir <path>] [--out <dir>] [--write-doc] [--doc <path>]
design-map project add <repo-dir> [--data <dir>] [--id <id>] [--name <name>]
design-map project list [--data <dir>]
design-map project remove <id> [--data <dir>]
design-map draft   push --hub <url> --project <id> [--dir <repo>] [--base-commit <sha>] [--note <text>]
design-map draft   clear --hub <url> --project <id>
design-map serve   [--data <dir>] [--host 127.0.0.1] [--port 8796]
```

## Development

```sh
npm test
node bin/design-map.mjs --help
```
