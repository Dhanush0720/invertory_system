const Staff = require('../models/Staff');
const Attendance = require('../models/Attendance');
const LeaveRequest = require('../models/LeaveRequest');
const Alert = require('../models/Alert');
const HttpError = require('./httpError');
const { notifyManager, sendText } = require('./whatsapp');
const { todayStr, minutesNow, dowOf, addDays, hhmmToMin, fmtTime } = require('./time');

const LATE_AFTER_MIN = 10;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s) => ISO.test(s) && !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime());

/** "leave 28/10 to 30/10 fever" | "leave tomorrow" | "సెలవు రేపు" -> { from, to, reason } (pure, unit-tested) */
function parseLeaveText(text, today) {
  let t = ` ${String(text || '').replace(/^\s*(leave|సెలవు)\b/i, ' ')} `;
  const dates = [];
  t = t.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m, y, mo, d) => { dates.push(`${y}-${mo}-${d}`); return ' '; });
  t = t.replace(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/g, (m, d, mo, y) => {
    const yy = y ? (y.length === 2 ? `20${y}` : y) : today.slice(0, 4);
    dates.push(`${yy}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`); return ' ';
  });
  if (/\b(tomorrow|tmrw|tomorow)\b|రేపు/i.test(t)) { dates.push(addDays(today, 1)); t = t.replace(/\b(tomorrow|tmrw|tomorow)\b|రేపు/gi, ' '); }
  if (/\btoday\b|ఈరోజు/i.test(t)) { dates.push(today); t = t.replace(/\btoday\b|ఈరోజు/gi, ' '); }
  const ok = dates.filter(validDate).sort();
  const from = ok[0] || addDays(today, 1);
  const to = ok[ok.length - 1] || from;
  const reason = t.replace(/\b(to|from|till|until|on|for|please|pls)\b/gi, ' ').replace(/\s+/g, ' ').trim() || 'Not given';
  return { from, to, reason };
}

async function checkIn(staff, now = new Date()) {
  const date = todayStr(now);
  const late = minutesNow(now) > hhmmToMin(staff.shiftStart) + LATE_AFTER_MIN;
  const status = late ? 'late' : 'present';
  const prev = await Attendance.findOne({ staff: staff._id, date });
  await Attendance.updateOne({ staff: staff._id, date }, { $set: { status, checkInAt: now, source: 'whatsapp' } }, { upsert: true });
  await Alert.updateMany({ dedupeKey: `staff:${staff._id}:${date}`, status: 'active' }, { $set: { status: 'resolved', resolvedAt: new Date() } });
  if (prev?.status === 'absent') await notifyManager(`✅ ${staff.name} (${staff.role}) has now checked in at ${fmtTime(now)} after the no-show alert.`, { urgent: true });
  return { status, time: fmtTime(now), previouslyAbsent: prev?.status === 'absent' };
}

async function requestLeave(staff, text, now = new Date()) {
  const { from, to, reason } = parseLeaveText(text, todayStr(now));
  const leave = await LeaveRequest.create({ staff: staff._id, fromDate: from, toDate: to, reason });
  const startsSoon = from <= addDays(todayStr(now), 1);
  await notifyManager(`📝 Leave request: ${staff.name} (${staff.role})\n${from}${to !== from ? ` to ${to}` : ''}: ${reason}\nApprove in the app (Staff > Leave).`, { urgent: startsSoon });
  return { leave, from, to, reason };
}

async function decideLeave(leaveId, decision, userId) {
  if (!['approved', 'rejected'].includes(decision)) throw new HttpError(400, 'decision must be approved or rejected');
  const leave = await LeaveRequest.findById(leaveId).populate('staff');
  if (!leave) throw new HttpError(404, 'Leave request not found');
  if (leave.status !== 'pending') throw new HttpError(409, `Already ${leave.status}`);
  leave.status = decision; leave.decidedBy = userId; leave.decidedAt = new Date();
  await leave.save();
  if (decision === 'approved') {
    for (let d = leave.fromDate, i = 0; d <= leave.toDate && i < 60; d = addDays(d, 1), i++) {
      await Attendance.updateOne({ staff: leave.staff._id, date: d }, { $set: { status: 'leave', source: 'manual', note: leave.reason } }, { upsert: true });
    }
  }
  const msg = decision === 'approved' ? `✅ Your leave (${leave.fromDate}${leave.toDate !== leave.fromDate ? ` to ${leave.toDate}` : ''}) is approved.` : `❌ Your leave request for ${leave.fromDate} was not approved. Please speak to the manager.`;
  sendText(leave.staff.phone, msg).catch(() => {});
  return leave;
}

/** Roster for one date: every active staff member with their effective status. */
async function rosterFor(date) {
  const [staff, records, leaves] = await Promise.all([
    Staff.find({ isActive: true }).sort('name'),
    Attendance.find({ date }),
    LeaveRequest.find({ status: 'approved', fromDate: { $lte: date }, toDate: { $gte: date } })
  ]);
  const rec = new Map(records.map((r) => [String(r.staff), r]));
  const onLeave = new Set(leaves.map((l) => String(l.staff)));
  const dow = dowOf(date);
  return staff.map((s) => {
    const r = rec.get(String(s._id));
    let status = r?.status;
    if (!status) status = onLeave.has(String(s._id)) ? 'leave' : s.weeklyOff.includes(dow) ? 'off' : 'pending';
    return { staff: s, status, checkInAt: r?.checkInAt, note: r?.note, source: r?.source };
  });
}

/** Scheduled every few minutes: staff who haven't checked in after shiftStart + grace -> alert once. */
async function checkNoShows(now = new Date()) {
  const date = todayStr(now), nowMin = minutesNow(now);
  const roster = await rosterFor(date);
  const raised = [];
  for (const row of roster) {
    const s = row.staff;
    if (row.status !== 'pending') continue;
    if (nowMin < hhmmToMin(s.shiftStart) + (s.graceMinutes ?? 30)) continue;
    const res = await Attendance.updateOne({ staff: s._id, date }, { $setOnInsert: { status: 'absent', source: 'system' } }, { upsert: true });
    if (!res.upsertedCount) continue;
    let backups = roster.filter((r) => r.staff.role === s.role && String(r.staff._id) !== String(s._id) && r.status === 'off');
    if (!backups.length) backups = roster.filter((r) => r.staff.role === 'helper' && r.status !== 'leave');
    const names = backups.slice(0, 4).map((r) => `${r.staff.name} (+${r.staff.phone})`).join(', ') || 'none on record';
    const msg = `🚨 *No-show:* ${s.name} (${s.role}) hasn't checked in. Shift started ${s.shiftStart}.\nBackup options: ${names}`;
    await Alert.create({ severity: 'High', issue_type: 'No-show', message: `${s.name} (${s.role}) has not checked in (shift ${s.shiftStart}).`, recommended_action: `Call ${s.name} or a backup`, action_code: 'STAFF_NOSHOW', source: 'staff', dedupeKey: `staff:${s._id}:${date}`, urgent: true });
    await notifyManager(msg, { urgent: nowMin <= hhmmToMin(s.shiftEnd) }); // after the shift has ended it can wait for the digest
    raised.push(s.name);
  }
  return raised;
}

module.exports = { parseLeaveText, checkIn, requestLeave, decideLeave, rosterFor, checkNoShows };
