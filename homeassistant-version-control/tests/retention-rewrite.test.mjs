// Regression tests for history retention (issue #67).
//
// Retention used to replay history with `git rebase --onto` inside the live
// config directory, so tracked `.storage` dashboard files were deleted and
// re-created in the working tree while Home Assistant was reading them.
//
// replayHistory() rewrites the history from the recorded trees only. These tests
// cover that the live files are never touched, that the resulting tree is the
// same, and that a branch that moves meanwhile is left alone.
//
// Run: node --test tests/retention-rewrite.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, rm, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { replayHistory } from '../utils/history-rewrite.js';

const DASHBOARD_PATH = path.join('.storage', 'lovelace.havc');

function gitEnv(sandbox) {
  return { ...process.env, HOME: path.join(sandbox, 'home'), GIT_CONFIG_NOSYSTEM: '1' };
}

function git(cwd, sandbox, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: gitEnv(sandbox) }).trim();
}

function gitCommitAt(cwd, sandbox, date, message) {
  const env = { ...gitEnv(sandbox), GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
  execFileSync('git', ['commit', '-q', '-m', message], { cwd, encoding: 'utf8', env });
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8', env }).trim();
}

function daysAgo(days) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

// A config directory with two old commits and two recent ones. The recent two
// change a dashboard file under .storage, which is the file that vanished
// during the rebase in issue #67.
async function makeRepo() {
  const sandbox = await mkdtemp(path.join(tmpdir(), 'havc-retention-'));
  const repo = path.join(sandbox, 'config');

  await mkdir(path.join(sandbox, 'home'), { recursive: true });
  await mkdir(path.join(repo, '.storage'), { recursive: true });

  git(repo, sandbox, 'init', '-q', '-b', 'main');
  git(repo, sandbox, 'config', 'user.name', 'Test User');
  git(repo, sandbox, 'config', 'user.email', 'test@example.com');

  await writeFile(path.join(repo, 'automations.yaml'), '- alias: old\n  trigger: []\n');
  git(repo, sandbox, 'add', '.');
  const oldest = gitCommitAt(repo, sandbox, daysAgo(200), 'add automations');

  await writeFile(path.join(repo, 'scripts.yaml'), 'test_script:\n  sequence: []\n');
  git(repo, sandbox, 'add', '.');
  const merged = gitCommitAt(repo, sandbox, daysAgo(190), 'add scripts');

  await writeFile(path.join(repo, DASHBOARD_PATH), '{\n  "title": "Living Room"\n}\n');
  await writeFile(path.join(repo, 'automations.yaml'), '- alias: new\n  trigger: []\n');
  git(repo, sandbox, 'add', '.');
  const dashboard = gitCommitAt(repo, sandbox, daysAgo(1), 'add dashboard');

  await writeFile(path.join(repo, DASHBOARD_PATH), '{\n  "title": "Living Room",\n  "views": []\n}\n');
  git(repo, sandbox, 'add', '.');
  const keptNewest = gitCommitAt(repo, sandbox, new Date().toISOString(), 'update dashboard');

  return {
    sandbox,
    repo,
    oldest,
    merged,
    dashboard,
    keptNewest,
    // Retention merges everything older than the cutoff, which leaves this tree
    // as the baseline: the newest merged commit.
    baselineTree: git(repo, sandbox, 'rev-parse', `${merged}^{tree}`),
    baselineDate: git(repo, sandbox, 'show', '-s', '--format=%aI', merged),
    oldestMergedDate: git(repo, sandbox, 'show', '-s', '--format=%aI', oldest),
    keptNewestTree: git(repo, sandbox, 'rev-parse', `${keptNewest}^{tree}`),
    keptNewestAuthorDate: git(repo, sandbox, 'show', '-s', '--format=%aI', keptNewest),
    dashboardTree: git(repo, sandbox, 'rev-parse', `${dashboard}^{tree}`)
  };
}

async function withRepo(run) {
  const fixture = await makeRepo();
  const previousConfigPath = global.CONFIG_PATH;
  const previousHome = process.env.HOME;
  const previousNoSystem = process.env.GIT_CONFIG_NOSYSTEM;

  global.CONFIG_PATH = fixture.repo;
  // gitExec() reads the identity from the environment, so keep the user's own
  // git config out of the run.
  process.env.HOME = path.join(fixture.sandbox, 'home');
  process.env.GIT_CONFIG_NOSYSTEM = '1';

  try {
    await run(fixture);
  } finally {
    global.CONFIG_PATH = previousConfigPath;
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    if (previousNoSystem === undefined) delete process.env.GIT_CONFIG_NOSYSTEM;
    else process.env.GIT_CONFIG_NOSYSTEM = previousNoSystem;
    await rm(fixture.sandbox, { recursive: true, force: true });
  }
}

test('replayHistory leaves every live file in place while it shortens the history', async () => {
  await withRepo(async (fixture) => {
    const { repo, sandbox } = fixture;

    const tipBefore = git(repo, sandbox, 'rev-parse', 'HEAD');
    const treeBefore = git(repo, sandbox, 'rev-parse', `${tipBefore}^{tree}`);
    const dashboardBefore = await stat(path.join(repo, DASHBOARD_PATH));
    const dashboardContent = await readFile(path.join(repo, DASHBOARD_PATH), 'utf8');

    const result = await replayHistory({
      branch: 'main',
      baselineTree: fixture.baselineTree,
      baselineDate: fixture.baselineDate,
      baselineMessage: `Merged history ${fixture.oldestMergedDate}`,
      keep: [fixture.keptNewest, fixture.dashboard]
    });

    // The branch moved and now starts at the baseline commit
    const tipAfter = git(repo, sandbox, 'rev-parse', 'HEAD');
    assert.equal(tipAfter, result.tip);
    assert.notEqual(tipAfter, tipBefore);

    // The history is shortened and ends in the merged baseline
    const log = git(repo, sandbox, 'log', '--format=%H').split('\n');
    assert.equal(log.length, 3, 'two kept commits plus the baseline');
    const baseline = git(repo, sandbox, 'log', '--format=%s', '--max-count=1', log[log.length - 1]);
    assert.equal(baseline, `Merged history ${fixture.oldestMergedDate}`);

    // Replayed commits get a new hash, but keep their message, date and files
    assert.equal(git(repo, sandbox, 'log', '--format=%s', '--max-count=1'), 'update dashboard');
    assert.equal(git(repo, sandbox, 'log', '--format=%aI', '--max-count=1'), fixture.keptNewestAuthorDate);
    assert.equal(git(repo, sandbox, 'rev-parse', 'HEAD^{tree}'), fixture.keptNewestTree);
    assert.equal(git(repo, sandbox, 'rev-parse', 'HEAD~1^{tree}'), fixture.dashboardTree);

    // The recorded files are exactly the same as before the rewrite
    assert.equal(git(repo, sandbox, 'rev-parse', `${tipAfter}^{tree}`), treeBefore);
    assert.equal(dashboardContent, await readFile(path.join(repo, DASHBOARD_PATH), 'utf8'));
    assert.equal(await git(repo, sandbox, 'status', '--porcelain'), '', 'the working tree stays clean');

    // The regression from issue #67: a rebase deletes and re-creates the file
    // while replaying, which changes its inode and its modification time. The
    // file has to be the very same one Home Assistant already had open.
    const dashboardAfter = await stat(path.join(repo, DASHBOARD_PATH));
    assert.equal(dashboardAfter.ino, dashboardBefore.ino, 'the dashboard file was never replaced');
    assert.equal(dashboardAfter.mtimeMs, dashboardBefore.mtimeMs, 'the dashboard file was never rewritten');
  });
});

test('replayHistory merges everything into one baseline without touching the files', async () => {
  await withRepo(async (fixture) => {
    const { repo, sandbox } = fixture;

    const headTree = git(repo, sandbox, 'rev-parse', 'HEAD^{tree}');
    const dashboardBefore = await stat(path.join(repo, DASHBOARD_PATH));

    const result = await replayHistory({
      branch: 'main',
      baselineTree: headTree,
      baselineDate: new Date().toISOString(),
      baselineMessage: 'Merged history',
      keep: []
    });

    assert.equal(git(repo, sandbox, 'log', '--format=%H').split('\n').length, 1);
    assert.equal(git(repo, sandbox, 'rev-parse', 'HEAD'), result.baseline);
    assert.equal(git(repo, sandbox, 'rev-parse', 'HEAD^{tree}'), headTree);
    assert.equal(await git(repo, sandbox, 'status', '--porcelain'), '');

    const dashboardAfter = await stat(path.join(repo, DASHBOARD_PATH));
    assert.equal(dashboardAfter.ino, dashboardBefore.ino, 'the dashboard file was never replaced');
    assert.equal(dashboardAfter.mtimeMs, dashboardBefore.mtimeMs, 'the dashboard file was never rewritten');
  });
});

test('replayHistory keeps the history when the branch has moved meanwhile', async () => {
  await withRepo(async (fixture) => {
    const { repo, sandbox } = fixture;

    // A file lands while the cleanup is being prepared: the plan is now stale
    await writeFile(path.join(repo, 'later.yaml'), 'later: true\n');
    git(repo, sandbox, 'add', '.');
    const tipNow = gitCommitAt(repo, sandbox, new Date().toISOString(), 'add later');
    const logBefore = git(repo, sandbox, 'log', '--format=%H').split('\n');

    await assert.rejects(
      () => replayHistory({
        branch: 'main',
        baselineTree: fixture.baselineTree,
        baselineDate: fixture.baselineDate,
        baselineMessage: 'Merged history',
        keep: [fixture.keptNewest, fixture.dashboard]
      }),
      /History changed during cleanup/,
    );

    assert.equal(git(repo, sandbox, 'rev-parse', 'HEAD'), tipNow, 'the new commit is still the tip');
    assert.deepEqual(git(repo, sandbox, 'log', '--format=%H').split('\n'), logBefore, 'no history was rewritten');
    assert.equal(existsSync(path.join(repo, 'later.yaml')), true, 'the new file is untouched');
  });
});

test('replayHistory refuses an invalid branch name', async () => {
  await withRepo(async (fixture) => {
    await assert.rejects(
      () => replayHistory({
        branch: '--help',
        baselineTree: fixture.baselineTree,
        baselineDate: fixture.baselineDate,
        baselineMessage: 'Merged history',
        keep: []
      }),
      /invalid branch name/,
    );
  });
});
