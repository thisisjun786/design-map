import { strict as assert } from 'node:assert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_IRREVERSIBLE_PREFIXES,
  evaluateRatchet,
  findIrreversiblePaths,
  findScopeMisses,
  judgeAutoRevert,
  parseIrreversiblePrefixes,
  renderScopeCanaryComment,
  renderVerifyCard,
} from '../src/ci-kit.mjs';
import { initDesignMap } from '../src/init.mjs';

const CI_KIT_PATH = fileURLToPath(new URL('../src/ci-kit.mjs', import.meta.url));

function makeTempDir(prefix = 'design-map-ci-kit-') {
  return mkdtempSync(join(tmpdir(), prefix));
}

function initGitRepo(root) {
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['config', 'user.name', 'Test Bot'], { cwd: root });
  execFileSync('git', ['config', 'user.email', 'test-bot@example.invalid'], { cwd: root });
}

describe('ci-kit irreversible paths', () => {
  it('exposes frozen DEFAULT_IRREVERSIBLE_PREFIXES with expected boundaries', () => {
    assert.ok(Object.isFrozen(DEFAULT_IRREVERSIBLE_PREFIXES));
    assert.deepEqual(DEFAULT_IRREVERSIBLE_PREFIXES, [
      '.github/workflows/',
      '.design-map/POLICY.md',
      'deny.toml',
      'migrations/',
      'contracts/',
      'crates/contract/',
      'crates/permission/',
      'crates/outlets/',
      'docs/decisions/',
    ]);
  });

  it('parses newline/comma lists, ignores comments, strips ./, keeps trailing slash, and deduplicates', () => {
    const parsed = parseIrreversiblePrefixes(`
      # Database schema
      ./migrations/
      ././contracts/openapi.yaml, Dockerfile
      migrations/
      compose.yaml
      docs\\decisions\\
    `);
    assert.deepEqual(parsed, [
      'migrations/',
      'contracts/openapi.yaml',
      'Dockerfile',
      'compose.yaml',
      'docs/decisions/',
    ]);
    assert.deepEqual(parseIrreversiblePrefixes(''), []);
    assert.deepEqual(parseIrreversiblePrefixes(null), []);
  });

  it('matches directory prefixes and exact paths without false prefix collisions, normalizing and deduplicating', () => {
    const changed = [
      './migrations/001_init.sql',
      'migrations/001_init.sql',
      'migrations-archive/old.sql',
      './Dockerfile',
      'Dockerfile.dev',
      'src/app.mjs',
      'docs/decisions/0001-core.md',
      'contracts',
    ];
    const prefixes = ['migrations/', 'Dockerfile', 'docs/decisions/', 'contracts/'];
    const hits = findIrreversiblePaths(changed, prefixes);
    assert.deepEqual(hits, [
      'migrations/001_init.sql',
      'Dockerfile',
      'docs/decisions/0001-core.md',
      'contracts',
    ]);

    // Default prefixes match CI/policy tamper boundaries and crates/permission/ without passing prefixes explicitly
    const defaultHits = findIrreversiblePaths([
      './crates/permission/src/lib.rs',
      '.github/workflows/ci.yml',
      '.github/ISSUE_TEMPLATE/bug.md',
      '.design-map/POLICY.md',
      '.design-map/map.json',
      'deny.toml',
      'deny.toml.example',
      'README.md',
    ]);
    assert.deepEqual(defaultHits, [
      'crates/permission/src/lib.rs',
      '.github/workflows/ci.yml',
      '.design-map/POLICY.md',
      'deny.toml',
    ]);
  });
});

describe('ci-kit ratchet', () => {
  it('passes and suggests tightening when count < max', () => {
    const res = evaluateRatchet({ count: 3, max: 5, label: 'clippy warnings' });
    assert.equal(res.ok, true);
    assert.equal(res.count, 3);
    assert.equal(res.max, 5);
    assert.equal(res.canTighten, true);
    assert.match(res.message, /clippy warnings/);
    assert.match(res.message, /Tighten ceiling to 3/i);
  });

  it('passes at ceiling without tighten suggestion when count === max', () => {
    const res = evaluateRatchet({ count: 5, max: 5 });
    assert.equal(res.ok, true);
    assert.equal(res.canTighten, false);
    assert.match(res.message, /at ceiling/i);
  });

  it('fails when count > max and rejects negative or non-numeric inputs', () => {
    const res = evaluateRatchet({ count: 6, max: 5, label: 'lint errors' });
    assert.equal(res.ok, false);
    assert.equal(res.canTighten, false);
    assert.match(res.message, /failed/i);
    assert.match(res.message, /6 > max 5/);

    assert.throws(() => evaluateRatchet({ count: -1, max: 5 }), /Invalid ratchet count/);
    assert.throws(() => evaluateRatchet({ count: 1, max: 'NaN' }), /Invalid ratchet max/);
  });
});

describe('ci-kit renderVerifyCard', () => {
  it('renders sticky marker, status table, WARNING advisory for irreversible paths, and ratchet details', () => {
    const ratchet = evaluateRatchet({ count: 2, max: 4, label: 'warnings' });
    const md = renderVerifyCard({
      status: 'pass',
      sha: 'abcdef1234567890',
      designMap: { ok: true, mechanisms: 4, pillars: 2, docChecked: true },
      irreversiblePaths: ['migrations/001.sql', 'docs/decisions/0001.md'],
      ratchet,
      workflowUrl: 'https://github.com/org/repo/actions/runs/999',
    });

    assert.ok(md.startsWith('<!-- design-map-verify-card -->\n'));
    assert.match(md, /\| Status \| \*\*PASS\*\* \|/);
    assert.match(md, /`abcdef123456`/);
    assert.match(md, /4 mechanisms, 2 pillars, doc synced/);
    assert.match(md, /> \[!WARNING\]/);
    assert.match(md, /`migrations\/001\.sql`/);
    assert.match(md, /`docs\/decisions\/0001\.md`/);
    assert.match(md, /Tighten ceiling to 2/);
    assert.match(md, /https:\/\/github\.com\/org\/repo\/actions\/runs\/999/);
  });

  it('omits WARNING block when irreversiblePaths is empty and lists failures when designMap fails', () => {
    const md = renderVerifyCard({
      status: 'fail',
      sha: '111122223333',
      designMap: { ok: false, issues: ['item(a/b): missing proof'] },
      irreversiblePaths: [],
      ratchet: null,
    });

    assert.ok(md.includes('<!-- design-map-verify-card -->'));
    assert.match(md, /\| Status \| \*\*FAIL\*\* \|/);
    assert.doesNotMatch(md, /\[!WARNING\]/);
    assert.match(md, /item\(a\/b\): missing proof/);
  });
});

describe('ci-kit scope canary', () => {
  it('returns only merges where classify(paths)[failedLane] === false', () => {
    const merges = [
      { sha: 'aaa111', pr: 10, paths: ['docs/readme.md'] },
      { sha: 'bbb222', pr: 11, paths: ['src/core.mjs'] },
      { sha: 'ccc333', pr: 12, paths: ['scripts/helper.sh'] },
    ];
    const classify = (paths) => {
      if (paths.includes('src/core.mjs')) return { core: true, docs: false };
      if (paths.includes('docs/readme.md')) return { core: false, docs: true };
      return { docs: true }; // core is undefined -> not === false
    };

    const misses = findScopeMisses({ failedLane: 'core', merges, classify });
    assert.deepEqual(misses, [
      { sha: 'aaa111', pr: 10, lane: 'core', paths: ['docs/readme.md'] },
    ]);
  });

  it('renders idempotent marker, caps paths at 25, and includes run URL and next action', () => {
    const manyPaths = Array.from({ length: 30 }, (_, i) => `pkg/file-${i + 1}.mjs`);
    const md = renderScopeCanaryComment(
      { sha: 'deadbeef12345678', pr: 77, lane: 'rust-core', paths: manyPaths },
      'https://github.com/org/repo/actions/runs/555',
    );

    assert.ok(md.startsWith('<!-- design-map-scope-canary:deadbeef12345678:rust-core -->\n'));
    assert.match(md, /PR #77/);
    assert.match(md, /`pkg\/file-1\.mjs`/);
    assert.match(md, /`pkg\/file-25\.mjs`/);
    assert.doesNotMatch(md, /`pkg\/file-26\.mjs`/);
    assert.match(md, /\.\.\. and 5 more/);
    assert.match(md, /https:\/\/github\.com\/org\/repo\/actions\/runs\/555/);
    assert.match(md, /Update the path classifier rules for lane `rust-core`/);
  });
});

describe('ci-kit judgeAutoRevert', () => {
  it('enforces exact precedence: revert commit > existing revert > pending ancestor > attempt 1 > repeat intersection', () => {
    assert.deepEqual(
      judgeAutoRevert({
        attempt: 2,
        failedJobsAttempt1: ['test'],
        failedJobsAttempt2: ['test'],
        isRevertCommit: true,
        hasExistingRevert: true,
        hasPendingAncestor: true,
      }),
      { action: 'skip', reason: 'never revert a revert' },
    );

    assert.deepEqual(
      judgeAutoRevert({
        attempt: 2,
        failedJobsAttempt1: ['test'],
        failedJobsAttempt2: ['test'],
        isRevertCommit: false,
        hasExistingRevert: true,
        hasPendingAncestor: true,
      }),
      { action: 'skip', reason: 'revert already exists' },
    );

    assert.deepEqual(
      judgeAutoRevert({
        attempt: 2,
        failedJobsAttempt1: ['test'],
        failedJobsAttempt2: ['test'],
        isRevertCommit: false,
        hasExistingRevert: false,
        hasPendingAncestor: true,
      }),
      { action: 'defer', reason: 'unfinished ancestor run in range' },
    );

    assert.deepEqual(
      judgeAutoRevert({
        attempt: 1,
        failedJobsAttempt1: ['test'],
        failedJobsAttempt2: [],
        isRevertCommit: false,
        hasExistingRevert: false,
        hasPendingAncestor: false,
      }),
      {
        action: 'rerun-failed',
        reason: 'first failure on hosted runner; rerun failed jobs once',
      },
    );

    assert.deepEqual(
      judgeAutoRevert({
        attempt: 2,
        failedJobsAttempt1: ['lint', 'unit-test', 'build'],
        failedJobsAttempt2: ['unit-test', 'e2e', 'build', 'unit-test'],
      }),
      {
        action: 'revert',
        repeatedJobs: ['build', 'unit-test'],
        reason: 'same failure reproduced on retry',
      },
    );

    assert.deepEqual(
      judgeAutoRevert({
        attempt: 2,
        failedJobsAttempt1: ['unit-test'],
        failedJobsAttempt2: ['e2e'],
      }),
      {
        action: 'clear',
        repeatedJobs: [],
        reason: 'failure did not reproduce on retry (flake)',
      },
    );
  });
});

describe('ci-kit CLI subcommands', () => {
  it('verify-card runs design-map check, git diff irreversible scan, ratchet, and writes --out-md', () => {
    const root = makeTempDir();
    try {
      initGitRepo(root);
      mkdirSync(join(root, 'src'), { recursive: true });
      writeFileSync(join(root, 'src/index.mjs'), 'export const v = 1;\n', 'utf8');
      initDesignMap(root, { name: 'Verify Demo', repo: 'org/verify-demo' });
      execFileSync('git', ['add', '.'], { cwd: root });
      execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd: root });

      mkdirSync(join(root, 'migrations'), { recursive: true });
      writeFileSync(join(root, 'migrations/001.sql'), 'CREATE TABLE t (id INT);\n', 'utf8');
      execFileSync('git', ['add', '.'], { cwd: root });
      execFileSync('git', ['commit', '-q', '-m', 'add migration'], { cwd: root });

      const outMd = join(root, 'verify-card.md');
      const stdout = execFileSync(
        process.execPath,
        [
          CI_KIT_PATH,
          'verify-card',
          '--dir',
          root,
          '--base',
          'HEAD^1',
          '--head',
          'HEAD',
          '--design-map-check',
          'true',
          '--check-doc',
          'false',
          '--ratchet-count',
          '2',
          '--ratchet-max',
          '5',
          '--out-md',
          outMd,
        ],
        { encoding: 'utf8' },
      );

      assert.match(stdout, /verify-card: PASS/);
      assert.match(stdout, /irreversible=1/);
      const card = readFileSync(outMd, 'utf8');
      assert.ok(card.includes('<!-- design-map-verify-card -->'));
      assert.match(card, /\[!WARNING\]/);
      assert.match(card, /migrations\/001\.sql/);
      assert.match(card, /Tighten ceiling to 2/);

      // Ratchet failure exits 1 AND still writes the card
      const failMd = join(root, 'verify-card-fail.md');
      const failRun = spawnSync(
        process.execPath,
        [
          CI_KIT_PATH,
          'verify-card',
          '--dir',
          root,
          '--design-map-check',
          'false',
          '--ratchet-count',
          '9',
          '--ratchet-max',
          '5',
          '--out-md',
          failMd,
        ],
        { encoding: 'utf8' },
      );
      assert.equal(failRun.status, 1);
      assert.match(failRun.stdout, /verify-card: FAIL/);
      assert.ok(existsSync(failMd));
      assert.match(readFileSync(failMd, 'utf8'), /\| Status \| \*\*FAIL\*\* \|/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('verify-card exits 1 and writes failure details when design-map check fails', () => {
    const root = makeTempDir();
    try {
      const outMd = join(root, 'dm-fail.md');
      const run = spawnSync(
        process.execPath,
        [CI_KIT_PATH, 'verify-card', '--dir', root, '--design-map-check', 'true', '--out-md', outMd],
        { encoding: 'utf8' },
      );
      assert.equal(run.status, 1);
      const card = readFileSync(outMd, 'utf8');
      assert.match(card, /\| Status \| \*\*FAIL\*\* \|/);
      assert.match(card, /No \.design-map\/ directory found/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('scope-canary executes classifier-cmd on stdin and writes JSON and Markdown outputs', () => {
    const root = makeTempDir();
    try {
      const mergesPath = join(root, 'merges.json');
      const classifierScript = join(root, 'classify.mjs');
      const outJson = join(root, 'out.json');
      const outMd = join(root, 'out.md');

      writeFileSync(
        mergesPath,
        JSON.stringify([
          { sha: '1111aaaa', pr: 42, paths: ['scripts/deploy.sh'] },
          { sha: '2222bbbb', pr: 43, paths: ['crates/core/src/lib.rs'] },
        ]),
        'utf8',
      );
      writeFileSync(
        classifierScript,
        `import { readFileSync } from 'node:fs';
const paths = readFileSync(0, 'utf8').split(/\\r?\\n/).filter(Boolean);
const hasCore = paths.some((p) => p.startsWith('crates/'));
console.log('core=' + (hasCore ? 'true' : 'false'));
console.log('docs=false');
`,
        'utf8',
      );

      execFileSync(
        process.execPath,
        [
          CI_KIT_PATH,
          'scope-canary',
          '--failed-lane',
          'core',
          '--merges-json',
          mergesPath,
          '--classifier-cmd',
          `"${process.execPath}" "${classifierScript}"`,
          '--run-url',
          'https://github.com/org/repo/actions/runs/123',
          '--out-json',
          outJson,
          '--out-md',
          outMd,
        ],
        { encoding: 'utf8' },
      );

      const parsed = JSON.parse(readFileSync(outJson, 'utf8'));
      assert.equal(parsed.failedLane, 'core');
      assert.equal(parsed.totalMerges, 2);
      assert.equal(parsed.misses.length, 1);
      assert.equal(parsed.misses[0].sha, '1111aaaa');
      assert.equal(parsed.misses[0].pr, 42);

      const md = readFileSync(outMd, 'utf8');
      assert.match(md, /<!-- design-map-scope-canary:1111aaaa:core -->/);
      assert.match(md, /scripts\/deploy\.sh/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('judge-revert reads JSON from --input file or stdin and prints decision JSON', () => {
    const root = makeTempDir();
    try {
      const inputPath = join(root, 'judge.json');
      writeFileSync(
        inputPath,
        JSON.stringify({
          attempt: 2,
          failedJobsAttempt1: ['test-node-24', 'lint'],
          failedJobsAttempt2: ['test-node-24'],
          isRevertCommit: false,
          hasExistingRevert: false,
          hasPendingAncestor: false,
        }),
        'utf8',
      );

      const fileOut = execFileSync(
        process.execPath,
        [CI_KIT_PATH, 'judge-revert', '--input', inputPath],
        { encoding: 'utf8' },
      );
      assert.deepEqual(JSON.parse(fileOut), {
        action: 'revert',
        repeatedJobs: ['test-node-24'],
        reason: 'same failure reproduced on retry',
      });

      const stdinRun = spawnSync(process.execPath, [CI_KIT_PATH, 'judge-revert'], {
        input: JSON.stringify({ attempt: 1, failedJobsAttempt1: ['test'] }),
        encoding: 'utf8',
      });
      assert.equal(stdinRun.status, 0);
      assert.deepEqual(JSON.parse(stdinRun.stdout), {
        action: 'rerun-failed',
        reason: 'first failure on hosted runner; rerun failed jobs once',
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
