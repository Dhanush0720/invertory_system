const cfg = require('../config');

const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: cfg.tzName, year: 'numeric', month: '2-digit', day: '2-digit' });
const timeFmt = new Intl.DateTimeFormat('en-GB', { timeZone: cfg.tzName, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

const hhmmToMin = (s) => { const [h, m] = String(s || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };

/** 'YYYY-MM-DD' in the configured timezone */
const todayStr = (d = new Date()) => dateFmt.format(d);
/** minutes since local midnight */
const minutesNow = (d = new Date()) => hhmmToMin(timeFmt.format(d));
const dayRange = (dateStr) => {
  const start = new Date(`${dateStr}T00:00:00${cfg.tzOffset}`);
  return { start, end: new Date(start.getTime() + 86400000) };
};
const addDays = (dateStr, n) => todayStr(new Date(dayRange(dateStr).start.getTime() + n * 86400000 + 3600000));
const dowOf = (dateStr) => new Date(`${dateStr}T12:00:00${cfg.tzOffset}`).getUTCDay(); // 0=Sun
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const dayName = (dateStr) => DAY_NAMES[dowOf(dateStr)];
const isWorkHours = (d = new Date()) => {
  const m = minutesNow(d);
  return m >= hhmmToMin(cfg.workStart) && m < hhmmToMin(cfg.workEnd);
};
const fmtTime = (d) => timeFmt.format(d);

module.exports = { todayStr, minutesNow, dayRange, addDays, dowOf, dayName, DAY_NAMES, isWorkHours, hhmmToMin, fmtTime };
