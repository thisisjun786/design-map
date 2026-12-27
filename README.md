# design-map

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

## Documentation Policy Rules

- **Constitutional ADRs only (`adr_mode: "constitutional-only"`):** reserve ADRs for durable system boundaries, not feature specs.
- **No long spec docs (`long_spec_docs: "forbidden"`):** keep design intent concise (`scene <= 140`, bullets `<= 110`, gaps `<= 160` chars).
- **No shallow work:** every item declares `must_keep`, `not_enough` failure criteria, and verifiable `done_when` (`(test)` or `(check)`).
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
  dialogues/
    <project-id>/          # local-only private dialogue files (never served via HTTP)
```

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

## CLI Reference

```text
design-map init    [--dir <path>] [--name <name>] [--repo <owner/repo>] [--workspace cargo|npm|none] [--force]
design-map check   [--dir <path>] [--check-doc] [--doc <path>]
design-map brief   [id] [--dir <path>] [--list] [--agent | --issue]
design-map build   [--dir <path>] [--out <dir>] [--write-doc] [--doc <path>]
design-map project add <repo-dir> [--data <dir>] [--id <id>] [--name <name>]
design-map project list [--data <dir>]
design-map project remove <id> [--data <dir>]
design-map serve   [--data <dir>] [--host 127.0.0.1] [--port 8796]
```

## Development

```sh
npm test
node bin/design-map.mjs --help
```
