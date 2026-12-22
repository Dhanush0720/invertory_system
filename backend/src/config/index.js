// Central runtime config. Everything tunable lives in env vars (see .env.example).
module.exports = {
  collegeName: process.env.COLLEGE_NAME || 'College Estate Manager',
  tzName: process.env.TZ_NAME || 'Asia/Kolkata',
  tzOffset: process.env.TZ_OFFSET || '+05:30', // fixed offset; India has no DST
  workStart: process.env.WORK_START || '09:00',
  workEnd: process.env.WORK_END || '18:00',
  defaultCountryCode: process.env.DEFAULT_COUNTRY_CODE || '91',
  defaultHeadcount: Number(process.env.DEFAULT_HEADCOUNT) || 100,
  managerPhone: process.env.MANAGER_PHONE || process.env.WHATSAPP_NUMBER || '',
  schedulerEnabled: process.env.ENABLE_SCHEDULER !== 'false',
  digestTime: process.env.DIGEST_TIME || '07:00', // local time the daily summary is sent
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.6-flash',
  wa: {
    token: process.env.WA_TOKEN || '',
    phoneId: process.env.WA_PHONE_ID || '',
    verifyToken: process.env.WA_VERIFY_TOKEN || '',
    appSecret: process.env.WA_APP_SECRET || '',
    graphVersion: process.env.WA_GRAPH_VERSION || 'v21.0',
    templateName: process.env.WA_TEMPLATE_NOTIFY || '',
    templateLang: process.env.WA_TEMPLATE_LANG || 'en',
    callmebotKey: process.env.WHATSAPP_API_KEY || ''
  },
  openwa: {
    url: process.env.OPENWA_URL || 'http://localhost:2785',
    apiKey: process.env.OPENWA_API_KEY || '',
    sessionId: process.env.OPENWA_SESSION_ID || '',
    webhookSecret: process.env.OPENWA_WEBHOOK_SECRET || '' // signs incoming-message deliveries (POST /api/whatsapp/openwa)
  }
};
