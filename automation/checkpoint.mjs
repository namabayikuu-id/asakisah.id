#!/usr/bin/env node
/**
 * Batch Checkpoint & Rollback Manager for Orvia Invitation Template Automation
 *
 * Commands:
 *   node automation/checkpoint.mjs status
 *   node automation/checkpoint.mjs create [--push] [--no-file] [--batch <N>] [--ref <gitRef>] [--note "..."]
 *   node automation/checkpoint.mjs mark-merged <checkpoint_id> <pr_number> <merge_commit> [pr_url]
 *   node automation/checkpoint.mjs list
 *   node automation/checkpoint.mjs rollback-info [checkpoint_id]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const QUEUE_PATH = path.join(__dirname, 'templates-100-queue.json');
const CHECKPOINTS_PATH = path.join(__dirname, 'batch-checkpoints.json');

function run(cmd, args, { allowFail = false } = {}) {
  try {
    return execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (err) {
    if (allowFail) return null;
    const stderr = err?.stderr ? String(err.stderr).trim() : err.message;
    throw new Error(`${cmd} ${args.join(' ')} failed: ${stderr}`);
  }
}

function readQueue() {
  return JSON.parse(fs.readFileSync(QUEUE_PATH, 'utf8'));
}

function readCheckpoints() {
  if (!fs.existsSync(CHECKPOINTS_PATH)) {
    return {
      version: 1,
      policy: {
        auto_merge_enabled: true,
        merge_method: 'merge',
        require_pre_batch_checkpoint: true,
        block_duplicate_open_pr: true
      },
      updated_at: new Date().toISOString(),
      checkpoints: []
    };
  }
  const parsed = JSON.parse(fs.readFileSync(CHECKPOINTS_PATH, 'utf8'));
  if (!Array.isArray(parsed.checkpoints)) parsed.checkpoints = [];
  return parsed;
}

function saveCheckpoints(doc) {
  doc.updated_at = new Date().toISOString();
  fs.writeFileSync(CHECKPOINTS_PATH, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
}

function getRepoSlug() {
  const remote = run('git', ['remote', 'get-url', 'origin'], { allowFail: true }) || '';
  const match = remote.match(/github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/i);
  return match ? match[1] : null;
}

function computeNextBatch(queue) {
  const batchSize = Number(queue.batch_size || 6);
  const doneCount = (queue.items || []).filter((item) => item.status === 'done').length;
  const pendingItems = (queue.items || []).filter((item) => item.status === 'pending');
  const nextBatchNumber = doneCount <= 1 ? 1 : Math.floor((doneCount - 1) / batchSize) + 1;
  const plannedSlugs = pendingItems.slice(0, batchSize).map((item) => item.slug);
  return {
    batchSize,
    doneCount,
    total: (queue.items || []).length,
    pendingCount: pendingItems.length,
    nextBatchNumber,
    plannedSlugs
  };
}

function parseFlags(args) {
  const flags = { _: [] };
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === '--push') {
      flags.push = true;
    } else if (token === '--no-file') {
      flags.noFile = true;
    } else if (token.startsWith('--') && i + 1 < args.length) {
      flags[token.slice(2)] = args[i + 1];
      i += 1;
    } else {
      flags._.push(token);
    }
  }
  return flags;
}

function pushTagToRemote(tagName, commitSha) {
  const pushed = run('git', ['push', 'origin', `refs/tags/${tagName}`], { allowFail: true });
  if (pushed !== null) {
    return { pushed: true, method: 'git-push' };
  }
  const repo = getRepoSlug();
  if (!repo) return { pushed: false, method: 'none' };

  const created = run(
    'gh',
    ['api', '-X', 'POST', `repos/${repo}/git/refs`, '-f', `ref=refs/tags/${tagName}`, '-f', `sha=${commitSha}`],
    { allowFail: true }
  );
  if (created !== null) {
    return { pushed: true, method: 'gh-api-create' };
  }

  const updated = run(
    'gh',
    ['api', '-X', 'PATCH', `repos/${repo}/git/refs/tags/${tagName}`, '-f', `sha=${commitSha}`, '-F', 'force=true'],
    { allowFail: true }
  );
  if (updated !== null) {
    return { pushed: true, method: 'gh-api-update' };
  }
  return { pushed: false, method: 'failed' };
}

function remoteTagSha(tagName) {
  const out = run('git', ['ls-remote', '--tags', 'origin', `refs/tags/${tagName}`, `refs/tags/${tagName}^{}`], { allowFail: true });
  if (!out) return null;
  const lines = out.split('\n').filter(Boolean);
  const peeled = lines.find((l) => l.endsWith('^{}'));
  return (peeled || lines[0]).split(/\s+/)[0] || null;
}

const cmd = process.argv[2] || 'status';
const flags = parseFlags(process.argv.slice(3));
const queue = readQueue();
const info = computeNextBatch(queue);
const doc = readCheckpoints();

if (cmd === 'status') {
  const headSha = run('git', ['rev-parse', 'HEAD'], { allowFail: true }) || 'unknown';
  const originMainSha = run('git', ['rev-parse', 'origin/main'], { allowFail: true }) || 'unknown';
  const expectedId = `pre-batch-${info.nextBatchNumber}`;
  const expectedTag = `checkpoint/${expectedId}`;
  const localTag = run('git', ['rev-parse', '-q', '--verify', `refs/tags/${expectedTag}^{commit}`], { allowFail: true });
  const remoteTag = remoteTagSha(expectedTag);
  const ledgerEntry = doc.checkpoints.find((c) => c.checkpoint_id === expectedId) || null;

  console.log(`QUEUE_PROGRESS=${info.doneCount}/${info.total}`);
  console.log(`NEXT_BATCH=${info.nextBatchNumber}`);
  console.log(`NEXT_SLUGS=${info.plannedSlugs.join(',')}`);
  console.log(`HEAD_COMMIT=${headSha}`);
  console.log(`ORIGIN_MAIN_COMMIT=${originMainSha}`);
  console.log(`EXPECTED_CHECKPOINT_TAG=${expectedTag}`);
  console.log(`LOCAL_TAG_COMMIT=${localTag || 'MISSING'}`);
  console.log(`REMOTE_TAG_COMMIT=${remoteTag || 'MISSING'}`);
  console.log(`LEDGER_STATUS=${ledgerEntry ? ledgerEntry.status : 'MISSING'}`);
  process.exit(0);
}

if (cmd === 'create') {
  const batchNumber = flags.batch ? Number(flags.batch) : info.nextBatchNumber;
  if (!Number.isInteger(batchNumber) || batchNumber < 1) {
    console.error('Invalid --batch number.');
    process.exit(1);
  }
  const ref = flags.ref || (run('git', ['rev-parse', '--verify', 'origin/main'], { allowFail: true }) ? 'origin/main' : 'HEAD');
  const baseCommit = run('git', ['rev-parse', `${ref}^{commit}`]);
  const baseShort = baseCommit.slice(0, 7);
  const checkpointId = `pre-batch-${batchNumber}`;
  const tagName = `checkpoint/${checkpointId}`;
  const note =
    flags.note ||
    `Checkpoint sebelum Batch ${batchNumber} (${info.doneCount}/${info.total}, planned: ${info.plannedSlugs.join(', ')})`;

  run('git', ['tag', '-a', '-f', tagName, baseCommit, '-m', note]);

  let pushResult = { pushed: false, method: 'local-only' };
  if (flags.push) {
    pushResult = pushTagToRemote(tagName, baseCommit);
  }

  const entry = {
    checkpoint_id: checkpointId,
    batch_number: batchNumber,
    tag: tagName,
    base_commit: baseCommit,
    base_commit_short: baseShort,
    queue_done_before: info.doneCount,
    queue_total: info.total,
    planned_slugs: info.plannedSlugs,
    note,
    status: 'ready',
    tag_pushed: pushResult.pushed,
    pr_number: null,
    pr_url: null,
    merge_commit: null,
    created_at: new Date().toISOString(),
    merged_at: null,
    rollback_commands: {
      safe_revert_after_merge: 'git checkout main && git pull && git revert -m 1 <MERGE_COMMIT_SHA> && git push origin main',
      hard_reset_to_checkpoint: `git fetch origin --tags && git checkout main && git reset --hard ${tagName}`
    }
  };

  if (!flags.noFile) {
    const idx = doc.checkpoints.findIndex((c) => c.checkpoint_id === checkpointId);
    if (idx >= 0) {
      doc.checkpoints[idx] = { ...doc.checkpoints[idx], ...entry };
    } else {
      doc.checkpoints.push(entry);
    }
    saveCheckpoints(doc);
  }

  console.log(
    `CHECKPOINT_CREATED id=${checkpointId} tag=${tagName} base=${baseShort} pushed=${pushResult.pushed}(${pushResult.method}) progress=${info.doneCount}/${info.total}`
  );
  process.exit(0);
}

if (cmd === 'mark-merged') {
  const [checkpointId, prNumberRaw, mergeCommit, prUrl] = flags._;
  if (!checkpointId || !mergeCommit) {
    console.error('Usage: node automation/checkpoint.mjs mark-merged <checkpoint_id> <pr_number> <merge_commit> [pr_url]');
    process.exit(1);
  }
  const idx = doc.checkpoints.findIndex((c) => c.checkpoint_id === checkpointId);
  if (idx < 0) {
    console.error(`Checkpoint not found: ${checkpointId}`);
    process.exit(1);
  }
  const existing = doc.checkpoints[idx];
  existing.status = 'merged';
  existing.pr_number = prNumberRaw ? Number(prNumberRaw) : existing.pr_number;
  existing.pr_url = prUrl || existing.pr_url;
  existing.merge_commit = mergeCommit;
  existing.merged_at = new Date().toISOString();
  existing.rollback_commands = {
    safe_revert_after_merge: `git checkout main && git pull && git revert -m 1 ${mergeCommit} && git push origin main`,
    hard_reset_to_checkpoint: `git fetch origin --tags && git checkout main && git reset --hard ${existing.tag}`
  };
  saveCheckpoints(doc);
  console.log(`CHECKPOINT_MARKED_MERGED id=${checkpointId} pr=#${existing.pr_number} merge=${mergeCommit.slice(0, 7)}`);
  process.exit(0);
}

if (cmd === 'list') {
  if (!doc.checkpoints.length) {
    console.log('Belum ada checkpoint tercatat.');
    process.exit(0);
  }
  for (const cp of doc.checkpoints) {
    console.log(
      `${cp.checkpoint_id} | tag=${cp.tag} | base=${cp.base_commit_short} | status=${cp.status} | progress_before=${cp.queue_done_before}/${cp.queue_total} | pr=${cp.pr_number ? `#${cp.pr_number}` : '-'} | slugs=${(cp.planned_slugs || []).join(',')}`
    );
  }
  process.exit(0);
}

if (cmd === 'rollback-info') {
  const targetId = flags._[0];
  const cp = targetId
    ? doc.checkpoints.find((c) => c.checkpoint_id === targetId)
    : doc.checkpoints[doc.checkpoints.length - 1];
  if (!cp) {
    console.error('Checkpoint tidak ditemukan.');
    process.exit(1);
  }
  console.log(`=== ROLLBACK INFO: ${cp.checkpoint_id} ===`);
  console.log(`Tag Checkpoint : ${cp.tag}`);
  console.log(`Base Commit    : ${cp.base_commit}`);
  console.log(`Status         : ${cp.status}`);
  console.log(`Batch Slugs    : ${(cp.planned_slugs || []).join(', ')}`);
  console.log(`Merge Commit   : ${cp.merge_commit || '(belum merge)'}`);
  console.log('');
  console.log('1) Rollback aman (revert merge commit, tanpa force-push):');
  console.log(`   ${cp.rollback_commands?.safe_revert_after_merge}`);
  console.log('2) Reset penuh ke posisi sebelum batch (lokal):');
  console.log(`   ${cp.rollback_commands?.hard_reset_to_checkpoint}`);
  process.exit(0);
}

console.error(`Unknown command: ${cmd}. Use status | create | mark-merged | list | rollback-info`);
process.exit(1);
