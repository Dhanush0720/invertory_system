const crypto = require('node:crypto');
const express = require('express');
const router = express.Router();
const { tick, runAutonomousAgent } = require('../jobs/agentJob');

function keyOk(req) {
  const configured = process.env.JOBS_API_KEY;
  const given = String(req.headers['x-api-key'] || '');
  if (!configured || configured.length < 16) return false;
  const a = Buffer.from(given), b = Buffer.from(configured);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const guard = (req, res, next) => {
  if (!process.env.JOBS_API_KEY || process.env.JOBS_API_KEY.length < 16) return res.status(500).json({ message: 'JOBS_API_KEY is not configured (use 16+ random characters).' });
  return keyOk(req) ? next() : res.status(401).json({ message: 'Unauthorized. Invalid API key.' });
};

// POST /api/jobs/tick  <- point an external pinger (cron-job.org / UptimeRobot) here every 5 minutes if your host sleeps.
router.post('/tick', guard, async (req, res) => {
  try { res.json({ ran: await tick() }); }
  catch (err) { console.error('tick failed:', err); res.status(500).json({ message: 'tick failed' }); }
});

// Kept for existing deployments: runs the stock check only.
router.post('/trigger-agent', guard, (req, res) => {
  runAutonomousAgent().catch((err) => console.error('Stock agent failed via webhook:', err));
  res.json({ message: 'Stock check triggered.' });
});

module.exports = router;
