import axios from 'axios';

const BASE_URL = process.env.REACT_APP_API_URL
  ? `${process.env.REACT_APP_API_URL}/api`
  : '/api';

const API = axios.create({ baseURL: BASE_URL });
// The host sleeps when nobody uses the app and needs up to a minute to start: wake it before it is needed.
export const wakeServer = () => { if (!isDemo()) fetch(`${BASE_URL.replace(/\/api\/?$/, '')}/healthz`, { mode: 'no-cors', cache: 'no-store' }).catch(() => {}); };

API.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

API.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.location.href = '/login';
    }
    return Promise.reject(err);
  }
);

import {
  mockAuthAPI,
  mockItemsAPI,
  mockDistributionsAPI,
  mockUsersAPI,
  mockDashboardAPI,
  mockAuditAPI,
  mockAlertsAPI,
  mockMasterAPI,
  mockAgentsAPI,
  mockMessAPI
} from './mockData';

const isDemo = () => localStorage.getItem('isDemo') === 'true';

export const authAPI = {
  login: (data) => isDemo() ? mockAuthAPI.login(data) : API.post('/auth/login', data),
  register: (data) => isDemo() ? mockAuthAPI.register(data) : API.post('/auth/register', data),
  me: () => isDemo() ? mockAuthAPI.me() : API.get('/auth/me'),
  forgotPassword: (login) => isDemo() ? mockAuthAPI.forgotPassword(login) : API.post('/auth/forgot-password', { login }),
  resetPassword: (login, code, password) => isDemo() ? mockAuthAPI.resetPassword(login, code, password) : API.post('/auth/reset-password', { login, code, password }),
};

export const itemsAPI = {
  getAll: (params) => isDemo() ? mockItemsAPI.getAll(params) : API.get('/items', { params }),
  autocomplete: (q) => isDemo() ? mockItemsAPI.autocomplete(q) : API.get('/items/autocomplete', { params: { q } }),
  getOne: (id) => isDemo() ? mockItemsAPI.getOne(id) : API.get(`/items/${id}`),
  create: (data) => isDemo() ? mockItemsAPI.create(data) : API.post('/items', data),
  update: (id, data) => isDemo() ? mockItemsAPI.update(id, data) : API.put(`/items/${id}`, data),
  delete: (id, varianceReason) => isDemo() ? mockItemsAPI.delete(id, varianceReason) : API.delete(`/items/${id}`, { data: { varianceReason } }),
  bulkImport: (items) => isDemo() ? mockItemsAPI.bulkImport(items) : API.post('/items/bulk-import', { items }),
  bulkDelete: (ids, reason) => isDemo() ? Promise.resolve({ data: { success: true } }) : API.post('/items/bulk-delete', { ids, reason }),
  bulkDistribute: (data) => isDemo() ? Promise.resolve({ data: { success: true } }) : API.post('/items/bulk-distribute', data),
};

export const distributionsAPI = {
  getAll: (params) => isDemo() ? mockDistributionsAPI.getAll(params) : API.get('/distributions', { params }),
  create: (data) => isDemo() ? mockDistributionsAPI.create(data) : API.post('/distributions', data),
  delete: (id) => isDemo() ? mockDistributionsAPI.delete(id) : API.delete(`/distributions/${id}`),
  returnItem: (id, quantityReturned) => isDemo() ? mockDistributionsAPI.returnItem(id, quantityReturned) : API.post(`/distributions/${id}/return`, { quantityReturned }),
};

export const usersAPI = {
  getAll: () => isDemo() ? mockUsersAPI.getAll() : API.get('/users'),
  create: (data) => isDemo() ? mockUsersAPI.create(data) : API.post('/users', data),
  update: (id, data) => isDemo() ? mockUsersAPI.update(id, data) : API.put(`/users/${id}`, data),
  delete: (id) => isDemo() ? mockUsersAPI.delete(id) : API.delete(`/users/${id}`),
};

export const dashboardAPI = {
  getStats: () => isDemo() ? mockDashboardAPI.getStats() : API.get('/dashboard/stats'),
};

export const auditAPI = {
  getAll: (params) => isDemo() ? mockAuditAPI.getAll(params) : API.get('/audit', { params }),
};

export const alertsAPI = {
  getActive: () => isDemo() ? mockAlertsAPI.getActive() : API.get('/alerts'),
  resolve: (id) => isDemo() ? mockAlertsAPI.resolve(id) : API.post(`/alerts/${id}/resolve`),
  ask: (question) => isDemo() ? mockAlertsAPI.ask(question) : API.post('/alerts/ask', { question }),
};

export const masterAPI = {
  getAll: (type) => isDemo() ? mockMasterAPI.getAll(type) : API.get(`/master/${type}`),
  create: (type, data) => isDemo() ? mockMasterAPI.create(type, data) : API.post(`/master/${type}`, data),
  update: (type, id, data) => isDemo() ? mockMasterAPI.update(type, id, data) : API.put(`/master/${type}/${id}`, data),
  delete: (type, id) => isDemo() ? mockMasterAPI.delete(type, id) : API.delete(`/master/${type}/${id}`),
  getSuggestions: () => isDemo() ? mockMasterAPI.getSuggestions() : API.get('/master/data/suggestions'),
};

export const agentsAPI = {
  vision: (base64Image, mimeType) => isDemo() ? mockAgentsAPI.vision(base64Image, mimeType) : API.post('/agents/vision', { base64Image, mimeType }),
  getForecast: () => isDemo() ? mockAgentsAPI.getForecast() : API.get('/agents/forecast'),
};

export const messAPI = {
  getItems: () => isDemo() ? mockMessAPI.getItems() : API.get('/mess/items'),
  createItem: (data) => isDemo() ? mockMessAPI.createItem(data) : API.post('/mess/items', data),
  updateItem: (id, data) => isDemo() ? mockMessAPI.updateItem(id, data) : API.put(`/mess/items/${id}`, data),
  deleteItem: (id, varianceReason) => isDemo() ? mockMessAPI.deleteItem(id, varianceReason) : API.delete(`/mess/items/${id}`, { data: { varianceReason } }),
  logConsumption: (data) => isDemo() ? mockMessAPI.logConsumption(data) : API.post('/mess/consumption', data, { timeout: 20000 }), // slow network: keep it on the phone instead of waiting forever
  getConsumptionLogs: () => isDemo() ? mockMessAPI.getConsumptionLogs() : API.get('/mess/consumption'),
  getMenu: () => isDemo() ? mockMessAPI.getMenu() : API.get('/mess/menu'),
  updateMenuDay: (day, data) => isDemo() ? mockMessAPI.updateMenuDay(day, data) : API.put(`/mess/menu/${day}`, data),
  getForecast: (students) => isDemo() ? mockMessAPI.getForecast(students) : API.get('/mess/forecast', { params: { students } }),
  getPurchases: () => isDemo() ? mockMessAPI.getPurchases() : API.get('/mess/purchases'),
  getItemHistory: (id) => isDemo() ? mockMessAPI.getItemHistory(id) : API.get(`/mess/items/${encodeURIComponent(id)}/history`),
  createPurchase: (data) => isDemo() ? mockMessAPI.createPurchase(data) : API.post('/mess/purchases', data),
  deletePurchase: (id) => isDemo() ? mockMessAPI.deletePurchase(id) : API.delete(`/mess/purchases/${id}`),
  getServedLogs: () => isDemo() ? mockMessAPI.getServedLogs() : API.get('/mess/served-logs'),
  createServedLog: (data) => isDemo() ? mockMessAPI.createServedLog(data) : API.post('/mess/served-logs', data),
  deleteServedLog: (id) => isDemo() ? mockMessAPI.deleteServedLog(id) : API.delete(`/mess/served-logs/${id}`),
  bulkImportItems: (data) => isDemo() ? mockMessAPI.bulkImportItems(data) : API.post('/mess/bulk-import-items', { items: data }),
  bulkImportPurchases: (data) => isDemo() ? mockMessAPI.bulkImportPurchases(data) : API.post('/mess/bulk-import-purchases', { purchases: data }),
  bulkImportConsumption: (data) => isDemo() ? mockMessAPI.bulkImportConsumption(data) : API.post('/mess/bulk-import-consumption', { logs: data }),
  bulkImportServedLogs: (data) => isDemo() ? mockMessAPI.bulkImportServedLogs(data) : API.post('/mess/bulk-import-served-logs', { logs: data }),
  getGroceriesSupplies: () => isDemo() ? mockMessAPI.getGroceriesSupplies() : API.get('/mess/groceries-supplies'),
  createGroceriesSupply: (data) => isDemo() ? mockMessAPI.createGroceriesSupply(data) : API.post('/mess/groceries-supplies', data),
  deleteGroceriesSupply: (id) => isDemo() ? mockMessAPI.deleteGroceriesSupply(id) : API.delete(`/mess/groceries-supplies/${id}`),
  bulkImportGroceriesSupplies: (data) => isDemo() ? mockMessAPI.bulkImportGroceriesSupplies(data) : API.post('/mess/groceries-supplies/bulk-import', data),
  getVegetableLogs: () => isDemo() ? mockMessAPI.getVegetableLogs() : API.get('/mess/vegetable-logs'),
  createVegetableLog: (data) => isDemo() ? mockMessAPI.createVegetableLog(data) : API.post('/mess/vegetable-logs', data),
  deleteVegetableLog: (id) => isDemo() ? mockMessAPI.deleteVegetableLog(id) : API.delete(`/mess/vegetable-logs/${id}`),
};

export default API;

// ── Operations: staff, orders, inbox, daily digest ──
// Demo mode has no server, so these return small static samples and nothing is written.
const demoData = (data) => Promise.resolve({ data });
const DEMO_TODAY = {
  date: new Date().toISOString().slice(0, 10), attendanceYesterday: { present: 4, late: 1, absent: [], leave: 0 },
  rosterToday: { off: [], onLeave: [], expected: 0 }, usageYesterday: [{ name: 'Rice', uom: 'Kg', qty: 42 }, { name: 'Sunflower Oil', uom: 'Litre', qty: 6 }],
  stockAlerts: [{ severity: 'Medium', message: 'Milk: 8 Litre left. Reorder point 12 Litre.' }], orders: { pendingApproval: [], awaitingConfirmation: [], awaitingDelivery: [] },
  pendingLeaves: [], inbox: [], alerts: [], text: '', whatsapp: { configured: false, managerSet: false }
};
export const opsAPI = {
  today: () => isDemo() ? demoData(DEMO_TODAY) : API.get('/ops/today'),
  inbox: (all = false) => isDemo() ? demoData([]) : API.get('/ops/inbox', { params: { all } }),
  markHandled: (id) => API.post(`/ops/inbox/${id}/handled`),
  markAllHandled: () => API.post('/ops/inbox/handled-all'),
  stockStatus: () => isDemo() ? demoData([]) : API.get('/ops/stock-status'),
  parseUsage: (text, purpose = 'usage') => isDemo() ? demoData({ lines: [], problems: ['Quick entry needs a live server (not available in demo mode)'] }) : API.post('/ops/parse-usage', { text, purpose }, { timeout: 45000 }),
  voiceUsage: (blob, purpose = 'usage') => {
    if (isDemo()) return demoData({ lines: [], problems: ['Voice entry needs a live server (not available in demo mode)'] });
    const fd = new FormData();
    fd.append('purpose', purpose); // before the file, so the server has it when the recording arrives
    fd.append('audio', blob, `voice.${/mp4/.test(blob.type) ? 'm4a' : /ogg/.test(blob.type) ? 'ogg' : 'webm'}`);
    return API.post('/ops/voice-usage', fd, { timeout: 45000 });
  },
  sendDigest: () => API.post('/ops/digest/send'),
  runAgent: (digest = false) => API.post('/ops/agent/run', { digest })
};
export const staffAPI = {
  list: (all = false) => isDemo() ? demoData([]) : API.get('/staff', { params: { all } }),
  create: (data) => API.post('/staff', data),
  update: (id, data) => API.put(`/staff/${id}`, data),
  remove: (id) => API.delete(`/staff/${id}`),
  attendance: (date) => isDemo() ? demoData({ date, roster: [] }) : API.get('/staff/attendance', { params: { date } }),
  mark: (data) => API.post('/staff/attendance', data),
  leaves: (status) => isDemo() ? demoData([]) : API.get('/staff/leaves', { params: { status } }),
  decide: (id, decision) => API.post(`/staff/leaves/${id}/decide`, { decision })
};
// Demo orders live in this browser only, so the staff list > approve > receive flow can be tried without a server.
const demoOrders = {
  all: () => { try { return JSON.parse(localStorage.getItem('demo_orders')) || []; } catch { return []; } },
  save: (l) => localStorage.setItem('demo_orders', JSON.stringify(l)),
  patch: (id, p) => { demoOrders.save(demoOrders.all().map((o) => (o._id === id ? { ...o, ...p } : o))); return demoData({}); },
  request: async ({ lines, neededFor }) => {
    const items = (await mockMessAPI.getItems()).data;
    const list = demoOrders.all();
    const order = { _id: `do-${Date.now()}`, code: `ORD-DEMO-${list.length + 1}`, status: 'pending_approval', requestedBy: 'Demo cook', neededFor, createdAt: new Date().toISOString(), message: 'Demo order',
      lines: lines.map((l) => { const it = items.find((i) => i._id === l.item) || {}; return { item: l.item, name: it.name, uom: it.uom, qty: l.qty }; }) };
    demoOrders.save([order, ...list]);
    return { data: [order] };
  },
  update: async (id, { vendorId, lines }) => {
    const o = demoOrders.all().find((x) => x._id === id);
    const vendor = vendorId ? (await mockMasterAPI.getAll('vendors')).data.find((v) => v._id === vendorId) : o.vendor;
    return demoOrders.patch(id, { vendor, lines: lines ? lines.map((l) => ({ ...o.lines.find((x) => x.item === l.item), qty: l.qty })) : o.lines });
  }
};
export const ordersAPI = {
  // Kitchen staff's list for the next day; the manager approves it before it reaches a supplier.
  request: (data) => isDemo() ? demoOrders.request(data) : API.post('/orders/request', data, { timeout: 20000 }),
  update: (id, data) => isDemo() ? demoOrders.update(id, data) : API.put(`/orders/${id}`, data),
  list: (status) => isDemo() ? demoData(demoOrders.all()) : API.get('/orders', { params: { status } }),
  suggest: (days) => isDemo() ? demoData({ headcount: {}, dates: [], suppliers: [], noVendor: [], unmatched: [], warnings: [] }) : API.get('/orders/suggest', { params: { days } }),
  create: (data) => API.post('/orders', data),
  approve: (id, manual = false) => isDemo() ? demoOrders.patch(id, { status: 'sent' }) : API.post(`/orders/${id}/approve`, { manual }),
  confirm: (id) => isDemo() ? demoOrders.patch(id, { status: 'confirmed' }) : API.post(`/orders/${id}/confirm`),
  cancel: (id) => isDemo() ? demoOrders.patch(id, { status: 'cancelled' }) : API.post(`/orders/${id}/cancel`),
  receive: (id, receipts) => isDemo() ? demoOrders.patch(id, { status: 'received' }) : API.post(`/orders/${id}/receive`, { receipts })
};
messAPI.countItem = (id, data) => API.post(`/mess/items/${id}/count`, data);
