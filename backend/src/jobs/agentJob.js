// Scheduled work. Idempotent and restart-safe: state lives in the JobRun collection, so it works both with the
// in-process timer (VPS / paid host) and with an external pinger hitting POST /api/jobs/tick (free hosts that sleep).
const cfg = require('../config');
const JobRun = require('../models/JobRun');
const { todayStr, minutesNow, hhmmToMin } = require('../services/time');
const { runStockCheck } = require('../services/alertEngine');
const { checkNoShows } = require('../services/attendance');
const { sendDigest } = require('../services/digest');
const { draftOrdersFromForecast } = require('../services/orders');

const STOCK_EVERY_MS = 55 * 60 * 1000;

async function claimDaily(name, today) {
  try {
    const r = await JobRun.findOneAndUpdate({ name, lastDate: { $ne: today } }, { $set: { lastDate: today, lastRunAt: new Date() } }, { upsert: true, returnDocument: 'after' });
    return !!r;
  } catch (e) {
    if (e.code === 11000) return false; // already ran today
    throw e;
  }
}

async function claimInterval(name, ms) {
  const cutoff = new Date(Date.now() - ms);
  try {
    const r = await JobRun.findOneAndUpdate({ name, $or: [{ lastRunAt: { $lt: cutoff } }, { lastRunAt: null }] }, { $set: { lastRunAt: new Date() } }, { upsert: true, returnDocument: 'after' });
    return !!r;
  } catch (e) {
    if (e.code === 11000) return false;
    throw e;
  }
}

async function runDigestJob() {
  const drafts = await draftOrdersFromForecast({ days: 1 }).catch((e) => { console.error('draft orders failed:', e.message); return null; });
  await runStockCheck().catch((e) => console.error('stock check failed:', e.message));
  await sendDigest();
  return { drafted: drafts?.created?.length || 0 };
}

/** Does whatever is due right now. Safe to call as often as you like. */
async function tick(now = new Date()) {
  const done = [];
  const noShows = await checkNoShows(now);
  if (noShows.length) done.push(`no-show: ${noShows.join(', ')}`);
  if (await claimInterval('stock-check', STOCK_EVERY_MS)) { const r = await runStockCheck(); done.push(`stock check (${r.fresh} new alerts)`); }
  const today = todayStr(now);
  if (minutesNow(now) >= hhmmToMin(cfg.digestTime) && await claimDaily('daily-digest', today)) { await runDigestJob(); done.push('daily digest'); }
  return done;
}

function startScheduler() {
  if (!cfg.schedulerEnabled) { console.log('Scheduler disabled (ENABLE_SCHEDULER=false)'); return; }
  const run = () => tick().then((d) => d.length && console.log('[tick]', d.join(' | '))).catch((e) => console.error('[tick] failed:', e.message));
  setTimeout(run, 30 * 1000);
  setInterval(run, 5 * 60 * 1000);
  console.log(`Scheduler started: no-show check every 5 min, stock check hourly, daily digest at ${cfg.digestTime} ${cfg.tzName}`);
}

// Backwards-compatible name used by /api/jobs/trigger-agent
const runAutonomousAgent = () => runStockCheck();

module.exports = { tick, startScheduler, runDigestJob, runAutonomousAgent };
