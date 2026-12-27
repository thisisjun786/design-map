# design-map

Zero-dependency Node.js (`>=22`, ESM) toolkit that turns `.design-map/` inside any repository into:

1. **Normalized Design Map & Drift Checker (`check`)** — enforces strict length caps, grounding rules, `verified` commit proof gates, live repository path checks, Cargo workspace coverage, and generated doc sync.
2. **Anti-Shallow Brief Compiler (`brief`)** — compiles concise Markdown briefs for coding agents (`--agent`, including `Pre-Code Gate`) or GitHub issues (`--issue`) with inlined code-matched evidence.
3. **2-Tab Human Web Viewer & Doc Generator (`build`)** — builds a static `설계 지도` · `결정 피드` viewer (`index.html` + `bundle.json`) with zero search box and one-click copy buttons, plus deterministic `docs/DESIGN-MAP.md` (`--write-doc`).
4. **10-Second Onboarding Scaffolder (`init`)** — idempotently scaffolds `.design-map/map.json`, `.design-map/decisions.json`, `.design-map/POLICY.md` (with `AGENTS.md` snippet), and `.github/workflows/design-map.yml`.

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

## CLI Reference

```text
design-map init   [--dir <path>] [--name <name>] [--repo <owner/repo>] [--workspace cargo|npm|none] [--force]
design-map check  [--dir <path>] [--check-doc] [--doc <path>]
design-map brief  [id] [--dir <path>] [--list] [--agent | --issue]
design-map build  [--dir <path>] [--out <dir>] [--write-doc] [--doc <path>]
```

## Development

```sh
npm test
node bin/design-map.mjs --help
```
