import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { formatBrief } from './brief.mjs';
import { renderDesignMapDoc } from './build.mjs';
import {
  DESIGN_MAP_DIR,
  DesignMapError,
  effectiveDialogue,
  loadDesignMap,
  writeFileAtomic,
} from './schema.mjs';

function defaultRunGh({ repo, title, body, cwd }) {
  return execFileSync('gh', ['issue', 'create', '--repo', repo, '--title', title, '--body-file', '-'], {
    cwd,
    input: body,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  }).trim();
}

export function openIssue(
  id,
  { root = process.cwd(), dryRun = false, docPath = 'docs/DESIGN-MAP.md', runGh = defaultRunGh } = {},
) {
  if (!id) {
    throw new DesignMapError('Item ID is required. Usage: design-map issue open <id>', {
      code: 'MISSING_ID',
    });
  }

  const loaded = loadDesignMap(root);
  const { map, decisions, evidence } = loaded;
  const entries = decisions.entries ?? [];
  const item = map.items.find((x) => x.id === id);
  if (!item) {
    throw new DesignMapError(`Unknown design map item: ${id}`, { code: 'UNKNOWN_ITEM' });
  }

  if (effectiveDialogue(item, entries) === 'needed') {
    throw new DesignMapError(
      `Cannot open issue for "${id}": dialogue is still needed (finish owner dialogue / resolve open gates first).`,
      { code: 'DIALOGUE_NEEDED' },
    );
  }

  const repo = item.target_repo || map.project.repo;
  if (Array.isArray(item.issues) && item.issues.length > 0) {
    return {
      status: 'existing',
      id,
      repo,
      issues: [...item.issues],
      urls: item.issues.map((n) => `https://github.com/${repo}/issues/${n}`),
    };
  }

  const engine = map.engines.find((e) => e.id === item.engine);
  const title = `[${engine?.name ?? item.engine} · ${item.tier}] ${item.title}`;
  const body = formatBrief(item, {
    engine,
    evidenceMap: evidence,
    decisionsEntries: entries,
    format: 'issue',
  });

  if (dryRun) {
    return { status: 'dry_run', id, repo, title, body };
  }

  let rawOut;
  try {
    rawOut = runGh({ repo, title, body, cwd: loaded.root });
  } catch (err) {
    const detail = err?.stderr ? String(err.stderr).trim() : err instanceof Error ? err.message : String(err);
    throw new DesignMapError(`Failed to create GitHub issue via gh: ${detail}`, {
      code: 'GH_FAILED',
    });
  }

  const urlMatch = String(rawOut).match(/https:\/\/[^\s]+\/issues\/(\d+)\b/);
  if (!urlMatch) {
    throw new DesignMapError(`Unexpected gh issue create output (missing issue URL): ${rawOut}`, {
      code: 'GH_PARSE_FAILED',
    });
  }

  const url = urlMatch[0];
  const issueNumber = Number(urlMatch[1]);
  item.issues = [...(item.issues ?? []), issueNumber];

  const mapPath = resolve(loaded.root, DESIGN_MAP_DIR, 'map.json');
  writeFileAtomic(mapPath, `${JSON.stringify(map, null, 2)}\n`);

  const resolvedDocPath = resolve(loaded.root, docPath);
  let docSynced = false;
  if (existsSync(resolvedDocPath)) {
    writeFileAtomic(resolvedDocPath, renderDesignMapDoc(loaded));
    docSynced = true;
  }

  return {
    status: 'created',
    id,
    repo,
    issue: issueNumber,
    url,
    docSynced,
  };
}
