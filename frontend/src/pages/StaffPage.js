import React, { useCallback, useEffect, useState } from 'react';
import { staffAPI } from '../api';
import { useLang } from '../i18n';
import { Icon, Chip, Card, Segmented, EmptyState, SkeletonRows, Modal, useToast, errMsg, fmtTimeIST } from '../components/ui';
import { STATUS_TONE } from './TodayPage';

const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const ROLES = ['cook', 'helper', 'storekeeper', 'ticket_counter', 'cleaner', 'other'];
const BLANK = { name: '', phone: '', role: 'cook', shiftStart: '06:00', shiftEnd: '14:00', graceMinutes: 30, weeklyOff: [], language: 'en', isActive: true };
const todayLocal = () => new Date().toLocaleDateString('en-CA');
const initials = (n = '') => n.split(' ').map((x) => x[0]).join('').slice(0, 2).toUpperCase();

export default function StaffPage() {
  const { t } = useLang();
  const toast = useToast();
  const [tab, setTab] = useState('roster');
  const [date, setDate] = useState(todayLocal());
  const [roster, setRoster] = useState([]);
  const [team, setTeam] = useState([]);
  const [leaves, setLeaves] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null);

  const load = useCallback(async () => {
    try {
      const [r, s, l] = await Promise.all([staffAPI.attendance(date), staffAPI.list(true), staffAPI.leaves()]);
      setRoster(r.data.roster || []); setTeam(s.data); setLeaves(l.data);
    } catch (e) { toast(errMsg(e), 'bad'); } finally { setLoading(false); }
  }, [date, toast]);
  useEffect(() => { load(); }, [load]);

  const mark = async (staffId, status) => {
    try { await staffAPI.mark({ staffId, date, status }); load(); } catch (e) { toast(errMsg(e), 'bad'); }
  };
  const decide = async (id, decision) => {
    try { await staffAPI.decide(id, decision); load(); } catch (e) { toast(errMsg(e), 'bad'); }
  };
  const save = async () => {
    try {
      const body = { ...form, graceMinutes: Number(form.graceMinutes) };
      if (form._id) await staffAPI.update(form._id, body); else await staffAPI.create(body);
      setForm(null); toast(t('common.save') + ' ✔'); load();
    } catch (e) { toast(errMsg(e), 'bad'); }
  };
  const pending = leaves.filter((l) => l.status === 'pending');
  const history = leaves.filter((l) => l.status !== 'pending');

  return (
    <div className="page">
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div><h1 className="page-title">{t('staff.title')}</h1><p className="page-subtitle">{t('staff.sub')}</p></div>
        <button className="ui-btn ui-btn-primary" onClick={() => setForm({ ...BLANK })}><Icon name="plus" size={15} />{t('staff.add')}</button>
      </div>

      <div style={{ marginBottom: 16, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <Segmented value={tab} onChange={setTab} options={[
          { value: 'roster', label: t('staff.tab.roster'), icon: 'clock' },
          { value: 'leave', label: t('staff.tab.leave'), icon: 'calendar', badge: pending.length || null },
          { value: 'team', label: t('staff.tab.team'), icon: 'users' }
        ]} />
        {tab === 'roster' && <input type="date" className="ui-input" style={{ width: 170 }} value={date} onChange={(e) => setDate(e.target.value)} />}
      </div>

      {loading ? <SkeletonRows /> : tab === 'roster' && (
        <Card pad={false}>
          {!roster.length ? <EmptyState icon="users" title={t('staff.noStaff')} /> : (
            <div className="ui-table-wrap"><table className="ui-table">
              <thead><tr><th>{t('common.name')}</th><th>{t('staff.shift')}</th><th>{t('common.status')}</th><th>{t('staff.checkedAt')}</th><th>{t('common.actions')}</th></tr></thead>
              <tbody>{roster.map((r) => (
                <tr key={r.staff._id}>
                  <td><div style={{ display: 'flex', gap: 10, alignItems: 'center' }}><div className="ui-avatar">{initials(r.staff.name)}</div><div><div style={{ fontWeight: 600 }}>{r.staff.name}</div><div className="ui-row-sub">{r.staff.role.replace(/_/g, ' ')}</div></div></div></td>
                  <td>{r.staff.shiftStart}–{r.staff.shiftEnd}</td>
                  <td><Chip tone={STATUS_TONE[r.status]} dot>{t(`status.${r.status}`)}</Chip></td>
                  <td>{r.checkInAt ? fmtTimeIST(r.checkInAt) : '—'}{r.source === 'whatsapp' && <span className="ui-row-sub"> · WhatsApp</span>}</td>
                  <td><div className="ui-actions">
                    {['present', 'late', 'absent', 'leave', 'off'].map((s) => (
                      <button key={s} className={`ui-btn ui-btn-sm ${r.status === s ? 'ui-btn-primary' : ''}`} onClick={() => mark(r.staff._id, s)}>{t(`status.${s}`)}</button>
                    ))}
                  </div></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </Card>
      )}

      {!loading && tab === 'leave' && (
        <div className="ui-grid">
          <Card title={t('leave.pending')}>
            {!pending.length ? <EmptyState icon="calendar" title={t('leave.none')} /> : pending.map((l) => (
              <div className="ui-row" key={l._id}>
                <div className="ui-avatar">{initials(l.staff?.name)}</div>
                <div className="ui-row-main"><div className="ui-row-title">{l.staff?.name} <span className="ui-row-sub">· {l.staff?.role}</span></div><div className="ui-row-sub">{l.fromDate}{l.toDate !== l.fromDate ? ` → ${l.toDate}` : ''} · {l.reason}</div></div>
                <div className="ui-actions"><button className="ui-btn ui-btn-sm ui-btn-primary" onClick={() => decide(l._id, 'approved')}>{t('common.approve')}</button><button className="ui-btn ui-btn-sm" onClick={() => decide(l._id, 'rejected')}>{t('common.reject')}</button></div>
              </div>
            ))}
          </Card>
          {history.length > 0 && <Card title={t('leave.history')}>{history.map((l) => (
            <div className="ui-row" key={l._id}><div className="ui-row-main"><div className="ui-row-title">{l.staff?.name}</div><div className="ui-row-sub">{l.fromDate}{l.toDate !== l.fromDate ? ` → ${l.toDate}` : ''} · {l.reason}</div></div><Chip tone={l.status === 'approved' ? 'ok' : 'bad'}>{l.status}</Chip></div>
          ))}</Card>}
        </div>
      )}

      {!loading && tab === 'team' && (
        <Card pad={false}>
          {!team.length ? <EmptyState icon="users" title={t('staff.noStaff')} /> : (
            <div className="ui-table-wrap"><table className="ui-table">
              <thead><tr><th>{t('common.name')}</th><th>{t('staff.phone')}</th><th>{t('staff.shift')}</th><th>{t('staff.weeklyOff')}</th><th /></tr></thead>
              <tbody>{team.map((s) => (
                <tr key={s._id} style={{ opacity: s.isActive ? 1 : 0.5 }}>
                  <td><strong>{s.name}</strong><div className="ui-row-sub">{s.role.replace(/_/g, ' ')}{!s.isActive && ' · inactive'}</div></td>
                  <td>+{s.phone}</td><td>{s.shiftStart}–{s.shiftEnd}</td>
                  <td>{s.weeklyOff.length ? s.weeklyOff.map((d) => DAYS[d]).join(' ') : '—'}</td>
                  <td className="ui-num"><button className="ui-btn ui-btn-sm" onClick={() => setForm({ ...s })}>{t('common.edit')}</button></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </Card>
      )}

      {form && (
        <Modal title={form._id ? t('common.edit') : t('staff.add')} onClose={() => setForm(null)}
          footer={<><button className="ui-btn" onClick={() => setForm(null)}>{t('common.cancel')}</button><button className="ui-btn ui-btn-primary" onClick={save}>{t('common.save')}</button></>}>
          <div className="ui-form-grid">
            <div className="ui-field"><label className="ui-label">{t('common.name')}</label><input className="ui-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div className="ui-field"><label className="ui-label">{t('staff.phone')}</label><input className="ui-input" inputMode="tel" placeholder="98765 43210" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
            <div className="ui-field"><label className="ui-label">{t('staff.role')}</label>
              <input className="ui-input" list="roles" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} />
              <datalist id="roles">{ROLES.map((r) => <option key={r} value={r} />)}</datalist></div>
            <div className="ui-field"><label className="ui-label">{t('staff.language')}</label>
              <select className="ui-select" value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })}><option value="en">English</option><option value="te">తెలుగు</option></select></div>
            <div className="ui-field"><label className="ui-label">{t('staff.shift')} (start)</label><input type="time" className="ui-input" value={form.shiftStart} onChange={(e) => setForm({ ...form, shiftStart: e.target.value })} /></div>
            <div className="ui-field"><label className="ui-label">{t('staff.shift')} (end)</label><input type="time" className="ui-input" value={form.shiftEnd} onChange={(e) => setForm({ ...form, shiftEnd: e.target.value })} /></div>
            <div className="ui-field"><label className="ui-label">{t('staff.grace')}</label><input type="number" min="0" max="240" className="ui-input" value={form.graceMinutes} onChange={(e) => setForm({ ...form, graceMinutes: e.target.value })} /></div>
            {form._id && <div className="ui-field"><label className="ui-label">{t('common.status')}</label>
              <select className="ui-select" value={form.isActive ? '1' : '0'} onChange={(e) => setForm({ ...form, isActive: e.target.value === '1' })}><option value="1">Active</option><option value="0">Inactive</option></select></div>}
          </div>
          <div className="ui-field"><label className="ui-label">{t('staff.weeklyOff')}</label>
            <div className="ui-daypick">{DAYS.map((d, i) => (
              <button key={i} type="button" className={form.weeklyOff.includes(i) ? 'on' : ''} onClick={() => setForm({ ...form, weeklyOff: form.weeklyOff.includes(i) ? form.weeklyOff.filter((x) => x !== i) : [...form.weeklyOff, i] })}>{d}</button>
            ))}</div></div>
          <p className="ui-row-sub">No-show alert goes to the manager if this person has not sent <b>IN</b> on WhatsApp by shift start + grace minutes.</p>
        </Modal>
      )}
    </div>
  );
}
