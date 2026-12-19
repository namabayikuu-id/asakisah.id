#!/usr/bin/env node
/**
 * Cooldown & Retry Gate for Invitation Template Batch Builder
 *
 * Usage:
 *   node automation/batch-gate.mjs check   -> prints READY_TO_RUN | COOLDOWN_ACTIVE | ALREADY_RUNNING | ALL_DONE
 *   node automation/batch-gate.mjs start   -> marks batch as running and saves last_batch_started_at
 *   node automation/batch-gate.mjs finish  -> marks batch idle and sets next_eligible_at (+6 hours cooldown)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const QUEUE_PATH = path.join(__dirname, 'templates-100-queue.json');

const COOLDOWN_FROM_START_MS = 6 * 60 * 60 * 1000; // 6 jam dari mulai batch
const MIN_GAP_FROM_FINISH_MS = 5.25 * 60 * 60 * 1000; // minimal 5 jam 15 menit setelah selesai
const GRACE_MS = 5 * 60 * 1000; // toleransi 5 menit agar tick jam tepat (mis. 09:00) langsung jalan
const STALE_RUNNING_MS = 90 * 60 * 1000; // jika status 'running' > 90 menit, anggap terhenti/crash

function readQueue() {
  const data = JSON.parse(fs.readFileSync(QUEUE_PATH, 'utf8'));
  if (!data.schedule_state || typeof data.schedule_state !== 'object') {
    data.schedule_state = {
      cooldown_hours: 6,
      status: 'idle',
      last_batch_started_at: null,
      last_batch_completed_at: null,
      next_eligible_at: null
    };
  }
  return data;
}

function saveQueue(data) {
  fs.writeFileSync(QUEUE_PATH, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function formatWib(iso) {
  if (!iso) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(new Date(iso)) + ' WIB';
}

const cmd = process.argv[2] || 'check';
const queue = readQueue();
const state = queue.schedule_state;
const now = Date.now();
const pendingItems = (queue.items || []).filter((item) => item.status === 'pending');
const doneCount = (queue.items || []).filter((item) => item.status === 'done').length;

if (cmd === 'check') {
  if (pendingItems.length === 0) {
    console.log(`ALL_DONE total=${queue.items.length} done=${doneCount}`);
    process.exit(0);
  }

  if (state.status === 'running' && state.last_batch_started_at) {
    const runningFor = now - new Date(state.last_batch_started_at).getTime();
    if (runningFor >= 0 && runningFor < STALE_RUNNING_MS) {
      console.log(`ALREADY_RUNNING started_at="${formatWib(state.last_batch_started_at)}"`);
      process.exit(0);
    }
  }

  if (state.next_eligible_at) {
    const eligibleTs = new Date(state.next_eligible_at).getTime();
    if (Number.isFinite(eligibleTs) && now + GRACE_MS < eligibleTs) {
      const remainingMins = Math.ceil((eligibleTs - now) / 60000);
      console.log(`COOLDOWN_ACTIVE next_eligible_at="${formatWib(state.next_eligible_at)}" remaining_minutes=${remainingMins} done=${doneCount}/${queue.items.length}`);
      process.exit(0);
    }
  }

  const batchSize = Number(queue.batch_size || 3);
  const nextSlugs = pendingItems.slice(0, batchSize).map((item) => item.slug).join(',');
  console.log(`READY_TO_RUN done=${doneCount}/${queue.items.length} pending=${pendingItems.length} next_batch=${nextSlugs}`);
  process.exit(0);
}

if (cmd === 'start') {
  state.status = 'running';
  state.last_batch_started_at = new Date(now).toISOString();
  saveQueue(queue);
  console.log(`STARTED at="${formatWib(state.last_batch_started_at)}"`);
  process.exit(0);
}

if (cmd === 'finish') {
  const startedTs = state.last_batch_started_at ? new Date(state.last_batch_started_at).getTime() : now;
  const nextTs = Math.max(startedTs + COOLDOWN_FROM_START_MS, now + MIN_GAP_FROM_FINISH_MS);
  state.status = 'idle';
  state.last_batch_completed_at = new Date(now).toISOString();
  state.next_eligible_at = new Date(nextTs).toISOString();
  saveQueue(queue);
  console.log(`FINISHED completed_at="${formatWib(state.last_batch_completed_at)}" next_eligible_at="${formatWib(state.next_eligible_at)}" done=${doneCount}/${queue.items.length}`);
  process.exit(0);
}

console.error(`Unknown command: ${cmd}. Use check | start | finish`);
process.exit(1);
