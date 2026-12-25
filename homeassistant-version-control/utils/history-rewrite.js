import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gitExec, gitRaw } from './git.js';

// Separators for the metadata log below. Neither byte appears in a commit
// message in practice, and both survive execFile's text output untouched.
const FIELD = '\x1f';
const RECORD = '\x1e';

const METADATA_FORMAT = ['%H', '%T', '%P', '%an', '%ae', '%aI', '%cn', '%ce', '%cI', '%B'].join(FIELD) + RECORD;

/**
 * Read the tree, parents, identity, dates and message of every commit.
 *
 * @returns {Promise<Map<string, {
 *   tree: string,
 *   parents: string[],
 *   authorName: string,
 *   authorEmail: string,
 *   authorDate: string,
 *   committerName: string,
 *   committerEmail: string,
 *   committerDate: string,
 *   message: string | undefined }>>}
 */
async function readCommitMetadata() {
  const { stdout } = await gitExec(['log', '--no-color', `--format=${METADATA_FORMAT}`]);
  const metadata = new Map();

  for (const record of stdout.split(RECORD)) {
    const fields = record.replace(/^\n+/, '').split(FIELD);
    if (fields.length < 10) continue;

    const [hash, tree, parents, authorName, authorEmail, authorDate, committerName, committerEmail, committerDate, ...message] = fields;

    // git prints a newline after every record, so the message carries one extra
    // trailing newline that the commit itself does not have.
    const messageText = message.join(FIELD).replace(/\n$/, '');

    metadata.set(hash.trim(), {
      tree: tree.trim(),
      parents: parents.trim() ? parents.trim().split(' ') : [],
      authorName: authorName.trim(),
      authorEmail: authorEmail.trim(),
      authorDate: authorDate.trim(),
      committerName: committerName.trim(),
      committerEmail: committerEmail.trim(),
      committerDate: committerDate.trim(),
      message: messageText
    });
  }

  return metadata;
}

/**
 * Write one commit object, with the message passed by file so that it is kept
 * byte for byte instead of going through `-m`'s cleanup.
 *
 * @param {Object} commit
 * @param {string} commit.tree - Tree the commit records
 * @param {string|null} commit.parent - Parent commit, or null for a root commit
 * @param {string} commit.message - Commit message
 * @param {Object|null} commit.identity - Author and committer to keep, or null to use the repository identity
 * @param {string|null} commit.date - ISO date used when identity is null
 * @param {string} commit.workDir - Temporary folder holding the message file
 * @returns {Promise<string>}
 */
async function createCommit({ tree, parent, message, identity, date, workDir }) {
  const messageFile = path.join(workDir, `message-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
  await writeFile(messageFile, message || '', 'utf8');

  const args = ['commit-tree', tree];
  if (parent) args.push('-p', parent);
  args.push('-F', messageFile);

  const env = identity ? {
    GIT_AUTHOR_NAME: identity.authorName,
    GIT_AUTHOR_EMAIL: identity.authorEmail,
    GIT_AUTHOR_DATE: identity.authorDate,
    GIT_COMMITTER_NAME: identity.committerName,
    GIT_COMMITTER_EMAIL: identity.committerEmail,
    GIT_COMMITTER_DATE: identity.committerDate
  } : {
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_DATE: date
  };

  const { stdout } = await gitExec(args, { env });
  return stdout.trim();
}

/**
 * Merge old history into one baseline commit without touching the working tree.
 *
 * Retention used to replay commits with `git rebase --onto` inside the config
 * directory. A rebase deletes and re-creates files in the working tree while it
 * replays, so a tracked `.storage` file could be missing while Home Assistant
 * was reading it, which broke dashboards (issue #67).
 *
 * This rewrites the history from the recorded trees alone: every kept commit
 * keeps its own tree and only gets a new parent, so nothing is ever checked
 * out and no patch is reapplied. The branch moves only after the resulting tree
 * is proven identical to the tree it replaces, and `git update-ref` compares
 * the old tip so that a commit landing during the rewrite aborts it instead of
 * being lost.
 *
 * @param {Object} options
 * @param {string} options.branch - Branch to rewrite, e.g. main
 * @param {string} options.baselineTree - Tree the merged baseline commit records
 * @param {string} options.baselineDate - ISO date of the baseline commit
 * @param {string} options.baselineMessage - Message of the baseline commit
 * @param {string[]} [options.keep] - Commits to replay, newest first as `git log` lists them
 * @returns {Promise<{baseline: string, tip: string, previousTip: string}>}
 */
export async function replayHistory({ branch, baselineTree, baselineDate, baselineMessage, keep = [] }) {
  if (typeof branch !== 'string' || !/^[A-Za-z0-9._/-]+$/.test(branch) || branch.startsWith('-')) {
    throw new Error(`Refusing to rewrite an invalid branch name: ${branch}`);
  }

  for (const hash of keep) {
    if (typeof hash !== 'string' || !/^[0-9a-f]{40}$/i.test(hash)) {
      throw new Error(`Refusing to replay an invalid commit hash: ${hash}`);
    }
  }

  const previousTip = (await gitRaw(['rev-parse', `refs/heads/${branch}`])).trim();

  // The newest kept commit has to be the branch tip, or the plan is stale and
  // replaying it would drop whatever landed since the commit list was read.
  if (keep.length > 0 && keep[0] !== previousTip) {
    throw new Error('History changed during cleanup: the newest kept commit is no longer the branch tip');
  }

  const previousTree = (await gitRaw(['rev-parse', `${previousTip}^{tree}`])).trim();
  const metadata = await readCommitMetadata();
  const workDir = await mkdtemp(path.join(tmpdir(), 'havc-replay-'));

  try {
    const baseline = await createCommit({
      tree: baselineTree,
      parent: null,
      message: baselineMessage,
      identity: null,
      date: baselineDate,
      workDir
    });

    // Replay oldest to newest, so each commit gets the one before it as parent
    let tip = baseline;
    for (let i = keep.length - 1; i >= 0; i--) {
      const info = metadata.get(keep[i]);
      if (!info) {
        throw new Error(`Missing commit metadata for ${keep[i]}`);
      }

      if (info.parents.length > 1) {
        console.warn(`[history-rewrite] Flattening merge commit ${keep[i].substring(0, 8)} into the replayed history`);
      }

      tip = await createCommit({
        tree: info.tree,
        parent: tip,
        message: info.message,
        identity: info,
        date: null,
        workDir
      });
    }

    // Never move the branch to a history that does not record the same files
    const newTree = (await gitRaw(['rev-parse', `${tip}^{tree}`])).trim();
    if (newTree !== previousTree) {
      throw new Error('History rewrite changed the file tree; keeping the existing history');
    }

    try {
      // Compare-and-swap: refuses the update if the branch moved meanwhile
      await gitRaw(['update-ref', `refs/heads/${branch}`, tip, previousTip]);
    } catch (error) {
      throw new Error(`History changed during cleanup, so the existing history was kept: ${error.message}`);
    }

    return { baseline, tip, previousTip };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
